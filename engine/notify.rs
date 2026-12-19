use crate::tools::Tool;
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const LABEL: &str = "将文字通知留在灵域工作台，不等待答复。";
const NAME: &str = "notify";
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
        input_schema: json!({"type":"object","properties":{"text":{"type":"string","minLength":1}},"required":["text"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
