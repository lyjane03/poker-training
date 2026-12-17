/* node test/mentor-browser.js [证据目录]。离线新档；所有模型回应均为测试替身。 */
'use strict';
const { withBrowser } = require('./browser');
const assert = require('node:assert/strict');
async function run({ navigateTrainer, click, key, resize, evaluate, shot, until }) {
  const body = () => evaluate('document.querySelector(".view.active").innerText');
  const storage = () => evaluate('JSON.stringify(localStorage)');
  const dims = [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]];
  async function layout(label) {
    for (const [w,h] of dims) {
      await resize(w,h);
      assert.equal(await evaluate('document.documentElement.scrollWidth'),w,label+' '+w);
      const bad = await evaluate(`Array.from(document.querySelectorAll('.view.active button,.view.active summary'))
        .filter(b => b.getClientRects().length && (b.offsetWidth<44 || b.offsetHeight<44) && innerWidth<=720)
        .map(b=>b.outerHTML.slice(0,80))`);
      assert.deepEqual(bad,[],label+' '+w);
      if (w===1440 || w===390) await shot('mentor-'+label+'-'+w);
    }
    await resize(1440,900);
  }
  await resize(1440,900);
  await navigateTrainer();
  await click('#skip-demo');
  await layout('home');
  await key('#mentor-why');
  assert.match(await body(),/还没有近期/);
  await click('.mn-add');
  await click('.mn-cancel');
  await click('.mn-back');
  await click('#mentor-skip');
  await click('.mn-skip button');
  for (const title of ['只换对手','陌生牌面','只换翻牌']) {
    await click('#another');
    assert.match(await body(),new RegExp(title));
    assert.equal(await evaluate('App.current()'),'practice');
  }
  await click('#start-contrast');
  for (const n of [1,2,2]) {
    if (n===2 && !await evaluate('Evidence.loadDraft().results.some(r=>r.hintUsed)')) await click('#contrast-hint');
    await click('#view-contrast .tv-option[data-choice="'+n+'"]');
    if (n===1) {
      await click('#view-contrast .mn-inline summary');
      await until('document.querySelector("#view-contrast .mn-body").innerText.includes("36%")');
    }
    await click('#contrast-next');
  }
  await click('#view-contrast [data-review="1"]');
  await click('#view-contrast .mn-inline summary');
  await until('document.querySelectorAll("#view-contrast .mn-entry").length === 2');
  assert.doesNotMatch(await evaluate('document.querySelector("#view-contrast .mn-body").innerText'),/第 2 项/);
  await click('#contrast-back-summary');
  await click('#contrast-back');
  const before = await storage();
  // 模拟没有本机服务；不检测或启用实际推理。
  await evaluate('Object.defineProperty(window,"LanguageModel",{configurable:true,writable:true,value:undefined}); true');
  await click('#mentor-why');
  await until('document.querySelector(".mn-model").innerText.includes("不可用")');
  assert.equal(await evaluate('document.querySelectorAll(".mn-row").length'),3);
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".mn-row")].map(el=>el.innerText.includes("用过提示"))'),[false,true,false]);
  assert.match(await body(),/82%/);
  await layout('facts');
  async function note() {
    await click('.mn-add');
    await evaluate(`(()=>{const t=document.querySelector('.mn-note textarea');t.value='他拿小对子也愿意跟大注。<img src=x onerror=alert(1)>';t.dispatchEvent(new Event('input'));})()`);
    await click('.mn-confirm');
    assert.equal(await evaluate('document.querySelector(".mn-note .mn-add,blockquote img")'),null);
    assert.match(await body(),/<img src=x/);
    assert.equal(await storage(),before);
  }
  await note();
  await layout('note');
  await click('.mn-back');
  // 只在隔离本页安装替身。记下请求内容和次数，控制异步返回时刻。
  await evaluate(`window.requests=[];window.LanguageModel={
    async availability(){return 'available'},
    async create(){return {destroy(){},prompt(text){window.requests.push(text);return new Promise(resolve=>{window.reply=v=>resolve(JSON.stringify(v))})}}}
  };true`);
  await click('#mentor-why');
  assert.equal(await evaluate('requests.length'),0);
  const good = { source:'E2', question:'value', stage:'uncertain', variant:'flop' };
  const send = obj => evaluate('reply('+JSON.stringify(obj)+')');
  for (const invalid of [{...good,paid:500},{...good,variant:'fake'},{...good,source:'E70'}]) {
    await click('.mn-ask');
    await send(invalid);
    await until('document.querySelector(".mn-model").innerText.includes("无法核实")');
    assert.equal(await evaluate('App.current()'),'practice');
    assert.equal(await storage(),before);
  }
  await click('.mn-ask');
  await send(good);
  await until('!!document.querySelector(".mn-source")');
  assert.match(await body(),/如果你想从弱牌拿价值/);
  await note();
  await click('.mn-ask');
  assert.match(await evaluate('requests.at(-1)'),/他拿小对子/);
  await send({...good,stage:'adapt',question:'adjust',variant:'opponent'});
  await until('!!document.querySelector(".mn-keep")');
  await shot('mentor-simulated-result');
  assert.equal(await evaluate('App.current()'),'practice');
  assert.equal(await storage(),before);
  await click('.mn-back');
  await click('#mentor-why');
  await click('.mn-ask');
  await click('.mn-back');
  await send(good);
  assert.equal(await evaluate('document.querySelector(".mn-source")'),null);
  assert.equal(await storage(),before);
  await click('#mentor-why');
  await click('.mn-ask');
  await send({...good,variant:'opponent'});
  await until('!!document.querySelector(".mn-keep")');
  await key('.mn-start');
  assert.equal(await evaluate('Evidence.loadDraft().variant'),'opponent');
  console.log('三手实做、七档布局、无模型回退、模拟错误与自述修正、主动切换通过');
}
withBrowser(run,process.argv[2]).catch(err=>{console.error(err);process.exitCode=1;});
