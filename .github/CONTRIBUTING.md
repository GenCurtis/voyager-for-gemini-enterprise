# Contributing to Voyager for Gemini Enterprise

[简体中文](#贡献指南) · [Project README](../README.md) · [Architecture map](docs/enterprise/ARCHITECTURE.md)

Start from [the Enterprise repository](https://github.com/GenCurtis/voyager-for-gemini-enterprise) and open your pull request there. [Upstream Voyager](https://github.com/voyager-crew/voyager) is the reference for inherited behavior. Its contribution policies apply to submissions to upstream.

1. Follow the [source setup](../README.md#install) and create a topic branch from the Enterprise repository’s default branch.
2. Describe the user-visible behavior in the PR. For a host-page fix, include the browser and a generic route pattern or a minimal fixture. Omit organization IDs, account details, and conversation content from public reports.
3. Follow [AGENTS.md](../AGENTS.md) for module ownership and checks. Run `bun run lint:check`, `bun run typecheck`, and `bun run test:changed` for extension changes. For content scripts, record the browser and the live behavior you verified.
4. Use focused commits and include verification results in the PR. Add release readiness gaps to the [task pool](docs/enterprise/BACKLOG.md).

## 贡献指南

请从 [Enterprise 自建仓库](https://github.com/GenCurtis/voyager-for-gemini-enterprise) 创建主题分支，并向该仓库提交 PR。[上游 Voyager](https://github.com/voyager-crew/voyager) 用于对照继承的功能。

1. 见[源码安装步骤](../README.md#install)和 [AGENTS.md](../AGENTS.md)。
2. 在 PR 中描述用户可见的变化和验证结果。涉及宿主页面时说明浏览器，提供通用路由形状或最小夹具。公开报告请省略组织、账号和真实会话内容。
3. 扩展代码改动运行 `bun run lint:check`、`bun run typecheck` 和 `bun run test:changed`。内容脚本需记录宿主页面实测结果。发布缺口记录在[任务池](docs/enterprise/BACKLOG.md)。
