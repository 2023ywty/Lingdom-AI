use crate::tools::{Access, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const NAME: &str = "apply_patch";
const LABEL: &str = "对工作目录相对路径应用 Codex 补丁。以 *** Begin Patch 开始，*** End Patch 结束。支持 *** Add File:、*** Delete File:、*** Update File: 和紧接其后的 *** Move to:。更新段使用 @@、空格上下文、-旧行、+新行。";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |_| Access::Ordered,
    label: LABEL,
    initial: false,
    batch: false,
    enabled: |menu| matches!(menu.access[NAME].as_str(), Some("initial" | "deferred")),
    declare: |_| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: LABEL.into(),
        input_schema: json!({"type":"object","properties":{
            "patch":{"type":"string","minLength":1}
        },"required":["patch"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
