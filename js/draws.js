/* =========================================================
 * draws.js — 听牌特训（outs 专项训练）
 * 程序随机生成手牌+公共牌场景，训练数补牌 → 算胜率 → 对比赔率三步心算
 * 题型：A 数补牌 / B 二四法则算胜率 / C 底池赔率决策
 * 计时：翻牌 30s、转牌 15s，超时按 0 分；剩余时间奖励少量分数
 * ========================================================= */
(function () {
  'use strict';

  const PC = window.PokerCore;
  const $ = sel => document.querySelector(sel);
  /* ---------- 题目生成 ---------- */
  const FLUSH_SUITS = ['s', 'h', 'd', 'c'];
  const r2c = (v, s) => PC.RANKS[v - 2] + s;

  // 目标 outs -> 构造一个翻牌场景
  function makeFlushScenario() {
    const s = FLUSH_SUITS[Math.floor(Math.random() * 4)];
    const ranks = PC.shuffle(PC.RANKS);
    // 手里 2 张同花
    const hole = [r2c(PC.RANK_VALUE[ranks[0]], s), r2c(PC.RANK_VALUE[ranks[1]], s)];
    // 牌面 2 张同花 + 1 张杂色
    const board = [r2c(PC.RANK_VALUE[ranks[2]], s), r2c(PC.RANK_VALUE[ranks[3]], s)];
    const oSuit = FLUSH_SUITS.find(x => x !== s);
    const k = 4;
    board.push(r2c(PC.RANK_VALUE[ranks[k]], oSuit));
    // 校准 outs（应=9，配合顺子面可能更多）
    const info = PC.countOuts(hole, board);
    return info && info.outs >= 4 ? { hole, board, turn: false, outs: info.outs, info } : null;
  }

  function makeStraightScenario(kind) {
    // kind: 'oesd'(8) | 'gutshot'(4)
    const s1 = 'sd'[Math.floor(Math.random() * 2)];
    const s2 = 'hc'[Math.floor(Math.random() * 2)];
    for (let tries = 0; tries < 40; tries++) {
      const lo = 2 + Math.floor(Math.random() * 8); // 底张 2~9
      if (kind === 'oesd') {
        // 手里 lo, lo+1；牌面 lo+2, lo+3 加一张无关牌
        const hole = [r2c(lo, s1), r2c(lo + 1, s2)];
        const b1 = r2c(lo + 2, 'hd'[Math.floor(Math.random() * 2)]);
        const b2 = r2c(lo + 3, 'cs'[Math.floor(Math.random() * 2)]);
        const junk = r2c(Math.min(14, lo + 9), 'cd'[Math.floor(Math.random() * 2)]);
        const board = [b1, b2, junk];
        if (new Set(hole.concat(board)).size !== 5) continue;
        const info = PC.countOuts(hole, board);
        if (info && info.straightOuts === 8 && info.flushOuts === 0) return { hole, board, turn: false, outs: info.outs, info };
      } else {
        // 手里 lo, lo+2；牌面 lo+1, lo+3 + junk → 卡 lo+? 中间张
        const hole = [r2c(lo, s1), r2c(lo + 2, s2)];
        const b1 = r2c(lo + 1, 'hd'[Math.floor(Math.random() * 2)]);
        const b2 = r2c(lo + 4, 'cs'[Math.floor(Math.random() * 2)]);
        const junk = r2c(Math.min(14, lo + 10), 'cd'[Math.floor(Math.random() * 2)]);
        const board = [b1, b2, junk];
        if (new Set(hole.concat(board)).size !== 5) continue;
        const info = PC.countOuts(hole, board);
        if (info && info.straightOuts === 4 && info.flushOuts === 0) return { hole, board, turn: false, outs: info.outs, info };
      }
    }
    return null;
  }

  function makeComboScenario() {
    // 花顺双抽：同花连张 + 牌面同花连牌
    const s = FLUSH_SUITS[Math.floor(Math.random() * 4)];
    for (let tries = 0; tries < 40; tries++) {
      const lo = 4 + Math.floor(Math.random() * 6); // 4~9
      const hole = [r2c(lo, s), r2c(lo + 1, s)];
      const board = [r2c(lo + 2, s), r2c(lo + 3, s), r2c(Math.min(14, lo + 9), 'cd'[Math.floor(Math.random() * 2)])];
      if (new Set(hole.concat(board)).size !== 5) continue;
      const info = PC.countOuts(hole, board);
      if (info && info.outs >= 12) return { hole, board, turn: false, outs: info.outs, info };
    }
    return null;
  }

  // 场景池：30% 听花 / 25% OESD / 20% 卡顺 / 15% 花顺双抽 / 10% 随机兜底
  function genScenario() {
    const turn = Math.random() < 0.35;
    const roll = Math.random();
    let sc = null;
    if (roll < 0.30) sc = makeFlushScenario();
    else if (roll < 0.55) sc = makeStraightScenario('oesd');
    else if (roll < 0.75) sc = makeStraightScenario('gutshot');
    else if (roll < 0.90) sc = makeComboScenario();
    if (!sc) {
      // 兜底：随机发到有听牌为止
      let guard = 0;
      do {
        const deck = PC.shuffle(PC.newDeck());
        const hole = [deck.pop(), deck.pop()];
        const board = [deck.pop(), deck.pop(), deck.pop()];
        const info = PC.countOuts(hole, board);
        if (info && info.outs >= 4 && info.outs <= 15) sc = { hole, board, turn: false, outs: info.outs, info };
      } while (!sc && guard++ < 60);
    }
    if (!sc) sc = makeFlushScenario(); // 最后兜底
    // 转成转牌圈：加一张后，仍有可练习的听牌则接受
    if (turn && sc) {
      const used = new Set(sc.hole.concat(sc.board));
      const rest = PC.newDeck().filter(c => !used.has(c));
      for (const c of PC.shuffle(rest)) {
        const nb = sc.board.concat([c]);
        const info = PC.countOuts(sc.hole, nb);
        if (info && info.outs >= 4 && info.outs <= 15) {
          sc = { hole: sc.hole, board: nb, turn: true, outs: info.outs, info };
          break;
        }
      }
    }
    return sc;
  }

  const titles = { outs:'数补牌', rule:'二四法则', odds:'底池赔率' };
  const hints = {
    outs:'分别数能成花、成顺的牌。既能成花又能成顺的只算一次。',
    rule:'还看两张牌时，每张补牌约算 4%。只看一张时，每张约算 2%。',
    odds:'跟注门槛等于跟注额除以跟注后的总底池。对手的下注和你的跟注都要计入。'
  };

  function alternatives(answer, step, max) {
    const plausible = [1,-1,2,-2,3,-3].map(i => answer+i*step).filter(n => n>0 && n<=max);
    return [answer, ...PC.shuffle(plausible).slice(0,3)];
  }

  // 只保存能重建这一题的牌、类型、下注条件和选项值，不序列化题解函数。
  function generate() {
    const roll = Math.random();
    const { hole, board, turn, outs } = genScenario();
    const per = turn ? 2 : 4;
    const estimate = outs * per;
    if (roll < .4) return { type:'outs', hole, board, values:alternatives(outs,2,20) };
    if (roll < .7) return { type:'rule', hole, board, values:alternatives(estimate,2*per,80) };
    const prices = [];
    for (const pot of [10,20,30,40]) {
      for (const bet of [3,5,8,10,15,20,30]) {
        const need = bet / (pot + 2*bet);
        if (Math.abs(need - estimate / 100) >= .06) prices.push({ pot, bet });
      }
    }
    return { type:'odds', hole, board, values:[true,false], ...prices[Math.floor(Math.random() * prices.length)] };
  }

  function key({ type, hole, board, values, pot, bet }) {
    return { type, hole, board, values, pot, bet };
  }

  function question(input) {
    if (!input) return null;
    const { type, hole, board, values, pot, bet } = input;
    if (!Object.hasOwn(titles,type) || !Array.isArray(hole) || hole.length !== 2 ||
        !Array.isArray(board) || ![3,4].includes(board.length) ||
        !hole.concat(board).every(c => PC.newDeck().includes(c)) ||
        new Set(hole.concat(board)).size !== hole.length + board.length ||
        !Array.isArray(values) || new Set(values).size !== values.length) return null;
    const isOdds = type === 'odds';
    if (isOdds && (![pot,bet].every(n => Number.isFinite(n) && n > 0) ||
      ![true,false].every(v => values.includes(v)) || values.length !== 2)) return null;
    if (!isOdds && (values.length !== 4 || !values.every(Number.isFinite))) return null;
    const { outs, improveOuts, parts } = PC.countOuts(hole, board);
    if (!outs) return null;
    const turn = board.length === 4;
    const per = turn ? 2 : 4;
    const estimate = outs * per;
    const topic = titles[type] + ' · ' + (turn ? '转牌圈' : '翻牌圈');
    const table = { hole, board, street:turn ? '转牌圈' : '翻牌圈' };
    let title, description, answer, label;
    const theory = [`${parts.join('，')}。去重后共 ${outs} 张补牌。`];
    if (type === 'outs') {
      title = '能成花或成顺的补牌有几张？';
      description = '只数下一张就能成花或成顺的牌，抽对补强单独算。';
      if (improveOuts) theory.push(`另有 ${improveOuts} 张对子等补强牌，不计入这道题。`);
      answer = outs;
      label = n => `${n} 张`;
    } else {
      theory.push(`按二四法则粗估，${outs} × ${per}% = ${estimate}%。${!turn && outs > 10 ? '补牌多时这个估算偏高。' : ''}`);
      if (type === 'rule') {
        title = '用二四法则，估计命中概率？';
        description = `共 ${outs} 张补牌，到河牌还能看 ${turn ? 1 : 2} 张牌。`;
        answer = estimate;
        label = n => `约 ${n}%`;
      } else {
        const finalPot = pot + 2 * bet;
        const need = bet / finalPot;
        title = `还需跟 ${bet} BB，赔率够吗？`;
        description = `原底池 ${pot} BB，对手下注 ${bet} BB。假设跟注后无额外投入和抽水，只靠补牌取胜，用二四法则估算到河牌。`;
        table.pot = pot + bet;
        answer = estimate / 100 >= need;
        label = call => call ? `跟注 ${bet} BB` : '弃牌';
        theory.push(`跟注后共 ${finalPot} BB，所需胜率 ${bet} ÷ ${finalPot} ≈ ${(need*100).toFixed(1)}%。在本题假设下，粗估命中率${answer ? '达到' : '低于'}门槛。`);
      }
      theory.push('实战命中补牌后仍可能被反超，未命中也可能摊牌领先。');
    }
    if (!values.includes(answer)) return null;
    return {
      title, description, topic, table, limit:turn ? 15 : 30, hint:hints[type], theory, lib:'gto',
      options: values.map(value => ({ value, label:label(value), score:value === answer ? 100 : 0 })),
      detail: { ...key(input), title:titles[type], street:turn ? 'turn' : 'flop', outs, answer },
      selection: chosen => ({ input:chosen?.value ?? null })
    };
  }

  function renderHome(options) {
    if (flow.restore(options)) return;
    $('#draws-home').innerHTML = `<div class="panel">
      <h2>听牌特训</h2>
      <p class="sub">随机练习数补牌、二四法则和底池赔率。可选择限时，翻牌圈 30 秒，转牌圈 15 秒。限时答对得 85 分，另有最多 15 分速度奖励，超时计 0 分。</p>
      <div class="quiz-stats">${Practice.stats('draw')}</div>
      <div class="filters">
        <div class="filter-group"><label for="draws-count">本组题数</label>
          <select id="draws-count"><option value="3">3 题</option><option value="5">5 题</option>
            <option value="10" selected>10 题</option><option value="20">20 题</option></select></div>
        ${Practice.timing('draws','翻牌 30 秒 / 转牌 15 秒')}
        <button class="btn primary" id="draws-start">开始特训</button>
      </div>
      <div class="lib-tip"><b>二四法则</b>
        <p>到河牌还看两张牌时，补牌数乘 4% 粗估命中率。只剩一张牌就乘 2%。补牌较多时误差会增大。</p>
      </div>
    </div>`;
    $('#draws-start').onclick = () => startSession(Number($('#draws-count').value), $('#draws-timed').value === 'on');
  }

  function startSession(count, timed) {
    flow.start(Array.from({ length:count }, generate), { timed });
  }
  const flow = Practice.create({
    view:'draws', type:'draw', name:'听牌特训', key, question,
    repeat: (keys, timed) => startSession(keys.length, timed)
  });
  window.Draws = { renderHome, pause:flow.pause, resume:flow.resume };
})();
