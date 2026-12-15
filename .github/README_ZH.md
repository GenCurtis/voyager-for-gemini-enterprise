# Voyager for Gemini Enterprise

面向独立 Gemini Enterprise 应用的浏览器扩展，提供提示词库、会话时间线、阅读宽度和会话导出。

[English](../README.md) · [GitHub Releases](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases) · [贡献指南](CONTRIBUTING.md#贡献指南)

> **Chromium 正式版。** 从[最新发布页](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases/latest)下载可直接加载的 ZIP 并查看安装说明。已在 Brave 上实测一个 Enterprise 部署。

## 功能

- **提示词库**。在页面打开浮动面板并保存常用提示词。启用本站之后，点击提示词在 Enterprise 上默认插入，已保存的偏好优先。如果面板未出现，请检查提示词库的网站覆盖列表是否包含 `vertexaisearch.cloud.google.com`。
- **输入框**。支持补全已保存的提示词、发送快捷键、按账号和组织隔离的本地草稿，以及可选的实时字数统计。
- **新对话默认模型**。在 Enterprise 模型菜单中点击星标即可设置，再点一次取消。偏好按账号、区域和组织保存在本机。
- **会话时间线**。点击时间线标记跳到对应消息。
- **阅读宽度**。调整对话与输入区域的最大宽度。关闭后恢复站点布局。
- **会话导出**。可以导出整段会话，也可以按轮或逐条选择。Brave 已实际生成 JSON、Markdown 和 PNG。PDF 走浏览器打印，端到端验证仍待完成。

目前实测覆盖 Brave 和一个 `vertexaisearch.cloud.google.com` 的 Enterprise 部署，其组织路由为 `/u/<账号>/<区域>/home/cid/<组织>`。在已适配的布局上可使用本地文件夹、近期会话批量操作、最近使用的智能体和已完成的 Deep Research 报告导出。Google Drive 同步尚未接入。参见[浏览器实测](docs/enterprise/FEATURE_PARITY.md)和[逐项移植清单](docs/enterprise/CHROMIUM.md)。

正式包默认在 Enterprise 加载主内容脚本，开发包也会在标准 Gemini 和 AI Studio 加载。两个包均将 ChatGPT 访问设为可选权限。已支持的站点共享编辑器改进，Gemini 和 ChatGPT 的 Markdown 导出会显示本项目的页脚以及本地 UTC 偏移。

### Enterprise 2.4.2.1 功能

- 以下 Enterprise 插件默认关闭，可在弹窗中分别开启。
  - **保留已撤回的回复**仅在当前标签页内存中保留已经显示的文字。可展开或复制，原生提示仍然可见。离开对话或关闭插件即清除。
  - **引用回复**将选中的回答以 Markdown 引用追加到当前草稿，保留已有内容，不会自动发送。
  - **高亮**支持选中已完成回答中的一段文字并选色，点击标记可以添加备注或删除。收藏库按会话归组星标和高亮。Enterprise 标注存储在本机扩展中，在网页内编辑时，站点可以读取编辑框中的备注。
  - **研究资料包**可跨会话收集同一账号、区域和组织下的完整回答或选段。点击已完成回答下方的收集按钮，打开资料包后可排序、添加指令、复制或下载 Markdown，也可追加到草稿。资料保存在本机扩展中，打开面板时网页可读取内容。分享前请检查问题原文和来源链接。暂不支持共享模板或跨站转发。
  - **对话分支**从已完成回答下方打开。可下载截至本次提问的 Markdown，或填入同工作区的新对话草稿。分支不含该题原答案，发送由用户完成。确认发送后可跳转到关联对话或解除本地关联。
  - **上下文同步**默认关闭。授权访问本机、核对 CoBridge 端口并点击同步到 IDE 后，当前对话的全部文本会交给本机监听该端口的应用。请只使用可信服务。扩展不附加会话地址，遇到历史不完整或包含附件会停止。正文仍可能含有敏感链接或标识。
  - **公式复制**支持点击公式复制，也能在复制选区时保留 LaTeX。需要网页提供公式源码。
  - **代码折叠**在有两个及以上可折叠代码块时显示批量操作，保留原生复制和折叠按钮。
  - **Vim 输入**默认进入插入模式，按 `Esc` 进入普通模式，按 `i` 恢复输入。含提及或富文本的草稿仍使用原生编辑。
  - **文件夹**支持在最近会话上方建夹、拖入会话、搜索和合并同一范围的 JSON 文件。侧栏收起时可使用浮动按钮。
  - **侧栏宽度**和**自动收起**可以分别启用。鼠标移入展开，移出收起。
  - **完全隐藏侧栏**可收起左侧剩余的窄栏，保留原生菜单按钮。
  - **输入框折叠**在已有会话的空输入框失焦后生效。点击折叠栏或按 `Ctrl+I`（macOS 用 `Cmd+I`）恢复输入。折叠已有文字的草稿需要单独开启。
  - **防自动跳转**可在阅读上文时阻止网页脚本直接跳到底部，仍可手动滚动或定位到指定轮次。
  - **Markdown 渲染修复**可修正已完成回答的纯文本段落中与标点相邻的粗体显示，保留复制与导出的原文，跳过代码和富文本。
  - **提示词历史**在尝试发送时记录主输入框的文本，拒答也可能留存。点击时钟可回插、复制、删除或清空。每个范围最多保存 500 条、共 2 MiB，每条最多 50,000 个字符。关闭功能会停止记录，已有历史须另行清除。
  - **回答完成通知**需要浏览器通知权限。已有会话在后台完成新回复时发出通用提醒，省略对话内容和链接。点击可返回经核验的原对话。新对话的首条回答暂不提醒。
  - 可渲染已发送消息中的 **LaTeX**，在 **Mermaid、ECharts、WaveDrom** 图表和源码之间切换，或为 Voyager 控件启用 **Nord** 配色。
- 文件夹和提示词历史仅保存在本地，按账号路径、区域、组织区分。退出登录后账号序号可能被复用，共用电脑时建议使用不同的浏览器配置。
- 面板中的 **Create** 可把插件需求填入空白新对话，由你检查并发送。检测到草稿或附件时会中止。
- 在 Enterprise 网站开启提示词库后，匹配已保存模板的单段纯文本会折叠为标签，点击可查看原文和填入的值。富文本保持原样，导出仍用原文。
- 同时开启时间线和消息时间戳后，插件会记录新发送消息的时间。星标和发送时间按账号路径、区域、组织和对话区分。导出会保留连续提问和附件名，遇到内容不全会标明。
- 在弹窗开启**站点检查**，可定位缺失的网页控件。预览脱敏报告后可自行选择要提交到[本项目问题表单](https://github.com/GenCurtis/voyager-for-gemini-enterprise/issues/new?template=bug_report.yml)的内容。插件不会自动提交。

## 安装与开发

已发布的扩展包及对应安装说明会出现在 [GitHub Releases](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases)。也可按[源码安装步骤](../README.md#install)在 Chrome 或 Brave 加载。开发命令、分支和验证要求见[贡献指南](CONTRIBUTING.md#贡献指南)。

参与测试时，也可以从 [CI 运行](https://github.com/GenCurtis/voyager-for-gemini-enterprise/actions/workflows/ci.yml)下载 `voyager-enterprise-<version>-chromium` 制品。解压制品及其中的 Chromium ZIP 后，加载含有 `manifest.json` 的目录。

本项目源自 [Voyager](https://github.com/voyager-crew/voyager)，遵循 [GPL v3](../LICENSE)。第三方项目的署名见[许可声明](../THIRD_PARTY_NOTICES.md)。
