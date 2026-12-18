//! One question, one reply from the paired workbench.
use crate::{
    context::Context,
    tools::{Effect, Tool},
};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const LABEL: &str = "在工作台提出一个问题，等待一次文字答复。也可能收到跳过或取消。";
const NAME: &str = "request_input";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |_| crate::tools::Access::Ordered,
    label: LABEL,
    initial: false,
    batch: false,
    enabled: |menu| matches!(menu.access[NAME].as_str(), Some("initial" | "deferred")),
    declare: |_| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: LABEL.into(),
        input_schema: json!({"type":"object","properties":{"question":{"type":"string","minLength":1}},"required":["question"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| {
        if call.args.as_object().map(|m| m.len()) != Some(1)
            || call.args["question"]
                .as_str()
                .is_none_or(|q| q.trim().is_empty())
        {
            return Ok(Effect::Failed(json!({"error":"expected one question"})));
        }
        let result = call.host.ok_or("workbench unavailable")?(NAME, call.id, call.args)?;
        if result["text"].is_string() {
            Ok(Effect::Append(result, Context::default(), false))
        } else {
            Ok(Effect::Failed(result))
        }
    },
};
