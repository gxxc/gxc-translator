# popup 词典下拉框

**Status**: open

**Blocked by**: 01, 02

## Goal

在 popup「模型接口」行下方新增「本地词典」下拉框：

- 选项由 02 的纯函数生成，样式与「模型接口」行一致。
- 打开时渲染；当前 id 指向不存在的词典时清空并回落到「不用本地词典」（用 01 的清空能力）。
- 选中后写入存储、同步 popup 本地状态、提示「已切换词典」。
- 写入只改动当前词典这一个字段：读现有设置、改这一字段、写回，不用初始化缓存的整份设置覆盖。
- 不可用项标红；当前词典不可用时 `<select>` 自身文字也标红。

## Done when

- 无词典、全不可用、混合三种状态下 popup 显示符合 spec。
- 切换后设置页看到一致结果。
- `npm test` 全绿。

详见 spec：`.scratch/dictionary-switcher/spec.md`（Implementation Decisions → 下拉选项生成、红色落点、popup）
