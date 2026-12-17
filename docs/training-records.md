# 训练记录与复盘

记录由各训练模块在整组或整场结算时交给 `Store.add(record)`。它补上 `id` 和毫秒时间戳 `ts`，将新记录放在数组开头，并裁去超过 500 条的最旧记录。各项平均分由对应训练模块计算。

| 类型 | 整组字段（另含 title） | details 中每项保存的内容 |
|---|---|---|
| `quiz` 题库 | avgScore、count、good | qid、title、category（中文主题）、catKey（题库分类）、difficulty、chosen、best、score、theory（理论名称） |
| `draw` 听牌 | avgScore、count、good | type（outs、rule 或 odds）、ok、timedOut、score、street（flop 或 turn） |
| `drill` 场景 | avgScore、count、good | id、cat、title、ok、timedOut、score |
| `range` 范围测验 | avgScore、count、good | posKey、actionKey、score、precision、recall。后两项保存为整数百分比。 |
| `game` 六人桌 | score、hands、totalDelta、goodActions、badActions | 每手一项，含 handNo、result、heroDelta、heroHand、heroPos、board、players、reviews、score、handLog |

## V2 的兼容字段和依据

上表列出沿用的五种类型。新组由 [Evidence.commit](../js/evidence.js) 附加 `v: 2`，并以开始时创建的 `sessionId` 调用 `Store.add` 去重。重试同一组不重复入库。复练生成新编号，历史明细保持原样。整组的版本号与实战行动快照各自独立。

- `Evidence.read` 按题或逐手决定读取。引用 `{sessionId,index,decision}` 使用从零开始的明细与点评下标，普通题的 decision 为空。旧记录可用原 id 定位。计时标记 timed 可取整组值，answered、timedOut、hintUsed、elapsedMs 分别记录有无选择、是否超时、是否用提示和有效作答毫秒。缺失项为未知。暂停、切工具和页面隐藏期间不计时。
- 题库、听牌和场景保存原始顺序中的 chosenIndex、bestIndex、两个选项文案、显示顺序 order 及速度奖励 bonus。听牌增加 hole、board、values 和适用的底池、对手下注条件。范围补充 rangeKey、selected、extra、miss，查看正在作答的同一基准表记为提示。题目可用时从历史复练，只有旧题号时标为练当前版本，不推测未记录的牌面。
- 对照组沿用 drill，cat 为 contrast。groupId、variant、pairIndex、condition 标识练习组、变式、组内原序和变化条件。保存 hole、board、position、stack、pot、opponent 及 chosen、paid、total、best、bestPaid。这类题在本街未投入，追加和加到相同。超时未作答的金额为空，过牌为零。实战按下文处理。
- 复盘的四项观察仅纳入当前时间窗内有可定位证据的 V2 练习。分开统计同主题的计时条件和作答状态。限时题同时可用于限时和所属主题，两者不相加。历史最高分仍只服务题库掌握情况。实战另看单次行动前信息。
- Mac 应用的 WebKit 存储与日常浏览器隔离，沿用相同的键和记录格式。应用不会自动读取或迁移 Chrome 历史。
- 内嵌教练首页取近 30 天最多六项练习摘录。用户补充只在当前面板展示，不写入本地训练历史。在 Mac 应用或通过兼容启动器打开的网页中，主动点击 GPT 按钮会把当前面板对应的练习信息和当次补充发送给 OpenAI，使用临时请求内编号关联证据，省略存档编号和时间戳。账号通道与本机解读使用同一套可见信息和结果校验。实战解读仅取行动前允许公开的字段和自己的底牌。模型可选教学阶段、问题和练法，引用需在本次输入内，不能改下注金额、替用户行动或写入历史。

## 六人桌和旧记录

- 单手结算页用 `state.reveal` 显示仍在局中座位的两张具体底牌。存档里的 `heroHand` 是简写（如 AKs），`board` 是以空格分隔的公共牌字符串。每个 `players` 元素含 name、style、folded、notation 和 categoryName；已弃牌座位的后两项为空。
- 每条点评含 grade、title、body、action 和 theory。对局的 theory 使用含 name 和 cat 的对象，cat 指向知识库章节。历史页也能显示旧式字符串。
- 新六人桌记录的每条 `reviews[].action` 可额外带行动前快照（`snapshot`）及实际行动金额；旧记录保留原有字段与评分，不迁移、不据事后牌面补造快照。
- 每手开始时重置玩家行动数组 heroActions，结算时据此生成该手的 reviews。分池包含所有座位的已投入筹码，每层只在有资格的未弃牌座位间分配。修复前保存的对局仍保留当时的盈亏和点评，核对旧记录时可参考该手的 handLog。
- 历史详情沿用旧单挑记录的 aiHand 和 aiMade 展示对手信息。六人桌写入 players；历史详情与单手结算共用策略手记，可直接看参考答案、只读重答并展开完整行动日志。点详情内的控件不会折叠外层记录；暂无完整历史亮牌桌回放。
- 题库的 catKey 保存原始分类。答题解析和历史详情均将 multiway、postflop、range 映射到 gto，将 3bet 映射到 sizing。

