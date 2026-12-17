/* 自动化回归测试：用最小 DOM mock 驱动 game.js 打完整场。
 * 用法：node test/harness.js [手数] [循环次数]
 *
 * 原理：mock document/localStorage，让 game.js 以为自己在浏览器里。
 * - querySelector('#game-table') 返回共享元素，innerHTML setter 记录最新渲染结果
 *   并按 HTML 重建可交互元素（data-act 按钮 / data-size chip / raise-amt 输入框），
 *   这样 render() 里 addEventListener 绑定的 handler 落在 mock 元素上，
 *   随后用 .click() 触发即可，完全走产品代码路径。
 * - setTimeout 收集到队列，flushTimers() 同步排空（AI 思考 550ms 变同步）。
 * - 玩家策略：随机行动（跟注/过牌/弃牌/加注），保证覆盖各分支。
 * 卡死判定：界面上既没有可点按钮、也没有结束文案，且无待触发定时器。
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const handsTarget = Number(process.argv[2] || 5);
const rounds = Number(process.argv[3] || 30);

/* ---------- 最小 DOM mock ---------- */
function makeEl(tag) {
  const handlers = {};
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    dataset: {},
    value: '',
    _handlers: handlers,
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c, force) {
        if (force === undefined) { this._set.has(c) ? this._set.delete(c) : this._set.add(c); }
        else if (force) this._set.add(c); else this._set.delete(c);
      },
      contains(c) { return this._set.has(c); }
    },
    addEventListener(ev, fn) { (handlers[ev] ||= []).push(fn); },
    focus() {}, scrollIntoView() {}, setAttribute(k,v) {this[k]=v;},
    click() {
      // 模拟真实点击：新渲染的元素只触发本次渲染后绑定的 handler
      (handlers.click || []).forEach(fn => fn());
    }
  };
  return el;
}

let currentTableHTML = '';
let interactive = [];   // 本次渲染产生的可交互元素
const staticEls = new Map();

const tableEl = makeEl('div');
Object.defineProperty(tableEl, 'innerHTML', {
  get() { return currentTableHTML; },
  set(v) {
    currentTableHTML = v;
    interactive = [];
    // 重建 data-act / data-size 按钮
    const re = /<(button|input)[^>]*>/g;
    let m;
    while ((m = re.exec(v))) {
      const raw = m[0];
      const el = makeEl(m[1]);
      const am = raw.match(/data-act="([^"]+)"/); if (am) el.dataset.act = am[1];
      const sm = raw.match(/data-size="([^"]+)"/); if (sm) el.dataset.size = sm[1];
      const im = raw.match(/id="([^"]+)"/); if (im) el.id = im[1];
      const vm = raw.match(/value="([^"]*)"/); if (vm && m[1] === 'input') el.value = vm[1];
      interactive.push(el);
    }
  }
});
// 保留节点对象与监听器，模拟重答时摘除本手点评、返回时原样挂回。
Object.defineProperty(tableEl, 'childNodes', {get:()=>[{html:currentTableHTML,interactive}]});
tableEl.replaceChildren = snapshot => { currentTableHTML=snapshot.html; interactive=snapshot.interactive; };

tableEl.querySelector = sel => sel.startsWith('#') ? interactive.find(el => el.id === sel.slice(1)) : null;
tableEl.querySelectorAll = sel => document.querySelectorAll(sel);
global.document = {
  addEventListener() {},
  querySelector(sel) {
    if (sel === '#game-table') return tableEl;
    // 静态元素（#game-home 等）直接复用；id 选择器优先从最近渲染中找
    const byId = sel.startsWith('#') ? interactive.find(e => e.id === sel.slice(1)) : null;
    if (byId) return byId;
    if (!staticEls.has(sel)) staticEls.set(sel, makeEl('div'));
    return staticEls.get(sel);
  },
  querySelectorAll(sel) {
    if (sel.includes('data-act')) return interactive.filter(e => e.dataset.act);
    if (sel.includes('size-chips')) return interactive.filter(e => e.dataset.size);
    if (sel.includes('lib-link')) return [];
    return [];
  }
};

global.window = {};
global.localStorage = {
  _store: {},
  getItem(k) { return this._store[k] ?? null; },
  setItem(k, v) { this._store[k] = String(v); },
  removeItem(k) { delete this._store[k]; }
};
global.alert = (msg) => { console.log('[alert]', msg); };

const timers = [];
global.setTimeout = (fn) => { timers.push(fn); return timers.length; };
function flushTimers() {
  let guard = 0;
  while (timers.length && guard++ < 5000) timers.shift()();
}

/* ---------- 加载产品代码 ---------- */
for (const f of ['cards.js', 'range-core.js', 'store.js', 'table.js', 'evidence.js', 'observations.js', 'mentor-core.js', 'game-strategy.js', 'game.js', 'coaching.js']) {
  let source = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
  if (f === 'game.js') {
    // 只在隔离 mock 中构造短筹码局面；正式版仍从 100BB 开始，且没有测试状态入口。
    source = source.replace(/\}\)\(\);\s*$/, 'window.__snapshotFixture = { reset() { state = null; }, use(s) { state = s; render(); } };\n})();');
    assert.match(source, /window\.__snapshotFixture/);
  }
  (0, eval)(source);
}

