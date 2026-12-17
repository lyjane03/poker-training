/* 范围测验和速查共用基线，分别从练习、工具进入。 */
(function () {
  'use strict';
  const { RangeCore: RC, PokerCore: PC, Evidence, Store } = window;
  const $ = sel => document.querySelector(sel);
  const posName = { UTG: '枪口位', MP: '中位', CO: '关煞位', BTN: '按钮位', SB: '小盲位', BB: '大盲位' };
  const actionName = key => RC.ACTIONS.find(a => a.key === key).label;
  const label = q => `${posName[q.posKey]} ${q.posKey} · ${actionName(q.actionKey)}`;
  const matrix = Array.from({ length: 169 }, (_, i) => RC.matrixKey(Math.floor(i / 13), i % 13));
  const lookup = { posKey: 'CO', actionKey: 'open' };
  let quiz, summary, since, mode, size = 10;

  // 只覆盖正常六人桌的翻牌前行动，排除范围表按行动兜底时产生的不可能情境。
  function unavailable(pos, act) {
    if (pos === 'UTG' && ['call', '3bet'].includes(act)) return '枪口位第一个行动，前面没有人开池。';
    if (pos === 'BB' && ['open', 'call3bet'].includes(act)) return '大盲前面如果全部弃牌，牌局就结束了，大盲没有率先开池的机会。';
    return '';
  }
  function scenario(posKey, actionKey) {
    if (!RC.POSITIONS.includes(posKey) || !RC.ACTIONS.some(a => a.key === actionKey) ||
        unavailable(posKey, actionKey)) return null;
    const rangeKey = RC.lookupRange(posKey, actionKey);
    return rangeKey && { posKey, actionKey, rangeKey };
  }
  const pool = RC.POSITIONS.flatMap(p => RC.ACTIONS.map(a => scenario(p, a.key))).filter(Boolean);
  const reference = q => RC.parseRangeClasses(RC.RANGES[q.rangeKey].expr);

  function explain(q) {
    const { expr, note } = RC.RANGES[q.rangeKey];
    // 比例统一按表达式的实际组合数计算，避免引用旧表中手填的近似值。
    let description = note.replace(/[，。]约 \d+%。$/, '。');
    if (q.posKey === 'SB' && q.actionKey === 'call') {
      description = '小盲没有独立的平跟表。这里借用有位置的平跟范围作练习，小盲翻牌后先行动，实际平跟需格外谨慎。';
    }
    if (q.posKey === 'SB' && q.actionKey === '3bet') {
      description = '小盲与大盲共用这张反加表。观察价值牌和带阻断效果的小同花 A，实战还要考虑身后的大盲。';
    }
    return `<div class="rg-note"><strong>${label(q)}</strong><p>${description}</p><code>${expr}</code></div>`;
  }

  function stats(keys) {
    const s = RC.rangeStats(new Set(keys));
    return `${s.classes} 类手牌 · ${s.combos} 组合 · ${s.pct.toFixed(1)}%`;
  }

  function matrixHtml(keys, id, answer) {
    const selected = new Set(keys);
    const interactive = id === 'quiz-matrix' && !answer;
    const cells = matrix.map(key => {
      const kind = key.length === 2 ? 'pair' : key.endsWith('s') ? 'suited' : 'offsuit';
      const mine = selected.has(key);
      const cls = answer ? (mine ? answer.has(key) ? 'hit' : 'extra' : answer.has(key) ? 'miss' : '') : mine ? 'on' : '';
      const status = { hit: '选对', extra: '多选', miss: '漏选', on: '在范围内' }[cls];
      return `<button class="rg-cell ${kind} ${cls}" data-key="${key}"
        ${interactive ? `aria-pressed="${mine}"` : `disabled aria-label="${key} ${status || '范围外'}"`}>${key}</button>`;
    }).join('');
    return `<div class="rg-board">
      <div class="range-matrix-wrap" tabindex="0" role="region" aria-label="起手牌矩阵，可左右滑动">
        <div class="range-matrix" id="${id}">${cells}</div>
      </div>
      <div class="rg-legend">${answer
        ? '<span>✓ 选对</span><span>＋ 多选</span><span>− 漏选</span>'
        : '<span>对子 AA</span><span>同花 AKs</span><span>杂色 AKo</span>'}</div>
      </div>`;
  }

  function showLookup() {
    const { posKey, actionKey } = lookup;
    const q = scenario(posKey, actionKey);
    const keys = q && reference(q);
    // 查到当前题的参考表时保留辅助证据，不能算作独立完成。
    const draft = Evidence.loadDraft();
    if (q && draft && validDraft(draft) && !draft.details[draft.index] &&
        q.rangeKey === draft.queue[draft.index].rangeKey && !draft.hintUsed) {
      if (quiz?.sessionId === draft.sessionId) quiz.hintUsed = true;
      draft.hintUsed = true;
      Evidence.saveDraft(draft);
    }
    $('#range-panel').innerHTML = `<div class="rg-workspace">
      <div class="rg-controls">
        <strong class="accent">六人桌 · 100 BB</strong><h2>范围速查</h2>
        <p>选对手的位置和行动，查看翻牌前的参考范围。</p>
        <div class="rg-options" aria-label="对手位置">
          ${RC.POSITIONS.map(p => `<button class="btn" data-lpos="${p}" aria-pressed="${posKey === p}">${p}</button>`).join('')}
        </div>
        <div class="rg-options" aria-label="对手行动">
          ${RC.ACTIONS.map(a => `<button class="btn" data-lact="${a.key}" aria-pressed="${actionKey === a.key}">${a.label}</button>`).join('')}
        </div>
        ${q ? `<strong class="accent">${stats(keys)}</strong>${explain(q)}` : ''}
        <p class="rg-swipe">左右滑动查看完整矩阵</p>
      </div>
      ${q ? matrixHtml(keys, 'lookup-matrix') : `<p class="rg-unavailable">${unavailable(posKey, actionKey)}请换一个位置或行动。</p>`}
    </div>`;
    $('#range-panel').querySelectorAll('[data-lpos],[data-lact]').forEach(btn => {
      btn.onclick = () => {
        if (btn.dataset.lpos) lookup.posKey = btn.dataset.lpos;
        else lookup.actionKey = btn.dataset.lact;
        showLookup();
        $(btn.dataset.lpos ? `[data-lpos="${lookup.posKey}"]` : `[data-lact="${lookup.actionKey}"]`).focus({ preventScroll:true });
      };
    });
  }

  const current = () => quiz.queue[quiz.index];
  const answered = () => !!quiz.details[quiz.index];
  function save() {
    if (since != null) {
      const now = performance.now();
      quiz.elapsedMs += Math.round(now - since);
      since = now;
    }
    Evidence.saveDraft(quiz);
  }

  function pause() {
    if (mode !== 'quiz' || !quiz || since == null) return;
    save();
    since = null;
  }
  function resume() {
    if (window.App?.current() === 'range' && mode === 'quiz' && quiz && !answered() && since == null && !document.hidden) since = performance.now();
  }
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : resume());
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', resume);

  function start(queue) {
    if (!window.App.canStart()) return;
    summary = null;
    quiz = { type:'range', view:'range', sessionId:Evidence.newSession(), queue, details:[],
      index:0, selected:[], hintUsed:false, elapsedMs:0 };
    save();
    showQuestion();
  }

  function validDraft(d) {
    const valid = keys => Array.isArray(keys) && keys.length <= matrix.length && keys.every(key => matrix.includes(key));
    return d.view === 'range' && d.type === 'range' && Array.isArray(d.queue) && d.queue.length <= pool.length &&
      d.queue.every(q => q && scenario(q.posKey, q.actionKey)?.rangeKey === q.rangeKey && typeof q.rangeKey === 'string') &&
      Number.isInteger(d.index) && d.index >= 0 && d.index < d.queue.length &&
      Array.isArray(d.details) && [d.index, d.index + 1].includes(d.details.length) &&
      d.details.every((r, i) => r && r.posKey === d.queue[i].posKey && r.actionKey === d.queue[i].actionKey &&
        r.rangeKey === d.queue[i].rangeKey && [r.score,r.precision,r.recall].every(n => Number.isInteger(n) && n >= 0 && n <= 100) &&
        valid(r.selected) && valid(r.miss) && valid(r.extra)) &&
      valid(d.selected) && typeof d.hintUsed === 'boolean' && Number.isFinite(d.elapsedMs) && d.elapsedMs >= 0;
  }

  function grade() {
    if (answered() || !quiz.selected.length) return;
    pause();
    const q = current(), target = reference(q), mine = new Set(quiz.selected);
    const extra = [...mine].filter(k => !target.has(k));
    const miss = [...target].filter(k => !mine.has(k));
    const n = RC.rangeStats(mine).combos, total = RC.rangeStats(target).combos;
    const hit = n - RC.expandClasses(extra).length;
    quiz.details.push({ ...q, selected:[...mine], extra, miss, answered:true, timedOut:false,
      hintUsed:quiz.hintUsed, elapsedMs:quiz.elapsedMs, score:Math.round(200 * hit / (n + total)),
      precision:Math.round(100 * hit / n), recall:Math.round(100 * hit / total) });
    save();
    showQuestion();
  }

  function advance() {
    if (!quiz || !answered()) return;
    if (quiz.index + 1 === quiz.queue.length) {
      const { details, sessionId, type } = quiz, count = details.length;
      const avgScore = Math.round(details.reduce((sum, d) => sum + d.score, 0) / count);
      const good = details.filter(d => d.score >= 80).length;
      summary = Evidence.commit({type, sessionId, timed:false, title:`范围测验 ${count} 题`, count, avgScore, good, details});
      if (!summary) return; // 写入失败时保留最后一题，可原位重试
      quiz = null;
      showSummary();
    } else {
      Object.assign(quiz, { index:quiz.index + 1, selected:[], hintUsed:false, elapsedMs:0, scroll:0 });
      save();
      showQuestion();
    }
    window.scrollTo(0,0);
  }

  function showSummary() {
    const { avgScore, good, count, details } = summary;
    const first = details.reduce((a,b) => b.score < a.score ? b : a);
    $('#range-panel').innerHTML = `<div class="rg-intro">
      <strong class="accent">范围测验 · 本组完成</strong>
      <h2>平均 ${avgScore} 分</h2><p>本组有 ${good} / ${count} 题达到 80 分。</p>
      <div class="rg-actions">
        <button class="gold-btn" id="rq-end">结束练习</button>
        <button class="gold-link" id="rq-again">再来一组</button>
        <button class="gold-link" id="rq-history">查看历史记录</button>
      </div>
      <button class="gold-link" id="rq-lookup">速查复习 · ${label(first)}（${first.score} 分）</button>
    </div>`;
    $('#rq-end').onclick = () => window.App.switchView('practice');
    $('#rq-again').onclick = () => start(PC.shuffle(pool).slice(0, count));
    $('#rq-history').onclick = () => window.App.switchView('history');
    $('#rq-lookup').onclick = () => {
      lookup.posKey = first.posKey;
      lookup.actionKey = first.actionKey;
      window.App.switchView('range', {mode:'lookup'});
    };
  }

  function showQuestion() {
    const q = current(), result = quiz.details[quiz.index];
    resume();
    $('#range-panel').innerHTML = `<div class="rg-workspace">
      <div class="rg-controls">
        <div class="rg-actions"><strong class="accent">范围测验 · ${quiz.index+1} / ${quiz.queue.length}</strong>
          <button class="gold-link" id="rq-quit">暂停</button></div>
        <h2>${label(q)}</h2>
        ${result ? `<div class="rg-grade" role="status">
            <strong class="accent">${result.score} 分 · 多选 ${result.extra.length} 类 · 漏选 ${result.miss.length} 类</strong>
            <p>精确率 ${result.precision}% · 召回率 ${result.recall}%</p>
            <p>参考范围有 ${stats(reference(q))}</p>
          </div>
          ${explain(q)}`
        : `<p>六人桌，100 BB。选出对手此时可能拿到的手牌，再与参考范围对照。</p>
          <strong id="range-stats-live" aria-live="polite">${stats(quiz.selected)}</strong>
          <p class="rg-swipe">左右滑动矩阵，点选或取消手牌</p>`}
      </div>
      ${matrixHtml(quiz.selected, 'quiz-matrix', result && reference(q))}
      <div class="rg-actions rg-submit">${result
        ? `<button class="gold-btn" id="rq-next">${quiz.index+1 === quiz.queue.length ? '查看本组成绩' : '下一题'}</button>
           <button class="gold-link" id="rq-chapter">读起手牌章节</button>`
        : `<button class="gold-btn" id="rq-submit" ${quiz.selected.length ? '' : 'disabled'}>提交答案</button>
           <button class="gold-link" id="rq-clear">清空重选</button>`}
      </div>
    </div>`;
    const wrap = $('#quiz-matrix').parentElement;
    wrap.scrollLeft = quiz.scroll || 0;
    wrap.onscroll = () => { if (quiz && wrap.isConnected) quiz.scroll = wrap.scrollLeft; };
    $('#rq-quit').onclick = () => window.App.switchView('practice');
    if (result) {
      $('#rq-next').onclick = advance;
      $('#rq-chapter').onclick = () => window.Library.open('starting', { returnView:'range', returnLabel:'范围测验' });
    } else {
      $('#quiz-matrix').onclick = e => {
        const cell = e.target.closest('button[data-key]');
        if (!cell || cell.disabled || answered()) return;
        const key = cell.dataset.key, selected = new Set(quiz.selected);
        if (selected.has(key)) selected.delete(key); else selected.add(key);
        quiz.selected = [...selected];
        cell.classList.toggle('on', selected.has(key));
        cell.setAttribute('aria-pressed', String(selected.has(key)));
        $('#range-stats-live').textContent = stats(selected);
        $('#rq-submit').disabled = !selected.size;
        save();
      };
      $('#rq-submit').onclick = () => { grade(); window.scrollTo(0,0); };
      $('#rq-clear').onclick = () => { quiz.selected = []; save(); showQuestion(); };
    }
  }

  function showSetup() {
    const {rangeCount, rangeAvg} = Store.stats();
    $('#range-panel').innerHTML = `<div class="rg-intro">
      <strong class="accent">范围测验 · 六人桌 · 100 BB</strong>
      <h2>对手可能拿什么牌？</h2>
      <p>根据位置和行动，在 13 × 13 矩阵里选出你认为对手会打的手牌。</p>
      <p>每类对子有 6 种组合，同花有 4 种，杂色有 12 种。按组合数计算 F1 分数，多选和漏选都会扣分。</p>
      <div class="rg-actions">
        <label for="rq-size">本组题数</label>
        <select id="rq-size">${[5,10,pool.length].map(n =>
          `<option value="${n}" ${n === size ? 'selected' : ''}>${n === pool.length ? '全部 ' : ''}${n} 题</option>`).join('')}</select>
        <button class="gold-btn" id="rq-start">开始测验</button>
      </div>
      ${rangeCount ? `<p>已完成 ${rangeCount} 组 · 平均 ${rangeAvg} 分</p>` : ''}
    </div>`;
    $('#rq-size').onchange = e => { size = Number(e.target.value); };
    $('#rq-start').onclick = () => { start(PC.shuffle(pool).slice(0, size)); window.scrollTo(0,0); };
  }

  function render(nextMode, options = {}) {
    mode = nextMode;
    if (mode === 'lookup') return showLookup();
    if (options.returning) {
      if (quiz) return showQuestion();
      if (summary) return showSummary();
    }
    quiz = summary = since = null;
    const draft = options.draft || Evidence.loadDraft();
    if (options.replay) {
      const q = scenario(options.replay.posKey, options.replay.actionKey);
      showSetup();
      if (q) start([q]);
      else Store.warn('旧记录的位置与行动无法组成有效情境，请重新选择测验。');
    } else if (draft?.view === 'range') {
      if (validDraft(draft)) { quiz = draft; showQuestion(); }
      else { Store.warn('范围测验草稿不完整，请在练习首页结束该组后重试。'); showSetup(); }
    } else showSetup();
  }

  window.RangeTrainer = { render, pause, resume };
})();
