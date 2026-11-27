# Voyager for Gemini Enterprise 架构地图

源码基线是 `00dc77b96`，父提交 `78422b583` 是原版 Voyager 2.3.6。分支从原工作区实际使用的提交出发，可以把 Enterprise 移植和后续治理的影响分开追溯。[功能对照](FEATURE_PARITY.md) · [决策](DECISIONS.md) · [进度](PROGRESS.md) · [任务池](BACKLOG.md)

## 运行时依赖

```mermaid
flowchart TD
  manifest[Manifest 与浏览器构建] --> background[Background 与站点注册]
  manifest --> content[Isolated-world 内容脚本]
  manifest --> main[MAIN-world 会话观察器]
  background --> catalog[打包目录与远程目录缓存]
  background --> storage[扩展存储与身份服务]
  content --> lifecycle[页面生命周期与 PluginHost]
  catalog --> lifecycle
  lifecycle --> primitives[可撤销的插件 primitive]
  lifecycle --> native[Gemini 与 AI Studio 原生启动点]
  primitives --> features[导出、时间线、提示词、文件夹]
  native --> features
  main -->|页面消息| features
  features --> storage
  extensionUI[Popup、Options、Panel、Library] --> storage
  extensionUI --> catalog
  extensionUI -->|runtime 消息| background
```

| 职责                  | 当前权威位置                                                                                    | 接口与约束                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 扩展打包和注入        | `manifest.json`、`manifest.dev.json`、`vite.config.base.ts`、浏览器配置                         | Chrome/Edge 共用 MAIN 注入。Firefox/Safari 接续共享 manifest，分别走自己的构建入口。`siteAccessRegistration.ts` 管动态内容脚本。 |
| 站点身份和 DOM 数据   | `features/plugins/catalog/sites/*/site.json`、`core/selectors/`                                 | `SiteRegistry` 解析 URL。站点数据拥有选择器、主题、路由与能力。打包身份、存储身份、可远程调整的定位符有各自契约。                |
| 插件来源和生命周期    | `features/plugins/sources/defaultSources.ts`、`runtime/PluginHost.ts`、`runtime/PluginScope.ts` | 来源合并入口、启用/互斥仲裁与 DOM teardown。原生插件在 `officialAdmission.ts` 和原启动点交接。                                   |
| Enterprise Shadow DOM | `pages/content/enterpriseShadowDom.ts`                                                          | 对隔离世界的查询和观察 API 实施页面级改写。导出另外有合成树克隆和根内样式，三者职责与运行范围需分别核定。                        |
| 导出                  | `features/export/services/`、`pages/content/export/`                                            | 格式化和转换器复用 `ExtractedContent`。内容层负责当前站点、提取、选择会话、格式交付。Enterprise 另外有 MAIN 会话观察器和读取器。 |
| 时间线和高亮          | `features/timeline/`、`pages/content/timeline/`、`features/plugins/verbs/turnNavigator/`        | 共享视图与领域逻辑，catalog 站点和原生 Gemini 的数据后端有不同历史契约。                                                         |
| 提示词                | `features/prompt/services/`、`pages/content/prompt/`、`core/services/composer/`                 | 提示词库、浮窗、站点 composer 所有权和写入是不同职责。插件 primitive 与传统浮窗启动路径共享底层组件。                            |
| 文件夹和已保存库      | `core/types/folder.ts`、`features/folder/`、`pages/content/folder/`、`features/savedLibrary/`   | Schema、领域操作和宿主视图分层。站点、账号、会话是持久化保护维度。                                                               |
| UI 和主题             | `components/ui/`、`core/ui/`、`pages/content/platformTheme/`、`styles/contentStyle/`            | 扩展页面用 React，浮动文件夹树用 Preact，页面注入多为原生 DOM。`askConfirm`、`createToaster`、`data-gv-scheme` 是共享契约。      |
| 配置和国际化          | `core/types/storageKeys/`、`core/services/settingsBackupDefaults.ts`、`src/locales/`            | `StorageKeys` 集中命名。部分旧配置由 `legacySettingBindings.ts` 继续拥有。站点插件配置从 manifest 渲染到多个入口。               |
| 身份与同步            | `AccountIsolationService.ts`、`GoogleDriveAuth.ts`、`GoogleDriveSyncService.ts`、Safari native  | 扩展身份、网页账号、Drive 账号和原生 Safari 账户有独立边界。读取器/缓存逐个确认作用域，保留 `/u/<index>/`。                      |
| 异常、重试与日志      | `LoggerService.ts`、`isExtensionContextInvalidatedError`、`runtime/stateMachine.ts`             | 业务域各自定义失败与回退。内容启动、后台注册仍有直接 `console`。优先修复丢失上下文或误报的具体调用点。                           |
| 工具与发布            | `package.json`、`.github/workflows/ci.yml`、`scripts/`、`Voyager/`                              | Bun、Vite/CRXJS、Vitest/jsdom、oxlint/oxfmt、TypeScript AST 检查，及 Safari Swift/Xcode。                                        |

## 状态所有权

