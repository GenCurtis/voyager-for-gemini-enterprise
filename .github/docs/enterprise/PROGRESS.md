# Enterprise 治理进度

隔离分支 `architecture/enterprise-governance` 位于 `.worktrees/enterprise-governance`。保持原工作区 `main`、索引与 57 个已有移植文件。原版对照 `78422b583`，原样移植快照 `00dc77b96`。[架构地图](ARCHITECTURE.md) · [对照](FEATURE_PARITY.md) · [任务池](BACKLOG.md)

## 2026-11-27 · 基线和工具

- 核对并复制 39 个已跟踪修改和 18 个新增文件，各版本 SHA-256 一致。基线三处超过 staged token 门禁，保留原样以供后续行为对照。后续提交已恢复正常钩子。
- 基线完成 `typecheck`、`plugin:check`、`panel:check`、`filesize:check`、`i18n:check`。Bun 锁定安装后，Chrome 生产版和开发版均构建成功。
- 基线 `lint:check` 有 5 个错误，分别在诊断脚本、Shadow DOM 原型补丁和 Enterprise 会话读取器。第一次全量测试遇到工作树依赖尚未就绪及 Node 无法启动 Bun shim，结果用于诊断工具链。修复环境后，独立再跑。
- `7cc0c4bbd` 让选择器和站点知识扫描采用规范路径，`test:changed` 启动本地 Vitest 并用同一种路径处理公共脚本测试。57 个针对性测试通过，`selectors:check` 通过。`site-knowledge:check` 只剩 Enterprise 会话读取器一处真实错误。
- 静态扫描记录了 1,907 个模块、5,947 条静态运行依赖和 5 组循环。将快照保存到架构地图，后续通过同规则对比每批依赖变化。
- Chromium 开发构建的基线 manifest 只给 Enterprise 配置了 MAIN bridge。未看到远程调试连接。这一结果用于安排独立浏览器检查，尚无真实 Enterprise 运行证据。

## 2026-11-27 · 第一轮治理与 Brave 实测

| 提交        | 结果                                                              | 验证                                                                      |
| ----------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `688f99c0e` | 开发版获准确 host grant 和隔离世界入口，生产版临时 probe 已删除   | 15 个 manifest 测试通过，开发版在 Brave 真实会话挂载                      |
| `8e052ae9d` | MAIN 桥移除请求重放、授权头读取和多余缓存                         | 80 个导出相关测试通过，真实页从站点已有响应读取会话                       |
| `aff180fee` | Composer 直接使用选择器服务，消除 6 模块循环，`lint:check` 防回归 | 66 个 proof 和 composer 测试通过，互导夹具被门禁拒绝，AST 分量由 5 降为 4 |
| `d55d795a5` | 独立模块捕获挂载快照，迁移调用方。虚拟读取器管理滚动与恢复        | 35 个导出/站点快照测试通过                                                |
| `f5f7dc306` | Safari Xcode 注册已有会话桥制品                                   | Safari 资源检查和 Firefox web build 通过。原生 Safari 安装待 macOS 验证   |
| `3a42917ef` | 会话读取复用打包站点 ID，Shadow DOM 兼容层简化类型                | `typecheck`、`lint:check`、`selectors:check`、`site-knowledge:check` 通过 |

原版在分离 worktree `enterprise-upstream-baseline` 的 6 个针对性文件中有 158 通过、3 失败。原版失败包括 DeepSeek 公式复制 schema 和两处 Gemini 导出字节快照。治理分支限制 Vitest 为 4 个 worker 后，`test:changed` 有 15,001 通过、23 失败，其中 5 个字节快照。已定位的分支偏差包括提示词默认值、目录索引、生成的作者工具文档和 host policy fixture。其他失败仍需逐项对照。

通过 OpenCode Browse 控制 Brave `158.1.100.59`，组织首页和会话均为 HTTP 200。开发版的 settings bridge 已回复，旧诊断标记消失。网站请求捕获到 12 条会话记录，身份与当前账号路径对应。时间线显示 6 个标记，点击后有效滚动。阅读宽度 `980px` → 停用 → `1120px` → `980px`，原插件设置已还原。

