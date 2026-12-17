/* 独立 Chrome 验收：node test/club-layout-test.js <证据目录> --coaching-only
 * 使用完全独立临时 profile，固定发牌/AI，但走正式版按钮、引擎、结算与 Store。
 */
'use strict';
const assert=require('node:assert/strict');
const {installRepresentative}=require('./coaching-fixture');

async function run({c,evaluate,until,shot,key,navigateTrainer}) {
  const st='[localStorage.getItem("poker_trainer_records_v1"),localStorage.getItem("poker_trainer_records_v1_backup")]';
  const click=sel=>evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const text=sel=>evaluate(`document.querySelector(${JSON.stringify(sel)}).innerText`);
  const exists=sel=>evaluate(`!!document.querySelector(${JSON.stringify(sel)})`);
  const sizing=async width=>assert.equal(await evaluate('document.documentElement.scrollWidth'),width,`页面横向溢出 ${width}px`);
  async function playFixture(route) {
    await navigateTrainer();
    await evaluate(`(${installRepresentative.toString()})(window); true`);
    await key('.tab[data-view="game"]');
    // 只为本测试走一手就存档，不在正式页面添加测试选项。
    await evaluate(`(()=>{const s=document.querySelector('#game-hands');s.add(new Option('测试一手','1'));s.value='1';})()`);
    await key('#game-start');
    for(const [street,type,paid] of route) {
      await until(`document.querySelector('#view-game.active .table-info strong')?.innerText === ${JSON.stringify(street)} && document.querySelector('.action-buttons [data-act=${type}]')`);
      if(type==='raise') await evaluate(`document.querySelector('#raise-amt').value=${paid}`);
      await key(`.action-buttons [data-act=${type}]`);
    }
    await until(`!!document.querySelector('#hand-next')`);
  }
  for(const width of [320,663,1160]) {
    await c('Emulation.setDeviceMetricsOverride',{width,height:707,deviceScaleFactor:1,mobile:false});
    await playFixture([['翻牌前','call',2.5],['翻牌圈','raise',9],['转牌圈','check',0],['河牌圈','raise',12.5]]);
    const before=await evaluate(st);
    assert.equal(await text('.hand-verdict h3'),'整体合理，有条件项');
    assert.match(await text('.coach-focus'),/翻牌圈/);
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('#game-table .coach-grade'),e=>e.innerText)`),['合理','有条件可用','推荐','推荐']);
    await sizing(width);
    if(width===663) {
      const head=await evaluate(`Array.from(document.querySelectorAll('.hand-verdict,[data-coach-row="0"] .lesson-tools'),e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom};})`);
      assert.equal(head.length,2); assert.ok(head.every(r=>r.top>=0&&r.bottom<=707),`首屏判断与答案入口: ${JSON.stringify(head)}`);
      await shot('step4-notes-first-screen-663',false);
    }
    for(const [index,patterns] of [
      [0,[/本题首选[\s\S]*加注到 8 BB/,/BTN（按钮位）/,/开池，是翻牌前第一个主动加注/,/范围是对手可能拿来采取这一行动的一组手牌/,/再加注的机会留给两盲/]],
      [2,[/本题首选[\s\S]*过牌/,/12.5[\s\S]*37/,/33.8%/,/弃 33 次[\s\S]*净亏 29 BB/,/弃 34 次[\s\S]*净赢 8 BB/,/9 ÷ 46/,/CO 跟到 9 BB/,/免费见河牌/]],
      [3,[/本题首选[\s\S]*下注 12.5 BB/,/坚果同花（当前最大牌型）/,/较弱成牌跟注能让你额外多赢/,/最多 12.5 BB/]]
    ]) {
      const row=`[data-coach-row="${index}"]`;
      await key(row+' [data-coach-show]');
      const content=await text(row+' .coach-answer');
      for(const p of patterns) assert.match(content,p,`${width}px 决策${index+1}直接答案`);
      await sizing(width);
      if(width===663) await shot(`step5-answer-street-${index}-663`);
      await key(row+' [data-coach-show]');
    }
    const flop='[data-coach-row="1"]';
    assert.equal(await exists(flop+' .solution'),false);
    await key(flop+' [data-coach-show]');
    await until(`document.querySelector('${flop} .coach-answer')?.hidden===false`);
    const basic=await text(flop+' .coach-answer');
    assert.match(basic,/本题首选[\s\S]*跟注 3 BB/);
    for(const p of [/9.5[\s\S]*3/,/24%/,/75 BB/,/9 ÷ 47|9\/47/,/24.5 BB/]) assert.match(basic,p);
    assert.equal(await evaluate(`document.querySelector('${flop} .math-example').open`),false);
    await sizing(width);
    await shot(`step4-basic-answer-${width}`);
    await key(flop+' .math-example summary');
    assert.equal(await evaluate(`document.querySelector('${flop} .math-example').open`),true);
    const expanded=await text(flop+' .math-example');
    for(const p of [/990/,/461/,/253/,/45%/,/55%/,/857.5/,/0.425/,/2.06/,/不能证明加注比跟注好/]) assert.match(expanded,p);
    const styles=await evaluate(`Array.from(document.querySelectorAll('${flop} .solution li'),el=>{const title=el.querySelector('h4.step-heading');const label=title.querySelector('.step-kind');const paragraph=el.querySelector('p');const h=getComputedStyle(title),tag=getComputedStyle(label),p=getComputedStyle(paragraph),m=getComputedStyle(el,'::marker');return {heading:h.fontSize,headingWeight:h.fontWeight,headingLine:h.lineHeight,marker:m.fontSize,markerWeight:m.fontWeight,tag:tag.fontSize,tagWeight:tag.fontWeight,body:p.fontSize,wrap:h.whiteSpace,order:title.lastElementChild===label&&title.nextElementSibling===paragraph};})`);
    assert.ok(styles.length>=5); for(const style of styles) assert.deepEqual(style,{heading:'18px',headingWeight:'650',headingLine:'27.9px',marker:'18px',markerWeight:'650',tag:'16px',tagWeight:'400',body:'16px',wrap:'normal',order:true});
    await sizing(width); await shot(`step4-deep-math-${width}`);
    // 直接答案已展开时进盲重答；原手记、亮牌、后续牌与结论必须全部移出根节点。
    await key(flop+' [data-coach-redo]');
    assert.ok(await exists('.coach-analysis'));
    assert.equal(await exists('#hand-reveal'),false);
    assert.equal(await exists('.coach-review'),false);
    assert.equal(await evaluate(`document.querySelectorAll('[data-coach-board] .pcard').length`),3);
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('[data-coach-board] .pcard'),e=>e.getAttribute('aria-label'))`),['K♠','8♠','3♦']);
    let blind=await text('.coach-analysis');
    assert.match(blind,/CO.*下注 3 BB/);
    assert.doesNotMatch(blind,/加注到 9 BB|本题首选|实战原行动|有条件可用|7♠|2♦/);
    await sizing(width); await shot(`step4-blind-${width}`);
    await evaluate(`document.querySelector('[data-coach-amount]').value=3`);
    await key('[data-coach-act="raise"]');
    assert.match(await text('[data-coach-error]'),/合法操作/);
    await key('[data-coach-act="call"]');
    assert.match(await text('.coach-compare-grid'),/实战原行动[\s\S]*加注到 9 BB[\s\S]*本次重答[\s\S]*跟注 3 BB[\s\S]*本题首选[\s\S]*跟注 3 BB/);
    await sizing(width); await shot(`step4-redo-result-${width}`);
    await key('[data-coach-retry]'); assert.equal(await exists('.coach-comparison'),false);
    await key('[data-coach-point="2"]');
    assert.equal(await evaluate(`document.querySelectorAll('[data-coach-board] .pcard').length`),4);
    assert.doesNotMatch(await text('.coach-analysis'),/7♠|本题首选|实战原行动/);
    await key('[data-coach-back]');
    assert.ok(await exists('#hand-reveal'));
    assert.equal(await evaluate(`document.querySelector('${flop} .math-example').open`),true);
    assert.deepEqual(await evaluate(st),before);
    await click('#hand-next');
    assert.match(await text('#game-table'),/本场对局结束/);
    const record=await evaluate('window.Store.loadAll()[0]');
    assert.deepEqual(record.details[0].reviews.map(r=>r.action.paid),[2.5,9,0,12.5]);
    assert.equal(record.score,90); assert.equal(record.totalDelta,25.5);
    const saved=await evaluate(st); assert.equal(saved[0],saved[1]);
    await click('#gm-history');
    const selector=`.record[data-id="${record.id}"]`;
    await click(selector+' .r-top');
    const histFlop=selector+' '+flop;
    assert.equal(await text(selector+' .hand-verdict h3'),'整体合理，有条件项');
    await click(histFlop+' [data-coach-show]');
    assert.equal(await text(histFlop+' .coach-answer'),basic);
    await click(selector+' .history-coaching > details summary');
    assert.equal(await exists(histFlop),true);
    assert.equal(await evaluate(`document.querySelector('${selector} .history-coaching > details').open`),true);
    const histBefore=await evaluate(st);
    await click(histFlop+' [data-coach-redo]');
    assert.equal(await exists(selector),false);
    assert.equal(await exists('#h-list'),false);
    assert.equal(await evaluate(`document.querySelectorAll('[data-coach-board] .pcard').length`),3);
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('[data-coach-board] .pcard'),e=>e.getAttribute('aria-label'))`),['K♠','8♠','3♦']);
    assert.doesNotMatch(await text('.coach-analysis'),/加注到 9 BB|本题首选|实战原行动|7♠|2♦/);
    await click('[data-coach-act="call"]'); assert.match(await text('.coach-compare-grid'),/跟注 3 BB/);
    await click('[data-coach-back]'); assert.equal(await exists(histFlop),true);
    assert.deepEqual(await evaluate(st),histBefore);
    await click(histFlop+' [data-coach-lib]');
    assert.equal(await exists('#lib-return-source'),true);
    await click('#lib-return-source');
    assert.equal(await exists(histFlop),true);
    assert.deepEqual(await evaluate(st),histBefore);
    await sizing(width); await shot(`step4-history-${width}`);
    console.log(`${width}px · 固定 AQ 实际打牌、90分/+25.5BB、四街直接答案和深层算例、字体层级、重答及重试、历史入口和知识库返回、主备存档不变：通过`);
  }
  // 另一实际路线：翻牌只跟 3、转牌过牌，重走引擎而不仅替换算例数据。
  await c('Emulation.setDeviceMetricsOverride',{width:663,height:707,deviceScaleFactor:1,mobile:false});
  await playFixture([['翻牌前','call',2.5],['翻牌圈','call',3],['转牌圈','check',0],['河牌圈','raise',6.5]]);
  const turn='[data-coach-row="2"]';
  assert.match(await text(turn),/底池 12.5 BB/);
  await key(turn+' [data-coach-show]');
  const flat=await text(turn+' .coach-answer');
  assert.match(flat,/首选[\s\S]*过牌/);
  assert.match(flat,/6.5[\s\S]*19/); assert.match(flat,/没有面对你的加注/); assert.match(flat,/9 ÷ 46/);
  assert.doesNotMatch(flat,/CO 跟到 9 BB/); await sizing(663);
  await shot('step5-flat-call-turn-answer-663');
  console.log('663px · 固定 AQ 翻牌平跟真实替代开局 → 转牌过牌原池12.5，备选下注6.5，未观察到CO跟加注：通过');
}
module.exports={run};
