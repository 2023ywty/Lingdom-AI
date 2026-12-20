//! Material references identify one whole group in the current input. They are not
//! paths, persistent grants, or array indexes. Only the current selection resolves them.
use crate::{
    context::{Context, Part},
    select_context::Selector,
};
use codex_protocol::models::{ContentItem, ResponseItem};
use indexmap::IndexMap;
use serde_json::{Value, json};
use std::hash::{DefaultHasher, Hasher};

fn fixed(key: &str) -> bool {
    key == "tool" || key.starts_with("tool/") || key.starts_with("心中/")
}

// Include the key *and* its contents. Appending an exchange keeps previous addresses
// valid, but replacing a document in the same slot invalidates its old address.
fn index(current: &Context) -> Result<IndexMap<String, &str>, String> {
    let mut refs = IndexMap::with_capacity(current.parts.len());
    for (key, part) in &current.parts {
        let mut hasher = DefaultHasher::new();
        hasher.write(&serde_json::to_vec(&(key, &part.source, &*part.items)).map_err(|e| e.to_string())?);
        let id = format!("g{:012x}", hasher.finish() >> 16);
        if refs.insert(id, key.as_str()).is_some() {
            return Err("材料编号冲突，未执行操作".into());
        }
    }
    Ok(refs)
}

fn fields(args: &Value, names: &[&str]) -> Result<(), String> {
    let args = args.as_object().ok_or("需要对象参数")?;
    if args.keys().any(|k| !names.contains(&k.as_str())) {
        return Err("未知材料操作参数".into());
    }
    Ok(())
}

fn list<'a>(args: &'a Value, name: &str) -> Result<Vec<&'a str>, String> {
    let Some(value) = args.get(name) else { return Ok(Vec::new()) };
    let items = value.as_array().ok_or_else(|| format!("{name} 需要编号数组"))?;
    items
        .iter()
        .map(|id| id.as_str().filter(|s| !s.is_empty()).ok_or_else(|| format!("{name} 需要非空字符串编号")))
        .collect()
}

fn parse(s: &str) -> Value {
    serde_json::from_str(s).unwrap_or(Value::Null)
}
fn short(s: &str) -> String {
    s.chars().take(48).collect()
}

// Return addresses only from structured mail metadata, never from free text,
// an arbitrary file path, a terminal response or an encrypted reasoning item.
pub(crate) fn letter_path(path: &str) -> Option<String> {
    let normalized = path.replace('\\', "/");
    let path = if normalized.starts_with("../../往来/") {
        &normalized
    } else {
        normalized.rsplit_once("/往来/").map_or(normalized.as_str(), |(_, relative)| relative)
    };
    let relative = path.strip_prefix("../../往来/").unwrap_or(path);
    let id = relative.strip_prefix("信件/")?.strip_suffix("/正文.md")?;
    if id.is_empty()
        || id.len() > 64
        || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        return None;
    }
    Some(path.to_string())
}

fn letter(out: &mut Vec<Value>, address: &Value, sender: &Value) {
    let Some(path) = address.as_str().and_then(letter_path) else { return };
    if out.iter().any(|v| v["地址"] == path) {
        return;
    }
    let mut item = json!({"地址":path});
    if let Some(from) = sender.as_str() {
        item["来自"] = json!(short(from))
    }
    out.push(item);
}

fn mail_refs(text: &str, out: &mut Vec<Value>) {
    for line in text.lines() {
        let v = parse(line);
        letter(out, &v["地址"], &v["来自"]);
        let notices = v["消息"].as_array().map(Vec::as_slice).unwrap_or(std::slice::from_ref(&v));
        for msg in notices {
            if let Some(batch) = msg["脉络"]["本批来信"].as_array() {
                for item in batch {
                    letter(out, &item["地址"], &item["来自"])
                }
            }
        }
    }
}

fn scene_title(scene: &Value) -> String {
    let frame = scene.get("场景").unwrap_or(scene);
    let mut words = Vec::new();
    if let Some(time) = frame["时间"].as_str() {
        words.push(short(time))
    }
    if let Some(tick) = scene["时点"].as_u64() {
        words.push(format!("时点 {tick}"))
    }
    if let Some(pos) = frame["位置"].as_str() {
        words.push(short(pos))
    }
    words.join(" · ")
}