/* ---------- 驱动对局 ---------- */
let stuck = 0, finished = 0;

function startMatch(hands) {
  window.__snapshotFixture.reset();
  const handsSel = makeEl('select');
  handsSel.value = String(hands);
  staticEls.set('#game-hands', handsSel);
  // renderHome 重建开始按钮；模拟页面也应丢弃上一场按钮的监听器。
  staticEls.set('#game-start', makeEl('button'));
  window.Game.renderHome();
  staticEls.get('#game-start').click();
}

// 点击前记录实际渲染的价格、位置、筹码、合法控件和快捷尺度；不是从快照倒推界面。
function observeDecision() {
  const heroHTML = currentTableHTML.match(/data-seat="0" data-position="([A-Z]+)"[^>]*>([\s\S]*?)data-seat="1"/);
  const boardHTML = currentTableHTML.split('class="board-area tv-board"')[1].split('class="tv-panel"')[0];
  assert.ok(heroHTML, '缺少玩家座位');
  const input = interactive.find(e => e.id === 'raise-amt');
  let suggested = null, presets = [];
  if (input) {
    // 无效输入后，原控件的 value 仍可能是玩家手动填写的金额；默认建议取渲染时的属性。
    const priorValue = input.value;
    suggested = Number(currentTableHTML.match(/id="raise-amt"[^>]*value="([^"]+)"/)[1]);
    presets = interactive.filter(e => e.dataset.size).map(e => { e.click(); return Number(input.value); });
    input.value = priorValue;
  }
  const callMatch = currentTableHTML.match(/data-act="call"><kbd>1<\/kbd><span>跟注 ([\d.]+) BB/);
  const betMatch = heroHTML[2].match(/本街 ([\d.]+) BB/);
  return {
    position: heroHTML[1],
    stack: Number(heroHTML[2].match(/class="tv-stack">([\d.]+) BB/)[1]),
    bet: betMatch ? Number(betMatch[1]) : 0,
    pot: Number(boardHTML.match(/class="tv-pot">[^]*?<strong>([\d.]+) BB/)[1]),
    boardCount: (boardHTML.match(/class="pcard /g) || []).length,
    callCost: callMatch ? Number(callMatch[1]) : 0,
    actions: interactive.filter(e => e.dataset.act).map(e => e.dataset.act),
    suggested, presets
  };
}

function checkDecision(action, ui, startStacks = [100,100,100,100,100,100]) {
  const ctx = window.Game.decisionContext(action);
  assert.ok(ctx, '新记录必须有可读取的行动前快照');
  const fact = window.MentorCore.decision(ctx);
  assert.deepEqual(ctx.seats.map(s => Math.round((s.stack + s.invested)*1e8)/1e8),startStacks);
  if (startStacks.every(n => n === 100)) {
    assert.ok(fact, '100 BB 实战的合法行动前信息应能用于主动复盘');
    assert.equal(fact.pot, ctx.pot);
    assert.deepEqual(fact.board,ctx.board);
    assert.equal(fact.callCost,ctx.callCost);
  } else {
    // 专测非标准起始筹码下的短跟规则，不能作为本产品每人 100 BB 的实战证据。
    assert.equal(fact, null);
  }
  assert.equal(ctx.position, ui.position);
  const rounded = n => Math.round(n * 10) / 10;
  for (const key of ['stack', 'bet', 'pot', 'callCost']) assert.equal(rounded(ctx[key]), ui[key], `${key} 与提交前界面不符`);
  assert.equal(ctx.board.length, ui.boardCount);
  assert.deepEqual(ctx.legal.actions, ui.actions);
  if (ctx.legal.raise) {
    assert.equal(ctx.legal.raise.suggested, ui.suggested);
    assert.deepEqual(ctx.legal.raise.presets, ui.presets);
    assert.equal(ctx.legal.raise.minExclusive, ctx.toCall);
    assert.equal(ctx.legal.raise.max, ctx.stack);
    assert.ok(ctx.legal.raise.presets.every(p => p > ctx.toCall && p <= ctx.stack));
  } else {
    assert.equal(ui.suggested, null);
    assert.equal(ui.presets.length, 0);
  }
  assert.equal(ctx.seats.reduce((sum, s) => sum + s.invested, 0), ctx.pot);
  assert.equal(Math.max(...ctx.seats.map(s => s.bet)) - ctx.bet, ctx.toCall);
  assert.equal(Math.min(ctx.toCall, ctx.stack), ctx.callCost);
  assert.equal(action.paid, action.type === 'call' ? ctx.callCost : action.type === 'raise' ? action.amount : 0);
  assert.equal(action.total, ctx.bet + action.paid);
  assert.ok(ctx.legal.actions.includes(action.type));
  assert.ok(ctx.pending.includes(0));
  assert.equal(ctx.history[0].type, 'blind');
  assert.equal(ctx.history[0].total, 0.5);
  assert.equal(ctx.history[1].type, 'blind');
  assert.equal(ctx.history[1].total, 1);
  assert.equal(ctx.hole.length, 2);
  assert.ok(ctx.seats.every(s => !('hole' in s)));
  assert.ok(!('type' in ctx) && !('paid' in ctx) && !('total' in ctx));
  assert.ok(!('deck' in ctx) && !('reveal' in ctx));
  return ctx;
}

function checkSettlement() {
  const pc = window.PokerCore;
  const seats = [20, 75, 100, 50, 0, 0].map((invested, idx) =>
    ({ idx, invested, folded: idx >= 3 }));
  assert.deepEqual(pc.buildSidePots(seats), [
    { amount: 80, eligible: [0, 1, 2] },
    { amount: 140, eligible: [1, 2] },
    { amount: 25, eligible: [2] }
  ]);

  // 所有人拿弱牌，固定 AI 选择弃牌。第一手玩家偷盲，第二手玩家弃牌。
  const firstRound = ['2s', '3d', '4s', '2h', '3s', '4c'];
  const secondRound = ['7h', '8c', '9d', '8s', '9c', 'Th'];
  const dealOrder = firstRound.concat(secondRound);
  const shuffle = pc.shuffle;
  const random = Math.random;
  const checkPositions = expected => {
    const seats = Array.from(currentTableHTML.matchAll(/data-seat="(\d)" data-position="([A-Z]+)"/g), m => [Number(m[1]), m[2]]);
    assert.deepEqual(seats, expected.map((position, idx) => [idx, position]));
    assert.match(currentTableHTML, /class="club-felt tv-felt/);
    assert.equal((currentTableHTML.match(/class="dealer-marker"/g) || []).length, 1);
  };
  const firstPositions = ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'];
  const secondPositions = ['CO', 'BTN', 'SB', 'BB', 'UTG', 'MP'];
  try {
    pc.shuffle = deck => deck.length === 52
      ? deck.filter(c => !dealOrder.includes(c)).concat(dealOrder.slice().reverse())
      : shuffle(deck);
    Math.random = () => 0.99;
    startMatch(2);
    flushTimers();
    checkPositions(firstPositions);
    const firstUI = observeDecision();
    interactive.find(el => el.id === 'raise-amt').value = '3';
    interactive.find(el => el.dataset.act === 'raise').click();
    flushTimers();
    checkPositions(firstPositions);
    interactive.find(el => el.id === 'hand-next').click();
    flushTimers();
    checkPositions(secondPositions);
    const secondUI = observeDecision();
    interactive.find(el => el.dataset.act === 'fold').click();
    flushTimers();
    checkPositions(secondPositions);
    interactive.find(el => el.id === 'hand-next').click();

    const match = window.Store.loadAll()[0];
    const [first, second] = match.details;
    const lineup = first.players.slice(1).map(p => [p.name, p.style]);
    assert.equal(new Set(lineup.map(p => p[1])).size, 4);
    assert.ok(lineup.some(p => p[1] === '松被动跟注站'));
    assert.deepEqual(second.players.slice(1).map(p => [p.name, p.style]), lineup);
    assert.equal(first.heroDelta, 1.5);
    assert.match(first.result, /你 赢得底池/);
    assert.equal(second.heroDelta, 0);
    assert.match(second.result, /你弃牌，AI.*赢得底池/);
    assert.equal(match.totalDelta, 1.5);
    assert.deepEqual(first.reviews.map(r => r.action.type), ['raise']);
    assert.deepEqual(second.reviews.map(r => r.action.type), ['fold']);
    assert.equal(match.goodActions, 1);
    assert.equal(match.badActions, 0);
    const firstCtx = checkDecision(first.reviews[0].action, firstUI);
    const secondCtx = checkDecision(second.reviews[0].action, secondUI);
    assert.equal(firstCtx.history.filter(a => a.idx === 0 && a.type !== 'blind').length, 0);
    assert.equal(secondCtx.history.filter(a => a.idx === 0 && a.type !== 'blind').length, 0);
    assert.deepEqual(firstCtx.board, []);
    assert.deepEqual(secondCtx.board, []);
    assert.equal(first.reviews[0].action.paid, 3);
  } finally {
    pc.shuffle = shuffle;
    Math.random = random;
  }
}

function checkSnapshotFixtures() {
  const pc = window.PokerCore;
  const names = ['你', 'AI·北', 'AI·东', 'AI·南', 'AI·西', 'AI·中'];
  const holes = [['As', 'Qs'], ['Kh', 'Qd'], ['4s', '5s'], ['7h', '7d'], ['Jc', 'Js'], ['6h', '6s']];
  function fixture({ dealerIdx, street, board, hero, opponentIdx, opponent, sbIdx, bbIdx, history }) {
    const seats = names.map((name, idx) => ({
      idx, name, isHero: idx === 0, hole: holes[idx].slice(), style: idx === 0 ? null : 'standard',
      stack: 100, invested: 0, bet: 0, folded: idx !== 0 && idx !== opponentIdx, allIn: false, lastAction: ''
    }));
    Object.assign(seats[0], hero);
    Object.assign(seats[opponentIdx], opponent);
    const deck = pc.newDeck().filter(c => !holes.flat().includes(c) && !board.includes(c));
    return {
      dealerIdx, sbIdx, bbIdx, street, board: board.slice(), deck, seats,
      handsTarget: 1, handsPlayed: 1, results: [], log: [], handLog: [], handOver: false, busy: false,
      heroActions: [], actionHistory: history, keyDecision: null, needAct: new Set([0]), toAct: 0
    };
  }
  const blind = fixture({ dealerIdx: 4, sbIdx: 5, bbIdx: 0, street: 'preflop', board: [],
    hero: { stack: 99, bet: 1, invested: 1 }, opponentIdx: 3, opponent: { stack: 97.5, bet: 2.5, invested: 2.5 },
    history: [{ street: 'preflop', idx: 3, position: 'CO', type: 'raise', total: 2.5 }] });
  Object.assign(blind.seats[5], { stack: 99.5, bet: 0.5, invested: 0.5 });
  window.__snapshotFixture.use(blind);
  const blindUI = observeDecision();
  interactive.find(e => e.id === 'raise-amt').value = '4';
  interactive.find(e => e.dataset.act === 'raise').click();
  const blindAction = blind.heroActions[0];
  const blindCtx = checkDecision(blindAction, blindUI);
  assert.equal(blindCtx.position, 'BB');
  assert.equal(blindCtx.bet, 1);
  assert.equal(blindCtx.stack, 99);
  assert.equal(blindCtx.toCall, 1.5);
  assert.equal(blindAction.paid, 4);
  assert.equal(blindAction.total, 5);
  assert.equal(blind.seats[0].bet, 5);
  assert.equal(blind.seats[0].stack, 95);
  // 解码结果不是存档引用，重答可安全复制/展示；历史前缀不因后续动作被修改。
  assert.equal(blindCtx.history.length, 3);
  blindCtx.hole[0] = '2c';
  blindCtx.history[0].total = 123;
  assert.deepEqual(blindAction.snapshot.hole, ['As', 'Qs']);
  assert.equal(blindAction.snapshot.history[0][3], 0.5);
  // 只取消本测试构造的 AI 等待回调；不影响产品/真实浏览器。
  timers.length = 0;

  const short = fixture({ dealerIdx: 0, sbIdx: 1, bbIdx: 2, street: 'flop', board: ['Ks', '8s', '3d'],
    hero: { stack: 4, bet: 0, invested: 3 }, opponentIdx: 5, opponent: { stack: 0, bet: 9, invested: 12, allIn: true },
    history: [
      { street: 'preflop', idx: 5, position: 'CO', type: 'raise', total: 3 },
      { street: 'preflop', idx: 0, position: 'BTN', type: 'call', total: 3 },
      { street: 'flop', idx: 5, position: 'CO', type: 'raise', total: 9 }
    ] });
  Object.assign(short.seats[1], { stack: 99.5, invested: 0.5 });
  Object.assign(short.seats[2], { stack: 99, invested: 1 });
  window.__snapshotFixture.use(short);
  const shortUI = observeDecision();
  assert.deepEqual(shortUI.actions, ['call', 'fold']);
  assert.match(currentTableHTML, /跟注 4 BB（全下）/);
  assert.match(currentTableHTML, /还差 9 BB.*后手只能跟注 4 BB/);
  interactive.find(e => e.dataset.act === 'call').click();
  const shortAction = short.results[0].reviews[0].action;
  const shortCtx = checkDecision(shortAction, shortUI, [7,100,100,100,100,12]);
  assert.equal(shortCtx.toCall, 9);
  assert.equal(shortCtx.callCost, 4);
  assert.equal(shortCtx.stack, 4);
  assert.equal(shortAction.paid, 4);
  assert.equal(shortAction.total, 4);
  assert.deepEqual(shortCtx.hole, ['As', 'Qs']);
  assert.deepEqual(shortCtx.board, ['Ks', '8s', '3d']);
  assert.equal(short.board.length, 5);
  assert.ok(short.handOver);
  assert.match(currentTableHTML, /<h3 class="r-head">你的操作：跟注 4 BB<\/h3>/);
  assert.equal(window.Game.decisionContext({ street: 'flop', board: ['Ks', '8s', '3d'], toCall: 9, pot: 16.5 }), null);
  assert.equal(window.Game.decisionContext({ ...shortAction, snapshot: { ...shortAction.snapshot, history: [null] } }), null);
}

function checkCoachingFlow() {
  const restore = require('./coaching-fixture').installRepresentative(window);
  const roots = () => JSON.stringify(localStorage._store);
  const before = roots();
  try {
    startMatch(1);
    flushTimers();
    for (const [type,paid] of [['call',2.5],['raise',9],['check',0],['raise',12.5]]) {
      if (type==='raise') interactive.find(e=>e.id==='raise-amt').value=String(paid);
      interactive.find(e=>e.dataset.act===type).click(); flushTimers();
    }
    assert.match(currentTableHTML,/整体合理，有条件项/);
    assert.match(currentTableHTML,/优先复盘：翻牌圈/);
    assert.ok(currentTableHTML.indexOf('整手判断')<currentTableHTML.indexOf('id="hand-reveal"'));
    assert.equal((currentTableHTML.match(/data-coach-show/g)||[]).length,4);
    const notes = currentTableHTML;
    const panel={hidden:true,innerHTML:''};
    const row={dataset:{coachHand:'0',coachRow:'1'},querySelector:()=>panel};
    const amount=Object.assign(makeEl('input'),{value:'9'}), error={textContent:''};
    tableEl.querySelector=sel=>sel==='[data-coach-amount]'?amount:sel==='[data-coach-error]'?error:makeEl();
    function click(dataset) {
      const btn=Object.assign(makeEl('button'),{dataset,textContent:'',setAttribute(k,v){this[k]=v;},closest(sel){return sel==='button'?this:sel==='[data-coach-row]'?row:null;}});
      tableEl.onclick({target:btn,stopPropagation(){}});
      return btn;
    }
    const show=click({coachShow:''});
    assert.equal(panel.hidden,false); assert.equal(show['aria-expanded'],'true');
    assert.match(panel.innerHTML,/本题首选.*跟注 3 BB/s);
    for (const phrase of [/24%/,/9 ÷ 47|9\/47/,/461/,/253/,/857.5/,/\+?2.06/]) assert.match(panel.innerHTML,phrase);
    assert.match(panel.innerHTML,/<details class="math-example">/);
    click({coachShow:''}); assert.equal(panel.hidden,true);
    click({coachRedo:''});
    assert.doesNotMatch(currentTableHTML,/hand-verdict|hand-reveal|coach-review|coach-comparison|加注到 9 BB|7♠|2♦/);
    assert.match(currentTableHTML,/回到 翻牌圈 的决定/);
    assert.equal((currentTableHTML.match(/data-coach-board>[\s\S]*?<\/div>/)[0].match(/class="pcard /g)||[]).length,3);
    assert.match(currentTableHTML,/CO.*下注 3 BB/);
    amount.value='3'; click({coachAct:'raise'}); assert.match(error.textContent,/合法操作/);
    assert.doesNotMatch(currentTableHTML,/coach-comparison/);
    click({coachAct:'call'});
    assert.match(currentTableHTML,/实战原行动[\s\S]*加注到 9 BB[\s\S]*本次重答[\s\S]*跟注 3 BB[\s\S]*本题首选[\s\S]*跟注 3 BB/);
    click({coachRetry:''}); assert.doesNotMatch(currentTableHTML,/coach-comparison|加注到 9 BB/);
    click({coachPoint:'2'}); assert.match(currentTableHTML,/回到 转牌圈 的决定/);
    assert.doesNotMatch(currentTableHTML,/coach-comparison|7♠/);
    click({coachBack:''}); assert.equal(currentTableHTML,notes);
    assert.equal(roots(),before,'重答未改变主备存储');
    interactive.find(e=>e.id==='hand-next').click();
    const record=window.Store.loadAll()[0];
    assert.deepEqual(record.details[0].reviews.map(r=>r.level),['reasonable','conditional','recommended','recommended']);
    assert.deepEqual(record.details[0].reviews.map(r=>r.action.paid),[2.5,9,0,12.5]);
    assert.equal(record.details[0].board,'Ks 8s 3d 2d 7s');
    assert.equal(record.score,90);
    assert.equal(record.details[0].heroDelta,25.5);
    assert.equal(window.Coaching.renderHand(record.details[0].reviews),notes.match(/(<div class="hand-verdict"[\s\S]*?)\s*<div class="coaching-controls">/)[1].trimEnd());
    assert.match(window.Coaching.renderHand([{grade:'good',title:'原点评标题',body:'旧版解释',theory:'旧理论'}]),/原点评标题[\s\S]*旧版解释[\s\S]*旧理论/);
    assert.doesNotMatch(window.Coaching.renderHand([{grade:'good',title:'旧点评'}]),/data-coach-redo|data-coach-show/);
    checkHistoryCoaching(record);
    // 同一固定发牌实际另开一手：翻牌只跟，不在快照中手工改数值。
    startMatch(1); flushTimers();
    for (const [type,paid] of [['call',2.5],['call',3],['check',0],['raise',6.5]]) {
      if (type==='raise') interactive.find(e=>e.id==='raise-amt').value=String(paid);
      interactive.find(e=>e.dataset.act===type).click(); flushTimers();
    }
    interactive.find(e=>e.id==='hand-next').click();
    const flat=window.Store.loadAll()[0].details[0];
    assert.deepEqual(flat.reviews.map(r=>r.action.paid),[2.5,3,0,6.5]);
    const turn=flat.reviews[2], ctx=window.Game.decisionContext(turn.action), lesson=window.Game.reviewDecision(ctx,turn.action);
    assert.equal(ctx.pot,12.5); assert.equal(lesson.preferred.type,'check');
    assert.equal(lesson.math.raise.paid,6.5); assert.equal(lesson.math.raise.pureBluffRate,6.5/19);
    const paragraph=lesson.steps.flatMap(s=>s.paragraphs).join(' ');
    assert.match(paragraph,/没有面对你的加注/); assert.match(paragraph,/9 ÷ 46/); assert.doesNotMatch(paragraph,/CO 跟到 9 BB/);
  } finally { restore(); }
}

function checkHistoryCoaching(record) {
  const realDoc=global.document, storage=JSON.stringify(localStorage._store);
  const oldGame={type:'game',title:'旧对局',hands:1,totalDelta:1,score:80,goodActions:1,badActions:0,details:[{handNo:1,heroHand:'AKs',aiHand:'QQ',result:'旧手牌',heroDelta:1,score:80,handLog:['旧日志'],reviews:[{grade:'good',title:'旧点评',body:'旧版正文',theory:'旧理论'}]}]};
  const legacy=[oldGame,
    {type:'quiz',title:'旧题库',avgScore:80,count:1,good:1,details:[{title:'旧题',category:'位置',catKey:'multiway',chosen:'call',best:'call',score:80,theory:'旧题说明'}]},
    {type:'draw',title:'旧听牌',avgScore:80,count:1,good:1,details:[{type:'outs',ok:true,score:80}]},
    {type:'range',title:'旧范围',avgScore:80,count:1,good:1,details:[{posKey:'BTN',actionKey:'open',score:80}]},
    {type:'drill',title:'旧场景',avgScore:80,count:1,good:1,details:[{title:'旧场景题',cat:'cbet',ok:true,score:80}]}];
  legacy.forEach(r=>window.Store.add(r));
  const baseline=JSON.stringify(localStorage._store);
  let html='', rows=[], panelHtml='', attached=true;
  const filters={type:{...makeEl(),value:'all'},range:{...makeEl(),value:'all'},clear:makeEl()};
  const list={};
  Object.defineProperty(list,'innerHTML',{get:()=>html,set(v){html=v;rows=Array.from(v.matchAll(/class="record" data-id="([^"]+)"/g),m=>Object.assign(makeEl(),{dataset:{id:m[1]}}));}});
  const panel={querySelector:()=>makeEl(),replaceChildren(snapshot){panelHtml=snapshot.html;attached=true;}};
  Object.defineProperties(panel,{innerHTML:{get:()=>panelHtml,set(v){panelHtml=v;attached=!v.includes('coach-analysis');}},childNodes:{get:()=>[{html:panelHtml}]}});
  global.document={querySelector(sel){if(sel==='#history-panel')return panel;if(sel==='#h-list')return list;if(sel==='#h-type')return filters.type;if(sel==='#h-range')return filters.range;if(sel==='#h-clear')return filters.clear;return makeEl();},querySelectorAll(sel){return sel==='.record'?rows:[];}};
  try {
    (0,eval)(fs.readFileSync(path.join(ROOT,'js/history.js'),'utf8'));
    window.History.render();
    function toggle(id,withinDetail=false) {
      const row=rows.find(r=>r.dataset.id===id);
      row._handlers.click[0]({target:{closest:()=>withinDetail?{}:null}});
    }
    for(const r of legacy){toggle(r.id); assert.match(html,/detail-body/); if(r.type==='game'){assert.match(html,/旧点评[\s\S]*旧版正文[\s\S]*旧理论/);assert.doesNotMatch(html,/data-coach-redo/);} toggle(r.id);}
    toggle(record.id);
    assert.match(html,/整体合理，有条件项/);
    assert.match(html,/完整行动日志/);
    const oldHtml=html;
    toggle(record.id,true); assert.equal(html,oldHtml,'日志/内层控件点击不应折叠外层记录');
    const answer={hidden:true,innerHTML:''}, row={dataset:{coachHand:'0',coachRow:'1'},querySelector:()=>answer};
    const btn=d=>({dataset:d,setAttribute(){},closest(sel){return sel==='button'?this:row;},focus(){},scrollIntoView(){}});
    const press=d=>panel.onclick({target:btn(d),stopPropagation(){}});
    press({coachShow:''}); assert.match(answer.innerHTML,/本题首选[\s\S]*跟注 3 BB/);
    press({coachRedo:''}); assert.equal(attached,false);assert.doesNotMatch(panelHtml,/训练诊断|手牌结果|coach-comparison|7♠/);
    press({coachAct:'call'}); assert.match(panelHtml,/实战原行动[\s\S]*加注到 9 BB/);
    press({coachBack:''}); assert.equal(attached,true);
    assert.equal(JSON.stringify(localStorage._store),baseline,'历史重答不可写入存储');
    const previousLibrary=window.Library;
    let opened;
    window.Library={open:(chapter,options)=>{opened={chapter,options};}};
    press({coachLib:'gto'}); assert.deepEqual(opened,{chapter:'gto',options:{returnView:'history',returnLabel:'历史复盘'}});
    window.Library=previousLibrary;
    window.History.render(); assert.match(html,/整体合理，有条件项/);
  } finally { global.document=realDoc; localStorage._store=JSON.parse(storage); }
}

checkSettlement();
console.log('分层底池、偷盲盈亏与连续两手独立点评通过');
console.log('连续两手实战、结算的六个固定座位编号与轮转位置标签通过');
checkSnapshotFixtures();
console.log('行动前快照：盲位已投、加到/追加、全下短跟、提前结束与旧记录降级通过');
checkCoachingFlow();
console.log('固定 AQ 实战 → 直接答案 → 深层算例 → 盲重答/重试/切街 → 返回手记 → 总结存档 → 历史一致/旧五类/日志点击及不写存储；另开一手翻牌平跟/转牌重算通过');

let checkedDecisions = 0;
for (let round = 0; round < rounds; round++) {
  startMatch(handsTarget);
  const observations = [];

  let steps = 0;
  const MAX = 3000;
  while (steps++ < MAX) {
    flushTimers();
    if (currentTableHTML.includes('本场对局结束')) {
      const saved = window.Store.loadAll()[0];
      let decisionIdx = 0;
      for (const hand of saved.details) {
        hand.reviews.forEach((r, i) => {
          const ctx = checkDecision(r.action, observations[decisionIdx++]);
          const lesson = window.Game.reviewDecision(ctx, r.action);
          assert.ok(lesson && r.level, '新对局的评分必须来自同一份行动前教学判断');
          assert.equal(r.level, lesson.level);
          assert.equal(r.grade, lesson.grade);
          assert.equal(r.body, lesson.body);
          const previous = ctx.history.filter(a => a.idx === 0 && a.type !== 'blind');
          assert.deepEqual(previous.map(a => [a.street, a.type, a.total]), hand.reviews.slice(0, i).map(rv => [rv.action.street, rv.action.type, rv.action.total]));
        });
      }
      assert.equal(decisionIdx, observations.length);
      checkedDecisions += decisionIdx;
      finished++;
      break;
    }

    const btns = interactive.filter(e => e.dataset.act);
    if (btns.length) {
      const observed = observeDecision();
      const beforeHTML = currentTableHTML;
      // raise 时给合法输入：追加额 > 当前跟注额（从按钮文本解析"跟注 XBB"）
      const input = interactive.find(e => e.id === 'raise-amt');
      if (input) {
        const callBtn = btns.find(b => b.dataset.act === 'call');
        const cm = callBtn && currentTableHTML.match(/data-act="call"><kbd>1<\/kbd><span>跟注 ([\d.]+) BB/);
        const toCall = cm ? Number(cm[1]) : 0;
        input.value = String(toCall + 2 + Math.floor(Math.random() * 6));
      }
      btns[Math.floor(Math.random() * btns.length)].click();
      if (currentTableHTML !== beforeHTML) observations.push(observed);
      continue;
    }
    // 无按钮：若有"下一手/总结"按钮（id 型）也点掉
    const next = interactive.find(e => e.id === 'hand-next' || e.id === 'gm-again');
    if (next) { next.click(); continue; }

    // 既无按钮也无定时器 → 卡死
    if (!timers.length) {
      stuck++;
      console.log(`✗ [round ${round}] 卡死 @step ${steps}，最后 300 字符：`);
      console.log(currentTableHTML.slice(-300).replace(/\s+/g, ' '));
      break;
    }
  }
  if (steps >= MAX) { stuck++; console.log(`✗ [round ${round}] 超步数上限（疑似死循环）`); }
}

// 对本轮真实生成的模拟记录作 500 条代表性体积估算，并在同一份纯内存存储验证主备键和上限。
function checkSnapshotStorage() {
  const samples = window.Store.loadAll();
  const representative = samples.filter(r => r.hands === handsTarget);
  const pool = representative.length ? representative : samples;
  const cohort = Array.from({ length: 500 }, (_, i) => ({ ...pool[i % pool.length], id: `sample-${i}` }));
  function withoutSnapshots(records) {
    const copy = JSON.parse(JSON.stringify(records));
    for (const record of copy.filter(r => r.type === 'game')) for (const hand of record.details) for (const r of hand.reviews) {
      delete r.action.snapshot; delete r.action.paid; delete r.action.total;
    }
    return copy;
  }
  const legacy = withoutSnapshots(cohort);
  const json = JSON.stringify(cohort);
  const legacyJSON = JSON.stringify(legacy);

  // 不使用用户历史：假设五类各占 20%；前四类采用各自首页默认题数与实际字段。
  (0, eval)(fs.readFileSync(path.join(ROOT, 'js', 'questions.js'), 'utf8'));
  const { QUESTIONS, CATEGORIES } = window.QuizData;
  const quizDetails = QUESTIONS.slice(0, 10).map(q => {
    const best = q.options.reduce((a, b) => b.score > a.score ? b : a);
    return { qid: q.id, title: q.title, category: CATEGORIES[q.category], catKey: q.category, difficulty: q.difficulty,
      chosen: best.key, best: best.key, score: best.score, theory: q.theory.name };
  });
  const drawDetails = Array.from({ length: 10 }, (_, i) => ({ type: ['outs', 'rule', 'odds'][i % 3], ok: true, timedOut: false, score: 90, street: i % 2 ? 'flop' : 'turn' }));
  const drillDetails = [
    ['dr-pf-01', 'preflop', '枪口开池后的按钮 3Bet：你拿 KQo'],
    ['dr-pf-02', 'preflop', '大盲防守：面对按钮 2BB 小开池的 76s'],
    ['dr-cb-01', 'cbet', 'K 高干燥面：顶对顶踢脚的持续下注'],
    ['dr-cb-02', 'cbet', 'J♠9♠8♥ 湿润面：超对 AA 的下注决策'],
    ['dr-cb-03', 'cbet', '8♣4♦2♦ 低张面：两高张的过牌选择']
  ].map(([id, cat, title]) => ({ id, cat, title, ok: true, timedOut: false, score: 90 }));
  const rangeDetails = Array.from({ length: 10 }, (_, i) => ({ posKey: ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB'][i % 6],
    actionKey: window.RangeCore.ACTIONS[i % window.RangeCore.ACTIONS.length].key, score: 85, precision: 85, recall: 85 }));
  const other = [
    ['quiz', '题库训练', quizDetails], ['draw', '听牌特训', drawDetails], ['drill', '场景特训', drillDetails], ['range', '范围测验', rangeDetails]
  ].map(([type, title, details]) => ({ type, title: `${title} ${details.length} 题`, avgScore: 90, count: details.length, good: details.length, details }));
  const mixed = Array.from({ length: 500 }, (_, i) => ({ ...(i % 5 === 0 ? pool[(i / 5) % pool.length] : other[i % 5 - 1]), id: `mixed-${i}`, ts: Date.now() }));
  const mixedJSON = JSON.stringify(mixed), mixedLegacyJSON = JSON.stringify(withoutSnapshots(mixed));

  const mainKey = 'poker_trainer_records_v1', backupKey = mainKey + '_backup';
  // 模拟已有历史记录：追加新记录，不修改原始条目。该 localStorage 是本文件内存对象。
  const seed = JSON.stringify(mixed.slice(0, 499));
  localStorage.setItem(mainKey, seed);
  localStorage.setItem(backupKey, seed);
  window.Store.add(JSON.parse(JSON.stringify(pool[0])));
  assert.equal(window.Store.loadAll().length, 500);
  assert.equal(localStorage.getItem(mainKey), localStorage.getItem(backupKey));
  assert.deepEqual(window.Store.loadAll().slice(1), mixed.slice(0, 499));
  window.Store.add(JSON.parse(JSON.stringify(pool[0])));
  assert.equal(window.Store.loadAll().length, 500);
  assert.equal(localStorage.getItem(mainKey), localStorage.getItem(backupKey));
  assert.equal(window.Store.loadAll().at(-1).id, 'mixed-497');
  // 同一旧记录的 action 可继续读取其原有字段，不存在完整快照时不给重答入口。
  localStorage.setItem(mainKey, JSON.stringify([legacy[0]]));
  localStorage.setItem(backupKey, JSON.stringify([legacy[0]]));
  assert.deepEqual(window.Store.loadAll()[0], legacy[0]);
  assert.equal(window.Game.decisionContext(legacy[0].details.flatMap(h => h.reviews)[0].action), null);
  console.log(`500 条代表六人桌记录（每场 ${handsTarget} 手，${pool.length} 个模拟样本）：UTF-8 主键 ${Buffer.byteLength(json)} 字节，旧格式 ${Buffer.byteLength(legacyJSON)} 字节，新增 ${Buffer.byteLength(json) - Buffer.byteLength(legacyJSON)} 字节；UTF-16 主备合计约 ${json.length * 4} 字节（模拟存储，不代表浏览器配额）。主备键、500条裁剪、旧记录均通过。`);
  console.log(`500 条混合代表记录（五类各100条，非真实比例）：UTF-8 主键 ${Buffer.byteLength(mixedJSON)} 字节，旧格式 ${Buffer.byteLength(mixedLegacyJSON)} 字节，新增 ${Buffer.byteLength(mixedJSON) - Buffer.byteLength(mixedLegacyJSON)} 字节；UTF-16 主备合计约 ${mixedJSON.length * 4} 字节。`);
}
checkSnapshotStorage();
console.log(`随机对局 ${checkedDecisions} 次行动的界面、行动前快照与教练事实逐项吻合。`);

console.log(`\n=== 结果：${rounds} 场中 ${finished} 场正常结束，${stuck} 场卡死 ===`);
process.exit(stuck ? 1 : 0);
