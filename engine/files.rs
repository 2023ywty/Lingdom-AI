use crate::tools::{Access, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const NAME: &str = "files";
const LABEL: &str = "工作目录内用相对路径。stat 定位，list 枚举，read 读 UTF-8，search 用 query 递归查文件名与文本，watch 等一次变化或超时。分页用返回的 offset 续读。";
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
            "op":{"type":"string","enum":["stat","list","read","search","watch"]},
            "path":{"type":"string","description":"默认 ."},
            "query":{"type":"string"},
            "offset":{"type":"integer","minimum":0},
            "ms":{"type":"integer","description":"watch 默认 5000 毫秒"}
        },"required":["op"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};

use crate::{context::Context, tools::{Call, Effect}};

pub(crate) fn execute(name: &str, call: Call<'_, '_>) -> Result<Effect, String> {
    let result = call.host.ok_or("workbench unavailable")?(name, call.id, call.args)?;
    if result.get("error").is_some() {
        Ok(Effect::Failed(result))
    } else {
        Ok(Effect::Append(result, Context::default(), false))
    }
}
