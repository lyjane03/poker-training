// 同一个隔离档案，从首次打开到五类历史、收藏点盲答、依据回跳与复练。
'use strict';
const assert = require('node:assert/strict');
const {withBrowser} = require('./browser');
const fs = require('node:fs');
const path = require('node:path');
const out = process.argv[2];

withBrowser(async ({resize,navigateTrainer,c,evaluate,click,until,shot})=>{
  await resize(1440,900);
  await navigateTrainer();
  const choose = selector=>click('.view.active '+selector);
  const stores = `['poker_trainer_records_v1','poker_trainer_records_v1_backup'].map(k=>localStorage.getItem(k))`;
  const select = (id,value)=>evaluate(`(() => {
    const el=document.querySelector('#'+${JSON.stringify(id)});
    el.value='${value}';el.dispatchEvent(new Event('change',{bubbles:true}));
    if(!el.value)throw Error('无法选择 '+el.id);
  })()`);
  assert.deepEqual(await evaluate(stores),[null,null]);
  await click('#skip-demo');
  await click('#start-contrast');
  for(const idx of [1,2,2]) {
    await choose('.tv-option[data-choice="'+idx+'"]');
    await choose('#contrast-next');
  }
  await click('#contrast-back');
  await click('#mentor-why');
  await shot('evidence');
  await choose('.mn-add');
  await c('Input.insertText',{text:'如果对手小对子也不弃，我想多拿一点价值。'});
  await choose('.mn-confirm');
  await shot('thought');
  assert.equal(await evaluate('Evidence.loadDraft()'),null);
  await choose('.mn-back');
  for (const name of ['quiz','draws','drill','range']) {
    await choose('.choice-list [data-open='+name+']');
    const range=name==='range';
    await select(range?'rq-size':name+'-count',range?5:3);
    await choose('#'+(range?'rq':name)+'-start');
    for(let i=0;i<(range?5:3);i++) {
      if (range) {
        await choose('#quiz-matrix [data-key=AA]');
        await choose('#rq-submit');
        await choose('#rq-next');
      } else {
        if(name==='quiz' && !i) await choose('#quiz-favorite');
        await choose('.tv-option:not([disabled])');
        if(!i) {
          await choose('.mn-inline summary');
          await until("!!document.querySelector('.view.active .mn-inline .mn-body p')");
          await shot('explain-'+name,false);
        }
        await choose('#'+name+'-next');
      }
    }
    await choose(range?'#rq-end':'#'+name+'-back');
  }
  assert.deepEqual(await evaluate('Store.loadAll().map(r=>r.type)'),['range','drill','draw','quiz','drill']);
  await click('[data-view=game]');
  await select('game-hands',3);
  await click('#game-start');
  for(let i=0;i<3;i++){
    await until("!!document.querySelector('#game-table [data-act=fold]')");
    if(i===0) await click('#play-mark');
    await click('[data-act=fold]');
    await until("!!document.querySelector('#hand-next')",1400);
    await click('#hand-next');
  }
  await click('#gm-marked');
  await shot('favorites');
  const before = await evaluate(stores);
  assert.ok(before[0] && before[0]===before[1]);
  assert.equal(JSON.parse(before[0]).length,6);
  assert.equal(await evaluate('Evidence.favorites().length'),2);
  await choose('[data-blind]');
  assert.equal(await evaluate('document.querySelectorAll(".coach-analysis .tv-card").length'),2);
  assert.equal(await evaluate('!!document.querySelector(".view.active .coach-comparison")'),false);
  await choose('[data-coach-act=call]');
  await choose('.coach-comparison .mn-inline summary');
  await until("!!document.querySelector('.coach-comparison .mn-body p')");
  await shot('favorite-redo',false);
  await choose('[data-coach-back]');
  assert.deepEqual(await evaluate(stores),before);
  await click('[data-view=practice]');
  await click('#mentor-why');
  await choose('[data-evidence]');
  assert.equal(await evaluate('!!document.querySelector("#history-panel .h-target")'),true);
  await shot('origin',false);
  await navigateTrainer();
  await click('#favorites');
  await choose('[data-replay]');
  const q = JSON.parse(before[0]).find(r=>r.type==='quiz').details[0];
  assert.equal(await evaluate('Evidence.loadDraft().keys[0]'),q.qid);
  await choose('.tv-option');
  await choose('#quiz-next');
  const after = await evaluate(stores);
  assert.equal(after[0],after[1]);
  assert.deepEqual(JSON.parse(after[0]).slice(1),JSON.parse(before[0]));
  if (out) fs.writeFileSync(path.join(out,'journey.json'),JSON.stringify({before,after}));
  console.log('连续使用通过。三个对照决定、四类自选、实战三手、两项收藏、重答零写入、推荐依据定位、重开后复练仅新增一条。');
},out).catch(e=>{console.error(e);process.exitCode=1;});
