/* 只改变一个条件的三手练习。金额由公开投入推得，建议基于明确的教学假设。 */
(function () {
  'use strict';
  const opening = 2.5, blind = 0.5, stack = 100 - opening, pot = opening * 2 + blind;
  const conditions = { flop:'只换翻牌', opponent:'只换对手', transfer:'陌生牌面' };
  const dry = ['Kd','7c','2s'];
  const lesson = (board, best, focus, explanation, more, opponent = '') =>
    ({ board, best, focus, explanation, more, opponent });
  const lessFolding = ['如果他很少弃牌呢？','如果他拿小对子也愿意跟大注，就可以提高到 4.5 BB。先确认他对大注也不敏感。'];
  const protect = ['如果他经常加注呢？','一对并不总领先。遇到大幅加注时，重新比较两对、暗三条和半诈唬的可能性，再决定是否继续。'];
  const groups = {
    flop: [
      lesson(['Ad','8c','3s'], 2, '哪些牌愿意继续？',
        '你有一对 A，踢脚是 K。牌面分散，听牌少。假设大盲拿一对 8 面对大注常弃，先下小注更容易留住它。', lessFolding),
      lesson(dry, 2, '你想让哪些牌跟注？',
        '三张公共牌花色不同，点数也不连。你有一对 K，如果对手只有一对 7，他可能愿意跟 2 BB，却不愿跟 4.5 BB。', lessFolding),
      lesson(['Kc','9c','8d'], 4.5, '哪些转牌会改变领先方？',
        '大盲可能拿着两张梅花，或拿 JT 听两端顺。假设较弱的 K 和听牌都愿意付更高的价格，可以趁顶对领先时多收一些。大盲也可能已有两对。', protect)
    ],
    opponent: [
      lesson(dry, 4.5, '同样的一对 7，他愿付多少？',
        '如果对手拿第二对也经常跟大注，下注 4.5 BB 可以从这些更弱的牌多拿价值。', ['小注还有用吗？','如果他只在面对小注时跟得多，仍优先下 2 BB。'], '拿小对子也常跟大注'),
      lesson(dry, 2, '大注会留下哪些牌？',
        '对手对价格敏感。2 BB 更容易让一对 7 付钱，也有机会让更弱的 K 继续跟注。', lessFolding, '小注常跟，大注常弃'),
      lesson(dry, 0, '谁更愿意主动下注？',
        '对手经常在你过牌后用弱牌偷池。这一手可以过牌，给他在转牌主动诈唬的机会。代价是让他免费看一张牌。', ['如果转牌他又过牌？','重新看牌面。若转牌没带来太多风险，可主动下注向更弱的 K 和小对子取值。'], '面对下注常弃，你过牌后常偷池')
    ],
    transfer: [
      lesson(['Ah','Ts','9s'], 4.5, '谁会为下一张牌付钱？',
        '两张黑桃和相邻的 T、9 带来多种听牌。假设更弱的 A 和听牌愿意跟大注，可以提高价格。', protect),
      lesson(['Ks','6d','3h'], 2, '你能留住小对子吗？',
        '大盲的弱对子很难面对大注。假设他用一对 6 跟小注，2 BB 就能取值。留意 54 这样的顺子听牌。', lessFolding),
      lesson(['Ac','Jc','Td'], 4.5, '这张牌面有什么风险？',
        '两张梅花和相邻的 J、T 能让不少听牌跟注。假设较弱的 A 也肯跟大注，可以加大尺度。遇到加注要考虑 KQ 已成顺。', protect)
    ]
  };

  function question(id) {
    if (typeof id !== 'string') return null;
    const [,variant,number] = id.split('-');
    const pairIndex = Number(number);
    if (!Object.hasOwn(groups,variant) || !Number.isSafeInteger(pairIndex) ||
        id !== 'contrast-' + variant + '-' + pairIndex) return null;
    const sample = groups[variant][pairIndex];
    if (!sample) return null;
    const { board, best, focus, explanation, more, opponent } = sample;
    const seats = ['BTN','SB','BB','UTG','MP','CO'].map((position, idx) => ({
      idx, position, stack: idx === 0 || idx === 2 ? stack : undefined,
      folded: idx !== 0 && idx !== 2, action: idx === 2 ? '已过牌' : ''
    }));
    const hole = ['As','Kh'];
    const options = [0, 2, 4.5].map(paid => ({
      paid, key: paid ? 'bet' : 'check', label: paid ? `下注 ${paid} BB` : '过牌',
      detail: paid ? `约 ${Math.round(paid / pot * 100)}% 底池` : '',
      score: paid === best ? 100 : 60
    }));
    return {
      table: { hole, board, seats, actor: 0, dealer: 0, street:'翻牌圈', pot,
        log: ['开局每人 100 BB，小盲投入 0.5 BB，大盲投入 1 BB。','前位、中位、后位依次弃牌。',
          '你在按钮位加到 2.5 BB，小盲弃牌，大盲追加 1.5 BB 跟注。','翻牌圈，大盲过牌。'] },
      topic: '翻牌圈 · ' + conditions[variant], title: '大盲过牌，\n你会怎么打？',
      description: '翻牌前你加注到 2.5 BB，大盲跟注。' + (opponent ? `本手假设对手${opponent}。` : ''),
      hint: variant === 'opponent' ? '考虑他的跟注习惯。你下注时谁会付钱？你过牌后他会怎么打？' :
        '先找出比你弱、可能跟注的牌。再看看哪些转牌会让这些牌反超。',
      focus, theory: [explanation], more, lib:'sizing', libLabel:'查阅下注尺度', options,
      verdict: r => r.paid === best ? '与本题建议一致' : !best ? '这手可以先过牌' :
        !r.paid ? '这手可以主动下注' : best === 2 ? '这手可以下小一点' : '这手可以下大一点',
      detail: { id, cat:'contrast', variant, pairIndex, condition: conditions[variant],
        opponent: opponent || '未指定倾向', hole, board, pot, position:'BTN', stack,
        title: `${conditions[variant]} · 翻牌下注` },
      selection: (chosen, preferred, groupId) => ({
        groupId, chosen: chosen?.key ?? null, paid: chosen?.paid ?? null, total: chosen?.paid ?? null,
        best: preferred.key, bestPaid: preferred.paid
      })
    };
  }

  function recap(results) {
    const hands = results.flatMap((r, i) => r.paid === 4.5 ? [i+1] : []);
    const fact = hands.length ? `你在第 ${hands.join('、')} 手下了 4.5 BB。` : '';
    return fact + '点开一手，回到当时的牌局。';
  }

  const flow = Practice.create({
    view:'contrast', type:'drill', name:'对照练习', question, key: d => d.id, recap,
    theme: v => v === 'opponent' ? '牌面相同，换个对手还下这么多吗？' : '同样拿到顶对，哪手更需要保护？',
    extend: v => v === 'flop' ? { label:'保持 K♦ 7♣ 2♠ 不变，换个很少弃牌的对手。', variant:'opponent' }
      : { label:'换三张公共牌，再看看哪些牌愿意跟注。', variant: v === 'opponent' ? 'transfer' : 'flop' }
  });
  function renderHome(options = {}) {
    if (flow.restore(options)) return;
    const variant = options.variant || 'flop';
    const keys = Object.hasOwn(groups, variant) ? groups[variant].map((_, i) => `contrast-${variant}-${i}`) : [];
    flow.start(keys, { variant, timed: options.timed === true });
  }
  window.Contrast = { question, renderHome, pause:flow.pause, resume:flow.resume };
})();
