use crate::tools::Tool;
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const LABEL: &str = "向工作台提问，可附选项。默认等待文字答复或跳过。async 为 true 时立即返回问题编号，答复随后续请求送入。";
const NAME: &str = "request_input";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |_| crate::tools::Access::Ordered,
    label: LABEL,
    initial: false,
    batch: false,
    enabled: |menu| matches!(menu.access[NAME].as_str(), Some("initial" | "deferred")),
    declare: |_| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: LABEL.into(),
        input_schema: json!({"type":"object","properties":{
            "question":{"type":"string","minLength":1},
            "options":{"type":"array","items":{"type":"string","minLength":1}},
            "async":{"type":"boolean"}
        },"required":["question"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
