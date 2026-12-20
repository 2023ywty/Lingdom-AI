//! Prepare a reply once. Execute independent reads in pairs and commit results in input order.
use crate::{
    Reply,
    context::{Context, Part, Snapshot},
    mind::Archive,
    select_context::Selector,
    tools::{Access, Call, Effect, Host, TOOLS, Tool, arguments, declarations},
    abilities,
};
use codex_protocol::models::{FunctionCallOutputPayload, ResponseInputItem, ResponseItem};
use serde_json::{Value, json};
use std::{collections::HashSet, thread, time::Instant};

struct Operation<'a> {
    id: &'a str,
    name: &'a str,
    tool: Result<&'static Tool, String>,
    args: Value,
    index: Option<usize>,
    last: bool,
}

impl Operation<'_> {
    fn access(&self) -> Access {
        if abilities::custom(self.name){return Access::Ordered}
        self.tool
            .as_ref()
            .map_or(Access::Ordered, |tool| (tool.access)(&self.args))
    }

    fn run(
        &self,
        menu: &Selector,
        current: &Context,
        archive: Option<&Archive>,
        host: Option<&mut Host<'_>>,
    ) -> Result<Effect, String> {
        let tool = match &self.tool {
            Ok(t) => t,
            Err(error) => return Ok(Effect::Failed(json!({"error":error}))),
        };
        if !self.args.is_object() || self.args.get("batch").is_some() {
            return Ok(Effect::Failed(
                json!({"error":"expected a single operation"}),
            ));
        }
        let call=Call {
                id: self.id,
                args: &self.args,
                current,
                archive,
                host,
            };
        if abilities::custom(self.name) {
            return Ok(abilities::run(menu,self.name,call)
                .unwrap_or_else(|error|Effect::Failed(json!({"error":error}))));
        }
        (tool.run)(menu,call)
    }
    fn begin(&self, observe: &mut dyn FnMut(Value) -> Result<(), String>) -> Result<(), String> {
        if let Err(error) = &self.tool {
            return observe(json!(["tool_rejected", self.id, error, self.name]));
        }
        if self.index.unwrap_or(0) == 0 {
            observe(json!(["tool_begin", self.id, self.name]))?;
        }
        if let Some(i) = self.index {
            observe(json!(["tool_step", self.id, self.name, i]))?;
        }
        Ok(())
    }
}

// Keep the response group before appended materials, even across several edits.
struct Composition {
    next: Context,
    exchange_at: usize,
    branch: bool,
}

