# 从一次模型调用开始

[并行分支](fork.rs) · [母输入复用和并行订阅实测](../设计记录/Core/13-并行分支与缓存.md)

2026-12-18（上海） · [Core 重构入口](../README.md) · [原生 Agent 对照](../设计记录/Core/08-实验与复查.md#L62) · [本次离线记录](../../_archive/灵域·AI-数据-20261219-224331/实验/single-step.log)

羽主导从 Codex Core 重构灵域。先实现上下文管理和 Agent 的底层能力，随后再接入灵域架构。[构思](选取上下文.md)已接入灵的思维目录。[执行器](initial.rs)编入同级 Core 订阅程序，启蒙与收信共用同一循环，处理构思、寄信、时间查询、等待、项目文件、文件补丁和工作台答复。[本机服务](../server/README.md)负责网页、创建灵、信件投递、自动收信和运行记录。

新行动由[灵域工具声明](abilities.json)和[工具入口](abilities.rs)提供分组操作。网页和模型的操作实例、实测效果及兼容路径见[灵域工具与实测](../设计记录/Core/17-灵域工具与实测.md)。

[工具注册](tools.rs)和[执行分发](dispatch.rs)由 `TOOLS` 收录各模块的 `Tool`，每项提供目录简述、启用条件、起始加载方式、声明生成、是否接受批量参数和执行函数。可用工具按配置在起始声明或[按需装载](选取上下文.md#查看和加载工具)时生成。模型回执中的调用由 `Thinking::dispatch` 送入同一注册表。操作说明见[批量构思](选取上下文.md#批量构思)，记录字段见[网页与接口](../server/README.md#模型可调用的操作)。

异步调用的生命周期、实测和 Code Mode 接入条件见[工具执行与交互](工具执行与交互.md)。

后续实现见[通用拼装](拼装.md)和[选取上下文 Skill 与 Luna 实测](选取上下文.md)。[库入口](lib.rs)统一导出单次调用、拼装和选材。

## 一步做了什么

1. 调用方准备一个 Core 客户端会话和请求元数据，明确给出模型资料、思考强度、基础指令和有序输入。[Step::new](step.rs#L37) 把这些值放进本次调用。可以在发送前检查和调整公开字段。
2. [Step::run](step.rs#L58) 消费这份输入，调用一次 [ModelClientSession::stream](../../codex-core/upstream/codex-rs/core/src/client.rs#L2933)。HTTP、WebSocket 和传输重试由所传客户端处理。一次调用可能涉及多次网络尝试。
3. Core [构造请求](../../codex-core/upstream/codex-rs/core/src/client.rs#L1262)。本次由本地 HTTP 接收端保存请求体，可以和第一步逐项对照。普通的事件回调本身看不到网络请求体。
4. 回调按收到的次序观察 Core 事件，包括尚未经本库校验的完成事件。返回的 `Reply.items` 按顺序收集完整的 `OutputItemDone`。实时文本片段只用于观察，避免与完整项重复拼接。流出错时检查返回的 `CodexErr`，之前收到的条目仍可由观察者记录。
5. 到此返回。调用方可以取用这些条目、保留别的历史或结束。工具请求只是一项输出。是否执行、怎样回填、下一步使用哪个模型都需要另外的调用。

## 从输入到请求

[旧订阅程序](../../codex-core/subscription.rs#L213)曾用 `gpt-6-luna`、`low` 和两句文字得到一次真实回复，[记录](../../codex-core/logs/subscription-live.log)共 25 Token。下面在[离线夹具](../../codex-core/研究/0.177.1/single_step.rs#L37)里重新使用这几个值，固定本地模型资料与 HTTP 路径。没有读取原账号的模型目录，也没有抓到当时的原始请求。

| [本次实际请求体](../../_archive/灵域·AI-数据-20261219-224331/实验/single-step.log)中的内容 | 如何产生和控制 |
|---|---|
| `model`、`reasoning.effort` | 调用方传入模型资料和强度。Core 按[模型定义](../../codex-core/upstream/codex-rs/protocol/src/openai_models/reasoning_effort.rs#L10)解析强度。服务端另报模型名时才有 `server_model` |
| `reasoning.summary`、`reasoning.context` | 初始沿用模型摘要设置，调用方可改。Core [按能力和协议筛选](../../codex-core/upstream/codex-rs/core/src/client.rs#L1239)。本次看到 `auto`，关闭摘要后该字段消失。模拟 Lite 分支还有 `all_turns` |
| `input` | [默认基础指令](../../codex-core/upstream/codex-rs/protocol/src/models.rs#L1856)由调用方显式覆盖。传空串时本例只发用户项。传 `Answer briefly.` 时，Core 在原有用户项前放入一项 `developer`。两次请求均无顶层 `instructions` |
| `tools`、`tool_choice`、`parallel_tool_calls` | 普通样本是空数组、`auto`、`false`。[Prompt 的工具列表、并行开关和缓存时长](../../codex-core/upstream/codex-rs/core/src/client_common.rs#L26)在外部库不可直接设置。手动指定 Lite 资料后，测试通过 `input[].additional_tools` 传了一份函数声明，顶层无 `tools`。后续[真实订阅实测](选取上下文.md#查看和加载工具)已验证 Lite 声明 |
| `text.format` | 调用方给出输出 JSON Schema 和严格模式，Core [组装格式](../../codex-core/upstream/codex-rs/codex-api/src/common.rs#L535)。模拟端只检查收到的结构，不检验模型遵循程度 |
| `stream`、`store`、`include` | 此路径由 Core 写入 `true`、`false`、`["reasoning.encrypted_content"]`。这些请求参数不能证明服务端保留行为，也没有提供明文的内部推理 |
| `client_metadata`、`prompt_cache_key` | 元数据携带安装、会话、线程、回合和窗口标识，本例均为测试值。三次调用的[缓存键](../../codex-core/upstream/codex-rs/core/src/client.rs#L809)相同。没有实测缓存命中 |
| 可选项 | `service_tier` 可逐次指定，受模型和提供方影响。该样本没有传入服务档。其余可选字段见[请求类型](../../codex-core/upstream/codex-rs/codex-api/src/common.rs#L408) |

## 同一会话，三份上下文

同一 `ModelClientSession`、模型、元数据、基础指令和缓存键。[第三次由调用方明确选用第一次的输出](../../codex-core/研究/0.177.1/single_step.rs#L219)，跳过第二次。下表省略每次相同的首项 `developer / Answer briefly.`。

| 请求 | 接收端其余输入，按顺序 | 模拟回复 | 模拟用量 |
|---|---|---|---|
| 1 | user · Reply with exactly CORE_OK. | CORE_OK | 30 输入，7 输出，合计 37 |
| 2 | user · NEXT | SECOND | 未报告 |
| 3 | user · Reply with exactly CORE_OK. → assistant · CORE_OK → user · NEXT | THIRD | 明确报告 0 |

本例验证了调用方能够选择历史并重放完整输出。第 1 次的缓存读 8、缓存写 5 和推理输出 2 属于用量明细，不再加到总量中。WebSocket 增量续传、真实缓存命中和切换模型后的保留情况需要分别观察。

## 流结束时能知道什么

- [工具样本](../../codex-core/研究/0.177.1/single_step.rs#L293)收到了 `read_sample({})`，调用编号 `tool_1`。接收端只收到一次 HTTP 请求。对照[原生 Agent 记录](../../_archive/灵域·AI-数据-20261219-224331/实验/agent-loop.log)，原生循环在收到工具结果后还会提交下一次模型请求。
- [异常样本](../../codex-core/研究/0.177.1/single_step.rs#L335)覆盖收到完整项后断流、创建和完成编号不符、中途换编号、超出输出上限。前三者均报错，第四种返回的错误还携带 6 个模拟 Token。失败也可能有用量。
- [Core 的事件转换](../../codex-core/upstream/codex-rs/codex-api/src/sse/responses.rs#L480)可把中断和正常的 `end_turn=false` 都交成 `Completed`。仅凭这一标志无法确认停止原因。若要区分，需要在转换前保留原始终态。
- [服务端报告的推理项移除原因](../../codex-core/upstream/codex-rs/codex-api/src/sse/responses.rs#L384)保留为可选计数表。本例分别模拟了无报告、空表、一次前缀不匹配。不能由此推断某个真实模型如何处理历史。

## 本机复查

在 `D:\AiSpace\Development\codex-core` 下用 PowerShell 7 运行。脚本使用锁定的 0.177.1 依赖，先编译独立的 `liblingyu_step.rlib`，再链接单步、拼装及选材测试。生成文件放在开发环境的 `cache/core-research-0.177.1`。没有启动另一套灵域服务。

```powershell
pwsh.exe -NoProfile -File ./研究/0.177.1/probe.ps1 -Name single_step -DirectLoopback
```

[脚本](../../codex-core/研究/0.177.1/probe.ps1) · [输入与断言](../../codex-core/研究/0.177.1/single_step.rs) · [初版校验值](../../_archive/灵域·AI-数据-20261219-224331/实验/single-step.sha256)。初版单步测试覆盖 4 组、12 次本机 HTTP 请求。后续的订阅实测与当前复查范围见[选取上下文](选取上下文.md)。灵域网页接入仍为待端到端验收草稿。