### 行动前快照（可选，v1）

`action` 仍有 `street`、`board`（该街已发出的牌数组）、`type`、`amount`（原有下注/加注的追加额）、`toCall`（本街最高投入与玩家本街投入之差）、`pot`（行动前全部已投入总额）。新增 `paid` 表示本次**实际扣减**的筹码，`total` 表示动作后本街累计投入。以已交大盲 1 BB 再追加 4 BB 为例，`paid=4`、`total=5`；欠 9 BB、后手只剩 4 BB 的短跟全下仍保留 `toCall=9`，但 `paid=4`。弃牌与过牌 `paid=0`，`total` 等于行动前本街已投。所有金额以 BB 为单位。

为控制体积，`action.snapshot` 采用固定编码。每次作决定独立复制，而不是指向可变化的桌面对象。不存在对手底牌、未来公共牌、牌堆、结算排名或结算结果。

| 字段 | 保存内容 |
|---|---|
| `v` | `1`，快照版本号 |
| `hole` | 玩家当时两张具体底牌，如 `["As", "Qs"]` |
| `dealer` | 行动时庄家的固定座位号，0–5。位置按座位相对庄家顺时针顺序 BTN、SB、BB、UTG、MP、CO 还原。 |
| `seats` | 固定座位号 0–5 的元组数组，每项 `[styleIdx, stack, bet, invested, flags]`。`styleIdx` 为 standard、tight、loose、station 的 0–3 编码（玩家为 null）；`stack` 后手，`bet` 本街已投，`invested` 本手已投。`flags` 按位组合：1 弃牌、2 全下、4 仍待行动。 |
| `history` | 截止此次决定**之前**的公开行动元组 `[streetIdx, seatIdx, typeIdx, total]`；街道 0–3 为 preflop/flop/turn/river，动作 0–4 为 blind/fold/check/call/raise，`total` 为该公开行动后的本街总投入。开头显式含大小盲；不含本次决定及之后的动作。 |
| `callCost` | 行动前真实可付的跟注额（`min(toCall, stack)`）。 |
| `legal.actions` | 该时点牌桌实际展示且可提交的选项，按控件顺序保存 `call`、`raise`、`fold` 或 `check`。短跟时不会提供无法提交的加注。 |
| `legal.raise` | 没有下注/加注选择时为 null；否则含 `minExclusive`（追加额必须严格大于此值）、`max`（后手上限）、`suggested`（面板初始默认追加额）、`presets`（依次对应 ½、⅔、满池、1.5 倍池快捷按钮的实际追加额）。本版本沿用既有界面简化额度校验，不把它当成完整正式赛事下注规则。 |

供点评、重答统一读取的入口为 `Game.decisionContext(action)`。旧记录没有完整快照或版本/必要字段不匹配时返回 `null`，可继续展示原点评；不从 `handLog`、原选或最终结算还原未知信息。成功解码返回独立对象：`street`、`board`、`hole`、`position`、`stack`、`bet`、`invested`、`pot`、`toCall`、`callCost`、`seats`（含 idx、name、position、style、styleName、stack、bet、invested、folded、allIn、pending）、`pending`（座位号数组）、`history`（含 street、idx、position、type、total）、`legal`。它不包含本次原选的 `type`、`amount`、`paid`、`total` 或其评价；盲选时只传此对象。另取 `action.{type, paid, total}` 可作答后对照；下注/加注的“加到多少”是 `ctx.bet + 候选追加额`。涉及边池时不能直接把 `pot+callCost` 都当可赢金额。

**体积估算**：`node test/harness.js 5 30` 生成 30 个五手模拟对局，以实际新增字段与去掉这三个新字段的同批记录比较。2026-11-21 一轮结果：500 条纯对局主键约 6.68 MB（旧约 4.62 MB，增量 2.06 MB），主备两份按 UTF-16 字符占用估算约 21.84 MB；500 条假设五类均匀混合（每类 100 条，其他模块分别按首页默认 10 题题库/10 题听牌/5 题场景/10 题范围）主键约 1.81 MB（旧约 1.40 MB，增量约 0.41 MB），主备 UTF-16 估算约 5.99 MB。主键 MB 采用 JSON UTF-8 字节，随机对局行动数变化会改变结果；均匀混合仅是假设，并非用户实际历史。500 条上限与主备机制原样保留，模拟存储通过全量读取与裁剪验证；纯对局压力甚至旧格式也可能超过真实浏览器存储配额，因此不承诺实际环境必能装下 500 个全长对局。旧资料不清理，不强制改写。

