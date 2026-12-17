/* node test/practice-browser.js [截图目录]。只在独立 file:// 临时档案中练习。 */
'use strict';
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser');

async function run({ resize, navigateTrainer, evaluate, click, key, shot, c, until }) {
  await resize(1440,900);
  await navigateTrainer();
  const draft = () => evaluate('Evidence.loadDraft()');
  const history = () => evaluate('Store.loadAll()');
  const read = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).innerText`);
  const set = (selector, value) => evaluate(`(() => {const field = document.querySelector('${selector}');
    field.value = '${value}'; field.dispatchEvent(new Event('change'));})()`);
  const choice = n => `.view.active .tv-option[data-choice="${n}"]`;
  const open = view => click(`#view-practice [data-open="${view}"]`);
  const digit = async n => {
    for (const type of ['keyDown','keyUp']) await c('Input.dispatchKeyEvent',
      { type, key:String(n), code:'Digit'+n, windowsVirtualKeyCode:48+n });
  };
  const board = () => evaluate(`[...document.querySelectorAll('.active .tv-community .tv-card')].map(c => c.getAttribute('aria-label'))`);
  async function fit(label) {
    const problem = await evaluate(`[...document.querySelectorAll('.view.active button,.view.active select,.view.active summary')].filter(el => {
      if(!el.getClientRects().length) return false;
      const rect=el.getBoundingClientRect();
      return (innerWidth<=720 && (rect.width<44 || rect.height<44)) || rect.right>innerWidth+1 || rect.left < -1;
    }).map(el=>el.id||el.className)`);
    assert.deepEqual(problem,[],label);
    assert.ok(await evaluate('document.documentElement.scrollWidth === innerWidth'),label);
  }
  async function screens(stage) {
    for (const [width,height] of [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]]) {
      await resize(width,height);
      await fit(stage + width);
      if (stage === 'flop') assert.ok(await evaluate('document.querySelector(".active .tv-option:last-child").getBoundingClientRect().bottom <= innerHeight'), '需滚动找选项 '+width);
      if (width === 1440 || width === 720 || width === 390 || width === 320) await shot('practice-' + stage + '-' + width);
      if (stage === 'flop' && width === 1440) {
        const widths = await evaluate(`['.tv-community','.tv-hero'].map(sel=>
          document.querySelector('.view.active '+sel+' .tv-card').offsetWidth)`);
        assert.ok(Math.abs(widths[0]-100)<=5 && Math.abs(widths[1]-112)<=6, widths.join(','));
      }
    }
    await resize(1440,900);
  }
  await click('#skip-demo');
  await click('#start-contrast');
  assert.deepEqual(await board(), ['A♦','8♣','3♠']);
  assert.match(await read(choice(1)),/36%/);
  assert.match(await read(choice(2)),/82%/);
  await click('#contrast-hint');
  await click('.tab[data-view="tools"]');
  await click('#view-tools [data-open="library"]');
  await digit(3);
  assert.equal((await draft()).results.length,0);
  await click('#return-session');
  assert.match(await read('#contrast-hint'),/收起/);
  await digit(2);
  await digit(3);
  assert.equal((await draft()).results.length,1);
  await click('#contrast-next');
  assert.deepEqual(await board(),['K♦','7♣','2♠']);
  await screens('flop');
  await click('#contrast-favorite');
  await evaluate('window.keptTable = document.querySelector(".active .tv-table");true');
  await resize(720,707);
  await click(choice(2));
  assert.equal(await evaluate('scrollY'),0);
  assert.ok(await evaluate('window.keptTable === document.querySelector(".active .tv-table")'));
  await screens('feedback');
  await click('#contrast-options');
  await click('#contrast-lib');
  await click('#return-session');
  assert.match(await read('#contrast-options'),/收起/);
  await click('#contrast-pause');
  const before = await draft();
  await navigateTrainer();
  await click('#continue-draft');
  assert.deepEqual((await draft()).results,before.results);
  assert.match(await read('#contrast-options'),/收起/);
  await click('#contrast-next');
  assert.deepEqual(await board(),['K♣','9♣','8♦']);
  await key(choice(2));
  await click('#contrast-next');
  await screens('summary');
  const [r] = await history();
  assert.deepEqual(r.details.map(x=>x.paid),[2,4.5,4.5]);
  assert.deepEqual(r.details.map(x=>x.bestPaid),[2,2,4.5]);
  assert.deepEqual(r.details.map(x=>x.hintUsed),[true,false,false]);
  assert.ok(r.details.every((x,i)=>x.groupId===r.sessionId && x.pairIndex===i && x.pot===5.5 && x.stack===97.5 && x.answered && x.elapsedMs>=0));
  assert.equal(await draft(),null);
  assert.ok(await evaluate(`Evidence.isFavorite({sessionId:Store.loadAll()[0].sessionId,index:1})`));
  await click('.active [data-review="1"]');
  assert.deepEqual(await board(),['K♦','7♣','2♠']);
  await click('#contrast-back-summary');
  assert.deepEqual(await history(),[r]);
  for (const variant of ['opponent','transfer']) {
    await click('#contrast-extend');
    for (let i=0;i<3;i++) {
      if (variant === 'opponent') assert.deepEqual(await board(),['K♦','7♣','2♠']);
      else assert.notDeepEqual(await board(),['K♦','7♣','2♠']);
      await digit(i+1);
      await click('#contrast-next');
    }
    const [record] = await history();
    assert.equal(record.variant,variant);
    if (variant==='opponent') assert.equal(new Set(record.details.map(x=>x.opponent)).size,3);
  }
  await click('#contrast-back');
  console.log('三组对照、四种交互与草稿恢复、七档尺寸、逐手回顾及收藏通过');

  const replay = async (view, detail) => {
    const saved = await history();
    await evaluate(`App.switchView('${view}', {replay:${JSON.stringify(detail)}})`);
    assert.deepEqual((await draft()).results,[]);
    assert.deepEqual(await history(),saved);
    assert.deepEqual(await board(),await evaluate(`${JSON.stringify(detail.board)}.map(c=>PokerCore.cardDisplay(c).text)`));
    await digit(1);
    await click('#'+view+'-next');
    assert.equal((await history()).length,saved.length+1);
    await click('#'+view+'-back');
  };
  await replay('contrast',r.details[1]);
  for (const view of ['quiz','draws','drill']) {
    await open(view);
    await set('#'+view+'-count','3');
    if (view === 'drill') await set('#drill-cat','odds');
    if (view === 'quiz') await set('#quiz-cat','sizing');
    await click('#'+view+'-start');
    const frozen = await draft();
    assert.equal(frozen.timed,false);
    await click('#'+view+'-hint');
    await click('#'+view+'-pause');
    await navigateTrainer();
    await click('#continue-draft');
    assert.deepEqual((await draft()).orders,frozen.orders);
    assert.deepEqual((await draft()).keys,frozen.keys);
    await resize(320,707);
    await fit(view+'-mobile');
    await resize(1280,707);
    await shot('practice-'+view,false);
    for (let i=0;i<3;i++) {
      await digit(1);
      await click('#'+view+'-next');
    }
    await resize(320,707);
    await fit(view+'-summary');
    if (view==='drill') assert.match(await read('#drill-session'),/赔率与全下 [0-3]\/3/);
    await resize(1280,707);
    const [record] = await history();
    assert.equal(record.sessionId,frozen.sessionId);
    assert.ok(record.details.every((d,i)=>d.answered && d.hintUsed===(i===0) && d.chosenIndex===d.order[0]));
    await click('#'+view+'-back');
    await replay(view,record.details[1]);
  }
  console.log('旧三类默认学习模式、刷新保留随机牌面与选项、原题复练通过');

  // 用独立合成题库记录核对历史最高分筛查，避免随机答题恰好答对。
  await evaluate(`[100,20].forEach(score=>Store.add({type:'quiz',details:[{qid:'st-01',score},{qid:'st-02',score:30}]}))`);
  await open('quiz');
  await set('#quiz-cat','starting');
  await set('#quiz-scope','wrong');
  assert.equal(await evaluate('document.querySelectorAll("#quiz-preview .q-card").length'),1);
  await click('#quiz-start');
  assert.deepEqual((await draft()).keys,['st-02']);
  await digit(1);
  await click('#quiz-next');
  await click('#quiz-back');
  await open('drill');
  await set('#drill-count','3');
  await set('#drill-timed','on');
  await click('#drill-start');
  await click('.tab[data-view="tools"]');
  const stopped = await draft();
  await new Promise(resolve=>setTimeout(resolve,1150));
  assert.deepEqual(await draft(),stopped);
  await click('#return-session');
  await digit(2);
  assert.ok((await draft()).results[0].elapsedMs < stopped.elapsedMs + 1000);
  await click('#drill-next');
  // 只模拟已消耗的时间。点击、恢复、超时与评分由实际应用处理。
  await click('#drill-pause');
  await evaluate('Evidence.saveDraft({...Evidence.loadDraft(),elapsedMs:29950})');
  await navigateTrainer();
  await click('#continue-draft');
  await until('!!document.querySelector("#drill-next")');
  const expired = (await draft()).results[1];
  assert.ok(expired.timed && expired.timedOut && !expired.answered && !expired.score && expired.chosenIndex===null);
  await click('#drill-next');
  await digit(1);
  await click('#drill-next');
  assert.ok((await history())[0].timed);
  console.log('先对后错仍按最高分筛选，计时切工具暂停、超时零分与限时记录通过');
}

withBrowser(run,process.argv[2]).catch(error=>{ console.error(error); process.exitCode=1; });
