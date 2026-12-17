// 默认只测替身。显式 --live 才用登录账号请求合成牌例。
'use strict';
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser');
const {launch, chatGPT, model, effort} = require('../coach.cjs');
const live = process.argv.includes('--live');

async function run({resize,c,click,evaluate,until,shot}) {
  if (live) assert.ok(chatGPT(),'需先使用 ChatGPT 登录');
  console.log(live ? '真实 ChatGPT 账号调用' : '仅模拟',model,effort);
  let count = 0;
  const service=await launch(live ? undefined : async ({prompt})=>{
    count++;
    assert.doesNotMatch(prompt,/sessionId|quizId|handLog|poker_trainer/);
    return {source:'E2',stage:'adapt',question:'adjust',variant:'opponent'};
  });
  try {
    await resize(1440,900);
    await c('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:0,uploadThroughput:0});
    await c('Page.navigate',{url:service.url});
    await until('!!window.App');
    assert.equal(await evaluate('!location.hash && window.MentorCore.online'),true);
    await click('#skip-demo');
    await click('#start-contrast');
    for(const idx of [1,2,2]) {
      await click('.view.active .tv-option[data-choice="'+idx+'"]');
      await click('#contrast-next');
    }
    await click('#contrast-back');
    await click('#mentor-why');
    const snapshot = () => evaluate('JSON.stringify(localStorage)');
    const before = await snapshot();
    assert.equal(count,0);
    const panel = () => evaluate('document.querySelector(".mn-plan").innerText');
    assert.match(await panel(),/使用 ChatGPT 账号的 Codex 额度/);
    await shot('before');
    async function submit(label) {
      await click('.mn-ask');
      await until('!!document.querySelector(".mn-source,.mn-ask:not(:disabled)")',3000);
      const result = await panel();
      console.log(label,result.split('当前练习')[0].slice(0,220));
      assert.match(result,/GPT-6\.3 Astra · medium · /);
      const ref=await evaluate('Number(document.querySelector(".mn-source").dataset.evidence)');
      assert.ok([0,1,2].includes(ref));
      assert.equal(await snapshot(),before);
      assert.equal(await evaluate('App.current()'),'practice');
      await shot(label);
    }
    await submit('initial');
    await click('.mn-add');
    await c('Input.insertText',{text:'我第二手下大注是因为这个对手拿小对子也经常跟大注。我想专门练面对不同跟注倾向该怎么调整。'});
    await click('.mn-confirm');
    assert.match(await panel(),/本次想法/);
    await resize(390,844);
    await submit('clarified');
    assert.equal(await evaluate('document.documentElement.scrollWidth'),390);
    if(!live) assert.equal(count,2);
    await click('.mn-source');
    await until('!!document.querySelector("#history-panel .h-target")');
    assert.equal(await snapshot(),before);
    await shot('evidence',false);
    console.log('两次建议、依据回跳和存档不变通过');
  } finally { service.close(); }
}
withBrowser(run,process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
