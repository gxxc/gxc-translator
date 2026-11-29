# GXC Translator

一个只保留核心功能的 Chrome 翻译扩展：划词翻译、网页双语翻译、自定义 AI 模型、翻译人设卡。

## 安装

1. 打开 `chrome://extensions/`
2. 开启右上角「开发者模式」
3. 点击「加载已解压的扩展程序」，选择本目录

## 配置

首次使用打开扩展的「设置」页：

- 接口地址：任意兼容 OpenAI Chat Completions 的服务，例如 `https://api.openai.com/v1`、`https://api.deepseek.com/v1`
- API Key：本地保存在 `chrome.storage.local`，只随翻译请求发送给所填服务
- 模型：例如 `gpt-4o-mini`、`deepseek-chat`
- 人设卡：为不同场景编写 system prompt，并选择默认人设

填好后点击「测试连接」确认可用。

## 使用

- 整页翻译：点击工具栏图标 →「翻译此页」，或按 `Alt+T` 切换
- 划词翻译：选中文本后松开鼠标，卡片显示译文
- 还原：再次按 `Alt+T`，或点击「还原」

## 说明

- 网页翻译按可见块级元素切分，进入视口附近才请求，动态内容会增量翻译
- 译文以 `<span class="gxc-translation">` 追加在原文之后，不修改原 DOM 文本
- 「仅译文」模式会把原始子节点包进 `.gxc-original` 后隐藏，还原时自动展开
- 翻译结果在后台内存中缓存，Service Worker 重启后失效

## 目录

```
manifest.json
src/background/service-worker.js   模型请求、批量解析、缓存
src/content/page-translator.js     整页收集、懒加载队列、双语注入
src/content/selection-translator.js 划词卡片
src/content/content.css            译文样式
src/options/                       设置页
src/popup/                         工具栏弹窗
src/lib/defaults.js                默认配置与人设
```