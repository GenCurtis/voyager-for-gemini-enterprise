# Enterprise 治理进度

## 2026-12-18 · 2.4.3.1 发布前检查与收尾

对照 `upstream/main`（`cbedffd65`）与本地 `main` 复核 2.4.3.1 收尾项，未推送或打标签：

- **目录索引修复**：在 `src/features/plugins/catalog/marketplace.json` 补齐遗漏的 `gemini-enterprise-answer-outline` 条目；`src/features/plugins/catalog/sites/index.test.ts` 6/6 通过。
- **上游差异核对**：修正 `FEATURE_PARITY.md` 对三项上游改动的归类：`#1207` `processSession` 通道仅面向 `gemini.google.com` 与 `business.gemini.google`，不适用于 `vertexaisearch.cloud.google.com`；`#1206` MCP 审批过滤在当前 Enterprise 部署未观察到同类卡片，暂列待核验；`#1187` `canRepairEmptyText` 依赖 `message.account` 与持久化的原生轮次标识，Enterprise 当前未配置 `accountIdAttributes` 且星标存储哈希 `c-<hash>` 而非原生 `data-turn-id`，不改变存储格式前提下不强行照搬。
- **发布文档**：新增 `.github/releases/2.4.3.1.md`，将 `README.md` 与 `.github/README_ZH.md` 更新至 `2.4.3.1`（补齐回答内目录说明、更新上游 `v2.4.3` 链接，并修正中文版研究资料包“暂不支持共享模板”的过时表述）。
- **检查与构建**：`format:check`、`lint:check`（0 warnings / 0 errors）、`boundaries:check`、`typecheck`、`i18n:check`、`filesize:check`、`plugin:check`（110 个插件）、`selectors:check`、`site-knowledge:check`、`panel:check`、`bench:check`、`build:all`（Chrome / Firefox / Safari）、`bundle:check`（Chrome content 剩余 7,731 B）、`cli:build`、`docs:build` 全部通过。
- **全量与复跑测试**：首轮全量 Vitest 1,739 个文件 / 20,009 项通过、72 项跳过、29 个文件 / 45 项失败。其中 1 个文件为上述 `marketplace.json` 缺项（已修复）；20 个文件为并发负载下的波动（复跑全部通过）；`chatgptLifecycle.test.ts` 与 `claudeLifecycle.test.ts` 因本机加载 110 个 manifest 耗时 5.25–5.42 s，超过默认 5 s 超时，放宽至 20 s 后 7/7 通过；其余 6 个脚本/CLI 测试文件因本机 `bun` 为 npm 的 `bun.ps1` 垫片导致 Node 子进程 `spawn bun ENOENT`（CI 为原生 `bun`）。
- **未改动项**：`bun run plugin:release:check` 因上游 `cbedffd65` 中 `answerOutline` 仍声明为 `next` / `>=next` 而失败；运行时通过 `EFFECTIVE_PLUGIN_ENGINE_VERSION` 解析为 `2.4.4`，且 CI 与 Enterprise 发布流程不执行该检查，为避免与上游 `2.4.4` 冲突暂不改写版本号。

## 2026-12-18 · 回答内目录

合入上游 `answerOutline` 的 Enterprise 适配。共享解析与目录视图保留标准 Gemini 的 light DOM 行为；CSS 按所在开放 shadow root 注入，回答正文与操作栏跨根时按组合树顺序挂载。新增独立可选插件 `voyager.gemini-enterprise-answer-outline`，默认关闭。

真实 Brave 会话页验证两条已完成回答分别生成 4 项和 2 项目录，挂载在 `ucs-answer-footer` 前；展开后点击标题跳转并高亮目标，目标样式注入 Markdown 根。隔离测试覆盖嵌套开放 shadow root、流式追加标题、样式清理和停用恢复；原标准 Gemini `answerOutline` 测试全部通过。

## 2026-12-13 · Enterprise 性能

`cf8bcbda6` 新增 `bench/enterprise`：在一次性 Brave 配置中拦截 Enterprise 域名，加载合成会话（60 或 150 轮，嵌套开放 Shadow DOM 与 Material 按钮），分别测启动、空闲、流式输出、滚动和打字时扩展占用的主线程时间，并在扩展的隔离世界中计时查询。插件开关写入 Voyager 自己的 service worker，写入未生效即中止。

`65d6d3c87` 用实时的 Shadow root 索引替换每次查询的全页遍历。60 轮页面上一次 `document.querySelectorAll` 由 4.4 ms 降到约 0.005 ms，150 轮由 11.5 ms 降到 0.005 ms。新测试在随机的结构和属性变更下逐次对比索引查询与完整遍历，本机 15 个种子各 120 步通过。`ea648713e` 让时间线在滚动时跳过未变化的节点。`ad88adee2` 让声明式插件在新节点触发的重放中只处理新匹配，至多每 2 秒全量重放一次。

