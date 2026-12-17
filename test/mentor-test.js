/* node test/mentor-test.js。独立合成记录和本机模型替身，无浏览器存档访问。 */
'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const window = {};
const sandbox = vm.createContext({ window, AbortController, setTimeout, clearTimeout });
for (const f of ['cards','evidence','mentor-core']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f+'.js'),'utf8'),sandbox);
}
const C = window.MentorCore;
const now = Date.now();
const state = { answered:true,timedOut:false,hintUsed:false,timed:false,elapsedMs:4000 };
const base = { ...state, cat:'contrast', variant:'flop', hole:['As','Kh'], board:['Kd','7c','2s'],
  position:'BTN', pot:5.5, stack:97.5, chosen:'bet', paid:4.5, total:4.5, bestPaid:2 };
const draw = { ...state, type:'odds', hole:['Ac','Qc'], board:['Jc','8c','3d','2h'],
  pot:9.5, bet:5, chosenLabel:'跟注 5 BB', bestLabel:'弃牌', timed:true };
const record = (type, details, sessionId) => ({ type, details, sessionId, ts:now, v:2 });
const records = [
  record('drill',[{...base,paid:2,total:2,board:['Ad','8c','3s']},{...base,hintUsed:true},
    {...base,board:['Kc','9c','8d']}],'private-id'),
  record('draw',[draw,{...draw,timedOut:true,answered:false}],'draw'),
  record('drill',[{...base,variant:'opponent',opponent:'拿小对子也常跟大注'}],'opponent'),
  record('game',[{result:'secret'}],'game'),
  {...record('drill',[base],'old'),v:1},
  {...record('drill',[base],'expired'),ts:now-31*86400000}
];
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
const ctx = {
  street:'turn',hole:draw.hole,board:draw.board,position:'BTN',pot:14.5,stack:95.5,bet:0,toCall:5,callCost:5,
  seats:[{idx:0,stack:95.5,bet:0,invested:4.5,position:'BTN'},
    {idx:2,stack:90.5,bet:5,invested:9.5,position:'BB',style:'tight',pending:false,allIn:false,hole:['Js','Jh']}],
  history:[{street:'turn',position:'BB',type:'raise',total:5,secret:'secret'}],
  legal:{actions:['call','raise','fold'],raise:{minExclusive:5,max:95.5,secret:'secret'}},
  result:'secret',score:'secret',chosen:'secret',river:'Qh',revealed:'secret'
};
const fact = C.decision(ctx);
assert.equal(fact.history[0].total,5);
assert.equal(fact.raiseAdditional.max,95.5);
assert.equal(fact.opponents[0].allIn,false);
assert.doesNotMatch(JSON.stringify(fact),/secret|Qh|Js|Jh/);
assert.deepEqual(fact,C.decision({...ctx,river:'8s',result:'won'}));
assert.equal(C.decision({...ctx,history:[{...ctx.history[0],street:'river'}]}),null);
assert.equal(C.decision({...ctx,board:ctx.board.concat('Ts')}),null);
const short = C.decision({...ctx,stack:2,callCost:2,legal:{actions:['call','fold'],raise:null}});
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
