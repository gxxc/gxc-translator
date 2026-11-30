# 发音按请求携带的词典 id 取音

**Status**: ready-for-agent

**Blocked by**: none

## Goal

把后台取音频的逻辑抽成一个可注入「打开词典读取器」能力的独立模块，导出 `resolveAudio({ key, dictionaryId }, { openReader, activeId })`：

- 请求带 `dictionaryId` → 按该 id 打开读取器。
- 请求不带 → 回落到当前词典（`activeId`）。
- 都没有 → 返回「没有当前词典」。

后台脚本只保留接线：从消息里取 `dictionaryId` 传下去。

## Done when

- 新增模块的单元测试覆盖：带 id、不带 id 回落、无词典三种。
- 两个不同词典的同名 key 分别打开各自的读取器（假读取器必须能区分 id）。
- 后台脚本改为调用该函数，`gxc:audio` 消息透传 `dictionaryId`。
- `npm test` 全绿。

详见 spec：`.scratch/dictionary-switcher/spec.md`（Implementation Decisions → 划词卡片与发音；Testing Decisions 缝 4）