全部 38 个 Enterprise 插件开启，基线包与新包的扩展 JS 时间：

| 场景           | 60 轮          | 150 轮         |
| -------------- | -------------- | -------------- |
| 启动 8 秒      | 3,257 → 466 ms | 6,771 → 807 ms |
| 空闲 5 秒      | 1 → 1 ms       | 1,044 → 0 ms   |
| 流式输出 10 秒 | 1,825 → 100 ms | 4,676 → 228 ms |
| 滚动 5 秒      | 182 → 27 ms    | 490 → 72 ms    |
| 打字 60 次     | 653 → 41 ms    | 1,765 → 56 ms  |

150 轮流式输出时主线程占用由 93% 降到 17%（无扩展 11%），按键到下一帧的 p95 由 165 ms 降到 20 ms，与无扩展相同。默认插件下降低 3 至 12 倍。端到端未达到 100 倍：剩余时间主要来自功能本身，即逐元素内联样式、时间线更新和启动时读取布局的输入框查找。

实页在同一工作区的 2 轮和 6 轮会话上互换基线与新开发包对照。功能检查通过：时间线 6 个节点均可跳转，提示词按钮、980 px 阅读宽度和 174 段字号均生效，计数器存在，导出对话框可打开并以 Escape 关闭。只开原有插件时，启动阶段长任务合计由 965–1,002 ms 降到 748–778 ms（2 轮）、由 711–757 ms 降到 623–745 ms（6 轮）。开启 35 个插件（不含文件夹、CoBridge 和 Vim）时，分别由 1,341–1,626 ms 降到 838–983 ms、由 795–988 ms 降到 705–739 ms。两包在空闲和滚动时均无长任务；打字时基线出现 71 ms 和 109 ms 长任务，新包没有。后台标签页约每秒才绘制一次，帧率和按键延迟不可信，未列入。测试输入已删除，插件设置已按原样还原。真实会话较短，启动主要耗时来自宿主；未在实页触发流式输出。

受影响测试 18,118 项通过，在整套负载下失败的 36 个文件单独重跑后，只剩 4 个脚本测试因子进程找不到 `bun` 而失败。

## 2026-12-13 · 2.4.1.0 交接

