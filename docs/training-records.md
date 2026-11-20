# 训练记录与复盘

记录由各训练模块在整组或整场结算时交给 `Store.add(record)`。它补上 `id` 和毫秒时间戳 `ts`，将新记录放在数组开头，并裁去超过 500 条的最旧记录。各项平均分由对应训练模块计算。

| 类型 | 整组字段（另含 title） | details 中每项保存的内容 |
|---|---|---|
| `quiz` 题库 | avgScore、count、good | qid、title、category（中文主题）、catKey（题库分类）、difficulty、chosen、best、score、theory（理论名称） |
| `draw` 听牌 | avgScore、count、good | type（outs、rule 或 odds）、ok、timedOut、score、street（flop 或 turn） |
| `drill` 场景 | avgScore、count、good | id、cat、title、ok、timedOut、score |
| `range` 范围测验 | avgScore、count、good | posKey、actionKey、score、precision、recall。后两项保存为整数百分比。 |
| `game` 六人桌 | score、hands、totalDelta、goodActions、badActions | 每手一项，含 handNo、result、heroDelta、heroHand、heroPos、board、players、reviews、score、handLog |

## 六人桌和旧记录

- 单手结算页用 `state.reveal` 显示仍在局中座位的两张具体底牌。存档里的 `heroHand` 是简写（如 AKs），`board` 是以空格分隔的公共牌字符串。每个 `players` 元素含 name、style、folded、notation 和 categoryName；已弃牌座位的后两项为空。
- 每条点评含 grade、title、body、action 和 theory。对局的 theory 使用含 name 和 cat 的对象，cat 指向知识库章节。历史页也能显示旧式字符串。
- 每手开始时重置玩家行动数组 heroActions，结算时据此生成该手的 reviews。分池包含所有座位的已投入筹码，每层只在有资格的未弃牌座位间分配。修复前保存的对局仍保留当时的盈亏和点评，核对旧记录时可参考该手的 handLog。
- 历史详情沿用旧单挑记录的 aiHand 和 aiMade 展示对手信息。六人桌写入 players，但历史详情尚未展示这份座位列表。历史详情渲染逐手点评和 handLog，但点击日志标题会触发外层记录的折叠。单手结算页的日志按钮可正常使用。
- 题库的 catKey 保存原始分类。答题解析将 multiway、postflop、range 映射到 gto，将 3bet 映射到 sizing。历史详情直接传 catKey，这四个主题的「去读章节」可能停在原章节。

## 存储与恢复

主键为 `poker_trainer_records_v1`，同来源的备份键为 `poker_trainer_records_v1_backup`。成功写主键后，程序尝试将同一份数组写入备份。主键缺失、JSON 损坏或值不是数组时，读取逻辑会尝试从非空备份恢复。有效的空数组表示记录已清空。

历史页的清空操作会将两份记录都写为空数组。备份用于同一浏览器来源下的恢复，跨来源迁移仍是待开发功能。

实现入口为[存储模块](../js/store.js)、[对局结算](../js/game.js)与[复盘详情](../js/history.js)。
