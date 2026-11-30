# 设置页补「不用本地词典」选项

**Status**: done

**Blocked by**: 01, 02

## Goal

在设置页本地词典列表前加一项「不用本地词典」，样式与词典条目一致；选中后清空当前词典（用 01 的能力）。

- 该条目不带单选框的禁用条件，始终可选。
- 选中状态由当前 id 是否为空决定。
- 已有的「移除词典后自动回退」逻辑维持原状。

## Done when

- 设置页能在词典与「不用本地词典」之间切换，且切到空项后 popup 也显示「不用本地词典」。
- `npm test` 全绿。

详见 spec：`.scratch/dictionary-switcher/spec.md`（Implementation Decisions → 设置页）
