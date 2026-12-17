/* 完整普通使用旅程与旧档兼容。只从 club-layout-test 的临时 Chrome profile 调用。 */
'use strict';
const assert=require('node:assert/strict');

async function run({c,evaluate,until,shot,key,navigateTrainer}) {
  const width=663;
  await c('Emulation.setDeviceMetricsOverride',{width,height:707,deviceScaleFactor:1,mobile:false});
  await navigateTrainer();
  const active = 'document.querySelector(".view.active")';
  const text=sel=>evaluate(`document.querySelector(${JSON.stringify(sel)}).innerText`);
  const click=sel=>evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const select=async(sel,value)=>evaluate(`document.querySelector(${JSON.stringify(sel)}).value=${JSON.stringify(value)}`);
  const fit=async stage=>assert.equal(await evaluate('document.documentElement.scrollWidth'),width,`${stage}: 页面横向溢出`);
  const st='[localStorage.getItem("poker_trainer_records_v1"),localStorage.getItem("poker_trainer_records_v1_backup")]';
  const latest=()=>evaluate('window.Store.loadAll()[0]');
  const ids=[];

  // 题库和听牌使用正常可见首页选项（5题），不注入答案、跳过题目或改计时器。
  for(const exercise of [
    {view:'quiz', count:'#quiz-count',start:'#quiz-start',section:'#quiz-session',feedback:'#quiz-feedback',next:'#quiz-next',history:'#quiz-history',type:'quiz',done:'本组训练完成'},
    {view:'draws',count:'#draws-count',start:'#draws-start',section:'#draws-session',feedback:'#draws-feedback',next:'#draws-next',history:'#draws-history',type:'draw',done:'本组特训完成'}
  ]) {
    await key('.tab[data-view=practice]');
    await key(`#view-practice [data-open=${exercise.view}]`);
    await select(exercise.count,'5');
    await key(exercise.start);
    for(let i=0;i<5;i++) {
      const option=exercise.section+' .opt:not([disabled])';
      await until(`!!document.querySelector(${JSON.stringify(option)})`);
      if(i===0){ await fit(exercise.view+' question'); await shot(`step5-${exercise.type}-question-663`); }
      await key(option);
      await until(`!!document.querySelector(${JSON.stringify(exercise.next)})`);
      const response=await text(exercise.feedback+' .explain');
      assert.match(response,/本题得分/);
      assert.doesNotMatch(response,/超时未作答/);
      await key(exercise.next);
    }
    assert.match(await text(exercise.section),new RegExp(exercise.done));
    const record=await latest();
    assert.equal(record.type,exercise.type); assert.equal(record.count,5); assert.equal(record.details.length,5);
    ids.push(record.id);
    await fit(exercise.view+' summary'); await shot(`step5-${exercise.type}-summary-663`);
    await key(exercise.history);
    assert.equal(await evaluate(`${active}.id`),'view-history');
    const row=`.record[data-id="${record.id}"]`;
    await click(row+' .r-top'); assert.match(await text(row),/第 1 题/);
    await click(row+' .r-top');
    console.log(`663px · 普通${exercise.type==='quiz'?'题库训练':'听牌特训'}5题 → 点选/反馈 → 组成绩 → 存档/历史展开：通过`);
  }

  // 普通三手自由练习：不安装牌例 fixture，不替换 AI，实走产品已有 3 手选项。
  await key('.tab[data-view=game]'); await select('#game-hands','3'); await key('#game-start');
  const beforeGame=await evaluate(st);
  for(let hand=0;hand<3;hand++) {
    let decisions=0;
    while(true) {
      await until(`document.querySelector('#hand-next') || document.querySelector('.action-buttons [data-act]')`);
      if(await evaluate('!!document.querySelector("#hand-next")')) break;
      if(++decisions>50) throw new Error('普通自由练习单手玩家决策超限');
      const action=await evaluate(`(document.querySelector('.action-buttons [data-act=call]') || document.querySelector('.action-buttons [data-act=check]') || document.querySelector('.action-buttons [data-act=fold]')).dataset.act`);
      await fit(`normal table ${hand+1}`);
      if(hand===0&&decisions===1) await shot('step5-normal-table-663');
      await key(`.action-buttons [data-act=${action}]`);
    }
    assert.ok(decisions>0,`正常路线第${hand+1}手必须包含玩家决策`);
    assert.match(await text('#game-table'),/本手操作点评/);
    assert.ok(await evaluate('!!document.querySelector("#game-table .hand-verdict")'));
    await fit(`normal settlement ${hand+1}`);
    assert.deepEqual(await evaluate(st),beforeGame,'整场结束前不提前保存');
    if(hand===0) {
      const first='#game-table [data-coach-row="0"]';
      await shot('step5-normal-notes-663',false);
      await key(first+' [data-coach-show]');
      assert.match(await text(first+' .coach-answer'),/本题首选/);
      await key(first+' [data-coach-redo]');
      assert.equal(await evaluate('!!document.querySelector(".coach-review")'),false);
      assert.equal(await evaluate('!!document.querySelector("#hand-reveal")'),false);
      const legal=await evaluate('document.querySelector(".coach-choice-buttons [data-coach-act]:not([data-coach-act=raise])").dataset.coachAct');
      await key(`[data-coach-act=${legal}]`);
      assert.match(await text('.coach-compare-grid'),/实战原行动[\s\S]*本次重答[\s\S]*本题首选/);
      await key('[data-coach-back]');
      assert.deepEqual(await evaluate(st),beforeGame,'普通对局重答不写存档');
    }
    await key('#hand-next');
  }
  assert.match(await text('#game-table'),/本场对局结束/);
  const game=await latest(); assert.equal(game.type,'game'); assert.equal(game.hands,3); assert.equal(game.details.length,3);
  ids.push(game.id);
  await fit('normal game summary'); await shot('step5-normal-game-summary-663');
  await key('#gm-history');
  assert.equal(await evaluate(`${active}.id`),'view-history');
  const history=await text('#history-panel');
  for(const pattern of [/训练诊断/,/训练成绩走势/,/题库 · 按主题错误率/,/对局 · 按街失误率/,/听牌 · 按题型错误率/]) assert.match(history,pattern);
  assert.ok(await evaluate(`${JSON.stringify(ids)}.every(id=>!!document.querySelector('.record[data-id="'+id+'"]'))`));
  const gameRow=`.record[data-id="${game.id}"]`;
  await click(gameRow+' .r-top'); assert.equal(await evaluate(`document.querySelectorAll('${gameRow} .history-coaching').length`),3);
  await fit('normal history'); await shot('step5-normal-history-663');
  await click(gameRow+' .r-top');
  console.log('663px · 普通3手六人桌 → 单手手记/直接答案/盲重答 → 本场总结 → 历史成绩走势与失误分布：通过');

  // 只在临时浏览器档案写入旧格式代表记录，复现缺少最近新增字段，禁止清除记录。
  const old=[
    {type:'quiz',title:'旧格式题库（测试）',avgScore:80,count:1,good:1,details:[{title:'旧格式题目',category:'位置',catKey:'multiway',chosen:'call',best:'call',score:80,theory:'旧题理论'}]},
    {type:'draw',title:'旧格式听牌（测试）',avgScore:80,count:1,good:1,details:[{type:'outs',ok:true,score:80}]},
    {type:'range',title:'旧格式范围（测试）',avgScore:80,count:1,good:1,details:[{posKey:'BTN',actionKey:'open',score:80}]},
    {type:'drill',title:'旧格式场景（测试）',avgScore:80,count:1,good:1,details:[{title:'旧格式场景题',cat:'cbet',ok:true,score:80}]},
    {type:'game',title:'旧格式对局（测试）',hands:1,totalDelta:1,score:80,goodActions:1,badActions:0,details:[{handNo:1,heroHand:'AKs',aiHand:'QQ',result:'旧手牌',heroDelta:1,score:80,handLog:['旧日志'],reviews:[{grade:'good',title:'旧点评',body:'旧版正文',theory:'旧理论',action:{street:'flop',board:['Ks','8s','3d'],type:'call',amount:2,toCall:2,pot:8}}]}]}
  ];
  const legacy=await evaluate(`${JSON.stringify(old)}.map(r=>window.Store.add(r))`);
  const seeded=await evaluate(st); assert.equal(seeded[0],seeded[1]);
  // 重开文件后读取旧档，验收不依赖页面内已有 state。
  await navigateTrainer(); await key('.tab[data-view=history]');
  for(const record of legacy) {
    const row=`.record[data-id="${record.id}"]`;
    await click(row+' .r-top');
    assert.ok(await evaluate(`!!document.querySelector('${row} .detail-body')`));
    assert.ok((await text(row)).includes(record.title));
    if(record.type==='game') {
      assert.match(await text(row),/旧点评[\s\S]*旧版正文[\s\S]*旧理论/);
      assert.equal(await evaluate(`!!document.querySelector('${row} [data-coach-redo],${row} [data-coach-show]')`),false);
      await click(row+' .history-coaching > details summary');
      assert.match(await text(row),/旧日志/);
      await shot('step5-old-game-history-663');
    }
    await fit('legacy '+record.type);
    await click(row+' .r-top'); assert.equal(await evaluate(`!!document.querySelector('${row} .detail-body')`),false);
  }
  assert.deepEqual(await evaluate(st),seeded,'旧五类阅读不能改写主备');
  console.log('663px · 旧五类记录重开文件、展开详情、旧对局无伪造答案/重答、日志不折叠、主备不变：通过');
}

module.exports={run};