// Only pick specific public fields from known operations. In particular, pairing
// a tool reply proves its presence, not that the operation succeeded.
fn exchange(part: &Part, links: &mut Vec<Value>, calls: &mut Vec<Value>) -> String {
    let mut names = Vec::new();
    for item in part.items.iter() {
        let ResponseItem::FunctionCall { name, namespace, arguments, call_id, .. } = item else { continue };
        let receipt = part.items.iter().find_map(|item| match item {
            ResponseItem::FunctionCallOutput { call_id: Some(id), output, .. } if id == call_id => {
                Some(output)
            }
            _ => None,
        });
        let func = match namespace.as_deref() {
            Some(s) if !s.is_empty() && s != "functions" => format!("{s}.{name}"),
            _ => name.clone(),
        };
        let mut label = crate::abilities::title(name).map(str::to_owned).unwrap_or_else(|| short(&func));
        match name.as_str() {
            "stage_action" => {
                let args = parse(arguments);
                let action = parse(args["text"].as_str().unwrap_or(""));
                let op = action["动作"].as_str().or_else(|| args["op"].as_str()).unwrap_or("场景操作");
                let result = receipt.and_then(|r| r.text_content()).map(parse).unwrap_or_default();
                label = format!("{} {}", short(op), scene_title(&result)).trim().to_string();
            }
            "send_letter" => label = "寄信".into(),
            "select_context" | "read_letters" => {
                let args = parse(arguments);
                let entries =
                    args["batch"].as_array().map(Vec::as_slice).unwrap_or(std::slice::from_ref(&args));
                for step in entries {
                    if step["op"] == "document" && step.get("text").is_none() {
                        letter(links, &step["path"], &Value::Null)
                    }
                    if let Some(ids) = step["来信"].as_array() {
                        for path in ids {
                            letter(links, path, &Value::Null)
                        }
                    }
                }
                label = if links.is_empty() { "构思" } else { "读信" }.to_owned();
            }
            _ => {}
        }
        names.push(label);
        calls.push(json!({"名称":func,"回执已配对":receipt.is_some()}));
    }

    short(&names.join("、"))
}

fn describe(key: &str, part: &Part, id: &str, detail: bool) -> Value {
    let mut links = Vec::new();
    let mut calls = Vec::new();
    let mut title = short(&part.source);
    let category = if key == "tool" || key.starts_with("tool/") {
        title = key.strip_prefix("tool/").unwrap_or("起始工具声明").to_string();
        "工具"
    } else if key.starts_with("心中/") {
        if part.source == "自我.md" { "自我" } else { "心中" }
    } else if key.starts_with("stage/") || key.starts_with("inbox/") {
        let stage = key.starts_with("stage/");
        if let Some(ResponseItem::Message { content, .. }) = part.items.first()
            && let Some(ContentItem::InputText { text }) = content.first()
        {
            if stage {
                let scene = parse(text);
                let label = scene_title(&scene);
                if !label.is_empty() {
                    title = label
                }
                if let Some(notice) = scene["事项"].as_str() {
                    mail_refs(notice, &mut links)
                }
            } else {
                mail_refs(text, &mut links)
            }
        }
        if stage { "场景" } else { "输入" }
    } else if key.starts_with("call/") {
        title = exchange(part, &mut links, &mut calls);
        if links.is_empty() { "行动" } else { "来信" }
    } else if key.starts_with("parent/") || key.starts_with("history/") || key.starts_with("answer/") {
        if key.starts_with("answer/") {
            title = "本思维输出".into()
        }
        if key.starts_with("parent/") || key.starts_with("answer/") {
            let chars: usize = part
                .items
                .iter()
                .filter_map(|m| match m {
                    ResponseItem::Message { role, content, .. } if role == "assistant" => Some(content),
                    _ => None,
                })
                .flatten()
                .filter_map(|item| match item {
                    ContentItem::OutputText { text, .. } => Some(text.chars().count()),
                    _ => None,
                })
                .sum();
            title.push_str(&format!(" · {chars} 字"));
        }
        "历史"
    } else if key == "letter-link" || key.replace('\\',"/").contains("信件/") && key.ends_with("正文.md") {
        letter(&mut links, &json!(part.source), &Value::Null);
        title = if key == "letter-link" { "来信链接与留言" } else { "来信正文" }.into();
        "来信"
    } else if key.starts_with("input/") {
        "输入"
    } else {
        if key == "origin-link" {
            title = "原点链接".into()
        }
        if key == "原点.md" {
            title = "原点正文".into()
        }
        "材料"
    };
    let mut row = json!({"编号":id,"类别":category,"内容":title});
    if fixed(key) {
        row["固定"] = json!(true)
    }
    if key.starts_with("心中/") {
        row["位置"] = json!(key.split('/').nth(1))
    }
    if !links.is_empty() {
        row["来信数"] = json!(links.len());
        if detail {
            row["本批来信"] = json!(links)
        }
    }
    if detail {
        row["来源"] =
            json!(if key.starts_with("stage/") || key.starts_with("parent/") { key } else { &part.source });
        row["项数"] = json!(part.items.len());
        if !calls.is_empty() {
            row["工具调用"] = json!(calls)
        }
    }
    row
}

