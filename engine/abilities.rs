//! The public operations sit above the existing context, file and tool executors.
use crate::{
    context::{Context, Part},
    material,
    select_context::Selector,
    tools::{self, Call, Effect, TOOLS, Tool},
};
use codex_protocol::{dynamic_tools::DynamicToolFunctionSpec, models::ResponseItem};
use codex_tools::{
    ResponsesApiNamespace, ResponsesApiNamespaceTool, ToolSpec,
    create_tools_json_for_responses_lite, dynamic_tool_to_responses_api_tool,
};
use serde_json::{Value, json};
use std::sync::LazyLock;

static BOOK: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("abilities.json")).expect("ability registry")
});
pub fn active(menu: &Selector) -> bool {
    menu.access["lingyu"] == true
}
pub fn custom(name: &str) -> bool {
    BOOK["ops"][name].is_object()
}
pub(crate) fn title(name: &str) -> Option<&'static str> {
    BOOK["ops"][name]["title"].as_str()
}
pub fn group(name: &str) -> Option<&'static str> {
    BOOK["ops"][name]["group"].as_str().or_else(|| {
        BOOK["native"].as_object()?.iter().find_map(|(g, list)| {
            list.as_array()?
                .iter()
                .any(|v| v == name)
                .then_some(g.as_str())
        })
    })
}
pub fn operations() -> impl Iterator<Item = &'static str> {
    BOOK["ops"].as_object().unwrap().keys().map(String::as_str)
}
fn definition(name: &str) -> DynamicToolFunctionSpec {
    let op = &BOOK["ops"][name];
    DynamicToolFunctionSpec {
        name: name.into(),
        description: format!(
            "{}。{}",
            op["title"].as_str().unwrap(),
            op["description"].as_str().unwrap()
        ),
        input_schema: op["parameters"].clone(),
        output_schema: None,
        defer_loading: false,
    }
}
pub fn encode<'a>(
    menu: &Selector,
    tools: impl Iterator<Item = &'a Tool>,
    initial: bool,
) -> serde_json::Result<ResponseItem> {
    let mut groups = indexmap::IndexMap::new();
    for def in operations()
        .filter(|_| initial)
        .map(definition)
        .chain(tools.map(|t| (t.declare)(menu)))
    {
        let g = group(&def.name).expect("unregistered group");
        let members = groups.entry(g).or_insert_with(Vec::new);
        members.push(ResponsesApiNamespaceTool::Function(
            dynamic_tool_to_responses_api_tool(&def)?,
        ));
    }
    let list = groups
        .into_iter()
        .map(|(g, tools)| {
            let mut description = BOOK["groups"][g].as_str().unwrap().to_string();
            if g == "ability" {
                let names = TOOLS
                    .iter()
                    .filter(|t| t.mode(menu) == "deferred")
                    .map(|t| t.name)
                    .collect::<Vec<_>>();
                if !names.is_empty() {
                    description.push_str(&format!(
                        " 可按需加载（含兼容批量构思 select_context） {}",
                        names.join("、")
                    ));
                }
            }
            ToolSpec::Namespace(ResponsesApiNamespace {
                name: g.into(),
                description,
                tools,
            })
        })
        .collect::<Vec<_>>();
    Ok(ResponseItem::AdditionalTools {
        id: None,
        role: "developer".into(),
        tools: create_tools_json_for_responses_lite(&list)?.into(),
    })
}

