// node test/play-browser.js [截图目录]。独立离线 Chrome，固定牌局，经实战入口完成三手。
'use strict';
const assert = require('node:assert/strict');
const {withBrowser} = require('./browser');
const {installRepresentative} = require('./coaching-fixture');

async function run({c,evaluate,until,navigateTrainer,resize,shot,click,key}) {
  const digit = async key => {
    const params = {key,code:'Digit'+key,windowsVirtualKeyCode:key.charCodeAt(0)};
    await c('Input.dispatchKeyEvent',{type:'keyDown',...params,text:key});
    await c('Input.dispatchKeyEvent',{type:'keyUp',...params});
  };
  const widths = [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]];
  async function inspect(stage) {
    for (const [w,h] of widths) {
      await resize(w,h);
      const info = await evaluate(`(() => {
        const table=document.querySelector('#game-table .tv-table');
        const items=Array.from(table.querySelectorAll('.club-seat,.tv-board'),n=>n.getBoundingClientRect());
        const overlaps=items.some((a,i)=>items.slice(i+1).some(b=>a.left<b.right && b.left<a.right && a.top<b.bottom && b.top<a.bottom));
        return {width:document.documentElement.scrollWidth,overlaps,
          hidden:table.scrollHeight-table.clientHeight, heroBottom:items[0].bottom,
          buttons:Array.from(document.querySelectorAll('#game-table .play-controls button'),b=>b.getBoundingClientRect().height)};
      })()`);
      await shot(stage+'-'+w);
      assert.equal(info.width,w,`${stage} ${w} 页面横向溢出`);
      assert.ok(!info.overlaps,`${stage} ${w} 座位与牌面发生重叠`);
      assert.ok(info.buttons.every(h=>h>=44));
      if (w>720) {
        assert.ok(info.hidden<=1,`${stage} ${w} 牌桌需内部滚动 ${info.hidden}px`);
        assert.ok(info.heroBottom<=h+1,`${stage} ${w} 玩家超出首屏`);
      }
    }
    await resize(1440,900);
  }

  await resize(1440,900);
  await c('Page.addScriptToEvaluateOnNewDocument',{source:
    'const wait=window.setTimeout;window.setTimeout=(fn,t,...args)=>wait(fn,Math.min(t,30),...args);'});
  await navigateTrainer();
  await click('.tab[data-view=game]');
  await shot('play-setup');
  await evaluate(`(${installRepresentative.toString()})(window);
    GameStrategy.decide=s=>s.toCall ? ['call',s.toCall] : ['check',0]; true`);
  await click('#game-start');
  await until('!!document.querySelector("#game-table [data-act=call]")');
  assert.equal(await evaluate('document.querySelectorAll("#game-table .tv-foe .tv-player").length'),5);
  assert.equal(await evaluate('document.querySelectorAll("#game-table .pcard").length'),2);
  await inspect('play-live');
  await click('#play-mark');
  await click('[data-size="1"]');
  await evaluate('document.querySelector("#raise-amt").select()');
  for (const key of '100') await digit(key);
  assert.equal(await evaluate('document.querySelector("#play-total").innerText'),'加注到 100 BB（全下）');
  await click('.tab[data-view=tools]');
  await click('#return-session');
  assert.equal(await evaluate('document.querySelector("#raise-amt").value'),'100');
  assert.equal(await evaluate('document.querySelector("#play-mark").ariaPressed'),'true');
  await digit('2');
  await until('!!document.querySelector("#hand-next")');
  assert.equal(await evaluate('document.querySelectorAll("#hand-reveal .pcard").length'),17);
  assert.equal(await evaluate('Array.from(document.querySelectorAll("#hand-reveal .tv-stack")).reduce((sum,n)=>sum+parseFloat(n.innerText),0)'),600);
  await inspect('play-all-in');
  await click('#hand-log-toggle');
  assert.equal(await evaluate('document.querySelector("#hand-log").innerText.split("🏁").length'),2);
  await click('#hand-next');
  for (let i=0;i<2;i++) {
    await until('!!document.querySelector("#game-table [data-act=fold]")');
    await key('[data-act=fold]');
    await until('!!document.querySelector("#hand-next")');
    await click('#hand-next');
  }
  await shot('play-summary');
  const rec = await evaluate('Store.loadAll()[0]');
  assert.deepEqual(rec.details.map(h=>h.reviews.length),[1,1,1]);
  assert.equal(rec.details[0].reviews[0].action.paid,100);
  assert.deepEqual(await evaluate('Evidence.favorites()'),[{sessionId:rec.sessionId,index:0,decision:0}]);
  assert.ok(await evaluate('Evidence.read(Store.loadAll()[0]).every(row=>row.answered && row.timed===false && row.hintUsed===false)'));
  const storage = 'JSON.stringify(localStorage)';
  const before = await evaluate(storage);
  // 验证提供给历史模块的接口，真实收藏列表入口由集成验收覆盖。
  await click('#gm-history');
  assert.equal(await evaluate('Coaching.openFavorite(document.querySelector("#history-panel"),Store.loadAll()[0],Evidence.favorites()[0])'),true);
  assert.equal(await evaluate('document.querySelectorAll(".coach-analysis .pcard").length'),2);
  assert.equal(await evaluate('document.querySelector("[data-coach-amount]").value'),'');
  assert.doesNotMatch(await evaluate('document.querySelector(".coach-analysis").innerText'),/实战原行动|本题首选|加注到 100 BB/);
  await shot('play-marked-blind');
  await digit('1');
  assert.match(await evaluate('document.querySelector(".coach-comparison").innerText'),/实战原行动[\s\S]*加注到 100 BB/);
  await click('.coach-analysis [data-coach-lib]');
  await click('#lib-return-source');
  assert.match(await evaluate('document.querySelector(".coach-comparison").innerText'),/加注到 100 BB/);
  await click('[data-coach-back]');
  assert.equal(await evaluate(storage),before);
  await navigateTrainer();
  await click('.tab[data-view=game]');
  await evaluate(`(${installRepresentative.toString()})(window);true`);
  await click('#game-start');
  for (let i=0;i<3;i++) {
    await until('!!document.querySelector("[data-act=call]")');
    if (!i) {
      await click('[data-act=call]');
      await until('!!document.querySelector("#play-hint")');
      await click('#play-hint');
      assert.match(await evaluate('document.querySelector(".play-hint").innerText'),/24%.*9 ÷ 47/);
      await shot('play-odds');
    }
    await key('[data-act=fold]');
    await until('!!document.querySelector("#hand-next")');
    await click('#hand-next');
  }
  assert.deepEqual(await evaluate('Evidence.read(Store.loadAll()[0]).map(r=>r.hintUsed)'),[false,true,false,false]);
  console.log('七档宽度、六人全下、键盘与切工具、三手独立点评、收藏定位和只读重答均通过');
}
withBrowser(run,process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
