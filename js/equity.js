/* =========================================================
 * equity.js — 胜率计算器（独立小工具）
 * 交互式输入手牌 vs 手牌/范围 + 公共牌，蒙特卡洛模拟胜率
 * 支持翻牌前至河牌圈
 * ========================================================= */
(function () {
  'use strict';

  const PC = window.PokerCore;
  const RC = window.RangeCore;
  const $ = sel => document.querySelector(sel);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // 范围引擎已由 range-core.js 提供（RangeCore），此处做别名
  const parseRangeClasses = RC.parseRangeClasses;
  const expandClasses = RC.expandClasses;
  const compressRange = RC.compressRange;
  const matrixKey = RC.matrixKey;

  // 蒙特卡洛：heroHole vs 具体 villainHole 或范围
  function calcEquity(heroHole, villainSpec, board, iterations) {
    const used = new Set(heroHole.concat(board));
    let win = 0, tie = 0, total = 0;

    if (Array.isArray(villainSpec[0])) {
      // 范围模式：从范围中随机抽一手（排除与已用牌冲突的）
      const valid = villainSpec.filter(h => !used.has(h[0]) && !used.has(h[1]));
      if (!valid.length) return null;
      for (let i = 0; i < iterations; i++) {
        const vHole = valid[Math.floor(Math.random() * valid.length)];
        const eq = runOnce(heroHole, vHole, board, used);
        win += eq.win; tie += eq.tie; total++;
      }
    } else {
      // 具体手牌
      const vHole = villainSpec;
      if (used.has(vHole[0]) || used.has(vHole[1])) return null;
      for (let i = 0; i < iterations; i++) {
        const eq = runOnce(heroHole, vHole, board, used);
        win += eq.win; tie += eq.tie; total++;
      }
    }
    return { winRate: (win + tie / 2) / total, win, tie, total };
  }

  function runOnce(heroHole, vHole, board, used) {
    const allUsed = new Set([...used, ...vHole]);
    const rest = PC.newDeck().filter(c => !allUsed.has(c));
    const need = 5 - board.length;
    const runout = board.slice();
    for (let k = 0; k < need; k++) {
      const j = Math.floor(Math.random() * rest.length);
      runout.push(rest.splice(j, 1)[0]);
    }
    const cmp = PC.compareHands(heroHole, vHole, runout);
    return { win: cmp > 0 ? 1 : 0, tie: cmp === 0 ? 1 : 0 };
  }

  /* ---------- 牌选择器 ---------- */
  const SUIT_SYMBOL = PC.SUIT_SYMBOL;
  const SUIT_COLOR = { s: 'black', h: 'red', d: 'red', c: 'black' };

  function cardPickerHtml(idPrefix, selected) {
    return `
      <div class="card-picker" id="${idPrefix}-picker">
        ${PC.RANKS.slice().reverse().map(r => `
          <div class="picker-row">
            ${PC.SUITS.map(s => {
              const card = r + s;
              const sel = selected.includes(card);
              return `<button type="button" class="picker-card ${SUIT_COLOR[s]} ${sel ? 'selected' : ''}" data-card="${card}" data-prefix="${idPrefix}">
                <span class="picker-rank">${r}</span><span class="picker-suit">${SUIT_SYMBOL[s]}</span>
              </button>`;
            }).join('')}
          </div>`).join('')}
      </div>`;
  }

  function renderSelectedCards(idPrefix, cards, max) {
    const el = $(`#${idPrefix}-selected`);
    if (!el) return;
    el.innerHTML = cards.length
      ? cards.map((c, i) => `
        <button class="pcard ${SUIT_COLOR[c[1]]}" aria-label="移除 ${PC.cardDisplay(c).text}" data-prefix="${idPrefix}" data-remove="${i}">
          <span class="rank">${c[0]}</span><span class="suit">${SUIT_SYMBOL[c[1]]}</span>
        </button>`).join('')
      : `<span>${max === 2 ? '选两张手牌' : '可选 0、3、4 或 5 张'}</span>`;
    // 点击已选牌可移除
    el.querySelectorAll('[data-remove]').forEach(el2 => {
      el2.addEventListener('click', () => {
        const idx = Number(el2.dataset.remove);
        const prefix = el2.dataset.prefix;
        if (prefix === 'hero') { state.heroCards.splice(idx, 1); }
        else if (prefix === 'villain') { state.villainCards.splice(idx, 1); }
        else { state.boardCards.splice(idx, 1); }
        changed();
      });
    });
  }

  function renderPicker(prefix) {
    const map = { hero: state.heroCards, villain: state.villainCards, board: state.boardCards };
    const selected = map[prefix];
    const max = prefix === 'board' ? 5 : 2;
    const picker = $(`#${prefix}-picker`);
    if (!picker) return;
    picker.querySelectorAll('.picker-card').forEach(btn => {
      const card = btn.dataset.card;
      btn.classList.toggle('selected', selected.includes(card));
      btn.setAttribute('aria-pressed', String(selected.includes(card)));
      const used = state.heroCards.includes(card) || state.boardCards.includes(card) ||
        (state.mode === 'hand' && state.villainCards.includes(card));
      btn.disabled = !selected.includes(card) && (used || selected.length >= max);
    });
    renderSelectedCards(prefix, selected, max);
  }

  function bindPicker(prefix) {
    const picker = $(`#${prefix}-picker`);
    if (!picker) return;
    picker.addEventListener('click', e => {
      const btn = e.target.closest('.picker-card');
      if (!btn || btn.disabled) return;
      const card = btn.dataset.card;
      const map = { hero: state.heroCards, villain: state.villainCards, board: state.boardCards };
      const arr = map[prefix];
      const idx = arr.indexOf(card);
      const max = prefix === 'board' ? 5 : 2;
      if (idx >= 0) arr.splice(idx, 1);
      else if (arr.length < max) arr.push(card);
      changed();
    });
  }

  /* ---------- 主界面 ---------- */
  const state = {
    heroCards: [],
    villainCards: [],
    boardCards: [],
    mode: 'hand',        // 'hand' | 'range'
    rangeStr: '',
    result: null,
    pending: null
  };

  const pickers = ['hero', 'villain', 'board'];
  const presets = [
    ['强牌', 'QQ+,AKs'], ['高张和中高对', '77+,ATs+,KTs+,AQo+'], ['加入小对子', '55+,A8s+,KTs+,QTs+,AJo+,KQo'],
    ...RC.POSITIONS.filter(pos => RC.lookupRange(pos,'open')).map(pos =>
      [pos + ' 开池', RC.RANGES[RC.lookupRange(pos,'open')].expr])
  ];

  function render() {
    const rangeMode = state.mode === 'range';
    $('#equity-panel').innerHTML = `
      <div class="tool-head"><h2>胜率计算器</h2><p>单挑 · 模拟 5000 次 · 平局按半胜计</p></div>
      <div class="panel">
        <div class="equity-grid">
          <div class="equity-col">
            <h3>你的手牌</h3>
            <div class="selected-cards" id="hero-selected"></div>
            ${cardPickerHtml('hero', state.heroCards)}
          </div>
          <div class="equity-col">
            <div class="mode-tabs" aria-label="对手">
              <button class="btn mode-tab ${!rangeMode ? 'primary' : ''}" aria-pressed="${!rangeMode}" data-mode="hand">对手手牌</button>
              <button class="btn mode-tab ${rangeMode ? 'primary' : ''}" aria-pressed="${rangeMode}" data-mode="range">对手范围</button>
            </div>
            <div id="villain-hand-area" ${rangeMode ? 'hidden' : ''}>
              <div class="selected-cards" id="villain-selected"></div>
              ${cardPickerHtml('villain', state.villainCards)}
            </div>
            <div id="villain-range-area" ${!rangeMode ? 'hidden' : ''}>
              <input type="text" id="range-input" class="range-input" aria-label="对手范围" spellcheck="false" placeholder="如 QQ+,AKs" value="${esc(state.rangeStr)}">
              <div class="range-hint">对子 QQ+、同花 AKs、杂色 KTo。多项用逗号分隔，也可点选下方矩阵。</div>
              <div id="range-stats" class="range-stats" aria-live="polite"></div>
              <div class="range-presets">
                ${presets.map(([name,expr]) =>
                  `<button class="btn preset-chip" data-range="${expr}">${name} · ${RC.rangeStats(parseRangeClasses(expr)).pct.toFixed(1)}%</button>`).join('')}
                <button class="btn preset-chip" data-range="">清空范围</button>
              </div>
            </div>
          </div>
          <div class="equity-col">
            <h3>公共牌</h3>
            <div class="selected-cards" id="board-selected"></div>
            ${cardPickerHtml('board', state.boardCards)}
          </div>
        </div>
        <details id="eq-edit" ${rangeMode ? '' : 'hidden'}>
          <summary>在 13 × 13 矩阵中编辑范围</summary>
          <p>对子在对角线，右上为同花，左下为杂色。可左右滑动查看。</p>
          <div class="range-matrix-wrap"><div class="range-matrix" id="range-matrix"></div></div>
        </details>
        <div class="eq-actions">
          <button class="gold-btn" id="calc-btn">计算胜率</button>
          <button class="btn" id="reset-btn">清空重选</button>
          <span id="eq-status" role="status"></span>
        </div>
        <div id="equity-result" aria-live="polite"></div>
      </div>`;

    pickers.forEach(p => { bindPicker(p); renderPicker(p); });
    renderMatrix();
    bindMatrix();
    document.querySelectorAll('#equity-panel .mode-tab').forEach(btn => {
      btn.onclick = () => {
        if (btn.dataset.mode === state.mode) return;
        state.mode = btn.dataset.mode;
        // 编辑范围期间，原先的对手手牌可能已被用作公共牌或自己的手牌。
        state.villainCards = state.villainCards.filter(c => !state.heroCards.includes(c) && !state.boardCards.includes(c));
        invalidate();
        render();
        $(`#equity-panel [data-mode="${state.mode}"]`).focus({ preventScroll:true });
      };
    });
    $('#range-input').oninput = e => {
      state.rangeStr = e.target.value;
      changed();
    };
    document.querySelectorAll('#equity-panel .preset-chip').forEach(btn => {
      btn.onclick = () => {
        state.rangeStr = $('#range-input').value = btn.dataset.range;
        changed();
      };
    });
    $('#calc-btn').onclick = calculate;
    $('#reset-btn').onclick = () => {
      invalidate();
      state.heroCards = []; state.villainCards = []; state.boardCards = [];
      state.rangeStr = '';
      render();
    };
    updateCalcButton();
    showResult();
  }

  function invalidate() {
    clearTimeout(state.pending);
    state.pending = null;
    state.result = null;
    $('#equity-result').textContent = '';
  }

  function changed() {
    invalidate();
    pickers.forEach(renderPicker);
    if (state.mode === 'range') renderMatrix();
    updateCalcButton();
  }

  /* ---------- 范围矩阵（13×13） ---------- */
  // 矩阵坐标规则由 range-core.js 的 matrixKey 提供
  function renderMatrix() {
    const el = $('#range-matrix');
    if (!el) return;
    const set = parseRangeClasses(state.rangeStr);
    let html = '';
    for (let row = 0; row < 13; row++) {
      for (let col = 0; col < 13; col++) {
        const key = matrixKey(row, col);
        const kind = row === col ? 'pair' : col > row ? 'suited' : 'offsuit';
        html += `<button type="button" aria-pressed="${set.has(key)}" class="rg-cell ${kind} ${set.has(key) ? 'on' : ''}" data-key="${key}">${key}</button>`;
      }
    }
    el.innerHTML = html;
    renderRangeStats(set);
  }

  function renderRangeStats(set) {
    const el = $('#range-stats');
    if (!el) return;
    if (!set.size) { el.textContent = '未选择任何手牌'; return; }
    const combos = expandClasses(set);
    const used = new Set([...state.heroCards, ...state.boardCards]);
    const valid = combos.filter(hand => hand.every(c => !used.has(c)));
    el.textContent = `${set.size} 类 · ${combos.length} 组合 · 排除已知牌后剩 ${valid.length} 组合`;
  }

  function bindMatrix() {
    const el = $('#range-matrix');
    if (!el) return;
    el.addEventListener('click', e => {
      const cell = e.target.closest('.rg-cell');
      if (!cell) return;
      const set = parseRangeClasses(state.rangeStr);
      const key = cell.dataset.key;
      if (set.has(key)) set.delete(key); else set.add(key);
      state.rangeStr = compressRange(set);
      const input = $('#range-input');
      if (input) input.value = state.rangeStr;
      changed();
      $(`#range-matrix [data-key="${key}"]`).focus({ preventScroll:true });
    });
  }

  // RangeCore 容忍空白和未知片段。计算前需提示混在有效范围中的错误，避免静默漏算。
  function invalidReason() {
    if (state.mode === 'range' && state.rangeStr.trim()) {
      const parts = state.rangeStr.split(/[,，\s]+/).filter(Boolean);
      if (!parts.length || parts.some(p => !parseRangeClasses(p).size || (p[0] === p[1] && /[so]/.test(p)))) {
        return '范围中有无效写法，请检查每一项。';
      }
    }
    if (state.heroCards.length !== 2) return '请选两张自己的手牌。';
    if (state.mode === 'hand' && state.villainCards.length !== 2) return '请选两张对手手牌。';
    if (![0,3,4,5].includes(state.boardCards.length)) return '公共牌应为 0、3、4 或 5 张。';
    if (state.mode === 'range' && !state.rangeStr.trim()) return '请指定对手范围。';
    return '';
  }

  function updateCalcButton() {
    const reason = invalidReason();
    $('#eq-status').textContent = reason;
    $('#calc-btn').disabled = !!reason || state.pending != null;
    $('#calc-btn').textContent = state.pending != null ? '计算中…' : '计算胜率';
  }

  function calculate() {
    if (state.pending != null || invalidReason()) return;
    invalidate();
    state.pending = setTimeout(() => {
      const villain = state.mode === 'hand' ? state.villainCards : RC.parseRange(state.rangeStr);
      state.result = calcEquity(state.heroCards, villain, state.boardCards, 5000) ||
        { error: '排除已知牌后没有可用的对手组合，请调整范围。' };
      state.pending = null;
      updateCalcButton();
      showResult();
      if ($('#equity-result').offsetHeight) $('#equity-result').scrollIntoView({ block:'nearest' });
    }, 40);
    updateCalcButton();
  }

  function showResult() {
    const el = $('#equity-result');
    if (!el || !state.result) return;
    const r = state.result;
    if (r.error) {
      el.innerHTML = `<div class="lib-warn"><b>无法模拟</b><p>${esc(r.error)}</p></div>`;
      return;
    }
    const heroPct = (r.winRate * 100).toFixed(1);
    const villainPct = (100 - r.winRate * 100).toFixed(1);
    const heroCls = r.winRate >= 0.6 ? 'good' : r.winRate >= 0.4 ? 'mid' : 'low';
    const villainCls = r.winRate >= 0.6 ? 'low' : r.winRate >= 0.4 ? 'mid' : 'good';

    const boardTxt = state.boardCards.length
      ? state.boardCards.map(c => PC.cardDisplay(c).text).join(' ')
      : '（翻牌前）';
    const villainTxt = state.mode === 'hand'
      ? state.villainCards.map(c => PC.cardDisplay(c).text).join(' ')
      : `范围：${esc(state.rangeStr)}`;

    el.innerHTML = `
      <div class="equity-result-box">
        <h3 style="margin-bottom:12px">计算结果（${r.total} 次模拟）</h3>
        <div class="equity-compare">
          <div class="equity-side">
            <div class="equity-label">你</div>
            <div class="equity-hand">${state.heroCards.map(c => `<span class="pcard ${SUIT_COLOR[c[1]]}"><span class="rank">${c[0]}</span><span class="suit">${SUIT_SYMBOL[c[1]]}</span></span>`).join('')}</div>
            <div class="equity-pct ${heroCls}">${heroPct}%</div>
          </div>
          <div class="equity-vs">VS</div>
          <div class="equity-side">
            <div class="equity-label">对手</div>
            <div class="equity-hand" style="font-size:13px;color:var(--text-dim);padding:8px 0">${villainTxt}</div>
            <div class="equity-pct ${villainCls}">${villainPct}%</div>
          </div>
        </div>
        <div style="font-size:13px;color:var(--text-dim);margin-top:10px">
          公共牌：${boardTxt} · 胜 ${r.win} 次 / 平 ${r.tie} 次 / 负 ${r.total - r.win - r.tie} 次
        </div>
        <div class="lib-tip" style="margin-top:12px">
          <b>怎么看这个数字？</b>
          <p>胜率按（胜场 + 平局 × 0.5）÷ 模拟次数计算。${state.mode === 'range' ? '对手从排除已知牌后的所有组合中等概率抽取。' : ''}模拟值会波动，实际决策还要看跟注价格和后续下注。</p>
        </div>
      </div>`;
  }

  window.Equity = { render };
})();