// Validate the same subset emitted by the registry. Core Lite declarations are non-strict.
fn validate(schema: &Value, value: &Value) -> Result<(), String> {
    match schema["type"].as_str() {
        Some("object") => {
            let map = value.as_object().ok_or("需要对象")?;
            for k in schema["required"].as_array().unwrap() {
                if !map.contains_key(k.as_str().unwrap()) {
                    return Err(format!("缺少 {k}"));
                }
            }
            for (k, v) in map {
                let sub = schema["properties"]
                    .get(k)
                    .ok_or_else(|| format!("未知参数 {k}"))?;
                validate(sub, v).map_err(|e| format!("{k} · {e}"))?;
            }
        }
        Some("array") => {
            for v in value.as_array().ok_or("需要数组")? {
                validate(&schema["items"], v)?
            }
        }
        Some("string")
            if value.is_string() && schema["enum"].as_array().is_none_or(|a| a.contains(value)) =>
        {
            ()
        }
        Some("integer")
            if value.as_u64().is_some_and(|i| {
                i >= schema["minimum"].as_u64().unwrap_or(0)
                    && i <= schema["maximum"].as_u64().unwrap_or(u64::MAX)
            }) =>
        {
            ()
        }
        _ => return Err("类型或取值不符".into()),
    }
    Ok(())
}
fn strings<'a>(args: &'a Value, key: &str) -> Result<Vec<&'a str>, String> {
    let list = args[key].as_array().ok_or("需要编号数组")?;
    if list.is_empty() {
        return Err("列表为空".into());
    }
    list.iter()
        .map(|v| {
            v.as_str()
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "编号不能为空".to_owned())
        })
        .collect()
}
fn catalog(menu: &Selector, current: &Context) -> Value {
    let visible = tools::visible(current);
    let row = |name: &str, label: &str| json!({"名称":name,"命名空间":group(name),"简介":label,"已加载":visible.contains(&name)});
    let ops = operations().map(|name| row(name, BOOK["ops"][name]["title"].as_str().unwrap()));
    let native = TOOLS
        .iter()
        .filter(|t| t.mode(menu) != "off")
        .map(|t| row(t.name, t.description(menu)));
    json!({"能力":ops.chain(native).collect::<Vec<_>>()})
}
fn host_args(name: &str, a: &Value) -> Result<Value, String> {
    Ok(match name {
        "inspect_heart" => json!({"op":"heart"}),
        "remind" => json!({"op":"remind","target":a["思维"],"text":a["提醒"]}),
        "write_document" => {
            let mut d = json!({"op":"document","path":a["文档"],"text":a["正文"]});
            if let Some(v) = a.get("版本") {
                d["version"] = v.clone()
            }
            d
        }
        "arrange_thoughts" => {
            let mut d = json!({"op":"arrange"});
            if let Some(revision) = a.get("版本") {
                d["revision"] = revision.clone()
            }
            if let Some(items) = a["放在心上"].as_array() {
                d["add"] = json!(
                    items
                        .iter()
                        .map(|x| json!({"slot":x["位置"],"path":x["文档"]}))
                        .collect::<Vec<_>>()
                )
            }
            if let Some(items) = a["调整位置"].as_array() {
                d["move"] = json!(
                    items
                        .iter()
                        .map(|x| json!({"index":x["序号"],"slot":x["位置"]}))
                        .collect::<Vec<_>>()
                )
            }
            if let Some(v) = a.get("放下") {
                d["remove"] = v.clone()
            }
            if let Some(v) = a.get("新事件位置") {
                d["events"] = v.clone()
            }
            d
        }
        _ => return Err("未知操作".into()),
    })
}

