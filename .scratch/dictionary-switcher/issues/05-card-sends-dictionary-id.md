# 划词卡片记住并上送来源词典 id

**Status**: done

**Blocked by**: 03, 04

## Goal

内容脚本渲染划词卡片时记住词条自带的词典 id，点发音（词头美音/英音、例句发音）时随 `gxc:audio` 请求一起发出。

- 词条不带 id（AI 释义）时，请求不带 `dictionaryId`，由后台回落当前词典。
- 现有卡片渲染逻辑保持不变，只加这个 id 的传递。

## Done when

- 本地词条的发音请求包含正确的 `dictionaryId`。
- AI 词条的发音请求不含 `dictionaryId`。
- 无构建，`chrome://extensions` 重新加载后可手工验证。
- `npm test` 全绿。

详见 spec：`.scratch/dictionary-switcher/spec.md`（Implementation Decisions → 划词卡片与发音）
