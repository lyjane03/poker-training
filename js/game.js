/* =========================================================
 * game.js — 自由练习模式（多人桌版）
 * 6-max 实战桌：玩家 + 5 个 AI，庄家逐手轮换，翻牌前/翻牌/转牌/河牌完整下注轮
 * - 位置环：BTN / SB / BB / UTG / MP / CO
 * - 多人底池与边池计算（多人全下时按投入分层）
 * - 每手结束后逐条点评玩家决策，并公开所有摊牌手牌
 * ========================================================= */
(function () {
  'use strict';

  const PC = window.PokerCore;
  const $ = sel => document.querySelector(sel);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const STREETS = ['preflop', 'flop', 'turn', 'river'];
  const STREET_CN = { preflop: '翻牌前', flop: '翻牌圈', turn: '转牌圈', river: '河牌圈' };
  const strategy = window.GameStrategy;
  const AI_NAMES = ['AI·北', 'AI·东', 'AI·南', 'AI·西', 'AI·中'];

  const SEAT_COUNT = 6;              // 6-max
  const START_STACK = 100;           // 每手重置 100BB
  const SB_AMOUNT = 0.5;
  const BB_AMOUNT = 1;
  const SIZE_PRESETS = [0.5, 0.66, 1, 1.5];
  // 快照 v1 的固定编码，不受未来牌风概率或展示名称变化影响。
  const SNAP_POSITIONS = ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'];
  const SNAP_STYLES = ['standard', 'tight', 'loose', 'station'];
  const SNAP_ACTIONS = ['blind', 'fold', 'check', 'call', 'raise'];
  const SNAP_FOLDED = 1, SNAP_ALL_IN = 2, SNAP_PENDING = 4;

  let state = null;

  function newState(handsTarget) {
    return {
      sessionId:window.Evidence.newSession(), marks:new Set(),
      handsTarget, handsPlayed: 0, lineup: strategy.newLineup(),
      results: [],            // 每手结算
      log: [],                // 跨手滚动日志（HTML）
      handOver: true, busy: false
    };
  }

  /* ================= 首页 ================= */
  function renderHome() {
    if (state) { resume(); return; }
    const s = window.Store.stats();
    $('#game-home').innerHTML = `
      <div class="club-welcome">
        <div>
          <div class="club-eyebrow">六人桌 · 无时限</div>
          <h2>和五位对手打几手</h2>
          <p>观察他们的牌风、位置和下注。拿不准时，收藏这次决定，结束后回到当时的牌桌重新选。</p>
          <p>每手从 100 BB 开始，庄家逐手轮换。小盲 0.5 BB，大盲 1 BB。</p>
        </div>
        <div class="play-pair" aria-hidden="true">${window.TableView.card('As')}${window.TableView.card('Qh')}</div>
      </div>
      <div class="play-setup">
        <label for="game-hands">本场手数</label>
        <select id="game-hands">
          <option value="3">3 手</option>
          <option value="5">5 手</option>
          <option value="10">10 手</option>
        </select>
        <button class="gold-btn" id="game-start">开始对局 →</button>
        <p>${s.gameCount ? `已完成 ${s.gameCount} 场 · 平均操作评分 ${s.gameAvg} 分` : '每手结束后可看亮牌、行动日志和逐街点评。'}</p>
      </div>`;
    $('#game-start').addEventListener('click', () => {
      startMatch(Number($('#game-hands').value));
    });
  }

  function pause() {
    if (!state) return;
    state.paused = true;
    clearTimeout(state.timer);
    state.busy = false;
  }

  function resume() {
    if (!state?.paused) return;
    state.paused = false;
    maybeAiAct();
  }

  /* ================= 对局控制 ================= */
  function startMatch(hands) {
    state = newState(hands);
    $('#game-home').classList.add('hidden');
    $('#game-table').classList.remove('hidden');
    startHand();
  }

  function startHand() {
    state.handsPlayed++;
    Object.assign(state, {
      deck: PC.shuffle(PC.newDeck()),
      board: [],
      street: 'preflop',
      handLog: [],
      heroActions: [], actionHistory: [], keyDecision: null, hints:new Set(),
      handOver: false, busy: false,
      dealtIdx: null
    });

    // —— 构建 6 人座位 ——
    // seats[0] 恒为玩家（hero），其余为 AI
    state.seats = [];
    for (let i = 0; i < SEAT_COUNT; i++) {
      const isHero = i === 0;
      state.seats.push({
        idx: i,
        name: isHero ? '你' : AI_NAMES[(i - 1) % AI_NAMES.length],
        isHero,
        style: isHero ? null : state.lineup[i - 1],
        stack: START_STACK,
        invested: 0,        // 本手总投入（用于盈亏与边池）
        bet: 0,             // 本街已下注额
        folded: false,
        allIn: false,
        hole: null,
        lastAction: ''      // 本街上一次动作（展示用）
      });
    }

    // 庄家位置逐手轮换（第 1 手按钮在玩家身上）
    state.dealerIdx = (state.handsPlayed - 1) % SEAT_COUNT;

    // 发牌：从按钮下家开始顺时针发两张
    const order = [];
    for (let k = 1; k <= SEAT_COUNT; k++) order.push((state.dealerIdx + k) % SEAT_COUNT);
    for (let r = 0; r < 2; r++) {
      for (const si of order) state.seats[si].hole = state.seats[si].hole || [];
      for (const si of order) state.seats[si].hole.push(state.deck.pop());
    }

    // —— 盲注 ——
    const sbIdx = nextActiveSeat(state.dealerIdx, false); // 庄家下家出小盲
    const bbIdx = nextActiveSeat(sbIdx, false);
    state.sbIdx = sbIdx;
    state.bbIdx = bbIdx;
    postBet(sbIdx, SB_AMOUNT, '小盲');
    postBet(bbIdx, BB_AMOUNT, '大盲');

    // 翻牌前 UTG 先行动（大盲下家）
    state.toAct = null; // 稍后由 needAct 推出
    // 行动轮状态：needAct = 本街尚需表态的可行动座位
    state.needAct = new Set(state.seats.filter(s => !s.folded && !s.allIn && s.stack > 0).map(s => s.idx));
    state.toAct = nextInNeedAct(bbIdx);

    const heroPos = positionName(0);
    log(`—— 第 ${state.handsPlayed} 手 —— 你在 ${heroPos}，手牌 ${state.seats[0].hole.join(' ')}（${PC.handNotation(state.seats[0].hole)}）`, true);
    render();
    maybeAiAct();
  }

  /* ---------- 座位/位置工具 ---------- */
  function nextActiveSeat(fromIdx, includeFrom) {
    // 从 fromIdx（可选含自身）开始顺时针找第一个未弃牌且未全下的座位
    let i = fromIdx;
    if (!includeFrom) i = (i + 1) % SEAT_COUNT;
    for (let k = 0; k < SEAT_COUNT; k++) {
      const idx = (i + k) % SEAT_COUNT;
      const s = state.seats[idx];
      if (!s.folded && !s.allIn && s.stack > 0) return idx;
    }
    return -1;
  }

  // needAct 集合中，fromIdx 顺时针之后第一个待行动座位
  function nextInNeedAct(fromIdx) {
    for (let k = 1; k <= SEAT_COUNT; k++) {
      const idx = (fromIdx + k) % SEAT_COUNT;
      if (state.needAct && state.needAct.has(idx)) return idx;
    }
    return -1;
  }

  function activePlayers() {
    return state.seats.filter(s => !s.folded);
  }

  // 位置名称（相对按钮）
  function positionName(seatIdx) {
    const rel = (seatIdx - state.dealerIdx + SEAT_COUNT) % SEAT_COUNT;
    const names = ['BTN（按钮）', 'SB（小盲）', 'BB（大盲）', 'UTG（枪口）', 'MP（中位）', 'CO（关煞）'];
    return names[rel] || `座位${rel}`;
  }

  function shortPos(seatIdx) {
    const rel = (seatIdx - state.dealerIdx + SEAT_COUNT) % SEAT_COUNT;
    return SNAP_POSITIONS[rel] || `S${rel}`;
  }

  /* ---------- 下注/记分 ---------- */
  function postBet(idx, amount, label) {
    const s = state.seats[idx];
    const pay = Math.min(amount, s.stack);
    s.stack -= pay;
    s.invested += pay;
    s.bet += pay;
    if (pay > 0 && s.stack === 0) s.allIn = true;
    if (label) s.lastAction = label;
    return pay;
  }

  function currentMaxBet() {
    return Math.max(...state.seats.map(s => s.bet));
  }

  function toCallOf(idx) {
    return Math.max(0, currentMaxBet() - state.seats[idx].bet);
  }

  // 同一份行动条件供牌桌与行动前快照使用。保留现有产品的下注额度规则，
  // 但不再向后手不足的玩家提供无法提交的加注，也不把待补差额当作实际全下跟注成本。
  function heroChoices() {
    const hero = state.seats[0];
    const toCall = toCallOf(0);
    const callCost = Math.min(toCall, hero.stack);
    const canRaise = hero.stack > toCall;
    return {
      callCost,
      legal: {
        actions: toCall > 0 ? ['call', ...(canRaise ? ['raise'] : []), 'fold'] : ['check', ...(canRaise ? ['raise'] : [])],
        raise: canRaise ? {
          minExclusive: toCall,
          max: hero.stack,
          suggested: Math.min(hero.stack, suggestRaise()),
          presets: SIZE_PRESETS.map(ratio => Math.min(hero.stack, Math.max(toCall + Math.round(potTotal() * ratio), toCall + 1)))
        } : null
      }
    };
  }

  // 所有字段都是行动时已知的事实；只复制玩家自己的底牌，不引用牌堆、对手底牌或结算信息。
  // 座位、行动按固定元组保存，避免在每个决策重复写入长字段名；读取统一走 decisionContext。
  function decisionSnapshot(choices) {
    return {
      v: 1,
      hole: state.seats[0].hole.slice(),
      dealer: state.dealerIdx,
      seats: state.seats.map(s => [s.style ? SNAP_STYLES.indexOf(s.style) : null, s.stack, s.bet, s.invested,
        (s.folded ? SNAP_FOLDED : 0) | (s.allIn ? SNAP_ALL_IN : 0) | (state.needAct.has(s.idx) ? SNAP_PENDING : 0)]),
      history: [
        [0, state.sbIdx, 0, SB_AMOUNT],
        [0, state.bbIdx, 0, BB_AMOUNT],
        ...state.actionHistory.map(a => [STREETS.indexOf(a.street), a.idx, SNAP_ACTIONS.indexOf(a.type), a.total])
      ],
      ...choices
    };
  }

  // 供后续点评/重答使用，旧格式没有完整快照时返回 null，而不从结局推造。
  // 返回的对象不含原选（type/amount/paid/total）或后续信息，也不会修改保存的数组。
  function decisionContext(action) {
    const s = action && action.snapshot;
    const streetIdx = action ? STREETS.indexOf(action.street) : -1;
    if (!s || s.v !== 1 || !Array.isArray(s.hole) || s.hole.length !== 2 ||
        !Number.isInteger(s.dealer) || s.dealer < 0 || s.dealer >= SEAT_COUNT ||
        !Array.isArray(s.seats) || s.seats.length !== SEAT_COUNT ||
        !s.seats.every(seat => Array.isArray(seat) && seat.length === 5 &&
          (seat[0] === null || (Number.isInteger(seat[0]) && SNAP_STYLES[seat[0]])) &&
          seat.slice(1, 4).every(Number.isFinite) && Number.isInteger(seat[4]) && seat[4] >= 0 && seat[4] <= 7) ||
        !Array.isArray(s.history) || !s.legal || !Array.isArray(s.legal.actions) ||
        !s.legal.actions.length || !s.legal.actions.every(type => ['call', 'fold', 'check', 'raise'].includes(type)) ||
        !s.history.every(a => Array.isArray(a) && a.length === 4 && Number.isInteger(a[0]) && a[0] >= 0 && a[0] <= streetIdx &&
          Number.isInteger(a[1]) && a[1] >= 0 && a[1] < SEAT_COUNT && Number.isInteger(a[2]) && SNAP_ACTIONS[a[2]] && Number.isFinite(a[3])) ||
        !Number.isFinite(s.callCost) || !Number.isFinite(action.pot) || !Number.isFinite(action.toCall) ||
        !Array.isArray(action.board) || action.board.length !== [0, 3, 4, 5][streetIdx]) return null;
    const seats = s.seats.map(([styleIdx, stack, bet, invested, status], idx) => {
      const style = styleIdx == null ? null : SNAP_STYLES[styleIdx];
      return {
        idx, position: SNAP_POSITIONS[(idx - s.dealer + SEAT_COUNT) % SEAT_COUNT], name: idx === 0 ? '你' : AI_NAMES[idx - 1], style,
        styleName: style && strategy.profiles[style] ? strategy.profiles[style].name : null,
        stack, bet, invested, folded: !!(status & SNAP_FOLDED), allIn: !!(status & SNAP_ALL_IN), pending: !!(status & SNAP_PENDING)
      };
    });
    const raise = s.legal.raise;
    if (s.legal.actions.includes('raise') !== !!raise) return null;
    if (raise && (!Array.isArray(raise.presets) || raise.presets.length !== SIZE_PRESETS.length ||
      !raise.presets.every(Number.isFinite) || ![raise.minExclusive, raise.max, raise.suggested].every(Number.isFinite))) return null;
    return {
      street: action.street, board: action.board.slice(), hole: s.hole.slice(),
      position: seats[0].position, stack: seats[0].stack, bet: seats[0].bet, invested: seats[0].invested,
      pot: action.pot, toCall: action.toCall, callCost: s.callCost,
      seats, pending: seats.filter(s => s.pending).map(s => s.idx),
      history: s.history.map(([street, idx, type, total]) => ({ street: STREETS[street], idx, position: seats[idx].position, type: SNAP_ACTIONS[type], total })),
      legal: { actions: s.legal.actions.slice(), raise: raise ? { ...raise, presets: raise.presets.slice() } : null }
    };
  }

  function log(msg, hl) {
    state.log.push(hl ? `<div class="hl">${esc(msg)}</div>` : `<div>${esc(msg)}</div>`);
    state.handLog.push(msg);
  }

  function logMeta(msg, hl) {
    state.log.push(hl ? `<div class="hl">${esc(msg)}</div>` : `<div>${esc(msg)}</div>`);
  }

  /* ================= 行动 ================= */
  function doAction(idx, type, amount) {
    const s = state.seats[idx];
    const toCall = toCallOf(idx);
    const name = s.isHero ? '你' : s.name;
    const pos = shortPos(idx);

    if (s.isHero) recordHeroAction(type, amount, toCall, heroChoices());

    if (type === 'fold') {
      s.folded = true;
      s.lastAction = '弃牌';
      log(`${name}（${pos}）弃牌`);
    } else if (type === 'check') {
      s.lastAction = '过牌';
      log(`${name}（${pos}）过牌`);
    } else if (type === 'call') {
      const pay = postBet(idx, toCall);
      s.lastAction = `跟注 ${fmt(pay)}`;
      log(`${name}（${pos}）跟注 ${fmt(pay)}BB${s.allIn ? '（全下）' : ''}`);
    } else if (type === 'raise') {
      // amount = 本街追加投入总额（含跟注部分）
      postBet(idx, amount);
      const label = state.street === 'preflop' || toCall > 0 ? '加注到' : '下注';
      s.lastAction = `${label} ${fmt(s.bet)}`;
      log(`${name}（${pos}）${s.lastAction}BB${s.allIn ? '（全下）' : ''}`);
    }

    state.actionHistory.push({ street: state.street, idx, position: pos, type, total: s.bet });

    // —— 行动轮闭合判定（needAct 集合方案）——
    // 任何人行动完毕即从 needAct 移除；加注/下注（含全下加注）则重新要求其他所有可行动者表态。
    state.needAct.delete(idx);
    if (type === 'raise') {
      state.seats.forEach(x => {
        if (x.idx !== idx && !x.folded && !x.allIn && x.stack > 0) state.needAct.add(x.idx);
      });
    }

    if (activePlayers().length === 1) { settle(); return; }
    if (state.needAct.size === 0) { advanceStreet(); return; }

    const next = nextInNeedAct(idx);
    if (next === -1) { advanceStreet(); return; }
    state.toAct = next;

    render();
    maybeAiAct();
  }

  function advanceStreet() {
    // 重置本街状态
    state.seats.forEach(s => { s.bet = 0; s.lastAction = ''; });

    const i = STREETS.indexOf(state.street);
    if (i >= 3) { settle(); return; }
    state.street = STREETS[i + 1];

    // 发公共牌
    const n = state.street === 'flop' ? 3 : 1;
    state.dealtIdx = [];
    for (let k = 0; k < n; k++) {
      state.board.push(state.deck.pop());
      state.dealtIdx.push(state.board.length - 1);
    }
    log(`【${STREET_CN[state.street]}】公共牌：${state.board.join(' ')}`);

    // 翻牌后从庄家下家开始，按位置顺序第一个待行动者
    state.needAct = new Set(state.seats.filter(s => !s.folded && !s.allIn && s.stack > 0).map(s => s.idx));
    state.toAct = nextInNeedAct(state.dealerIdx);
    if (state.toAct === -1) { advanceStreet(); return; } // 无人可行动（全下），连发到结算

    render();
    maybeAiAct();
  }

  /* ================= AI 决策 ================= */
  function maybeAiAct() {
    if (!state || state.handOver) return;
    const seat = state.seats[state.toAct];
    if (!seat || seat.isHero || seat.folded || seat.allIn) return;
    state.busy = true;
    render();
    state.timer = setTimeout(() => {
      if (!state || state.paused || state.handOver) return;
      state.busy = false;
      const [type, amount] = aiDecide(state.toAct);
      doAction(state.toAct, type, amount);
    }, 550);
  }

  function aiDecide(idx) {
    const s = state.seats[idx];
    const toCall = toCallOf(idx);
    const others = activePlayers().filter(other => other.idx !== idx);
    const actingOthers = others.filter(other => !other.allIn);
    const order = i => (i - state.dealerIdx + SEAT_COUNT - 1) % SEAT_COUNT;
    let inPosition = actingOthers.every(other => order(idx) > order(other.idx));

    let highBet = state.street === 'preflop' ? BB_AMOUNT : 0;
    let minRaise = BB_AMOUNT;
    let actedAt = null;
    for (const a of state.actionHistory) {
      if (a.street !== state.street) continue;
      if (a.idx === idx) actedAt = a.total;
      if (a.type === 'raise') {
        minRaise = Math.max(minRaise, a.total - highBet);
        highBet = a.total;
        if (state.street === 'preflop') inPosition = order(idx) > order(a.idx);
      }
    }
    // 只暴露自己的牌，最多投入到仍有人可以匹配的金额。
    const cover = Math.max(...others.map(other => other.bet + other.stack));
    return strategy.decide({
      idx, position: shortPos(idx), inPosition, style: s.style, hole: s.hole,
      board: state.board, street: state.street, previousStreet: STREETS[STREETS.indexOf(state.street) - 1],
      history: state.actionHistory, players: others.length + 1, pot: potTotal(),
      bet: s.bet, stack: s.stack, toCall, minRaise, maxPay: Math.min(s.stack, Math.max(0, cover - s.bet)),
      canRaise: actingOthers.length > 0 && (actedAt === null || highBet - actedAt >= minRaise)
    });
  }

  /* ================= 结算（含边池） ================= */
  function settle() {
    state.handOver = true;

    const contenders = activePlayers();
    const sidePots = PC.buildSidePots(state.seats);

    // —— 分配底池 ——
    const awards = new Map(); // seatIdx -> 赢得金额
    const handRanks = new Map(); // seatIdx -> evaluate7 结果（用于展示）
    contenders.forEach(s => {
      if (state.board.length >= 3) {
        handRanks.set(s.idx, PC.evaluate7(s.hole.concat(state.board)));
      }
    });

    const resultParts = [];
    for (const pot of sidePots) {
      const eligible = pot.eligible.map(i => state.seats[i]);
      if (eligible.length === 1) {
        // 只有一人 eligible（其他人都弃牌或投入更少），直接赢得
        const winner = eligible[0];
        awards.set(winner.idx, (awards.get(winner.idx) || 0) + pot.amount);
        resultParts.push(contenders.length === 1
          ? `${winner.name} 赢得底池`
          : `${winner.name} 分得 ${fmt(pot.amount)}BB`);
        continue;
      }
      // 比大小
      let bestScore = null, winners = [];
      for (const s of eligible) {
        const ev = PC.evaluate7(s.hole.concat(state.board));
        handRanks.set(s.idx, ev);
        const score = [ev.category, ...ev.tiebreak];
        if (!bestScore || compareScoreArr(score, bestScore) > 0) {
          bestScore = score; winners = [s.idx];
        } else if (compareScoreArr(score, bestScore) === 0) {
          winners.push(s.idx);
        }
      }
      const share = pot.amount / winners.length;
      winners.forEach(i => awards.set(i, (awards.get(i) || 0) + share));
      const names = winners.map(i => state.seats[i].isHero ? '你' : state.seats[i].name).join('、');
      const hr = handRanks.get(winners[0]);
      resultParts.push(`${names} 以 ${hr ? hr.categoryName : '—'} 赢得 ${fmt(pot.amount)}BB`);
    }

    // 发还筹码
    state.seats.forEach((s, i) => {
      const win = awards.get(i) || 0;
      s.stack += win;
    });

    const hero = state.seats[0];
    const heroDelta = (awards.get(0) || 0) - hero.invested;
    const resultText = (hero.folded ? '你弃牌，' : '') + resultParts.join('；');

    const settleMsg = `🏁 ${resultText}（本手盈亏 ${heroDelta >= 0 ? '+' : ''}${fmt(heroDelta)}BB）`;
    logMeta(settleMsg, true);
    state.handLog.push(settleMsg);

    // 公开所有未弃牌手牌
    state.reveal = {};
    state.seats.forEach((s, i) => {
      if (!s.folded && s.hole) {
        state.reveal[i] = {
          hole: s.hole.slice(),
          notation: PC.handNotation(s.hole),
          categoryName: handRanks.get(i) ? handRanks.get(i).categoryName : null
        };
      }
    });

    finishHand(resultText, heroDelta);
  }

  function compareScoreArr(a, b) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }

  /* ================= 玩家决策点评 ================= */
  function recordHeroAction(type, amount, toCall, choices) {
    const hero = state.seats[0];
    const paid = type === 'call' ? choices.callCost : type === 'raise' ? Math.min(amount, hero.stack) : 0;
    const current = state.actionHistory.filter(a => a.street === state.street);
    const bettor = current.filter(a => a.type === 'raise').at(-1);
    if (bettor && bettor.idx !== 0 && toCall > 0) {
      const price = Math.min(toCall, state.seats[0].stack);
      const odds = Math.round(price / (potTotal() + price) * 100);
      const priority = odds + 5 * STREETS.indexOf(state.street);
      if (!state.keyDecision || priority > state.keyDecision.priority) {
        const seat = state.seats[bettor.idx];
        const previous = STREETS[STREETS.indexOf(state.street) - 1];
        const previousBettor = state.actionHistory.filter(a => a.street === previous && a.type === 'raise').at(-1);
        const again = previousBettor && previousBettor.idx === bettor.idx ? '，上一街最后一次主动下注也来自他' : '';
        const calls = current.slice(current.indexOf(bettor) + 1).filter(a => a.type === 'call').length;
        const callers = calls ? `，已有 ${calls} 人跟注` : '';
        const raised = state.street === 'preflop' || current.some(a => a.type === 'raise' && a !== bettor);
        const clue = `行动前的线索：${seat.name}（${bettor.position}，${strategy.profiles[seat.style].name}）` +
          `本街${raised ? '加注到' : '下注'} ${fmt(bettor.total)}BB${again}${callers}。跟注 ${fmt(price)}BB 需要约 ${odds}% 胜率。`;
        state.keyDecision = { index: state.heroActions.length, priority, clue };
      }
    }
    state.heroActions.push({
      street: state.street,
      board: state.board.slice(),
      type, amount,
      toCall,
      pot: potTotal(),
      paid,
      total: hero.bet + paid,
      snapshot: decisionSnapshot(choices)
    });
  }

  // 只有缺少行动快照时才采用旧启发式。旧存档直接显示已保存的点评，绝不从结局恢复快照。
  function legacyReviewAction(a) {
    const hero = state.seats[0];
    const tier = PC.holeTier(hero.hole);
    const heroPos = positionName(0);
    const notation = PC.handNotation(hero.hole);
    const inPosition = (0 - state.dealerIdx + SEAT_COUNT) % SEAT_COUNT === 0; // 按钮

    if (a.street === 'preflop') {
      if (a.type === 'fold') {
        if (tier === 'weak') return { grade: 'good', title: '翻牌前弃掉弱牌', body: `${notation} 属于低质量起手牌，纪律性弃牌正确。`, theory: { name: '起手牌选择：翻牌前纪律是新手盈利的第一来源', cat: 'starting' } };
        if (tier === 'playable') return { grade: 'mixed', title: '弃掉可玩牌', body: `${notation} 有一定可玩性，合适价格下可以游戏；弃牌偏保守但不算大错。`, theory: { name: '起手牌选择：可玩牌需结合位置与价格决策', cat: 'starting' } };
        return { grade: 'bad', title: '弃掉强起手牌', body: `${notation} 是强牌，翻牌前弃牌放弃了大量正期望。`, theory: { name: '起手牌选择：强牌必须主动游戏', cat: 'starting' } };
      }
      if (a.type === 'call') {
        if (tier === 'premium' || tier === 'strong') return { grade: 'mixed', title: '强牌仅跟注', body: `${notation} 通常应该加注建立底池并掌握主动权，平跟会稀释权益、被动挨打。`, theory: { name: '翻牌前策略：强牌加注，慎防慢打陷阱', cat: 'starting' } };
        if (tier === 'playable') return { grade: 'good', title: '合理价格跟注可玩牌', body: `${notation} 以可接受成本看翻牌，隐含赔率合适（${heroPos}）。`, theory: { name: '隐含赔率与 Set Mining / 投机牌原理', cat: 'gto' } };
        return { grade: 'bad', title: '弱牌跟注', body: `${notation} 质量过低，跟注等于长期送筹码——这是典型的「跟注站」漏洞。`, theory: { name: '起手牌选择：弱牌跟注长期必亏', cat: 'starting' } };
      }
      if (a.type === 'raise') {
        if (tier === 'premium') return { grade: 'good', title: '强牌加注', body: `${notation} 加注是标准打法：建立底池、收窄范围、获取主动权。`, theory: { name: '翻牌前策略：价值加注', cat: 'starting' } };
        if (tier === 'strong' || tier === 'playable') return { grade: 'good', title: '合理加注', body: `${notation} 在${heroPos}加注可接受，兼具价值与偷盲权益。`, theory: { name: '位置策略：后位可加宽加注范围', cat: 'position' } };
        return { grade: 'mixed', title: '弱牌加注（诈唬线）', body: `${notation} 加注属于诈唬，多人桌中频率应更低，遭遇反击应果断放弃。`, theory: { name: 'GTO 基础：诈唬需要频率控制与阻断牌意识', cat: 'gto' } };
      }
      if (a.type === 'check') {
        return { grade: 'good', title: '免费过牌', body: '已投入盲注，零成本看翻牌总是正确。', theory: { name: '权益实现：免费牌原则', cat: 'gto' } };
      }
    }

    // —— 翻牌后 ——
    const made = PC.evaluate7(hero.hole.concat(a.board));
    const cat = made.category;
    const strongMade = cat >= 2, onePair = cat === 1;

    // 相对牌力与尺度上下文
    const boardVals = a.board.map(c => PC.cardValue(c)).sort((x, y) => y - x);
    const topBoard = boardVals[0];
    const secondBoard = boardVals[1] || 0;
    const pairRank = onePair ? made.tiebreak[0] : 0; // 一对的点数
    const underpair = onePair && hero.hole[0][0] === hero.hole[1][0] && pairRank < topBoard; // 口袋对未中三条（暗低对）
    const weakPair = onePair && pairRank < secondBoard;      // 对子点数低于公共牌第二大点
    const topPairPlus = onePair && pairRank >= topBoard;     // 顶对及以上

    const outsInfo = a.board.length >= 3 ? PC.countOuts(hero.hole, a.board) : null;
    const outs = outsInfo ? outsInfo.outs : 0;
    const hasDraw = outs >= 8;                               // 强听牌（花顺双抽/OESD/听花）
    const weakDraw = outs >= 4 && outs < 8;                  // 卡顺等弱听

    // 面对的下注尺度（a.toCall 为跟注额，a.pot 为动作时底池）
    const betSize = a.toCall > 0 && a.pot > 0 ? a.toCall / a.pot : 0;
    const bigBet = betSize > 0.35, smallBet = betSize <= 0.18;
    const boardTxt = a.board.map(c => c[0]).join('-');

    if (a.type === 'fold') {
      if (strongMade) return { grade: 'bad', title: '弃掉强成牌', body: `${made.categoryName} 在该牌面很强，面对下注弃牌放弃了大量权益。`, theory: { name: 'MDF（最小防守频率）：强牌面对任何尺度都应继续', cat: 'gto' } };
      if (onePair && !underpair && !weakPair) return { grade: 'mixed', title: '弃掉中对以上牌力', body: `${made.categoryName}（${pairRank === topBoard ? '顶对' : '中对'}）面对${bigBet ? '大' : '中小'}尺度可以适度弃牌，但频率过高会被持续下注系统性剥削。`, theory: { name: 'MDF：不能让对手用任意两张牌获利', cat: 'gto' } };
      if (underpair || weakPair) return { grade: 'good', title: '弃掉低对', body: `一对 ${pairRank} 在 ${boardTxt} 牌面明显落后：${underpair ? '口袋对未中三条只剩 2 张补牌' : '被公共牌压制'}，面对${bigBet ? '大注' : '下注'}弃牌止损正确。`, theory: { name: '相对牌力：一对的价值取决于是否顶对', cat: 'gto' } };
      if (hasDraw) return { grade: 'mixed', title: '弃掉强听牌', body: `${outsInfo.parts.join('，')}共 ${outs} 张补牌，面对中小尺度通常应继续；面对超池大注弃掉听牌也情有可原。`, theory: { name: '底池赔率与补牌：跟注所需胜率对照表', cat: 'gto' } };
      return { grade: 'good', title: '放弃空气牌', body: '无成牌无听牌，弃牌节省筹码。', theory: { name: '权益实现：无权益不投入', cat: 'gto' } };
    }
    if (a.type === 'call') {
      if (strongMade) return { grade: 'good', title: '强牌跟注', body: `${made.categoryName} 跟注合理；若对手是跟注站风格，也可考虑加注榨取更大价值。`, theory: { name: '价值最大化：对跟注站用强牌加大尺度', cat: 'exploit' } };
      if (topPairPlus) return { grade: 'good', title: '顶对跟注', body: '顶对及以上面对常规尺度跟注防守，标准玩法。', theory: { name: 'MDF 与底池赔率', cat: 'gto' } };
      if (underpair) {
        if (bigBet) return { grade: 'bad', title: '暗低对跟大注', body: `口袋对 ${pairRank} 未中三条，在 ${boardTxt} 牌面只剩 2 张补牌，面对约 ${Math.round(betSize * 100)}% 底池的下注长期必亏——这正是「小对子投机失败」的典型场景，应及时止损。`, theory: { name: 'Set Mining 失败后的处置：及时放弃', cat: 'starting' } };
        return { grade: 'mixed', title: '暗低对小注防守', body: `口袋对 ${pairRank} 未中三条，只剩 2 张补牌；小尺度下勉强可跟一张，但计划是后续不再投入。`, theory: { name: '底池控制与相对牌力', cat: 'gto' } };
      }
      if (weakPair) {
        if (bigBet) return { grade: 'bad', title: '低对跟大注', body: `一对 ${pairRank} 低于牌面第二张大牌（${boardTxt}），落后大量顶对/超对；面对约 ${Math.round(betSize * 100)}% 底池的下注，跟注是负期望的「英雄跟」。`, theory: { name: '相对牌力：第二张公共牌定生死', cat: 'gto' } };
        return { grade: 'mixed', title: '低对小注跟注', body: `一对 ${pairRank} 牌力中等偏弱，小尺度跟注可以，但面对下一街大注要做好弃牌准备。`, theory: { name: '底池控制', cat: 'position' } };
      }
      if (hasDraw) {
        if (bigBet && outs < 12) return { grade: 'mixed', title: '强听牌面对大注', body: `${outs} 张补牌面对大注处于赔率边缘，深码时勉强可跟，筹码浅或多人池时弃牌更好。`, theory: { name: '底池赔率：跟注所需胜率对照', cat: 'gto' } };
        return { grade: 'good', title: '听牌跟注', body: `${outsInfo.parts.join('，')}共 ${outs} 张补牌，${smallBet ? '价格合适' : '价格尚可'}，跟注继续合理。`, theory: { name: '四二法则：补牌 × 街数 ÷ 100', cat: 'gto' } };
      }
      if (weakDraw) return { grade: 'mixed', title: '弱听跟注', body: `仅 ${outs} 张补牌（卡顺等），需要更好的隐含赔率支撑；偶尔跟一次可以，连跟多街是漏。`, theory: { name: '隐含赔率：弱听牌需要深筹码支撑', cat: 'gto' } };
      return { grade: 'bad', title: '空气牌跟注（跟注站行为）', body: '无成牌无有效听牌，面对下注纯寄望于对手诈唬——这正是复盘数据里最常见的「跟注站」漏洞。', theory: { name: '底池赔率：无权益不跟注', cat: 'gto' } };
    }
    if (a.type === 'raise') {
      if (strongMade) return { grade: 'good', title: '强牌主动下注/加注', body: `${made.categoryName} 主动施压正确：拿价值 + 保护权益 + 让听牌付出错误价格。`, theory: { name: '价值下注：用强牌建立底池', cat: 'sizing' } };
      if (onePair && !underpair && !weakPair) return { grade: 'mixed', title: '中等牌力下注', body: '下注前先自问：有更差的牌会跟吗？打不走更好的牌时，下注只是烧钱——过牌控制底池往往更好。', theory: { name: '底池控制（Pot Control）：中等牌力保持小底池', cat: 'position' } };
      if (underpair || weakPair) return { grade: 'mixed', title: '低对下注', body: `一对 ${pairRank} 在该牌面很难被更差牌跟注，下注价值薄；过牌控池面对下注再决定更省。`, theory: { name: '底池控制', cat: 'position' } };
      if (hasDraw) return { grade: 'mixed', title: '听牌半诈唬', body: `${outs} 张补牌的半诈唬能在对手弃牌时直接赢池，被跟注后还有改善机会；两条收益应分开计算。`, theory: { name: '半诈唬：按弃牌与被跟两种情况估计收益', cat: 'gto' } };
      return { grade: 'mixed', title: '诈唬下注', body: '纯诈唬需评估：对手弃牌率是否高于盈亏平衡线？自己有没有阻断牌？偶发可行，切勿养成习惯。', theory: { name: '诈唬盈亏平衡：半池注需对手 33% 弃牌率', cat: 'sizing' } };
    }
    if (a.type === 'check') {
      if (strongMade) return { grade: 'mixed', title: '强牌过牌', body: `${made.categoryName} 过牌可作为诱捕（对激进对手有效），但对被动对手会损失一条街的价值。`, theory: { name: '剥削打法：诱捕仅对会主动下注的对手有效', cat: 'exploit' } };
      if (topPairPlus) return { grade: 'mixed', title: '顶对过牌', body: '顶对在干燥面过牌控池可以理解，但主动下注拿价值通常更高 EV。', theory: { name: '价值下注', cat: 'sizing' } };
      if (onePair) return { grade: 'good', title: '中小对过牌控池', body: '中等偏弱牌力过牌控制底池、保留摊牌价值，是稳健选择。', theory: { name: '底池控制', cat: 'position' } };
      if (hasDraw) return { grade: 'good', title: '听牌过牌', body: `${outs} 张补牌，无主动下注时过牌看免费牌合理。`, theory: { name: '免费牌原则', cat: 'gto' } };
      return { grade: 'good', title: '弱牌过牌', body: '无成牌时过牌看免费牌，合理。', theory: { name: '免费牌原则', cat: 'gto' } };
    }
    return { grade: 'mixed', title: '行动记录', body: '', theory: null };
  }

  /* ================= 基于行动前快照的教学判断 ================= */
  const LEVELS = {
    recommended: { label: '推荐', grade: 'good' }, reasonable: { label: '合理', grade: 'good' },
    conditional: { label: '有条件可用', grade: 'mixed' }, adjust: { label: '建议调整', grade: 'bad' }
  };
  const money = n => Number(n.toFixed(3)) + ' BB';
  const num = n => String(Number(n.toFixed(3)));
  const pctText = n => Number((100 * n).toFixed(1)) + '%';
  const cardsText = cards => cards.map(c => PC.cardDisplay(c).text).join(' ');
  const teachingPosition = p => `${p}（${{BTN:'按钮位', CO:'按钮位前一位', SB:'小盲位', BB:'大盲位', UTG:'最先行动位', MP:'中间位'}[p] || '当前座位'}）`;
  const teachingStep = (title, kind, ...paragraphs) => ({ title, kind, paragraphs });
  const actionTitle = (ctx, type, paid) => type === 'raise' ?
    `${ctx.toCall > 0 || ctx.street === 'preflop' ? '加注到' : '下注'} ${money(ctx.bet + paid)}${ctx.bet > 0 ? `（追加 ${money(paid)}）` : ''}` :
    type === 'call' ? `跟注 ${money(paid)}${paid === ctx.stack ? '（全下）' : ''}` : type === 'fold' ? '弃牌' : '过牌';

  function normalizeCandidate(ctx, candidate) {
    if (!ctx || !candidate || !ctx.legal?.actions?.includes(candidate.type)) return null;
    const type = candidate.type;
    const paid = type === 'call' ? ctx.callCost : type === 'raise' ? candidate.paid : 0;
    if (!Number.isFinite(paid) || paid < 0 || type === 'raise' && (!ctx.legal.raise || paid <= ctx.legal.raise.minExclusive || paid > ctx.legal.raise.max)) return null;
    return { type, paid, total: ctx.bet + paid, label: actionTitle(ctx, type, paid) };
  }

  function teachingRaise(ctx) {
    if (!ctx.legal.raise) return null;
    const r = ctx.legal.raise;
    const target = ctx.toCall > 0 ? (ctx.bet + ctx.toCall) * 3 + (ctx.street === 'preflop' ? .5 : 0) - ctx.bet
      : ctx.street === 'preflop' ? 2.5 - ctx.bet : Math.round(ctx.pot) / 2;
    const paid = Math.min(r.max, target > r.minExclusive ? target : r.suggested);
    return normalizeCandidate(ctx, { type: 'raise', paid }) || normalizeCandidate(ctx, { type: 'raise', paid: r.max });
  }

  // 枚举给定双方手牌后的所有剩余牌面；不是针对未知实战范围的推测频率。
  function enumerateMatchup(hole, board, opponent) {
    if (!Array.isArray(hole) || hole.length !== 2 || !Array.isArray(opponent) || opponent.length !== 2 || !Array.isArray(board) || board.length < 3 || board.length > 5) return null;
    const known = hole.concat(board, opponent), deck = PC.newDeck();
    if (new Set(known).size !== known.length || !known.every(c => deck.includes(c))) return null;
    const pool = deck.filter(c => !known.includes(c));
    let wins = 0, ties = 0, losses = 0;
    function compare(extra) {
      const cmp = PC.compareHands(hole, opponent, board.concat(extra));
      if (cmp > 0) wins++; else if (cmp < 0) losses++; else ties++;
    }
    if (board.length === 5) compare([]);
    if (board.length === 4) pool.forEach(c => compare([c]));
    if (board.length === 3) for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) compare([pool[i], pool[j]]);
    const total = wins + ties + losses;
    return { unseen: pool.length, wins, ties, losses, total, equity: (wins + ties / 2) / total };
  }

  function estimateRange(hole, board, hypotheses) {
    if (!Array.isArray(hypotheses) || !hypotheses.length || hypotheses.some(h => !h || !Number.isFinite(h.weight) || h.weight < 0)) return null;
    const totalWeight = hypotheses.reduce((n, h) => n + h.weight, 0);
    if (!totalWeight) return null;
    const matchups = hypotheses.map(h => {
      const result = enumerateMatchup(hole, board, h.hole);
      return result && { hole: h.hole.slice(), weight: h.weight / totalWeight, ...result };
    });
    if (matchups.some(m => !m)) return null;
    return { matchups, equity: matchups.reduce((n, m) => n + m.weight * m.equity, 0) };
  }

  // 最高同花且牌面不成对、公共牌中同花三张无法同属一条五连序列，才称为坚果（当前无牌能赢）。
  function nutFlush(ctx, made) {
    if (ctx.street !== 'river' || made.category !== 5 || made.tiebreak[0] !== 14) return false;
    const suit = made.bestCards[0][1];
    if (!ctx.hole.includes('A' + suit) || new Set(ctx.board.map(c => c[0])).size !== 5) return false;
    const suitedBoard = ctx.board.filter(c => c[1] === suit);
    if (suitedBoard.length !== 3) return false;
    const values = suitedBoard.map(PC.cardValue);
    for (let lowest = 1; lowest <= 10; lowest++) {
      const inRun = values.every(v => (lowest === 1 && v === 14) || v >= lowest && v <= lowest + 4);
      if (inRun) return false;
    }
    return true;
  }

  function spotInfo(ctx) {
    const live = ctx.seats.filter(s => s.idx !== 0 && !s.folded);
    const current = ctx.history.filter(a => a.street === ctx.street);
    const raises = current.filter(a => a.type === 'raise');
    const bettor = raises.at(-1), opener = raises[0];
    const activeBettor = bettor && ctx.seats.find(s => s.idx === bettor.idx);
    const sideRisk = ctx.callCost < ctx.toCall || live.some(s => s.allIn);
    const lastToAct = !ctx.pending.some(i => i !== 0);
    const hasStation = live.some(s => s.style === 'station');
    const single = live.length === 1 ? live[0] : null;
    const raise = teachingRaise(ctx);
    const price = ctx.pot + ctx.callCost;
    const need = ctx.callCost > 0 && !sideRisk ? ctx.callCost / price : null;
    const draw = PC.countOuts(ctx.hole, ctx.board);
    const unseen = 50 - ctx.board.length;
    const odds = draw && draw.outs ? draw.outs / unseen : 0;
    const twoCardHit = draw && draw.outs && ctx.street === 'flop' ? 1 - (unseen-draw.outs)*(unseen-1-draw.outs)/(unseen*(unseen-1)) : null;
    const previous = ctx.history.filter(a => a.street === STREETS[STREETS.indexOf(ctx.street) - 1]);
    const prevRaiseIndex = previous.map(a => a.idx === 0 && a.type === 'raise').lastIndexOf(true);
    const accepted = prevRaiseIndex >= 0 ? previous.slice(prevRaiseIndex + 1).filter(a => a.idx !== 0 && a.type === 'call') : [];
    return { live, current, raises, bettor, opener, activeBettor, sideRisk, lastToAct, hasStation, single, raise, price, need, draw, unseen, odds, twoCardHit, previous, prevRaiseIndex, accepted };
  }

  // 一套规则先决定首选，再根据同一局面评估任一合法行动；不读取原行动或实际摊牌结果。
  function teachingPlan(ctx, info) {
    const { need, live, raises, opener, sideRisk, hasStation, lastToAct, draw } = info;
    const notation = PC.handNotation(ctx.hole), tier = PC.holeTier(ctx.hole);
    const facing = ctx.toCall > 0;
    const can = type => ctx.legal.actions.includes(type);
    const grades = {};
    const put = (type, level, brief) => { if (can(type)) grades[type] = { level, brief }; };
    const set = (preferred, title, why, name, cat) => ({ preferred, title, why, theory: { name, cat }, grades });
    if (ctx.street === 'preflop') {
      const RC = window.RangeCore;
      const inRange = key => key && RC.RANGES[key] && RC.parseRangeClasses(RC.RANGES[key].expr).has(notation);
      const firstIn = !raises.length && !info.current.some(a => a.type === 'call');
      const openPosition = ctx.position === 'BB' ? 'CO' : ctx.position;
      const opens = inRange('open-' + openPosition);
      const high = tier === 'premium' || tier === 'strong';
      const lateOpen = opener && ['CO', 'BTN', 'SB'].includes(opener.position);
      const ordinary = raises.length === 1 && ctx.bet + ctx.toCall <= 5 && !sideRisk;
      const threeBet = ordinary && inRange(RC.lookupRange(ctx.position, '3bet')) && (lateOpen || tier === 'premium');
      const cheapCall = !sideRisk && ctx.callCost <= (ctx.position === 'BB' ? 5 : 4) && (inRange(RC.lookupRange(ctx.position, 'call')) || tier === 'playable' && live.length < 4);
      const pass = facing ? 'fold' : 'check';
      let best = pass;
      if (!sideRisk && !raises.length && can('raise') && (opens && firstIn || high)) best = 'raise';
      else if (facing && can('raise') && threeBet) best = 'raise';
      else if (facing && can('call') && (ordinary && high || cheapCall && raises.length <= 1 || tier === 'premium' && ctx.callCost <= 12)) best = 'call';
      if (!facing) put('check', best === 'check' ? 'recommended' : 'reasonable', best === 'check' ? '不必额外投入，保留筹码。' : '过牌可以免费看翻牌，不过可能错过先拿价值的机会。');
      if (facing) {
        put('fold', best === 'fold' ? 'recommended' : high ? 'adjust' : 'conditional', best === 'fold' ? '当前价格或位置不足以支持继续投入。' : '面对额外加价仍应重新判断范围；当前这个决定直接弃牌偏保守。');
        put('call', best === 'call' ? 'recommended' : best === 'raise' && ordinary && (high || cheapCall) ? 'reasonable' : cheapCall || high ? 'conditional' : 'adjust',
          best === 'raise' ? '跟注能保留对手较弱牌，但盲位可能廉价入池或再次加注；强牌可以考虑主动再加注。' : best === 'call' ? '价格和起手牌结构支持继续，后续遇到加价再评估。' : '这份跟注需要更弱的对手范围、较低代价或更明确的后续价值才合理。');
      }
      const possibleSteal = firstIn && ['CO', 'BTN', 'SB'].includes(ctx.position) && !sideRisk;
      put('raise', best === 'raise' ? 'recommended' : high || opens && !sideRisk || possibleSteal ? 'conditional' : 'adjust', best === 'raise' ? '主动加注能向较弱牌收费，并争取减少入池人数。' : '这里需要更强的牌、对手弃牌倾向或较好的位置，不能只因为可以加注就投入。');
      let why = best === 'raise' ? '先按本训练器六人桌 100 BB 的参考范围选择主动加注，争取价值与主动权。' : best === 'call' ? '以当前价格继续，保留后面重新选择的机会。' : '避免在价格和范围缺乏支持时投入；有免费过牌选项就保留免费牌。';
      return set(best, '翻牌前的入池决策', why, '起手牌选择与位置范围', facing ? 'starting' : 'position');
    }

    const made = PC.evaluate7(ctx.hole.concat(ctx.board));
    const cat = made.category, boardRanks = ctx.board.map(PC.cardValue).sort((a, b) => b - a);
    const onePair = cat === 1, pairRank = onePair ? made.tiebreak[0] : 0;
    // 别把公共牌的一对误判成自己的顶对；两对/三条同样检查对子是否由自己贡献。
    const holeMakesPair = ctx.hole.some(c => PC.cardValue(c) === pairRank);
    const underpair = onePair && ctx.hole[0][0] === ctx.hole[1][0] && pairRank < boardRanks[0];
    const weakPair = onePair && (!holeMakesPair || pairRank < boardRanks[1]);
    const topPair = onePair && holeMakesPair && pairRank >= boardRanks[0];
    const pairOrTripsPrivate = cat === 2 ? ctx.hole.some(c => made.tiebreak.slice(0,2).includes(PC.cardValue(c))) : cat === 3 ? ctx.hole.some(c => PC.cardValue(c) === made.tiebreak[0]) : true;
    const boardOnly = ctx.board.length === 5 && PC.compareHands(ctx.hole, [], ctx.board) === 0;
    const strongMade = cat >= 2 && pairOrTripsPrivate && !boardOnly;
    const nuts = nutFlush(ctx, made);
    const hasDraw = draw && draw.outs >= 8, weakDraw = draw && draw.outs >= 4;
    const large = ctx.callCost > 0 && ctx.callCost / Math.max(ctx.pot, 0.01) > .35;
    const dangerous = new Set(boardRanks).size < boardRanks.length || PC.SUITS.some(s => ctx.board.filter(c => c[1] === s).length >= 3);
    const canValue = strongMade && (nuts || !dangerous || cat >= 6);
    let best = facing ? 'fold' : 'check';
    if (facing) {
      if (strongMade) best = nuts && can('raise') && !sideRisk ? 'raise' : 'call';
      else if (topPair || onePair && !underpair && !weakPair && !large) best = 'call';
      else if (hasDraw && !sideRisk && (need <= info.odds || ctx.street === 'flop' && need <= .30 && live.length === 1 && ctx.stack > ctx.callCost)) best = 'call';
      else if (!sideRisk && weakDraw && need <= info.odds && live.length <= 2) best = 'call';
      else if ((underpair || weakPair) && !large && need != null && need <= .09 && live.length === 1) best = 'call';
      put('call', best === 'call' ? (strongMade && !nuts && (sideRisk || dangerous || live.length > 1 && large) || topPair && (large || sideRisk) || (underpair || weakPair) && !hasDraw ? 'conditional' : 'recommended') : best === 'raise' ? 'reasonable' : hasDraw && need != null && need <= .4 || (underpair || weakPair) && !large || weakDraw && !large ? 'conditional' : 'adjust',
        best === 'call' ? strongMade || topPair ? '跟注保留对手较弱牌，仍需留意多人、加价与可能压过你的牌型。' : hasDraw ? '以较小成本继续听牌；补牌不等于赢牌，下一街价格需要重新判断。' : '当前便宜价格允许谨慎防守，后续不宜无计划追加。' : best === 'raise' ? '跟注仍可取回价值，但主动加注更有机会扩大收入。' : underpair || weakPair ? '低对面对较高价格往往难以回收投入，别为了已经投入的筹码继续付钱。' : hasDraw || weakDraw ? '当前价格较难支持跟注，需要明确的额外收益或胜率信息。' : '现在缺少可靠的成牌和补牌依据，不宜仅凭猜测对手在诈唬而跟注。');
      put('fold', best === 'fold' ? 'recommended' : strongMade || topPair || hasDraw && !sideRisk && need <= .30 && live.length === 1 ? 'adjust' : 'conditional', best === 'fold' ? '保留筹码是当前更容易说明的选择。' : '弃牌节省本次投入，但也放弃了现有牌力或改善机会。');
      put('raise', best === 'raise' ? 'recommended' : strongMade || hasDraw && !hasStation && live.length === 1 && !sideRisk ? 'conditional' : 'adjust',
        best === 'raise' ? '能向较弱成牌收取更多筹码。' : strongMade ? '加注可以取价值，但要先确认哪些较弱牌会继续、哪些更强牌会加价。' : hasDraw ? '半诈唬只有在对手可能弃牌且被跟后仍有改善机会时才值得考虑；跟注通常价格更低。' : '牌力和弃牌依据不足，不宜在当前下注上再加价。');
    } else {
      if (canValue && can('raise') && !sideRisk) best = 'raise';
      put('check', best === 'check' ? 'recommended' : nuts && lastToAct ? 'adjust' : 'reasonable', best === 'check' ? lastToAct && ctx.street !== 'river' ? '最后行动时过牌免费见下一张，避免无依据扩大底池。' : '过牌控制投入，观察后续行动再决定。' : nuts && lastToAct ? '此时过牌就摊牌，错过向较弱成牌取价值的机会。' : '可以控池或诱导下注，但若对手也过牌，会少收一条街价值。');
      put('raise', best === 'raise' ? 'recommended' : strongMade || topPair || live.length === 1 && !hasStation && !sideRisk ? 'conditional' : 'adjust', best === 'raise' ? '主动下注能向较弱成牌取价值。' : hasDraw ? '下注半诈唬需要对手有足够弃牌机会；过牌不付钱就能改善时更容易说明。' : topPair || strongMade ? '需要具体判断哪些较弱牌会跟、哪些强牌会反击。' : '没有充分证据保证对手弃牌，不宜频繁把弱牌变成大额诈唬。');
    }
    if (!can(best)) best = can('call') ? 'call' : can('check') ? 'check' : 'fold';
    const why = best === 'raise' ? '先估计更弱的牌是否会付钱，再决定价值下注尺度。' : best === 'call' ? '先以实际价格继续，分清成牌价值、补牌概率和真正摊牌胜率。' : best === 'fold' ? '目前没有足够依据证明继续支付这个价格合理。' : lastToAct ? '没有待补差额，而且你能结束本街，过牌可以保留筹码。' : '过牌不追加筹码，但后面的玩家还可以下注。';
    const name = best === 'raise' ? '价值下注与下注尺度' : hasDraw || weakDraw ? '底池赔率、补牌与半诈唬' : underpair || weakPair ? '相对牌力与底池控制' : '相对牌力与后续行动';
    return { ...set(best, underpair && large ? '暗低对跟大注的代价' : weakPair && large ? '低对跟大注的代价' : `${made.categoryName}${draw && draw.outs ? '与听牌' : ''}的决策`, why, name, best === 'raise' ? 'sizing' : 'gto'), made, nuts, strongMade, topPair, underpair, weakPair };
  }

  function callCalculation(ctx, info, steps) {
    if (ctx.callCost <= 0) return null;
    const { price, need, sideRisk, live } = info;
    const cost = ctx.callCost;
    if (sideRisk) {
      steps.push(teachingStep('这次实际还要付多少？', '已知金额', `本街待补差额 ${money(ctx.toCall)}，你实际最多支付 ${money(cost)}${cost === ctx.stack ? '（全下）' : ''}。桌面总池为 ${money(ctx.pot)}；投入较少的玩家不一定有资格赢取所有边池（只由投入足够的玩家争夺），不能直接用总池计算保本胜率。`));
      return { cost, pot: ctx.pot, nominalPot: price, needed: null, sideRisk: true };
    }
    let rounds = 1;
    while (rounds <= 100 && Math.abs(rounds * need - Math.round(rounds * need)) > 1e-8) rounds++;
    const whole = rounds <= 100;
    if (!whole) rounds = 100;
    const wins = whole ? Math.round(rounds * need) : rounds * need;
    steps.push(teachingStep('这次跟注要付多少钱？', '已知金额', `你已投入的筹码属于底池；此刻桌上已有 ${money(ctx.pot)}，现在要决定是否再付 ${money(cost)}。底池赔率就是 ${num(ctx.pot)} 比 ${num(cost)}，表示眼前的底池与跟注成本之比。假设没有其他人再付钱，跟注后池中共有 ${money(price)}。`));
    steps.push(teachingStep('至少赢多少次，跟注才能保本？', '按金额计算',
      `先假定跟完以后无需再投入，一直走到摊牌。跟一次付 ${money(cost)}；独赢拿回整个 ${money(price)}，输则拿回 0。${live.length > 1 ? '在多人底池还要赢过每一名在局对手。' : ''}`,
      `假设重复 ${rounds} 次，总共付 ${money(rounds * cost)}，${whole ? '赢 ' + wins + ' 次' : '平均约赢 ' + num(wins) + ' 次'}${whole ? `收回 ${money(wins*price)}` : '即可收回同样多的筹码'}。跟注所需胜率 = ${num(cost)} ÷ ${num(price)} = ${pctText(need)}。平局得到一部分池中筹码；若仍有人未行动、下一街可能再下注或加注，不能把这个价格当成保证以当前代价看完所有牌。`));
    return { cost, pot: ctx.pot, potAfter: price, needed: need, rounds, wins, totalPaid: rounds*cost, totalReturned: wins*price };
  }

  function drawCalculation(ctx, info, steps) {
    const { draw, unseen, odds, twoCardHit } = info;
    if (!draw || !draw.outs) return null;
    const flushSuit = PC.SUITS.find(s => ctx.hole.concat(ctx.board).filter(c => c[1] === s).length === 4);
    const flushText = flushSuit && draw.flushOuts ? `13 张${({s:'黑桃',h:'红桃',d:'方块',c:'梅花'})[flushSuit]}中已经看见 4 张，还剩 ${draw.flushOuts} 张。` : '';
    steps.push(teachingStep('数补牌，能算出什么？', '按牌张计算',
      `你看见自己的 2 张和桌上的 ${ctx.board.length} 张，未知牌还剩 52 − 2 − ${ctx.board.length} = ${unseen} 张。${flushText}${draw.parts.join('，')}；重合牌只数一次，共 ${draw.outs} 张。下一张命中这些补牌的机会为 ${draw.outs} ÷ ${unseen} ≈ ${pctText(odds)}。`,
      `${twoCardHit == null ? '' : `若能免费见完两张且只考虑当前这组补牌，至少命中一次的概率约 ${pctText(twoCardHit)}，但跟一笔翻牌注并不保证免费观看河牌。`}补牌是组成目标牌型的机会，不等于摊牌赢牌；可能不用成花或成顺也赢，也可能成花或成顺后被更好的牌打败。`));
    return { outs: draw.outs, flushOuts: draw.flushOuts, straightOuts: draw.straightOuts, unseen, nextHit: odds, twoCardHit };
  }

  function raiseCalculation(ctx, info, raise, steps) {
    if (!raise) return null;
    const paid = raise.paid, total = raise.total;
    if (info.sideRisk) {
      steps.push(teachingStep('下注后不能直接套总底池公式', '模型边界', `本桌存在短跟或全下玩家。${raise.label}会追加 ${money(paid)}，但并非每个人都可弃牌，也不一定能赢取所有边池。需分池计算；这里不把总底池当作你必能赢取的金额。`));
      return { paid, total, calledPot: null, pureBluffRate: null, sideRisk: true };
    }
    const pureBluffRate = paid / (ctx.pot + paid);
    const hundredNet = folds => folds * ctx.pot - (100 - folds) * paid;
    const enough = Math.ceil(pureBluffRate * 100 - 1e-10);
    const netBelow = hundredNet(enough - 1), netEnough = hundredNet(enough);
    const result = { paid, total, pureBluffRate, foldsBelow: enough - 1, foldsEnough: enough, netBelow, netEnough, calledPot: null };
    if (!info.single) {
      if (info.live.some(s => total - s.bet > s.stack)) {
        steps.push(teachingStep('多人池要区分有效筹码', '模型边界', `有对手无法全额跟注${raise.label}，实际可赢的金额取决于谁跟、各自还剩多少筹码以及分池资格。如果短跟全下，未获跟注的多余投入也不是对手贡献。这里不按单挑或全额被跟模型推算。`));
        return { paid, total, calledPot: null, pureBluffRate: null, sideRisk: true };
      }
      steps.push(teachingStep('下注的弃牌收益是多少？', '按假设计算', `假设追加 ${money(paid)}，在局的所有对手都弃牌时净赢现有 ${money(ctx.pot)}；若至少有一人跟并且你一定输，净亏本次投入。按这个简化假设，全员弃牌的保本概率为 ${num(paid)} ÷ (${num(ctx.pot)} + ${num(paid)}) ≈ ${pctText(pureBluffRate)}。多人底池不能把单个对手的弃牌概率当成全员弃牌概率，被跟人数和能赢的池也可能不同。`));
      return result;
    }
    const opponent = info.single;
    const topUp = Math.max(0, total - opponent.bet);
    if (topUp > opponent.stack) {
      steps.push(teachingStep('对手后手不足', '模型边界', `${raise.label}，对手最多再补 ${money(opponent.stack)}（不足 ${money(topUp)}）。若其短跟全下，未被跟注的多余筹码不能当作对手贡献或潜在利润，需按有效筹码和分池计算。`));
      return { ...result, pureBluffRate: null, foldsBelow: null, foldsEnough: null, netBelow: null, netEnough: null, sideRisk: true };
    }
    const calledPot = ctx.pot + paid + topUp;
    steps.push(teachingStep('如果一被跟就输，对手要多常弃牌？', '按假设计算',
      `以${raise.label}为例，先只衡量直接让对手弃牌的收益：对手弃牌，你取回刚投入的钱，另外净赢桌上现有 ${money(ctx.pot)}；假设他跟注后你一定输，你净亏 ${money(paid)}。这只是用于衡量弃牌价值的假设，并不是说你的牌真的没有胜率。`,
      `保本弃牌率 = 本次投入 ÷（原底池 + 本次投入）= ${num(paid)} ÷ (${num(ctx.pot)} + ${num(paid)}) = ${num(paid)} ÷ ${num(ctx.pot+paid)} ≈ ${pctText(pureBluffRate)}。连打 100 次，对手弃 ${enough-1} 次、跟 ${101-enough} 次，合计${netBelow < 0 ? '净亏' : '净赢'} ${money(Math.abs(netBelow))}；弃 ${enough} 次、跟 ${100-enough} 次，合计${Math.abs(netEnough)<1e-8 ? '保本（净收益' : netEnough < 0 ? '净亏' : '净赢'} ${money(Math.abs(netEnough))}${Math.abs(netEnough)<1e-8 ? '）' : ''}。`));
    steps.push(teachingStep('被跟后还有多少筹码可争取？', '按金额计算', `你本街已有 ${money(ctx.bet)}，本次追加 ${money(paid)}、本街累计 ${money(total)}。${opponent.position} 已投 ${money(opponent.bet)}，还须补 ${money(topUp)} 才和你一致。被跟后的底池 = ${num(ctx.pot)} + ${num(paid)} + ${num(topUp)} = ${money(calledPot)}。若随后都过牌至摊牌，每次平均净收益 = 平均能拿到的底池份额（以比例表示）× ${num(calledPot)} − ${num(paid)}。独赢收回整个底池，平局收回相应份额，输则收回 0；无论哪种结果，本次投入都要扣除。实际摊牌结果的概率未知；对手再加注或后续有人投入时需重新计算。`));
    return { ...result, calledPot, opponentTopUp: topUp, opponent: opponent.position };
  }

  function valueCalculation(ctx, info, raise, steps, nuts) {
    if (!raise) return null;
    if (info.sideRisk || info.live.some(s => raise.total-s.bet > s.stack)) {
      steps.push(teachingStep('价值下注也要看有效筹码', '模型边界', `${raise.label}。对手可能已全下或无法付足全部额度，能额外获得的金额取决于谁有筹码跟注及各自分池资格，不能把全部下注金额算成额外收入。`));
      return { paid: raise.paid, total: raise.total, calledPot:null, sideRisk:true };
    }
    if (!info.single) {
      steps.push(teachingStep('价值来自较弱的牌愿意付钱', '本手推测', `${raise.label}时仍有 ${info.live.length} 名对手。比较哪些较弱的牌会付钱、哪些较强的牌会继续或再加注；人数和跟注额度未知，所以不按固定单挑底池计算。`));
      return { paid:raise.paid,total:raise.total,calledPot:null,pureBluffRate:null };
    }
    const opponentTopUp = Math.max(0,raise.total-info.single.bet), calledPot = ctx.pot+raise.paid+opponentTopUp;
    steps.push(teachingStep('价值下注能多收多少？', '按金额计算', `${nuts ? '你持当前最大牌型。' : '价值下注的前提是较弱牌愿意付钱；当前牌并非确认必胜。'}${ctx.street==='river' && !ctx.toCall && info.lastToAct ? '此时过牌就摊牌，只争取原底池。' : ''}${raise.label}，若 ${info.single.position} 弃牌，你净赢原底池 ${money(ctx.pot)}；若跟注，对手还需补 ${money(opponentTopUp)}，此时底池为 ${num(ctx.pot)} + ${num(raise.paid)} + ${num(opponentTopUp)} = ${money(calledPot)}。`, `摊牌获胜时，较弱成牌跟注能让你额外多赢对手本次支付的筹码（最多 ${money(opponentTopUp)}）。${nuts ? '' : '若对手持更强牌则可能亏掉追加金额，后续加价要重新判断。'}较大下注可能让更多弱牌退出，可比较「额外金额 × 较弱牌跟注概率」；没有真实概率时不编造最优尺度。`));
    return { paid:raise.paid,total:raise.total,opponentTopUp,calledPot,pureBluffRate:null };
  }

  // 典型教学算例只在可见牌面对应时出现，权重和弃牌率均明确是演示假设。
  // 精确牌张枚举来自公共引擎，不把 KQ/88 或示范权重套为任意实战对手的真实范围。
  function representativeExample(ctx, info, raise, raiseMath) {
    if (ctx.street !== 'flop' || ctx.hole.length !== 2 || !['As','Qs'].every(c => ctx.hole.includes(c)) || !['Ks','8s','3d'].every(c => ctx.board.includes(c)) ||
        !info.single || info.single.position !== 'CO' || ctx.position !== 'BTN' || !raise || !raiseMath || raiseMath.calledPot == null) return null;
    const assumptions = [{ hole: ['Kh','Qd'], weight: .45 }, { hole: ['8h','8d'], weight: .55 }];
    const range = estimateRange(ctx.hole, ctx.board, assumptions);
    if (!range) return null;
    const [a, b] = range.matchups;
    const roundedEquity = Math.round(range.equity*100)/100, foldRate = .25;
    const returned100 = 100 * roundedEquity * raiseMath.calledPot;
    const paid100 = 100 * raise.paid;
    const calledEV = (returned100 - paid100)/100;
    const mixedEV = foldRate * ctx.pot + (1 - foldRate)*calledEV;
    const mathSteps = [
      teachingStep('怎样估计被跟时的摊牌胜率？', '假设与计算',
        `先猜“哪些牌会跟我的加注”。仅为演算，假设被跟时 ${pctText(a.weight)} 遇到 ${cardsText(a.hole)}（一对 K），${pctText(b.weight)} 遇到 ${cardsText(b.hole)}（三条 8）。这两手和权重都是人为选的，并非已知 CO 底牌或真实跟注频率。`,
        `指定双方底牌和翻牌后，还剩 ${a.unseen} 张。转牌、河牌的顺序不影响最终比较，共 ${a.unseen} × ${a.unseen-1} ÷ 2 = ${a.total} 种搭配。逐一发完比较：对 ${cardsText(a.hole)} 赢 ${a.wins} 次、输 ${a.losses} 次、平 ${a.ties} 次；对 ${cardsText(b.hole)} 赢 ${b.wins} 次、输 ${b.losses} 次、平 ${b.ties} 次。`,
        `平局按半胜计。按假定权重加权 = ${pctText(a.weight)} × (${a.wins} ÷ ${a.total}) + ${pctText(b.weight)} × (${b.wins} ÷ ${b.total}) ≈ ${pctText(range.equity)}，取整为 ${pctText(roundedEquity)} 作下面演算。枚举胜负次数可以复算，权重则是假设；换手牌或权重，结果就会改变。`),
      teachingStep('为什么乘以底池，还要减去投入？', '按假设计算',
        `${raise.label}；CO 已投 ${money(info.single.bet)}，还补 ${money(raiseMath.opponentTopUp)}。被跟后的底池 = ${num(ctx.pot)} + ${num(raise.paid)} + ${num(raiseMath.opponentTopUp)} = ${money(raiseMath.calledPot)}。假定之后都过牌到摊牌。`,
        `以取整的 ${pctText(roundedEquity)} 示范，100 次被跟共付 ${money(paid100)}，赢 ${num(100*roundedEquity)} 次共收回 ${money(returned100)}，其余情况收回 0。平均净收益 = (${num(returned100)} − ${num(paid100)}) ÷ 100 = ${money(calledEV)}。这是从现在开始记账，以直接弃牌为 0；此前投入是底池的一部分。`),
      teachingStep('把弃牌与被跟两种收益合在一起', '按假设计算',
        `假设 CO 有 ${pctText(foldRate)} 的机会弃牌（仅为演示），你每次净赢 ${money(ctx.pot)}；其余 ${pctText(1-foldRate)} 跟注，使用上一步的平均 ${money(calledEV)}。`,
        `两种情况加权 = ${pctText(foldRate)} × ${num(ctx.pot)} + ${pctText(1-foldRate)} × (${num(calledEV)}) ≈ ${mixedEV.toFixed(2)} BB。这只说明此假设下加注相对立即弃牌的收益。不能证明加注比跟注好；还要另估跟注路线的范围、费用和后续行动。`)];
    return { title: '展开算例：估胜率，再算加注的平均收益', assumptions, steps: mathSteps, math: { matchups: range.matchups, equity: range.equity, roundedEquity, foldRate, paid100, returned100, calledEV, mixedEV } };
  }

  function reviewDecision(ctx, candidate) {
    // 仅接收独立的解码快照；不接触当前对局 state。候选不合法或旧记录缺上下文时不猜测。
    if (!ctx || !Array.isArray(ctx.hole) || ctx.hole.length !== 2 || !Array.isArray(ctx.board) || ctx.board.length !== [0,3,4,5][STREETS.indexOf(ctx.street)] ||
        !Array.isArray(ctx.seats) || ctx.seats.length !== 6 || !Array.isArray(ctx.pending) || !Array.isArray(ctx.history) || ![ctx.stack,ctx.bet,ctx.invested,ctx.pot,ctx.toCall,ctx.callCost].every(Number.isFinite) || ctx.pot <= 0) return null;
    const known = ctx.hole.concat(ctx.board), deck = PC.newDeck();
    if (new Set(known).size !== known.length || !known.every(c => deck.includes(c))) return null;
    const actual = normalizeCandidate(ctx, candidate);
    if (!actual) return null;
    const info = spotInfo(ctx), plan = teachingPlan(ctx, info);
    const preferred = plan.preferred === 'raise' ? info.raise : normalizeCandidate(ctx, { type: plan.preferred });
    if (!preferred || !plan.grades[actual.type]) return null;
    let { level, brief } = plan.grades[actual.type];
    // 首选行动类别不等于任意尺度都正确。极端加价应另说明；坚果也需要更弱的牌愿意付钱。
    if (actual.type === 'raise' && level === 'recommended' && info.raise && actual.paid > info.raise.paid * 2) {
      level = 'conditional';
      brief += ` 但你选的尺度明显大于参考的 ${info.raise.label}，需要对手会跟更大价的证据。`;
    }
    const steps = [teachingStep('还原行动时看见的局面', '已知事实',
      `你在 ${teachingPosition(ctx.position)}，手牌 ${cardsText(ctx.hole)}；${ctx.board.length ? `${STREET_CN[ctx.street]}公共牌 ${cardsText(ctx.board)}` : '公共牌还未发出'}。1 BB 等于一份大盲注，也是筹码的计量单位。已投入本手 ${money(ctx.invested)}（其中本街 ${money(ctx.bet)}），剩余 ${money(ctx.stack)}，行动前底池 ${money(ctx.pot)}。本次选择${actual.label}。`,
      `${info.live.length} 名对手仍在局中${info.live.length ? '：' + info.live.map(s => `${s.position}${s.styleName ? '（' + s.styleName + '）' : ''}`).join('、') : ''}。${info.lastToAct ? '当前没有其他玩家待行动，但加注会让他们重新表态。' : '仍有其他玩家待行动，本次投入未必能关闭行动轮。'}`)];
    const math = {};
    if (ctx.street === 'preflop') {
      const op = info.opener;
      if (op) {
        const seat = ctx.seats.find(s => s.idx === op.idx);
        const example = op.position === 'CO' ? '例如 AJ、KQ、同花连张、小对子，也包括 AK、大对子。' : '';
        steps.push(teachingStep('从位置推范围', '假设与推测', `${teachingPosition(op.position)}${seat?.styleName ? '（' + seat.styleName + '）' : ''}先加到 ${money(op.total)}，本街共出现 ${info.raises.length} 次加注。所谓开池，是翻牌前第一个主动加注；范围是对手可能拿来采取这一行动的一组手牌。${example}${op.position === 'CO' ? 'CO 后面仅剩按钮与两盲，因此常规开池范围通常比前位宽。' : '位置越靠前，身后还未行动的人越多，常规开池选择越严格。'}这是六人桌 100 BB 的参考范围，不是对手真实底牌或频率。多次加价、紧弱风格或短码会改变范围推测。`));
        if (ctx.position === 'BTN' && op.position === 'CO' && PC.handNotation(ctx.hole) === 'AQs' && info.raises.length === 1) {
          const otherSuit = ctx.hole[0][1] === 'h' ? 'd' : 'h';
          const possibleBigBlind = ctx.pending.includes(2) && ctx.seats[2]?.position === 'BB' && ctx.callCost <= 4 && ctx.toCall > 0;
          steps.push(teachingStep('跟注和再加注有什么区别？', '举例牌例', `例如 CO 持 ${cardsText(['A'+otherSuit,'J'+otherSuit])}，你的 Q 是更大的踢脚（同为一对 A 时用来比较大小的牌），但遇到 AK 则落后。跟注保留这些弱牌，却也把廉价入池或再加注的机会留给两盲。${info.raise ? `${info.raise.label}时 CO 已投 ${money(op.total)}，若愿意跟还要再付 ${money(Math.max(0,info.raise.total-op.total))}，部分弱牌可能弃掉。` : ''}${possibleBigBlind ? `若你跟到 ${money(ctx.bet+ctx.callCost)}，之后假设大盲再加到 12 BB，等 CO 表态后你还要补 ${money(12-ctx.bet-ctx.callCost)}；CO 若再加价，价格和强牌比例都需重新估计。` : ''}`));
        }
      } else steps.push(teachingStep('位置怎样影响入池？', '假设与推测', '本训练器的六人桌参考范围在前位较窄，后位较宽。没有开池者时，加注可以获得主动权；若有多人廉价入池，应考虑他们是否会跟及自己翻牌后的相对位置。'));
    } else {
      steps.push(teachingStep('先看牌力，再看对手行动', '已知事实', `当前牌型为${plan.made.categoryName}${plan.nuts ? '。桌面没有对子，三张同花公共牌无法与两张底牌组成同花顺；你持该花色的 A，已是坚果同花（当前最大牌型）' : ''}。${plan.underpair ? '你的口袋对子低于公共牌最大点数，只靠再中三条通常只有 2 张直接改善牌，别把这些都当成必胜牌。' : plan.weakPair ? '对子主要来自牌面或点数较低，相对牌力不能只看牌型名称。' : ''}${info.bettor ? `本街最近一次主动下注/加注来自 ${info.bettor.position}，本街累计投入 ${money(info.bettor.total)}。` : '本街尚无人主动下注。'}`));
    }
    math.call = callCalculation(ctx, info, steps);
    math.draw = drawCalculation(ctx, info, steps);
    if (ctx.street === 'flop' && ctx.toCall > 0 && info.single && plan.preferred === 'call' && math.draw && math.draw.outs >= 8) {
      steps.push(teachingStep('为什么先选跟注而不是加注？', '本手推测', `面对 ${info.single.position} 当前下注，跟注只再付 ${money(ctx.callCost)}。对手可能用未成对的牌做一次试探，也可能已经成对或更强；跟注让其中较弱的牌继续留下。加注可能让弱牌弃掉、留下更多顶对和强牌，但本次选择时还不知道他会多常弃给加注。若能观察到他频繁弃给加价，且被跟后你仍有足够改善机会，才考虑半诈唬（没成强牌但既能争取弃牌也有改善机会）。`));
    }
    const raise = actual.type === 'raise' ? actual : info.raise;
    // 强价值牌免费下注时，讲收入而不是用纯诈唬假设误导；其他场景分清弃牌和被跟分支。
    if (raise && ctx.street !== 'preflop') math.raise = plan.strongMade || plan.topPair ? valueCalculation(ctx, info, raise, steps, plan.nuts) : raiseCalculation(ctx, info, raise, steps);
    else math.raise = null;
    const mathExample = representativeExample(ctx, info, raise, math.raise);
    if (ctx.street === 'turn' && !ctx.toCall && !plan.strongMade && !plan.topPair) {
      const prevHero = info.previous.filter(a => a.idx === 0).at(-1);
      const activeCallers = info.accepted.filter(a => info.live.some(s => s.idx === a.idx));
      const observed = activeCallers.length ? `翻牌你加到 ${money(info.previous[info.prevRaiseIndex].total)}，${activeCallers.map(a => `${a.position} 跟到 ${money(a.total)}`).join('、')}。面对更高的价格仍留下，可能持有更愿意继续的牌（例如顶对、强听牌）；不能因此认定其具体底牌。`
        : prevHero?.type === 'call' ? `翻牌你跟到 ${money(prevHero.total)}，而没有对该街下注做再加注。对手没有面对你的加注，尚无这条关于支付更高价格的线索。`
        : '上一街没有观察到有对手跟了你的加注，不能假设他会因本次下注经常弃牌。';
      const missedDraw = math.draw?.flushOuts && ctx.board[3] ? `新发的 ${cardsText([ctx.board[3]])} 后你仍有同花听牌，尚未成花。` : '';
      steps.push(teachingStep('上一街的行动如何改变判断？', '据行动推测', `${observed} ${missedDraw}${info.lastToAct ? `你此时最后行动，过牌就能免费见河牌${math.draw ? `（当前补牌下一张命中约 ${pctText(math.draw.nextHit)}）` : ''}。` : '后面还有行动者，过牌并不保证免费见河牌。'}只有进一步观察到对手常把较强牌弃给这样的尺度，才更有依据主动诈唬。`));
    }
    const evidence = info.hasStation ? '至少一名对手是松被动跟注站，通常比紧弱对手更愿意付钱；不应依赖他们频繁弃牌。' : info.live.length > 1 ? '多人底池中需要所有对手弃牌才能不经摊牌赢池，单一范围推测不足。' : '没有观测到足够样本来给出实际范围或弃牌频率；对手牌风、此前行动及后续再加价会改变判断。';
    steps.push(teachingStep('回到本手，怎样选？', '本手判断', `首选${preferred.label}。${plan.why} ${evidence}`, `${LEVELS[level].label}：${brief}`));
    return { level, label: LEVELS[level].label, grade: LEVELS[level].grade, title: plan.title, brief, body: brief, theory: plan.theory, candidate: actual, preferred, steps, mathExample, math };
  }

  function reviewAction(a) {
    const lesson = reviewDecision(decisionContext(a), { type: a.type, paid: a.paid });
    // 只保存兼容评分与简短结论。详细教学习题即时从原行动前快照重算，避免膨胀本地记录。
    if (!lesson) return legacyReviewAction(a);
    const { grade, level, title, body, theory } = lesson;
    return { grade, level, title, body, theory };
  }

  function handVerdict(reviews) {
    if (!Array.isArray(reviews) || !reviews.length || reviews.some(r => !LEVELS[r.level])) return null;
    const counts = Object.fromEntries(Object.keys(LEVELS).map(key => [key, 0]));
    reviews.forEach(r => counts[r.level]++);
    const focusLevel = counts.adjust ? 'adjust' : counts.conditional ? 'conditional' : null;
    const focusIndex = focusLevel ? reviews.findIndex(r => r.level === focusLevel) : -1;
    const focus = focusIndex >= 0 ? { index: focusIndex, street: reviews[focusIndex].action.street, label: STREET_CN[reviews[focusIndex].action.street] } : null;
    return { label: counts.adjust ? '这手有需要调整的决定' : counts.conditional ? '整体合理，有条件项' : '这手整体打得合理', counts, focus,
      text: Object.keys(LEVELS).filter(k => counts[k]).map(k => `${LEVELS[k].label} ${counts[k]} 次`).join(' · ') };
  }

  /* ================= 手/场 结束 ================= */
  function finishHand(resultText, heroDelta) {
    const reviews = state.heroActions.map((a,i) => ({
      ...reviewAction(a), action:a, answered:true, timedOut:false, hintUsed:!!state.hints?.has(i)
    }));
    if (state.keyDecision && !reviews[state.keyDecision.index].level) reviews[state.keyDecision.index].body += ' ' + state.keyDecision.clue;
    const scoreMap = { good: 100, mixed: 60, bad: 20 };
    const score = reviews.length
      ? Math.round(reviews.reduce((s, r) => s + scoreMap[r.grade], 0) / reviews.length)
      : 100;

    const hero = state.seats[0];
    state.results.push({
      handNo: state.handsPlayed,
      result: resultText,
      heroDelta: Math.round(heroDelta * 10) / 10,
      heroHand: PC.handNotation(hero.hole),
      board: state.board.join(' '),
      heroPos: positionName(0),
      players: state.seats.map(s => ({
        name: s.isHero ? '你' : s.name,
        style: s.style ? strategy.profiles[s.style].name : null,
        folded: s.folded,
        notation: state.reveal[s.idx] ? state.reveal[s.idx].notation : null,
        categoryName: state.reveal[s.idx] ? state.reveal[s.idx].categoryName : null
      })),
      reviews, score,
      handLog: state.handLog.slice()
    });
    renderShowdown(resultText, heroDelta, reviews, score);
  }

  function finishMatch() {
    const score = Math.round(state.results.reduce((s, r) => s + r.score, 0) / state.results.length);
    const totalDelta = Math.round(state.results.reduce((s, r) => s + r.heroDelta, 0) * 10) / 10;
    const all = state.results.flatMap(r => r.reviews);
    const goodActions = all.filter(r => r.grade === 'good').length;
    const badActions = all.filter(r => r.grade === 'bad').length;
    const saved = window.Evidence.commit({
      sessionId: state.sessionId, type:'game', timed:false,
      title: `6-max 实战 ${state.handsTarget} 手`, score,
      hands: state.results.length, totalDelta, goodActions, badActions,
      details: state.results
    });
    // 仅在记录落盘后保存定位信息，避免未完成或存储失败留下无效收藏。
    const refs = [...state.marks].map(key => {
      const [index, decision] = key.split('/').map(Number);
      return {sessionId:state.sessionId, index, decision};
    });
    const complete = saved && refs.every(ref => window.Evidence.setFavorite(ref, true));
    const message = !saved ? '本场尚未保存。请检查存储空间或权限后重试。'
      : !complete ? '本场已保存，部分收藏未能保存。'
      : refs.length ? `已收藏 ${refs.length} 个决定，可在复盘中独立重答。` : '已保存到复盘。';
    $('#game-table').innerHTML = `
      <div class="play-summary">
        <b class="accent">六人桌 · ${state.handsPlayed} 手</b>
        <h2>本场对局结束</h2>
        <p>操作平均评分 ${score} 分 · 总盈亏 ${delta(totalDelta)} · 优秀操作 ${goodActions} 次 · 明显失误 ${badActions} 次</p>
        <ol>${state.results.map((hand,i)=>`<li><b>第 ${i+1} 手 · ${esc(hand.heroHand)}</b>
          <span>${esc(hand.heroPos)} · ${hand.reviews.length} 个决定</span>
          <span>${hand.score} 分</span><b>${delta(hand.heroDelta)}</b></li>`).join('')}</ol>
        <p role="status">${message}</p>
        <div class="play-summary-buttons">
          ${!complete ? '<button class="gold-btn" id="gm-retry">重试保存</button>' : ''}
          <button class="gold-btn" id="gm-history">查看复盘记录</button>
          ${complete && refs.length ? '<button class="gold-link" id="gm-marked">查看收藏</button>' : ''}
          <button class="gold-link" id="gm-home">返回设置</button>
          <button class="gold-link" id="gm-again">再来一场</button>
        </div>
      </div>`;
    const canLeave = () => complete || confirm('本场记录或收藏尚未完整保存，仍要离开吗？');
    if (!complete) $('#gm-retry').addEventListener('click', finishMatch);
    $('#gm-again').addEventListener('click', () => { if (canLeave()) startMatch(state.handsTarget); });
    $('#gm-home').addEventListener('click', () => { if (canLeave()) exitMatch(); });
    $('#gm-history').addEventListener('click', () => { if (canLeave()) { exitMatch(); window.App.switchView('history'); } });
    if (complete && refs.length) $('#gm-marked').addEventListener('click', () => {
      exitMatch();
      window.App.switchView('history', {favorites:true});
    });
  }

  function exitMatch() {
    state = null;
    $('#game-table').classList.add('hidden');
    $('#game-table').innerHTML = '';
    $('#game-home').classList.remove('hidden');
    renderHome();
  }

  function fmt(n) { return Number.isInteger(n) ? String(n) : n.toFixed(1); }
  function delta(n) { return (n >= 0 ? '+' : '') + fmt(n) + ' BB'; }

  function potTotal() {
    return state.seats.reduce((sum, s) => sum + s.invested, 0);
  }

  // 白名单投影。结算时只从 reveal 读取已公开的对手手牌。
  function tableFelt(showdown = false) {
    return window.TableView.render({
      dealer:state.dealerIdx, actor:showdown ? null : state.toAct,
      hole:state.seats[0].hole, board:state.board, pot:potTotal(),
      street:showdown ? '已结束' : STREET_CN[state.street], log:state.handLog,
      seats:state.seats.map(s => ({
        idx:s.idx, name:s.name, position:shortPos(s.idx),
        styleName:s.style ? strategy.profiles[s.style].name : '',
        folded:s.folded, allIn:!showdown && s.allIn, stack:s.stack, bet:showdown ? 0 : s.bet,
        action:showdown ? state.reveal[s.idx]?.categoryName : s.lastAction || (s.allIn || s.idx === state.toAct ? '' : '待行动'),
        hole:showdown ? state.reveal[s.idx]?.hole : undefined
      }))
    });
  }

  function markButton(i, live) {
    const selected = state.marks?.has(`${state.handsPlayed - 1}/${i}`) || false;
    const title = live ? '收藏这个决定' : `第 ${i+1} 个 · ${STREET_CN[state.heroActions[i].street]}`;
    return `<button type="button" class="gold-link play-mark" ${live ? 'id="play-mark"' : ''} data-play-mark="${i}" aria-pressed="${selected}">${title}</button>`;
  }

  function bindMarks() {
    document.querySelectorAll('#game-table [data-play-mark]').forEach(btn=>{
      btn.addEventListener('click', () => {
        const key = `${state.handsPlayed - 1}/${btn.dataset.playMark}`;
        if (state.marks.has(key)) state.marks.delete(key);
        else state.marks.add(key);
        btn.setAttribute('aria-pressed', String(state.marks.has(key)));
      });
    });
  }

  // 玩家主动展开时只展示价格与牌张计算，任何策略判断留到结算后。
  function hintText(cost) {
    const pot = potTotal();
    const risk = cost < toCallOf(0) || activePlayers().some(s=>s.allIn);
    let text = risk ? '存在全下或短跟，可赢金额需按底池分层计算。' :
      `若无人再投入且没有抽水，跟注后的底池为 ${money(pot+cost)}，打平所需胜率为 ${num(cost)} ÷ ${num(pot+cost)} ≈ ${pctText(cost/(pot+cost))}。`;
    const draw = PC.countOuts(state.seats[0].hole,state.board);
    if (draw?.outs) {
      const unseen = 50 - state.board.length;
      text += `听花与听顺合计 ${draw.outs} 张补牌。下一张命中概率为 ${draw.outs} ÷ ${unseen} ≈ ${pctText(draw.outs/unseen)}，不等于摊牌胜率。`;
    }
    return text;
  }

  function render() {
    if (!state || state.handOver) return;
    const hero = state.seats[0], actor = state.seats[state.toAct];
    const myTurn = state.toAct === 0 && !state.busy && !hero.folded && !hero.allIn;
    const choices = myTurn && heroChoices();
    const progress = `第 ${state.handsPlayed} / ${state.handsTarget} 手 · ${STREET_CN[state.street]}`;
    const ctx = myTurn && { ...choices, street:state.street, toCall:toCallOf(0), bet:hero.bet, stack:hero.stack };
    const info = myTurn ? window.Coaching.priceText(ctx) :
      hero.folded ? '你已弃牌，等待本手结束。' : hero.allIn ? '你已全下，等待本手结束。' : '轮到你时会显示可选操作。';
    const hint = myTurn && state.board.length >= 3 && choices.callCost > 0;
    const panel = window.TableView.panel({
      eyebrow:progress,
      title:myTurn ? '轮到你了，怎么打？' : `${actor.name} · ${shortPos(actor.idx)} 行动中`,
      description:info,
      bodyHtml:myTurn ? window.Coaching.controls(ctx, true) : '',
      footerHtml:myTurn ? `${markButton(state.heroActions.length, true)}${hint ?
        '<button type="button" class="gold-link" id="play-hint" aria-expanded="false">看底池赔率</button><p class="play-hint" hidden></p>' :
        '<span>数字键选择</span>'}` : ''
    });
    $('#game-table').innerHTML = `<div class="club-table play-live">${window.TableView.layout(tableFelt(),panel)}</div>`;
    if (!myTurn) return;

    bindMarks();
    if (hint) {
      const toggle = $('#play-hint'), body = $('#game-table .play-hint');
      const index = state.heroActions.length;
      toggle.addEventListener('click', () => {
        if (body.hidden) {
          state.hints.add(index);
          body.textContent = hintText(choices.callCost);
        }
        body.hidden = !body.hidden;
        toggle.setAttribute('aria-expanded',String(!body.hidden));
        toggle.textContent = body.hidden ? '看底池赔率' : '收起底池赔率';
        if (!body.hidden) body.scrollIntoView({block:'nearest'});
      });
    }
    const input = $('#raise-amt');
    if (choices.legal.raise) {
      const update = () => window.Coaching.updateAmount(ctx, input, $('#play-total'));
      input.addEventListener('input', update);
      document.querySelectorAll('#game-table .size-chips .chip').forEach(btn => {
        btn.addEventListener('click', () => {
          input.value = String(choices.legal.raise.presets[SIZE_PRESETS.indexOf(Number(btn.dataset.size))]);
          update();
        });
      });
    }
    let submitted = false;
    document.querySelectorAll('#game-table .action-bar [data-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (submitted || state.paused || state.busy || state.handOver || state.toAct !== 0) return;
        const type = btn.dataset.act;
        const paid = type === 'raise' ? Number(input.value) : undefined;
        if (!normalizeCandidate(ctx, {type, paid})) {
          $('#play-error').textContent = `追加额需大于 ${money(ctx.toCall)}，最多 ${money(ctx.stack)}。`;
          return;
        }
        submitted = true;
        doAction(0, type, paid);
      });
    });
  }

  function suggestRaise() {
    const toCall = toCallOf(0);
    const pot = potTotal();
    if (state.street === 'preflop') return toCall > 0 ? Math.max(toCall * 3, toCall + 2) : 2.5;
    return Math.max(toCall + Math.round(pot * 0.6), Math.round(pot * 0.6) || 2);
  }

  function renderShowdown(resultText, heroDelta, reviews, score) {
    const lastHand = state.handsPlayed >= state.handsTarget;
    $('#game-table').innerHTML = `
      <div class="tv-layout play-finish">
        <div class="tv-panel coaching-reading">
          <div class="tv-eyebrow">策略手记 · 第 ${state.handsPlayed}/${state.handsTarget} 手</div>
          <h2>本手操作点评（${score}/100）</h2>
          <p class="coach-overview">你在 ${esc(positionName(0))} · 本手盈亏 ${delta(heroDelta)}
            <button type="button" class="gold-link" id="hand-reveal-link">查看牌桌与亮牌</button></p>
          ${window.Coaching.renderHand(reviews)}
          <div class="coaching-controls">
            <button class="gold-link" id="hand-log-toggle" aria-expanded="false">查看完整行动日志</button>
            <button class="gold-btn" id="hand-next">${lastHand ? '查看本场总结' : '下一手'}</button>
          </div>
          <div class="log-box hidden" id="hand-log">${state.handLog.map(l => `<div>${esc(l)}</div>`).join('')}</div>
          ${reviews.length ? `<div class="play-marks"><p>收藏决定 · 查看本场总结后保存</p>${reviews.map((_,i)=>markButton(i,false)).join('')}</div>` : ''}
        </div>
        <div class="tv-table club-table" id="hand-reveal" tabindex="-1">
          ${tableFelt(true)}
          <p class="club-result">${esc(resultText)} · 筹码已结算</p>
          <button class="gold-link" id="hand-notes">返回本手点评 ↑</button>
        </div>
      </div>`;
    bindMarks();
    window.Coaching.bind($('#game-table'), [{reviews}], { returnView: 'game', returnLabel: '六人实战' });
    window.scrollTo?.(0, 0);
    $('#hand-reveal-link').addEventListener('click', () => {
      $('#hand-reveal').focus({preventScroll:true});
      $('#hand-reveal').scrollIntoView({block:'start'});
    });
    $('#hand-notes').addEventListener('click', () => $('#hand-reveal-link').focus());
    $('#hand-log-toggle').addEventListener('click', () => {
      const hidden = $('#hand-log').classList.toggle('hidden');
      $('#hand-log-toggle').setAttribute('aria-expanded',String(!hidden));
      $('#hand-log-toggle').textContent = hidden ? '查看完整行动日志' : '收起完整行动日志';
    });
    $('#hand-next').addEventListener('click', () => {
      $('#game-table').onclick = null;
      lastHand ? finishMatch() : startHand();
      window.scrollTo?.(0, 0);
    });
  }

  window.Game = { renderHome, pause, resume, decisionContext, reviewDecision, handVerdict, estimateRange };
})();
