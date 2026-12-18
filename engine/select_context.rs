//! The skill describes operations. inspect returns the available catalog.
use crate::Reply;
use crate::context::{Context, Part, Snapshot};
use crate::letter::{self, SendLetter};
use crate::mind::Archive;
use codex_protocol::DEFAULT_FUNCTION_NAMESPACE;
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use codex_protocol::models::{FunctionCallOutputPayload, ResponseInputItem, ResponseItem};
use codex_tools::{
    ToolSpec, create_tools_json_for_responses_lite, dynamic_tool_to_responses_api_tool,
};
use serde_json::{Value, json};

const NAME: &str = "select_context";
const SKILL: &str = include_str!("../.agents/skills/select-context/SKILL.md");

#[derive(Clone)]
pub struct Selector {
    available: Context,
    pub(crate) people: Vec<String>,
    labels: serde_json::Map<String, Value>,
}

impl Default for Selector {
    fn default() -> Self {
        let mut menu = Self {
            available: Context::default(),
            people: Vec::new(),
            labels: serde_json::Map::new(),
        };
        menu.register(
            "origin-link",
            "原点链接",
            Part::text("原点.md", "user", "[原点](原点.md)"),
        );
        menu
    }
}

impl Selector {
    pub fn offer(&mut self, key: &str, label: &str, part: Part) -> Result<(), String> {
        if matches!(key, "" | "tool" | "origin-link" | "letter-link")
            || key.starts_with("call/")
            || self.available.parts.contains_key(key)
        {
            return Err(format!("empty or repeated catalog key {key:?}"));
        }
        self.register(key, label, part);
        Ok(())
    }

    fn register(&mut self, key: &str, label: &str, part: Part) {
        self.available.parts.insert(key.into(), part);
        self.labels.insert(key.into(), label.into());
    }

    pub(crate) fn incoming(&mut self, letter: letter::Incoming) -> Result<(), String> {
        if !letter.in_system {
            let notice = format!(
                "[{}的来信]({})\n{}",
                letter.from, letter.key, letter.summary
            );
            self.register(
                "letter-link",
                "来信链接与留言",
                Part::text(&letter.key, "user", notice),
            );
        }
        self.offer(
            &letter.key,
            &format!("{}的来信", letter.from),
            Part::text(&letter.key, "user", letter.body),
        )
    }

    pub fn spec(&self) -> DynamicToolFunctionSpec {
        let body = SKILL
            .splitn(3, "---")
            .nth(2)
            .expect("skill frontmatter")
            .trim();

        DynamicToolFunctionSpec {
            name: NAME.into(),
            description: if self
                .available
                .parts
                .keys()
                .any(|key| key.starts_with("../../往来/信件/"))
            {
                format!("{body}\n- 来信链接的目标路径是正文的材料编号。")
            } else {
                body.to_owned()
            },
            input_schema: json!({"type":"object","properties":{
                "op":{"type":"string","enum":["inspect","set","append","compare","restore","branch"]},
                "keys":{"type":"array","items":{"type":"string"}}
            },"additionalProperties":false}),
            output_schema: None,
            defer_loading: false,
        }
    }

    pub fn lite_declaration(&self) -> serde_json::Result<ResponseItem> {
        let tool = ToolSpec::Function(dynamic_tool_to_responses_api_tool(&self.spec())?);
        let mut list = vec![tool];
        if !self.people.is_empty() {
            list.push(ToolSpec::Function(dynamic_tool_to_responses_api_tool(
                &letter::spec(&self.people),
            )?));
        }
        let tools = create_tools_json_for_responses_lite(&list)?;
        Ok(ResponseItem::AdditionalTools {
            id: None,
            role: "developer".into(),
            tools: tools.into(),
        })
    }

    /// Resolve an actual native function call against this catalog only. No file or network access.
    fn arguments(call: &ResponseItem) -> Result<Value, String> {
        let ResponseItem::FunctionCall {
            name,
            namespace,
            arguments,
            call_id,
            ..
        } = call
        else {
            return Err("expected a function call".into());
        };
        if name != NAME
            || call_id.is_empty()
            || !matches!(
                namespace.as_deref(),
                None | Some("") | Some(DEFAULT_FUNCTION_NAMESPACE)
            )
        {
            return Err("unexpected function, namespace or call ID".into());
        }
        let args: Value = serde_json::from_str(arguments).map_err(|e| e.to_string())?;
        if !args
            .as_object()
            .is_some_and(|o| o.keys().all(|k| matches!(k.as_str(), "keys" | "op")))
        {
            return Err("invalid composition arguments".into());
        }
        Ok(args)
    }

    fn keys(args: &Value) -> Result<Vec<&str>, String> {
        args["keys"]
            .as_array()
            .ok_or("expected keys array")?
            .iter()
            .map(|v| v.as_str().ok_or_else(|| "expected string key".to_owned()))
            .collect()
    }

    pub fn resolve(&self, call: &ResponseItem) -> Result<Context, String> {
        let args = Self::arguments(call)?;
        if args.as_object().unwrap().len() != 1 {
            return Err("expected only keys".into());
        }
        self.available.select(&Self::keys(&args)?)
    }

