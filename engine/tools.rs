//! One registry for Lite declarations and native function dispatch.
pub(crate) use crate::dispatch::dispatch;
use crate::{
    abilities,
    clock,
    context::{Context, Part, Snapshot},
    letter,
    mind::Archive,
    select_context::{self, Selector},
};
use codex_protocol::{
    DEFAULT_FUNCTION_NAMESPACE, dynamic_tools::DynamicToolFunctionSpec, models::ResponseItem,
};
use codex_tools::{
    ToolSpec, create_tools_json_for_responses_lite, dynamic_tool_to_responses_api_tool,
};
use serde_json::{Value, json};

pub type Host<'a> = dyn FnMut(&str, &str, &Value) -> Result<Value, String> + 'a;

#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Access {
    LocalRead,
    HostRead,
    Ordered,
}

pub(crate) struct Tool {
    pub access: fn(&Value) -> Access,
    pub label: &'static str,
    pub initial: bool,
    pub name: &'static str,
    pub enabled: fn(&Selector) -> bool,
    pub batch: bool,
    pub declare: fn(&Selector) -> DynamicToolFunctionSpec,
    pub run: fn(&Selector, Call<'_, '_>) -> Result<Effect, String>,
}
pub(crate) const TOOLS: &[Tool] = &[
    select_context::TOOL,
    letter::TOOL,
    clock::TOOL,
    crate::input::TOOL,
    crate::wait::TOOL,
    crate::files::TOOL,
    crate::write_file::TOOL,
    crate::patch::TOOL,
    crate::view_image::TOOL,
    crate::terminal::TOOL,
    crate::web_search::TOOL,
    crate::http_request::TOOL,
    crate::environment::TOOL,
    crate::notify::TOOL,
    crate::stage_action::TOOL,
    crate::speak::TOOL,
];

pub(crate) struct Call<'a, 'b> {
    pub id: &'a str,
    pub args: &'a Value,
    pub current: &'a Context,
    pub archive: Option<&'a Archive>,
    pub host: Option<&'a mut Host<'b>>,
}

pub(crate) enum Effect {
    Revised(Context, Value),
    Replace(Snapshot),
    Append(Value, Context, bool),
    Native(Value, codex_protocol::models::FunctionCallOutputPayload),
    Failed(Value),
}

pub fn registered() -> Vec<&'static str> {
    TOOLS.iter().map(|t| t.name).collect()
}

impl Tool {
    pub(crate) fn description(&self, menu: &Selector) -> &'static str {
        if menu.access["sandbox"] == true {
            match self.name {
                "terminal" => return "共享 Linux 沙箱，当前行动目录内运行一次 Bash 命令。op=start，command 为命令。返回标准输出、错误输出和退出码。最长 60 秒，输出各 256 KiB。没有交互输入或主机进程管理。",
                "environment" => return "本场 Linux 沙箱。status 查工作目录，devices 查设备，variables 查变量（names 指定或 all=true），wait 等待目录。change 用 directory 切换 /workspace 内的目录，或用 variables 设置本行动后续命令的环境，省略 value 恢复继承。",
                "http_request" => return "从沙箱请求其中的回环服务，如 http://127.0.0.1:8000/。url 必填，默认 GET，headers 为 name/value 数组，body 默认 UTF-8 或指定 bodyEncoding=base64。不跟随跳转。不能访问外网或 Windows 服务。",
                _ => (),
            }
        }
        self.label
    }

    pub(crate) fn mode(&self, menu: &Selector) -> &'static str {
        if !(self.enabled)(menu) {
            return "off";
        }
        if self.name == "select_context" && abilities::active(menu) {
            return "deferred";
        }
        match menu.access.get(self.name).and_then(Value::as_str) {
            Some("off") => "off",
            Some("deferred") => "deferred",
            Some("initial") => "initial",
            None if self.initial => "initial",
            None => "deferred",
            _ => "off",
        }
    }
}

fn modes(menu: &Selector, tools: impl Iterator<Item = &'static Tool>) -> serde_json::Map<String, Value> {
    let mut modes: serde_json::Map<String, Value> = tools
        .map(|t| (t.name.into(), json!(t.mode(menu))))
        .collect();
    if abilities::active(menu) {
        for name in abilities::operations() {
            modes.insert(name.into(), json!("initial"));
        }
    }
    modes
}

