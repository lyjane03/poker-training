/* node test/mentor-test.js。独立合成记录和本机模型替身，无浏览器存档访问。 */
'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const window = {};
const sandbox = vm.createContext({ window, Practice:{create:() => ({})}, AbortController, setTimeout, clearTimeout });
for (const f of ['cards','range-core','evidence','questions','quiz','drill','contrast','game-strategy','game','mentor-core']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f+'.js'),'utf8'),sandbox);
}
const C = window.MentorCore;
const now = Date.now();
const state = { answered:true,timedOut:false,hintUsed:false,timed:false,elapsedMs:4000 };
function contrast(variant, index, chosenIndex, groupId = 'private-id') {
  const q = window.Contrast.question('contrast-' + variant + '-' + index);
  const bestIndex = q.options.findIndex(o => o.score === 100);
  const best = q.options[bestIndex], chosen = q.options[chosenIndex];
  return { ...q.detail, ...state, ...q.selection(chosen,best,groupId), chosenIndex, bestIndex,
    chosenLabel:chosen.label, bestLabel:best.label, order:[0,1,2] };
}
const base = contrast('flop',1,2);
const draw = { ...state, type:'odds', hole:['Ac','Qc'], board:['Jc','8c','3d','2h'],
  pot:9.5, bet:5, chosenLabel:'跟注 5 BB', bestLabel:'弃牌', timed:true };
const record = (type, details, sessionId) => ({ type, details, sessionId, ts:now, v:2 });
const records = [
  record('drill',[contrast('flop',0,1),{...base,hintUsed:true},contrast('flop',2,2)],'private-id'),
  record('draw',[draw,{...draw,timedOut:true,answered:false}],'draw'),
  record('drill',[contrast('opponent',0,2,'opponent')],'opponent'),
  record('game',[{result:'secret'}],'game'),
  {...record('drill',[base],'old'),v:1},
  {...record('drill',[base],'expired'),ts:now-31*86400000}
];
const fake = {qid:'fake',category:'test'};
assert.equal(C.practice(fake),null);
assert.equal(C.practice({id:'fake',cat:'odds'}),null);
assert.equal(C.recent([record('quiz',[fake],'fabricated')]).length,0);
for (const q of [...window.QuizData.QUESTIONS.map(item=>window.Quiz.question(item.id)),window.Drill.question('dr-pf-01')]) {
  const best = q.options.reduce((a,b)=>a.score >= b.score ? a : b);
  const chosen = q.options[0];
  const detail = {...state,...q.detail,...q.selection(chosen,best),chosenIndex:0,chosenLabel:chosen.label,
    bestIndex:q.options.indexOf(best),bestLabel:best.label};
  assert.ok(C.practice(detail),q.title);
  assert.equal(C.practice({...detail,chosenLabel:'下注 980 BB'}),null);
  assert.equal(C.practice({...detail,board:['XX']}),null);
  assert.ok(C.practice({...detail,answered:false,timedOut:true,chosen:null,chosenLabel:null,chosenIndex:null}));
}
const before = JSON.stringify(records);
const rows = C.recent(records,null,30,now);
assert.equal(rows.length,6);
const mixed = C.recent([record('draw',Array(9).fill(draw),'long'),...records]);
assert.equal(mixed.length,6);
assert.ok(mixed.some(r => r.fact.dimension === 'opponent'));
assert.ok(mixed.some(r => r.fact.dimension === 'strategy'));
assert.equal(C.recent(records,'math').length,2);
assert.equal(C.recent(records,'opponent').length,1);
assert.equal(C.recent(records,'speed').length,2);
assert.equal(C.recent(records,'strategy').length,3);
assert.equal(C.recent(records,'strategy','all').length,4);
assert.equal(C.recent(records.slice(3)).length,0);
assert.equal(rows[0].fact.percent,36);
assert.equal(rows[1].fact.percent,82);
assert.equal(rows[1].fact.hintUsed,true);
assert.equal(rows[1].ref.index,1);
assert.equal(rows[1].fact.topPair,'K');
assert.equal(rows[4].fact.answered,false);
assert.equal(rows[4].fact.timedOut,true);
assert.equal(rows[4].fact.choice,undefined);
assert.equal(C.practice({...base,hintUsed:undefined}).hintUsed,null);
assert.equal(C.practice({...base,paid:6}),null);
assert.equal(C.practice({...base,hole:['Kd','Kh']}),null);
assert.equal(C.practice({...base,pot:0}),null);
assert.equal(C.practice({...base,variant:'fake'}),null);
for (const invalid of [
  {id:'contrast-flop-1-extra'}, {id:'contrast-flop-0'}, {pairIndex:0}, {pot:1}, {stack:98}, {bestPaid:200},
  {paid:3,total:3}, {chosenIndex:1}, {bestIndex:2}, {chosenLabel:'下注 800 BB'}, {board:['Kd','7s','2c']},
  {hole:['Ad','Kh']}, {opponent:'虚构对手'}, {position:'BB'}
]) assert.equal(C.practice({...base,...invalid}),null,JSON.stringify(invalid));
for (const variant of ['flop','transfer','opponent']) {
  for (const i of [0,1,2]) assert.ok(C.practice(contrast(variant,i,i)));
}
assert.ok(C.practice({...base,timed:true,timedOut:true,answered:false,chosen:null,chosenIndex:null,
  chosenLabel:null,paid:null,total:null}));