impl Composition {
    fn apply(&mut self, effect: Effect, native: &mut Option<FunctionCallOutputPayload>) -> (bool, Value) {
        match effect {
            Effect::Revised(ctx,receipt)=>{
                self.next=ctx;
                self.exchange_at=self.next.parts.len();
                (true,receipt)
            }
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
            Effect::Native(result, payload) => {
                *native = Some(payload);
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

fn prepare<'a>(
    menu: &Selector,
    declared: &[(&str,&str)],
    calls: &[(&'a String, &'a String, &ResponseItem)],
) -> Vec<Operation<'a>> {
    let mut work = Vec::new();
    for &(id, name, item) in calls {
        let ResponseItem::FunctionCall {namespace,..}=item else{unreachable!()};
        let ns=namespace.as_deref().filter(|s|!s.is_empty()).unwrap_or(codex_protocol::DEFAULT_FUNCTION_NAMESPACE);
        let public=abilities::custom(name);
        let parsed = TOOLS
            .iter()
            .find(|t| t.name == if public{"select_context"}else{name.as_str()})
            .ok_or_else(|| "unknown tool".to_owned())
            .and_then(|t| match t.mode(menu) {
                "off" => Err("tool disabled for this action".to_owned()),
                _ if !declared.contains(&(ns,name.as_str())) => {
                    Err("tool not loaded in this request".to_owned())
                }
                _ => Ok(t),
            })
            .and_then(|t| arguments(item, name).map(|args| (t, args)));
        let single = |tool, args| Operation {
            id,
            name,
            tool,
            args,
            index: None,
            last: true,
        };
        match parsed {
            Err(error) => work.push(single(Err(error), Value::Null)),
            Ok((tool,args)) if public =>work.push(single(Ok(tool),args)),
            Ok((tool, args)) => match tool.operations(&args) {
                None => work.push(single(Ok(tool), args)),
                Some([]) => work.push(single(
                    Err("expected batch alone with at least one operation".into()),
                    Value::Null,
                )),
                Some(steps) => work.extend(steps.iter().enumerate().map(|(i, arg)| Operation {
                    index: Some(i),
                    last: i + 1 == steps.len(),
                    ..single(Ok(tool), arg.clone())
                })),
            },
        }
    }
    work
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
    let declared = declarations(fixed.context());
    let mut plan = Composition {
        next: fixed.context().clone(),
        exchange_at: fixed.context().parts.len(),
        branch: false,
    };
    let work = prepare(menu, &declared, &calls);
    let mut round = reply.items.clone();
    let mut results = Vec::new();
    let mut success = true;
    let mut i = 0;
    while i < work.len() {
        let a = &work[i];
        a.begin(observe)?;
        // Only the main thread owns the host channel. Ordered operations are barriers.
        let pair = work.get(i + 1).filter(|b| {
            matches!(
                (a.access(), b.access()),
                (Access::LocalRead, Access::LocalRead | Access::HostRead)
                    | (Access::HostRead, Access::LocalRead)
            )
        });
        let outcomes = if let Some(b) = pair {
            b.begin(observe)?;
            let origin = Instant::now();
            let current = &plan.next;
            // Execute the leading read immediately unless the other needs the host channel.
            let local_first = b.access() == Access::HostRead;
            let (local, other) = if local_first { (a, b) } else { (b, a) };
            let timed = |op: &Operation, h: Option<&mut Host<'_>>| {
                let t = origin.elapsed().as_micros();
                let result = op.run(menu, current, archive, h);
                (result, [t, origin.elapsed().as_micros()])
            };
            let (left, right) = thread::scope(|scope| {
                let worker = thread::Builder::new()
                    .spawn_scoped(scope, || timed(local, None))
                    .map_err(|e| format!("cannot start parallel read: {e}"))?;
                let main = timed(other, host.as_deref_mut());
                let read = worker
                    .join()
                    .map_err(|_| "parallel read failed".to_owned())?;
                Ok::<_, String>(if local_first {
                    (read, main)
                } else {
                    (main, read)
                })
            })?;
            observe(json!([
                "parallel_reads",
                [a.id, a.index, left.1],
                [b.id, b.index, right.1]
            ]))?;
            vec![left.0, right.0]
        } else {
            vec![a.run(menu, &plan.next, archive, host.as_deref_mut())]
        };
        for outcome in outcomes {
            let op = &work[i];
            i += 1;
            let (id, name) = (op.id, op.name);
            let effect = match outcome {
                Ok(e) => e,
                Err(error) => {
                    observe(json!(["tool_end",id,name,false,{"error":error}]))?;
                    return Err(error);
                }
            };
            let exact =
                calls.len() == 1 && op.index.is_none() && matches!(effect, Effect::Replace(_));
            let mut native = None;
            let (ok, result) = plan.apply(effect, &mut native);
            success &= ok;
            let receipt = if let Some(index) = op.index {
                observe(json!(["tool_step_end", id, name, index, ok]))?;
                results.push(json!({"index":index,"ok":ok,"result":result}));
                if !op.last {
                    continue;
                }
                json!({"results":std::mem::take(&mut results)})
            } else {
                result
            };
            if op.tool.is_ok() {
                observe(json!(["tool_end", id, name, success, receipt]))?;
            }
            success = true;
            if exact {
                return Ok(Some((plan.next.snapshot(), false)));
            }
            round.push(
                ResponseInputItem::FunctionCallOutput {
                    call_id: id.into(),
                    output: native.unwrap_or_else(|| FunctionCallOutputPayload::from_text(receipt.to_string())),
                }
                .into(),
            );
        }
    }
    // Preserve one native response and its paired outputs as an indivisible material.
    plan.next.parts.shift_insert(
        plan.exchange_at,
        format!("call/{first}"),
        Part::new(&reply.response_id, round),
    );
    Ok(Some((plan.next.snapshot(), plan.branch)))
}
