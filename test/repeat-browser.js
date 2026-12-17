// 历史单题复练和刷新后再来一组均只沿用当前组的条件。
'use strict';
const assert = require('node:assert/strict');
const {withBrowser} = require('./browser');
const out = process.argv[2];
async function check(view) {
  await withBrowser(async ({navigateTrainer,evaluate,click,shot})=>{
    await navigateTrainer();
    const choose = selector=>click('.view.active ' + selector);
    const select = (key,value)=>evaluate(`(() => {
      const el = document.querySelector('#${view}-${key}');
      el.value='${value}';
      el.dispatchEvent(new Event('change'));
      if(!el.value) throw Error('无此选项 '+el.id);
    })()`);
    const draft = ()=>evaluate('Evidence.loadDraft()');
    async function solve() {
      let position = 0;
      if (view === 'quiz') position = await evaluate(`(() => {
        const d=Evidence.loadDraft(), q=QuizData.QUESTIONS.find(item=>item.id===d.keys[d.idx]);
        return d.orders[d.idx].findIndex(i=>q.options[i].score>=80);
      })()`);
      await choose('.tv-option[data-choice="'+position+'"]');
      await choose('#'+view+'-next');
    }
    const originalCat = view==='quiz' ? 'starting':'odds';
    await click('#skip-demo');
    await choose('[data-open='+view+']');
    await select('cat',originalCat);
    await select('count','3');
    await select('timed','on');
    await choose('#'+view+'-start');
    const start = await draft();
    await navigateTrainer();
    await click('#continue-draft');
    for (const key of start.keys) await solve();
    await choose('#'+view+'-again');
    const next = await draft();
    assert.equal(next.timed,true);
    assert.equal(next.keys.length,start.keys.length);
    assert.notEqual(next.sessionId,start.sessionId);
    assert.equal(next.filters.cat,originalCat);
    for (const key of next.keys) await solve();
    await choose('#'+view+'-setup');
    await select('cat',view==='quiz'?'position':'preflop');
    await select('timed','off');
    await click('.tab[data-view=history]');
    await choose('.record .r-top');
    await choose('[data-replay="0"]');
    const replay = await draft();
    assert.deepEqual(replay.keys,[next.keys[0]]);
    assert.equal(replay.timed,true);
    await solve();
    await choose('#'+view+'-again');
    const repeated = await draft();
    assert.deepEqual(repeated.keys,replay.keys);
    assert.equal(repeated.timed,true);
    assert.notEqual(repeated.sessionId,replay.sessionId);
    assert.equal(await evaluate('Store.loadAll().length'),3);
    await shot(view+'-repeat',false);
    console.log(view,'刷新保留筛选、历史复练和再来一组保留原题及限时，未读取隐藏的选题设置');
  },out);
}
check('drill').then(()=>check('quiz')).catch(e=>{console.error(e);process.exitCode=1;});