pub fn inventory(menu: &Selector, input: &Snapshot) -> Value {
    let tools = TOOLS.iter().filter(|t| {
        (t.name != crate::stage_action::NAME && t.name != crate::speak::NAME) || (t.enabled)(menu)
    });
    let mut registered: Vec<_> = tools.clone().map(|t| t.name).collect();
    if abilities::active(menu) {
        registered.extend(abilities::operations());
    }
    json!({"registered":registered,"visible":visible(input.context()),"access":modes(menu, tools)})
}

pub fn action_access(mut access: Value, lingyu: bool, stage: &Value) -> Value {
    if let Some(modes) = access.as_object_mut() {
        if lingyu {
            modes.insert("lingyu".into(), json!(true));
        }
        modes.remove(crate::stage_action::NAME);
        if stage.is_object() {
            modes.insert(crate::stage_action::NAME.into(), json!("initial"));
            if stage["sandbox"].is_object() { modes.insert("sandbox".into(), json!(true)); }
            if stage["dialogue"] == "native" { modes.insert("native_dialogue".into(), json!(true)); }
            if stage["dialogue"] == true { modes.insert("dialogue".into(), json!(true)); }
            if stage["office"] == true { modes.insert("office".into(), json!(true)); }
        }
    }
    access
}

pub fn model_access(mut access: Value, vision: bool) -> Value {
    if !vision && access.is_object() {
        access["view_image"] = json!("off");
    }
    access
}

// Same declarations as an initial request and individual ability.load results.
// No spirit or thought directory is opened. Include unavailable tools for the editor.
pub fn preview(mut req: Value) -> Result<Value, &'static str> {
    if !req["access"].is_object() {
        return Err("missing tool access");
    }
    let vision = req["vision"].as_bool().ok_or("missing vision setting")?;
    let mut menu = Selector::default();
    menu.people = serde_json::from_value(req["people"].take()).map_err(|_| "invalid recipients")?;
    let modes_for_action = action_access(req["access"].take(), true, &req["stage"]);
    menu.access = model_access(modes_for_action, vision);
    menu.access["incoming"] = json!(req["incoming"] == true);
    let access = modes(&menu, TOOLS.iter());
    let initial = declaration(&menu).map_err(|_| "invalid initial declaration")?;
    let mut members = serde_json::Map::new();
    for t in TOOLS.iter().filter(|t| access[t.name] != "off") {
        let item = member(&menu, t).map_err(|_| "invalid tool declaration")?;
        members.insert(t.name.into(), json!(item));
    }
    Ok(json!({"initial":initial, "members":members, "access":access}))
}

#[cfg(test)]
#[test]
fn preview_matches_initial_and_loaded_tools() {
    let access = json!({"view_image":"initial","terminal":"deferred","send_letter":"initial"});
    let mut menu = Selector::default();
    menu.access = access.clone();
    menu.access["lingyu"] = json!(true);
    let report = preview(json!({"access":access,"people":[],"vision":true})).unwrap();
    assert_eq!(report["initial"], json!(menu.lite_declaration().unwrap()));
    assert_eq!(report["access"]["send_letter"], "off");
    assert_eq!(report["access"]["speak"], "off");
    assert_eq!(report["access"]["view_image"], "initial");
    let current = menu.initial().unwrap();
    let Effect::Append(_, additions, _) =
        discover(&menu, current.context(), Some(vec!["terminal"])).unwrap()
    else { panic!("load did not append") };
    assert_eq!(report["members"]["terminal"], json!(additions.parts["tool/terminal"].items[0]));
    let other = preview(json!({"access":access,"people":["乙"],"vision":false})).unwrap();
    assert_eq!(other["access"]["send_letter"], "initial");
    assert_eq!(other["access"]["view_image"], "off");
    assert!(other["members"].get("view_image").is_none());
    assert_eq!(other["members"]["send_letter"]["tools"][0]["tools"][0]["parameters"]["properties"]["to"]["enum"], json!(["乙"]));
    let stage = preview(json!({"access":access,"people":[],"vision":true,"stage":{"dialogue":true,"sandbox":{}}})).unwrap();
    assert_eq!(stage["access"]["speak"], "initial");
    assert_eq!(stage["access"]["stage_action"], "initial");
    assert_ne!(stage["members"]["terminal"], report["members"]["terminal"]);
}

