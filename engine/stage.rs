//! Per-action theater input. Only the server selects the storage root and parent.
use super::*;
use codex_protocol::models::ContentItem;

pub(super) struct Stage {
    key: String,
    context: String,
    peer: Option<String>,
    parent: Option<(String, Value, Value)>,
    pub schema: Option<Value>,
    remaining: u64,
}

fn read(file: PathBuf) -> Result<Value> {
    let bytes = fs::read(file).map_err(|_| "missing scene record")?;
    serde_json::from_slice(&bytes).map_err(|_| "invalid scene record")
}

fn thread(value: &Value) -> Result<ThreadId> {
    ThreadId::from_string(value.as_str().ok_or("missing parent thread")?)
        .map_err(|_| "invalid parent thread")
}

impl Stage {
    pub fn open(base: &Path, key: &str, spec: &Value) -> Result<Self> {
        let stage = &spec["stage"];
        let context = stage.get("context").map(|v| v.as_str().ok_or("invalid scene context"))
            .transpose()?.unwrap_or_default().to_owned();
        let parent = if let Some(pointer) = stage.get("parent") {
            let id = thread(&pointer["id"])?.to_string();
            let n = pointer["round"].as_u64().filter(|n| *n > 0).ok_or("invalid parent round")?;
            let (prefix, mode) = match pointer.get("mode") {
                Some(v) if v == "first" => ("启蒙", "first"),
                Some(v) if v == "letter" => ("收信", "letter"),
                Some(v) if v == "wake" => ("唤醒", "wake"),
                None => ("唤醒", "wake"),
                _ => return Err("invalid parent mode"),
            };
            let folder = base.join(format!("{prefix}-{id}"));
            let prior = read(folder.join("行动.json"))?;
            if prior["name"] != spec["name"] || prior["status"] != "done" || prior["mode"] != mode
                || pointer.get("mode").is_none() && !prior["stage"].is_object()
            {
                return Err("wrong or unfinished parent");
            }
            let request = read(folder.join(format!("请求-{n:02}.json")))?;
            let response = read(folder.join(format!("回执-{n:02}.json")))?;
            if folder.join(format!("请求-{:02}.json", n+1)).exists()
                || !response["items"].is_array()
                || response["end_turn"] == false {
                return Err("unfinished parent request");
            }
            Some((id, request, response))
        } else { None };
        let mut remaining = 0;
        let schema = if let Some(judge) = stage.get("judge") {
            let targets = judge["targets"].as_array().ok_or("missing judgment targets")?;
            if targets.is_empty() || targets.iter().any(|v| v.as_str().is_none_or(|s| s.trim().is_empty())) {
                return Err("invalid judgment targets");
            }
            remaining = judge.get("retries").map(|v| v.as_u64().ok_or("invalid retries"))
                .transpose()?.unwrap_or(2);
            Some(json!({"type":"object","properties":{
                "target":{"type":"string","enum":targets},
                "judgment":{"type":"string"},
                "delivery":{"type":"string","enum":["wait","append","interrupt"]}
            },"required":["target","judgment","delivery"],"additionalProperties":false}))
        } else { None };
        let peer = if stage["dialogue"] == "native" {
            stage.get("peer").map(|v| v.as_str().filter(|s| !s.trim().is_empty())
                .map(str::to_owned).ok_or("invalid peer message")).transpose()?
        } else { None };
        Ok(Self { key:key.into(), parent, context, peer, schema, remaining })
    }

    pub fn ancestry(&self) -> Result<Option<(ThreadId,ThreadId)>> {
        self.parent.as_ref().map(|(_,request,_)| Ok((
            thread(request.get("session_id").unwrap_or(&request["thread_id"]))?,
            thread(&request["thread_id"])?,
        ))).transpose()
    }

    pub fn prepare(&mut self, mind: &mut Thinking) -> Result<()> {
        if let Some((id, request, reply)) = self.parent.take() {
            mind.inherit(&id, &request, &reply).map_err(|e| {
                eprintln!("{e}");
                "invalid scene prefix"
            })?;
        }
        if !self.context.is_empty() {
            mind.stage_context(&self.key, &self.context);
        }
        if let Some(text) = &self.peer {
            mind.dialogue_input(&self.key, text);
        }
        Ok(())
    }

