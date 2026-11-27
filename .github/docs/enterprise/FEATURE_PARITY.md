# 原版 Voyager 与 Gemini Enterprise 功能对照

原版以 `78422b583` 的 README、功能启动点和打包代码为准。Enterprise 以 `00dc77b96` 的生产入口为起点。代码已接线代表构建含入口，fixture 通过代表测试声明的场景成立，已加载和真实页工作是另外两个证据等级。[原版功能目录](../../../README.md#what-you-get) · [移植说明](../../../FORK.md)

| 功能                                                                         | 原版 Gemini                                                    | Enterprise 移植基线                                                                                                 | 已有证据与后续验证                                                                                               |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Prompt Manager                                                               | 默认提示词库、浮窗、插入/复制、站点覆盖，受原生启动和设置控制  | 目录插件声明默认开启，实测挂载由旧站点覆盖列表决定。配置 `.ProseMirror`，不启用 slash。点击默认在内容脚本读为插入   | 入口与设置代码确认。验证嵌套 editor、单次插入、关闭/re-enable，确认 Popup 默认值偏差。                           |
| Timeline                                                                     | 原生 Gemini rail、跳转、搜索、星标等，采用共享 Gemini 数据后端 | catalog `turnNavigator` 默认开启，按 Enterprise turn、scroller 和目录数据契约运行                                   | 插件声明通过 `plugin:check`。确认有关键的 turn profile 实际消费者，验证虚拟列表、星标隔离和样式切换。            |
| 阅读宽度与排版                                                               | 各自可选                                                       | 阅读宽度默认开启，`width` 600–1600px，限制对应元素的 `max-width`。独立字号/行距无 Enterprise 插件                   | 目录有效。验证三处宽度恢复、暗色、移动宽度、重挂载。                                                             |
| 导出整段会话                                                                 | JSON、Markdown、PDF、图片；独立 Deep Research 实现             | catalog `conversationExport` 默认开启。Chrome/Edge 有 MAIN observer 加 virtual DOM 回退；共享挂载在其他制品中需核实 | 构建成功。`catalogReader.test.ts` 和导出下游有 fixture，缺会话捕获、切换和浏览器制品级的证据。                   |
| 部分导出/整轮面板                                                            | 每条消息选择与既有格式                                         | 继承逐条选择。新增按轮选择、全选/清空/反选，带 role-aware turn key 和 Shadow DOM 样式                               | `exportSelectionSession.test.ts` 与 `selectionUtils.test.ts` 包含相关行为，实际 Shadow 层、Escape 与长会话待验。 |
| 文件夹、侧栏固定、批量删除                                                   | 默认文件夹和批量删除，原生路由及操作契约                       | `ucs-nav-panel` 作为 sidebar locator 声明。没有 Enterprise folders primitive、rows 或 batch delete                  | 未移植。需要宿主侧栏、导航、行身份和交互契约。                                                                   |
| Quote Reply、发送快捷键、Vim、草稿、字数统计                                 | 视站点和设置                                                   | 共享 verb 存在，缺相匹配的 Enterprise 目录入口                                                                      | 未打包成 Enterprise 官方功能。手动本地插件的能力需另测。                                                         |
| 公式复制、用户 LaTeX、图表、代码折叠                                         | 可用相应原生或官方插件                                         | 无 Enterprise 目录入口。导出阅读器内的公式和 Markdown 转换是导出能力                                                | 未移植为原位宿主功能。                                                                                           |
| Deep Research、Gems、模型偏好、用量、水印、Fork、Context Sync、Markdown 修复 | Gemini 专用入口                                                | 原版入口仍在源码，Enterprise `PluginHost` 页面不进入 Gemini 的原生启动点                                            | 未移植。混用两站路由或存储域会破坏数据边界。                                                                     |
| 外观主题、雪/雨/樱花、Voyager Panel                                          | 跨站 shell，由宿主能力或开关决定                               | 宿主启动调用共用代码，Enterprise 主题描述随 `site.json`；Panel/视觉效果有潜在入口                                   | 只确认路由和入口。Popup 页面、Panel 页面、宿主和停用行为待测。                                                   |
| 创建、本地插件与站点授权                                                     | 跨站插件工具、可选权限和原生允许策略                           | 底层仍在，开发 manifest 初始漏 Enterprise；发布目录、生成文件和 runtime 列表存在差异                                | 需要定清 fork 分发和作者工具的站点范围，并验证本地与官方 origin 的选择。                                         |
| 本地备份、Drive / iCloud                                                     | 原版有共享备份，Drive 使用扩展身份，Safari 有原生适配          | 共享源代码保留；Enterprise `FORK.md` 记录原版 Drive 客户端的扩展 ID 绑定限制                                        | 本地备份与插件状态兼容待测；Drive/iCloud 需要正确签名、OAuth 客户端或设备。                                      |

## 实测记录

| 入口                           | 当前可重复证据                                                       | 未确认                                                                |
| ------------------------------ | -------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 把 Enterprise 当作独立站点解析 | 打包目录包含四插件，`bun run plugin:check` 报告 89 个插件均通过      | 真实 URL 的账号段、Home 和 conversation 路径轮换                      |
| Chrome 生产制品                | `bun run build:chrome` 成功                                          | 旧版 Brave 组织首页打开了提示词面板，应用了 980px 宽度                |
| Chrome 开发制品                | `__DEV__=true` 构建成功；基线产物检查证实 Enterprise 只有 MAIN entry | 修复后 Brave dev 实测通过宽度开关、时间线、整轮选择、JSON 和 Markdown |
| Firefox / Edge / Safari        | 比较源 manifest 和 Vite 入口                                         | 制品、版本、安装、真实组织页面场景                                    |

真实验收使用可分享的测试对话。提示词验证输入区域和开关，时间线验证长对话跳转及返回，阅读宽度验证亮暗主题和切换恢复，导出验证 4 种格式以及会话 A、B、账号切换时只处理目标对话。相关任务按浏览器和证据等级记录。[浏览器技能](../../../.agents/skills/verify-in-browser/SKILL.md)
