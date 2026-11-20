// 在相同的 100 个等距随机取值上比较实际策略，避免随机抽样影响回归结果。
'use strict';
const assert = require('node:assert/strict');
global.window = {};
require('../js/cards.js');
require('../js/range-core.js');
require('../js/game-strategy.js');
const strategy = window.GameStrategy;
function actionCounts(context) {
  const counts = { fold: 0, call: 0, raise: 0, check: 0 };
  for (let i = 0; i < 100; i++) {
    const [action, amount] = strategy.decide(context, (i + 0.5) / 100);
    counts[action]++;
    if (action === 'raise') {
      assert.ok(amount > context.toCall && amount <= context.maxPay);
      assert.ok(amount >= context.toCall + context.minRaise || amount === context.stack);
    }
  }
  return counts;
}
const open = { idx: 0, position: 'BTN', inPosition: true, style: 'standard', hole: ['Kh', '5h'],
  board: [], street: 'preflop', history: [], players: 6, pot: 1.5, bet: 0, toCall: 1,
  stack: 100, maxPay: 100, canRaise: true, minRaise: 1 };
const openRaise = { idx: 1, position: 'UTG', street: 'preflop', type: 'raise', total: 2.5 };
const threeBet = { idx: 2, position: 'CO', street: 'preflop', type: 'raise', total: 8 };
assert.ok(actionCounts(open).raise > 80);
assert.equal(actionCounts({ ...open, inPosition: false, position: 'UTG' }).fold, 100);
assert.equal(actionCounts({ ...open, history: [openRaise, threeBet], toCall: 8, minRaise: 5.5, pot: 12 }).fold, 100);
const facingOpen = { ...open, hole: ['Ah', '5h'], history: [openRaise], toCall: 2.5, minRaise: 1.5, pot: 4 };
assert.ok(actionCounts(facingOpen).raise < actionCounts({ ...facingOpen, history: [{ ...openRaise, position: 'CO' }] }).raise);
assert.ok(actionCounts({ ...open, style: 'station' }).call > actionCounts({ ...open, style: 'loose' }).call);

const bet = { street: 'flop', idx: 1, position: 'BTN', type: 'raise', total: 5 };
const flop = { ...open, position: 'BB', inPosition: false, hole: ['Js', 'Ts'], board: ['9s', '8s', '2d'],
  street: 'flop', previousStreet: 'preflop', players: 2, stack: 95, maxPay: 95, pot: 15, toCall: 5,
  minRaise: 5, history: [{ street: 'flop', idx: 0, position: 'BB', type: 'check', total: 0 }, bet] };
assert.equal(window.PokerCore.countOuts(flop.hole, flop.board).outs, 15);
const combo = actionCounts(flop);
const air = actionCounts({ ...flop, hole: ['5h', '3c'] });
assert.ok(combo.call > 0 && combo.raise > 0 && combo.fold === 0);
assert.equal(air.fold, 100);
console.log('9♠ 8♠ 2♦，10BB 池面对 5BB：J♠ T♠', combo, '；5♥ 3♣', air);
const loose = actionCounts({ ...flop, style: 'loose' });
const station = actionCounts({ ...flop, style: 'station' });
assert.ok(loose.raise > combo.raise && combo.raise > station.raise && station.call > loose.call);
console.log('同一双听牌：松凶', loose, '；松被动跟注站', station);
assert.ok(actionCounts({ ...flop, players: 4 }).raise < combo.raise);
assert.ok(actionCounts({ ...flop, inPosition: true }).raise > combo.raise);
assert.equal(actionCounts({ ...flop, canRaise: false, maxPay: 5 }).call, 100);

const dry = { ...flop, hole: ['6c', '3h'], board: ['As', '8d', '2c'],
  toCall: 0, minRaise: 1, inPosition: true, history: [openRaise] };
// 两张无直接听牌的底牌；上一街自己加注，干燥面延续下注比跟注者主动偷池频繁。
assert.ok(actionCounts({ ...dry, history: [{ ...openRaise, idx: 0 }] }).raise > actionCounts(dry).raise);
const river = { ...flop, street: 'river', previousStreet: 'turn', board: ['9s', '8s', '2d', 'Kh', '4c'],
  hole: ['9h', '7c'], history: [{ ...bet, street: 'river' }] };
assert.equal(actionCounts({ ...river, hole: flop.hole }).fold, 100);
const again = { ...river, history: [{ ...bet, street: 'turn' }, ...river.history] };
assert.ok(actionCounts(again).call < actionCounts(river).call);
assert.ok(actionCounts({ ...again, style: 'station' }).call > actionCounts(again).call);
const sharedDraw = { ...flop, street: 'turn', previousStreet: 'flop', board: ['9s','8s','2s','4s'],
  hole: ['Kc','5d'], history: [{ ...bet, street: 'turn' }] };
assert.equal(actionCounts(sharedDraw).fold, 100);
// 同样的暗三条，在干燥河牌能继续；四同花河牌、多人池、面对超池注时可以放弃。
const set = { ...river, hole: ['9h', '9c'], players: 3, toCall: 20, pot: 32, minRaise: 20,
  history: [{ ...bet, street: 'river', total: 20 }] };
assert.equal(actionCounts(set).fold, 0);
assert.equal(actionCounts({ ...set, board: ['9s','8s','2d','Ks','4s'] }).fold, 100);
const sharedNuts = { ...river, hole: ['2c','3c'], board: ['As','Kh','Qd','Jc','Ts'] };
assert.equal(actionCounts(sharedNuts).call, 100);
console.log('通过位置、开池与再加注、多人池、持续下注、公共听牌及全下检查。');
