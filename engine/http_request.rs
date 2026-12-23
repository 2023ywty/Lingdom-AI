use crate::tools::{Access, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const NAME: &str = "http_request";
const LABEL: &str = "直接调用 HTTP/HTTPS（含本机与局域网）。提供 url，默认 GET，headers 为 name/value 数组，body 默认 UTF-8，可用 bodyEncoding=base64。不跟随跳转。请求与响应明文留在本机。只提供 key 和 offset=next 可续读已保存的响应，不再联网。limit 为本次返回字节数，默认 16384。";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |_| Access::Ordered,
    label: LABEL,
    initial: false,
    batch: false,
    enabled: |menu| matches!(menu.access[NAME].as_str(), Some("initial" | "deferred")),
    declare: |menu| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: TOOL.description(menu).into(),
        input_schema: {
            let mut schema = json!({"type":"object","properties":{
            "url":{"type":"string"},"method":{"type":"string"},
            "headers":{"type":"array","items":{"type":"object","properties":{
                "name":{"type":"string"},"value":{"type":"string"}
            },"required":["name","value"],"additionalProperties":false}},
            "body":{"type":"string"},"bodyEncoding":{"type":"string","enum":["utf8","base64"]},
            "timeoutMs":{"type":"integer","minimum":1,"maximum":90000},
            "key":{"type":"string"},"offset":{"type":"integer","minimum":0},
            "limit":{"type":"integer","minimum":4,"maximum":262144},
            "encoding":{"type":"string","enum":["auto","utf8","base64"]}
            },"additionalProperties":false});
            if menu.access["sandbox"] == true {
                schema["required"] = json!(["url"]);
                let fields = schema["properties"].as_object_mut().unwrap();
                fields.remove("key");
                fields.remove("offset");
                fields["timeoutMs"]["maximum"] = json!(60000);
            }
            schema
        },
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
