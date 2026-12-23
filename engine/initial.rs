//! Initial and incoming-letter thoughts share the same Core request loop.
use super::*;
#[path = "wire.rs"]
pub(crate) mod wire;
#[path = "stage.rs"]
mod stage;
use std::io::Write;
fn event(e: &ResponseEvent) -> Value {
    match e {
        ResponseEvent::Created { response_id } => json!(["created", response_id]),
        ResponseEvent::ServerModel(m) => json!(["model", m]),
        ResponseEvent::OutputTextDelta(t) => json!(["text", t]),
        ResponseEvent::ToolCallInputDelta {
            item_id,
            call_id,
            delta,
        } => json!(["arguments", item_id, call_id, delta]),
        ResponseEvent::OutputItemAdded(i) => json!(["added", i.item_type()]),
        ResponseEvent::OutputItemDone(i) => json!(["item", i.item_type()]),
        ResponseEvent::RateLimits(r) => json!(["limits", r]),
        ResponseEvent::Completed {
            response_id,
            token_usage,
            end_turn,
            reasoning_removals,
            ..
        } => json!(["completed", response_id, token_usage, end_turn, lingyu_step::removal_counts(reasoning_removals.as_ref())]),
        ResponseEvent::ReasoningSummaryDone { text, .. } => json!(["summary", text]),
        _ => Value::Null,
    }
}
use codex_core::CodexResponsesMetadata;
use codex_protocol::openai_models::ModelInfo;
use lingyu_step::letter::Incoming;
use lingyu_step::mind::{Action, Thinking};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    time::SystemTime,
};

const ROOT: &str = "../灵域·AI-数据";

#[cfg(context_skill)]
pub fn manual() -> std::result::Result<Value,String> {
    let req:Value=serde_json::from_reader(std::io::stdin()).map_err(|e|e.to_string())?;
    let path=Path::new(req["thought"].as_str().ok_or("missing thought")?);
    let letter=req["letter"].as_object().map(|l|Incoming{
        in_system:req["inSystem"]==true,
        key:l["link"].as_str().unwrap_or_default().into(),
        from:l["from"].as_str().unwrap_or_default().into(),
        summary:l["summary"].as_str().unwrap_or_default().into(),
        body:l["body"].as_str().unwrap_or_default().into(),
    });
    let mut access=req["access"].clone();
    access["lingyu"]=json!(true);
    let people=serde_json::from_value(req["people"].clone()).map_err(|e|e.to_string())?;
    let mut mind=Thinking::open_with_access(path,people,letter,access)?;
    if let Some(images)=req["images"].as_array(){mind.attach_images(images.clone())?;}
    mind.edit_pause(req["tool"].as_str().ok_or("missing operation")?,&req["args"])
}

pub struct Initial {
    pub thread: ThreadId,
    pub ancestry: Option<(ThreadId, ThreadId)>,
    stage: Option<stage::Stage>,
    baseline: Option<Value>,
    variant: bool,
    timeout_secs: u64,
    segment: Segment,
    path: PathBuf,
    dir: PathBuf,
    prompt: String,
    people: Vec<String>,
    access: Value,
    attached: Option<Value>,
    letter: Option<Incoming>,
    planned: bool,
    weave: bool,
}

fn spirit(root: &Path, name: &str) -> Result<PathBuf> {
    if name.is_empty()
        || name == "默认"
        || !name
            .chars()
            .all(|c| c.is_alphanumeric() || "_-· ".contains(c))
    {
        return Err("invalid spirit");
    }
    Ok(root.join("灵").join(name).join("思维/启蒙"))
}

fn save(path: &Path, value: &Value) -> Result<()> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, serde_json::to_vec_pretty(value).unwrap())
        .and_then(|_| fs::rename(tmp, path))
        .map_err(|_| "evidence write")
}

#[path = "segment.rs"]
mod segment;
use segment::Segment;

