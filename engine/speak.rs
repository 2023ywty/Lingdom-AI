//! Server-owned scene actions. The actor and performance come from the live job.
use crate::tools::{Access, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

pub(crate) const NAME: &str = "speak";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    label: "发言",
    access: |_| Access::Ordered,
    initial: true,
    batch: false,
    enabled: |menu| menu.access["dialogue"] == true,
    declare: |_| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: "向对方公开发言。只有通过此工具发送的文字会交给对方，多次发言按顺序合并。行动完成后由羽点击下一步，未发言则对话停止。".into(),
        input_schema: json!({"type":"object","properties":{"text":{"type":"string"}},"required":["text"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
