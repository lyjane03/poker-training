// 从位置示范进入，跨工具、暂停、重开后原位答完，对照牌面、条件、记录及回看。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {withBrowser} = require('./browser');
const out = process.argv[2];

async function verify(width,height) {
  await withBrowser(async ({c,click,key,evaluate,shot,navigateTrainer,resize,until})=>{
    await resize(width,height);
    await navigateTrainer();
    const active = '.view.active';
    const table = async () => evaluate(`(() => {
      const root=document.querySelector('.view.active');
      const cards=s=>[...root.querySelectorAll(s+' .pcard')].map(x=>x.getAttribute('aria-label'));
      const text=s=>root.querySelector(s).innerText;
      const table=root.querySelector('.tv-felt').getBoundingClientRect();
      return {hole:cards('.tv-hero'), board:cards('.tv-community'),pot:text('.tv-pot'),
        stacks:[...root.querySelectorAll('.tv-stack')].map(el=>el.innerText),
        geometry:[table.x,table.y+scrollY,table.width,table.height],width:document.documentElement.scrollWidth};
    })()`);
    const control = sel => click(active+' '+sel);
    const text = () => evaluate('document.querySelector(".view.active").innerText');
    const storage = `['poker_trainer_records_v1','poker_trainer_records_v1_backup'].map(k=>localStorage.getItem(k))`;
    const before = await evaluate(storage);
    await control('[data-open=contrast]');
    const boards = [['A♦','8♣','3♠'],['K♦','7♣','2♠'],['K♣','9♣','8♦']];
    for (const [i,board] of boards.entries()) {
      const scene = await table();
      assert.equal(scene.width,width);
      assert.deepEqual(scene.hole,['A♠','K♥']);
      assert.deepEqual(scene.board,board);
      assert.match(scene.pot,/5\.5 BB/);
      assert.deepEqual(scene.stacks,['97.5 BB','97.5 BB']);
      const initial = await text();
      assert.match(initial,/36%/); assert.match(initial,/82%/);
      if(i===1) {
        await click('[data-view=tools]');
        await control('[data-open=library]');
        await click('#return-session');
        assert.equal(await text(),initial);
        await control('#contrast-hint');
        await control('#contrast-pause');
        await navigateTrainer();
        await click('#continue-draft');
        assert.deepEqual(await table(),scene);
      }
      if(i===0 || i===1) await shot('flop-'+width+'-'+i,false);
      if (i===0) {
        const k={key:'2',code:'Digit2',windowsVirtualKeyCode:50};
        for (const type of ['keyDown','keyUp']) await c('Input.dispatchKeyEvent',{type,...k});
      } else if(i===1) await control('.tv-option[data-choice="2"]');
      else await key('.view.active .tv-option[data-choice="2"]');
      assert.deepEqual(await table(),scene,'作答后牌面、位置及筹码必须保持原位');
      assert.ok(await evaluate(`[...document.querySelectorAll('.view.active .tv-card')].every(card=>{
        const r=card.getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight;
      })`), '反馈时不能把任何手牌或公共牌推到屏幕外');
      if(i===1) {
        const feedback = await text();
        await click('[data-view=tools]');
        await control('[data-open=equity]');
        await click('#return-session');
        assert.equal(await text(),feedback);
        await shot('feedback-'+width,false);
      }
      await control('#contrast-next');
    }
    const after = await evaluate(storage);
    assert.ok(after[0] && after[0]===after[1]);
    const rows=JSON.parse(after[0]);
    assert.equal(rows.length,1);
    assert.equal(rows[0].type,'drill');
    const details=rows[0].details;
    assert.deepEqual(details.map(d=>d.paid),[2,4.5,4.5]);
    assert.deepEqual(details.map(d=>d.bestPaid),[2,2,4.5]);
    assert.deepEqual(details.map(d=>d.hintUsed),[false,true,false]);
    assert.equal(await evaluate('Evidence.loadDraft()'),null);
    assert.equal(await evaluate('document.documentElement.scrollWidth'),width);
    await shot('summary-'+width);
    await control('[data-review="1"]');
    assert.deepEqual((await table()).board,boards[1]);
    assert.match(await text(),/4\.5 BB/);
    await control('.mn-inline summary');
    await until('!!document.querySelector(".view.active .mn-body p")');
    assert.equal(await evaluate('document.querySelectorAll(".view.active .mn-entry").length'),2,
      '第二手已是当前依据，只应附上另外两手');
    assert.equal(await evaluate('!!Contrast.question("contrast-flop-1-x")'),false);
    await shot('second-hand-'+width,false);
    assert.deepEqual(await evaluate(storage),after);
    if (out) fs.writeFileSync(path.join(out,'contrast-'+width+'.json'),JSON.stringify({before,after},null,2));
    console.log(width,'示范、工具返回、暂停重开、数字键与点选、三手总结、第二手回看及主备验证通过');
  },out);
}
(async()=>{for(const [w,h] of [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]]) await verify(w,h);})()
  .catch(error=>{console.error(error);process.exitCode=1;});