实际导出对话框有四种格式。整轮面板显示 6 行，取消一轮后选中数从 12 减为 10，Escape 关闭整轮面板并保留选择栏。浏览器生成并触发了 26,549 字节的 JSON 下载，6 轮均含用户和助手两种角色，元数据 URL 对应测试会话。磁盘落点待核对。新版作用域复验直接捕捉本地 Blob，核对了 JSON 6 轮和 26,267 字节的 Markdown。裁剪证据保存在 `.e2e-frames/`。

全新工作树开发版的 Prompt Manager 起初未挂载。临时添加站点覆盖之后可以创建测试提示词。窄视口中的删除确认按钮偏出左边界，已通过同一确认流程清理测试项并还原覆盖设置。原位插入仍待独立复验。

## 2026-11-27 · 数据边界与自建仓库

| 提交        | 结果                                                                   | 验证                                                                         |
| ----------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `e86ab64b8` | 导出 capture 绑定请求路径和会话 ID，校验跨世界输入，路由变化时结束准备 | 59 项相关测试通过。Brave 读到匹配路径的 12 条记录，JSON 和 Markdown 再次生成 |
| `e35299551` | Popup、Panel 和内容页共用提示词点击默认值，保留已保存的布尔值          | 29 项相关测试通过，`panel:check` 通过                                        |
| `76acb7e01` | 远程数据仅更新导出定位符，打包数据继续拥有消息标识和换行语义           | 15 项边界相关测试通过                                                        |
| `a58c7cbda` | 运行时和 CLI 使用同一站点顺序，补齐四插件索引和生成作者文档            | 92 项工程测试通过，CLI 生成器和 11 个 host 文件构建通过                      |

`enterprise-fork` 已配置为治理分支的 `pushRemote`，实际地址是 `GenCurtis/voyager-for-gemini-enterprise`。已读取自建仓库 `main` 为 `35d94196d`，当前治理记录继续保留 `78422b583` 和本地移植快照之间的对照。提交均为本地。组织地址、账号和会话标识没有写入仓库。

## 2026-11-27 · 静态依赖、选择控件与 Panel 验证

| 提交                     | 结果                                                                                      | 验证                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `ed2b09f0b`、`0f37557ee` | Gemini turn 操作依赖 selector service；时间线移除无消费者的调试重导出                     | Gemini 和 timeline 相关 160 项通过                                        |
| `5b9eb9369`、`9769ec444` | Gems 侧栏路由和 DOM catalog 分离；Drive adapters 共用 endpoint 定义                       | Gems 和 Drive 相关 128 项通过                                             |
| `c79f7c6cb`              | CI Lint 检查全量 `src/` 静态循环                                                          | 源码扫描由基线 5 组降至 0 组，Chrome 生产构建和 Safari Web 资源检查通过   |
| `21a7b62b1`              | 选择控件和宿主消息绑定分离，原状态机继续持有选中 ID                                       | 807 项导出测试通过，5 项既有黄金快照仍红。Brave 交互和部分导出通过        |
| `3e776c4cf`              | Panel 合约测试共用进程内的同一正式检查器                                                  | 独立套件从 413 秒、54 项超时改善至 27 秒、55 项全通过；`panel:check` 通过 |
| `ec0983dff`              | DOM、Enterprise 和 Grok 读取器共用快照构造和内容指纹；Enterprise 角色 ID 在两条读路径一致 | 97 项目录读取器和选择会话测试通过；类型、Lint、站点知识检查通过           |

在 Brave 暗色主题下，新选择控件从 6 轮 12 条消息起步，取消一轮后还剩 10 条。Escape 关闭整轮面板，继续导出得到 23,505 字节、5 轮的 JSON。另一次仅选第一轮，生成 765,216 字节、744 × 3394 的 PNG，浏览器成功解码。两次复验在浏览器内检查 Blob。快照统一批次重新构建后，用真实点击复验整轮取消、Escape 和退出会话。截图仅保留控件，存于 `.e2e-frames/enterprise-brave-turn-controls-refactor.png`。