    pub fn resume(&mut self, dir: &Path, after: i32) -> Result<()> {
        if self.schema.is_some() && after > 0 {
            // A pause does not renew the correction budget.
            let prior = read(dir.join(format!("请求-{after:02}.json")))?;
            self.remaining = prior["corrections_left"].as_u64().ok_or("missing correction budget")?;
            let receipt = read(dir.join(format!("回执-{after:02}.json")))?;
            if !receipt["items"].as_array().is_some_and(|items|
                items.iter().any(|i| i["type"] == "function_call"))
            {
                self.remaining = self.remaining.saturating_sub(1);
            }
        }
        Ok(())
    }

    pub fn remaining(&self) -> u64 { self.remaining }

    // Strict wire schema does not guarantee a completed, useful verdict.
    pub fn verdict(&mut self, dir: &Path, items: &[ResponseItem]) -> Result<Option<String>> {
        let schema = self.schema.as_ref().ok_or("missing judgment schema")?;
        let text = items.iter().rev().find_map(|item| match item {
            ResponseItem::Message { role, content, .. } if role == "assistant" => Some(
                content.iter().filter_map(|part| match part {
                    ContentItem::OutputText { text, .. } => Some(text.as_str()),
                    _ => None,
                }).collect::<String>()
            ),
            _ => None,
        });
        let value: Value = text.and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default();
        let file = dir.join("判断.json");
        let properties = &schema["properties"];
        let targets = &properties["target"]["enum"];
        if value.as_object().is_some_and(|o| o.len() == 3)
            && targets.as_array().unwrap().contains(&value["target"])
            && properties["delivery"]["enum"].as_array().unwrap().contains(&value["delivery"])
            && value["judgment"].as_str().is_some_and(|s| !s.trim().is_empty())
        {
            save(&file, &value)?;
            return Ok(None);
        }
        let error = format!("判断未传递。target 可选 {targets}，judgment 为非空文字，delivery 可选 wait、append、interrupt。");
        if self.remaining == 0 {
            save(&file, &json!({"error":error}))?;
            return Err("judgment corrections exhausted");
        }
        self.remaining -= 1;
        Ok(Some(error))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lingyu_step::context::Part;

    #[test]
    fn branch_uses_scene_clock_and_current_tool_access() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("思维/启蒙");
        fs::create_dir_all(&dir).unwrap();
        fs::write(tmp.path().join("原点.md"), "TEST").unwrap();
        let normal = Thinking::open(&dir).unwrap();
        assert!(normal.menu.spec().description.contains("三分钟"));
        let mut mind = Thinking::open_with_access(&dir, vec![], None, json!({
            "stage_action":"initial", "terminal":"initial", "clock_now":"deferred", "files":"off"
        })).unwrap();
        let description = mind.menu.spec().description;
        assert!(!description.contains("三分钟"));
        assert!(description.contains("信件地址"));
        let row = Part::text("old", "user", "TEST");
        let parts = ["tool", "tool/files", "tool/terminal", "tool/clock_now"]
            .map(|key| json!({"key":key,"source":"old","count":1}));
        let request = json!({"parts":parts,"input":vec![&row.items[0];4]});
        mind.inherit("parent", &request, &json!({"items":[]})).unwrap();
        let current = &mind.current().context().parts;
        assert!(current.contains_key("tool"));
        assert!(!current.contains_key("tool/files"));
        assert!(!current.contains_key("tool/terminal"));
        assert!(current.contains_key("tool/clock_now"));
    }

