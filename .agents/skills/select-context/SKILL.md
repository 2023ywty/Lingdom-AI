---
name: select-context
description: 构思。使用 select_context 查看、选取、编辑、比较、恢复或分支一段思维的上下文。
---

# 构思

`select_context` 的 `op` 指定操作，`keys` 是有序编号数组。

- `inspect` 查看心中和材料目录。
- `set` 按 keys 重新组成心中。用现有编号和材料编号混排，可插入、移除、替换、重排。空选仅留原点链接。`原点.md` 是原点正文的编号。
- `append` 追加 keys。只传 keys 等同 append。空数组表示空选。
- `compare` 对照心中与本思维当前保存的心思，`restore` 恢复这份心思。
- `branch` 从心中分出思维。分支上的 set 不改变原思维。
