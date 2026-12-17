/* 策略手记 / 决策复盘：结算页与历史页共用的只读教学界面。 */
(function () {
  'use strict';

  const streetNames = { preflop: '翻牌前', flop: '翻牌圈', turn: '转牌圈', river: '河牌圈' };
  const levelNames = { recommended: '推荐', reasonable: '合理', conditional: '有条件可用', adjust: '建议调整' };
  const gradeNames = { good: '好', mixed: '一般', bad: '失误' };
  const posNames = { BTN: '按钮位', SB: '小盲位', BB: '大盲位', UTG: '枪口位', MP: '中间位', CO: '按钮位前一位' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const fmt = n => Number.isFinite(n) ? String(Number(n.toFixed(3))) : '—';
  const bb = n => `${fmt(n)} BB`;
  const street = s => streetNames[s] || s || '决策';
  const pos = p => `${p}${posNames[p] ? '（' + posNames[p] + '）' : ''}`;
  const grade = r => gradeNames[r.grade] ? r.grade : 'mixed';
  const label = r => levelNames[r.level] || gradeNames[r.grade] || '原点评';
  let analysis = null;

  function actionLabel(a) {
    if (!a) return '未记录操作';
    if (a.type === 'fold') return '弃牌';
    if (a.type === 'check') return '过牌';
    if (a.type === 'call') return `跟注 ${bb(a.paid ?? a.toCall)}`;
    if (a.type === 'raise') return Number.isFinite(a.total) && Number.isFinite(a.paid)
      ? `${a.street === 'preflop' || a.toCall > 0 ? '加注到' : '下注'} ${bb(a.total)}${a.total !== a.paid ? '（追加 ' + bb(a.paid) + '）' : ''}`
      : `下注/加注（追加 ${bb(a.amount)}）`;
    return a.type || '未记录操作';
  }

  function theoryHtml(theory) {
    if (!theory) return '';
    const chapter = typeof theory === 'object' && theory.cat;
    return `<div class="r-theory">📖 理论：${esc(theory.name || theory)}${chapter ? ` <button type="button" class="btn lib-link" data-coach-lib="${esc(chapter)}">去读章节</button>` : ''}</div>`;
  }

  function stepHtml(steps) {
    return `<ol>${steps.map(s => `<li><h4 class="step-heading">${esc(s.title)}<span class="step-kind">${esc(s.kind)}</span></h4>${s.paragraphs.map(p=>`<p>${esc(p)}</p>`).join('')}</li>`).join('')}</ol>`;
  }

  function lessonHtml(lesson) {
    if (!lesson) return '<p class="coach-unavailable">这项历史记录缺少完整依据，暂不能重算参考答案。</p>';
    return `<div class="solution"><div class="coach-preferred"><span>本题首选</span><strong>${esc(lesson.preferred.label)}</strong></div>
      ${stepHtml(lesson.steps)}
      ${lesson.mathExample ? `<details class="math-example"><summary>${esc(lesson.mathExample.title)}</summary>${stepHtml(lesson.mathExample.steps)}</details>` : ''}
    </div>`;
  }

  function renderHand(reviews, handIndex = 0) {
    reviews = Array.isArray(reviews) ? reviews : [];
    // 不从旧档补造点评，只展示当年的记录内容。
    const verdict = reviews.every(r => r && r.action) ? window.Game.handVerdict(reviews) : null;
    return `${verdict ? `<div class="hand-verdict"><div class="coach-eyebrow">整手判断 · 按行动时的信息</div><h3>${esc(verdict.label)}</h3><p>${esc(verdict.text)}</p>${verdict.focus ? `<p class="coach-focus">优先复盘：${esc(verdict.focus.label)}（第 ${verdict.focus.index+1} 个决定）</p>` : ''}</div>` : '<p class="coach-legacy-note">以下按原记录展示点评，不补造结论。</p>'}
      ${reviews.length ? reviews.map((r, i) => {
        if (!r) return '';
        const ctx = r.level && window.Game.decisionContext(r.action);
        return `<article class="review-item coach-review ${grade(r)}" data-coach-row="${i}" data-coach-hand="${handIndex}">
          <div class="coach-streetline"><span>${esc(street(r.action?.street))}${Number.isFinite(r.action?.pot) ? ` · 底池 ${bb(r.action.pot)}` : ''}</span><span class="coach-grade ${grade(r)}">${esc(label(r))}</span></div>
          <h3 class="r-head">你的操作：${esc(actionLabel(r.action))}${!ctx && r.title ? ' · ' + esc(r.title) : ''}</h3>
          <p class="r-body">${esc(r.body || r.title || '')}</p>
          ${ctx ? `<div class="lesson-tools"><button type="button" class="btn coach-answer-toggle" data-coach-show aria-expanded="false">直接看参考答案</button><button type="button" class="btn" data-coach-redo>先自己重答 →</button></div><div class="coach-answer" hidden></div>` : ''}
          ${theoryHtml(r.theory)}
        </article>`;
      }).join('') : '<div class="empty">本手没有记录到需要你主动选择的决定。</div>'}`;
  }

  function card(c) {
    const d = window.PokerCore.cardDisplay(c);
    return `<span class="pcard ${d.color}" aria-label="${esc(d.text)}"><span class="rank">${esc(d.text[0])}</span><span class="suit">${esc(d.text.slice(1))}</span></span>`;
  }
  function cards(cards) { return cards.length ? cards.map(card).join('') : '<span class="coach-muted">尚未发出</span>'; }

  function historyHtml(ctx) {
    const history = ctx.history;
    if (!history.length) return '<p>尚无公开行动。</p>';
    const streets = [...new Set(history.map(a=>a.street))];
    return streets.map(s => {
      let max = 0;
      return `<div class="coach-history-street"><b>${esc(street(s))}</b><ul>${history.filter(a=>a.street===s).map(a=>{
        const actor = `${a.idx === 0 ? '你 · ' : ''}${a.position}`;
        const seat = ctx.seats[a.idx];
        let desc = a.type === 'blind' ? `投入盲注 ${bb(a.total)}` : a.type === 'fold' ? '弃牌' : a.type === 'check' ? '过牌' : a.type === 'call' ? `跟注（本街累计 ${bb(a.total)}）` : `${max > 0 || s === 'preflop' ? '加注到' : '下注'} ${bb(a.total)}`;
        max = Math.max(max, a.total);
        return `<li>${esc(actor)}${seat?.styleName ? ' · ' + esc(seat.styleName) : ''}：${desc}</li>`;
      }).join('')}</ul></div>`;
    }).join('');
  }

  // 题面函数只接收行动前 context 和决策点编号/街名，不读取原选、等级、结局或原手日志。
  function questionHtml(ctx, points, selected) {
    return `<div class="coach-eyebrow">决策复盘 · 只用行动前信息</div><h2 tabindex="-1">回到 ${esc(street(ctx.street))} 的决定</h2>
      <p class="sub">这是只读重答，不会改变原牌谱、盈亏或历史分数。切换决策点会重新隐藏答案。</p>
      <nav class="coach-point-nav" aria-label="选择重答决策点">${points.map(p=>`<button type="button" class="btn ${p.index===selected?'primary':''}" data-coach-point="${p.index}" ${p.index===selected?'aria-current="step"':''}>${p.index+1}. ${esc(street(p.street))}</button>`).join('')}</nav>
      <div class="coach-spot"><div><span>当前底池</span><strong class="coach-pot">${bb(ctx.pot)}</strong></div><div><span>跟注需付</span><strong>${bb(ctx.callCost)}</strong></div><div><span>你的后手</span><strong>${bb(ctx.stack)}</strong></div></div>
      <p class="coach-spot-meta">你在 ${esc(pos(ctx.position))} · 本手已投入 ${bb(ctx.invested)}（本街 ${bb(ctx.bet)}）${ctx.callCost < ctx.toCall ? ' · 待补差额 '+bb(ctx.toCall)+'，只能短跟全下' : ''}。BB 是大盲注。</p>
      <div class="coach-cards"><div><b>你的底牌</b><div class="pcards">${cards(ctx.hole)}</div></div><div><b>当时公共牌</b><div class="pcards" data-coach-board>${cards(ctx.board)}</div></div></div>
      <div class="coach-seats" aria-label="行动前六座状态">${ctx.seats.map(s=>`<div class="coach-seat ${s.idx===0?'you':''} ${s.folded?'out':''}"><b>${s.idx===0?'你 · ':''}${esc(s.position)}</b><span>${esc(s.styleName || '')}</span><span>后手 ${bb(s.stack)} · 本街 ${bb(s.bet)}</span><span>${s.folded?'已弃牌':s.allIn?'已全下':s.pending?'仍待行动':'已行动'}</span></div>`).join('')}</div>
      <details class="coach-history" open><summary>当时已经发生的公开行动</summary>${historyHtml(ctx)}</details>`;
  }

  function choicesHtml(ctx) {
    const legal = ctx.legal, raise = legal.raise;
    const names = { call:`跟注 ${bb(ctx.callCost)}${ctx.callCost===ctx.stack?'（全下）':''}`, raise:ctx.toCall>0 || ctx.street==='preflop'?'加注':'下注', fold:'弃牌', check:'过牌' };
    return `<section class="coach-choices"><h3>现在轮到你，怎样选择？</h3><p class="coach-muted">请先独立下决定。提交后才能看到实战选择及参考答案。</p>
      ${raise ? `<div class="coach-raise"><label>本次追加投入 <input type="number" data-coach-amount inputmode="decimal" step="any" min="${raise.minExclusive}" max="${raise.max}" value="${raise.suggested}"> BB</label><span class="coach-muted">需大于 ${bb(raise.minExclusive)}，至多 ${bb(raise.max)}；加到的总额 = 本街已投 + 追加额</span><div class="size-chips">${raise.presets.map((v,i)=>`<button type="button" class="btn" data-coach-preset="${i}">${['½ 池','⅔ 池','满池','1.5 池'][i]} · ${bb(v)}</button>`).join('')}</div></div>` : ''}
      <div class="coach-choice-buttons">${legal.actions.map(type=>`<button type="button" class="btn" data-coach-act="${esc(type)}">${esc(names[type])}</button>`).join('')}</div><p data-coach-error role="alert" class="coach-error"></p></section>`;
  }

  function comparisonHtml(original, answer, next) {
    const rows = [['实战原行动',original.candidate.label,original.label],['本次重答',answer.candidate.label,answer.label],['本题首选',answer.preferred.label,'参考行动']];
    return `<section class="coach-comparison" aria-live="polite"><h3>重答结果</h3><div class="coach-compare-grid">${rows.map(([title,act,l])=>`<div><span>${esc(title)}</span><strong>${esc(act)}</strong><span>${esc(l)}</span></div>`).join('')}</div><p class="r-body">${esc(answer.brief)}</p><details class="review-answer" open><summary>查看参考答案与推导</summary>${lessonHtml(answer)}</details>${theoryHtml(answer.theory)}<div class="coaching-controls"><button type="button" class="btn" data-coach-retry>再答这个决定</button>${next===null?'':`<button type="button" class="btn primary" data-coach-point="${next}">重答下一决定 →</button>`}</div></section>`;
  }

  function close() {
    if (!analysis) return;
    const old = analysis;
    analysis = null;
    // 原节点连同事件监听、展开状态完整保存；题面期间它们不在文档中。
    old.root.replaceChildren(...old.savedNodes);
    old.trigger?.focus?.({preventScroll:true});
    if (old.trigger?.scrollIntoView) old.trigger.scrollIntoView({block:'nearest'});
  }

  function renderAnalysis() {
    const a = analysis;
    const ctx = window.Game.decisionContext(a.reviews[a.index].action);
    if (!ctx) { close(); return; }
    const points = a.points;
    a.root.innerHTML = `<div class="panel coaching-reading coach-analysis">${questionHtml(ctx, points, a.index)}${a.answer ? comparisonHtml(a.original,a.answer,points.find(p=>p.index>a.index)?.index ?? null) : choicesHtml(ctx)}<div class="coaching-controls"><button type="button" class="btn" data-coach-back>← 返回本手点评</button></div></div>`;
    a.root.querySelector('.coach-analysis h2')?.focus({preventScroll:true});
    a.root.querySelector('.coach-analysis')?.scrollIntoView({block:'start'});
  }

  function openAnalysis(root, reviews, index, trigger) {
    const points = reviews.map((r,i)=>({index:i,street:r?.action?.street,available:!!r?.level && !!window.Game.decisionContext(r.action)})).filter(p=>p.available).map(({index,street})=>({index,street}));
    if (!points.some(p=>p.index===index)) return;
    analysis = { root, savedNodes:Array.from(root.childNodes), reviews, points, index, trigger, original:null, answer:null };
    renderAnalysis();
  }

  function bind(root, hands, options) {
    root.onclick = ev => {
      const btn = ev.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;
      if (d.coachLib !== undefined) {
        ev.stopPropagation(); close();
        window.Library.open(d.coachLib, options);
        return;
      }
      if (analysis?.root === root) {
        const a = analysis, ctx = window.Game.decisionContext(a.reviews[a.index].action);
        if (d.coachBack !== undefined) { close(); return; }
        if (d.coachPoint !== undefined || d.coachRetry !== undefined) {
          const index = d.coachPoint === undefined ? a.index : Number(d.coachPoint);
          if (!a.points.some(p=>p.index===index)) return;
          a.index = index; a.answer = a.original = null; renderAnalysis(); return;
        }
        if (d.coachPreset !== undefined && !a.answer) { root.querySelector('[data-coach-amount]').value = ctx.legal.raise.presets[Number(d.coachPreset)]; return; }
        if (d.coachAct !== undefined && !a.answer) {
          const candidate = {type:d.coachAct, paid:d.coachAct==='raise'?Number(root.querySelector('[data-coach-amount]').value):undefined};
          const answer = window.Game.reviewDecision(ctx,candidate);
          if (!answer) { root.querySelector('[data-coach-error]').textContent = '请选择合法操作，追加额须在牌桌允许范围内。'; return; }
          a.original = window.Game.reviewDecision(ctx,a.reviews[a.index].action);
          if (!a.original) { root.querySelector('[data-coach-error]').textContent = '原记录缺少合法行动，不能做重答对照。'; return; }
          a.answer = answer; renderAnalysis();
        }
        return;
      }
      if (d.coachShow === undefined && d.coachRedo === undefined) return;
      const row = btn.closest('[data-coach-row]');
      if (!row) return;
      const reviews = hands[Number(row.dataset.coachHand)]?.reviews || [];
      const index = Number(row.dataset.coachRow), review = reviews[index];
      if (!review) return;
      if (d.coachRedo !== undefined) { openAnalysis(root,reviews,index,btn); return; }
      const panel = row.querySelector('.coach-answer');
      const show = panel.hidden;
      if (show && !panel.innerHTML) panel.innerHTML = lessonHtml(window.Game.reviewDecision(window.Game.decisionContext(review.action),review.action));
      panel.hidden = !show;
      btn.setAttribute('aria-expanded',String(show)); btn.textContent = show ? '收起参考答案' : '直接看参考答案';
    };
  }

  window.Coaching = {renderHand, bind, close};
})();
