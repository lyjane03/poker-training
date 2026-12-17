// 独立临时档案，模拟浏览器拒写与重开。真实存档一律不参与测试。
'use strict';
const assert = require('node:assert/strict');
const {withBrowser} = require('./browser');
const fs = require('node:fs');
const path = require('node:path');
const out = process.argv[2];
const read = `['poker_trainer_records_v1','poker_trainer_records_v1_backup'].map(k=>localStorage.getItem(k))`;
withBrowser(async ({navigateTrainer,resize,click,key,evaluate,shot})=>{
  await resize(390,844);
  await navigateTrainer();
  assert.deepEqual(await evaluate(read),[null,null]);
  await click('#skip-demo');
  const seed = JSON.stringify([{id:'old',title:'旧错题',ts:Date.now(),type:'quiz',avgScore:20,count:1,good:0,
    details:[{qid:'old',title:'<img src=x onerror=alert(1)>',score:20,category:'起手牌',catKey:'starting',difficulty:1}]}]);
  await evaluate(`localStorage.setItem('poker_trainer_records_v1_backup',${JSON.stringify(seed)});
    localStorage.setItem('poker_trainer_records_v1','[bad');true`);
  const damaged = await evaluate(read);
  await navigateTrainer();
  await click('.tab[data-view=history]');
  const restored = await evaluate(read);
  assert.deepEqual(restored,[seed,seed]);
  assert.match(await evaluate('document.querySelector("#warning").innerText'),/恢复/);
  await shot('backup');
  await click('#warning button');
  await click('.record .r-top');
  assert.equal(await evaluate('!!document.querySelector(".record img")'),false);
  await click('.tab[data-view=practice]');
  await click('#view-practice .choice-list [data-open=quiz]');
  await evaluate(`document.querySelector('#quiz-count').value=5;
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if (k.startsWith('poker_trainer_records')) throw new DOMException('Quota','QuotaExceededError');
      return save.call(this,k,v);
    };true`);
  await click('#quiz-start');
  for(let i=0;i<5;i++){
    await key('#quiz-session .opt:not([disabled])');
    await key('#quiz-next');
  }
  const refused = await evaluate(read);
  assert.deepEqual(refused,restored);
  assert.match(await evaluate('document.querySelector("#warning:not([hidden])").innerText'),/未保存/);
  await shot('quota');
  await navigateTrainer();
  assert.deepEqual(await evaluate(read),restored);
  if(out) fs.writeFileSync(path.join(out,'recovery.json'),JSON.stringify({damaged,restored,refused},null,2));
  console.log('390px · 新用户零历史、损坏主键恢复、旧档文本安全、五题后模拟配额失败提示、重开主备原样通过');
},out).catch(e=>{console.error(e);process.exitCode=1;});
