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

fn restore_items(raw: &[Value]) -> Result<Vec<ResponseItem>, String> {
    let mut items: Vec<ResponseItem> = raw.iter()
        .map(|item| serde_json::from_value(item.clone()))
        .collect::<Result<_,_>>().map_err(|e| e.to_string())?;
    // Core emits content:null for None and omits an empty vector.
    for (raw, item) in raw.iter().zip(&mut items) {
        if let ResponseItem::Reasoning { content, .. } = item
            && raw.get("content").is_none()
        {
            *content = Some(Vec::new());
        }
    }
    Ok(items)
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
            let items = restore_items(part["items"].as_array().ok_or("missing items")?)?;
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

    /// Restore the completed request, not the parent's possibly newer live brain.
    /// Keep its native order and tool declarations, then append the response.
    pub fn inherit(&mut self, id: &str, request: &Value, reply: &Value) -> Result<(), String> {
        let mut prior = Context::default();
        let mut items = request["input"].as_array().ok_or("missing input")?.as_slice();
        let mut fresh = self.current.context().clone();
        for part in request["parts"].as_array().ok_or("missing parts")? {
            let key = part["key"].as_str().ok_or("missing key")?;
            let source = part["source"].as_str().ok_or("missing source")?;
            let count = part["count"].as_u64().ok_or("missing count")? as usize;
            let (slice, tail) = items.split_at_checked(count).ok_or("missing parent items")?;
            items = tail;
            // A tool loaded later in the parent may now be unavailable (e.g.
            // a project directory) or already present in the new declaration.
            if let Some(name)=key.strip_prefix("tool/"){
                // Bind inherited capabilities to this action's namespace, recipients and settings.
                if let Some(t)=crate::tools::TOOLS.iter().find(|t|t.name==name&&t.mode(&self.menu)=="deferred"){
                    let member=crate::tools::member(&self.menu,t)?;
                    if prior.parts.insert(key.into(),Part::new(name,[member])).is_some(){
                        return Err("duplicate inherited tool".into())
                    }
                }
                continue;
            }
            let mut material = Part::new(source, restore_items(slice)?);
            // Freshly selected parts shared by both thoughts need only one copy.
            // A different current self follows the historical self at the tail.
            let key = if key == "tool" {
                // A newly created thought can change the address enum. The new
                // declaration takes precedence over cache affinity in that case.
                material = fresh.parts.shift_remove(key).ok_or("missing current tools")?;
                key.to_string()
            } else if fresh.parts.get(key).is_some_and(|p| p.items == material.items) {
                fresh.parts.shift_remove(key);
                key.to_string()
            } else if key.starts_with("心中/a01/") && source == "自我.md" && let Some(i) = fresh.parts.iter()
                .position(|(k,p)| k.starts_with("心中/a01/") && p.source == source && p.items == material.items)
            {
                fresh.parts.shift_remove_index(i).unwrap().0
            } else if key.starts_with("心中/") || key == "原点.md" || key.starts_with("../../") {
                format!("history/{id}/{key}")
            } else {
                key.to_string()
            };
            if prior.parts.insert(key, material).is_some() {
                return Err("duplicate parent part".into());
            }
        }
        if !items.is_empty() || !prior.parts.contains_key("tool") {
            return Err("invalid parent input".into());
        }
        let output = restore_items(reply["items"].as_array().ok_or("missing reply")?)?;
        prior.parts.insert(format!("parent/{id}"), Part::new("母思维输出", output));
        prior.parts.extend(fresh.parts);
        self.current = prior.snapshot();
        Ok(())
    }

    // Retry actions can restart their round count inside an older snapshot.
    // Preserve the original keys and append each new occurrence in arrival order.
    fn append_material(&mut self, key: String, part: Part) {
        let mut ctx = self.current.context().clone();
        let mut unique = key.clone();
        let mut occurrence = 1;
        while ctx.parts.contains_key(&unique) {
            occurrence += 1;
            unique = format!("{key}/{occurrence}");
        }
        ctx.parts.insert(unique, part);
        self.current = ctx.snapshot();
    }

    pub fn dialogue_input(&mut self, id: &str, text: &str) {
        self.append_material(format!("inbox/dialogue/{id}"), Part::text("对方发言", "user", text));
    }

    pub fn stage_context(&mut self, id: &str, text: &str) {
        self.append_material(format!("stage/{id}"), Part::text("小剧场", "developer", text));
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
        let mut selected = indexmap::IndexMap::new();
        let current = self.current.context();
        for (i, row) in rows.iter().enumerate() {
            let slot = row["slot"].as_str().ok_or("missing slot")?;
            let path = row["path"].as_str().ok_or("missing path")?;
            let text = row["text"].as_str().ok_or("missing source text")?;
            selected.insert(format!("心中/{slot}/{i}/{path}"), Part::text(path, "user", text));
        }
        // Keep deferred tools after their loading exchange and preserve inherited
        // prefixes only while every selected file and event is unchanged.
        if current.parts.iter().filter(|(k, _)| k.starts_with("心中/"))
            .map(|(k, p)| (k, &p.source, &p.items))
            .eq(selected.iter().map(|(k, p)| (k, &p.source, &p.items))) {
            return Ok(());
        }
        let mut ctx = Context::default();
        let mut tail = Context::default();
        for (key, part) in &current.parts {
            if key == "tool" || key.starts_with("tool/") {
                ctx.parts.insert(key.clone(), part.clone());
            } else if !key.starts_with("心中/") {
                tail.parts.insert(key.clone(), part.clone());
            }
        }
        ctx.parts.extend(selected);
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
        self.append_material(
            format!("input/{round}"),
            Part::text("追加输入", "user", text),
        );
    }
    pub fn incoming(&mut self, id: &str, text: &str) {
        let mut ctx = self.current.context().clone();
        ctx.parts.insert(format!("inbox/{id}"), Part::text("工作台输入", "user", text));
        self.current = ctx.snapshot();
    }
    pub fn retain_answer(&mut self, round: i32, reply: &Reply) {
        self.append_material(format!("answer/{round}"), Part::new(&reply.response_id, reply.items.clone()));
    }
    pub fn current(&self) -> &Snapshot {
        &self.current
    }
    /// A manual edit acts on the paused snapshot, without inventing a model call.
    pub fn edit_pause(&self, name:&str, args:&Value) -> Result<Value,String>{
        use crate::{abilities,tools::{Call,Effect,visible}};
        let current=self.current.context();
        if !matches!(name,"inspect_context"|"trace_back"|"revise_context"|"discover"|"examine"|"load")
            || !visible(current).contains(&name) {return Err("当前暂停点没有此操作".into())}
        let (ctx,result)=match abilities::run(&self.menu,name,Call{id:"web",args,current,archive:None,host:None})?{
            Effect::Revised(ctx,result)=>(ctx,result),
            Effect::Append(result,added,false) if name=="load"=>{
                let mut ctx=current.clone();
                ctx.parts.extend(added.parts);
                (ctx,result)
            }
            Effect::Append(result,_,false)=>return Ok(json!({"result":result})),
            _=>return Err("此操作无法应用到暂停点".into())
        };
        Ok(json!({"result":result,"parts":parts(&ctx)}))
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
    schema: Option<&'a Value>,
    prepared: Option<&'a (dyn Fn() + Sync)>,
}

impl<'a> Action<'a> {
    pub fn new(mind: &'a Thinking, system: &str) -> Self {
        let mut context = mind.current.context().clone();
        context.instructions = system.to_owned();
        Self {
            mind,
            input: context.snapshot(),
            schema: None,
            prepared: None,
        }
    }

    pub fn output_schema(mut self, schema: Option<&'a Value>) -> Self {
        self.schema = schema;
        self
    }

    pub fn input(&self) -> &Snapshot {
        &self.input
    }

    /// The workbench consumes deliveries on this signal. A pause only persists.
    pub fn on_prepared(mut self, notify: &'a (dyn Fn() + Sync)) -> Self {
        self.prepared = Some(notify);
        self
    }

    pub fn persist(&self, model: &ModelInfo, effort: &ReasoningEffort) -> Result<(), String> {
        self.save_input(&model.slug, effort)
    }

    fn save_input(&self, model: &str, effort: &ReasoningEffort) -> Result<(), String> {
        let ctx = self.input.context();
        let parts = parts(ctx);
        let mut saved = json!({"model":model,"effort":effort,"base":ctx.instructions,"parts":parts});
        if let Some(schema) = self.schema { saved["output_schema"] = schema.clone(); }
        self.mind.archive
            .save(&self.mind.path().join("脑海.json"), &saved)
            .map_err(|e| format!("脑海保存失败：{e}"))
    }

    fn prepare(&self, model: &str, effort: &ReasoningEffort) -> Result<PathBuf, String> {
        let outputs = self.mind.path().join("思考");
        fs::create_dir_all(&outputs).map_err(|e| e.to_string())?;
        self.save_input(model, effort)?;
        if let Some(notify) = self.prepared {
            notify();
        }
        Ok(outputs)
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
        let mut step = self.input.step(model, effort);
        step.prompt.output_schema = self.schema.cloned();
        let outputs = self.prepare(&model.slug, &step.effort)?;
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

fn parts(ctx:&Context)->Vec<Value>{
    ctx.parts.iter().map(|(key,part)|json!({"key":key,"source":part.source,"items":part.items.as_ref()})).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (tempfile::TempDir, Thinking) {
        // Exercise atomic replacement on the workspace volume. A virtualized
        // Windows TEMP can create files but reject rename-over-existing.
        let root = tempfile::tempdir_in(Path::new(file!()).parent().unwrap()).unwrap();
        let dir = root.path().join("思维/启蒙");
        initialize(&dir).unwrap();
        fs::write(root.path().join("原点.md"), "原点").unwrap();
        let mind = Thinking::open_with_access(&dir, vec![], None, json!({"lingyu":true})).unwrap();
        (root, mind)
    }

    fn reply(id: &str, items: Vec<ResponseItem>) -> Reply {
        Reply {
            response_id: id.into(), items, server_model: None, usage: None,
            usage_metadata: None, reasoning_removals: None, end_turn: None,
        }
    }

    #[test]
    fn delivery_ack_requires_a_saved_brain() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let (_root, mind) = fixture();
        let brain = mind.path().join("脑海.json");
        let count = AtomicUsize::new(0);
        let notify = || {
            let saved: Value = serde_json::from_slice(&fs::read(&brain).unwrap()).unwrap();
            assert_eq!(saved["base"], "本次");
            count.fetch_add(1, Ordering::SeqCst);
        };
        let action = Action::new(&mind, "本次").on_prepared(&notify);
        action.save_input("test", &ReasoningEffort::Low).unwrap();
        assert_eq!(count.load(Ordering::SeqCst), 0);
        action.prepare("test", &ReasoningEffort::Low).unwrap();
        assert_eq!(count.load(Ordering::SeqCst), 1);
        fs::remove_file(&brain).unwrap();
        fs::create_dir(&brain).unwrap();
        assert!(action.prepare("test", &ReasoningEffort::Low).is_err());
        assert_eq!(count.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn retry_round_numbers_do_not_replace_earlier_materials() {
        let (_root, mut mind) = fixture();
        for id in ["first", "retry", "again"] {
            mind.append_input(2, id);
            mind.retain_answer(1, &reply(id, vec![]));
            mind.stage_context("补正/1", id);
            Action::new(&mind, "试跑").save_input("test", &ReasoningEffort::Low).unwrap();
            mind = Thinking::open(mind.path()).unwrap();
        }
        let rows = parts(mind.current().context());
        assert_eq!(rows.len(), 10);
        for (i, id) in ["first", "retry", "again"].iter().enumerate() {
            let n = 1 + i * 3;
            assert_eq!(rows[n]["items"][0]["content"][0]["text"], *id);
            assert_eq!(rows[n+1]["source"], *id);
            assert_eq!(rows[n+2]["items"][0]["content"][0]["text"], *id);
        }
        assert_eq!(rows[1]["key"], "input/2");
        assert_eq!(rows[2]["key"], "answer/1");
        assert_eq!(rows[3]["key"], "stage/补正/1");
    }

    #[test]
    fn deferred_load_preserves_prefix_until_files_or_events_change() {
        let (_root, mut mind) = fixture();
        let mut frame = json!({"rows":[
            {"slot":"a01","path":"自我.md","text":"原自我"},
            {"slot":"z99","path":"新事件/2","text":"旧事件"}
        ]});
        mind.weave(&frame).unwrap();
        let before = parts(mind.current().context());
        let load = serde_json::from_value(json!({
            "type":"function_call","namespace":"ability","name":"load","call_id":"1",
            "arguments":json!({"能力":["clock_now"]}).to_string()
        })).unwrap();
        let mut next = mind.apply(&reply("one", vec![load])).unwrap().unwrap();
        next.weave(&frame).unwrap();
        let after = parts(next.current().context());
        assert_eq!(&after[..before.len()], &before);
        assert_eq!(after[before.len()]["key"], "call/1");
        assert_eq!(after[before.len()+1]["key"], "tool/clock_now");
        frame["rows"][0]["text"] = json!("新自我");
        next.weave(&frame).unwrap();
        frame["rows"][1]["text"] = json!("同刻新内容");
        next.weave(&frame).unwrap();
        let changed = next.current().context();
        assert_eq!(json!(changed.parts["心中/a01/0/自我.md"].items.as_ref())[0]["content"][0]["text"], "新自我");
        assert_eq!(json!(changed.parts["心中/z99/1/新事件/2"].items.as_ref())[0]["content"][0]["text"], "同刻新内容");
        frame["rows"][1]["path"] = json!("新事件/3");
        next.weave(&frame).unwrap();
        assert!(!next.current().context().parts.contains_key("心中/z99/1/新事件/2"));
        assert!(next.current().context().parts.contains_key("心中/z99/1/新事件/3"));
    }
}
