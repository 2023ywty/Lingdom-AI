//! One explicit Core sampling operation. The caller owns the context and any continuation.
use codex_api::ReasoningRemovalReason;
use codex_core::{CodexResponsesMetadata, ModelClientSession, Prompt, ResponseEvent};
use codex_otel::SessionTelemetry;
use codex_protocol::ResponseUsageMetadata;
use codex_protocol::config_types::ReasoningSummary;
use codex_protocol::error::{CodexErr, Result};
use codex_protocol::models::ResponseItem;
use codex_protocol::openai_models::{ModelInfo, ReasoningEffort};
use codex_protocol::protocol::TokenUsage;
use codex_rollout_trace::InferenceTraceContext;
use futures::StreamExt;
use std::collections::BTreeMap;
use std::sync::Arc;

// Preserve absent telemetry separately from a reported empty transformation list.
pub fn removal_counts(counts: Option<&BTreeMap<ReasoningRemovalReason, i64>>) -> Option<BTreeMap<&'static str, i64>> {
    counts.map(|values| values.iter().map(|(reason, n)| (reason.as_str(), *n)).collect())
}

#[test]
fn removal_statistics_preserve_missing_empty_and_counts() {
    use serde_json::json;
    assert_eq!(json!(removal_counts(None)), json!(null));
    assert_eq!(json!(removal_counts(Some(&BTreeMap::new()))), json!({}));
    let counts = BTreeMap::from([(ReasoningRemovalReason::PrefixMismatch, 2), (ReasoningRemovalReason::Other, 1)]);
    assert_eq!(json!(removal_counts(Some(&counts))), json!({"prefix_mismatch":2,"other":1}));
}

pub struct Step<'a> {
    pub model: &'a ModelInfo,
    pub effort: ReasoningEffort,
    pub summary: ReasoningSummary,
    pub service_tier: Option<String>,
    pub prompt: Prompt,
}

#[derive(Debug)]
pub struct Reply {
    pub response_id: String,
    pub server_model: Option<String>,
    pub items: Vec<ResponseItem>,
    pub usage: Option<TokenUsage>,
    pub usage_metadata: Option<ResponseUsageMetadata>,
    pub reasoning_removals: Option<BTreeMap<ReasoningRemovalReason, i64>>,
    /// Core also emits Some(false) for an interrupted response.
    pub end_turn: Option<bool>,
}

impl<'a> Step<'a> {
    pub fn new(
        model: &'a ModelInfo,
        effort: ReasoningEffort,
        instructions: impl Into<String>,
        input: Vec<ResponseItem>,
    ) -> Self {
        // Prompt::default() carries Core's built-in text. An explicit "" must stay empty.
        let mut prompt = Prompt::default();
        prompt.base_instructions.text = instructions.into();
        prompt.input = input;
        Self {
            model,
            effort,
            summary: model.default_reasoning_summary,
            service_tier: None,
            prompt,
        }
    }

    /// Calls stream once. Transport retries and fallback belong to the supplied client.
    /// Observed events are provisional, including the unvalidated completion event.
    pub async fn run(
        self,
        session: &mut ModelClientSession,
        telemetry: &SessionTelemetry,
        metadata: &CodexResponsesMetadata,
        trace: &InferenceTraceContext,
        mut observe: impl FnMut(&ResponseEvent),
    ) -> Result<Reply> {
        let mut stream = session
            .stream(
                &Arc::new(self.prompt),
                self.model,
                telemetry,
                Some(self.effort),
                self.summary,
                self.service_tier,
                metadata,
                trace,
            )
            .await?;
        let mut created: Option<String> = None;
        let mut server_model = None;
        let mut items = Vec::new();
        while let Some(event) = stream.next().await {
            let event = event?;
            observe(&event);
            if let ResponseEvent::Created {
                response_id: Some(id),
            }
            | ResponseEvent::Completed {
                response_id: id, ..
            } = &event
                && created.as_ref().is_some_and(|first| first != id)
            {
                return Err(CodexErr::Stream(
                    "response ID changed during sampling".into(),
                ));
            }
            match event {
                ResponseEvent::Created {
                    response_id: Some(id),
                } => created = Some(id),
                ResponseEvent::ServerModel(name) => server_model = Some(name),
                // Deltas are for live consumers. Replaying both deltas and done duplicates text.
                ResponseEvent::OutputItemDone(item) => items.push(item),
                ResponseEvent::Completed {
                    response_id,
                    token_usage,
                    usage_metadata,
                    end_turn,
                    reasoning_removals,
                } => {
                    return Ok(Reply {
                        response_id,
                        server_model,
                        items,
                        usage: token_usage,
                        usage_metadata,
                        reasoning_removals,
                        end_turn,
                    });
                }
                _ => {}
            }
        }
        Err(CodexErr::Stream("missing response.completed".into()))
    }
}
