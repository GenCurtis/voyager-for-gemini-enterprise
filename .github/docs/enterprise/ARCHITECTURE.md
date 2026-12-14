# Voyager for Gemini Enterprise 架构地图

源码基线是 `00dc77b96`，父提交 `78422b583` 是原版 Voyager 2.3.6。分支从原工作区实际使用的提交出发，可以把 Enterprise 移植和后续治理的影响分开追溯。[功能对照](FEATURE_PARITY.md) · [决策](DECISIONS.md) · [进度](PROGRESS.md) · [任务池](BACKLOG.md)

## 2.4.1.0 开发分支的选区与编辑插件

站点入口在 `src/features/plugins/catalog/sites/gemini-enterprise/plugins/`。同名能力沿用 `src/features/plugins/verbs/` 下的实现。开发和标准包使用相同的开关，按站点独立启用。以下路径相对 `src/`。

| 变更位置                                                                | 负责内容                                                    | 状态所有权                                                                         |
| ----------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `core/utils/composedTarget.ts`、`features/formulaCopy/selectionCopy.ts` | 还原开放根中的单一选区，读取公式源码，分别处理纯文本和 HTML | 复制不改动选区。引用由 `quoteReply` 临时保存所选范围，点击前复核路由、回答和内容。 |
| `core/services/composer/`、`pages/content/chatInput/vimDomEditor.ts`    | 校验焦点和编辑范围，执行原生编辑，映射普通段落的文本偏移    | 宿主持有草稿。Vim 的撤销和寄存器仅属于当前编辑器与路由。                           |
| `features/plugins/verbs/codeCollapse/enterprise.ts`                     | 用打包的 `code-packaged.json` 识别原生按钮，区分普通代码块  | 宿主持有原生折叠状态，普通代码由既有引擎负责。统一批量栏按页面顺序定位。           |
| `core/ui/shadowStyles.ts`                                               | 将样式限制在有控件的开放根                                  | 调用插件持有样式表，重新定位或卸载时释放。                                         |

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

| 职责                  | 当前权威位置                                                                                    | 接口与约束                                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 扩展打包和注入        | `manifest.json`、`manifest.dev.json`、`vite.config.base.ts`、浏览器配置                         | Chrome/Edge 共用 MAIN 注入。Firefox/Safari 接续共享 manifest，分别走自己的构建入口。`siteAccessRegistration.ts` 管动态内容脚本。                   |
| 站点身份和 DOM 数据   | `features/plugins/catalog/sites/*/site.json`、`core/selectors/`                                 | `SiteRegistry` 解析 URL。站点数据拥有选择器、主题、路由与能力。打包身份、存储身份、可远程调整的定位符有各自契约。                                  |
| 插件来源和生命周期    | `features/plugins/sources/defaultSources.ts`、`runtime/PluginHost.ts`、`runtime/PluginScope.ts` | 来源合并入口、启用/互斥仲裁与 DOM teardown。原生插件在 `officialAdmission.ts` 和原启动点交接。                                                     |
| Enterprise Shadow DOM | `pages/content/enterpriseShadowDom.ts`、`pages/content/enterpriseShadowIndex.ts`                | 对隔离世界的查询和观察 API 实施页面级改写，查询和观察器读取实时的 Shadow root 索引。导出另外有合成树克隆和根内样式，三者职责与运行范围需分别核定。 |
| 导出                  | `features/export/services/`、`pages/content/export/`                                            | 格式化和转换器复用 `ExtractedContent`。内容层负责当前站点、提取、选择会话、格式交付。Enterprise 另外有 MAIN 会话观察器和读取器。                   |
| 时间线和高亮          | `features/timeline/`、`pages/content/timeline/`、`features/plugins/verbs/turnNavigator/`        | 共享视图与领域逻辑，catalog 站点和原生 Gemini 的数据后端有不同历史契约。                                                                           |
| 提示词                | `features/prompt/services/`、`pages/content/prompt/`、`core/services/composer/`                 | 提示词库、浮窗、站点 composer 所有权和写入是不同职责。插件 primitive 与传统浮窗启动路径共享底层组件。                                              |
| 文件夹和已保存库      | `core/types/folder.ts`、`features/folder/`、`pages/content/folder/`、`features/savedLibrary/`   | Schema、领域操作和宿主视图分层。站点、账号、会话是持久化保护维度。                                                                                 |
| UI 和主题             | `components/ui/`、`core/ui/`、`pages/content/platformTheme/`、`styles/contentStyle/`            | 扩展页面用 React，浮动文件夹树用 Preact，页面注入多为原生 DOM。`askConfirm`、`createToaster`、`data-gv-scheme` 是共享契约。                        |
| 配置和国际化          | `core/types/storageKeys/`、`core/services/settingsBackupDefaults.ts`、`src/locales/`            | `StorageKeys` 集中命名。部分旧配置由 `legacySettingBindings.ts` 继续拥有。站点插件配置从 manifest 渲染到多个入口。                                 |
| 身份与同步            | `AccountIsolationService.ts`、`GoogleDriveAuth.ts`、`GoogleDriveSyncService.ts`、Safari native  | 扩展身份、网页账号、Drive 账号和原生 Safari 账户有独立边界。读取器/缓存逐个确认作用域，保留 `/u/<index>/`。                                        |
| 异常、重试与日志      | `LoggerService.ts`、`isExtensionContextInvalidatedError`、`runtime/stateMachine.ts`             | 业务域各自定义失败与回退。内容启动、后台注册仍有直接 `console`。优先修复丢失上下文或误报的具体调用点。                                             |
| 工具与发布            | `package.json`、`.github/workflows/ci.yml`、`scripts/`、`Voyager/`                              | Bun、Vite/CRXJS、Vitest/jsdom、oxlint/oxfmt、TypeScript AST 检查，及 Safari Swift/Xcode。                                                          |