    #[test]
    fn unchanged_heart_keeps_inherited_prefix_through_a_tool_followup() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("思维/启蒙");
        fs::create_dir_all(&dir).unwrap();
        fs::write(tmp.path().join("原点.md"), "TEST").unwrap();
        let mut mind = Thinking::open(&dir).unwrap();
        let frame = |text: &str| json!({"rows":[{"slot":"a01","path":"自我.md","text":text}]});
        mind.weave(&frame("before")).unwrap();
        let request = json!({"parts":[
            {"key":"tool","source":"old","count":1},
            {"key":"心中/a00/0/原点.md","source":"原点.md","count":1},
            {"key":"心中/a01/1/自我.md","source":"自我.md","count":1}
        ],"input":[Part::text("old","user","tools").items[0],
            Part::text("原点.md","user","origin").items[0],
            Part::text("自我.md","user","before").items[0]]});
        mind.inherit("id", &request, &json!({"items":[]})).unwrap();
        mind.stage_context("test", "notice");
        let keys = |m: &Thinking| m.current().context().parts.keys().cloned().collect::<Vec<_>>();
        let before = keys(&mind);
        assert!(before[1].starts_with("history/"));
        mind.weave(&frame("before")).unwrap();
        assert_eq!(keys(&mind), before);
        mind.weave(&frame("after")).unwrap();
        let part = &mind.current().context().parts["心中/a01/0/自我.md"];
        assert_eq!(part.items, Part::text("自我.md","user","after").items);
    }

    #[test]
    fn judgment_budget_survives_pause() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        let spec=json!({"stage":{"judge":{"targets":["启蒙"],"retries":1}}});
        let mut stage=Stage::open(path, "test", &spec).unwrap();
        let wrong=Part::text("回信","assistant",r#"{"target":"不存在","judgment":"读过","delivery":"wait"}"#);
        assert!(stage.verdict(path,&wrong.items).unwrap().is_some());
        assert!(!path.join("判断.json").exists());
        save(&path.join("请求-01.json"),&json!({"corrections_left":1})).unwrap();
        save(&path.join("回执-01.json"),&json!({"items":wrong.items.as_ref()})).unwrap();
        let mut resumed=Stage::open(path,"test",&spec).unwrap();
        resumed.resume(path,1).unwrap();
        assert_eq!(resumed.remaining(),0);
        let blank=Part::text("回信","assistant",r#"{"target":"启蒙","judgment":" ","delivery":"append"}"#);
        assert!(resumed.verdict(path,&blank.items).is_err());
        assert!(read(path.join("判断.json")).unwrap()["error"].is_string());
    }

    #[test]
    fn parent_must_belong_to_actor_and_be_complete() {
        let dir=tempfile::tempdir().unwrap();
        let id=ThreadId::new();
        let folder=dir.path().join(format!("唤醒-{id}"));
        fs::create_dir(&folder).unwrap();
        let spec=json!({"stage":{"parent":{"id":id,"round":1}},"name":"甲"});
        let open=||Stage::open(dir.path(),"test",&spec);
        for (name,status) in [("乙","done"),("甲","running")] {
            save(&folder.join("行动.json"),&json!({"stage":{},"mode":"wake","name":name,"status":status})).unwrap();
            assert_eq!(open().err(), Some("wrong or unfinished parent"));
        }
    }

    #[test]
    fn historic_parent_needs_an_explicit_matching_mode() {
        let dir = tempfile::tempdir().unwrap();
        for (prefix,mode) in [("启蒙","first"),("收信","letter"),("唤醒","wake")] {
            let id = ThreadId::new();
            let folder = dir.path().join(format!("{prefix}-{id}"));
            fs::create_dir(&folder).unwrap();
            let mut spec = json!({"stage":{"parent":{"id":id,"round":1}},"name":"甲"});
            let action = folder.join("行动.json");
            save(&action,&json!({"mode":mode,"name":"甲","status":"done"})).unwrap();
            save(&folder.join("请求-01.json"),&json!({"thread_id":id})).unwrap();
            save(&folder.join("回执-01.json"),&json!({"items":[]})).unwrap();
            assert!(Stage::open(dir.path(),"test",&spec).is_err());
            spec["stage"]["parent"]["mode"] = json!(mode);
            let parent = Stage::open(dir.path(),"test",&spec).unwrap();
            assert_eq!(parent.ancestry().unwrap(),Some((id,id)));
            save(&action,&json!({"mode":"trial","name":"甲","status":"done"})).unwrap();
            assert!(Stage::open(dir.path(),"test",&spec).is_err());
        }
    }
}