const reviewed = C.recent([record('drill',[base],'repeat'),...records],'strategy',30,now,rows[1].ref);
assert.equal(reviewed.length,3);
assert.equal(reviewed.some(r => r.ref.sessionId === 'private-id' && r.ref.index === 1),false);
assert.ok(reviewed.some(r => r.ref.sessionId === 'repeat'));
const action = {
  street:'turn', board:draw.board, pot:14.5, toCall:5, type:'call', paid:5,
  snapshot:{
    v:1, hole:draw.hole, dealer:0, callCost:5,
    seats:[[null,95.5,0,4.5,4],[1,99.5,0,.5,1],[3,90.5,5,9.5,0],[2,100,0,0,1],[1,100,0,0,1],[0,100,0,0,1]],
    history:[[0,1,0,.5],[0,2,0,1],[0,0,4,2.5],[0,2,3,2.5],[1,2,2,0],[1,0,4,2],[1,2,3,2],[2,2,4,5]],
    legal:{actions:['call','raise','fold'],raise:{minExclusive:5,max:95.5,suggested:15,presets:[10,13,19.5,29]}}
  }
};
const ctx = window.Game.decisionContext(action);
Object.assign(ctx,{result:'secret',score:'secret',chosen:'secret',river:'Qh',revealed:'secret'});
ctx.seats[2].hole = ['Js','Jh'];
ctx.history[0].secret = ctx.legal.raise.secret = 'secret';
const fact = C.decision(ctx);
assert.equal(fact.history.at(-1).total,5);
assert.equal(fact.raiseAdditional.max,95.5);
assert.equal(fact.opponents[0].allIn,false);
assert.doesNotMatch(JSON.stringify(fact),/secret|Qh|Js|Jh/);
assert.deepEqual(fact,C.decision({...ctx,river:'8s',result:'won'}));
assert.equal(C.decision({...ctx,history:[{...ctx.history[0],street:'river'}]}),null);
assert.equal(C.decision({...ctx,board:ctx.board.concat('Ts')}),null);
for (const invalid of [
  {pot:980}, {pot:14}, {stack:95}, {bet:1}, {invested:5}, {callCost:2}, {toCall:8,callCost:8},
  {history:ctx.history.slice(0,-1)}, {legal:{...ctx.legal,raise:{...ctx.legal.raise,max:95}}},
  {legal:{actions:['check','raise'],raise:ctx.legal.raise}}
]) assert.equal(C.decision({...ctx,...invalid}),null,JSON.stringify(invalid));
const shortAction = JSON.parse(JSON.stringify(action));
shortAction.snapshot.seats[0] = [null,2,0,98,4];
shortAction.snapshot.history[5][3] = 95.5;
shortAction.snapshot.callCost = 2;
shortAction.pot = 108;
shortAction.snapshot.legal = {actions:['call','fold'],raise:null};
const short = C.decision(window.Game.decisionContext(shortAction));
assert.equal(short.shortCall,true);
assert.equal(short.raiseAdditional,null);
assert.equal(C.decision(null),null);

