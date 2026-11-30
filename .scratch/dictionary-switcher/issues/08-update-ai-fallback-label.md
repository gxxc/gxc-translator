# 修正 AI 兜底说明文字

**Status**: ready-for-agent

**Blocked by**: none

## Goal

设置页「允许 AI 兜底」的说明文字目前是「本地词典未收录时才请求模型接口」。行为上，没有当前词典时也会直接走 AI 且不受该开关影响。把说明文字补清楚，让它与实际行为一致，避免用户以为关掉开关就完全不调模型。

只改文案，不改行为。

## Done when

- 说明文字能表达「只在本地词典未收录时生效；没有当前词典时直接走 AI，与此开关无关」。
- 不改任何逻辑，`npm test` 全绿。

详见 spec：`.scratch/dictionary-switcher/spec.md`（Implementation Decisions → 语言）
