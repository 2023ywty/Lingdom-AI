//! The server supplies the same UTC reading to the page and the model.
use crate::{
    context::Context,
    tools::{Effect, Tool},
};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const LABEL: &str = "读取服务器当前 UTC 时间";
const NAME: &str = "clock_now";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |_| crate::tools::Access::HostRead,
    label: LABEL,
    initial: false,
    batch: false,
    enabled: |_| true,
    declare: |_| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: LABEL.into(),
        input_schema: json!({"type":"object","properties":{},"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| {
        if call.args != &json!({}) {
            return Ok(Effect::Failed(json!({"error":"expected no arguments"})));
        }
        let result = call.host.ok_or("clock unavailable")?(NAME, call.id, call.args)?;
        if result["utc"].is_string() {
            Ok(Effect::Append(result, Context::default(), false))
        } else {
            Ok(Effect::Failed(result))
        }
    },
};