enum Target<'a> {
    Live(&'a ModelClient, &'a SessionTelemetry, &'a CodexResponsesMetadata),
    Preview(Value),
}

impl Initial {
    pub fn open(args: &[String], id: ThreadId) -> Result<Self> {
        let stage_root = std::env::var_os("LINGYU_STAGE_ROOT").map(PathBuf::from);
        if let Some(root) = &stage_root && (!root.is_absolute() || args[0] != "--workbench") {
            return Err("invalid scene root");
        }
        let root = stage_root.as_deref().unwrap_or(Path::new(ROOT));
        let base = root.join("行动");
        let mut stage = None;
        let mut thread = id;
        let mut baseline = None;
        let mut variant = false;
        let mut timeout_secs = 90;
        let mut people = vec![];
        let mut access = Value::Null;
        let mut attached = None;
        let mut letter = None;
        let mut planned = false;
        let mut weave = false;
        let mut segment = Segment::default();
        let (path, dir, prompt) = if args[0] == "--workbench" {
            let key = &args[1];
            if key.len() != 36 || !key.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
                return Err("invalid trial");
            }
            let receive = base.join(format!("收信-{key}"));
            let wake = base.join(format!("唤醒-{key}"));
            let path = if wake.is_dir() { wake } else if receive.is_dir() {
                receive
            } else {
                base.join(format!("启蒙-{key}"))
            };
            let spec: Value = serde_json::from_slice(
                &fs::read(path.join("行动.json")).map_err(|_| "missing action")?,
            )
            .map_err(|_| "invalid action")?;
            weave = spec["weave"] == true;
            access = lingyu_step::tools::action_access(
                spec["toolAccess"].clone(), spec["toolEdition"] == "lingyu", &spec["stage"],
            );
            if stage_root.is_some() || spec.get("stage").is_some() {
                if stage_root.is_none() || spec["mode"] != "wake" || !spec["stage"].is_object() || !access.is_object() {
                    return Err("wrong scene scope");
                }
                stage = Some(stage::Stage::open(&base, key, &spec)?);
            }
            if spec["pause"]["after"].is_number()
                && spec["environment"]["attachedAfter"] == spec["pause"]["after"] {
                attached = Some(access.clone());
            }
            timeout_secs = spec["timeout"].as_u64().unwrap_or(90);
            if !(1..=90).contains(&timeout_secs) {
                return Err("invalid timeout");
            }
            if let Some(names) = spec.get("people") {
                people = serde_json::from_value(names.clone()).map_err(|_| "invalid recipients")?;
            }
            let mut dir = match spec["mode"].as_str() {
                Some("letter") => {
                    let name = spec["name"].as_str().ok_or("missing spirit")?;
                    let initial = spirit(root,name)?;
                    letter = Some(read_letter(key, name, spec["letterInSystem"] == true)?);
                    initial.with_file_name(key)
                }
                Some("trial") => path.join("思维/启蒙"),
                Some("wake") => {
                    planned = true;
                    let title = spec["thought"].as_str().ok_or("missing thought")?;
                    if !matches!(title, "启蒙" | "梳理印象") && ThreadId::from_string(title).is_err() {
                        return Err("invalid wake target");
                    }
                    spirit(root,spec["name"].as_str().ok_or("missing spirit")?)?.with_file_name(title)
                }
                Some("first") => spirit(root,spec["name"].as_str().ok_or("missing spirit")?)?,
                _ => return Err("invalid action mode"),
            };
            let prompt = fs::read_to_string(path.join("系统提示词.txt"))
                .map_err(|_| "missing system text")?;
            segment = Segment::read(&spec, &path, &mut dir, &mut thread)?;
            if !info_matches(args, &spec)
                || path.join(format!("请求-{:02}.json",segment.after+1)).exists()
                || fs::read(path.join("原点.md")).map_err(|_| "missing origin")?
                    != fs::read(dir.join("../../原点.md")).map_err(|_| "missing spirit origin")?
            {
                return Err("changed or repeated action");
            }
            variant = spec["variantOf"].is_string();
            if segment.after == 0 && let Some(previous) = spec["variantOf"].as_str().or(spec["retryOf"].as_str()) {
                let round = if variant { 1 } else { spec["retryRound"].as_u64().ok_or("missing retry round")? };
                let stage_retry = stage.is_some() && !variant;
                if (!stage_retry && spec["mode"] != "trial") || !(1..=i32::MAX as u64).contains(&round)
                    || previous.len() != 36 || !previous.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
                    return Err("invalid retry source");
                }
                let prefix = if stage_retry { "唤醒" } else { "启蒙" };
                let folder = base.join(format!("{prefix}-{previous}"));
                let source = folder.join(format!("请求-{round:02}.json"));
                let prior: Value = serde_json::from_slice(&fs::read(source)
                    .map_err(|_| "missing retry request")?).map_err(|_| "invalid retry request")?;
                if stage_retry {
                    let old: Value = serde_json::from_slice(&fs::read(folder.join("行动.json"))
                        .map_err(|_| "missing retry action")?).map_err(|_| "invalid retry action")?;
                    if old["mode"] != "wake" || !old["stage"].is_object() || old["name"] != spec["name"]
                        || old["status"] != "failed" || old["stage"]["parent"] != spec["stage"]["parent"]
                        || !prior["thread_id"].is_string() || prior["thought"] != spec["thought"]
                        || folder.join(format!("回执-{round:02}.json")).exists()
                        || folder.join(format!("请求-{:02}.json", round+1)).exists()
                    {
                        return Err("unsafe scene retry");
                    }
                }
                // Older requests only expose the originating thread in the wire trace.
                let recorded = prior["thread_id"].as_str();
                let observed = spec["retryThread"].as_str();
                if recorded.is_some() && observed.is_some() && recorded != observed {
                    return Err("retry thread mismatch");
                }
                if let Some(original) = recorded.or(observed) {
                    thread = ThreadId::from_string(original).map_err(|_| "invalid retry thread")?;
                }
                if variant && recorded.or(observed).is_none() {
                    return Err("missing comparison thread");
                }
                baseline = Some(prior);
            }
            (path, dir, prompt)
        } else {
            let path = base.join(format!("启蒙-{id}"));
            let real = if args.len() > 1 {
                spirit(root,&args[1])?
            } else {
                Path::new("../灵域·AI/灵/默认/思维/启蒙").to_path_buf()
            };
            let dir = if args.len() == 2 {
                real.clone()
            } else {
                path.join("思维/启蒙")
            };
            let prompt = args.get(2).cloned().unwrap_or_default();
            fs::create_dir_all(&path).map_err(|_| "create evidence")?;
            if dir != real {
                lingyu_step::mind::initialize(&dir).map_err(|_| "create trial")?;
                fs::copy(real.join("../../自我.md"), path.join("自我.md")).map_err(|_| "copy self")?;
            }
            fs::copy(real.join("../../原点.md"), path.join("原点.md"))
                .map_err(|_| "copy origin")?;
            fs::write(path.join("系统提示词.txt"), &prompt).map_err(|_| "save system")?;
            (path, dir, prompt)
        };
        if !dir.is_dir() || (!planned || segment.after > 0) && lingyu_step::mind::initialized(&dir).map_err(|_| "read mind")? != (segment.after > 0 || baseline.is_some() && !variant) {
            return Err("not a fresh thought");
        }
        Ok(Self {
            thread,
            ancestry: stage.as_ref().map(stage::Stage::ancestry).transpose()?.flatten(),
            stage,
            baseline,
            variant,
            timeout_secs,
            segment,
            path,
            dir,
            prompt,
            people,
            access,
            attached,
            letter,
            planned,
            weave,
        })
    }

    pub async fn run(
        self,
        client: &ModelClient,
        info: &ModelInfo,
        effort: ReasoningEffort,
        telemetry: &SessionTelemetry,
        meta: &CodexResponsesMetadata,
    ) -> Result<()> {
        self.execute(info, effort, Target::Live(client, telemetry, meta)).await
    }

    pub async fn preview_opening(self, info: &ModelInfo, effort: ReasoningEffort) -> Result<()> {
        if !self.weave || self.segment.after != 0 || self.baseline.is_some()
            || self.stage.as_ref().is_none_or(|s| s.schema.is_some()) {
            return Err("expected a fresh scene opening");
        }
        let mut line = String::new();
        std::io::stdin().read_line(&mut line).map_err(|_| "missing preview frame")?;
        let frame: Value = serde_json::from_str(&line).map_err(|_| "invalid preview frame")?;
        if !frame["tick"].is_u64() { return Err("missing preview tick"); }
        self.execute(info, effort, Target::Preview(frame)).await
    }

    async fn execute(self, info: &ModelInfo, effort: ReasoningEffort, target: Target<'_>) -> Result<()> {
        let vision = info.input_modalities.contains(&codex_protocol::openai_models::InputModality::Image);
        let access = lingyu_step::tools::model_access(self.access, vision);
        let mut mind = Thinking::open_with_access(&self.dir, self.people, self.letter, access)
            .map_err(|_| "open thought")?;
        if self.planned && self.segment.after == 0 && self.baseline.is_none() {
            mind.reopen().map_err(|_| "open wake context")?;
        }
        if let Some(modes) = self.attached {
            mind.attach_project(&modes, vision).map_err(|_| "resume project tools")?;
        }
        let images = self.path.join("图像.json");
        if images.try_exists().map_err(|_| "check images")? {
            if !vision { return Err("model does not support images"); }
            let data = fs::read(images).map_err(|_| "read images")?;
            mind.attach_images(serde_json::from_slice(&data).map_err(|_| "invalid images")?)
                .map_err(|_| "attach images")?;
        }
        let mut session = None;
        let mut seen = std::collections::HashSet::new();
        let start = Instant::now();
        let stop = self.path.join("停止.json");
        let segment = &self.segment;
        let mut stage = self.stage;
        if let Some(scene) = &mut stage { scene.resume(&self.path, segment.after)?; }
        let schema = stage.as_ref().and_then(|s| s.schema.clone());
        for n in segment.after + 1..=segment.after + segment.steps {
            if stop.exists() { return Err("stopped before request"); }
            let mut tick = None;
            if self.weave && (self.baseline.is_none() || self.variant || n > 1) {
                let frame = match &target {
                    Target::Preview(value) => value.clone(),
                    Target::Live(..) => exchange("heart", json!({"round":n,"thought":mind.path().file_name().unwrap().to_string_lossy()}))
                        .map_err(|_| "heart boundary failed")?,
                };
                if let Some(error) = frame["error"].as_str() {
                    eprintln!("{error}");
                    return Err("heart unavailable");
                }
                tick = frame["tick"].as_u64();
                mind.refresh_files().map_err(|_| "cannot refresh selected files")?;
                if frame["active"] == true {
                    mind.weave(&frame).map_err(|_| "invalid heart materials")?;
                }
                if n > 1 && let Some(update) = frame["scene_update"].as_str() {
                    mind.stage_context(&format!("现场/{}/{n}",self.path.file_name().unwrap().to_string_lossy()),update);
                }
            }
            if !self.weave {
                let root = mind.path().join("../..");
                let mut rows = Vec::new();
                for (slot, path) in [("a00", "原点.md"), ("a01", "自我.md")] {
                    if n > 1 && slot == "a00" { continue; }
                    let text = fs::read_to_string(root.join(path)).map_err(|_| "missing required material")?;
                    rows.push(json!({"slot":slot,"path":path,"text":text}));
                }
                mind.weave(&json!({"rows":rows})).map_err(|_| "invalid heart materials")?;
            }
            if segment.interactive && n > 1 {
                let inbox = boundary(n, false)?;
                for entry in inbox.as_array().ok_or("invalid queued input")? {
                    mind.incoming(entry["id"].as_str().ok_or("missing input id")?,
                        entry["text"].as_str().ok_or("missing input text")?);
                }
            }
            if n == segment.after + 1 && !segment.text.is_empty() {
                mind.append_input(n, &segment.text);
            }
            if n == 1 && let Some(scene) = &mut stage {
                // The saved input already includes the parent, scene, and all earlier tool results.
                if let Some(prior) = &self.baseline {
                    tick = prior["tick"].as_u64();
                } else {
                    scene.prepare(&mut mind)?;
                }
            }
            let prepared = || println!("request={n}");
            let action = Action::new(&mind, &self.prompt)
                .output_schema(schema.as_ref())
                .on_prepared(&prepared);
            if !action.input().context().parts.iter().any(|(k,p)| k.starts_with("心中/a01/") && p.source == "自我.md") {
                return Err("missing required self");
            }
            let preview = action.input().step(info, effort.clone());
            let input =
                json!({"base":preview.prompt.base_instructions.text,"input":preview.prompt.input});
            if !seen.insert(input.to_string()) {
                println!("repeated input");
                return Ok(());
            }
            let since = Instant::now();
            let mut request = json!({"at":now(),"thread_id":self.thread,"model":info.slug,"effort":effort,
                "timeout_seconds":self.timeout_secs,"stage":"before_core","lite":info.use_responses_lite,"context_window":info.context_window,
                "modalities":info.input_modalities,"summary":preview.summary,"service_tier":preview.service_tier,
                "thought":mind.path().file_name().unwrap().to_string_lossy(),
                "tools":lingyu_step::tools::inventory(&mind.menu, action.input()),
                "keys":action.input().context().parts.keys().collect::<Vec<_>>(),
                "parts":action.input().context().parts.iter().map(|(key,p)|
                    json!({"key":key,"source":p.source,"count":p.items.len()})).collect::<Vec<_>>(),
                "base":input["base"],"input":input["input"]});
            if let Some(tick) = tick { request["tick"] = json!(tick); }
            if let Some((session,parent)) = self.ancestry {
                request["session_id"] = json!(session);
                request["parent_thread_id"] = json!(parent);
            }
            if let Some(schema) = &schema {
                request["output_schema"] = schema.clone();
                request["corrections_left"] = json!(stage.as_ref().unwrap().remaining());
            }
            if n == 1 && let Some(previous) = &self.baseline {
                if stage.is_some() {
                    for key in ["thread_id","session_id","parent_thread_id","thought","parts","tools",
                                "output_schema","corrections_left","tick"] {
                        if request.get(key) != previous.get(key) {
                            eprintln!("场内重发与原请求不一致：{key}");
                            return Err("scene retry mismatch");
                        }
                    }
                }
                for key in ["model","effort","summary","service_tier","lite","base","keys","input"] {
                    if self.variant && key == "base" { continue; }
                    if request.get(key) != previous.get(key) {
                        eprintln!("恢复后与原请求不一致：{key}");
                        return Err("retry mismatch");
                    }
                }
            }
            let Target::Live(client, telemetry, meta) = target else {
                println!("{request}");
                return Ok(());
            };
            save(&self.path.join(format!("请求-{n:02}.json")), &request)?;
            let mut file = fs::File::create(self.path.join(format!("事件-{n:02}.jsonl")))
                .map_err(|_| "event file")?;
            let failed = std::cell::Cell::new(false);
            let mut record = |data: Value| {
                if !data.is_null() {
                    let line = json!({"at":now(),"ms":since.elapsed().as_millis(),"event":data})
                        .to_string()
                        + "\n";
                    if file.write_all(line.as_bytes()).is_err() { failed.set(true); }
                }
            };
            record(json!(["prepared"]));
            if segment.after > 0 && n == segment.after + 1 {
                record(json!(["resumed", segment.after, segment.steps, !segment.text.is_empty()]));
            }
            if failed.get() { return Err("incomplete event log"); }
            let capture = wire::Capture::new(&self.path, n, &info.slug)?;
            let trace = capture.context();
            let result = tokio::select! {
                biased;
                _ = async {
                    while !stop.exists() {
                        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
                    }
                } => Err("手动停止".to_string()),
                response = tokio::time::timeout(
                std::time::Duration::from_secs(self.timeout_secs),
                action.run(
                    info,
                    effort.clone(),
                    session.get_or_insert_with(|| client.new_session()),
                    telemetry,
                    meta,
                    &trace,
                    |e| {
                        record(event(e));
                        if let ResponseEvent::OutputTextDelta(text) = e {
                            println!("delta={}", json!(text))
                        }
                    },
                ),
            )
            => response.unwrap_or_else(|_| {
                Err(format!(
                    "单次推理超时（{} 秒），未自动重试",
                    self.timeout_secs
                ))
            }),
            };
            drop(trace);
            if result.is_err() {
                record(json!(["local_end"]));
            }
            match capture.read(result.is_err()).await {
                Ok(rows) => {
                    for mut row in rows {
                        wire::annotate(&mut row, action.input());
                        record(row)
                    }
                }
                Err(reason) => record(json!(["trace_error", reason])),
            }
            let reply = result.map_err(|e| {
                record(json!(["failed", e.chars().take(230).collect::<String>()]));
                eprintln!("{}", e.chars().take(230).collect::<String>());
                "sampling failed"
            })?;
            let report = json!({"at":now(),"elapsed_ms":segment.elapsed + start.elapsed().as_millis(),"duration_ms":since.elapsed().as_millis(),
                "model":info.slug,"server_model":reply.server_model,"effort":effort,"response_id":reply.response_id,
                "end_turn":reply.end_turn,"usage":reply.usage,"items":reply.items,
                "reasoning_removals":lingyu_step::removal_counts(reply.reasoning_removals.as_ref())});
            save(&self.path.join(format!("回执-{n:02}.json")), &report)?;
            record(json!(["receipt_saved"]));
            if failed.get() {
                return Err("incomplete event log");
            }
            println!("round={n} usage={}", report["usage"]);
            if reply.end_turn == Some(false)
                && !reply
                    .items
                    .iter()
                    .any(|item| matches!(item, ResponseItem::FunctionCall { .. }))
            {
                return Err("incomplete response");
            }
            if stop.exists() { return Err("stopped before tools"); }
            let mut activation = None;
            let mut silent = false;
            let result = mind.dispatch(&reply, Some(&mut host_tool), &mut |event| {
                if event[0] == "tool_end" && event[2] == "stage_action" && event[3] == true
                    && event[4]["silence"] == true {
                    silent = true;
                }
                if event[0] == "tool_end" && event[2] == "environment" && event[3] == true
                    && event[4]["activated"].is_object() {
                    activation = Some(event[4]["activated"].clone());
                }
                if (event[0] == "tool_begin" || event[0] == "tool_step") && stop.exists() {
                    record(json!(["tool_rejected",event[1],"stopped",event[2]]));
                    return Err("stopped before tool".into());
                }
                record(event);
                if failed.get() { return Err("incomplete event log".into()); }
                Ok(())
            });
            if let Ok(Some(next)) = &result && next.path() != mind.path() {
                record(json!(["branch", mind.path().file_name().unwrap().to_string_lossy(), next.path().file_name().unwrap().to_string_lossy()]));
            }
            if failed.get() { return Err("incomplete event log"); }
            let (mut next, pause) = match result.map_err(|e| {
                eprintln!("{e}");
                "compose failed"
            })? {
                Some(_) if silent => return Ok(()),
                Some(next) => (next, segment.pause(&self.path, n)),
                None if schema.is_some() => {
                    let Some(reason) = stage.as_mut().unwrap().verdict(&self.path, &reply.items)? else {
                        record(json!(["judgment_saved"]));
                        return Ok(());
                    };
                    record(json!(["judgment_correction",reason]));
                    mind.retain_answer(n, &reply);
                    mind.stage_context(&format!("补正/{n}"), &reason);
                    (mind, segment.pause(&self.path, n))
                }
                None if segment.interactive && boundary(n, true)? == true => {
                    mind.retain_answer(n, &reply);
                    (mind, Some("input"))
                }
                None => return Ok(()),
            };
            if let Some(modes) = activation {
                next.attach_project(&modes, vision).map_err(|_| "activate project tools")?;
            }
            if let Some(reason) = pause {
                let thought = next.path().file_name().unwrap().to_string_lossy();
                Action::new(&next, &self.prompt).output_schema(schema.as_ref()).persist(info, &effort)
                    .map_err(|_| "cannot save next input")?;
                record(json!(["paused", reason, thought]));
                if failed.get() { return Err("incomplete pause log"); }
                println!("paused={}",json!({"after":n,"thought":thought,"reason":reason}));
                return Ok(());
            }
            mind = next;
        }
        Ok(())
    }
}

