use crate::tools::{Access, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;
const NAME: &str = "terminal";
const LABEL: &str = "工作目录内启动 Windows PowerShell（当前用户权限）。start 提供 command，可选 tty。返回 id、输出与退出码。运行中用 id 继续 read、write（text 原样，换行需显式提供）、close（关闭管道输入）、stop。list 列出进程。waitMs 为本次等候毫秒，0 立即返回。输出分页用 next 续读 offset。";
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
        input_schema: if menu.access["sandbox"] == true {
            json!({"type":"object","properties":{"op":{"type":"string","enum":["start"]},"command":{"type":"string"}},
                "required":["op","command"],"additionalProperties":false})
        } else { json!({"type":"object","properties":{
           "op":{"type":"string","enum":["start","list","read","write","close","stop"]},
           "command":{"type":"string"},"tty":{"type":"boolean"},"id":{"type":"string"},
           "text":{"type":"string"},"waitMs":{"type":"integer","minimum":0,"maximum":30000},
           "offset":{"type":"integer","minimum":0},"limit":{"type":"integer","minimum":1,"maximum":16384}
        },"required":["op"],"additionalProperties":false}) },
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
