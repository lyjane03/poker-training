// 六人桌对手只收到自己的底牌、筹码和本手公开行动。所有金额以 BB 计。
(function () {
  'use strict';

  const PC = window.PokerCore;
  const RC = window.RangeCore;
  // open 是范围内开池频率，fringe 是扩大范围的频率。pressure 调节主动下注，callEdge 调节可接受的跟注价格。
  const profiles = {
    standard: { name: '标准均衡', open: 0.96, fringe: 0, pressure: 1, callEdge: 0 },
    tight:    { name: '紧弱', open: 0.78, fringe: 0, pressure: 0.6, callEdge: -0.055 },
    loose:    { name: '松凶', open: 0.98, fringe: 0.48, pressure: 1.55, callEdge: 0.025 },
    station:  { name: '松被动跟注站', open: 0.20, fringe: 0.70, pressure: 0.18, callEdge: 0.09 }
  };
  const ranges = Object.fromEntries(Object.entries(RC.RANGES)
    .map(([key, range]) => [key, RC.parseRangeClasses(range.expr)]));
  const premium = RC.parseRangeClasses('QQ+,AKs,AKo');
  const value3bet = RC.parseRangeClasses('TT+,AQs+,AKo');

  function newLineup() {
    const styles = Object.keys(profiles);
    return PC.shuffle(styles.concat(styles[Math.floor(Math.random() * styles.length)]));
  }

  // raise 的金额是本次要投入的筹码，包括补齐前注的部分。
  function raiseBy(spot, increment) {
    const passive = spot.toCall > 0 ? ['call'] : ['check'];
    const min = spot.toCall + spot.minRaise;
    if (!spot.canRaise || spot.maxPay <= spot.toCall || (spot.maxPay < min && spot.stack > spot.maxPay)) return passive;
    const pay = Math.max(min, Math.round((spot.toCall + increment) * 2) / 2);
    return ['raise', Math.min(spot.maxPay, pay)];
  }

  function preflop(spot, profile, roll, raises, calls) {
    const key = PC.handNotation(spot.hole);
    const top = premium.has(key);
    const station = spot.style === 'station';
    const pass = spot.toCall ? ['fold'] : ['check'];
    const maxBet = spot.bet + spot.toCall;
    const blind = spot.position === 'BB' || spot.position === 'SB';
    const openRange = ranges['open-' + (spot.position === 'BB' ? 'CO' : spot.position)];
    const wideCandidate = ranges['open-BTN'].has(key) || PC.holeTier(spot.hole) === 'playable';

    if (!raises.length) {
      const base = openRange.has(key);
      const frequency = base ? profile.open : profile.fringe;
      if (!base && !wideCandidate) return pass;
      const target = 2.5 + calls + (blind && calls ? 0.5 : 0);
      if (top || (roll < frequency && (!station || base))) return raiseBy(spot, target - maxBet);
      if (station && (base || roll < profile.fringe)) return spot.toCall ? ['call'] : ['check'];
      return pass;
    }

    const opener = raises[0].position;
    const earlyOpen = opener === 'UTG' || opener === 'MP';
    const price = Math.min(spot.toCall, spot.stack);
    const threeBet = ranges[RC.lookupRange(spot.position, '3bet')].has(key);
    if (raises.length === 1) {
      const value = value3bet.has(key);
      const smallOpen = maxBet <= 5;
      const reraiseFreq = value ? 0.75 : earlyOpen || calls ? 0.13 : 0.32;
      if (top || (threeBet && smallOpen && roll < reraiseFreq * profile.pressure)) {
        return raiseBy(spot, maxBet * ((spot.inPosition ? 2 : 3) + calls));
      }
      if (value && price <= 12) return ['call'];
      const defend = ranges[RC.lookupRange(spot.position, 'call')].has(key);
      const affordable = price <= (spot.position === 'BB' ? 5 : 4) + 16 * profile.callEdge;
      const defendFreq = (earlyOpen ? 0.68 : 0.88) + profile.callEdge - (spot.inPosition ? 0 : 0.10);
      if (affordable && ((defend && roll < defendFreq) || (wideCandidate && roll < profile.fringe))) return ['call'];
      return pass;
    }

    // 已有再加注：冷跟的门槛高于自己开池后防守。第四次加价及以上只保留顶部。
    if (key === 'AA' || key === 'KK') return raiseBy(spot, maxBet * 1.3);
    if (raises.length === 2 && top) {
      return roll < 0.46 * profile.pressure ? raiseBy(spot, maxBet * 1.3) : ['call'];
    }
    if (top && (price <= 25 || roll < 0.32 + profile.callEdge)) return ['call'];
    if (raises.length === 2 && price <= Math.min(spot.stack * 0.16, 10 + 30 * profile.callEdge)) {
      const reopened = raises[0].idx === spot.idx;
      if ((reopened ? ranges.call3bet.has(key) : value3bet.has(key)) &&
          roll < (spot.inPosition ? 0.80 : 0.58) + profile.callEdge) return ['call'];
    }
    return pass;
  }

  function boardTexture(board) {
    const values = new Set(board.map(PC.cardValue));
    if (values.has(14)) values.add(1);
    let connected = 0;
    for (let low = 1; low <= 10; low++) {
      let count = 0;
      for (let v = low; v < low + 5; v++) if (values.has(v)) count++;
      connected = Math.max(connected, count);
    }
    const suited = Math.max(...PC.SUITS.map(s => board.filter(c => c[1] === s).length));
    return {
      wet: suited >= 3 || connected >= 3 || (suited === 2 && connected >= 2),
      fourToDraw: suited >= 4 || connected >= 4,
      flushPossible: suited >= 3
    };
  }

  function sameMadeHand(a, b) {
    return a.category === b.category && a.tiebreak.every((v, i) => v === b.tiebreak[i]);
  }

  function madeStrength(hole, board, made) {
    if (board.length === 5 && sameMadeHand(made, PC.evaluate7(board))) return 'board';
    const ranks = board.map(PC.cardValue);
    if (made.category === 7 && ranks.filter(r => r === made.tiebreak[0]).length === 4) {
      return made.tiebreak[1] === (made.tiebreak[0] === 14 ? 13 : 14) ? 'strong' : 'middle';
    }
    if (made.category >= 4) return 'strong';
    if (made.category === 3) return ranks.filter(r => r === made.tiebreak[0]).length === 3 ? 'weak' : 'strong';
    // 公共牌本身的对子不算手里的成牌。公共对 + 自己的一对要按一对评估。
    const privatePairs = made.tiebreak.slice(0, made.category).filter(v => ranks.filter(r => r === v).length < 2);
    if (privatePairs.length === 2) return 'strong';
    if (!privatePairs.length) return 'air';
    const higher = new Set(ranks.filter(v => v > privatePairs[0])).size;
    return higher === 0 ? 'top' : higher === 1 ? 'middle' : 'weak';
  }

  function drawOuts(hole, board, made, texture) {
    if (board.length === 5 || made.category >= 4) return 0;
    let outs = PC.countOuts(hole, board).outs;
    // 转牌四连张/四同花时，剔除只让桌面成顺或成花、自己无法超越的补牌。
    if (board.length === 4 && texture.fourToDraw && outs) {
      const seen = new Set(hole.concat(board));
      for (const card of PC.newDeck()) {
        if (seen.has(card)) continue;
        const river = board.concat(card);
        const shared = PC.evaluate7(river);
        if ((shared.category === 4 || shared.category === 5 || shared.category >= 8) && sameMadeHand(shared, PC.evaluate7(hole.concat(river)))) outs--;
      }
    }
    return Math.max(0, outs);
  }

  function postflop(spot, profile, roll, raises, calls) {
    const made = PC.evaluate7(spot.hole.concat(spot.board));
    const texture = boardTexture(spot.board);
    const strength = madeStrength(spot.hole, spot.board, made);
    const multiway = spot.players > 2;
    const lastRaise = spot.history.filter(a => a.street === spot.previousStreet && a.type === 'raise').at(-1);
    const initiative = lastRaise && lastRaise.idx === spot.idx;
    const repeatedBet = lastRaise && lastRaise.idx === raises.at(-1)?.idx;
    const aggression = profile.pressure * (multiway ? 0.52 : 1) * (spot.inPosition ? 1.15 : 0.85);
    const price = Math.min(spot.stack, spot.toCall);
    const cost = price / (spot.pot + price);
    const bet = fraction => raiseBy(spot, (spot.pot + price) * fraction);
    const pass = price ? ['fold'] : ['check'];
    if (strength === 'board') {
      const nutStraight = made.category === 4 && made.tiebreak[0] === 14 && !texture.flushPossible;
      const bestKicker = made.tiebreak[0] === 14 ? 13 : 14;
      if (made.category === 9 || nutStraight || (made.category === 7 && made.tiebreak[1] === bestKicker)) {
        return price ? ['call'] : ['check'];
      }
      return price && cost < 0.15 + profile.callEdge ? ['call'] : pass;
    }
    if (strength === 'strong') {
      const frequency = price ? 0.58 : 0.92;
      const danger = texture.fourToDraw && made.category < 5;
      if (danger && made.category <= 3 && cost > 0.36 + profile.callEdge && (multiway || repeatedBet)) return pass;
      if (roll < frequency * profile.pressure * (danger ? 0.42 : 1)) return bet(texture.wet ? 0.76 : 0.54);
      return price ? ['call'] : ['check'];
    }

    const outs = drawOuts(spot.hole, spot.board, made, texture);
    const raisedAgain = raises.length > 1;
    if (price) {
      const boardRisk = texture.fourToDraw ? 0.045 : texture.flushPossible ? 0.025 : 0;
      const pressure = (multiway ? 0.035 : 0) + (repeatedBet ? 0.035 : 0) +
        (raisedAgain ? 0.075 : 0) + boardRisk;
      const pairLimit = { top: 0.41, middle: 0.28, weak: 0.20 };
      // 面对全下，翻牌会连发两张；常规跟注只买到下一张牌。
      const unseen = 50 - spot.board.length;
      let hit = outs / unseen;
      if (outs && spot.board.length === 3 && price >= spot.maxPay) {
        hit += (1 - hit) * outs / (unseen - 1);
      }
      const implied = outs && spot.stack > price * 4 && spot.maxPay > price * 4 ? 0.045 : 0;
      if (outs >= 8 && cost <= hit + implied && !raisedAgain && roll < 0.32 * aggression / (1 + calls)) return bet(0.68);
      if (outs && cost <= hit + implied + profile.callEdge - pressure / 2) return ['call'];
      if (pairLimit[strength] && cost <= pairLimit[strength] + profile.callEdge - pressure) return ['call'];
      return pass;
    }

    if (strength === 'top' && roll < 0.70 * profile.pressure) return bet(texture.wet ? 0.68 : 0.44);
    if (strength === 'middle' && roll < 0.20 * aggression) return bet(0.40);
    if (outs >= 4 && roll < (outs >= 8 ? 0.50 : 0.19) * aggression) return bet(0.56);
    // 干燥牌面由上一街的进攻方延续下注；多人池和已有跟注降低纯诈唬意愿。
    const calledLastStreet = spot.history.some(a => a.street === spot.previousStreet && a.type === 'call');
    const barrel = initiative ? 0.38 : spot.inPosition ? 0.20 : 0.055;
    const bluff = barrel * aggression * (texture.wet ? 0.52 : 1) *
      (spot.street !== 'flop' && calledLastStreet ? 0.55 : 1);
    if (strength === 'air' && roll < bluff) return bet(texture.wet ? 0.55 : 0.34);
    return ['check'];
  }

  function decide(context, roll = Math.random()) {
    const profile = profiles[context.style];
    const actions = context.history.filter(a => a.street === context.street);
    const raises = actions.filter(a => a.type === 'raise');
    const lastRaise = actions.lastIndexOf(raises.at(-1));
    const calls = actions.slice(lastRaise + 1).filter(a => a.type === 'call').length;
    return context.street === 'preflop'
      ? preflop(context, profile, roll, raises, calls)
      : postflop(context, profile, roll, raises, calls);
  }

  window.GameStrategy = { profiles, newLineup, decide };
})();