### 行动前教学判断

新六人桌 `reviews[]` 额外保存短字符串 `level`；`grade` 继续供已有得分、趋势、失误统计使用。映射是 `recommended` 推荐 → `good`，`reasonable` 合理 → `good`，`conditional` 有条件可用 → `mixed`，`adjust` 建议调整 → `bad`。没有 `level` 的旧点评沿用已保存的内容，不生成虚构的判断等级。

详细推导不存档，而是同源即时计算：

```js
const ctx = Game.decisionContext(review.action);
// 直接看原行动的参考答案
const originalLesson = Game.reviewDecision(ctx, review.action);
// 重答前只交给 UI ctx，选项来自 ctx.legal；用户提交之后才计算
const answeredLesson = Game.reviewDecision(ctx, { type: 'raise', paid: 9 });
```

`paid` 指实际追加；`call` 固定使用 `ctx.callCost`，`check`/`fold` 为零，`raise` 必须提交合法追加额（不接受以“加到”总额替代）。两个函数均不读取当前游戏状态或修改快照、原点评、历史记录。旧快照、非法候选返回 `null`。成功的 lesson 包含：

- `level`、`label`（中文等级）、`grade`、`title`、`brief`（与记录短 `body` 同源）、`body`、`theory:{name,cat}`。
- `candidate` 和 `preferred` 均为 `{ type, paid, total, label }`；`preferred` 由局面决定，不因实际行动或重答选择改变。候选类别相同但尺度过大时，评价仍可不同。
- `steps` 有序数组，每项 `{ title, kind, paragraphs: string[] }`；按标题 → 性质标签 → 段落展示。先说明已知局面及候选，再说明价格、必要假设和首选理由。
- `mathExample` 为 `null` 或 `{ title, assumptions, steps, math }`，可独立折叠；典型 AQ 翻牌才展示指定权重/弃牌率的深层算例。假设不是已知对手手牌、真实频率，也不是求解器输出。其他局面仍根据真实快照给出可验证的实际价格和保守建议。
- `math:{call,draw,raise}` 为供测试复算的数值或 `null`；存在边池/短码时不把整个总池当做当事人可赢筹码。多人被跟时不预设跟注人数。

`Game.handVerdict(reviews)` 从已保存的新 `level` 汇总 `{label,counts,focus,text}`，`focus` 为最先建议调整（否则有条件可用）的 `{index,street,label}` 或 null；空数组/旧格式返回 null。整手判断不看手牌盈亏。

`Game.estimateRange(hole, board, hypotheses)` 枚举指定两张对手牌及 3–5 张公开牌的所有未发牌面，`hypotheses` 项 `{hole:[...],weight}`；返回各组 `unseen,wins,ties,losses,total,equity,weight` 和加权 `equity`。平局按半胜计。无效或重复牌返回 null。权重是显式输入，绝非引擎预测的实际对手范围。

策略手记由 `Coaching.renderHand` 与 `Coaching.bind` 统一渲染、处理。结算先显示整手判断和点评，完整亮牌桌仍可查看。选择「先自己重答」后，原手记/牌桌或历史详情暂时从文档摘除，只显示行动前 context、合法操作及各决策点编号/街名。提交后并列原行动、重答和首选；切街/再答时清除答案。返回恢复原页面节点，知识库跳转仍走 `Library.open`。重答不调用 Store，不修改已有记录、原分数或盈亏。

## 存储与恢复

主键为 `poker_trainer_records_v1`，同来源的备份键为 `poker_trainer_records_v1_backup`。成功写主键后，程序尝试将同一份数组写入备份。主键缺失、JSON 损坏或值不是数组时，读取逻辑会尝试从非空备份恢复。有效的空数组表示记录已清空。

主记录或备份无法更新会分别显示提示。历史和备份都无法安全读取时停止追加。主记录写入成功、备份更新失败时保留主记录并提示备份风险。

额外使用三个独立键，均在同一浏览器、同一来源生效。

- `poker_trainer_draft_v1` 保留一组未完成练习、选项顺序、进度与有效用时。题库和场景另保留本组的筛选设置。复练或旧草稿没有筛选信息时，按原组题号与计时状态重练。实战不保存进行中草稿。
- `poker_trainer_favorites_v1` 只存定位引用。组内标记在结算保存后生效。记录被裁剪后提示过期，允许手动移除引用。
- `poker_trainer_preferences_v1` 保存是否看过位置示范等偏好。

用户在历史页手动确认清空时，将两份记录都写为空数组，成功后清除收藏，保留草稿和偏好。备份用于同一浏览器来源下的恢复，跨来源迁移仍是待开发功能。

实现入口为[存储模块](../js/store.js)、[对局结算](../js/game.js)与[复盘详情](../js/history.js)。
