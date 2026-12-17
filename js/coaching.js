/* 策略手记 / 决策复盘：结算页与历史页共用的只读教学界面。 */
(function () {
  'use strict';

  const streetNames = { preflop: '翻牌前', flop: '翻牌圈', turn: '转牌圈', river: '河牌圈' };
  const levelNames = { recommended: '推荐', reasonable: '合理', conditional: '有条件可用', adjust: '建议调整' };
  const gradeNames = { good: '好', mixed: '一般', bad: '失误' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const fmt = n => Number.isFinite(n) ? String(Number(n.toFixed(3))) : '—';
  const bb = n => `${fmt(n)} BB`;
  const street = s => streetNames[s] || s || '决策';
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
          ${ctx ? `<div class="lesson-tools"><button type="button" class="btn coach-answer-toggle" data-coach-show aria-expanded="false">直接看参考答案</button><button type="button" class="btn" data-coach-redo>先自己重答 →</button></div><div class="coach-answer" hidden></div>` : '<p class="coach-legacy-note">缺少完整行动前快照或点评依据，无法重建这次决定。</p>'}
          ${theoryHtml(r.theory)}
        </article>`;
      }).join('') : '<div class="empty">本手没有记录到需要你主动选择的决定。</div>'}`;
  }

  // 牌桌与重答同一份额度语义。只在重答提交后传入原行动。
  function priceText(ctx) {
    if (ctx.callCost < ctx.toCall) return `还差 ${bb(ctx.toCall)}，后手只能跟注 ${bb(ctx.callCost)}（全下）。边池需分开计算。`;
    return `本街已投 ${bb(ctx.bet)}，${ctx.callCost ? '跟注需再付 ' + bb(ctx.callCost) : '无需跟注'}。`;
  }

  function raiseTitle(ctx, paid) {
    const name = ctx.toCall || ctx.street === 'preflop' ? '加注到' : '下注';
    if (!paid) return name === '加注到' ? '加注' : name;
    return paid > ctx.toCall && paid <= ctx.stack ? `${name} ${bb(ctx.bet + paid)}${paid === ctx.stack ? '（全下）' : ''}` : name;
  }

  function updateAmount(ctx, input, label) {
    label.textContent = raiseTitle(ctx, Number(input.value));
  }

  function controls(ctx, live = false) {
    const raise = ctx.legal.raise;
    const labels = {
      check:'过牌', fold:'弃牌', call:`跟注 ${bb(ctx.callCost)}${ctx.callCost === ctx.stack ? '（全下）' : ''}`,
      raise:raise && raiseTitle(ctx, live ? raise.suggested : 0)
    };
    const buttons = ctx.legal.actions.map((type,i)=>`<button type="button" class="tv-option" data-${live?'act':'coach-act'}="${esc(type)}"><kbd>${i+1}</kbd><span${type === 'raise' ? live ? ' id="play-total"' : ' data-coach-total' : ''}>${labels[type]}</span></button>`).join('');
    const sizing = raise ? `<div class="play-sizing">
      <label class="raise-box">本次追加 <input type="number" inputmode="decimal" ${live?'id="raise-amt"':'data-coach-amount'} value="${live ? raise.suggested : ''}" step="any" min="${raise.minExclusive}" max="${raise.max}"> BB</label>
      <div class="size-chips">${raise.presets.map((n,i)=>`<button type="button" class="chip" ${live?`data-size="${[.5,.66,1,1.5][i]}"`:`data-coach-preset="${i}"`} title="追加 ${bb(n)}">${['½ 池','⅔ 池','满池','1.5 池'][i]}</button>`).join('')}</div>
      </div>` : '';
    return `<div class="play-controls ${live?'action-bar':'coach-choices'}">
      <div class="tv-options ${live?'action-buttons':'coach-choice-buttons'}">${buttons}</div>
      <p role="alert" class="play-error" ${live?'id="play-error"':'data-coach-error'}></p>
      ${sizing}</div>`;
  }

  function actionText(a, actions) {
    if (!a) return '待行动';
    if (a.type === 'blind') return '盲注 ' + bb(a.total);
    if (a.type === 'fold') return '弃牌';
    if (a.type === 'check') return '过牌';
    if (a.type === 'call') return '跟到 ' + bb(a.total);
    const raised = a.street === 'preflop' || actions.slice(0,actions.indexOf(a)).some(b=>b.street===a.street && b.type==='raise');
    return (raised ? '加注到 ' : '下注 ') + bb(a.total);
  }

  function reviewTable(ctx) {
    const seats = ctx.seats.map(s=>{
      const previous = ctx.history.findLast(a=>a.idx===s.idx && a.street===ctx.street);
      return { ...s, action:!previous && (s.allIn || s.idx === 0) ? '' : actionText(previous, ctx.history) };
    });
    const log = ctx.history.map(a=>`${street(a.street)} · ${a.position} ${actionText(a, ctx.history)}`);
    return window.TableView.render({
      review:true, hole:ctx.hole, board:ctx.board, pot:ctx.pot, street:street(ctx.street),
      actor:0, dealer:seats.find(s=>s.position==='BTN').idx, seats, log
    });
  }

  function questionHtml(ctx, points, selected) {
    const last = ctx.history.findLast(a=>a.street===ctx.street && a.idx!==0 && a.type!=='fold');
    return `<h2 class="tv-title" tabindex="-1">回到 ${esc(street(ctx.street))} 的决定</h2>
      <nav class="coach-point-nav" aria-label="重答决策点">${points.map(p=>`<button type="button" class="btn" data-coach-point="${p.index}" ${p.index===selected?'aria-current="step"':''}>${p.index+1}. ${esc(street(p.street))}</button>`).join('')}</nav>
      <p class="play-price">${last ? esc(last.position + ' ' + actionText(last,ctx.history))+'。' : ''}${priceText(ctx)}</p>
      ${controls(ctx)}
      <p class="play-readonly">只用行动前的信息重答，不改变原分数和盈亏。</p>`;
  }

  function factsHtml(lesson) {
    const {call,draw} = lesson.math;
    let facts = '';
    if (call?.sideRisk) facts = '<p>存在短筹码或全下，需先区分可赢的底池。</p>';
    else if (call) facts = `<div class="play-facts"><span>跟注后底池<b>${bb(call.potAfter)}</b></span>
      <span>打平所需胜率<b>${(call.needed*100).toFixed(1)}%</b></span></div>
      <p>${fmt(call.pot)} + ${bb(call.cost)}，假设后续不再下注且无抽水。</p>`;
    if (draw?.outs) {
      const target = draw.flushOuts === draw.outs ? '成花' : draw.straightOuts === draw.outs ? '成顺' : '命中听牌';
      facts += `<p>下一张${target}的机会为 ${draw.outs} ÷ ${draw.unseen} ≈ <b>${(draw.nextHit*100).toFixed(1)}%</b>，这和摊牌胜率是两个概念。</p>`;
    }
    return facts ? `<div class="play-math">${facts}</div>` : '';
  }

  function comparisonHtml(original, answer, next) {
    const rows = [['实战原行动',original.candidate.label,original.label],['本次重答',answer.candidate.label,answer.label],['本题首选',answer.preferred.label,'参考行动']];
    return `<section class="coach-comparison" aria-live="polite">
      <h2 class="tv-title" tabindex="-1">你当时${esc(original.candidate.label)}</h2>
      ${factsHtml(answer)}
      <div class="coach-compare-grid">${rows.map(([title,act,l])=>`<div><span>${esc(title)}</span><strong>${esc(act)}</strong><span>${esc(l)}</span></div>`).join('')}</div>
      <p class="r-body">${esc(answer.brief)}</p>
      <div class="coaching-controls"><button type="button" class="gold-btn" data-coach-retry>再答这个决定</button>${next===null?'':`<button type="button" class="gold-link" data-coach-point="${next}">重答下一决定 →</button>`}</div>
      <details class="review-answer" open><summary>查看参考答案与推导</summary>${lessonHtml(answer)}</details>
      ${theoryHtml(answer.theory)}</section>`;
  }

  function close() {
    if (!analysis) return;
    const old = analysis;
    analysis = null;
    // 原节点连同事件监听、展开状态完整保存；题面期间它们不在文档中。
    old.root.onclick = old.onclick;
    old.root.replaceChildren(...old.savedNodes);
    old.trigger?.focus?.({preventScroll:true});
    if (old.trigger?.scrollIntoView) old.trigger.scrollIntoView({block:'nearest'});
  }

  function renderAnalysis() {
    const a = analysis;
    const ctx = window.Game.decisionContext(a.reviews[a.index].action);
    if (!ctx) { close(); return; }
    const body = a.answer ? comparisonHtml(a.original,a.answer,a.points.find(p=>p.index>a.index)?.index ?? null) : questionHtml(ctx,a.points,a.index);
    const right = `<div class="play-nav"><b>${esc(street(ctx.street))}回看</b>
      <button type="button" class="gold-link" data-coach-back>← ${a.favorite ? '返回收藏' : '返回本手点评'}</button></div>${body}`;
    a.root.innerHTML = `<div class="coach-analysis">${window.TableView.layout(reviewTable(ctx),right)}</div>`;
    a.root.querySelector('.coach-analysis h2')?.focus({preventScroll:true});
    a.root.querySelector('.coach-analysis')?.scrollIntoView({block:'start'});
    if (a.answer && window.Mentor) {
      const host = document.createElement('div');
      a.root.querySelector('.coach-comparison .review-answer').before(host);
      window.Mentor.review(host, ctx);
    }
    if (!a.answer && ctx.legal.raise) {
      const input = a.root.querySelector('[data-coach-amount]');
      input.addEventListener('input', () => updateAmount(ctx,input,a.root.querySelector('[data-coach-total]')));
    }
  }

  function openAnalysis(root, reviews, index, trigger, favorite = false) {
    const points = reviews.map((r,i)=>({index:i,street:r?.action?.street,available:!!r?.level && !!window.Game.decisionContext(r.action)}))
      .filter(p=>p.available).map(({index,street})=>({index,street}));
    if (!points.some(p=>p.index===index)) return false;
    close();
    analysis = { root, savedNodes:Array.from(root.childNodes), onclick:root.onclick, reviews, points, index, trigger, favorite, original:null, answer:null };
    if (favorite) bind(root,[],{returnView:'history',returnLabel:'复盘收藏'});
    renderAnalysis();
    return true;
  }

  function openFavorite(root, record, ref, trigger) {
    if (!window.Evidence.context(record,ref)) return false;
    return openAnalysis(root,record.details[ref.index].reviews,ref.decision,trigger,true);
  }

  function bind(root, hands, options) {
    root.onclick = ev => {
      const btn = ev.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;
      if (d.coachLib !== undefined) {
        ev.stopPropagation();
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
        if (d.coachPreset !== undefined && !a.answer) {
          const input = root.querySelector('[data-coach-amount]');
          input.value = ctx.legal.raise.presets[Number(d.coachPreset)];
          updateAmount(ctx,input,root.querySelector('[data-coach-total]'));
          return;
        }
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

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !/^[1-3]$/.test(event.key) ||
        event.target.isContentEditable || event.target.closest?.('input,textarea,select,[role="textbox"]') ||
        document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])')) return;
    const button = document.querySelectorAll('.view.active .play-controls .tv-option')[Number(event.key) - 1];
    if (!button || button.disabled || !button.getClientRects().length) return;
    event.preventDefault();
    button.click();
  });

  window.Coaching = {renderHand, bind, close, openFavorite, controls, priceText, updateAmount};
})();
