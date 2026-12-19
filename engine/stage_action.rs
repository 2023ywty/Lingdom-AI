//! Server-owned scene actions. The actor and performance come from the live job.
use crate::tools::{Access, Tool};
use codex_protocol::dynamic_tools::DynamicToolFunctionSpec;
use serde_json::json;

pub(crate) const NAME: &str = "stage_action";
const LABEL: &str = "小剧场。observe 查看时点、公开记录、自身设置和道具行为格式。settings 修改自己的运行参数，scope 为 default（灵）、thought（当前思维）、mail（收信）、next（下一次行动），inherit 指收信时继承母思维模型，disturb 指当前思维接受的最高打扰方式。plan 用未来时点 at 和文字 text 安排唤醒自己的持续性思维。prop 用 text 提交道具行为的 JSON 字符串。";

pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    label: LABEL,
    access: |_| Access::Ordered,
    initial: true,
    batch: false,
    enabled: |menu| menu.access[NAME] == "initial",
    declare: |_| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: LABEL.into(),
        input_schema: json!({"type":"object","properties":{
            "op":{"type":"string","enum":["observe","settings","plan","prop"]},
            "scope":{"type":"string","enum":["default","thought","mail","next"]},
            "model":{"type":"string"},"effort":{"type":"string"},
            "retries":{"type":"integer","minimum":0},
            "disturb":{"type":"string","enum":["wait","append","interrupt"]},
            "inherit":{"type":"boolean"},"at":{"type":"integer","minimum":0},
            "text":{"type":"string"}
        },"required":["op"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| crate::files::execute(NAME, call),
};
