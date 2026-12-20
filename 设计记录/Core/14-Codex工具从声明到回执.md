# Codex 工具从声明到回执

2026-12-20（上海） · [Core 研究目录](README.md) · [执行与真实改动](04-工具与真实改动.md) · [首场实测与灵域改造建议](15-灵域工具与构思改造建议.md)

**阅读范围**　以本机 [Codex rust-v0.177.1](https://github.com/openai/codex/tree/68bee04c62461278e97c4b88a9b04770aaa8539b/codex-rs) 为工程基线。下文分清完整 Codex 的原生行为、OpenAI 公共 API 支持的选择、灵域自己装配的 Core Lite 请求。只有后者的实际发送记录能说明这场演出用了什么。本文没有变更任何提示词、配置或工具。

## 1　从一个成品看四份不同的信息

以 Codex 的 `update_plan` 为例。它更新任务清单，名字容易和 Codex 的 Plan 模式混淆。锁定版本中，配置决定它是否注册，处于 Plan 模式时处理器还会明确拒绝该调用。

| 谁在读取 | 实际得到什么 | 本机源码 |
|---|---|---|
| 模型在调用前 | 函数名、用途、参数描述、类型、必填项、枚举和限制 | [plan_spec.rs](../../../codex-core/upstream/codex-rs/core/src/tools/handlers/plan_spec.rs#L7) |
| 模型使用某套原生提示模板时 | 为什么维护计划、何时更新、界面会展示什么。模板里还有对行为的要求，是否生效取决于实际使用的模型与模板 | [prompt.md](../../../codex-core/upstream/codex-rs/models-manager/prompt.md#L54) 及[后半段](../../../codex-core/upstream/codex-rs/models-manager/prompt.md#L267) |
| 执行代码 | 已绑定的会话与轮次、工具载荷、调用编号等。按运行模式及 Rust 参数类型检查 | [注册位置](../../../codex-core/upstream/codex-rs/core/src/tools/spec_plan.rs#L1515) · [参数类型](../../../codex-core/upstream/codex-rs/protocol/src/plan_tool.rs#L7) · [执行器](../../../codex-core/upstream/codex-rs/core/src/tools/handlers/plan.rs#L63) |
| 事件消费者与下一次推理 | 事件取得整个计划，普通函数调用向模型回传简短成功结果。两处信息量不同 | [事件发出](../../../codex-core/upstream/codex-rs/core/src/tools/handlers/plan.rs#L91) · [回执](../../../codex-core/upstream/codex-rs/core/src/tools/handlers/plan.rs#L23) · [App Server 通知](../../../codex-core/upstream/codex-rs/app-server/src/bespoke_event_handling.rs#L1351) |

### 模型看到的函数

下面按本机定义重排并译为中文，保留字段、约束和嵌套。它是源码还原示例，首场未注册 `update_plan`。在线对照见 [OpenAI 官方声明](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/plan_spec.rs) 和[处理器](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/plan.rs)，main 会继续变化。

```json
{
  "type": "function",
  "name": "update_plan",
  "description": "更新计划，可解释本次变化。每一步有内容和状态，同时最多一步进行中。",
  "strict": false,
  "parameters": {
    "type": "object",
    "additionalProperties": false,
    "required": ["plan"],
    "properties": {
      "explanation": {"type": "string", "description": "可选的更新说明"},
      "plan": {
        "type": "array", "description": "步骤列表",
        "items": {
          "type": "object", "additionalProperties": false,
          "required": ["step", "status"],
          "properties": {
            "step": {"type": "string", "description": "步骤内容"},
            "status": {"type": "string", "description": "当前状态",
                       "enum": ["pending", "in_progress", "completed"]}
          }
        }
      }
    }
  }
}
```

值得注意的细节是“同时最多一步进行中”写在描述里。参数类型能排除未知状态和未知字段。上述处理器在解析成功后就发送事件，未在该处逐项统计进行中的步骤数。**说明中的约定、可由结构检查的条件、执行时实际检查的条件，要分开记录。**

### 一次工具调用如何走完

```mermaid
sequenceDiagram
    participant M as 模型
    participant C as Codex 工具分发
    participant H as PlanHandler
    participant E as 会话事件消费者
    M->>C: function_call，含 call_id 和 arguments
    C->>H: 带上会话、轮次、载荷
    alt 类型或运行模式不允许
        H-->>C: RespondToModel，说明失败原因
    else 可执行
        H->>E: PlanUpdate，完整步骤及说明
        H-->>C: PlanToolOutput
    end
    C-->>M: 续推时回填配对的 function_call_output
```

普通函数通道的成功信息是 `Plan updated`。模型已提交完整计划，回执只需确认结果。处理器还为日志、Code Mode 提供各自的输出。App Server 是消费事件的一条示例路径，灵域可以在自有服务中做同类分发，无须切换运行后端。提交工具调用、执行成功、事件送达、界面渲染、下一轮实际收到回执，分别有独立证据。

## 2　工具究竟怎样进入模型请求

[公共 Function Calling 指南](https://developers.openai.com/api/docs/guides/function-calling)给出了函数定义、模型返回调用、应用执行、应用回传结果、模型继续的流程。对灵域最有用的是把已知身份和执行环境留给代码，给参数独立描述，呈现返回意义，用结构减少无效组合。总是连续执行且中间无需选择的动作，可以放进一次工具调用。示例和具体使用策略按实际任务评估。

| 位置 | 本机源码能确认的事实 | 对灵域的影响 |
|---|---|---|
| 动态工具转换 | [入口](../../../codex-core/upstream/codex-rs/tools/src/responses_api.rs#L83)经过工具定义解析，[转换](../../../codex-core/upstream/codex-rs/tools/src/responses_api.rs#L169)写入 `strict: false`，按需保留 `defer_loading` | 仅修改 Skill 或参数文字无法开启严格模式。即使将来启用，仍需执行前校验身份、版本和状态 |
| 输出结构 | [ResponsesApiTool](../../../codex-core/upstream/codex-rs/tools/src/responses_api.rs#L33) 的 `output_schema` 标有 `serde(skip)` | 该字段能供内部代码使用，经这条序列化路径不会自动出现在模型看到的工具定义中。函数回执要自行构造 |
| 命名空间 | [Lite 序列化](../../../codex-core/upstream/codex-rs/tools/src/tool_spec.rs#L94)收拢普通函数和默认命名空间成员，保留已有非空描述，其他命名空间单独序列化。[默认描述](../../../codex-core/upstream/codex-rs/tools/src/responses_api.rs#L63)为空 | 可以先保留默认 `functions`，优先改描述和发现入口。自定义命名空间另需打通可见性判断、路由和回放 |
| 请求组装 | [Core 客户端](../../../codex-core/upstream/codex-rs/core/src/client.rs#L1299)区分普通 Responses 的顶层工具与 Lite 的 `developer / additional_tools`。非空基础指令另行加入前缀 | 灵域[自行编码声明](../../engine/tools.rs#L141)并放进输入。核对 `wire.input`，避免再用另一条路径重复插入 |
| 并行 | [请求构造](../../../codex-core/upstream/codex-rs/core/src/client.rs#L1412)将并行工具开关与是否 Lite 联合判断 | 首场 `parallel_tool_calls=false`。单次工具内部的批处理、多个思维并发、同一响应内多次原生调用，是三个不同问题 |

**三种 Schema 各管什么**

1. `parameters` 描述模型能提交的函数参数。使用公共 API 严格模式时要同时符合其支持的 JSON Schema 子集、必填和额外字段规则。
2. 工具执行器自己的返回类型，决定哪些结果能够被程序验证。普通函数回传时，`function_call_output.output` 可以装序列化后的 JSON。由实际输出决定模型看到了哪些字段。
3. 请求中的 `text.format` 约束模型最终生成的文本。首场临时收信使用它提交判断，见[生成与检查](../../engine/stage.rs#L52)。它既不校验工具参数，也不规定工具回执。

### 首场的最小调用链

白雪在 23:46 主动查看心中。下列为原始字段选摘，省去元数据，结果列表见下一篇。数组下标从零开始。

```text
事件-01.jsonl → wire → input[0]
  type = additional_tools，role = developer
  tools[0] = namespace functions，description 为空
  tools[0].tools[0] = select_context
  同组另有 send_letter、terminal、stage_action

回执-01.json → items 中的 function_call
  name = select_context
  arguments = {"op":"inspect"}    （实际字段是字符串）
  call_id = call_2cb1432eac2b419588e086c8f3b5c536

事件-02.jsonl → wire
  input[0..35]    与上次逐项相同
  input[36]       reasoning 项，保留模型返回的加密内容
  input[37]       function_call
  input[38]       function_call_output，同一 call_id
                  output 为包含 catalog 和 current 的 JSON 字符串
```

[首次发送记录](../../../灵域·AI-数据/小剧场/场次/01a29063-26f2-7cc7-9916-b55f24f1ae67/分支/01a29063-26f3-79aa-bfcc-63c9f6ef90d8/行动/唤醒-01a2906d-e078-74c3-9351-e6c70598ba9f/事件-01.jsonl) · [模型返回](../../../灵域·AI-数据/小剧场/场次/01a29063-26f2-7cc7-9916-b55f24f1ae67/分支/01a29063-26f3-79aa-bfcc-63c9f6ef90d8/行动/唤醒-01a2906d-e078-74c3-9351-e6c70598ba9f/回执-01.json) · [下一次发送记录](../../../灵域·AI-数据/小剧场/场次/01a29063-26f2-7cc7-9916-b55f24f1ae67/分支/01a29063-26f3-79aa-bfcc-63c9f6ef90d8/行动/唤醒-01a2906d-e078-74c3-9351-e6c70598ba9f/事件-02.jsonl)

对推理模型，保留与调用关联的原始推理项及配对结果。重组上下文时，灵域把同一响应与其回执作为一个材料组处理。不要将加密项解释成可读独白。上述 `wire` 是本机 Core 捕获的出站 JSON，不能据此断言上游内部怎样转换成模型 Token。

## 3　能力发现、加载与 Skill

| 机制 | 开始时有什么 | 调用之后发生什么 |
|---|---|---|
| [OpenAI 公共 Tool Search](https://developers.openai.com/api/docs/guides/tools-tool-search) | 搜索入口和可搜索对象的提示。延迟函数可以保留名称及简介，命名空间可只露出组名和简介 | 相关定义放到上下文后部，减少无关输入，尽量保留已有前缀 |
| 完整 Codex 0.177.1 | [暴露规则](../../../codex-core/upstream/codex-rs/core/src/tools/spec_plan.rs#L480)按模型与配置组装。[搜索声明](../../../codex-core/upstream/codex-rs/core/src/tools/handlers/tool_search_spec.rs#L16)支持附来源说明，也支持由其他位置展示来源 | [搜索处理器](../../../codex-core/upstream/codex-rs/core/src/tools/handlers/tool_search.rs#L303)返回匹配工具，[专门的输出项](../../../codex-core/upstream/codex-rs/core/src/tools/context.rs#L301)携带工具定义。该实现支持对延迟工具元信息做 BM25 检索 |
| 灵域本场 | 四个函数常驻。`select_context` 的说明里有一行 `tools` 用法，七个延迟工具的清单仅存在于运行时 | [discover](../../engine/tools.rs#L101)不传 keys 查目录，传 keys 请求装载。后续请求带新的 `additional_tools`，分发时按发起调用的那次声明检查 |

**可直接借鉴**　让模型提前知道可发现的能力范围，低频能力按需给详细参数。目录应与当前权限一致。保留稳定的历史前缀，实际缓存收益看回报用量。[母子分支实测](13-并行分支与缓存.md)只能说明对应实验。

**尚未验证**　首场没有启用官方 Tool Search。现有订阅、Lite 模式、非默认命名空间、原生搜索返回项这一整套能否原样工作，不能从公共 API 文档或序列化成功推出。灵域当前 [visible 和 arguments](../../engine/tools.rs#L159)还只识别默认函数空间。无需等这件事确认后才改进工具目录。

### Skill 的位置

[官方 Skills 文档](https://developers.openai.com/codex/skills)说明了渐进读取。Codex CLI 自 0.176.0 起默认初始清单列名称与位置，简介可配置。执行环境和版本会影响展示，选用后再读取正文，进一步资源按需取用。本机可以对照[目录提示的构造](../../../codex-core/upstream/codex-rs/ext/skills/src/catalog_prompt.rs#L106)和[条目渲染](../../../codex-core/upstream/codex-rs/ext/skills/src/render.rs#L409)。

灵域目前只有[构思 Skill](../../.agents/skills/select-context/SKILL.md)参与本场。它由 [include_str!](../../engine/select_context.rs#L29)编入程序，[声明生成时](../../engine/select_context.rs#L93)去掉 YAML 文件头，替换剧场的 heart 说明，增补读信条款，整段装入 `description`。因此修改此文件需要重新编译才影响该路径，单改文件头的描述不会改变这份请求。上游 Skill 目录与选择机制不会随一次 Core 模型访问自动出现。

## 4　下次升级时只追这几条变化

- 新版本先对照动态函数转换、Lite 命名空间序列化、客户端组装，随后比较实际出站字段。字段写进 Rust 结构和最终发出之间有转换。
- 用一份无副作用的读取操作检查声明、模型调用、执行事件和下一轮的配对。用一次会改变状态的操作检查真实提交与失败恢复，避免复用真实收件人。
- 同一场内把本体和收信分开看。模板、收件地址枚举、按需工具和强制输出结构都会改变请求。不要用第一条请求推断整场。
- [工程改造建议](15-灵域工具与构思改造建议.md)另存，避免把官方实现细节、实测现状和羽尚未决定的规则混写。
