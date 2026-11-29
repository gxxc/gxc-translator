# GXC Translator

Chrome 翻译扩展：右键整页翻译、划词释义、划段对照、术语库、自定义 AI 模型与人设卡。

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
- 术语库：两种类型，固定不翻译（保持原文）与固定翻译（指定译文）；批量导入按逗号、顿号、分号或换行拆分，`原文=译文` 表示固定译法，只写原文表示保持不译

填好后点击「测试连接」确认可用。

## 使用

- 网页翻译：页面右键 →「翻译 / 还原当前网页」，或按 `Alt+T` 切换
- 还原：再按一次 `Alt+T`，或在选中文字的菜单里点「还原原网页」
- 选中文字右键：扩展显示自己的扁平菜单（划词翻译 / 划段翻译 / 加入术语表 / 翻译整个网页 / 还原原网页），不会被 Chrome 收进扩展名二级菜单
- 划词翻译：选「划词翻译」，结果显示音标、词性与多条义项
- 划段翻译：选「划段翻译」，译文直接追加在原文段落下方
- 加入术语表：只能选中单个英文词；多个词、含中文或超过 60 个字符都不加入，底部提示 2 秒
- 开关：点击工具栏图标，随时开关网页翻译、划词与划段

## 说明

- 网页翻译只处理以拉丁字母为主的段落，中文、日文等页面直接跳过
- Chrome 会把同一扩展的多个原生右键项自动折叠进扩展名二级菜单，所以选中文字的操作用页面内菜单渲染
- 术语库优先于人设卡；术语只在当前批次实际出现时才写入提示词
- 术语库左栏是「固定不翻译」的词块，点「→」升级到右栏再填译文；升级后未填译文的词不会生效
- 译文以 `<span class="gxc-translation">` 追加在原文之后，不修改原 DOM 文本；划段翻译与网页翻译共用该样式
- 缓存 key 包含人设；换了术语库想重新翻译，切换人设后先「还原原网页」再翻译
- 翻译结果在后台内存中缓存，Service Worker 重启后失效

## 目录

```
manifest.json
GLOSSARY.md                        共享术语
docs/adr/                          设计决策
src/background/service-worker.js   模型请求、右键菜单、缓存
src/lib/terms.js                   术语命中与提示词拼装
src/content/page-translator.js     整页收集、英文判定、双语注入
src/content/selection-translator.js 划词词典卡片、段下对照、选中菜单
src/content/content.css            译文样式
src/options/                       设置页与术语库
src/popup/                         工具栏开关
src/lib/defaults.js                默认配置、人设与术语库
```
