/* 练习共用流程。草稿存题目引用、乱序下标和当前作答状态，题解在本地按引用重建。 */
(function () {
  'use strict';

  const { Evidence, TableView, PokerCore, Store } = window;
  const esc = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = selector => document.querySelector(selector);
  const cardRow = list => list.map(TableView.card).join('');

  function timing(view, label) {
    return `<div class="filter-group"><label for="${view}-timed">作答模式</label>
      <select id="${view}-timed"><option value="off">学习 · 不计时</option>
      <option value="on">限时 · ${label}</option></select></div>`;
  }

  function stats(type) {
    const records = Store.query({ type }).filter(r => !r.variant);
    return [false, true, null].map(timed => {
      const list = records.filter(r => (r.timed ?? null) === timed);
      const label = timed == null ? '计时未知' : timed ? '限时' : '学习';
      const scores = list.map(r => r.avgScore).filter(Number.isFinite);
      const avg = scores.length ? Math.round(scores.reduce((a,b) => a+b, 0) / scores.length) : null;
      return list.length || timed !== null
        ? `<span class="stat-chip">${label} ${list.length} 组${avg == null ? '' : ` · 均分 ${avg} · 最佳 ${Math.max(...scores)}`}</span>` : '';
    }).join('');
  }

  function create(config) {
    const { view, type, name, question } = config;
    const contrast = view === 'contrast';
    const unit = contrast ? '手' : '题';
    const root = $(contrast ? '#view-contrast' : '#' + view + '-session');
    const home = $('#' + view + '-home');
    const panel = () => root.querySelector('.tv-panel');
    const find = action => root.querySelector('#' + view + '-' + action);
    const button = (action, text, cls = 'gold-link') =>
      `<button id="${view}-${action}" class="${cls}">${esc(text)}</button>`;
    let session, questions, saved, review, startedAt, timer, unbind;
    const ref = index => ({ sessionId: session.sessionId, index });
    const active = () => session && review == null && !session.done && App.current() === view;
    const pending = () => active() && !session.results[session.idx];
    const persist = () => Evidence.saveDraft(session);
    const duration = () => (questions[session.idx].limit || 30) * 1000;

    function stopClock() {
      clearInterval(timer);
      timer = null;
      if (startedAt != null) {
        session.elapsedMs += Math.max(0, Math.round(performance.now() - startedAt));
        startedAt = null;
      }
    }

    function pause() {
      if (startedAt == null) return;
      stopClock();
      persist();
    }

    function resume() {
      if (!pending() || startedAt != null || document.hidden) return;
      startedAt = performance.now();
      if (!session.timed) return;
      const clock = find('time');
      function tick() {
        const remaining = duration() - session.elapsedMs - (performance.now() - startedAt);
        clock.textContent = Math.max(0, Math.ceil(remaining / 1000)) + ' 秒';
        clock.classList.toggle('urgent', remaining <= 5000);
        if (remaining <= 0) answer(null);
      }
      timer = setInterval(tick, 100);
      tick();
    }

    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', () => document.hidden ? pause() : resume());

    function reset() {
      stopClock();
      unbind?.();
      session = saved = review = null;
      root.innerHTML = '';
      if (home) {
        root.classList.add('hidden');
        home.classList.remove('hidden');
      }
    }

    function show() {
      home?.classList.add('hidden');
      root.classList.remove('hidden');
      root.classList.add('pr-session');
      render(session.idx);
    }

    function unavailable() {
      Store.warn('无法还原这道题的牌面或选项，请从练习首页重新选题。');
      App.switchView('practice');
    }

    function start(keys, { timed = false, variant, filters } = {}) {
      if (!Array.isArray(keys) || !keys.length) return unavailable();
      const items = keys.map(question);
      if (items.some(q => !q)) return unavailable();
      if (!App.canStart()) {
        if (!home || !home.innerHTML) App.switchView('practice');
        return;
      }
      reset();
      questions = items;
      const orders = items.map(q => {
        const indices = q.options.map((_, i) => i);
        return contrast ? indices : PokerCore.shuffle(indices);
      });
      session = {
        v: 2, sessionId: Evidence.newSession(), view, type, variant, timed, filters,
        keys, orders, idx: 0, results: [], favorites: [], elapsedMs: 0, hintUsed: false
      };
      persist();
      show();
    }

    function restore({ draft, replay } = {}) {
      reset();
      if (replay) {
        start([config.key(replay)], { variant: replay.variant, timed: replay.timed === true });
        return true;
      }
      if (!draft) return false;
      if (draft.view !== view || draft.type !== type || draft.v !== 2 ||
          !Array.isArray(draft.keys) || !Array.isArray(draft.results) || !Array.isArray(draft.favorites) ||
          !Number.isInteger(draft.idx) || draft.idx < 0 || draft.idx >= draft.keys.length ||
          ![draft.idx, draft.idx + 1].includes(draft.results.length) || !Number.isFinite(draft.elapsedMs)) {
        unavailable();
        return true;
      }
      questions = draft.keys.map(question);
      const valid = questions.every((q, i) => {
        const order = draft.orders?.[i];
        return q && Array.isArray(order) && order.length === q.options.length &&
          new Set(order).size === order.length && order.every(n => Number.isInteger(n) && q.options[n]);
      });
      const validResults = valid && draft.results.every((item, i) => item && typeof item === 'object' &&
        Number.isFinite(item.score) && (item.timedOut || questions[i]?.options[item.chosenIndex]));
      if (!validResults) unavailable();
      else {
        session = draft;
        show();
      }
      return true;
    }

    function answer(shownIndex) {
      if (!pending() || startedAt == null) return;
      stopClock();
      unbind?.();
      const { idx, elapsedMs, timed, hintUsed, sessionId, orders } = session;
      const q = questions[idx];
      const order = orders[idx];
      const timedOut = timed && elapsedMs >= duration();
      const chosenIndex = timedOut ? null : order[shownIndex];
      const chosen = q.options[chosenIndex];
      const bestIndex = q.options.reduce((b, o, i) => o.score > q.options[b].score ? i : b, 0);
      const best = q.options[bestIndex];
      const ok = !!chosen && chosen.score >= 80;
      const base = !chosen ? 0 : type === 'draw' && timed && ok ? 85 : chosen.score;
      const bonus = ok && timed ? Math.min(100 - base, Math.round((1 - elapsedMs / duration()) * 15)) : 0;
      session.results.push({
        ...q.detail, ...q.selection?.(chosen, best, sessionId), ok, timed, timedOut, hintUsed,
        answered: !!chosen, elapsedMs: timedOut ? duration() : elapsedMs, score: base + bonus, bonus,
        chosenLabel: chosen?.label ?? null, bestLabel: best.label, chosenIndex, bestIndex, order
      });
      persist();
      feedback(idx);
      if (window.matchMedia('(max-width:720px)').matches) window.scrollTo(0, 0);
    }

    function toolbar(i) {
      const favorite = saved ? Evidence.isFavorite(ref(i)) : session.favorites.includes(i);
      const counter = `第 ${i+1} / ${questions.length} ${unit}`;
      return `<div class="pr-tools"><strong>${counter}</strong>
        ${session.timed && !session.results[i] ? `<strong id="${view}-time"></strong>` : ''}
        <button class="gold-link" id="${view}-favorite" aria-pressed="${favorite}">${favorite ? '已收藏' : '收藏'}</button>
        ${review == null ? button('pause','暂停') : button('back-summary','返回总结')}</div>`;
    }

    function bindToolbar(i) {
      if (review == null) find('pause').onclick = () => App.switchView('practice');
      else find('back-summary').onclick = () => summary(i);
      const mark = find('favorite');
      mark.onclick = () => {
        const on = mark.getAttribute('aria-pressed') !== 'true';
        if (saved) {
          if (!Evidence.setFavorite(ref(i), on)) return;
        } else {
          if (on) session.favorites.push(i);
          else session.favorites = session.favorites.filter(n => n !== i);
          persist();
        }
        mark.setAttribute('aria-pressed', String(on));
        mark.textContent = on ? '已收藏' : '收藏';
        const note = panel().querySelector('.pr-status');
        note.textContent = on && !saved ? '完成本组后加入收藏' : '';
      };
    }

    function render(i) {
      const q = questions[i];
      const facts = q.facts?.length ? `<div class="pr-facts">${q.facts.filter(Boolean).map(s => `<p>${esc(s)}</p>`).join('')}</div>` : '';
      root.innerHTML = TableView.layout(TableView.render(q.table) + facts, '');
      if (session.results[i]) feedback(i);
      else {
        const hint = `<div class="pr-hint" ${session.hintOpen ? '' : 'hidden'}>${esc(q.hint)}</div>`;
        const body = TableView.panel({
          eyebrow: q.topic, title: q.title, description: q.description,
          options: session.orders[i].map(n => q.options[n]),
          footerHtml: button('hint', session.hintOpen ? '收起提示' : '看提示') + '<span>可用数字键作答</span>' + hint
        });
        panel().innerHTML = toolbar(i) + '<div class="pr-status" role="status"></div>' + body;
        panel().querySelectorAll('.tv-option').forEach(el => el.classList.add('opt'));
        bindToolbar(i);
        find('hint').onclick = () => {
          const block = panel().querySelector('.pr-hint');
          block.hidden = !block.hidden;
          find('hint').textContent = block.hidden ? '看提示' : '收起提示';
          session.hintUsed = true;
          session.hintOpen = !block.hidden;
          persist();
          if (!block.hidden) block.scrollIntoView({ block:'nearest' });
        };
        unbind = TableView.bindOptions(panel(), answer);
        resume();
      }
      window.scrollTo(0, 0);
    }

    function feedback(i) {
      const q = questions[i], r = session.results[i];
      const last = i === questions.length - 1;
      const heading = r.timedOut ? '超时未作答' : q.verdict?.(r) ||
        (type === 'draw' ? (r.ok ? '回答正确' : '再算一次') : r.ok ? '符合本题思路' : r.score >= 45 ? '也有适用条件' : '可以换个思路');
      const reason = q.options[r.chosenIndex ?? r.bestIndex]?.feedback;
      const status = `本题得分 ${r.score} / 100${r.bonus ? ` · 含速度奖励 +${r.bonus}` : ''}${r.hintUsed ? ' · 用过提示' : ''}`;
      const choices = session.orders[i].map((n, j) => {
        const o = q.options[n];
        const tags = [n === r.chosenIndex && '你的选择', n === r.bestIndex && '本题建议'].filter(Boolean);
        return `<li>${j+1}. ${esc(o.label)} ${esc(o.detail)} <b>${tags.join(' · ')}</b></li>`;
      }).join('');
      const advance = review != null ? '返回总结' : last ? '查看本组成绩' : '下一' + unit;
      const open = review == null && session.more;
      panel().innerHTML = toolbar(i) + `<div class="pr-status" role="status"></div>
        <div id="${view}-feedback" class="pr-feedback">
          <div class="explain">
            <div class="tv-eyebrow">${esc(q.topic)}</div>
            <h2 tabindex="-1" class="pr-result">${esc(heading)}</h2>
            <div class="pr-pair">
              <div>你选了<strong>${esc(r.chosenLabel || '未作答')}</strong></div>
              <div>${type === 'draw' ? '参考答案' : '本题建议'}<strong>${esc(r.bestLabel)}</strong></div>
            </div>
            ${q.focus ? `<h3>${esc(q.focus)}</h3>` : ''}
            ${reason ? `<p>${esc(reason)}</p>` : ''}
            ${(q.theory || []).map(p => `<p>${esc(p)}</p>`).join('')}
            <small>${esc(status)}</small>
            ${q.more ? `<details class="pr-more" ${open ? 'open' : ''}><summary>${esc(q.more[0])}</summary><p>${esc(q.more[1])}</p></details>` : ''}
            ${button('lib', q.libLabel || '查阅相关章节', 'lib-link gold-link')}
            <div class="pr-choices" ${review == null && session.revisit ? '' : 'hidden'}>
              <b>${esc(q.title)}</b><p>${esc(q.description)}</p><ol>${choices}</ol>
              ${r.hintUsed ? `<p>提示 · ${esc(q.hint)}</p>` : ''}
            </div>
          </div>
          <div class="pr-next">${button('next', advance, 'gold-btn')}${button('options', '重看选项')}</div>
        </div>`;
      panel().scrollTop = 0;
      bindToolbar(i);
      find('lib').onclick = () => Library.open(q.lib, { returnView: view, returnLabel: name });
      const explanation = document.createElement('div');
      find('lib').before(explanation);
      window.Mentor.explain(explanation, r, ref(i));
      const more = panel().querySelector('.pr-more');
      if (more && review == null) more.ontoggle = () => {
        if (!more.isConnected || !active()) return;
        session.more = more.open;
        persist();
      };
      const options = panel().querySelector('.pr-choices');
      function updateOptions() {
        find('options').textContent = options.hidden ? '重看选项' : '收起选项';
        find('options').setAttribute('aria-expanded', String(!options.hidden));
      }
      updateOptions();
      find('options').onclick = () => {
        options.hidden = !options.hidden;
        updateOptions();
        if (review == null) {
          session.revisit = !options.hidden;
          persist();
        }
        if (!options.hidden) options.scrollIntoView({ block:'nearest' });
      };
      find('next').onclick = () => {
        if (review != null) return summary(i);
        if (!active() || session.idx !== i) return;
        if (last) finish();
        else {
          Object.assign(session, { idx: i+1, elapsedMs: 0, hintUsed: false, hintOpen: false, more: false, revisit: false });
          persist();
          render(i+1);
        }
      };
      panel().querySelector('.pr-result').focus({ preventScroll: true });
    }

    function finish() {
      const { results, sessionId, timed, variant } = session;
      const count = results.length;
      const avgScore = Math.round(results.reduce((sum, r) => sum + r.score, 0) / count);
      const title = `${name} · ${contrast ? results[0].condition : timed ? '限时' : '学习'} ${count} ${unit}`;
      saved = Evidence.commit({
        sessionId, type, title, timed, avgScore, count, good: results.filter(r => r.ok).length,
        ...(contrast ? { variant, groupId: sessionId } : {}), details: results
      });
      if (saved) {
        session.done = true;
        session.favorites.forEach(index => Evidence.setFavorite(ref(index), true));
      }
      summary();
    }

    function summary(from) {
      review = null;
      const { results, keys, timed, variant } = session;
      const wrong = keys.filter((_, i) => !results[i].ok);
      const title = contrast ? config.theme(variant) : type === 'quiz' ? '本组训练完成' : '本组特训完成';
      const avg = Math.round(results.reduce((sum,r) => sum + r.score, 0) / results.length);
      const hintCount = results.filter(r => r.hintUsed).length;
      const facts = contrast ? config.recap(results) :
        `${timed ? '限时' : '学习'} · 均分 ${avg} · ${type === 'draw' ? '答对' : '达到 80 分'} ${results.length - wrong.length} / ${results.length} 题`;
      const breakdown = config.breakdown?.(results);
      const rows = results.map((r, i) => {
        const q = questions[i];
        return `<button data-review="${i}" class="pr-row ${r.ok ? '' : 'pr-different'}">
          <span>第 ${i+1} ${unit}${r.hintUsed ? '<small>用过提示</small>' : ''}</span>
          <span class="pr-cards">${cardRow(q.table.hole)}</span>
          <span class="pr-cards">${cardRow(q.table.board) || '翻牌前'}</span>
          <span data-label="你选了">${esc(r.chosenLabel || '未作答')}</span>
          <span data-label="本题建议">${esc(r.bestLabel)}</span>
          <span class="pr-grade">${r.timedOut ? '超时' : contrast ? (r.chosenIndex === r.bestIndex ? '一致' : '值得回看') : esc(r.score) + ' 分'}　›</span>
          ${contrast && variant !== 'opponent' ? '' : `<small class="pr-sub">${esc(contrast ? r.opponent : r.title)}</small>`}
        </button>`;
      }).join('');
      const extend = config.extend?.(variant);
      root.innerHTML = `<div class="pr-summary">
        <strong class="accent">${results.length} ${unit}练习完成</strong>
        <h2>${esc(title)}</h2><p>${esc(facts)}${hintCount ? ` · ${hintCount} ${unit}用过提示` : ''}</p>
        ${breakdown ? `<p>${esc(breakdown)}</p>` : ''}
        ${saved ? '' : `<p role="alert">历史未保存。${button('retry-save','重新保存')}</p>`}
        <div class="pr-row pr-head"><span>${unit}序</span><span>手牌</span><span>公共牌</span><span>你选了</span><span>本题建议</span><span>回顾</span></div>
        ${rows}
        <div class="pr-end">
          ${extend ? `<div><small class="accent">下次可以试试</small><p>${esc(extend.label)}</p></div>${button('extend','现在试试')}` :
            type === 'quiz' && wrong.length ? button('retry-wrong','重练本组错题') : button('again','再来一组')}
          ${button('back','结束练习','gold-btn')}
        </div>
        <div class="pr-links">${button('history','查看历史记录')}${!contrast ? button('setup','返回选题') : ''}</div>
      </div>`;
      root.querySelectorAll('[data-review]').forEach(b => {
        b.onclick = () => {
          review = Number(b.dataset.review);
          render(review);
        };
      });
      if (!saved) find('retry-save').onclick = finish;
      if (extend) find('extend').onclick = () => App.switchView(view, {variant: extend.variant});
      if (find('retry-wrong')) find('retry-wrong').onclick = () => start(wrong, { timed });
      if (find('again')) find('again').onclick = () => config.repeat(keys, timed, session.filters);
      if (find('setup')) find('setup').onclick = () => App.switchView(view);
      find('back').onclick = () => App.switchView('practice');
      find('history').onclick = () => App.switchView('history');
      if (from != null) root.querySelector(`[data-review="${from}"]`).focus();
      else window.scrollTo(0, 0);
    }

    return { start, restore, pause, resume };
  }

  window.Practice = { create, timing, stats };
})();