pub(crate) fn discover(
    menu: &Selector,
    current: &Context,
    keys: Option<Vec<&str>>,
) -> Result<Effect, String> {
    let loaded = visible(current);
    let mut additions = Context::default();
    let receipt = if let Some(keys) = keys {
        let mut added = Vec::new();
        for key in keys {
            let t = TOOLS
                .iter()
                .find(|t| t.name == key && t.mode(menu) != "off")
                .ok_or("tool unavailable")?;
            if loaded.contains(&key) || added.contains(&key) {
                continue;
            }
            let item = member(menu,t)?;
            additions
                .parts
                .insert(format!("tool/{key}"), Part::new(key, [item]));
            added.push(key);
        }
        json!({"loaded":added})
    } else {
        let catalog: serde_json::Map<String, Value> = TOOLS
            .iter()
            .filter(|t| t.mode(menu) != "off")
            .map(|t| (t.name.into(), json!(t.description(menu))))
            .collect();
        json!({"available":catalog,"loaded":loaded})
    };
    Ok(Effect::Append(receipt, additions, false))
}

pub(crate) fn member(menu:&Selector,t:&Tool)->Result<ResponseItem,String>{
    if abilities::active(menu){abilities::encode(menu,std::iter::once(t),false)}
        else {encode(menu, std::iter::once(t))}.map_err(|e| e.to_string())
}

pub(crate) fn declaration(menu: &Selector) -> serde_json::Result<ResponseItem> {
    let initial=TOOLS.iter().filter(|t|t.mode(menu)=="initial");
    if abilities::active(menu){abilities::encode(menu,initial,true)}else{encode(menu,initial)}
}

fn encode<'a>(
    menu: &Selector,
    tools: impl Iterator<Item = &'a Tool>,
) -> serde_json::Result<ResponseItem> {
    let list = tools
        .map(|t| {
            let spec = (t.declare)(menu);
            debug_assert_eq!(spec.name, t.name);
            dynamic_tool_to_responses_api_tool(&spec).map(ToolSpec::Function)
        })
        .collect::<serde_json::Result<Vec<_>>>()?;
    Ok(ResponseItem::AdditionalTools {
        id: None,
        role: "developer".into(),
        tools: create_tools_json_for_responses_lite(&list)?.into(),
    })
}

// Read the actual snapshot, including restored declarations, independently of today's registry.
pub(crate) fn visible(input: &Context) -> Vec<&str> {
    declarations(input).into_iter().map(|(_,name)|name).collect()
}
pub(crate) fn declarations(input:&Context)->Vec<(&str,&str)>{
    let mut names = Vec::new();
    for entry in input.entries() {
        if let ResponseItem::AdditionalTools { tools, .. } = entry.item {
            for group in tools.iter() {
                let Some(ns)=group["name"].as_str() else {continue};
                if let Some(members) = group["tools"].as_array() {
                    for t in members{
                        if let Some(name)=t["name"].as_str() && t["type"]=="function"
                            && (abilities::group(name)==Some(ns) || ns==DEFAULT_FUNCTION_NAMESPACE && !abilities::custom(name)){
                            names.push((ns,name));
                        }
                    }
                }
            }
        }
    }
    names
}

pub(crate) fn arguments(item: &ResponseItem, expected: &str) -> Result<Value, String> {
    let ResponseItem::FunctionCall {
        name,
        namespace,
        arguments,
        call_id,
        ..
    } = item
    else {
        return Err("expected a function call".into());
    };
    if name != expected
        || call_id.trim().is_empty()
        || !(matches!(
            namespace.as_deref(),
            None | Some("") | Some(DEFAULT_FUNCTION_NAMESPACE)
        ) || namespace.as_deref()==abilities::group(name))
    {
        return Err("unexpected function, namespace or call ID".into());
    }
    let value: Value = serde_json::from_str(arguments).map_err(|e| e.to_string())?;
    if !value.is_object() {
        return Err("expected object arguments".into());
    }
    Ok(value)
}
