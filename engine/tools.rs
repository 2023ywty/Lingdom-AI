//! One registry for Lite declarations and native function dispatch.
use crate::{
    Reply, clock,
    context::{Context, Part, Snapshot},
    letter,
    mind::Archive,
    select_context::{self, Selector},
};
use codex_protocol::{
    DEFAULT_FUNCTION_NAMESPACE,
    dynamic_tools::DynamicToolFunctionSpec,
    models::{FunctionCallOutputPayload, ResponseInputItem, ResponseItem},
};
use codex_tools::{
    ToolSpec, create_tools_json_for_responses_lite, dynamic_tool_to_responses_api_tool,
};
use serde_json::{Value, json};
use std::collections::HashSet;

pub type Host<'a> = dyn FnMut(&str, &str, &Value) -> Result<Value, String> + 'a;

pub(crate) struct Tool {
    pub label: &'static str,
    pub initial: bool,
    pub name: &'static str,
    pub enabled: fn(&Selector) -> bool,
    pub batch: bool,
    pub declare: fn(&Selector) -> DynamicToolFunctionSpec,
    pub run: fn(&Selector, Call<'_, '_>) -> Result<Effect, String>,
}
const TOOLS: &[Tool] = &[select_context::TOOL, letter::TOOL, clock::TOOL];

pub(crate) struct Call<'a, 'b> {
    pub id: &'a str,
    pub args: &'a Value,
    pub current: &'a Context,
    pub archive: Option<&'a Archive>,
    pub host: Option<&'a mut Host<'b>>,
}

pub(crate) enum Effect {
    Replace(Snapshot),
    Append(Value, Context, bool),
    Failed(Value),
}

pub fn registered() -> Vec<&'static str> {
    TOOLS.iter().map(|t| t.name).collect()
}

