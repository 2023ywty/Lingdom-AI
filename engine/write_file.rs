use crate::tools::{Access, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const NAME: &str = "write_file";
const LABEL: &str = "工作目录内按相对路径写入 UTF-8 全文。新文件省略 version，替换时传入 files.read 返回的 version，父目录须存在。";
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
            "path":{"type":"string"},"text":{"type":"string"},"version":{"type":"string"}
        },"required":["path","text"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
