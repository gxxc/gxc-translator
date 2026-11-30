# 划词词条携带来源词典 id

**Status**: ready-for-agent

**Blocked by**: none

## Goal

划词查询命中本地词典时，返回的词条带上「出自哪本词典」的 id。走 AI 时词条不带这个 id。

缓存 key 已含词典 id，所以同一词典同一词的缓存命中也应带回同一 id——把 id 直接存进缓存条目即可，不要另建索引。

## Done when

- 本地命中 → 词条带词典 id。
- AI 结果 → 词条不带词典 id。
- 第二次同样查询命中缓存，仍带同一词典 id。
- `test/lookup.test.mjs` 覆盖，`npm test` 全绿。

详见 spec：`.scratch/dictionary-switcher/spec.md`（Implementation Decisions → 划词卡片与发音；Testing Decisions 缝 3）
