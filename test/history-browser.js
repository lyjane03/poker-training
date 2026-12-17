// node test/history-browser.js [截图目录]。临时 Chrome 档案、断网、真实点击。
'use strict';
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser');
const { installRepresentative } = require('./coaching-fixture');

async function run({c,resize,navigateTrainer,click,key,evaluate,until,shot}) {
  const history = '.tab[data-view=history]';
  const stored = () => evaluate("['poker_trainer_records_v1','poker_trainer_records_v1_backup'].map(k=>localStorage.getItem(k))");
  const read = sel => evaluate(`document.querySelector('${sel}').innerText`);
  const count = sel => evaluate(`document.querySelectorAll('${sel}').length`);
  const select = (id,value) => evaluate(`(() => { const n=document.getElementById('${id}'); n.value='${value}'; n.dispatchEvent(new Event('change')); })()`);
  async function fit(stage) {
    for (const [w,h] of [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]]) {
      await resize(w,h);
      if (stage === 'stats') await evaluate('document.querySelector("#h-stats").scrollIntoView()');
      if (stage === 'decision' || stage === 'evidence') await evaluate('document.querySelector(".h-target").scrollIntoView()');
      const problems = await evaluate(`[...document.querySelectorAll('#history-panel :is(button,summary,select)')].filter(el=>{
        if (!el.checkVisibility()) return false;
        const r = el.getBoundingClientRect();
        return r.left < -1 || r.right > innerWidth+1 || (innerWidth<=720 && (r.width<44 || r.height<44));
      }).map(el=>[el.outerHTML.slice(0,100),el.clientWidth,el.clientHeight])`);
      assert.deepEqual(problems,[],stage+w);
      assert.equal(await evaluate('document.documentElement.scrollWidth'),w,stage+w);
      if ([1440,390,320].includes(w)) await shot('history-'+stage+'-'+w, false);
    }
    await resize(1440,900);
  }
  await resize(1440,900);
  await c('Page.addScriptToEvaluateOnNewDocument',{source:
    'const wait=window.setTimeout;window.setTimeout=(fn,t,...args)=>wait(fn,Math.min(t,30),...args);'});
  await navigateTrainer();
  await key(history);
  assert.equal(await count('[data-dimension]'),4);
  assert.equal(await count('#h-list .record'),0);
  await key('[data-exercise=strategy]');
  for (let i=0;i<3;i++) {
    if (i===1) {
      await click('#contrast-hint');
      await click('#contrast-favorite');
    }
    await key('.active .tv-option[data-choice="'+(i?2:1)+'"]');
    await click('#contrast-next');
  }
  await click('#contrast-history');
  const before = await stored();
  assert.ok(before[0] && before[0] === before[1]);
  assert.match(await read('[data-dimension=strategy]'),/2\/2 次独立作答.*用过提示 1 次/);
  await fit('overview');
  await click('[data-dimension=strategy] summary');
  await click('[data-dimension=strategy] [data-evidence="1"]');
  await until('document.activeElement.matches(".h-target")');
  assert.equal(await count('[data-item="1"].h-target'),1);
  assert.match(await read('.h-target'),/第 2 手[\s\S]*用过提示[\s\S]*4.5 BB[\s\S]*2 BB/);
  await fit('evidence');
  await navigateTrainer();
  await click('#favorites');
  assert.match(await read('.h-fav'),/第 2 手/);
  await click('.h-fav [data-locate]');
  await until('document.activeElement.matches(".h-target")');
  assert.equal(await count('[data-item="1"].h-target'),1);
  await key('.h-target [data-save]');
  assert.equal(await evaluate('Evidence.favorites().length'),0);
  await click('.h-target [data-save]');
  await click('#favorites');
  await key('.h-fav [data-replay]');
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.active .tv-community .tv-card'),e=>e.ariaLabel)`),['K♦','7♣','2♠']);
  assert.deepEqual(await stored(),before);
  await click('.active .tv-option[data-choice="1"]');
  await key('#contrast-next');
  assert.equal(await evaluate('Store.loadAll().length'),2);
  console.log('三手从能力观察起练、提示分开、第二手依据定位、重开收藏、原题复练另存通过');

  await click('.tab[data-view=game]');
  await evaluate(`(${installRepresentative.toString()})(window);true`);
  await click('#game-start');
  const act = async type=>{
    const sel = '.active [data-act='+type+']';
    await until(`!!document.querySelector('${sel}')`);
    await click(sel);
  };
  await act('call');
  await until('!!document.querySelector("#play-mark")');
  await click('#play-mark');
  await act('fold');
  for (let i=0;i<3;i++) {
    if (i) await act('fold');
    await until('!!document.querySelector("#hand-next")');
    await click('#hand-next');
  }
  await click('#gm-marked');
  await fit('favorites');
  assert.match(await read('.h-fav'),/第 1 手 · 第 2 个决定 · 翻牌圈/);
  const gameSaved = await stored();
  await key('.h-fav [data-blind]');
  assert.equal(await count('#h-list,.h-fav,.h-records'),0);
  assert.doesNotMatch(await read('.coach-analysis'),/实战原行动|题目建议|本题首选|7♠|2♦/);
  assert.equal(await count('[data-coach-board] .pcard'),3);
  await shot('history-blind',false);
  await click('[data-coach-act=call]');
  assert.match(await read('.coach-comparison'),/实战原行动[\s\S]*弃牌/);
  await click('[data-coach-back]');
  await click('.h-fav [data-locate]');
  await until('document.activeElement.matches(".h-target")');
  assert.equal(await count('[data-coach-row="1"][data-coach-hand="0"].h-target'),1);
  await fit('decision');
  await click('.h-target [data-save]');
  await click('#favorites');
  assert.equal(await count('[data-blind]'),0);
  assert.deepEqual(await stored(),gameSaved);
  console.log('实战标记翻牌第二个决定、收藏盲答、返回、定位原点评与主备零写入通过');

  // 临时档案中追加旧档和过期引用，不接触真实数据。
  await evaluate(`Evidence.setFavorite({sessionId:'expired',index:4},true);
    Store.add({type:'range',title:'旧范围',avgScore:60,count:2,good:1,details:[
      {posKey:'BB',actionKey:'open',score:20},{posKey:'BTN',actionKey:'open',score:100}]});
    Store.add({type:'quiz',title:'旧题库',avgScore:100,count:1,good:1,details:[
      {category:'起手牌',qid:'st-01',title:'<img src=x onerror="alert(1)">',chosen:'fold',score:100}]});true`);
  await click('#favorites');
  assert.match(await read('.h-fav'),/过期/);
  assert.equal(await count('.h-fav:first-of-type [data-replay]'),0);
  await click('[data-remove="0"]');
  await click('#h-return');
  await select('h-mode','unknown');
  assert.equal(await count('.record'),2);
  await click('.record .r-top');
  assert.equal(await count('.record img'),0);
  assert.match(await read('.record'),/旧档[\s\S]*独立作答情况未知[\s\S]*练当前版本/);
  await select('h-type','range');
  await key('.record .r-top');
  assert.equal(await count('[data-item="0"] [data-replay]'),0);
  assert.equal(await count('[data-item="1"] [data-replay]'),1);
  await click('#h-all');
  await click('#h-stats-link');
  await fit('stats');
  assert.match(await read('#h-stats'),/训练成绩走势[\s\S]*题库 · 按主题错误率[\s\S]*对局 · 按街失误率/);
  await key('#h-filter-link');
  await click('[data-exercise=speed]');
  await click(history);
  const draft = await evaluate('Evidence.loadDraft()');
  assert.equal(draft.timed,true);
  const backup = await stored();
  await evaluate('window.confirm=()=>false;true');
  await click('#h-clear');
  assert.deepEqual(await stored(),backup);
  assert.equal(await evaluate('Evidence.favorites().length'),1);
  await evaluate('window.confirm=()=>true;true');
  await click('#h-clear');
  assert.deepEqual(await stored(),['[]','[]']);
  assert.equal(await evaluate('Evidence.favorites().length'),0);
  assert.deepEqual(await evaluate('Evidence.loadDraft()'),draft);
  assert.ok(await evaluate('Evidence.preferences().demoSeen'));
  console.log('旧档、过期引用、安全文本、可练范围、筛选、清空取消和确认边界通过');
}
withBrowser(run,process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
