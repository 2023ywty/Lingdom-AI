---
name: select-context
description: 构思。使用 select_context 查看、选取、编辑、比较、恢复或分支一段思维的上下文。
---

# 构思

`select_context` 的 `op` 指定操作，`keys` 是有序编号数组。

- `tools` 不传 keys 查看可用工具与已加载工具。传 keys 加载指定工具，下次请求起可调用。
- `inspect` 查看心中和材料目录。目录中的材料移出后仍可选回。`origin-link` 是原点链接，`letter-link` 在目录中出现时是来信链接与留言。
- `set` 按 keys 重新组成心中。用现有编号和材料编号混排，可插入、移除、替换、重排。空选清除可选材料。启蒙首个请求含 a00 原点正文，所有请求固定含 a01 自我正文。`原点.md` 是原点正文的编号。
- `append` 追加尚未选入的目录编号，同时保留这次调用与回执。只传 keys 等同 append。空数组表示空选。
- `compare` 对照心中与本思维当前保存的脑海，`restore` 恢复这份脑海。
- `branch` 从心中分出思维。分支上的 set 不改变原思维。
- `heart` 查看本思维的心中、文档目录、其他思维、当前三分钟刻度 tick 和下个刻度时间 next（Unix 毫秒）。
- `document` 用 path 读文档，附 text 写入。version 可校验旧版本。文档相对灵目录，如 印象/一.md。意象/世界意象.md 每刻恢复为统一原文，意象/意象.md 独立保存。事项用 事项/名称.json，text 是 JSON 字符串。定时 {"text":"…","at":12} 仅该刻，时段 {"text":"…","from":12,"until":18} 含首尾，触发一次移出，周期 {"text":"…","from":12,"every":3} 持续。刻度用 heart 返回的实际整数。仅心中的事项参与调度。
- `document` 也可用行动脉络里的完整路径按需读取本灵的本体行动记录，例如请求、回执和事件。此类路径只读。
- `compose` 用 refs 全量替换提前构思的文件引用，例如 {"op":"compose","refs":[{"slot":"b01","path":"意象/意象.md"}],"events":"z99"}。思绪位置 a00 到 z99，同位依数组顺序，events 为新事件位置。每次请求前重读原文件。revision 可校验旧版本。空 refs 清除可选引用，自我不能移动或移除。
- `remind` 用 target 指定本灵的思维名称，text 写提醒。回执的 tick 是最早处理时点，schedule 是目标的调度状态。排队不保证唤醒。
- 单独传 `batch` 数组可依次执行多个操作，例如 `{"batch":[{"op":"inspect"},{"op":"compare"}]}`。后一步看到前一步的变化，失败的步骤不生效。按顺序合并为一份回执，保留在心中。
