# Voyager for Gemini Enterprise

面向独立 Gemini Enterprise 应用的浏览器扩展，提供提示词库、会话时间线、阅读宽度和会话导出。

[English](../README.md) · [GitHub Releases](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases) · [贡献指南](CONTRIBUTING.md#贡献指南)

> **Chromium 预览版。** [下载 2.3.6 ZIP](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases/download/enterprise-v2.3.6/voyager-enterprise-chromium-2.3.6-preview.zip) · [发布说明与安装步骤](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases/tag/enterprise-v2.3.6)。已在 Brave 上实测一个 Enterprise 部署。

## 功能

- **提示词库**。在页面打开浮动面板并保存常用提示词。启用本站之后，点击提示词在 Enterprise 上默认插入，已保存的偏好优先。如果面板未出现，请检查提示词库的网站覆盖列表是否包含 `vertexaisearch.cloud.google.com`。
- **会话时间线**。点击时间线标记跳到对应消息。
- **阅读宽度**。调整对话与输入区域的最大宽度。关闭后恢复站点布局。
- **会话导出**。可以导出整段会话，也可以按轮或逐条选择。Brave 已实际生成 JSON、Markdown 和 PNG。PDF 走浏览器打印，端到端验证仍待完成。

目前实测覆盖 Brave 和一个 `vertexaisearch.cloud.google.com` 的 Enterprise 部署，其组织路由为 `/u/<账号>/<区域>/home/cid/<组织>`。文件夹、批量删除、Gems、Deep Research 专用导出和 Google Drive 同步暂不在此次预览范围。浏览器证据和未移植项目见[功能对照](docs/enterprise/FEATURE_PARITY.md)。

## 安装与开发

已发布的扩展包及对应安装说明会出现在 [GitHub Releases](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases)。预览版本可按[源码安装步骤](../README.md#install)在 Chrome 或 Brave 加载。开发命令、分支和验证要求见[贡献指南](CONTRIBUTING.md#贡献指南)。

参与测试时，也可以从 [CI 运行](https://github.com/GenCurtis/voyager-for-gemini-enterprise/actions/workflows/ci.yml)下载 `voyager-enterprise-chromium-*` 制品。解压后加载含有 `manifest.json` 的目录。

本项目源自 [Voyager](https://github.com/voyager-crew/voyager)，遵循 [GPL v3](../LICENSE)。第三方项目的署名见[许可声明](../THIRD_PARTY_NOTICES.md)。