impl Tool {
    fn mode(&self, menu: &Selector) -> &'static str {
        if !(self.enabled)(menu) {
            return "off";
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
    let modes: serde_json::Map<String, Value> = TOOLS
        .iter()
        .map(|t| (t.name.into(), json!(t.mode(menu))))
        .collect();
    json!({"registered":registered(),"visible":visible(input.context()),"access":modes})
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
            let item = encode(menu, std::iter::once(t)).map_err(|e| e.to_string())?;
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

pub(crate) fn declaration(menu: &Selector) -> serde_json::Result<ResponseItem> {
    encode(menu, TOOLS.iter().filter(|t| t.mode(menu) == "initial"))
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
fn visible(input: &Context) -> Vec<&str> {
    let mut names = Vec::new();
    for entry in input.entries() {
        if let ResponseItem::AdditionalTools { tools, .. } = entry.item {
            for group in tools
                .iter()
                .filter(|g| g["name"] == DEFAULT_FUNCTION_NAMESPACE)
            {
                if let Some(members) = group["tools"].as_array() {
                    names.extend(members.iter().filter_map(|t| t["name"].as_str()));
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
        || !matches!(
            namespace.as_deref(),
            None | Some("") | Some(DEFAULT_FUNCTION_NAMESPACE)
        )
    {
        return Err("unexpected function, namespace or call ID".into());
    }
    let value: Value = serde_json::from_str(arguments).map_err(|e| e.to_string())?;
    if !value.is_object() {
        return Err("expected object arguments".into());
    }
    Ok(value)
}

// Keep the response group before appended materials, even across several edits.
struct Composition {
    next: Context,
    exchange_at: usize,
    branch: bool,
}

impl Composition {
    fn apply(&mut self, effect: Effect) -> (bool, Value) {
        match effect {
            Effect::Replace(snapshot) => {
                self.next = snapshot.context().clone();
                self.exchange_at = self.next.parts.len();
                (
                    true,
                    json!({"selected":self.next.parts.keys().collect::<Vec<_>>() }),
                )
            }
            Effect::Append(result, chosen, fork) => {
                if let Some(key) = chosen
                    .parts
                    .keys()
                    .find(|k| self.next.parts.contains_key(*k))
                {
                    return (false, json!({"error":format!("duplicate key {key:?}")}));
                }
                if self.branch && fork {
                    return (false, json!({"error":"already branching in this response"}));
                }
                self.next.parts.extend(chosen.parts);
                self.branch |= fork;
                (true, result)
            }
            Effect::Failed(result) => (false, result),
        }
    }
}

impl Tool {
    fn operations<'a>(&self, args: &'a Value) -> Option<&'a [Value]> {
        if !self.batch || args.get("batch").is_none() {
            return None;
        }
        Some(
            args["batch"]
                .as_array()
                .filter(|_| args.as_object().unwrap().len() == 1)
                .map(Vec::as_slice)
                .unwrap_or_default(),
        )
    }
}

pub(crate) fn dispatch(
    menu: &Selector,
    fixed: &Snapshot,
    reply: &Reply,
    archive: Option<&Archive>,
    mut host: Option<&mut Host<'_>>,
    observe: &mut dyn FnMut(Value) -> Result<(), String>,
) -> Result<Option<(Snapshot, bool)>, String> {
    let calls: Vec<_> = reply
        .items
        .iter()
        .filter_map(|item| match item {
            ResponseItem::FunctionCall { call_id, name, .. } => Some((call_id, name, item)),
            _ => None,
        })
        .collect();
    let Some(&(first, _, _)) = calls.first() else {
        return Ok(None);
    };
    let mut ids: HashSet<_> = fixed
        .context()
        .entries()
        .filter_map(|entry| match entry.item {
            ResponseItem::FunctionCall { call_id, .. } => Some(call_id),
            _ => None,
        })
        .collect();
    for &(id, name, _) in &calls {
        if id.trim().is_empty()
            || !ids.insert(id)
            || fixed.context().parts.contains_key(&format!("call/{id}"))
        {
            observe(json!([
                "tool_rejected",
                id,
                "empty or reused call ID",
                name
            ]))?;
            return Err("empty or reused call ID".into());
        }
    }
    let declared = visible(fixed.context());
    let mut plan = Composition {
        next: fixed.context().clone(),
        exchange_at: fixed.context().parts.len(),
        branch: false,
    };
    let mut round = reply.items.clone();
    for &(id, name, item) in &calls {
        let parsed = TOOLS
            .iter()
            .find(|t| t.name == name)
            .ok_or_else(|| "unknown tool".to_owned())
            .and_then(|t| match t.mode(menu) {
                "off" => Err("tool disabled for this action".to_owned()),
                _ if !declared.contains(&t.name) => {
                    Err("tool not loaded in this request".to_owned())
                }
                _ => Ok(t),
            })
            .and_then(|t| arguments(item, t.name).map(|args| (t, args)));
        let receipt = match parsed {
            Err(error) => {
                observe(json!(["tool_rejected", id, error, name]))?;
                json!({"error":error})
            }
            Ok((tool, args)) => {
                observe(json!(["tool_begin", id, name]))?;
                let operations = tool.operations(&args);
                let batch = operations.is_some();
                let steps = operations.unwrap_or_else(|| std::slice::from_ref(&args));
                let mut results = Vec::new();
                let mut success = !steps.is_empty();
                for (i, args) in steps.iter().enumerate() {
                    let call = Call {
                        id,
                        args,
                        current: &plan.next,
                        archive,
                        host: host.as_deref_mut(),
                    };
                    if batch {
                        observe(json!(["tool_step", id, name, i]))?;
                    }
                    let effect = if !args.is_object() || args.get("batch").is_some() {
                        Effect::Failed(json!({"error":"expected a single operation"}))
                    } else {
                        match (tool.run)(menu, call) {
                            Ok(effect) => effect,
                            Err(error) => {
                                observe(json!(["tool_end",id,name,false,{"error":error}]))?;
                                return Err(error);
                            }
                        }
                    };
                    let exact = calls.len() == 1 && !batch && matches!(effect, Effect::Replace(_));
                    let (ok, result) = plan.apply(effect);
                    if exact {
                        observe(json!(["tool_end", id, name, ok, result]))?;
                        return Ok(Some((plan.next.snapshot(), false)));
                    }
                    success &= ok;
                    if batch {
                        observe(json!(["tool_step_end", id, name, i, ok]))?;
                        results.push(json!({"index":i,"ok":ok,"result":result}));
                    } else {
                        results.push(result)
                    }
                }
                let receipt = if results.is_empty() {
                    json!({"error":"expected batch alone with at least one operation"})
                } else if batch {
                    json!({"results":results})
                } else {
                    results.pop().unwrap()
                };
                observe(json!(["tool_end", id, name, success, receipt]))?;
                receipt
            }
        };
        round.push(
            ResponseInputItem::FunctionCallOutput {
                call_id: id.clone(),
                output: FunctionCallOutputPayload::from_text(receipt.to_string()),
            }
            .into(),
        );
    }
    // Preserve one native response and its paired outputs as an indivisible material.
    plan.next.parts.shift_insert(
        plan.exchange_at,
        format!("call/{first}"),
        Part::new(&reply.response_id, round),
    );
    Ok(Some((plan.next.snapshot(), plan.branch)))
}