fn now() -> u128 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}
fn info_matches(args: &[String], spec: &Value) -> bool {
    spec["model"] == args[2] && spec["effort"] == args[3]
}

// The ID is the server-issued job ID. No path from model arguments is used.
fn read_letter(id: &str, recipient: &str, in_system: bool) -> Result<Incoming> {
    let dir = Path::new(ROOT).join("往来/信件").join(id);
    let info: Value =
        serde_json::from_slice(&fs::read(dir.join("信封.json")).map_err(|_| "missing envelope")?)
            .map_err(|_| "invalid envelope")?;
    if info["id"] != id || info["to"] != recipient {
        return Err("wrong recipient");
    }
    let key = format!("../../往来/信件/{id}/正文.md");
    if info["link"] != key {
        return Err("wrong letter link");
    }
    Ok(Incoming {
        in_system,
        key,
        from: info["from"].as_str().ok_or("missing sender")?.to_owned(),
        summary: info["summary"]
            .as_str()
            .ok_or("missing summary")?
            .to_owned(),
        body: fs::read_to_string(dir.join("正文.md")).map_err(|_| "missing letter")?,
    })
}

fn host_tool(tool: &str, call: &str, args: &Value) -> std::result::Result<Value, String> {
    let ack = exchange("tool", json!({"tool":tool,"call":call,"args":args}))?;
    if ack["call"] != call || ack["tool"] != tool {
        return Err("wrong tool receipt".into());
    }
    Ok(ack["result"].clone())
}

// The workbench serializes input acceptance and request boundaries on one event loop.
fn boundary(round: i32, closing: bool) -> Result<Value> {
    let ack = exchange("boundary", json!({"round":round,"closing":closing}))
        .map_err(|_| "input boundary failed")?;
    if ack["round"] != round || ack["closing"] != closing || ack["value"].is_null() {
        return Err("wrong input boundary");
    }
    Ok(ack["value"].clone())
}

fn exchange(kind: &str, data: Value) -> std::result::Result<Value, String> {
    use std::io::{self, Write};
    println!("{kind}={data}");
    io::stdout().flush().map_err(|e| e.to_string())?;
    let mut reply = String::new();
    io::stdin()
        .read_line(&mut reply)
        .map_err(|e| e.to_string())?;
    serde_json::from_str(&reply).map_err(|_| "missing workbench receipt".to_owned())
}