    pub fn follow_up(&self, fixed: &Snapshot, reply: &Reply) -> Result<Option<Snapshot>, String> {
        self.compose(fixed, reply, None, None)
            .map(|v| v.map(|(s, _)| s))
    }

    pub(crate) fn compose(
        &self,
        fixed: &Snapshot,
        reply: &Reply,
        archive: Option<&Archive>,
        send: Option<&mut SendLetter<'_>>,
    ) -> Result<Option<(Snapshot, bool)>, String> {
        let mut calls = reply
            .items
            .iter()
            .filter(|v| matches!(v, ResponseItem::FunctionCall { .. }));
        let Some(call @ ResponseItem::FunctionCall { call_id, .. }) = calls.next() else {
            return Ok(None);
        };
        if calls.next().is_some() {
            return Err("multiple calls require individual dispatch".into());
        }
        if let ResponseItem::FunctionCall {
            name,
            arguments,
            namespace,
            ..
        } = call
            && name == letter::NAME
        {
            if self.people.is_empty()
                || call_id.is_empty()
                || !matches!(
                    namespace.as_deref(),
                    None | Some("") | Some(DEFAULT_FUNCTION_NAMESPACE)
                )
            {
                return Err("invalid letter call".into());
            }
            let args: Value = serde_json::from_str(arguments).map_err(|e| e.to_string())?;
            let receipt = send.ok_or("letter service unavailable")?(call_id, args)?;
            return Self::append(
                fixed.context(),
                reply,
                call_id,
                receipt,
                Context::default(),
                false,
            );
        }
        let args = Self::arguments(call)?;
        let op = match args.get("op") {
            None => "append",
            Some(o) => o.as_str().ok_or("invalid op")?,
        };
        let current = fixed.context();
        let history = || archive.ok_or("missing thinking directory".to_string());
        let saved = || history()?.load();
        if args.get("keys").is_some() && !matches!(op, "set" | "append") {
            return Err("unexpected composition parameter".into());
        }
        let mut chosen = Context::default();
        let receipt = match op {
            "set" | "append" => {
                let keys = Self::keys(&args)?;
                if keys.is_empty() {
                    return Ok(Some((self.initial()?, false)));
                }
                if op == "set" {
                    let mut pool = self.available.clone();
                    for (k, p) in &current.parts {
                        pool.parts.insert(k.clone(), p.clone());
                    }
                    let mut next = self.frame()?;
                    for (k, p) in pool.select(&keys)?.parts {
                        if k != "tool" {
                            next.parts.insert(k, p);
                        }
                    }
                    if next.parts.len() == 1 {
                        return Ok(Some((self.initial()?, false)));
                    }
                    return Ok(Some((next.snapshot(), false)));
                }
                chosen = self.available.select(&keys)?;
                json!({"selected":keys})
            }
            "inspect" => json!({"current":current.parts.keys().collect::<Vec<_>>(),
                "catalog":self.labels}),
            "restore" => return Ok(Some((saved()?.snapshot(), false))),
            "branch" => json!({"branched":true}),
            "compare" => {
                let other = saved()?;
                let diff = current.diff(&other);
                json!({"prefix":diff.common_input_prefix,"base_changed":diff.instructions_changed,
                    "changes":diff.parts.iter().map(|p|json!({"key":p.key,"from":p.before,"to":p.after,
                      "source_changed":p.source_changed,"items":p.changed_offsets})).collect::<Vec<_>>()})
            }
            _ => return Err("unknown composition operation".into()),
        };
        Self::append(current, reply, call_id, receipt, chosen, op == "branch")
    }

    fn append(
        current: &Context,
        reply: &Reply,
        call_id: &str,
        receipt: Value,
        chosen: Context,
        branch: bool,
    ) -> Result<Option<(Snapshot, bool)>, String> {
        let output = ResponseInputItem::FunctionCallOutput {
            call_id: call_id.to_owned(),
            output: FunctionCallOutputPayload::from_text(receipt.to_string()),
        };
        let mut next = current.clone();
        let mut round = reply.items.clone();
        round.push(output.into());
        let exchange = (
            format!("call/{call_id}"),
            Part::new(&reply.response_id, round),
        );
        for (key, part) in std::iter::once(exchange).chain(chosen.parts) {
            if next.parts.insert(key.clone(), part).is_some() {
                return Err(format!("duplicate key {key:?}"));
            }
        }
        Ok(Some((next.snapshot(), branch)))
    }

    fn frame(&self) -> Result<Context, String> {
        let mut base = Context::default();
        base.parts.insert(
            "tool".into(),
            Part::new(
                "select-context",
                [self.lite_declaration().map_err(|e| e.to_string())?],
            ),
        );
        Ok(base)
    }

    pub(crate) fn opening(&self) -> Result<Snapshot, String> {
        let mut base = self.initial()?.context().clone();
        if let Some(link) = self.available.parts.get("letter-link") {
            base.parts.insert("letter-link".into(), link.clone());
        }
        Ok(base.snapshot())
    }

    pub fn initial(&self) -> Result<Snapshot, String> {
        let mut base = self.frame()?;
        base.parts
            .extend(self.available.select(&["origin-link"])?.parts);
        Ok(base.snapshot())
    }
}