| 状态                           | 所有者与作用域                                                            | 排查重点                                                                               |
| ------------------------------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 插件开关和参数                 | `pluginState.ts` 的 `gvPluginsState`，旧原生开关由绑定表读取 sync storage | 显式选择覆盖默认值。Popup、Options、页内 Panel 和宿主运行时使用同一有效值。            |
| 远程站点目录及定位符           | background 拉取、`gvPluginHostCatalog:<host>` 缓存、页面冻结视图          | 缓存按 host 隔离。`siteIdentity.ts` 钉住打包的身份与操作契约。                         |
| 提示词与浮窗设置               | 提示词库服务和扩展存储，显示设置读 sync/local，composer 属于宿主页        | 区分提示词内容、浮窗位置、点击默认值以及当前 editor 焦点。                             |
| 选择与临时 DOM                 | `exportSelectionSession.ts`、`PluginScope`、页面生命周期                  | 当前读、当前会话、当前页的资源需要在相应边界取消。宿主虚拟列表会回收 DOM。             |
| 会话观察器                     | `public/enterprise-session-bridge.js` 的文档内缓存                        | 基线只有单个 session 槽位，身份依赖请求体和当前路径，异步响应与 SPA 路由重叠需要验证。 |
| 时间线星标、文件夹、草稿与历史 | 各域自己的 data stores，账号隔离由服务和站点契约共同维护                  | 任何读写调整逐条核对旧键、备份/还原、Drive 合并、账号切换和重挂载行为。                |

## 静态依赖基线

TypeScript AST 基线解析了 `src/` 中 1,907 个生产 TS/TSX 模块。静态值导入和重导出共 5,947 条去重边，显式类型边 2,051 条。目录批次完成后，本地 `output/import-edges.json` 记录了 1,908 个模块的逐条依赖，`output/import-graph.json` 汇总了 5,958 条静态边、2,054 条类型边和 4 组运行时循环。扫描排除了测试、类型声明、资产以及 Vite glob 展开，动态边只计能解析的字面量导入。

| 依赖方向                           | 静态边数 | 排查意义                                            |
| ---------------------------------- | -------: | --------------------------------------------------- |
| `pages/content → core/gemini`      |      179 | 页面仍大规模依赖 Gemini 专用所有权规则。            |
| `features/plugins → pages/content` |      141 | primitive 注册与已有页面实现之间的适配面。          |
| `pages/content → features/plugins` |      113 | 宿主启动、插件解析与能力运行时。                    |
| `pages/popup → features/plugins`   |      110 | 目录展示和状态编辑。                                |
| `pages/panel → pages/popup`        |       29 | UI 复用跨页面目录，需按组件的实际职责判断迁移价值。 |

基线扫描定位了五个静态运行时强连通分量。Composer 批次消除其中一组，`import/no-cycle` 覆盖选择器和 composer 目录。依赖图按值导入判定，延迟调用仍需逐条追踪。

| 分量                                | 文件或入口                                                                                                                                  | 下一步                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Composer 与选择器（6）              | `selectors/index.ts`、`semanticSnapshot.ts`、`composerSemantics.ts`、`siteComposerOperation.ts`、`chatgptRootProof.ts`、`siteInputReads.ts` | 直接依赖选择器读接口，检查 barrel 是否引入回路。 |
| Gemini 选择器与 turn ownership（4） | `gemini/content/reads.ts`、`gemini/selectors/{index,service}.ts`、`gemini/turnIntegrity.ts`                                                 | 查初始化路径、已冻结视图和独立 DOM proof。       |
| Drive 文件（2）                     | `GoogleDriveFiles.ts`、`GoogleDriveHistoryFiles.ts`                                                                                         | 查共享命名与历史传输，按高复杂度规则验证。       |
| 时间线教练提示（2）                 | `timelineStyleCoachmark.ts`、`timelineStyleCoachmarkDebug.ts`                                                                               | 查正式挂载与调试入口的调用方向。                 |
| Gems Sidebar（2）                   | `gemsSidebar/catalog.ts`、`gemsSidebar/selectorQueries.ts`                                                                                  | 把账号相对的路由身份与 DOM 查询依赖分开。        |

## 重复和规范偏离

| 发现                        | 已确认分歧                                                                                                       | 治理方向                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Enterprise host 配置分散    | `site.json`、各插件、Chrome MAIN、共享 manifest、Shadow DOM 各有 host 字样，dev manifest 缺内容脚本和 host grant | 优先校验构建入口和 manifest 契约。安装时权限属于浏览器打包策略。                |
| Prompt 默认与启动分散       | 启动读取默认插入，Popup 及备份的同名设置另有默认。原生、custom coverage 和 catalog plugin 分支各有入口           | 跟踪真实 mount、设置读取和重挂载，再集中默认值与站点适用范围。                  |
| 转轮身份重复计算            | Enterprise DOM 和 API 读路径各自拼接角色和 `data-turn-id`，选择面板也识别该格式                                  | 固定现有标识格式作为契约，迁移所有生产读/写调用方。                             |
| 选择会话组件职责过多        | state machine、每条消息的宿主标记、整轮选择面板和全局按键落在同一文件                                            | 按 UI 呈现和会话所有权拆分，保留单一选择状态。                                  |
| DOM 合成树有多条路径        | 页面原型补丁、导出合成克隆、选择 shadow 样式均读取开放根                                                         | 区分 DOM 查询、事件/观察与序列化。用生产入口 fixture 逐个替换已证实的重叠行为。 |
| 架构检查的 Windows 路径偏离 | Bun glob 和 Node path 在 Windows 返回反斜杠，规则表用仓库相对路径                                                | 在文件进入规则检查时统一路径，保持现有 owner/exception 规则语义。               |
| 临时诊断仍有生产入口        | `enterpriseProbe.ts` 将调试状态和错误写到页面根元素的 `dataset`                                                  | 查消费者和场景，确认零业务依赖后删除注册和实现。                                |

React/Preact、原生 DOM、CSS 实用类与站点自定义 CSS，MV3/Firefox/Safari 打包，以及隔离世界/MAIN 世界的分工分别满足目前真实约束。技术方案收敛优先看持续维护代价和生产入口覆盖。