## 状态所有权

| 状态                           | 所有者与作用域                                                                                                                     | 排查重点                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 插件开关和参数                 | `pluginState.ts` 的 `gvPluginsState`，旧原生开关由绑定表读取 sync storage                                                          | 显式选择覆盖默认值。Popup、Options、页内 Panel 和宿主运行时使用同一有效值。             |
| 远程站点目录及定位符           | background 拉取、`gvPluginHostCatalog:<host>` 缓存、页面冻结视图                                                                   | 缓存按 host 隔离。`siteIdentity.ts` 钉住打包的身份与操作契约。                          |
| 提示词与浮窗设置               | 提示词库服务和扩展存储，显示设置读 sync/local，composer 属于宿主页                                                                 | 区分提示词内容、浮窗位置、点击默认值以及当前 editor 焦点。                              |
| 选择与临时 DOM                 | `exportSelectionMachine.ts` 拥有选中 ID，`exportSelectionSession.ts` 绑定消息节点，`exportSelectionControls.ts` 拥有选择栏和整轮窗 | 当前读、当前会话、当前页的资源各自在对应边界取消。宿主虚拟列表回收 DOM 时重新绑定消息。 |
| 会话观察器                     | `public/enterprise-session-bridge.js` 与隔离世界的 `enterpriseSessionReader.ts`                                                    | 被动观察宿主响应。跨世界读校验请求路径和会话身份，切换账号或会话后的异步结果失效。      |
| 时间线星标、文件夹、草稿与历史 | 各域自己的 data stores，账号隔离由服务和站点契约共同维护                                                                           | 任何读写调整逐条核对旧键、备份/还原、Drive 合并、账号切换和重挂载行为。                 |

### Chromium 2.4.1.0 的所有权补充

- `enterpriseChatRoute.ts` 解析组织和会话路径。站点会话、时间线、星标及发送时间共享同一会话键。账号位次是 URL 的一部分，不能充当跨设备的用户身份。
- `trackUserSends.ts` 识别原始发送控件。提示词识别与时间线文字共用 `enterprisePromptBody.ts`。模板匹配在 `promptTextMatch.ts`，标签挂载及清理归 `SentPromptChips.ts`。网站覆盖列表决定是否开启。
- `enterpriseSessionReader.ts` 判定捕获完整度并保留提问及附件名。`catalogReader.ts` 传递部分导出状态，继续使用现有选择、格式转换及文件输出。
- 站点清单启用共享 `siteCheck`。诊断报告在本地生成，问题表单地址从 `package.json` 的仓库字段派生。

