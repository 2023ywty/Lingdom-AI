//! Wait for the requested interval or a workbench wake event.
use crate::{
    context::Context,
    tools::{Effect, Tool},
};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const LABEL: &str = "等待指定毫秒数，工作台可提前结束等待。返回实际时长和原因。等待计入本轮请求的工具时限。";
const NAME: &str = "clock_wait";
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
        input_schema: json!({"type":"object","properties":{"ms":{"type":"integer","minimum":1}},"required":["ms"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| {
        if call.args.as_object().map(|m| m.len()) != Some(1)
            || call.args["ms"].as_u64().unwrap_or(0) == 0
        {
            return Ok(Effect::Failed(
                json!({"error":"expected a positive integer ms"}),
            ));
        }
        let result = call.host.ok_or("clock unavailable")?(NAME, call.id, call.args)?;
        if matches!(result["reason"].as_str(), Some("elapsed" | "interrupted")) {
            Ok(Effect::Append(result, Context::default(), false))
        } else {
            Ok(Effect::Failed(result))
        }
    },
};
