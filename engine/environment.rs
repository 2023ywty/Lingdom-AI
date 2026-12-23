use crate::tools::{Access, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

const NAME: &str = "environment";
const LABEL: &str = "本机执行环境。status 查系统、工作目录和工具权限，devices 查 CPU、内存、磁盘和显示设备。variables 列变量名，names 指定读取或 all=true 读取全部值（含凭据，会进入模型与记录）。wait 等待 directory 目录就绪。change 用绝对 directory 接入或切换当前行动项目，或用 variables 数组设置后续终端环境，省略 value 恢复继承。已有进程不变。首次接入新增的文件工具从下一次推理可用。";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |args| match args["op"].as_str() {
        Some("status" | "variables" | "devices") => Access::HostRead,
        _ => Access::Ordered,
    },
    label: LABEL,
    initial: false,
    batch: false,
    enabled: |menu| matches!(menu.access[NAME].as_str(), Some("initial" | "deferred")),
    declare: |menu| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: TOOL.description(menu).into(),
        input_schema: json!({"type":"object","properties":{
            "op":{"type":"string","enum":["status","devices","variables","wait","change"]},
            "names":{"type":"array","items":{"type":"string"}},"all":{"type":"boolean"},
            "directory":{"type":"string"},"ms":{"type":"integer","minimum":0,"maximum":30000},
            "variables":{"type":"array","items":{"type":"object","properties":{
                "name":{"type":"string"},"value":{"type":"string"}
            },"required":["name"],"additionalProperties":false}}
        },"required":["op"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
