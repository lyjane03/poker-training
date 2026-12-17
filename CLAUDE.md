# 德州扑克策略训练器 · 项目协作规则

## 开发边界

- 训练器使用原生 HTML、CSS、JavaScript，必须支持双击 `index.html` 离线运行。保持零依赖、零构建。
- 浏览器脚本使用 IIFE，每个文件通过 `window` 暴露一个命名空间。实际加载顺序见 [index.html](index.html)。`cards.js` 与 `range-core.js` 先于消费它们的模块，数据与存储先于各视图，`app.js` 最后执行。
- 中文界面，使用 Unicode 花色（♠♥♦♣）。样式遵循 [V2 定稿](docs/poker-v2/README.md) 和 [css/style.css](css/style.css) 的蓝紫底、白字和金色强调。桌面牌桌与决策约 68:32，1440 宽三张公共牌每张约 100px，底牌约 112px。改牌桌或操作栏时检查 720px 及以下布局。
- 本文件是项目规则正文，`AGENTS.md` 是指向本文件的相对软链接。使用方法和后续计划见 [README](README.md)。

## 模块与入口

| 文件（js/ 下） | 命名空间 | 职责 |
|---|---|---|
| cards.js | PokerCore | 发牌、洗牌、牌型评估与比较、起手牌分级、补牌与对随机手牌的胜率 |
| range-core.js | RangeCore | 两个范围工具共用的范围解析、组合展开、矩阵坐标和基准范围表 |
| questions.js / library-data.js | QuizData / LibraryData | 策略题与分类 / 手册章节与正文 |
| store.js / evidence.js | Store / Evidence | 存档与恢复、会话去重、草稿、收藏、偏好与事实读口 |
| table.js | TableView | 只读牌桌与决策栏。座位的 hole 仅传已公开牌 |
| practice.js / contrast.js | Practice / Contrast | 统一作答与续练、翻牌和对手变式对照 |
| quiz.js / draws.js / drill.js | Quiz / Draws / Drill | 策略题与错题本 / 随机听牌题 / 固定场景决策 |
| game-strategy.js | GameStrategy | 六人桌对手牌风、阵容与行动决策 |
| game.js | Game | 六人桌位置环、下注轮、分池、结算与决策评价 |
| coaching.js | Coaching | 结算页与历史页共用的策略手记、逐街点评展示和只读重答 |
| equity.js / range.js | Equity / RangeTrainer | 对指定手牌或范围的模拟 / 范围速查与测验 |
| library.js / history.js / observations.js | Library / History / Observations | 手册搜索、章节跳转 / 历史详情与收藏 / 四维事实 |
| mentor-core.js / mentor.js | MentorCore / Mentor | 限定可见信息、可选 GPT 与本机模型的输入和输出校验 / 内嵌练法、引用和解读 |
| app.js | App | 四入口、位置示范、续练与工具返回 |

顶栏固定练习、实战、复盘、工具。新增子视图配对 `[data-open]` 与 `section#view-名称`，在 `App.switchView` 注册模块并映射顶栏。独立资源按依赖顺序在 index.html 接线，App 最后执行。练习模块通过 pause、resume、renderHome 协调计时与恢复。RangeTrainer.render 区分 quiz 与 lookup。

## 牌与训练约定

- 引擎用点数加花色字母表示牌。点数为 2–9、T、J、Q、K、A，花色为 s、h、d、c。例如 As 是黑桃 A，Td 是方块十。沿用各模块的 `cardHtml` 或既有牌面结构，点数和花色分行显示。
- `evaluate7(cards)` 评估牌型，`compareHands(a, b, board)` 比较双方手牌。`handNotation(hole)` 返回 AKs、QJo、77 等简写；`cardDisplay(c)` 返回 text 和 color。`holeTier(hole)` 返回 premium、strong、playable 或 weak。
- `countOuts(hole, board)` 用于翻牌和转牌。听牌题中的 outs 是听花与听顺补牌的并集；对子补强单列在 improveOuts。`realizeEquity` 模拟随机对手，独立胜率计算器通过 `Equity` 模块内的模拟处理指定手牌或范围。
- 错题本取已保存记录中每题的最高分。低于 80 分计入错题，「未掌握」还包括从未作答的题。选项显示顺序由 session.orders 打乱。
- 听牌题的三种题型按 4:3:3 抽取。场景按听花、两端顺、卡顺、双抽和随机兜底构造。默认学习不计时。限时听牌翻牌 30 秒、转牌 15 秒。限时场景特训使用独立的固定题和 30 秒时限。
- 六人桌玩家固定在 `seats[0]`。每手重置筹码并轮换庄家。用 `needAct` 跟踪本街仍需表态的座位，加注后让其他可行动者重新表态。计算点评时保存行动前的跟注额；复盘区分对子相对牌面的强弱、补牌与下注尺度。
- 结算页从 `state.reveal` 读取未弃牌座位的底牌。`log()` 同时写滚动日志与手牌日志，`logMeta()` 只写滚动日志。结算消息在 handLog 中只应出现一次。
- 跨模块跳转使用 `Library.open(chapterId, { returnView, returnLabel })`。先将题库分类映射到有效章节；章节 id 为 starting、position、sizing、gto、exploit、appendix。离开知识库时清除一次性的来源入口。

- 复盘区分限时、提示、独立完成与缺记录。可选教练只用界面说明范围内的事实和本次自述，由本人选择是否调用、切换题组。实战只传 `Game.decisionContext` 提供的行动前信息。模型不可用时保留原题解和本地练习，测试替身不能当成真实推理。

- `macos/main.m` 封装独立 Mac 窗口，经 WebKit 消息和匿名管道按次调用 `coach.cjs --embedded`，不打开终端或监听端口。应用存档与浏览器隔离。旧版 `启动 GPT 教练.command` 仍可在 Chrome 使用。仅接受 ChatGPT 登录，默认 gpt-6.3-astra / medium。不改全局配置，不使用 API 密钥，不自动发送记录。浏览器离线入口无此依赖。真实调用测试只用合成材料，并须有使用账号额度的授权。

## 存档红线

- 保留主键 `poker_trainer_records_v1` 和备份键 `poker_trainer_records_v1_backup`。独立新增数据使用新键。新记录通过 Evidence.commit 调用 Store 追加，保留最多 500 条及主键损坏时的备份恢复机制。
- 禁止调用 `localStorage.clear()`、覆盖用户历史或通过切换来源测试用户数据。`Store.clear()` 只能由用户在历史页手动触发。测试使用独立浏览器上下文或模拟存储。
- 变更存档前核对[五种记录的字段与旧格式兼容说明](docs/training-records.md)，同时检查写入模块和历史页。对局点评应附 theory 的 name 和章节 cat。

## 修改后验证

1. 对修改的脚本运行 `node --check js/<文件名>.js`。
2. 引擎变更须核对同花顺、A2345、平分底池与听牌去重等边界。多人桌和点评的现有回归命令及覆盖范围见 [README](README.md)。
3. 在独立临时 Chrome 档案用 `node test/journey-browser.js "$(mktemp -d)"` 验证串联流程。浏览器直开首页，依次完成题库、听牌及自由练习，检查单手点评、亮牌，并在整场总结后进入历史复盘查看趋势与失误分布。
4. 改动 Mac 应用时运行 `bash test/mac-window.sh`，使用临时测试包验证关窗续练和离线操作。测试数据不得写入正式包。