async function run() {
  let created = 0, destroyed = 0, prompt;
  const options = { source:'E2', question:'compare', stage:'apply', variant:'flop' };
  let response = options;
  const fake = {
    async availability(config) {
      assert.equal(config.expectedOutputs[0].languages[0],'zh');
      return 'available';
    },
    async create() {
      created++;
      return {
        destroy() { destroyed++; },
        async prompt(input,{responseConstraint}) {
          prompt = input;
          assert.equal(responseConstraint.additionalProperties,false);
          return typeof response === 'function' ? response() : JSON.stringify(response);
        }
      };
    }
  };
  const ask = (thought='',timeout=500) => C.suggest(rows,'home',thought,'flop',timeout);
  for (const state of ['unavailable','downloadable','downloading']) {
    window.LanguageModel = {...fake, availability:async () => state};
    assert.equal(await ask(),null);
  }
  assert.equal(created,0);
  window.LanguageModel = {availability:() => new Promise(()=>{})};
  assert.equal(await C.available(10),false);
  window.LanguageModel = fake;
  const first = await ask();
  assert.equal(first.index,1);
  assert.match(first.question,/一对 7/);
  assert.doesNotMatch(prompt,/private-id|secret|sessionId/);
  assert.match(prompt,/"selfReport":null/);
  const thought = '我想针对拿小对子也愿意跟大注的人。';
  response = {...options,variant:'opponent',stage:'adapt',question:'adjust'};
  const corrected = await ask(thought);
  assert.equal(corrected.variant,'opponent');
  assert.match(prompt,/selfReport.*拿小对子/);
  assert.match(corrected.question,/容易弃牌/);
  response = {...options,question:'topPair',stage:'demo'};
  assert.match((await ask()).question,/顶对/);
  response = {...options,question:'quick',stage:'timed'};
  assert.match((await ask()).question,/速度/);
  response = {...options,question:'price',source:'E4',variant:'draws'};
  assert.equal((await ask()).variant,'draws');
  for (const invalid of [
    {source:'E4',question:'adjust'}, {source:'E4',variant:'opponent',question:'price'},
    {question:'estimate'}, {variant:'unknown'}, {source:'E99'}, {source:'private-id'}, {amount:30},
    {question:'下注 14 BB'}, {execute:'open'}, {stage:'<img onerror="alert(1)">'}
  ]) {
    response = {...options,...invalid};
    assert.equal(await ask(),null);
  }
  response = () => 'broken';
  assert.equal(await ask(),null);
  response = () => { throw Error('local failure'); };
  assert.equal(await ask(),null);
  response = () => new Promise(()=>{});
  assert.equal(await ask('',10),null);
  response = {source:'E1',question:'price',stage:'uncertain'};
  assert.ok(await C.suggest([{fact}],'review'));
  assert.doesNotMatch(prompt,/Js|Jh|Qh|secret|private-id/);
  assert.match(prompt,/"history":/);
  response = {...response,variant:'flop'};
  assert.equal(await C.suggest([{fact}],'review'),null);
  assert.equal(created,destroyed);
  assert.equal(before,JSON.stringify(records));
  console.log('四项事实、提示、超时、隐私、分阶段与自述替身、非法题号及金额、请求失败和释放通过');
}
run().catch(error => {console.error(error);process.exitCode=1;});
