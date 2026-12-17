/* =========================================================
 * drill.js — 场景特训（drill）
 * 固定翻牌面 + 固定筹码深度的单点决策挑战（区别于随机题库）
 * 每个场景精心构造一个教学决策点，可选限时 30 秒，超时按 0 分
 * 记录结构：{ type:'drill', title, avgScore, count, good,
 *   details:[ { id, cat, title, ok, timedOut, score } ] }
 * ========================================================= */
(function () {
  'use strict';

  const PC = window.PokerCore;
  const $ = sel => document.querySelector(sel);
  /* ---------- 场景库 ---------- */
  // cat 取值见 CAT_NAME；lib 为知识库章节 id（「去读章节」跳转）
  const CAT_NAME = {
    preflop: '翻牌前决策',
    cbet: '持续下注判断',
    defense: '防守与反击',
    river: '河牌决断',
    odds: '赔率与全下'
  };

  const DRILLS = [
    /* ===== 翻牌前决策 ===== */
    {
      id: 'dr-pf-01', cat: 'preflop', lib: 'starting',
      title: '枪口开池后的按钮 3Bet：你拿 KQo',
      hole: ['Kc', 'Qd'], board: [],
      position: 'UTG（枪口位）', stack: '100BB',
      potInfo: '你开池 3BB，按钮 3Bet 到 10BB，底池 14.5BB',
      villain: '按钮位紧凶常客 3Bet（频率约 6%），跟注需 7BB',
      options: [
        { label: '弃牌', score: 100, feedback: '正确。KQo 面对 6% 3Bet 范围（99+、AQ+）被严重压制：翻牌出 K 输 AK，出 Q 输 AQ/QQ。UTG 开池被 3Bet 时，KQo 是标准弃牌。' },
        { label: '跟注 7BB', score: 30, feedback: '被压制的牌在 3Bet 底池无位置跟注，是长期出血点。中了顶对往往还是第二好牌——反向隐含赔率极高。' },
        { label: '4Bet 到 24BB', score: 10, feedback: 'KQo 4Bet 只会被碾压你的范围（AA/KK/AK）继续，所有更差牌都弃牌——你把一手被压制的牌打成了纯诈唬。' }
      ],
      theory: '压制概念：共享高牌时踢脚小的一方胜率仅约 25%~30%。'
    },
    {
      id: 'dr-pf-02', cat: 'preflop', lib: 'starting',
      title: '大盲防守：面对按钮 2BB 小开池的 76s',
      hole: ['7h', '6h'], board: [],
      position: 'BB（大盲位）', stack: '100BB',
      potInfo: '按钮开池 2BB，小盲弃牌，底池 3.5BB，跟注仅需 1BB',
      villain: '按钮位开池率 50% 的松手，最小尺度开池',
      options: [
        { label: '跟注 1BB', score: 100, feedback: '正确。跟注 1BB 赢 4.5BB 总池，所需胜率仅 22%——76s 对 50% 范围有约 38% 原始胜率，防守是自动的。同花连张隐含赔率还好。' },
        { label: '弃牌', score: 35, feedback: '价格太好了：22% 的门槛几乎任何可玩牌都该防守。大盲位过度弃牌是被松手偷盲剥削的直接原因。' },
        { label: '3Bet 到 8BB', score: 55, feedback: '有位置意识的玩家会做这个混合打法，但 76s 跟注的 EV 已很高；3Bet 留给 Axs、KQo 这类阻断/价值候选更平衡。' }
      ],
      theory: '大盲防守由底池赔率决定，不是凭感觉：所需胜率 = 跟注额 ÷ 跟注后总底池。'
    },

    /* ===== 持续下注判断 ===== */
    {
      id: 'dr-cb-01', cat: 'cbet', lib: 'sizing',
      title: 'K 高干燥面：顶对顶踢脚的持续下注',
      hole: ['As', 'Kh'], board: ['Kd', '7c', '2s'],
      position: 'BTN（按钮位）', stack: '剩余 97.5BB',
      potInfo: '你开池 2.5BB，大盲跟注，底池 5.5BB',
      villain: '大盲过牌，轮到你',
      options: [
        { label: '下注 2BB（约 36% 底池）', score: 100, feedback: 'K 高、三种花色的牌面听牌少。2 BB 约为底池的 36%，小注可以向第二对和弱 K 取值。' },
        { label: '过牌', score: 40, feedback: '浪费了最有利的牌面。这个牌面打走对手全部未成牌范围、还拿 Kx 更差踢脚的价值，过牌等于免费给 QJ 看转牌。' },
        { label: '下注 4.5BB（约 82% 底池）', score: 45, feedback: '尺度偏大。大注容易让 7x 和口袋小对子弃牌。如果已知对手跟大注也很宽，可以考虑这个尺度。' }
      ],
      theory: '范围有优势且牌面干燥时，可以用小尺度提高持续下注频率。'
    },
    {
      id: 'dr-cb-02', cat: 'cbet', lib: 'sizing',
      title: 'J♠9♠8♥ 湿润面：超对 AA 的下注决策',
      hole: ['Ac', 'Ad'], board: ['Js', '9s', '8h'],
      position: 'CO（关煞位）', stack: '剩余约 90BB',
      potInfo: '你开池 2.5BB，按钮跟注，底池 6.5BB',
      villain: '你先行动。按钮的跟注范围里有很多同花连张',
      options: [
        { label: '下注 5BB（3/4 底池）', score: 100, feedback: '正确。湿润面强牌要下大注：牌面上听牌泛滥（顺子、同花、组合听牌），必须给所有听牌错误的价格。AA 现在领先，但近一半转牌都会让你难受——现在就收费。' },
        { label: '下注 2BB（1/3 底池）', score: 35, feedback: '湿润面小注 = 给听牌送正确赔率。同花听牌翻牌后约 35% 权益，小注让它轻松跟注；你的超对在被抽死的路上。' },
        { label: '过牌控池', score: 40, feedback: 'AA 过牌在这个牌面过于谨慎：你仍有明显范围优势，且免费牌几乎全是坏牌（任何黑桃、T、Q、7）。控池留给中对类牌力。' }
      ],
      theory: '牌面越湿润，成牌下注越大——核心是剥夺听牌的正确跟注价。'
    },
    {
      id: 'dr-cb-03', cat: 'cbet', lib: 'sizing',
      title: '8♣4♦2♦ 低张面：两高张的过牌选择',
      hole: ['Ah', 'Qc'], board: ['8c', '4d', '2d'],
      position: 'BTN（按钮位）', stack: '剩余约 93BB',
      potInfo: '你开池 2.5BB，大盲跟注，底池 5.5BB',
      villain: '大盲过牌，轮到你',
      options: [
        { label: '过牌', score: 100, feedback: '正确。低张面对大盲跟注范围最有利（小对子、同花连张全中），你的 AQ 只有 6 张抽对补牌。低频率 c-bet 或 check back 是标准打法——别在对手的范围优势面烧钱。' },
        { label: '下注 2BB', score: 45, feedback: '范围下注流可以接受小注，但这个牌面弃牌率远低于 A/K 高面，AQ 无后门权益，check back 的 EV 更高。' },
        { label: '下注 4BB', score: 25, feedback: '低张面大注只会被中对、对子、听牌继续——全是领先你的牌。诈唬投入大、成功率低，双重负 EV。' }
      ],
      theory: '牌面结构决定 c-bet 频率：对手范围优势面要降频甚至全范围过牌。'
    },

    /* ===== 防守与反击 ===== */
    {
      id: 'dr-df-01', cat: 'defense', lib: 'position',
      title: '按钮位面对高频持续下注',
      hole: ['9h', '8h'], board: ['Kc', '6h', '2s'],
      position: 'BTN（按钮位）', stack: '剩余约 92BB',
      potInfo: '对手 CO 开池 2.5BB，你跟注，底池 6.5BB，对手 c-bet 2BB',
      villain: '对手翻牌 c-bet 率 85%，但转牌继续率仅 30%（机械一枪流）',
      options: [
        { label: '跟注 2BB（Float）', score: 100, feedback: '正确。教科书 Float 场景：有位置 + 对手一枪流 + 你有后门花顺权益。转牌他过牌（70% 概率）你主动下注收池；他还打你还有补牌可跟。' },
        { label: '弃牌', score: 40, feedback: '对机械一枪流弃牌正中下怀。他 85% 频率下注说明大量是空气——弃牌等于放弃针对他漏洞的剥削机会。' },
        { label: '加注到 7BB', score: 35, feedback: '翻牌 bluff raise 对机械 c-bet 者效率不高：他范围里真有 K 时会继续，你的加注成本高。Float 成本更低且保留信息优势。' }
      ],
      theory: 'Float = 有位置跟注翻牌、计划转牌对手示弱时偷池，专罚「翻牌必打、转牌就弃」的机械玩家。'
    },
    {
      id: 'dr-df-02', cat: 'defense', lib: 'gto',
      title: '河牌面对超池：抓诈牌 A♦ 高牌的 MDF 判断',
      hole: ['Ad', '7s'], board: ['Kc', '8d', '3h', '2c', '9s'],
      position: 'BB（大盲位）', stack: '剩余约 60BB',
      potInfo: '底池 30BB，对手河牌超池下注 45BB',
      villain: '对手是平衡型常客，行动线：翻牌前你跟注按钮开池，翻牌、转牌双方过牌。河牌你过牌后，他突然超池下注',
      options: [
        { label: '弃牌', score: 100, feedback: '正确。面对 1.5x 超池需要 37.5% 胜率，且 MDF 仅 40%。A 高牌在这个行动线下只赢纯诈唬——对手超池极化后，你的抓诈牌赔率与频率都不够，让顶端范围去防守。' },
        { label: '跟注 45BB', score: 25, feedback: '超池的数学：跟注 45 赢 120 总池需 37.5% 胜率。A 高对价值范围（顺子/两对+）全输，只在对手诈唬率超 4 成时正确——对平衡型常客不能这么假设。' }
      ],
      theory: 'MDF 与极化：超池下注是极化信号，边缘抓诈牌让给范围顶端，过度弃牌在此合法。'
    },
    {
      id: 'dr-df-03', cat: 'defense', lib: 'exploit',
      title: '面对跟注站的三连枪：顶对还打吗',
      hole: ['Ah', 'Jd'], board: ['Jc', '7d', '2s', '4c', '9h'],
      position: 'BTN（按钮位）', stack: '剩余约 75BB',
      potInfo: '你翻牌、转牌连打两条街（均被跟注），河牌底池 28BB',
      villain: '对手河牌过牌。此前常用弱对子跟大注，你有顶对好踢脚',
      options: [
        { label: '下注 20BB（价值）', score: 100, feedback: '正确。跟注站原则：永远不诈唬，但价值下注范围整体下移+尺度拉满。他用 Jx 弱踢脚、7x、4x 都会跟——顶对好踢脚在河牌是明显的三条街价值牌。' },
        { label: '过牌求摊牌', score: 35, feedback: '对跟注站过牌顶对是白白送钱：他跟注范围里大量更差牌愿意再支付一街。对价格不敏感的对手，河牌价值浓度最高。' },
        { label: '全下 75BB', score: 40, feedback: '过犹不及。超池全下容易只留下两对以上，打走全部想拿价值的 Jx——跟注站也要按合理大尺度（60%~80% 底池）定价。' }
      ],
      theory: '剥削跟注站 = 零诈唬 + 放宽价值范围 + 加大价值尺度。'
    },

    /* ===== 河牌决断 ===== */
    {
      id: 'dr-rv-01', cat: 'river', lib: 'gto',
      title: '河牌阻断牌诈唬：A♦ 在手，花成面偷池',
      hole: ['Ad', '5c'], board: ['Kd', '8d', '2h', '4s', '9d'],
      position: 'BTN（按钮位）', stack: '剩余约 55BB',
      potInfo: '翻牌、转牌都过牌，河牌第三张方块落下，底池 12BB',
      villain: '对手（大盲）河牌过牌，本题假设他常用一对过牌，但会对较大下注弃牌',
      options: [
        { label: '下注 10BB（诈唬）', score: 100, feedback: '正确。完美诈唬三要素全齐：① A♦ 阻断坚果同花（对手不可能是 nuts）；② 假设对手会弃掉部分对子；③ 你摊牌价值有限（A 高输给任何对子）。半池以上尺度代表同花。' },
        { label: '过牌摊牌', score: 30, feedback: 'A 高在这个牌面几乎赢不了摊牌（对手任何对子、Kx 都赢你）。零摊牌价值 + 坚果阻断牌 = 最优先诈唬候选，过牌是浪费阻断信息。' },
        { label: '全下 55BB', score: 35, feedback: '4.5 倍超池用力过猛：只需让 Kx、中对弃牌，10~15BB 已足够；全下把诈唬成本推到极限，只被同花跟注——风险回报失衡。' }
      ],
      theory: '诈唬候选三要素：阻断对手跟注范围 + 自身摊牌价值低 + 行动线支持故事的牌。'
    },
    {
      id: 'dr-rv-02', cat: 'river', lib: 'sizing',
      title: '河牌薄价值：顶对顶踢脚该下多大',
      hole: ['As', 'Qh'], board: ['Qd', '8c', '3s', '5h', '2d'],
      position: 'CO（关煞位）', stack: '剩余约 70BB',
      potInfo: '你翻牌、转牌连续中小注，对手均跟注，河牌白板 2♦，底池 24BB',
      villain: '对手（被动型）河牌过牌，你跟注范围读为 Qx、8x、听牌未中',
      options: [
        { label: '下注 14BB（约 60% 底池）', score: 100, feedback: '正确。薄价值的定价艺术：对手范围里 Qx 弱踢脚愿意支付中注，太小（<1/3）浪费价值，太大（>底池）只留两对以上。被动玩家对价格不敏感但范围封顶——60% 底池是甜点。' },
        { label: '过牌', score: 40, feedback: '顶对顶踢脚 + 白板河牌 + 对手封顶范围，过牌等于放弃最后一枪价值。8x 支付不了但 QJ/QT 一定会跟。' },
        { label: '全下 70BB', score: 20, feedback: '近 3 倍超池只被两对、Set 跟注——全赢你的牌。薄价值牌用超池是把价值下注打成自杀式极化。' }
      ],
      theory: '价值下注先定目标再定尺度：想让哪些更差牌跟？它们愿意支付多少？'
    },

    /* ===== 赔率与全下 ===== */
    {
      id: 'dr-od-01', cat: 'odds', lib: 'gto',
      title: '翻牌花顺双抽面对全下：跟注的数学',
      hole: ['Jd', 'Td'], board: ['9d', '8h', '2d'],
      position: 'BB（大盲位）', stack: '剩余 35BB',
      potInfo: '翻牌前你跟注开池，底池 8BB，对手翻牌全下 35BB',
      villain: '短筹码对手全下，你是花顺双抽（15 张补牌），跟注需 35BB 赢 78BB',
      options: [
        { label: '跟注全下', score: 100, feedback: '正确。若 15 张补牌始终有效，看到河牌至少命中一次的概率为 1 − (32/47) × (31/46) ≈ 54.1%。跟注需要 35 ÷ 78 ≈ 44.9%。假设对手只有一对且补牌有效，倾向跟注。' },
        { label: '弃牌', score: 20, feedback: '若对手常有更高同花听牌，部分补牌会失效。本题按补牌都有效来估算，倾向跟注。' }
      ],
      theory: '大量补牌时，二四法则的粗估值 60% 偏高。命中补牌仍可能被反超。'
    },
    {
      id: 'dr-od-02', cat: 'odds', lib: 'gto',
      title: '卡顺+高张面对 2/3 池注：隐含赔率够不够',
      hole: ['As', 'Qd'],
      board: ['Kc', '8h', '3d', 'Ts'],
      position: 'BTN（按钮位）', stack: '剩余约 80BB（对手 cover）',
      potInfo: '底池 18BB，对手转牌前位下注 12BB（2/3 池）',
      villain: '紧手转牌大注，你卡 J 顺，另有一张高于 K 的 A',
      options: [
        { label: '弃牌', score: 100, feedback: '正确。卡顺命中率 4 ÷ 46 ≈ 8.7%（转牌圈），所需胜率 12 ÷ 42 ≈ 29%，差距悬殊。高张抽对不能算标准补牌（可能撞上对手两对/Set），紧手大注时反向隐含赔率还高——弃牌清晰。' },
        { label: '跟注 12BB', score: 25, feedback: '直接赔率差 3 倍，隐含赔率也补不上：对手若也有 AQ，中了 J 只能平分。中了 A/Q 还可能被 AK 压制。模糊权益不是跟注理由。' },
        { label: '加注到 36BB', score: 15, feedback: '半诈唬需要弃牌率 + 补牌双支撑：紧手 2/3 池注代表强牌不愿弃，你的补牌只有 4 张——两个条件都没有，加注是纯烧钱。' }
      ],
      theory: '警惕脏补牌与抽对陷阱：中了未必赢的牌要打折，模糊权益不算补牌。'
    },
    {
      id: 'dr-od-03', cat: 'odds', lib: 'starting',
      title: '15BB 短筹码：小对子的翻牌前全下判断',
      hole: ['6c', '6s'], board: [],
      position: 'CO（关煞位）', stack: '15BB',
      potInfo: '前面全弃到你，底池 1.5BB',
      villain: '后位三家筹码都 cover 你',
      options: [
        { label: '全下 15BB', score: 100, feedback: '正确。15BB 深度小对子全下是标准打法：① 翻牌前拿下 1.5BB 收益可观；② 被对子跟注时 66 领先 22~55、对两高张约 55:45 抛硬币；③ 开池小注后被 3Bet 反而难打——短筹码直接兑现弃牌权益。' },
        { label: '开池 2.5BB', score: 45, feedback: '可混合但非最优：15BB 开池后面对 3Bet 只剩「全下或弃牌」，被宽范围 3Bet 时 66 的处境尴尬。直接全下简化决策且数学不亏。' },
        { label: '弃牌', score: 20, feedback: '15BB 的 66 弃牌太紧：它是明显的盈利全下牌，弃牌等于白送盲注。短筹码阶段每 1.5BB 都至关重要。' },
        { label: '平跟 1BB', score: 10, feedback: '短筹码 Limp 是最差选项：暴露牌力、给盲注免费看牌、被加注后进退两难。15BB 只有全下或弃牌两种打法。' }
      ],
      theory: '短筹码（<20BB）小对子：Set Mining 隐含赔率不再成立，全下兑现弃牌权益更优。'
    }
  ];

  function renderHome(options) {
    if (flow.restore(options)) return;
    const optionsHtml = Object.entries(CAT_NAME).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
    $('#drill-home').innerHTML = `<div class="panel">
      <h2>场景特训</h2><p class="sub">${DRILLS.length} 个固定场景，练习在给定位置、筹码和对手条件下做决定。限时模式每题 30 秒，超时计 0 分。</p>
      <div class="quiz-stats">${Practice.stats('drill')}</div>
      <div class="filters">
        <div class="filter-group"><label for="drill-cat">场景类别</label>
          <select id="drill-cat"><option value="all">全部场景（混合）</option>${optionsHtml}</select></div>
        <div class="filter-group"><label for="drill-count">本次题数</label>
          <select id="drill-count"><option value="3">3 题</option><option value="5" selected>5 题</option>
          <option value="10">10 题</option><option value="0">全部</option></select></div>
        ${Practice.timing('drill','每题 30 秒')}
        <button class="gold-btn" id="drill-start">开始特训</button>
      </div>
      <p class="sub">同组不重复，题目不足时练完当前类别的所有题目。</p>
    </div>`;
    $('#drill-start').onclick = () => startSession({
      cat:$('#drill-cat').value, count:Number($('#drill-count').value)
    }, $('#drill-timed').value === 'on');
  }

  const hints = {
    preflop:'你翻牌后是否有位置？若跟注后击中一对，哪些更好的踢脚会压制你？',
    cbet:'看花色是否集中、点数是否相连，再分析哪些牌愿意跟注。',
    defense:'结合对手的行动频率，想想他用哪些弱牌也可能这样打。',
    river:'已经没有下一张牌了。更弱的牌愿意跟多少？你能让哪些更强的牌弃掉？',
    odds:'比较这次要付出的筹码和赢下底池的机会。留意双方还剩多少筹码。'
  };
  function question(id) {
    const d = DRILLS.find(item => item.id === id);
    if (!d) return null;
    const { hole, board, cat, title, options, lib } = d;
    return {
      title, topic:CAT_NAME[cat], table:{ hole, board, street:['翻牌前','','','翻牌圈','转牌圈','河牌圈'][board.length] },
      facts:[d.position + ' · ' + d.stack, d.potInfo, d.villain],
      options, theory:[d.theory], hint:hints[cat], lib,
      detail:{ id, cat, title, hole, board, position:d.position },
      selection: (chosen, best) => ({ chosen:chosen?.label ?? null, best:best.label })
    };
  }

  function startSession(filters, timed) {
    const { cat, count } = filters;
    const pool = DRILLS.filter(d => cat === 'all' || d.cat === cat);
    const keys = PC.shuffle(pool).slice(0, count || pool.length).map(d => d.id);
    flow.start(keys, { timed, filters });
  }
  const flow = Practice.create({
    view:'drill', type:'drill', name:'场景特训', key:d => d.id, question,
    breakdown(results) {
      return Object.entries(CAT_NAME).flatMap(([category, label]) => {
        const items = results.filter(d => d.cat === category);
        return items.length ? [`${label} ${items.filter(d => d.ok).length}/${items.length}`] : [];
      }).join('　');
    },
    repeat: (keys, timed, filters) => filters ? startSession(filters, timed) : flow.start(keys, { timed })
  });
  window.Drill = { question, renderHome, pause:flow.pause, resume:flow.resume };
})();
