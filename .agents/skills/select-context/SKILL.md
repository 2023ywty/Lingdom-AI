---
name: select-context
description: 构思。使用 select_context 查看、选取、编辑、比较、恢复或分支一段思维的上下文。
---

# 构思

`select_context` 的 `op` 指定操作，`keys` 是有序编号数组。

- `tools` 不传 keys 查看可用工具与已加载工具。传 keys 加载指定工具，下次请求起可调用。
- `inspect` 查看心中和材料目录。目录中的材料移出后仍可选回。`origin-link` 是原点链接，`letter-link` 在目录中出现时是来信链接与留言。
- `set` 按 keys 重新组成心中。用现有编号和材料编号混排，可插入、移除、替换、重排。空选仅留原点链接。`原点.md` 是原点正文的编号。
- `append` 追加尚未选入的目录编号，同时保留这次调用与回执。只传 keys 等同 append。空数组表示空选。
- `compare` 对照心中与本思维当前保存的心思，`restore` 恢复这份心思。
- `branch` 从心中分出思维。分支上的 set 不改变原思维。
- 单独传 `batch` 数组可依次执行多个操作，例如 `{"batch":[{"op":"inspect"},{"op":"compare"}]}`。后一步看到前一步的变化，失败的步骤不生效。按顺序合并为一份回执，保留在心中。
