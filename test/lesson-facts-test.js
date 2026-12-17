'use strict';
const assert = require('node:assert/strict');
global.window = {};
require('../js/cards');
require('../js/questions');
const {PokerCore:pc, QuizData:{QUESTIONS}} = window;
function cards(text) {
  return (text?.match(/[2-9TJQKA][♠♥♦♣]/g)||[]).map(c=>c[0]+'shdc'['♠♥♦♣'.indexOf(c[1])]);
}
for (const {id,scenario} of QUESTIONS) {
  const hole = cards(scenario.heroHand), board = cards(scenario.board);
  if (hole.length !== 2 || board.length < 3) continue;
  const all = [...hole,...board];
  assert.equal(new Set(all).size,all.length,id);
  const category = {'gt-01':5,'gt-03':0,'sz-06':8,'mw-03':0}[id];
  if (category !== undefined) assert.equal(pc.evaluate7(all).category,category,id);
  const outs = {'sz-02':4,'gt-02':4,'gt-04':9,'mw-03':0,'mw-04':12}[id];
  if (outs !== undefined) assert.equal(pc.countOuts(hole,board).outs,outs,id);
}
console.log('具体题面无重复牌，同花、阻断牌、同花顺及听牌并集通过');
