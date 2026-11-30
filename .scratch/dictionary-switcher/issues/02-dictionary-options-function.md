# 下拉选项生成纯函数

**Status**: ready-for-agent

**Blocked by**: none

## Goal

在词典展示模块加一个纯函数：给定词典列表（含 id、名称、状态）和当前 id，返回下拉选项数组。规则见 spec：

1. 首项固定「不用本地词典（直接 AI）」，值为空。
2. 可用词典，正常颜色。
3. 不可用词典，红色、禁用、后缀「（需重新授权）」。
4. 列表为空 → 单禁用项「无本地词典」。
5. 有词典但全部不可用 → 单禁用项「无可用词典」。
6. 当前 id 为空 → 不自动挑一本。
7. 当前 id 指向不存在的词典 → 按空处理。

每项至少能表达：值、显示文字、是否禁用、是否为红色、是否为首项的「直接 AI」。

## Done when

- `test/dictionaries.test.mjs` 覆盖上述 7 条，`npm test` 全绿。
- 不改动 popup 或设置页。

详见 spec：`.scratch/dictionary-switcher/spec.md`（Implementation Decisions → 下拉选项生成；Testing Decisions 缝 1）
