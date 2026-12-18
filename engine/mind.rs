//! A thinking owns its current selection and one current input and successive model outputs.
use crate::{
    Reply,
    context::{Context, Part, Snapshot},
    select_context::Selector,
};
use codex_core::{CodexResponsesMetadata, ModelClientSession, ResponseEvent};
use codex_otel::SessionTelemetry;
use codex_protocol::{
    ThreadId,
    models::ResponseItem,
    openai_models::{ModelInfo, ReasoningEffort},
};
use codex_rollout_trace::InferenceTraceContext;
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

#[derive(Clone)]
pub(crate) struct Archive(PathBuf);
impl Archive {
    fn save(&self, target: &Path, record: &Value) -> io::Result<()> {
        let pending = self.0.join(format!("{}.tmp", ThreadId::new()));
        let mut file = fs::File::create_new(&pending)?;
        let result = (|| {
            file.write_all(&serde_json::to_vec_pretty(record)?)?;
            file.sync_all()?;
            drop(file);
            fs::rename(&pending, target)
        })();
        if result.is_err() {
            let _ = fs::remove_file(pending);
        }
        result
    }
    pub(crate) fn load(&self) -> Result<Context, String> {
        let path = self.0.join("心思.json");
        let raw = fs::read(path).map_err(|e| e.to_string())?;
        let v: Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
        let mut ctx = Context::default();
        // The saved base belongs to the previous action, never to selection.
        v["base"].as_str().ok_or("missing base")?;
        for part in v["parts"].as_array().ok_or("missing parts")? {
            let key = part["key"].as_str().ok_or("missing key")?;
            let source = part["source"].as_str().ok_or("missing source")?;
            let mut items: Vec<ResponseItem> =
                serde_json::from_value(part["items"].clone()).map_err(|e| e.to_string())?;
            // Core emits content:null for None and omits an empty vector.
            // Restore the original wire shape without inventing reasoning text.
            for (raw, item) in part["items"].as_array().unwrap().iter().zip(&mut items) {
                if let ResponseItem::Reasoning { content, .. } = item
                    && raw.get("content").is_none()
                {
                    *content = Some(Vec::new());
                }
            }
            if ctx
                .parts
                .insert(key.into(), Part::new(source, items))
                .is_some()
            {
                return Err("duplicate part".into());
            }
        }
        if ctx.parts.is_empty() {
            return Err("empty record".into());
        }
        Ok(ctx)
    }
}

pub struct Thinking {
    archive: Archive,
    current: Snapshot,
    pub menu: Selector,
}

impl Thinking {
    pub fn open(dir: &Path) -> Result<Self, String> {
        Self::open_with_letters(dir, vec![], None)
    }
    pub fn open_with_letters(
        dir: &Path,
        people: Vec<String>,
        incoming: Option<crate::letter::Incoming>,
    ) -> Result<Self, String> {
        let dir = dir.canonicalize().map_err(|e| e.to_string())?;
        let root = dir
            .parent()
            .and_then(Path::parent)
            .ok_or("missing spirit")?;
        let text = fs::read_to_string(root.join("原点.md")).map_err(|e| e.to_string())?;
        let mut menu = Selector::default();
        menu.people = people;
        menu.offer("原点.md", "原点", Part::text("原点.md", "user", text))?;
        let archive = Archive(dir);
        let current = if archive
            .0
            .join("心思.json")
            .try_exists()
            .map_err(|e| e.to_string())?
        {
            archive.load()?.snapshot()
        } else {
            let initial = menu.initial()?;
            if let Some(letter) = incoming {
                let mut ctx = initial.context().clone();
                if !letter.in_system {
                    let notice = format!(
                        "[{}的来信]({})\n{}",
                        letter.from, letter.key, letter.summary
                    );
                    ctx.parts.insert(
                        "letter-link".into(),
                        Part::text(&letter.key, "user", notice),
                    );
                }
                menu.offer(
                    &letter.key,
                    &format!("{}的来信", letter.from),
                    Part::text(&letter.key, "user", letter.body),
                )?;
                ctx.snapshot()
            } else {
                initial
            }
        };
        Ok(Self {
            archive,
            current,
            menu,
        })
    }
    pub fn current(&self) -> &Snapshot {
        &self.current
    }
    pub fn path(&self) -> &Path {
        &self.archive.0
    }
    pub fn apply(&self, reply: &Reply) -> Result<Option<Self>, String> {
        self.apply_with_sender(reply, None)
    }
    pub fn apply_with_sender(
        &self,
        reply: &Reply,
        send: Option<&mut crate::letter::SendLetter<'_>>,
    ) -> Result<Option<Self>, String> {
        let Some((current, branch)) =
            self.menu
                .compose(&self.current, reply, Some(&self.archive), send)?
        else {
            return Ok(None);
        };
        let archive = if branch {
            let path = self
                .path()
                .parent()
                .unwrap()
                .join(ThreadId::new().to_string());
            fs::create_dir(&path).map_err(|e| e.to_string())?;
            fs::create_dir(path.join("思考")).map_err(|e| e.to_string())?;
            Archive(path)
        } else {
            self.archive.clone()
        };
        Ok(Some(Self {
            current,
            archive,
            menu: self.menu.clone(),
        }))
    }
}

/// One system-level context assembly for one Core request.
pub struct Action<'a> {
    mind: &'a Thinking,
    input: Snapshot,
}

impl<'a> Action<'a> {
    pub fn new(mind: &'a Thinking, system: &str) -> Self {
        let mut context = mind.current.context().clone();
        context.instructions = system.to_owned();
        Self {
            mind,
            input: context.snapshot(),
        }
    }

    pub fn input(&self) -> &Snapshot {
        &self.input
    }

    pub async fn run(
        &self,
        model: &ModelInfo,
        effort: ReasoningEffort,
        session: &mut ModelClientSession,
        telemetry: &SessionTelemetry,
        metadata: &CodexResponsesMetadata,
        trace: &InferenceTraceContext,
        observe: impl FnMut(&ResponseEvent),
    ) -> Result<Reply, String> {
        let outputs = self.mind.path().join("思考");
        fs::create_dir_all(&outputs).map_err(|e| e.to_string())?;
        let step = self.input.step(model, effort);
        let ctx = self.input.context();
        let parts = ctx
            .parts
            .iter()
            .map(|(key, part)| json!({"key":key,"source":part.source,"items":part.items.as_ref()}))
            .collect::<Vec<_>>();
        self.mind.archive
            .save(
                &self.mind.path().join("心思.json"),
                &json!({"model":model.slug,"effort":step.effort,"base":ctx.instructions,"parts":parts}),
            )
            .map_err(|e| format!("心思保存失败：{e}"))?;
        let reply = step
            .run(session, telemetry, metadata, trace, observe)
            .await
            .map_err(|e| e.to_string())?;
        self.mind
            .archive
            .save(
                &outputs.join(format!("{}.json", ThreadId::new())),
                &json!({"response_id":reply.response_id,"items":reply.items}),
            )
            .map_err(|e| format!("模型已返回，思考保存失败：{e}"))?;
        Ok(reply)
    }
}
