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

pub fn initialized(dir: &Path) -> io::Result<bool> {
    match fs::read_to_string(dir.join("脑海.json")) {
        Ok(text) => Ok(text.trim() != "null"),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

pub fn initialize(dir: &Path) -> io::Result<()> {
    let entries: std::collections::BTreeMap<String,String> =
        serde_json::from_str(include_str!("thought.json"))?;
    fs::create_dir_all(dir)?;
    for (name, text) in entries {
        let path = dir.join(&name);
        if name.ends_with('/') {
            fs::create_dir_all(path)?;
        } else if !path.try_exists()? {
            fs::File::create_new(path)?.write_all(text.as_bytes())?;
        }
    }
    Ok(())
}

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
        let path = self.0.join("脑海.json");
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
        Self::open_with_access(dir, people, incoming, Value::Null)
    }

    pub fn open_with_access(
        dir: &Path,
        people: Vec<String>,
        incoming: Option<crate::letter::Incoming>,
        access: Value,
    ) -> Result<Self, String> {
        let dir = dir.canonicalize().map_err(|e| e.to_string())?;
        let root = dir
            .parent()
            .and_then(Path::parent)
            .ok_or("missing spirit")?;
        let text = fs::read_to_string(root.join("原点.md")).map_err(|e| e.to_string())?;
        let mut menu = Selector::default();
        menu.people = people;
        menu.access = access;
        menu.offer("原点.md", "原点", Part::text("原点.md", "user", text))?;
        if let Some(letter) = incoming {
            menu.incoming(letter)?;
        }
        let archive = Archive(dir);
        let current = if initialized(&archive.0).map_err(|e| e.to_string())?
        {
            archive.load()?.snapshot()
        } else {
            menu.opening()?
        };
        Ok(Self {
            archive,
            current,
            menu,
        })
    }
    // A new action starts with its own tools. The previous heart remains the last
    // request's evidence until the next request is ready.
    pub fn reopen(&mut self) -> Result<(), String> {
        self.current = self.menu.opening()?;
        Ok(())
    }

    pub fn refresh_files(&mut self) -> Result<(), String> {
        let mut ctx = self.current.context().clone();
        let base = self.path().parent().and_then(Path::parent).ok_or("missing spirit")?;
        for (key, part) in &mut ctx.parts {
            if key == "原点.md" || (key.starts_with("../../往来/信件/") && key.ends_with("/正文.md")
                && key.split('/').nth(4).is_some_and(|id| ThreadId::from_string(id).is_ok())
                && key.split('/').count() == 6) {
                let text = fs::read_to_string(base.join(key)).map_err(|e| e.to_string())?;
                *part = Part::text(key, "user", text);
            }
        }
        self.current = ctx.snapshot();
        Ok(())
    }

    pub fn weave(&mut self, frame: &Value) -> Result<(), String> {
        let rows = frame["rows"].as_array().ok_or("missing heart materials")?;
        let mut ctx = Context::default();
        let current = self.current.context();
        let mut tail = Context::default();
        for (key, part) in &current.parts {
            if key == "tool" || key.starts_with("tool/") {
                ctx.parts.insert(key.clone(), part.clone());
            } else if !key.starts_with("心中/") {
                tail.parts.insert(key.clone(), part.clone());
            }
        }
        for (i, row) in rows.iter().enumerate() {
            let slot = row["slot"].as_str().ok_or("missing slot")?;
            let path = row["path"].as_str().ok_or("missing path")?;
            let text = row["text"].as_str().ok_or("missing source text")?;
            ctx.parts.insert(format!("心中/{slot}/{i}/{path}"), Part::text(path, "user", text));
        }
        ctx.parts.extend(tail.parts);
        self.current = ctx.snapshot();
        Ok(())
    }

    pub fn attach_images(&mut self, images: Vec<Value>) -> Result<(), String> {
        use codex_protocol::models::{ContentItem, ResponseInputItem};
        let opening = !initialized(&self.archive.0).map_err(|e| e.to_string())?;
        let mut ctx = self.current.context().clone();
        for (i, mut image) in images.into_iter().enumerate() {
            let key = format!("图像/{}", i + 1);
            let (image_ref, detail) = crate::view_image::take_image(&mut image)?;
            let item = ResponseInputItem::Message {
                role: "user".into(),
                content: vec![ContentItem::InputImage { image: image_ref, detail: Some(detail) }],
                phase: None,
            };
            let part = Part::new(&key, [ResponseItem::from(item)]);
            let label = format!("截图 {} × {}", image["width"], image["height"]);
            self.menu.offer(&key, &label, part.clone())?;
            if opening && image["send"] == true {
                ctx.parts.insert(key, part);
            }
        }
        self.current = ctx.snapshot();
        Ok(())
    }
    // Extend the existing snapshot only on first attachment. Preserve all earlier declarations.
    pub fn attach_project(&mut self, modes: &Value, vision: bool) -> Result<(), String> {
        let mut keys = Vec::new();
        for name in ["files", "view_image", "write_file", "apply_patch"] {
            if !vision && name == "view_image" { continue; }
            self.menu.access[name] = modes[name].clone();
            if modes[name] == "initial" { keys.push(name); }
        }
        let mut ctx = self.current.context().clone();
        if let crate::tools::Effect::Append(_, added, _) =
            crate::tools::discover(&self.menu, &ctx, Some(keys))? {
            ctx.parts.extend(added.parts);
            self.current = ctx.snapshot();
        }
        Ok(())
    }

    pub fn append_input(&mut self, round: i32, text: &str) {
        let mut ctx = self.current.context().clone();
        ctx.parts.insert(
            format!("input/{round}"),
            Part::text("追加输入", "user", text),
        );
        self.current = ctx.snapshot();
    }
    pub fn incoming(&mut self, id: &str, text: &str) {
        let mut ctx = self.current.context().clone();
        ctx.parts.insert(format!("inbox/{id}"), Part::text("工作台输入", "user", text));
        self.current = ctx.snapshot();
    }
    pub fn retain_answer(&mut self, round: i32, reply: &Reply) {
        let mut ctx = self.current.context().clone();
        ctx.parts.insert(format!("answer/{round}"), Part::new(&reply.response_id, reply.items.clone()));
        self.current = ctx.snapshot();
    }
    pub fn current(&self) -> &Snapshot {
        &self.current
    }
    pub fn path(&self) -> &Path {
        &self.archive.0
    }
    pub fn apply(&self, reply: &Reply) -> Result<Option<Self>, String> {
        self.apply_with_host(reply, None)
    }
    pub fn apply_with_host(
        &self,
        reply: &Reply,
        host: Option<&mut crate::tools::Host<'_>>,
    ) -> Result<Option<Self>, String> {
        self.dispatch(reply, host, &mut |_| Ok(()))
    }
    pub fn dispatch(
        &self,
        reply: &Reply,
        host: Option<&mut crate::tools::Host<'_>>,
        observe: &mut dyn FnMut(Value) -> Result<(), String>,
    ) -> Result<Option<Self>, String> {
        let Some((current, branch)) = crate::tools::dispatch(
            &self.menu,
            &self.current,
            reply,
            Some(&self.archive),
            host,
            observe,
        )?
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
            initialize(&path).map_err(|e| e.to_string())?;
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

    pub fn persist(&self, model: &ModelInfo, effort: &ReasoningEffort) -> Result<(), String> {
        let ctx = self.input.context();
        let parts = ctx
            .parts
            .iter()
            .map(|(key, part)| json!({"key":key,"source":part.source,"items":part.items.as_ref()}))
            .collect::<Vec<_>>();
        self.mind.archive
            .save(
                &self.mind.path().join("脑海.json"),
                &json!({"model":model.slug,"effort":effort,"base":ctx.instructions,"parts":parts}),
            )
            .map_err(|e| format!("脑海保存失败：{e}"))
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
        self.persist(model, &step.effort)?;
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
