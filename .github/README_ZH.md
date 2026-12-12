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

目前实测覆盖 Brave 和一个 `vertexaisearch.cloud.google.com` 的 Enterprise 部署，其组织路由为 `/u/<账号>/<区域>/home/cid/<组织>`。文件夹、批量删除、Gems、Deep Research 专用导出和 Google Drive 同步暂不在本版支持范围。浏览器证据和未移植项目见[功能对照](docs/enterprise/FEATURE_PARITY.md)。

正式包默认在 Enterprise 加载主内容脚本，开发包也会在标准 Gemini 和 AI Studio 加载。两个包均将 ChatGPT 访问设为可选权限。已支持的站点共享编辑器改进，Gemini 和 ChatGPT 的 Markdown 导出会显示本项目的页脚以及本地 UTC 偏移。

### Chromium 开发版 2.4.1.0（尚未发布）

- 新增四个默认关闭的 Enterprise 插件，可在弹窗中分别开启。
  - **引用回复**将选中的回答以 Markdown 引用追加到当前草稿，保留已有内容，不会自动发送。
  - **公式复制**支持点击公式复制，也能在复制选区时保留 LaTeX。需要网页提供公式源码。
  - **代码折叠**在有两个及以上可折叠代码块时显示批量操作，保留原生复制和折叠按钮。
  - **Vim 输入**默认进入插入模式，按 `Esc` 进入普通模式，按 `i` 恢复输入。含提及或富文本的草稿仍使用原生编辑。
- 在 Enterprise 网站开启提示词库后，匹配已保存模板的单段纯文本会折叠为标签，点击可查看原文和填入的值。富文本保持原样，导出仍用原文。
- 开启消息时间戳后，插件会记录新发送消息的时间。星标和发送时间按账号路径、区域、组织和对话区分。导出会保留连续提问和附件名，遇到内容不全会标明。
- 在弹窗开启**站点检查**，可定位缺失的网页控件。预览脱敏报告后可自行选择要提交到[本项目问题表单](https://github.com/GenCurtis/voyager-for-gemini-enterprise/issues/new?template=bug_report.yml)的内容。插件不会自动提交。

## 安装与开发

已发布的扩展包及对应安装说明会出现在 [GitHub Releases](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases)。也可按[源码安装步骤](../README.md#install)在 Chrome 或 Brave 加载。开发命令、分支和验证要求见[贡献指南](CONTRIBUTING.md#贡献指南)。

参与测试时，也可以从 [CI 运行](https://github.com/GenCurtis/voyager-for-gemini-enterprise/actions/workflows/ci.yml)下载 `voyager-enterprise-<version>-chromium` 制品。解压制品及其中的 Chromium ZIP 后，加载含有 `manifest.json` 的目录。

本项目源自 [Voyager](https://github.com/voyager-crew/voyager)，遵循 [GPL v3](../LICENSE)。第三方项目的署名见[许可声明](../THIRD_PARTY_NOTICES.md)。
