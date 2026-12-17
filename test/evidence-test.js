/* node test/evidence-test.js。仅在 VM 中使用内存存储，重新加载脚本模拟重开页面。 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const MAIN = 'poker_trainer_records_v1';
const BACKUP = MAIN + '_backup';
const DRAFT = 'poker_trainer_draft_v1';
const PREFS = 'poker_trainer_preferences_v1';
const FAVORITES = 'poker_trainer_favorites_v1';
const copy = x => JSON.parse(JSON.stringify(x));

function fixture(seed = {}) {
  const data = { ...seed }, warnings = [], writes = [];
  const storage = {
    data, warnings, writes,
    getItem(key) {
      if (key === this.blockRead) throw new Error('SecurityError');
      return data[key] ?? null;
    },
    setItem(key, value) {
      if (key === this.blockWrite) throw new Error('QuotaExceededError');
      writes.push(key);
      data[key] = value;
    },
    removeItem(key) {
      if (key === this.blockWrite) throw new Error('SecurityError');
      writes.push(key);
      delete data[key];
    },
    open() {
      const window = { dispatchEvent(event) {
        assert.equal(event.type, 'storage-warning');
        assert.match(event.detail, /[一-龥]/);
        warnings.push(event.detail);
      } };
      class CustomEvent {
        constructor(type, { detail }) { this.type = type; this.detail = detail; }
      }
      const ctx = vm.createContext({ window, localStorage: storage, CustomEvent });
      for (const file of ['cards', 'range-core', 'store', 'evidence', 'game-strategy', 'game']) {
        vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js', file + '.js'), 'utf8'), ctx);
      }
      return window;
    }
  };
  return storage;
}

const legacy = [
  ['quiz', { qid: 'q1', chosen: 'fold', best: 'call', score: 0 }],
  ['draw', { type: 'outs', timedOut: true, score: 0, ok: false }],
  ['range', { posKey: 'BTN', actionKey: 'open', score: 75, recall: 90, precision: 70 }],
  ['drill', { id: 'd1', timedOut: false, score: 90, ok: true }],
  ['game', { aiHand: 'QQ', reviews: [{ grade: 'good', theory: '旧理论' }] }]
].map(([type, detail], i) => ({ id: 'old-' + i, ts: 99 - i, type, details: [detail] }));
const raw = JSON.stringify(legacy, null, 1);
const seed = { [MAIN]: raw, [BACKUP]: raw };
const session = (sessionId, details) => ({
  type: 'drill', sessionId, title: '同手牌换翻牌', count: details.length, details
});

{
  const db = fixture();
  const { Store, Evidence: e } = db.open();
  assert.equal(Store.stats().total, 0);
  assert.equal(e.loadDraft(), null);
  assert.equal(e.favorites().length, 0);
  assert.deepEqual(copy(e.preferences()), {});
  assert.notEqual(e.newSession(), e.newSession());
  assert.deepEqual(db.writes, []);
  assert.deepEqual(db.warnings, []);
  const old = fixture(seed);
  for (let i = 0; i < 2; i++) {
    const { Store, Evidence } = old.open();
    const records = Store.loadAll();
    assert.deepEqual(copy(records), legacy);
    assert.equal(Store.stats().total, 5);
    for (const record of records) {
      const [row] = Evidence.read(record);
      assert.equal(row.ref.sessionId, record.id);
      assert.equal(row.detail, record.details[0]);
      for (const key of ['answered', 'hintUsed', 'timed', 'elapsedMs', 'v']) assert.equal(row[key], null);
      assert.equal(row.timedOut, row.detail.timedOut ?? null);
      assert.equal(Evidence.context(record, row.ref), null);
    }
  }
  assert.deepEqual(old.data, seed);
  assert.deepEqual(old.writes, []);
  assert.deepEqual(old.warnings, []);
  console.log('通过：初次打开、五类旧记录重开零写入、缺失证据为未知');
}

{
  const db = fixture(seed);
  const e = db.open().Evidence, sessionId = e.newSession();
  const draft = { sessionId, type: 'drill', order: [2, 0, 1], remainingMs: 7100, chosenIndex: 0, paused: true };
  assert.ok(e.saveDraft(draft));
  assert.deepEqual(copy(db.open().Evidence.loadDraft()), draft);
  assert.equal(e.saveDraft({ ...draft, sessionId: 'another' }), false);
  assert.equal(e.clearDraft('another'), false);
  assert.equal(e.saveDraft({ ...draft, type: 'game', deck: ['As'] }), false);
  assert.deepEqual(copy(e.loadDraft()), draft);
  const details = [
    { answered: true, timedOut: false, hintUsed: false, timed: false, elapsedMs: 0, chosenIndex: 0 },
    { answered: true, timedOut: false, hintUsed: true, timed: true, elapsedMs: 1200, chosenIndex: 2 },
    { answered: false, timedOut: true, hintUsed: true, timed: true, elapsedMs: 15000 },
    { answered: false, timedOut: false, hintUsed: false, timed: false, elapsedMs: 200 }
  ];
  const group = session(sessionId, details);
  db.blockWrite = MAIN;
  assert.equal(e.commit(group), null);
  assert.match(db.warnings.at(-1), /未保存/);
  assert.equal(db.data[MAIN], raw);
  assert.equal(db.data[BACKUP], raw);
  assert.deepEqual(copy(e.loadDraft()), draft);
  db.blockWrite = DRAFT; // 模拟历史写入与移除草稿之间被打断
  const saved = e.commit(group);
  assert.ok(saved.id && saved.ts && saved.v === 2);
  assert.match(db.warnings.at(-1), /未能移除/);
  assert.ok(db.data[DRAFT]);
  const reopened = db.open();
  assert.equal(reopened.Evidence.loadDraft(), null);
  db.blockWrite = null;
  const repeat = reopened.Evidence.commit({ ...group, title: '重复提交' });
  assert.equal(repeat.id, saved.id);
  assert.equal(repeat.title, saved.title);
  assert.ok(!db.data[DRAFT]);
  assert.equal(db.writes.filter(k => k === MAIN).length, 1);
  assert.equal(db.data[MAIN], db.data[BACKUP]);
  const rows = reopened.Evidence.read(repeat);
  assert.deepEqual(copy(rows.map(({ ref }) => ref.index)), [0, 1, 2, 3]);
  rows.forEach((row, i) => {
    for (const key of ['answered', 'timedOut', 'hintUsed', 'timed', 'elapsedMs']) {
      assert.equal(row[key], details[i][key]);
    }
  });
  assert.equal(reopened.Store.loadAll().length, 6);
  assert.deepEqual(copy(reopened.Store.loadAll().slice(1)), legacy);
  assert.ok(e.commit({ ...group, sessionId: e.newSession() }));
  assert.equal(reopened.Store.loadAll().length, 7);
  console.log('通过：草稿恢复与保护、可重试配额失败、跨重开防重复、已答/未答/提示/超时/用时');
}

{
  for (const main of [null, '{', '{}', '[null]']) {
    const db = fixture({ ...seed, [MAIN]: main });
    assert.deepEqual(copy(db.open().Store.loadAll()), legacy);
    assert.equal(db.data[BACKUP], raw);
    assert.deepEqual(JSON.parse(db.data[MAIN]), legacy);
    assert.deepEqual(db.writes, [MAIN]);
  }
  const empty = fixture({ ...seed, [MAIN]: '[]' });
  assert.equal(empty.open().Store.loadAll().length, 0);
  assert.deepEqual(empty.writes, []);
  const locked = fixture(seed);
  locked.blockRead = MAIN;
  assert.equal(locked.open().Store.add({ type: 'quiz' }), null);
  assert.deepEqual(locked.data, seed);
  assert.match(locked.warnings.at(-1), /读取/);
  const damaged = fixture({ [MAIN]: '{', [BACKUP]: 'null' });
  assert.equal(damaged.open().Store.add({ type: 'quiz' }), null);
  assert.deepEqual(damaged.writes, []);
  assert.match(damaged.warnings.at(-1), /保留/);
  const blocked = fixture({ ...seed, [MAIN]: '{' });
  blocked.blockWrite = MAIN;
  assert.deepEqual(copy(blocked.open().Store.loadAll()), legacy);
  assert.match(blocked.warnings.at(-1), /恢复失败/);
  assert.deepEqual(blocked.writes, []);
  const stale = fixture(seed);
  stale.blockWrite = BACKUP;
  assert.ok(stale.open().Store.add({ type: 'quiz' }));
  assert.equal(stale.open().Store.loadAll().length, 6);
  assert.match(stale.warnings.at(-1), /备份更新失败/);
  assert.equal(stale.data[BACKUP], raw);
  const full = Array.from({ length: 500 }, (_, i) => ({ ...legacy[i % 5], id: 'r' + i }));
  const db = fixture({ [MAIN]: JSON.stringify(full) });
  const saved = db.open().Evidence.commit(session('new', [{ answered: true }]));
  assert.deepEqual(JSON.parse(db.data[MAIN]), [copy(saved), ...full.slice(0, 499)]);
  assert.equal(db.data[MAIN], db.data[BACKUP]);
  console.log('通过：备份恢复、空主键优先、损坏或拒读保护、备份更新失败、500 条裁剪');
}

{
  const db = fixture(seed);
  const e = db.open().Evidence;
  const ref = { sessionId: 'match', index: 2, decision: 0 };
  assert.ok(e.setFavorite({ ...ref, secret: '丢弃多余字段' }, true));
  assert.ok(e.setFavorite(ref, true));
  assert.deepEqual(copy(db.open().Evidence.favorites()), [ref]);
  assert.equal(e.isFavorite({ ...ref, decision: null }), false);
  assert.ok(e.setPreferences({ demo: true }));
  assert.ok(e.setPreferences({ timed: false }));
  assert.deepEqual(copy(db.open().Evidence.preferences()), { demo: true, timed: false });
  for (const [key, attempt] of [
    [FAVORITES, () => e.setFavorite(ref, false)],
    [PREFS, () => e.setPreferences({ timed: true })],
    [DRAFT, () => e.saveDraft({ sessionId: 'group', type: 'draw' })]
  ]) {
    db.blockWrite = key;
    const before = copy(db.data);
    assert.equal(attempt(), false);
    assert.match(db.warnings.at(-1), /未能保存/);
    assert.deepEqual(db.data, before);
  }
  db.blockWrite = null;
  assert.ok(e.setFavorite(ref, false));
  assert.equal(e.isFavorite(ref), false);
  assert.ok(e.clearFavorites());
  assert.ok(!db.data[FAVORITES]);
  db.data[PREFS] = '{';
  assert.equal(e.setPreferences({ demo: false }), false);
  assert.equal(db.data[PREFS], '{');
  assert.equal(db.data[MAIN], raw);
  assert.equal(db.data[BACKUP], raw);
  console.log('通过：独立键、收藏仅存定位、偏好合并、辅助数据损坏与配额保护');
}

{
  const db = fixture(seed);
  const action = {
    street: 'turn', board: ['Jc', '8c', '3d', '2h'], type: 'call', toCall: 5, pot: 14.5, paid: 5,
    snapshot: {
      v: 1, dealer: 0, hole: ['Ac', 'Qc'], callCost: 5,
      seats: [[null, 95.5, 0, 4.5, 4], [1, 99.5, 0, 0.5, 1], [3, 90.5, 5, 9.5, 0],
        [2, 100, 0, 0, 1], [1, 100, 0, 0, 1], [0, 100, 0, 0, 1]],
      history: [[0, 1, 0, 0.5], [0, 2, 0, 1], [0, 0, 4, 2.5], [0, 2, 3, 2.5],
        [1, 2, 2, 0], [1, 0, 4, 2], [1, 2, 3, 2], [2, 2, 4, 5]],
      legal: { actions: ['call', 'raise', 'fold'], raise: { minExclusive: 5, max: 95.5, suggested: 15, presets: [10, 13, 19.5, 29] } }
    }
  };
  const hand = { handNo: 1, board: 'Jc 8c 3d 2h 9c', heroDelta: 10, reviews: [{ action, grade: 'good' }] };
  const e = db.open().Evidence;
  const game = e.commit({ type: 'game', sessionId: 'match', details: [hand, { ...hand, handNo: 2 }, { ...hand, handNo: 3 }] });
  const before = copy(db.data);
  const rows = e.read(game);
  assert.deepEqual(copy(rows.map(r => [r.ref.index, r.ref.decision])), [[0, 0], [1, 0], [2, 0]]);
  const ref = rows[1].ref;
  const ctx = e.context(game, ref);
  assert.deepEqual(copy(ctx.board), action.board);
  assert.equal(ctx.pot, 14.5);
  assert.equal(ctx.callCost, 5);
  assert.equal(ctx.callCost / (ctx.pot + ctx.callCost), 5 / 19.5);
  assert.doesNotMatch(JSON.stringify(ctx), /9c|grade|heroDelta|paid|reviews/);
  game.details[1].board = 'Jc 8c 3d 2h Kh';
  game.details[1].heroDelta = -10;
  game.details[1].reviews[0].grade = 'bad';
  assert.deepEqual(e.context(game, ref), ctx);
  assert.equal(e.context(game, { ...ref, sessionId: 'other' }), null);
  assert.equal(e.context(game, { ...ref, decision: 1 }), null);
  delete action.snapshot;
  assert.equal(e.context(game, ref), null);
  assert.deepEqual(db.data, before);
  console.log('通过：三手决策引用、行动前上下文隔离、缺快照无重建、读取主备零写入');
}