在隔离分支 \`sync/enterprise-2.4.1\` 本地开发。只维护 Chromium，Drive OAuth 暂缓。未推送或发布。不要在真实账号删除数据或向外发送会话内容。42 项中已接入 19 项，原生实现 1 项，部分 18 项，待核验 3 项，Safari 专用 1 项。参见[清单](CHROMIUM.md)、[任务池](BACKLOG.md)和[验证边界](FEATURE_PARITY.md)。

- \`a4c2f69a7\` 会话和研究报告共用打印样式。复现空白页、长链接截断及全屏宿主仅打印封面。隔离 Brave 验证 22 页与 40 处段末标记。
- \`7b28dc1ee\` 消息勾选框避让正文。实页首行间距由 −12 px 到 8 px。真实页面只打开选择再取消。
- \`55ab9862a\` 工具栏和轮次面板随窗口调整。隔离回放 4/10 到 10/10，研究报告 19/19，标准 Gemini 开发包 8/8。320 px 窗口强制展开 288 px 侧栏时，首行在屏外，直接操作 9/10。通过轮次面板或先收起侧栏的回放 12/12。

下一步先核对 \`output/layout2-full-final.log\` 末尾是否有完整统计。最后一次按钮留白微调前全量 20,401 通过，1 跳过。微调后变更测试两批 18,293 和 267 项通过，类型、Lint、格式、架构约束及正式包构建均通过。隔离工作树的 \`output/enterprise-evidence.html\` 是证据索引，\`output/layout-evidence.html\` 含失败与通过样本。ZIP 在 \`output/layout2-chromium/\`，已逐一比对 884 个文件。上述材料只在本机。

继续按真实调用核查长会话星标回跳、多段回答标注、嵌套引用和带附件编辑器。注册与设置差异见 \`output/manifest-comparison.json\`，来自本地 Vite 读取两类插件源，不能证明交互可用。历史提问编辑、Canvas、额度来源均待核验。跨站交接和敏感数据迁移仍需产品决策。

## 2026-12-13 · 回答通知定位

`054e4bc0a` 只在原标签、文档、会话及当前回答都能核对时切回。先复现 2 项失败，复审再复现首次授权和正文消失，最终 51 项通过。隔离 Brave 模拟系统通知，实测标签切换等 5 项。实页只核对操作栏。全量 20,395 项通过，1 项平台跳过。变更测试 18,287 和 267 项 通过。安装包 884 个文件逐一比对，见 `output/notice-evidence.html`。未发布。

## 2026-12-13 · 引用草稿

`8e1dee29a` 复用标准版的引用分组与样式。先复现样式缺失，发现测试环境把原始 CSS 替换为空字符串，修正后再复现多编辑器切换的问题。相关测试最终 175 项通过。隔离 Brave 从 5/13 到 13/13，201 段中的 100 段引用全部命中，编辑区无额外写入。标准 Gemini 5/5。实页只核对引用按钮。见 `output/draft-quote-evidence.html`。

全量 20,375 项通过，仅跳过 Windows 不适用的 POSIX 文件名用例。变更测试 18,267 和 267 项通过。类型、Lint、格式、插件和 Chromium ZIP 检查通过。[任务池](BACKLOG.md)保留实页验收和产品决策。未发布。

## 2026-12-13 · 时间线窗口与回收

`073088e4e` 让宿主可回收已替换的提问。隔离 Brave 重建 40 轮，堆快照中已卸载但仍存活的提问由 160 降至 1，余下的是测试页主动缓存的节点。`b2dfe9b77` 修复重复提问部分重挂时标记错位。先复现尾部错配，后复现重复键及乱序键干扰。相关 826 项通过，回放 3/9 到 9/9。两个真实标签页均有六轮、六个不同标记，未改真实星标。

全量 20,371 项通过，1 项跳过。变更测试 18,263 和 267 项通过。类型、Lint、格式、架构和打包检查通过。见 `output/recycle-evidence.html` 与 `output/windows-evidence.html`。

## 2026-12-13 · 带索引的正文段落

`b6248daa4` 适配站点的单层纯文本索引，保留原节点、位置、选区与导出。两项先失败，修复后 6/6。隔离 Brave 从 8/15 到 15/15，160 段修复后移除均还原。首次深色断言混入无关类名，后改查主题类及实际前景和背景色。实页 11 段中有 4 个此类容器，没有自然错排，启用后原文和结构不变。全量 20,365 项通过、1 项跳过，变更测试 18,257 和 267 项通过。见 `output/indexed-evidence.html`。

## 2026-12-13 · 从工具页进入对话

`81d079277` 修复从研究报告、智能体列表、智能体详情和图库进入会话后无法保存标注。4 项先失败，补充通知边界后 140 项通过。隔离 Brave 四条路径分别从 3/15 到 15/15，含备注、换色、跨组织隐藏、恢复和删除。实页从研究报告点击会话后文档未换，初次选区消失，复测两次均出现 62 × 30 px 按钮。未写真实标注。见 `output/tool-navigation-evidence.html`。

全量 20,363 项通过、1 项跳过。变更测试 18,255 和 267 项通过。类型、Lint、格式、插件、选择器、语言、面板和 CLI 检查通过。Chromium ZIP 隐私检查覆盖 883 个文件，解包重测图片两组各 19/19。证据汇总见 `output/enterprise-evidence.html`，本地证据不随扩展分发。

## 2026-12-13 · 生成图片与文件夹显示

`db5a4e8f0` 区分实际处理与回滚，`274f28527` 接入回答图片和图库大图。注册 2 项、纯色边界 2 项先失败，最终相关 206 项通过。隔离 Brave 回答与图库分别从 8/19、10/19 到 18/19。中间版文件仍有标记，修复后各 19/19。真实会话检测结果为 none，原生图和控件保留。临时开关已还原。全量 20,357 项通过、1 项跳过。变更测试 18,249 和 267 项通过。见 `output/watermark-evidence.html`。

已存在文件夹显示设置。首次误判根层也应缩进，追加嵌套布局后根层和子层均 12/12。独立 Brave 实测字号 12–18、最大行间距使相邻行步长从 36 增到 52 px，子层缩进可调 40 px。见 `output/folder-display-evidence.html`。

## 2026-12-13 · 文件夹内多选移除

`1b0042a05` 修复长按松手后立即退出的问题。隔离 Brave 4/18 到 18/18，原生会话全部保留。首轮 6 项失败后 33 项通过。追加标准 Gemini 集成测试，验证脚本确认无效、用户确认成功，去掉长按真实等待的 Lint 豁免，定向 246 项通过。一次并行静态检查期间 ChatGPT 启动清理用例超时。该文件单跑 3/3，变更测试两组 18,194 和 267 项均通过。见 `output/folder-removal-evidence.html`。

## 历史记录

[12 月 11 日与 12 日的功能移植及回归验证](PROGRESS_CHROMIUM.md)

[基线、治理与 2.3.7.1 发布过程](PROGRESS_ARCHIVE.md)
