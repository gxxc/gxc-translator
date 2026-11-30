# 词典存储：清空当前词典

**Status**: ready-for-agent

**Blocked by**: none

## Goal

给词典存储模块加「清空当前词典」的能力，直接写入空串。

现有「设为当前」要求先按 id 取到词典，取不到就报错，不能用来清空；移除词典时的「自动回退到第一本可用词典」也不能被这次清空触发——清空是用户的显式选择。

## Done when

- 清空后 `activeId()` 返回空串。
- 存在其他可用词典时清空，也不会自动选中其中一本。
- 对不存在的 id 清空不抛错（幂等）。
- `test/dictionary-store.test.mjs` 覆盖以上三条，`npm test` 全绿。

详见 spec：`.scratch/dictionary-switcher/spec.md`（Implementation Decisions → 词典存储模块；Testing Decisions 缝 2）
