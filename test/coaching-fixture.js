/* 仅供隔离运行测试：固定发牌及 AI 行动，正式页面不加载本文件。
 * 仍然通过正式牌局控件实际打完 AQ 代表路线，快照与结算均由引擎创建。
 */
'use strict';
function installRepresentative(w) {
  const pc=w.PokerCore, strategy=w.GameStrategy;
  const saved={ shuffle:pc.shuffle, decide:strategy.decide, newLineup:strategy.newLineup };
  // 两轮从 SB 开始，最后为 BTN（玩家），随后依次发 5 张公共牌。
  const sequence=['2c','2h','4h','5c','Kh','As','4c','5d','6h','9d','Qd','Qs','Ks','8s','3d','2d','7s'];
  pc.shuffle=deck=>deck.length===52 ? deck.filter(c=>!sequence.includes(c)).concat(sequence.slice().reverse()) : saved.shuffle(deck);
  strategy.newLineup=()=>['tight','station','loose','tight','standard'];
  strategy.decide=s=>{
    if (s.idx!==5) return ['fold',0];
    if (s.street==='preflop' && s.bet===0) return ['raise',2.5];
    if (s.street==='flop' && s.bet===0 && !s.toCall) return ['raise',3];
    return s.toCall>0?['call',s.toCall]:['check',0];
  };
  return ()=>{pc.shuffle=saved.shuffle;strategy.decide=saved.decide;strategy.newLineup=saved.newLineup;};
}
module.exports={installRepresentative};