pub(crate) fn inspect(menu: &Selector, current: &Context, args: &Value) -> Result<Value, String> {
    fields(args, &["起点", "数量", "类别"])?;
    let number = |key: &str, default: usize| match args.get(key) {
        Some(v) => v
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .filter(|n| *n > 0)
            .ok_or_else(|| format!("{key} 需要正整数")),
        None => Ok(default),
    };
    let start = number("起点", 1)?;
    let count = number("数量", 12)?;
    if count > 50 {
        return Err("单页数量不能超过 50".into());
    }
    let kind = args.get("类别").map(|s| s.as_str().ok_or("类别需要字符串")).transpose()?;
    let mut matches = 0;
    let mut rows = Vec::new();
    for (id, key) in index(current)? {
        if kind.is_none() && (matches < start - 1 || rows.len() == count) {
            matches += 1;
            continue;
        }
        let row = describe(key, &current.parts[key], &id, false);
        if kind.is_some_and(|k| row["类别"] != k && !(k == "来信" && row.get("来信数").is_some())) {
            continue;
        }
        matches += 1;
        if matches >= start && rows.len() < count {
            rows.push(row)
        }
    }
    let catalog: Vec<_> = menu
        .labels
        .iter()
        .map(|(key, label)| {
            json!({
                "编号":key,"内容":label,"已纳入":current.parts.contains_key(key)
            })
        })
        .collect();
    let mut result =
        json!({"总数":current.parts.len(),"匹配数":matches,"起点":start,"材料":rows,"目录":catalog});
    if start - 1 + rows.len() < matches {
        result["下一页"] = json!(start + rows.len())
    }
    Ok(result)
}

fn resolve<'a>(refs: &IndexMap<String, &'a str>, id: &str) -> Result<&'a str, String> {
    refs.get(id).copied().ok_or_else(|| format!("材料 {} 不在当前脑海或内容已变，请重新查看", short(id)))
}

pub(crate) fn trace(current: &Context, args: &Value) -> Result<Value, String> {
    fields(args, &["材料"])?;
    let ids = list(args, "材料")?;
    if ids.is_empty() {
        return Err("请给出要追溯的材料编号".into());
    }
    let refs = index(current)?;
    let mut rows = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for id in ids {
        if !seen.insert(id) {
            return Err("追溯的材料编号重复".into());
        }
        let key = resolve(&refs, id)?;
        rows.push(describe(key, &current.parts[key], id, true));
    }
    Ok(json!({"脉络":rows}))
}

