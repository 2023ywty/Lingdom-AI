//! The local service owns delivery. Identity comes from the running spirit, never from tool arguments.
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

pub(crate) const NAME: &str = "send_letter";

use crate::{
    context::Context,
    tools::{Effect, Tool},
};
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |_| crate::tools::Access::Ordered,
    label: "寄信",
    initial: true,
    batch: false,
    enabled: |menu| !menu.people.is_empty(),
    declare: |menu| spec(&menu.people, menu.access[crate::stage_action::NAME] == "initial"),
    run: |menu, call| {
        let args = call.args;
        if !args["to"]
            .as_str()
            .is_some_and(|to| menu.people.iter().any(|p| p == to))
            || args
                .as_object()
                .unwrap()
                .keys()
                .any(|k| !matches!(k.as_str(), "to" | "summary" | "body"))
            || !args["summary"].is_string()
            || !args["body"].is_string()
        {
            return Ok(Effect::Failed(
                json!({"sent":false,"error":"invalid letter arguments or recipient"}),
            ));
        }
        let receipt = call.host.ok_or("letter service unavailable")?(NAME, call.id, args)?;
        match receipt["sent"].as_bool() {
            Some(true) => Ok(Effect::Append(receipt, Context::default(), false)),
            Some(false) => Ok(Effect::Failed(receipt)),
            None => Err("missing delivery status".into()),
        }
    },
};

fn spec(people: &[String], stage: bool) -> DynamicToolFunctionSpec {
    DynamicToolFunctionSpec{
        name:NAME.into(),
        description:if stage {
            "场内寄信。to 选公开或名单中的收件地址，summary 为一行短讯，body 为 Markdown 正文。公开信送达全场（含自己）。".into()
        } else {
            "寄信。to 为收件灵的名字，summary 为一行短讯，body 为 Markdown 正文。正文单独保存，收件灵收到链接和短讯，在下一批自动开启收信思维。".into()
        },
        input_schema:json!({"type":"object","properties":{
            "to":{"type":"string","enum":people},
            "summary":{"type":"string"},
            "body":{"type":"string"}
        },"required":["to","summary","body"],"additionalProperties":false}),
        output_schema:None,defer_loading:false,
    }
}

pub struct Incoming {
    pub in_system: bool,
    pub key: String,
    pub from: String,
    pub summary: String,
    pub body: String,
}
