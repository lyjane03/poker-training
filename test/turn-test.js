// 双路线经正式控件下注、重答。唯一变动是河牌，转牌输入必须完全一致。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {withBrowser} = require('./browser');

function deal(river) {
  const sequence = ['2c','Jh','4h','5c','Kh','Ac','4c','5d','6h','9d','Qd','Qc','Jc','8c','3d','2h',river];
  const original = PokerCore.shuffle;
  PokerCore.shuffle = deck => deck.length === 52
    ? deck.filter(c => !sequence.includes(c)).concat(sequence.slice().reverse()) : original(deck);
  GameStrategy.newLineup = () => ['tight','station','loose','tight','standard'];
  GameStrategy.decide = s => {
    if (s.idx !== 2) return ['fold',0];
    if (s.street === 'turn' && !s.bet) return ['raise',5];
    return s.toCall ? ['call',s.toCall] : ['check',0];
  };
}

const output = process.argv[2];
async function run() {
  const cases = [];
  for (const river of ['7c','7s']) {
    await withBrowser(async ({c,click,key,evaluate,until,navigateTrainer,resize,shot}) => {
      await resize(river === '7c' ? 1440 : 390, 900);
      await c('Page.addScriptToEvaluateOnNewDocument',{source:
        'const wait=window.setTimeout;window.setTimeout=(fn,t,...args)=>wait(fn,Math.min(t,20),...args);'});
      await navigateTrainer();
      await click('.tab[data-view=game]');
      await evaluate(`(${deal.toString()})("${river}"); const count=document.querySelector('#game-hands');
        count.add(new Option('单手测试','1'));count.value=1;true`);
      await click('#game-start');
      for (const [act,amount] of [['raise',2.5],['raise',2],['call'],['check']]) {
        const selector = '.action-buttons [data-act='+act+']';
        await until(`!!document.querySelector("${selector}")`);
        if (amount) await evaluate(`document.querySelector('#raise-amt').value=${amount}`);
        await key(selector);
      }
      await until('!!document.querySelector("#hand-next")');
      await click('#hand-next');
      const data = await evaluate(`(() => {
        const r=Store.loadAll()[0], a=r.details[0].reviews[2].action;
        const ctx=Evidence.context(r,{sessionId:r.sessionId||r.id,index:0,decision:2});
        return {ctx,net:r.totalDelta,math:Game.reviewDecision(ctx,{type:'call'}).math};
      })()`);
      assert.deepEqual(data.ctx.hole,['Ac','Qc']);
      assert.deepEqual(data.ctx.board,['Jc','8c','3d','2h']);
      assert.equal(data.ctx.pot,14.5);
      assert.equal(data.math.call.cost,5);
      assert.equal(data.math.call.potAfter,19.5);
      assert.equal(data.math.call.needed,5/19.5);
      assert.equal(data.math.draw.nextHit,9/46);
      cases.push(data);
      const storage = `['poker_trainer_records_v1','poker_trainer_records_v1_backup'].map(k=>localStorage.getItem(k))`;
      const before = await evaluate(storage);
      assert.ok(before[0] && before[0] === before[1]);
      await click('#gm-history');
      await click('.record .r-top');
      await click('[data-coach-row="2"] [data-coach-redo]');
      assert.doesNotMatch(await evaluate('document.querySelector(".coach-analysis").innerText'),/实战原行动|本题首选|7♣|7♠|J♥/);
      await shot('turn-blind-'+river);
      await click('[data-coach-act=call]');
      const text = await evaluate('document.querySelector(".coach-analysis").innerText');
      for (const n of ['14.5','19.5','25.6%','19.6%','9 ÷ 46']) assert.ok(text.includes(n),n);
      await shot('turn-answer-'+river);
      await click('[data-coach-back]');
      const after = await evaluate(storage);
      assert.deepEqual(after,before);
      if (output) fs.writeFileSync(path.join(output,river+'-storage.json'),JSON.stringify({before,after}));
    },output);
  }
  assert.deepEqual(cases[0].ctx,cases[1].ctx);
  assert.ok(cases[0].net>0 && cases[1].net<0);
  console.log('AQ 梅花转牌两条真实操作路线通过，河牌一赢一输，转牌上下文不变，25.6% 与 19.6% 分列，主备零改写');
}
run().catch(error=>{ console.error(error); process.exitCode=1; });
