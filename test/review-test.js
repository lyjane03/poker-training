/* 单测：保留 33 暗低对历史回归，并直接以行动前快照调用生产纯点评 API。
 * 用法：node test/review-test.js
 * 覆盖真实判断、固定 AQ 代表路线、数值枚举、候选变更和信息边界。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

/* ---------- DOM mock（同 harness）---------- */
function makeEl() {
  const handlers = {};
  return {
    dataset: {}, value: '',
    classList: { _s: new Set(), add(c){this._s.add(c);}, remove(c){this._s.delete(c);}, toggle(c,f){f===undefined?(this._s.has(c)?this._s.delete(c):this._s.add(c)):(f?this._s.add(c):this._s.delete(c));}, contains(c){return this._s.has(c);} },
    addEventListener(ev, fn) { (handlers[ev] ||= []).push(fn); },
    click() { (handlers.click || []).forEach(fn => fn()); }
  };
}
let currentHTML = '';
const tableEl = makeEl();
Object.defineProperty(tableEl, 'innerHTML', {
  get() { return currentHTML; },
  set(v) { currentHTML = v; }
});
global.document = { querySelector: () => makeEl(), querySelectorAll: () => [] };
global.window = {};
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.alert = () => {};

for (const f of ['cards.js', 'range-core.js', 'store.js', 'game-strategy.js', 'game.js']) {
  (0, eval)(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'));
}

/* 保留旧源代码断言及独立牌面复算；下方再直接验证新生产评分 API。 */
const src = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
const PC = window.PokerCore;

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`); }
}

console.log('== 1. 源码包含新评分分支 =='); 
check('underpair（口袋对未中三条）判定存在', src.includes('const underpair = onePair'));
check('weakPair（低于公共第二大牌）判定存在', src.includes('const weakPair = onePair'));
check('betSize 尺度分档存在', src.includes('const betSize ='));
check('「暗低对跟大注」bad 分支存在', src.includes('暗低对跟大注'));
check('「低对跟大注」bad 分支存在', src.includes('低对跟大注'));
check('「空气牌跟注」bad 分支存在', src.includes('跟注站行为'));

console.log('== 2. 用户手牌（3d3c, T74-Q-6）相对牌力复算 ==');
const hole = ['3d', '3c'];
const streets = [
  { name: '翻牌 4d Th 7c', board: ['4d', 'Th', '7c'], toCall: 7,  pot: 15.5 },
  { name: '转牌 +Qh',      board: ['4d', 'Th', '7c', 'Qh'], toCall: 14, pot: 29.5 },
  { name: '河牌 +6c',      board: ['4d', 'Th', '7c', 'Qh', '6c'], toCall: 30, pot: 57.5 }
];
for (const st of streets) {
  const made = PC.evaluate7(hole.concat(st.board));
  const bv = st.board.map(c => PC.cardValue(c)).sort((a, b) => b - a);
  const pairRank = made.category === 1 ? made.tiebreak[0] : 0;
  const underpair = made.category === 1 && hole[0][0] === hole[1][0] && pairRank < bv[0];
  const outs = PC.countOuts(hole, st.board);
  const betSize = st.toCall / st.pot;
  const bigBet = betSize > 0.35;
  console.log(`  ${st.name}: ${made.categoryName}${pairRank ? '（对' + pairRank + '）' : ''} ` +
    `underpair=${underpair} outs=${outs ? outs.outs : 0} betSize=${(betSize * 100).toFixed(0)}% bigBet=${bigBet}`);
  check(`${st.name} 判定为暗低对`, underpair === true);
  check(`${st.name} 无有效听牌`, !outs || outs.outs === 0);
}

console.log('== 3. 预期评级 ==');
console.log('  翻牌/转牌/河牌跟注 → bad（暗低对跟大注）；翻牌前跟注 1BB → good（可玩牌合理价格）');

/* 直接调用生产点评入口，不用测试中独立复制策略判断。以真实结构的 v1 snapshot 构造固定路线。 */
const G = window.Game;
const board = ['Ks','8s','3d','2d','7s'];
const pre = [[0,1,0,.5],[0,2,0,1],[0,3,1,0],[0,4,1,0],[0,5,4,2.5]];
const afterPre = pre.concat([[0,0,3,2.5],[0,1,1,.5],[0,2,1,1]]);
const afterBet = afterPre.concat([[1,5,4,3]]);
const afterRaise = afterBet.concat([[1,0,4,9],[1,5,3,9]]);
const afterTurn = afterRaise.concat([[2,5,2,0],[2,0,2,0]]);
const afterCall = afterBet.concat([[1,0,3,3]]);

function actionFixture(street, invested, oppInvested, heroBet, opponentBet, history, type, paid, overrides = {}) {
  const level = ['preflop','flop','turn','river'].indexOf(street);
  const isPre = level === 0, toCall = Math.max(0, opponentBet-heroBet), cost = Math.min(toCall,100-invested);
  const seats = [[null,100-invested,heroBet,invested,4],[1,99.5,isPre?.5:0,.5,isPre?4:1],
    [3,99,isPre?1:0,1,isPre?4:1],[2,100,0,0,1],[1,100,0,0,1],[0,100-oppInvested,opponentBet,oppInvested,0]];
  const pot = invested+oppInvested+1.5;
  const legal = { actions: toCall ? ['call','raise','fold'] : ['check','raise'], raise: { minExclusive: toCall,max:100-invested,suggested:toCall ? toCall*3 : Math.round(pot)/2,presets:[1,2,3,4] } };
  return { street, board:board.slice(0,[0,3,4,5][level]), type, paid, total:heroBet+paid, amount:type==='raise'?paid:undefined, toCall,pot,
    snapshot:{v:1,hole:['As','Qs'],dealer:0,seats,history,callCost:cost,legal}, ...overrides };
}
const examples = [
  actionFixture('preflop',0,2.5,0,2.5,pre,'call',2.5),
  actionFixture('flop',2.5,5.5,0,3,afterBet,'raise',9),
  actionFixture('turn',11.5,11.5,0,0,afterRaise.concat([[2,5,2,0]]),'check',0),
  actionFixture('river',11.5,11.5,0,0,afterTurn.concat([[3,5,2,0]]),'raise',12.5)
];
const lessons = examples.map(action => G.reviewDecision(G.decisionContext(action), action));
const near = (a,b) => Math.abs(a-b)<1e-8;
const prose = steps => steps.flatMap(s => s.paragraphs).join(' ');
console.log('== 4. 固定 BTN 同花 AQ 代表样例（调用生产点评 API） ==');
check('四街判断依次合理、有条件可用、推荐、推荐', JSON.stringify(lessons.map(l=>l?.level))===JSON.stringify(['reasonable','conditional','recommended','recommended']));
check('四街首选依次加到8、跟3、过牌、下注12.5', JSON.stringify(lessons.map(l=>[l?.preferred.type,l?.preferred.paid]))===JSON.stringify([['raise',8],['call',3],['check',0],['raise',12.5]]));
check('四街旧评分映射和理论章节兼容', JSON.stringify(lessons.map(l=>l?.grade))===JSON.stringify(['good','mixed','good','good']) && lessons.every(l=>!!l.theory?.name&&!!l.theory?.cat));
check('每条教学步骤含标题、性质标签、段落', lessons.every(l=>l.steps.every(s=>!!s.title&&!!s.kind&&s.paragraphs.length&&s.paragraphs.every(p=>typeof p==='string'))));
const savedReviews = lessons.map((l,i)=>({grade:l.grade,level:l.level,action:examples[i]}));
const verdict = G.handVerdict(savedReviews);
check('整手判断整体合理、有条件项，定位翻牌', verdict.label==='整体合理，有条件项' && verdict.focus.street==='flop' && verdict.focus.index===1 && verdict.counts.recommended===2);
check('旧档不伪造整手判断或重答', G.handVerdict([{grade:'good',action:{street:'flop'}}])===null && G.reviewDecision(null,{type:'call'})===null);
check('翻牌前可解释范围与盲位加价风险', /AJ、KQ、同花连张/.test(prose(lessons[0].steps)) && /再加注的机会留给两盲/.test(prose(lessons[0].steps)));
check('面向新手说明位置简称、筹码单位、开池和范围', /BTN（按钮位）/.test(prose(lessons[0].steps)) && /1 BB 等于一份大盲注/.test(prose(lessons[0].steps)) && /开池，是翻牌前第一个主动加注/.test(prose(lessons[0].steps)) && /范围是对手可能拿来采取这一行动的一组手牌/.test(prose(lessons[0].steps)));
console.log('== 5. 跟注、补牌与半诈唬分支收益 ==');
const flop = lessons[1], fmath = flop.math;
check('跟注底池赔率9.5比3，3/12.5 = 24%', fmath.call.pot===9.5&&fmath.call.cost===3&&fmath.call.potAfter===12.5&&near(fmath.call.needed,.24));
check('25次投入75，赢6次拿回75', fmath.call.rounds===25&&fmath.call.wins===6&&fmath.call.totalPaid===75&&fmath.call.totalReturned===75);
check('下一张黑桃9/47，单列命中概率与摊牌胜率', fmath.draw.flushOuts===9&&fmath.draw.unseen===47&&near(fmath.draw.nextHit,9/47)&&/不等于摊牌赢牌/.test(prose(flop.steps)));
check('加到9，CO还补6，被跟后底池24.5', fmath.raise.paid===9&&fmath.raise.opponentTopUp===6&&fmath.raise.calledPot===24.5);
check('先讲跟注代价与底池之比、再解释净收益中的输赢及扣款', /底池与跟注成本之比/.test(prose(flop.steps)) && /独赢收回整个底池，平局收回相应份额，输则收回 0；无论哪种结果，本次投入都要扣除/.test(prose(flop.steps)));
const m = flop.mathExample.math;
check('2组对手底牌各990种，精确赢461、253、平0', m.matchups[0].unseen===45 && m.matchups[0].total===990&&m.matchups[1].total===990&&m.matchups[0].wins===461&&m.matchups[1].wins===253&&m.matchups.every(x=>x.ties===0));
check('假设45%/55%加权，取整35%；明确假设', near(m.equity,.45*461/990+.55*253/990)&&m.roundedEquity===.35&&/人为选的/.test(prose(flop.mathExample.steps)));
check('被跟100次投入900、取回857.5，净均-0.425', m.paid100===900&&near(m.returned100,857.5)&&near(m.calledEV,-.425));
check('假设25%弃牌，合计约+2.06且只比较弃牌', m.foldRate===.25&&m.mixedEV.toFixed(2)==='2.06'&&/不能证明加注比跟注好/.test(prose(flop.mathExample.steps)));
const swapped = G.estimateRange(['As','Qs'],board.slice(0,3),[{hole:['Kh','Qd'],weight:.8},{hole:['8h','8d'],weight:.2}]);
check('切换假设权重实际重算胜率', near(swapped.equity,.8*461/990+.2*253/990)&&!near(swapped.equity,m.equity));
console.log('== 6. 转牌路线与河牌取价值 ==');
const turn = lessons[2];
check('过牌时分析备选下注12.5、底池24.5', turn.math.raise.paid===12.5&&near(turn.math.raise.pureBluffRate,12.5/37));
check('百次中33次弃净亏29、34次弃净赢8', turn.math.raise.foldsBelow===33&&turn.math.raise.foldsEnough===34&&near(turn.math.raise.netBelow,-29)&&near(turn.math.raise.netEnough,8));
check('转牌成花9/46；跟加注线索来自公开历史', near(turn.math.draw.nextHit,9/46)&&/CO 跟到 9 BB/.test(prose(turn.steps))&&/免费见河牌/.test(prose(turn.steps)));
const flatTurn = actionFixture('turn',5.5,5.5,0,0,afterCall.concat([[2,5,2,0]]),'check',0);
const flatLesson = G.reviewDecision(G.decisionContext(flatTurn),flatTurn);
check('翻牌平跟另一路线重算12.5池、下注6.5，未观察到加注反应', flatLesson.math.raise.paid===6.5&&near(flatLesson.math.raise.pureBluffRate,6.5/19)&&/没有面对你的加注/.test(prose(flatLesson.steps))&&!/CO 跟到 9 BB/.test(prose(flatLesson.steps)));
check('河牌在无对子无同花顺牌面解释最大牌及较弱牌跟注收入', /坚果同花/.test(prose(lessons[3].steps))&&/额外多赢对手本次支付的筹码（最多 12.5 BB）/.test(prose(lessons[3].steps)));
console.log('== 7. 相同快照的重答、安全边界和真实弱牌评分 ==');
const flopCtx = G.decisionContext(examples[1]);
const unchanged = JSON.stringify(flopCtx);
const called = G.reviewDecision(flopCtx,{type:'call'});
const folded = G.reviewDecision(flopCtx,{type:'fold'});
check('同一局面换行动仅重新评分，首选不变且快照未修改', called.level==='recommended'&&folded.level==='adjust'&&called.preferred.type===flop.preferred.type&&JSON.stringify(flopCtx)===unchanged);
check('非法候选拒绝，不以结局或原选猜测', G.reviewDecision(flopCtx,{type:'raise',paid:2})===null&&G.reviewDecision(flopCtx,{type:'raise',paid:150})===null&&G.reviewDecision(flopCtx,{type:'check'})===null);
const alternate = {...examples[1], type:'call', paid:3,total:3, finalBoard:['Ks','8s','3d','2d','Ah'], won:false};
check('未发河牌和事后原选变更不会改变翻牌参考答案', JSON.stringify(G.reviewDecision(G.decisionContext(alternate),{type:'raise',paid:9}))===JSON.stringify(flop));
const side = {...flopCtx, stack:2, toCall:3,callCost:2,legal:{actions:['call','fold'],raise:null}};
const sideReview = G.reviewDecision(side,{type:'call'});
check('短跟只付实际额度，不能用总池当可赢池', sideReview.math.call.cost===2&&sideReview.math.call.needed===null&&/边池/.test(prose(sideReview.steps))&&!sideReview.mathExample);
const multi = {...flopCtx,seats:flopCtx.seats.map(s=>s.idx===3?{...s,folded:false,style:'station',styleName:'松被动跟注站'}:s)};
const multiReview = G.reviewDecision(multi,{type:'raise',paid:9});
check('多人池不套单挑算例与被跟底池，跟注站下注不盲目推荐', multiReview.math.raise.calledPot===null&&!multiReview.mathExample&&multiReview.level!=='recommended'&&/全员弃牌/.test(prose(multiReview.steps)));
for (let i=0;i<streets.length;i++) {
  const s=streets[i], ctx={...flopCtx,street:['flop','turn','river'][i],hole,board:s.board,toCall:s.toCall,callCost:s.toCall,pot:s.pot,legal:{actions:['call','fold','raise'],raise:{minExclusive:s.toCall,max:100,suggested:s.toCall+4,presets:[1,2,3,4]}}};
  check(`${s.name} 真实新点评依然为 bad`, G.reviewDecision(ctx,{type:'call'})?.grade==='bad');
}
console.log(`\n=== ${pass} 通过, ${fail} 失败 ===`);
process.exit(fail ? 1 : 0);
