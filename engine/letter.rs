//! The local service owns delivery. Identity comes from the running spirit, never from tool arguments.
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::{Value, json};

pub(crate) const NAME: &str = "send_letter";

pub(crate) fn spec(people: &[String]) -> DynamicToolFunctionSpec {
    DynamicToolFunctionSpec{
        name:NAME.into(),
        description:"寄信。to 为收件灵的名字，summary 为一行短讯，body 为 Markdown 正文。正文单独保存，收件灵收到链接和短讯，在下一批自动开启收信思维。".into(),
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

pub(crate) type SendLetter<'a> = dyn FnMut(&str, Value) -> Result<Value, String> + 'a;
