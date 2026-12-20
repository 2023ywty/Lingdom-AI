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

pub fn inventory(menu: &Selector, input: &Snapshot) -> Value {
    let tools = TOOLS
        .iter()
        .filter(|t| t.name != crate::stage_action::NAME || (t.enabled)(menu));
    let mut registered: Vec<_> = tools.clone().map(|t| t.name).collect();
    let mut modes: serde_json::Map<String, Value> = tools
        .map(|t| (t.name.into(), json!(t.mode(menu))))
        .collect();
    if abilities::active(menu){
        for name in abilities::operations(){
            registered.push(name);
            modes.insert(name.into(),json!("initial"));
        }
    }
    json!({"registered":registered,"visible":visible(input.context()),"access":modes})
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
            .map(|t| (t.name.into(), json!(t.label)))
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
