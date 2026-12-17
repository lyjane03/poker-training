// 固定一桌跟注型对手，经真实按钮分别做三手弃牌与全下。只改测试档案内的对手策略。
'use strict';
const assert = require('node:assert/strict');
const {withBrowser} = require('./browser');
global.window = {};
require('../js/cards');
const pc = window.PokerCore;
assert.equal(pc.evaluate7(['9s','Ks','Qs','Js','Ts','3h','7c']).category,8);
assert.deepEqual(pc.evaluate7(['As','2h','3d','4s','5c','Kc','8d']).tiebreak,[5]);
assert.equal(pc.compareHands(['2d','4d'],['3h','5c'],['As','Ks','Qs','Js','Ts']),0);
assert.equal(pc.countOuts(['Js','Ts'],['9s','8s','2c']).outs,15);

async function verify(width,height) {
  await withBrowser(async ({resize,navigateTrainer,evaluate,click,until,shot,c})=>{
    await resize(width,height);
    await c('Page.addScriptToEvaluateOnNewDocument',{source:
      'const wait=window.setTimeout;window.setTimeout=(fn,t,...args)=>wait(fn,Math.min(t,20),...args);'});
    await navigateTrainer();
    await click('.tab[data-view=game]');
    await evaluate(`GameStrategy.decide=s=>s.toCall?['call',s.toCall]:['check',0];
      document.querySelector('#game-hands').value=3;true`);
    const noScroll = async () => {
      assert.equal(await evaluate('document.documentElement.scrollWidth'),width);
    };
    const waitAction = () => until('!!document.querySelector(".action-buttons [data-act=fold]")');
    const ended = () => until('!!document.querySelector("#hand-next")');
    await click('#game-start');
    for (let hand=0;hand<3;hand++) {
      await waitAction();
      await noScroll();
      assert.equal(await evaluate('document.querySelectorAll("#game-table [data-seat]").length'),6);
      assert.equal(await evaluate(`document.querySelectorAll('#game-table [data-seat]:not([data-seat="0"]) .pcard:not(.back)').length`),0);
      if(!hand) await shot('six-'+width);
      await click('.action-buttons [data-act=fold]');
      await ended();
      assert.equal(await evaluate('document.querySelectorAll("#game-table [data-coach-row]").length'),1);
      assert.equal(await evaluate('Store.loadAll().length'),0);
      await click('#hand-next');
    }
    assert.deepEqual(await evaluate('Store.loadAll()[0].details.map(d=>d.reviews.length)'),[1,1,1]);
    await click('#gm-again');
    await waitAction();
    await evaluate(`const input=document.querySelector('#raise-amt');input.value=100;
      input.dispatchEvent(new Event('input',{bubbles:true}));true`);
    await click('.action-buttons [data-act=raise]');
    await ended();
    await noScroll();
    await click('#hand-reveal-link');
    await shot('all-in-'+width);
    const show = await evaluate(`[...document.querySelectorAll('#hand-reveal [data-seat]')].map(e=>[...e.querySelectorAll('.pcard')].map(c=>c.getAttribute('aria-label') || c.innerText.trim()))`);
    assert.equal(show.length,6);
    assert.ok(show.every(cards=>cards.length===2 && cards.every(Boolean)),JSON.stringify(show));
    assert.equal(new Set(show.flat()).size,12);
    const board = await evaluate('document.querySelectorAll("#hand-reveal .board-area .pcard").length');
    assert.equal(board,5);
    console.log(width, '真实六人入池、三手单次弃牌点评 1/1/1、全下河牌与 12 张亮牌通过');
  },process.argv[2]);
}
(async()=>{for(const [w,h] of [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]]) await verify(w,h);})()
  .catch(e=>{console.error(e);process.exitCode=1;});