### 高亮和研究资料包

`pages/content/enterpriseAnswerDom.ts` 判定已完成回答、轮次归属和选区范围。高亮和研究资料包分别持有自己的页面观察周期。高亮排除链接，资料包允许选中文字中的普通链接。

`core/services/enterpriseHighlightScope.ts` 定义标注范围，`pages/background/enterpriseHighlightMessages.ts` 核验发送页。`HighlightSurface.ts` 管理标记样式和编辑入口，`prompt/savedLibraryData.ts` 读取收藏列表。

`pages/content/researchPack/answerActions.ts` 管理按钮生命周期。`enterpriseButtons.ts` 在点击时复核选区，`enterpriseCapture.ts` 复用导出的合成树克隆和引用转换。`features/researchPack/services/enterprisePack.ts` 定义工作区键，`pages/background/researchPackOwner.ts` 核验发送页，`packStore.ts` 串行写入。见[决策 018](DECISIONS.md)。

### 其他模块

- `features/folder/sites/enterpriseFolders.ts` 按路由统一文件夹 UI 的本地存储键、链接身份和文件交换范围。
- `features/plugins/catalog/sites/gemini-enterprise/` 保存文件夹定位条件、侧栏宽度、配色、公式和图表选项。通用插件负责渲染与还原。
- `features/plugins/sends/enterpriseSendIntent.ts` 统一按钮和键盘触发。历史记录捕获文本，`trackUserSends.ts` 进一步确认实际发送。
- `pages/content/promptHistory/` 复用历史存储、去重、列表和清除确认。Enterprise 仅挂接主编辑器，按组织路径隔离。
- `features/plugins/builtin/enterpriseResponseNotification/` 跟踪单轮完成状态。后台 `responseNotifications.ts` 复核发送页、会话、插件和权限，生成无内容提醒。
- `pages/content/createMode/enterprise.ts` 定位原生新会话和空编辑器。面板管理请求草稿，页面负责填入，后台限制回执来源。

`pages/content/sidebarAutoHide/enterprise.ts` 复用原生侧栏开关，完全隐藏只改收起状态的布局。`pages/content/inputCollapse/enterprise.ts` 按表单挂载和清理，和 Create 共用 `core/services/composer/enterprise.ts` 判断草稿与附件。

`pages/content/preventAutoScroll/pluginHandler.ts` 按会话声明和释放保护，页面环境中的 `public/prevent-auto-scroll.js` 只拦截主聊天容器的到底操作。`pages/content/markdownPatcher/enterprise.ts` 持有临时标记，停用时只还原仍归它管理的内容。

[Chromium 清单](CHROMIUM.md)以 `FEATURE_OWNERS` 为核对范围。`features/plugins/sources/enterpriseParity.test.ts` 检查新增、遗漏和重复条目，并从实际插件源核对站点注册。

## 静态依赖基线

TypeScript AST 基线解析了 `src/` 中 1,907 个生产 TS/TSX 模块、5,947 条静态值导入和重导出边、2,051 条显式类型边。最新一次扫描得到 1,912 个生产模块、5,966 条静态值边、2,062 条显式类型边，静态运行时循环为 0。本工作树的 `output/import-edges.json` 保存了逐文件依赖。扫描排除了测试、类型声明、资源和 Vite glob 展开，动态边只计可解析的字面量导入。

| 依赖方向                           | 静态边数 | 排查意义                                            |
| ---------------------------------- | -------: | --------------------------------------------------- |
| `pages/content → core/gemini`      |      179 | 页面仍大规模依赖 Gemini 专用所有权规则。            |
| `features/plugins → pages/content` |      141 | primitive 注册与已有页面实现之间的适配面。          |
| `pages/content → features/plugins` |      113 | 宿主启动、插件解析与能力运行时。                    |
| `pages/popup → features/plugins`   |      110 | 目录展示和状态编辑。                                |
| `pages/panel → pages/popup`        |       29 | UI 复用跨页面目录，需按组件的实际职责判断迁移价值。 |