目录批次后第一次全量套件 19,147 通过、76 失败、12 跳过。52 项来自 Panel 夹具超时，其余包含消费版 Gemini 字节快照、安装夹具和跨平台行为。结果保留在 `output/enterprise-full-suite.log`。

截至 `ec0983dff` 的全量复验在 324.63 秒结束，19,209 项通过、25 项失败、1 项跳过，Panel API 夹具全部通过。剩余失败集中在消费版 Gemini 5 项黄金快照、国际化资源、打包和发布夹具、插件默认值及权限契约、后台桥接超时和时间线星标。两个国际化资源断言已在治理分支与原版单独重跑，均为 9 项通过、2 项同样失败。其余按对照证据和待排查范围跟踪。完整日志位于 `output/enterprise-full-suite-final.log`。

## 2026-11-27 · 自建仓库入口与发布准备

- `94c806b9f` 将循环检查收回 Oxlint 主配置，给核心层和后台的跨上下文导入加门禁。真实配置夹具覆盖别名、相对路径、字面量动态导入、测试豁免和循环。
- `259e0c12f` 在 CI 检查 Panel 的真实打包依赖图。在自建仓库的 Chromium 构建中，校验并保留供测试安装的预览制品。工作流通过 YAML 和作用域验证，GitHub 上传待分支推送后的 CI 验证。
- 重写中英文 README、贡献指南、`FORK.md` 和 Release 模板。GitHub Releases 用于正式分发，Actions 制品用于预览。其他语言保留上游资料并指向当前项目。GitHub About 的简介已更新并刷新确认，与 `package.json` 一致。
- `lint:check`、`typecheck`、`panel:check` 与 36 项定向测试通过。Chromium 生产构建通过，manifest、英文资源和 722 个文件通过制品检查。
- `test:changed` 有 15,091 项通过和 12 项失败。8 个失败文件均在此前全量回归的失败清单中。Release 模板最后一批改动已通过定向复验。日志见 `output/repository-direction-test-changed.log`。

## 2026-11-27 · 首发对照与上游同步