pub(crate) fn run(menu: &Selector, name: &str, call: Call<'_, '_>) -> Result<Effect, String> {
    let Call {
        args: a,
        current,
        archive,
        mut host,
        id,
    } = call;
    validate(&BOOK["ops"][name]["parameters"], a)?;
    let mut invoke = |params: &Value| {
        host.as_deref_mut().ok_or("当前没有文档服务")?("select_context", id, params)
    };
    let result = match name {
        "inspect_context" => material::inspect(menu, current, a)?,
        "trace_back" => material::trace(current, a)?,
        "revise_context" => {
            // A letter address can outlive the temporary receiving thought.
            // Resolve it in the recipient's own scope before changing any group.
            let mut pool = menu.clone();
            let mut edit = a.clone();
            for value in edit
                .as_object_mut()
                .ok_or("需要材料操作参数")?
                .iter_mut()
                .filter(|(key, _)| matches!(key.as_str(), "纳入脑海" | "重组脑海"))
                .filter_map(|(_, list)| list.as_array_mut())
                .flatten()
            {
                let Some(addr) = value.as_str() else { continue };
                let Some(path) = material::letter_path(addr) else {
                    continue;
                };
                if pool.available.parts.contains_key(addr) {
                    continue;
                }
                let reply = invoke(&json!({"op":"letter","path":addr}))?;
                let body = reply["text"]
                    .as_str()
                    .ok_or("未找到已投递给本灵的来信，未调整脑海")?;
                pool.offer(&path, "来信正文", Part::text(&path, "user", body))?;
                *value = json!(path);
            }
            let (ctx, r) = material::revise(&pool, current, &edit)?;
            return Ok(Effect::Revised(ctx, r));
        }
        "discover" => catalog(menu, current),
        "examine" => {
            let mut docs = vec![];
            for key in strings(a, "能力")? {
                let def = if custom(key) {
                    definition(key)
                } else {
                    let t = TOOLS
                        .iter()
                        .find(|t| t.name == key && t.mode(menu) != "off")
                        .ok_or("能力不可用")?;
                    (t.declare)(menu)
                };
                docs.push(json!({"名称":key,"命名空间":group(key),"说明":def.description,"参数":def.input_schema}));
            }
            json!({"能力":docs})
        }
        "load" => {
            let keys = strings(a, "能力")?;
            let keys = keys.into_iter().filter(|s| !custom(s)).collect();
            return tools::discover(menu, current, Some(keys));
        }
        "read_letters" | "read_documents" => {
            let letter = name == "read_letters";
            let mut rows = vec![];
            for path in strings(a, if letter { "来信" } else { "文档" })? {
                let mut r = if letter
                    && path.starts_with("../../往来/信件/")
                    && menu.available.parts.contains_key(path)
                {
                    let p = &menu.available.parts[path];
                    json!({"text":json!(p.items.as_ref())[0]["content"][0]["text"]})
                } else {
                    invoke(&json!({"op":if letter{"letter"}else{"document"},"path":path}))?
                };
                if let Some(error) = r.get("error") {
                    rows.push(json!({"地址":path,"错误":error}));
                    continue;
                }
                let mut row = json!({"地址":path,"正文":r["text"].take()});
                if let Some(version) = r.get("version") {
                    row["版本"] = version.clone()
                }
                rows.push(row)
            }
            let partial = rows.iter().any(|row| row.get("错误").is_some());
            let result = json!({"结果":rows});
            if partial {
                return Ok(Effect::Failed(result));
            }
            result
        }
        "branch" => {
            return Ok(Effect::Append(
                json!({"分出思维":true}),
                Context::default(),
                true,
            ));
        }
        "compare_context" | "restore_context" => {
            let op = json!({"op":if name=="compare_context"{"compare"}else{"restore"}});
            let effect = menu.select(Call {
                id,
                current,
                archive,
                host: None,
                args: &op,
            })?;
            return Ok(match effect {
                Effect::Replace(snapshot) => Effect::Revised(
                    snapshot.context().clone(),
                    json!({"已恢复":"最近保存的输入材料"}),
                ),
                other => other,
            });
        }
        _ => {
            let r = invoke(&host_args(name, a)?)?;
            if r.get("error").is_some() {
                return Ok(Effect::Failed(r));
            }
            if name == "inspect_heart" {
                json!({"思维":r["title"],"版本":r["revision"],"思绪":r["rows"],"固定":r["fixed"],"新事件位置":r["plan"]["events"],"时点":r["tick"],"调度":r["schedule"],"文档":r["catalog"],"可提醒":r["thoughts"]})
            } else {
                r
            }
        }
    };
    Ok(Effect::Append(result, Context::default(), false))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Reply, context::Part, mind::Thinking};
    fn modern() -> Selector {
        let mut menu = Selector::default();
        menu.access = json!({"lingyu":true,"terminal":"off"});
        menu
    }
    #[test]
    fn sandbox_discovery_matches_the_declared_guest_tools() {
        let mut menu = modern();
        menu.access = json!({"lingyu":true,"sandbox":true,"terminal":"initial","environment":"deferred","http_request":"deferred"});
        let list = catalog(&menu, menu.initial().unwrap().context());
        for t in TOOLS.iter().filter(|t| matches!(t.name, "terminal" | "environment" | "http_request")) {
            let def = (t.declare)(&menu);
            let row = list["能力"].as_array().unwrap().iter().find(|r| r["名称"] == t.name).unwrap();
            assert_eq!(row["简介"], def.description);
            assert!(def.description.contains("沙箱"));
            if t.name == "terminal" {
                assert_eq!(def.input_schema["properties"]["op"]["enum"], json!(["start"]));
            } else if t.name == "http_request" {
                assert!(def.input_schema["properties"].get("key").is_none());
            }
        }
    }
    #[test]
    fn letter_aliases_require_delivery_and_make_one_group() {
        let menu = modern();
        let ctx = menu.initial().unwrap();
        let old = r"D:\scene\往来\信件\abc\正文.md";
        let relative = "信件/abc/正文.md";
        let mut host = |tool: &str, _: &str, a: &Value| {
            assert_eq!(tool, "select_context");
            assert_eq!(a["op"], "letter");
            Ok(if a["path"] == old || a["path"] == relative {
                json!({"text":"原信"})
            } else {
                json!({"error":"未送达"})
            })
        };
        let mut add = |current: &Context, args: Value| {
            run(
                &menu,
                "revise_context",
                Call {
                    id: "1",
                    args: &args,
                    current,
                    archive: None,
                    host: Some(&mut host),
                },
            )
        };
        let Effect::Revised(next, _) = add(ctx.context(), json!({"纳入脑海":[old]})).unwrap()
        else {
            panic!()
        };
        assert_eq!(next.parts[relative].source, relative);
        assert!(!next.parts.contains_key(old));
        assert!(add(&next, json!({"纳入脑海":[relative]})).is_err());
        assert!(
            add(
                ctx.context(),
                json!({"纳入脑海":[old,"信件/other/正文.md"]})
            )
            .is_err()
        );
        assert!(add(ctx.context(), json!({"纳入脑海":[old,relative]})).is_err());
    }
    #[test]
    fn declarations_are_unique_and_complete() {
        let mut all = std::collections::HashSet::new();
        for name in TOOLS.iter().map(|t| t.name).chain(operations()) {
            assert!(group(name).is_some() && all.insert(name));
        }
        let menu = modern();
        let ctx = menu.initial().unwrap();
        let actual = tools::declarations(ctx.context());
        for name in operations() {
            assert!(actual.contains(&(group(name).unwrap(), name)))
        }
        assert!(!tools::visible(ctx.context()).contains(&"select_context"));
        assert!(!actual.iter().any(|(group, name)| *group == "scene" || *name == "stage_action"));
    }
    #[test]
    fn load_is_not_a_grant_to_other_calls_in_the_same_response() {
        let menu = modern();
        let snapshot = menu.initial().unwrap();
        let calls = [
            ("ability", "load", json!({"能力":["clock_now"]})),
            ("interaction", "clock_now", json!({})),
            ("ability", "load", json!({"能力":["terminal"]})),
            (
                "functions",
                "revise_context",
                json!({"纳入脑海":["origin-link"]}),
            ),
            (
                "mind",
                "revise_context",
                json!({"纳入脑海":["origin-link"],"未知":true}),
            ),
        ];
        let items = calls
            .iter()
            .enumerate()
            .map(|(i, (group, name, args))| {
                serde_json::from_value(json!({"type":"function_call","namespace":group,"name":name,
                "arguments":args.to_string(),"call_id":i.to_string()}))
                .unwrap()
            })
            .collect();
        let reply = Reply {
            response_id: "resp".into(),
            server_model: None,
            items,
            usage: None,
            usage_metadata: None,
            reasoning_removals: None,
            end_turn: None,
        };
        let after = menu.follow_up(&snapshot, &reply).unwrap().unwrap();
        let ctx = after.context();
        assert!(tools::declarations(ctx).contains(&("interaction", "clock_now")));
        assert!(!ctx.parts.contains_key("tool/terminal") && !ctx.parts.contains_key("origin-link"));
        let group = &ctx.parts["call/0"].items;
        assert_eq!(group.len(), 10);
        for output in &group[6..] {
            let result: Value =
                serde_json::from_str(json!(output)["output"].as_str().unwrap()).unwrap();
            assert!(result["error"].is_string());
        }
    }
    #[test]
    fn child_redeclares_deferred_members_under_its_current_namespace() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("思维/启蒙");
        std::fs::create_dir_all(&path).unwrap();
        std::fs::write(dir.path().join("原点.md"), "").unwrap();
        let mut child = Thinking::open_with_access(&path, vec![], None, modern().access).unwrap();
        let old = Selector::default();
        let clock = TOOLS.iter().find(|t| t.name == "clock_now").unwrap();
        let mut legacy = old.initial().unwrap().context().clone();
        legacy.parts.insert(
            "tool/clock_now".into(),
            Part::new("clock_now", [tools::member(&old, clock).unwrap()]),
        );
        assert!(tools::declarations(&legacy).contains(&("functions", "clock_now")));
        let parts: Vec<_> = legacy
            .parts
            .iter()
            .map(|(k, p)| json!({"source":p.source,"key":k,"count":p.items.len()}))
            .collect();
        let input: Vec<_> = legacy.entries().map(|entry| entry.item).collect();
        child
            .inherit(
                "parent",
                &json!({"input":input,"parts":parts}),
                &json!({"items":[]}),
            )
            .unwrap();
        let actual = tools::declarations(child.current().context());
        assert!(actual.contains(&("interaction", "clock_now")));
        assert!(!actual.contains(&("functions", "clock_now")));
    }
}