pub(crate) fn revise(menu: &Selector, current: &Context, args: &Value) -> Result<(Context, Value), String> {
    fields(args, &["移出脑海", "纳入脑海", "重组脑海"])?;
    let full = args.get("重组脑海").is_some();
    if full && (args.get("移出脑海").is_some() || args.get("纳入脑海").is_some()) {
        return Err("重组脑海需单独使用".into());
    }
    let remove = list(args, "移出脑海")?;
    let add = list(args, if full { "重组脑海" } else { "纳入脑海" })?;
    if !full && remove.is_empty() && add.is_empty() {
        return Err("没有指定要移出或纳入的材料".into());
    }
    let refs = index(current)?;
    let mut next = current.clone();
    if full {
        next.parts.retain(|key, _| fixed(key))
    }
    for id in &remove {
        let key = resolve(&refs, id)?;
        if fixed(key) {
            return Err("工具和心中引用不由本操作移除，请在思绪中调整可选引用".into());
        }
        if next.parts.shift_remove(key).is_none() {
            return Err("移出的材料编号重复".into());
        }
    }
    for id in add {
        let (key, part) = if full && refs.contains_key(id) {
            let key = resolve(&refs, id)?;
            (key, &current.parts[key])
        } else {
            let part = menu.available.parts.get(id).ok_or_else(|| format!("目录中没有 {}", short(id)))?;
            if !full && current.parts.contains_key(id) {
                return Err(format!("{} 已在脑海中", short(id)));
            }
            (id, current.parts.get(id).unwrap_or(part))
        };
        if fixed(key) || next.parts.contains_key(key) {
            return Err(format!("材料 {} 固定或重复", short(id)));
        }
        next.parts.insert(key.to_owned(), part.clone());
    }
    let removed: Vec<_> =
        refs.iter().filter(|(_, key)| !next.parts.contains_key(**key)).map(|(id, _)| id).collect();
    let added: Vec<_> = next.parts.keys().filter(|key| !current.parts.contains_key(*key)).collect();
    let reordered = current
        .parts
        .keys()
        .filter(|k| next.parts.contains_key(*k))
        .ne(next.parts.keys().filter(|k| current.parts.contains_key(*k)));
    let receipt = json!({"已移出":removed,"已纳入":added,"已重排":reordered,"生效":"后续请求组装","思绪改变":false,"原始记录改变":false});
    Ok((next, receipt))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_follow_whole_groups_not_positions_or_titles() {
        let menu = Selector::default();
        let mut c = Context::default();
        for k in ["tool", "心中/a01/0/自我.md", "心中/b00/1/事项/一.json", "x", "y"] {
            c.parts.insert(k.into(), Part::text("同名", "user", "同内容"));
        }
        let page = inspect(&menu, &c, &json!({"起点":4,"数量":1})).unwrap();
        assert_eq!(page["下一页"], 5);
        let x = &page["材料"][0]["编号"];
        let all = inspect(&menu, &c, &json!({})).unwrap();
        let y = &all["材料"][4]["编号"];
        assert_ne!(x, y);
        c.parts.insert("z".into(), Part::text("新增", "user", "新增"));
        let (next, r) = revise(&menu, &c, &json!({"移出脑海":[x],"纳入脑海":["origin-link"]})).unwrap();
        assert_eq!(r["已移出"], json!([x]));
        assert_eq!(r["已纳入"], json!(["origin-link"]));
        assert!(next.parts.contains_key("z"));
        assert!(trace(&next, &json!({"材料":[x]})).is_err());
        assert!(trace(&next, &json!({"材料":[y]})).is_ok());
        for row in all["材料"].as_array().unwrap().iter().take(3) {
            assert!(revise(&menu, &c, &json!({"移出脑海":[row["编号"]]})).is_err());
        }
        assert!(revise(&menu, &c, &json!({"移出脑海":[x,x]})).is_err());
        assert!(revise(&menu, &c, &json!({"重组脑海":[y],"纳入脑海":[]})).is_err());
        let (ordered, r) = revise(&menu, &c, &json!({"重组脑海":[y,"origin-link",x]})).unwrap();
        assert_eq!(r["已重排"], true);
        assert_eq!(ordered.parts.keys().skip(3).collect::<Vec<_>>(), ["y", "origin-link", "x"]);
        assert_eq!(revise(&menu, &c, &json!({"重组脑海":[]})).unwrap().0.parts.len(), 3);
        c.parts.insert("x".into(), Part::text("同名", "user", "内容变化"));
        assert!(revise(&menu, &c, &json!({"移出脑海":[x]})).is_err());
    }

    #[test]
    fn trace_reads_only_delivery_metadata_and_typed_receipts() {
        let menu = Selector::default();
        let mut c = Context::default();
        let path = r"C:\hidden\往来\信件\abc\正文.md";
        let msg = json!({"判断":"hidden","脉络":{"本批来信":[{"来自":"丁","地址":path,"留言":"hidden"}]}});
        let scene =
            json!({"场景":{"时间":"00:03","位置":"门厅"},"时点":23,"事项":json!({"消息":[msg]}).to_string()});
        c.parts.insert("stage/1".into(), Part::text("小剧场", "developer", scene.to_string()));
        c.parts.insert("inbox/2".into(), Part::text("工作台输入", "user", format!("旧通知\n{msg}")));
        let group: Vec<ResponseItem> = serde_json::from_value(json!([
            {"type":"function_call","call_id":"call_1","name":"terminal","arguments":"hidden"},
            {"type":"function_call_output","call_id":"call_1","output":"hidden"}
        ]))
        .unwrap();
        c.parts.insert("call/1".into(), Part::new("response", group));
        let rows = inspect(&menu, &c, &json!({"类别":"来信"})).unwrap();
        assert_eq!(rows["匹配数"], 2);
        assert!(rows["材料"][0]["内容"].as_str().unwrap().contains("00:03"));
        let refs = index(&c).unwrap();
        let result = trace(&c, &json!({"材料":refs.keys().collect::<Vec<_>>()})).unwrap();
        assert!(!result.to_string().contains("hidden"));
        for i in 0..2 {
            assert_eq!(result["脉络"][i]["本批来信"], json!([{"地址":"信件/abc/正文.md","来自":"丁"}]));
        }
        assert_eq!(result["脉络"][2]["工具调用"][0]["回执已配对"], true);
    }

    #[test]
    fn material_dispatch_keeps_pairs() {
        use crate::Reply;
        let mut menu = Selector::default();
        menu.access = json!({"lingyu":true});
        let mut current = menu.initial().unwrap().context().clone();
        current.parts.insert("心中/a01/0/自我.md".into(), Part::text("自我.md", "user", "I"));
        current.parts.insert("stage/old".into(), Part::text("小剧场", "developer", r#"{"时间":"23:40"}"#));
        let exec = |c: &Context, id: &str, name: &str, args: Value| {
            let r=Reply{
            response_id:format!("response_{id}"),
            server_model:None,
            items:serde_json::from_value(json!([{"type":"function_call","namespace":"mind","name": name,"arguments":args.to_string(),"call_id":id}])).unwrap(),
            usage:None,usage_metadata:None,reasoning_removals:None,end_turn:None,
        };
            let next = menu.follow_up(&c.snapshot(), &r).unwrap().unwrap().context().clone();
            let pair = &next.parts[&format!("call/{id}")].items;
            assert_eq!(pair.len(), 2);
            let result: Value = serde_json::from_str(json!(&pair[1])["output"].as_str().unwrap()).unwrap();
            (next, result)
        };
        let (page, receipt) = exec(&current, "one", "inspect_context", json!({"类别":"场景"}));
        assert_eq!(receipt["匹配数"], 1);
        let id = &receipt["材料"][0]["编号"];
        let (edited, r) =
            exec(&page, "two", "revise_context", json!({"移出脑海":[id],"纳入脑海":["origin-link"]}));
        assert_eq!(r["已移出"], json!([id]));
        assert!(edited.parts.contains_key("origin-link") && edited.parts.contains_key("call/one"));
        assert!(!edited.parts.contains_key("stage/old"));
        let (stale, r) = exec(&edited, "three", "revise_context", json!({"移出脑海":[id]}));
        assert!(r["error"].is_string());
        assert_eq!(stale.parts.len(), edited.parts.len() + 1);
        let view = inspect(&menu, &edited, &json!({"类别":"行动"})).unwrap();
        let exchange = &view["材料"][0]["编号"];
        assert_eq!(view["材料"][0]["内容"], "审视脑海");
        let (after, r) = exec(&stale, "four", "revise_context", json!({"移出脑海":[exchange]}));
        assert_eq!(r["已移出"], json!([exchange]));
        assert!(!after.parts.contains_key("call/one"));
        assert!(after.parts.contains_key("call/four"));
    }
}