- 上游对照工作树复现 12 项中的 4 项。两项为 Windows 路径，另两项为 ZIP 固定时刻的本地时区编码。已归一路径与夹具时区，保留 ZIP 生产行为。
- Enterprise 侧迁移了品牌和默认启用测试的作用域、收回泛用 composer 的站点专属选择器、让静态 Enterprise 入口免于重复动态注册，并声明真实时间线样式。研究报告快照与已实现的引用链接一致。11 个相关文件的 228 个测试全部通过。
- Brave 真实会话切换标尺样式后仍显示 6 个标记，已还原本地设置。裁剪证据保存在 `.e2e-frames/enterprise-brave-ruler-release.png`。
- 已通过合并提交吸收上游 `35d94196d`。Actions 定期报告后续差集，[维护说明](../../../FORK.md#follow-upstream)记录同步与验收顺序。继承的上游商店、Pages 和 npm 发布保留上游仓库作用域。

## 2026-11-28 · 完整发布门禁

- Windows 发布检查和目录基准使用同一种仓库相对路径。平台检查推进到全量 Vitest，剩余失败为 6 个夹具超时和一份被误拾取的本地诊断文件。
- 发布测试直接调用 CLI 共用的版本更新逻辑，Panel 测试核验实际资源，后台存储夹具保留事件循环交错。Vitest 排除本地诊断输出。82 项定向测试和版本更新 CLI 烟测通过。
- 全量 Vitest 共 1,587 个测试文件，19,238 项通过，1 项跳过。Chrome、Firefox、Safari Web 和 CLI 均构建通过。VitePress 在独立 Git 元数据中通过，文档插件写入的 Git 配置仅作用于这次构建。
- 自建仓库远端及上游 `main` 均已核对为 `35d94196d`。首发目标为自建仓库的 [Chromium 预览版](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases/tag/enterprise-v2.3.6)，兼容性声明覆盖 Brave 的已测部署。

## 2026-11-28 · 自建仓库 PR 检查

- GitHub 的完整检出包含 Voyager v2.2.1 的提交，原版标签只在上游。设置备份和 Drive 提示词兼容测试统一从已发布提交读取旧代码。在无标签的完整历史环境中，两组测试共 10 项通过。
- 自建仓库已启用 GitHub Dependency graph，Dependency Review 重跑通过。Bun Audit 继续报告整个锁文件中的依赖公告。

## 2026-11-28 · 阅读宽度、站点访问与 Drive 登录

- Brave 的独立测试配置加载相同路径的开发包，确认实际扩展 ID 不在上游 Chromium OAuth 回调白名单内。用户看到的登录失败发生在读取 Drive 备份之前。正式分发身份和 OAuth 配置继续由任务池跟踪。
- 站点访问列表按 manifest 静态注入范围识别 Enterprise，保留插件站点行为。Brave 设置页验证了 Gemini 图标、相邻排序、内置访问标记，以及阅读宽度的精确输入、上下限和空值恢复。

## 2026-11-29 · 时间线与停止状态导出

- Brave 的真实 Enterprise 会话中，六个时间线节点均读到非空标签。提示词正文来自页面 Markdown 组件的开放 Shadow DOM。已有收藏继续使用原有身份计算方式。
- 相同问题的两次会话呈现了不同的状态节点。手动停止时，导出器将页面的停止提示渲染为引用块。出现策略拒绝提示时，导出读取页面最终呈现的内容。回归覆盖正文恰好包含同一句停止提示的情况。
- Markdown、普通 PDF 打印页和 Deep Research 打印页共用 package.json 中的 Enterprise 仓库地址。

## 2026-11-29 · 回答模型和页眉对齐

- Brave 实测的 6 个回答都能通过宿主 turn ID 对应到各自的请求模型。工具栏显示原始模型 ID，时间取该轮首末回复片段的时间戳之差。缺少字段时隐藏对应部分。这个部署的历史记录没有返回输出 token 数或实际后端路由身份。
- 页面收到宿主的会话读取结果后才有这些元数据。归属信息只投递模型、片段跨度与匹配所需的标识，不额外请求会话。回答控件与导出正文分别处理。
- Export 的默认样式采用 Enterprise 字体栈和 40 px 按钮高度，横向避让使用实际会话菜单的位置。

Markdown、PDF 和图片导出统一使用 Voyager for Gemini Enterprise 页脚及导出时刻的本地 UTC 偏移。

## Enterprise 输入与排版移植

- 字号和行距独立开关。Brave 正文样式探针覆盖 12 个 Markdown 段落，已还原。
- 发送快捷键复用共享处理器。嵌套 Shadow DOM 回归测试验证 Ctrl+Enter 只触发发送控件，生成中的停止控件不会被点击。

## 继续执行

剩余实测包括 Prompt 原位插入和新装挂载、实际 PDF、账号切换与另一个会话。较大治理批次包括全局 Shadow DOM 补丁的逐个调用方迁移，以及跨目录 UI 复用边界。验证缺口、待产品决策和治理闭环条件在任务池中维护。[任务池](BACKLOG.md)

## 2026-11-30 · Enterprise 提示词输入

- 在已启用站点覆盖的隔离 Brave 中加载 Chrome 标准包。嵌套编辑器输入 `Prefix /Rev`，选择 `Review` 并按 Enter 得到 `Prefix Review the patch.`；同一测试会话刷新后恢复了相同草稿。真实组织页面的完整输入流程仍待验证。

## 2026-12-01 · Lint 基线与压力测试

Windows 上整库基线命令曾在启动 Oxlint 时因路径总长度失败。256 个带空格的长路径用例检查每个文件的诊断数量，另一个用例检查局部更新只收紧已测文件的配额。仓库级扫描覆盖生产和测试规则；规则实现、基线或根配置变化时，`test:changed` 会显式运行使用真实 CLI 的规则及架构边界测试。复验命令见 [Lint 说明](../../../scripts/oxlint-plugin-voyager/README.md)。

## 2026-12-01 · 同步 Voyager 2.3.7

从 fork 的 `0a7ce7a00` 纳入上游 `35d94196d..b7a9a43a9` 的八个提交。共享改动覆盖 ChatGPT 长回复跳转、图片导出、桥接和 Gemini React 版阅读宽度。保留 Enterprise 产品描述、扩展身份和已发布下载入口。
