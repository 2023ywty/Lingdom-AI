//! The skill describes operations. inspect returns the available catalog.
use crate::Reply;
use crate::context::{Context, Part, Snapshot};
use crate::letter;
use crate::tools::{self, Call, Effect, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use codex_protocol::models::ResponseItem;
use serde_json::{Value, json};

const NAME: &str = "select_context";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |args| match args["op"].as_str() {
        Some("inspect" | "compare") => crate::tools::Access::LocalRead,
        Some("tools") if args.get("keys").is_none() => crate::tools::Access::LocalRead,
        _ => crate::tools::Access::Ordered,
    },
    label: "构思",
    initial: true,
    batch: true,
    enabled: |_| true,
    declare: Selector::spec,
    run: |menu, call| {
        Ok(menu
            .select(call)
            .unwrap_or_else(|error| Effect::Failed(json!({"error":error}))))
    },
};
const SKILL: &str = include_str!("../.agents/skills/select-context/SKILL.md");

#[derive(Clone)]
pub struct Selector {
    available: Context,
    pub(crate) people: Vec<String>,
    pub(crate) access: Value,
    labels: serde_json::Map<String, Value>,
}

impl Default for Selector {
    fn default() -> Self {
        let mut menu = Self {
            available: Context::default(),
            people: Vec::new(),
            access: Value::Null,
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
            || key.starts_with("tool/")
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

        let mut schema = json!({"type":"object","properties":{
                "op":{"type":"string","enum":["inspect","set","append","compare","restore","branch","tools","heart","compose","document","remind"]},
                "keys":{"type":"array","items":{"type":"string"}},
                "events":{"type":"string"},"path":{"type":"string"},"target":{"type":"string"},
                "text":{"type":"string"},"version":{"type":"string"},"revision":{"type":"string"},
                "refs":{"type":"array","items":{"type":"object","properties":{
                    "slot":{"type":"string"},"path":{"type":"string"}
                },"required":["slot","path"],"additionalProperties":false}}
            },"additionalProperties":false});
        schema["properties"]["batch"] = json!({"type":"array","minItems":1,"items":schema});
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
            input_schema: schema,
            output_schema: None,
            defer_loading: false,
        }
    }

    pub fn lite_declaration(&self) -> serde_json::Result<ResponseItem> {
        tools::declaration(self)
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
        let args = tools::arguments(call, NAME)?;
        if args.as_object().unwrap().len() != 1 {
            return Err("expected only keys".into());
        }
        self.available.select(&Self::keys(&args)?)
    }

    pub fn follow_up(&self, fixed: &Snapshot, reply: &Reply) -> Result<Option<Snapshot>, String> {
        tools::dispatch(self, fixed, reply, None, None, &mut |_| Ok(())).map(|v| v.map(|(s, _)| s))
    }

    fn select(&self, call: Call<'_, '_>) -> Result<Effect, String> {
        if matches!(call.args["op"].as_str(), Some("heart" | "compose" | "document" | "remind")) {
            let result = call.host.ok_or("missing heart service")?(NAME, call.id, call.args)?;
            return Ok(if result.get("error").is_some() { Effect::Failed(result) }
                else { Effect::Append(result, Context::default(), false) });
        }
        let Call {
            args,
            current,
            archive,
            ..
        } = call;
        if !args
            .as_object()
            .unwrap()
            .keys()
            .all(|k| matches!(k.as_str(), "keys" | "op"))
        {
            return Err("invalid composition arguments".into());
        }
        let op = match args.get("op") {
            None => "append",
            Some(o) => o.as_str().ok_or("invalid op")?,
        };
        let history = || archive.ok_or("missing thinking directory".to_string());
        let saved = || history()?.load();
        if op == "tools" {
            return tools::discover(
                self,
                current,
                args.get("keys").map(|_| Self::keys(args)).transpose()?,
            );
        }
        if args.get("keys").is_some() && !matches!(op, "set" | "append") {
            return Err("unexpected composition parameter".into());
        }
        let mut chosen = Context::default();
        let receipt = match op {
            "set" | "append" => {
                let keys = Self::keys(args)?;
                let mut next = Context::default();
                for (key, p) in &current.parts {
                    if key == "tool" || key.starts_with("tool/") {
                        next.parts.insert(key.clone(), p.clone());
                    }
                }
                if !next.parts.contains_key("tool") {
                    next = self.frame()?;
                }
                let declarations = next.parts.len();
                if keys.is_empty() {
                    next.parts
                        .extend(self.available.select(&["origin-link"])?.parts);
                    return Ok(Effect::Replace(next.snapshot()));
                }
                if op == "set" {
                    let mut pool = self.available.clone();
                    for (k, p) in &current.parts {
                        pool.parts.insert(k.clone(), p.clone());
                    }

                    for (k, p) in pool.select(&keys)?.parts {
                        if k != "tool" && !k.starts_with("tool/") {
                            next.parts.insert(k, p);
                        }
                    }
                    if next.parts.len() == declarations {
                        next.parts
                            .extend(self.available.select(&["origin-link"])?.parts);
                        return Ok(Effect::Replace(next.snapshot()));
                    }
                    return Ok(Effect::Replace(next.snapshot()));
                }
                chosen = self.available.select(&keys)?;
                json!({"selected":keys})
            }
            "inspect" => json!({"current":current.parts.keys().collect::<Vec<_>>(),
                "catalog":self.labels}),
            "restore" => return Ok(Effect::Replace(saved()?.snapshot())),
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
        Ok(Effect::Append(receipt, chosen, op == "branch"))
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