基线的五个静态强连通分量均已拆除。`lint:check` 的 `import/no-cycle` 覆盖整个 `src/`，CI 运行该门禁。运行时回调和 Vite glob 所产生的依赖仍按真实入口追踪。

Oxlint 主配置还约束扩展上下文之间的直接生产依赖。核心层通过共享类型和服务保持独立，后台与 Popup、Panel、Options、Library 和 Welcome 通过消息契约交互。规则检查核心层引用这些入口、后台引用交互页面的路径别名、相对导入、重导出和字面量动态导入。集成测试可以直接调用多个入口。

| 分量                                | 文件或入口                                                                                                                                  | 下一步                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Composer 与选择器（6）              | `selectors/index.ts`、`semanticSnapshot.ts`、`composerSemantics.ts`、`siteComposerOperation.ts`、`chatgptRootProof.ts`、`siteInputReads.ts` | Composer 直接依赖选择器读接口。                      |
| Gemini 选择器与 turn ownership（4） | `gemini/content/reads.ts`、`gemini/selectors/{index,service}.ts`、`gemini/turnIntegrity.ts`                                                 | Turn 操作由 turn integrity 拥有，保留原公开导出。    |
| Drive 文件（2）                     | `GoogleDriveFiles.ts`、`GoogleDriveHistoryFiles.ts`                                                                                         | 文件、历史、备份目录适配器依赖同一纯 endpoint 定义。 |
| 时间线教练提示（2）                 | `timelineStyleCoachmark.ts`、`timelineStyleCoachmarkDebug.ts`                                                                               | 调试入口直接由 debug 模块导出。                      |
| Gems Sidebar（2）                   | `gemsSidebar/catalog.ts`、`gemsSidebar/selectorQueries.ts`                                                                                  | 账号相对路由规则由独立模块拥有。                     |

## 重复和规范偏离

| 发现                        | 已确认分歧                                                                                                       | 治理方向                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Enterprise host 配置分散    | `site.json`、各插件、Chrome MAIN、共享 manifest、Shadow DOM 各有 host 字样，dev manifest 缺内容脚本和 host grant | 优先校验构建入口和 manifest 契约。安装时权限属于浏览器打包策略。                |
| Prompt 默认与启动分散       | 启动读取默认插入，Popup 及备份的同名设置另有默认。原生、custom coverage 和 catalog plugin 分支各有入口           | 跟踪真实 mount、设置读取和重挂载，再集中默认值与站点适用范围。                  |
| 导出快照构造重复            | Enterprise API、Grok API 和 DOM window 分开组合内容、弱宿主引用和指纹                                            | 三个读取器统一创建快照。Enterprise 两条读路径共用按角色生成 ID 的函数。         |
| 选择会话组件职责过多        | 每条消息的宿主标记、选择栏和整轮窗落在同一文件                                                                   | 选择控件拥有其 DOM 和 Escape，宿主绑定归会话。选中状态继续由状态机维护。        |
| DOM 合成树有多条路径        | 页面原型补丁、导出合成克隆、选择 shadow 样式均读取开放根                                                         | 区分 DOM 查询、事件/观察与序列化。用生产入口 fixture 逐个替换已证实的重叠行为。 |
| 架构检查的 Windows 路径偏离 | Bun glob 和 Node path 在 Windows 返回反斜杠，规则表用仓库相对路径                                                | 在文件进入规则检查时统一路径，保持现有 owner/exception 规则语义。               |
| 临时诊断仍有生产入口        | `enterpriseProbe.ts` 将调试状态和错误写到页面根元素的 `dataset`                                                  | 查消费者和场景，确认零业务依赖后删除注册和实现。                                |

React/Preact、原生 DOM、CSS 实用类与站点自定义 CSS，MV3/Firefox/Safari 打包，以及隔离世界/MAIN 世界的分工分别满足目前真实约束。技术方案收敛优先看持续维护代价和生产入口覆盖。
