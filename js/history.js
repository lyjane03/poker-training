/* =========================================================
 * history.js — 历史记录与复盘
 * 统计面板（趋势图 + 主题/街失误分布）+ 筛选列表 + 展开详情
 * ========================================================= */
(function () {
  'use strict';

  const { Evidence, Store, Observations } = window;
  const $ = sel => document.querySelector(sel);
  const esc = s => String(s ?? '—').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const RANGE = {
    all: { label: '全部时间', days: null },
    today: { label: '今天', days: 0 },
    '7d': { label: '近 7 天', days: 7 },
    '30d': { label: '近 30 天', days: 30 }
  };
  const STREET_CN = { preflop: '翻牌前', flop: '翻牌圈', turn: '转牌圈', river: '河牌圈' };
  const ACT_CN = { fold: '弃牌', check: '过牌', call: '跟注', raise: '加注' };
  const TYPE_CN = { quiz: '题库训练', game: '自由对局', draw: '听牌特训', range: '范围测验', drill: '场景特训' };
  const items = value => Array.isArray(value) ? value : [];
  const session = r => r.sessionId || r.id;
  const DRILL_CAT_CN = { preflop: '翻牌前', cbet: '持续下注', defense: '防守反击', river: '河牌决断', odds: '赔率全下', contrast:'对照练习' };
  // 题库 catKey -> 知识库章节 id 一致
  const LIB_LABEL = { starting: '起手牌', position: '位置', sizing: '下注尺度', gto: 'GTO', exploit: '剥削' };
  const CAT_TO_LIB = { multiway: 'gto', postflop: 'gto', range: 'gto', '3bet': 'sizing' };
  const POS_CN = { UTG: 'UTG', MP: 'MP', CO: 'CO', BTN: 'BTN', SB: 'SB', BB: 'BB' };
  const RANGE_ACT_CN = { open: '率先开池', call: '跟注开池', '3bet': '3Bet 反击', call3bet: '跟注 3Bet' };

  let openId = null; // 当前展开的记录

  function fmtTime(ts) {
    if (!Number.isFinite(ts)) return '日期未知';
    const d = new Date(ts);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function scoreCls(v) { return v == null ? 'na' : v >= 80 ? 'good' : v >= 55 ? 'mid' : 'low'; }
  function recordScore(r) { return r.type === 'game' ? r.score : r.avgScore; }

  /* ---------- 统计面板 ---------- */
  function renderStats(all) {
    if (!all.length) return '';

    // 1) 趋势折线：按时间正序的成绩序列
    const seq = all.filter(r => Number.isFinite(recordScore(r))).sort((a, b) => a.ts - b.ts);
    const trend = renderTrend(seq);

    // 2) 题库：按主题失误（得分<80 记一次）
    const catStat = Object.create(null);
    all.filter(r => r.type === 'quiz').forEach(r =>
      items(r.details).filter(Boolean).forEach(d => {
        if (!Number.isFinite(d.score)) return;
        const k = d.catKey || d.category || '?';
        catStat[k] = catStat[k] || { n: 0, bad: 0 };
        catStat[k].n++;
        if (d.score < 80) catStat[k].bad++;
      }));
    const catRows = Object.entries(catStat)
      .map(([k, v]) => ({ label: window.QuizData?.CATEGORIES[k] || LIB_LABEL[k] || k, ...v, rate: v.n ? v.bad / v.n : 0 }))
      .sort((a, b) => b.rate - a.rate);

    // 3) 对局：按街失误
    const streetStat = Object.create(null);
    all.filter(r => r.type === 'game').forEach(r =>
      items(r.details).filter(Boolean).forEach(h =>
        items(h.reviews).filter(Boolean).forEach(rv => {
          const k = rv.action ? rv.action.street : null;
          if (!k || !['good','mixed','bad'].includes(rv.grade)) return;
          streetStat[k] = streetStat[k] || { n: 0, bad: 0 };
          streetStat[k].n++;
          if (rv.grade === 'bad') streetStat[k].bad++;
          else if (rv.grade === 'mixed') streetStat[k].bad += 0.5;
        })));
    const streetRows = ['preflop', 'flop', 'turn', 'river']
      .filter(k => streetStat[k])
      .map(k => ({ label: STREET_CN[k], ...streetStat[k], rate: streetStat[k].n ? streetStat[k].bad / streetStat[k].n : 0 }));

    // 4) 听牌特训：按题型正确率
    const drawStat = Object.create(null);
    all.filter(r => r.type === 'draw').forEach(r =>
      items(r.details).filter(Boolean).forEach(d => {
        if (typeof d.ok !== 'boolean') return;
        const k = { outs: '数补牌', rule: '算胜率', odds: '赔率决策' }[d.type] || d.type;
        drawStat[k] = drawStat[k] || { n: 0, bad: 0 };
        drawStat[k].n++;
        if (!d.ok) drawStat[k].bad++;
      }));
    const drawRows = Object.entries(drawStat)
      .map(([k, v]) => ({ label: k, ...v, rate: v.n ? v.bad / v.n : 0 }))
      .sort((a, b) => b.rate - a.rate);

    // 5) 范围测验：按情境错误率（得分 <80 记一次）
    const rangeStat = Object.create(null);
    all.filter(r => r.type === 'range').forEach(r =>
      items(r.details).filter(Boolean).forEach(d => {
        if (!Number.isFinite(d.score)) return;
        const k = `${POS_CN[d.posKey] || d.posKey} · ${RANGE_ACT_CN[d.actionKey] || d.actionKey}`;
        rangeStat[k] = rangeStat[k] || { n: 0, bad: 0 };
        rangeStat[k].n++;
        if (d.score < 80) rangeStat[k].bad++;
      }));
    const rangeRows = Object.entries(rangeStat)
      .map(([k, v]) => ({ label: k, ...v, rate: v.n ? v.bad / v.n : 0 }))
      .sort((a, b) => b.rate - a.rate);

    // 6) 场景特训：按类别错误率
    const drillStat = Object.create(null);
    all.filter(r => r.type === 'drill').forEach(r =>
      items(r.details).filter(Boolean).forEach(d => {
        if (typeof d.ok !== 'boolean') return;
        const k = DRILL_CAT_CN[d.cat] || d.cat;
        drillStat[k] = drillStat[k] || { n: 0, bad: 0 };
        drillStat[k].n++;
        if (!d.ok) drillStat[k].bad++;
      }));
    const drillRows = Object.entries(drillStat)
      .map(([k, v]) => ({ label: k, ...v, rate: v.n ? v.bad / v.n : 0 }))
      .sort((a, b) => b.rate - a.rate);

    return `
      <div class="panel h-chart">
        <div class="h-tools"><h2>训练诊断</h2><button class="btn" id="h-filter-link">返回筛选 ↑</button></div>
        <p class="sub">按上方筛选统计，含借助提示的作答。题库和范围低于 80 分计一次失误，听牌和场景沿用当时的判断。实战按街统计，部分合理计半次。</p>
        <p class="sub h-means">${Object.entries(TYPE_CN).map(([type,label])=>{
          const sub = seq.filter(r=>r.type===type);
          if (!sub.length) return '';
          const avg = Math.round(sub.reduce((sum,r)=>sum + recordScore(r),0)/sub.length);
          return `<span>${label} ${sub.length} 组 · 均分 ${avg}</span>`;
        }).filter(Boolean).join('')}</p>
        ${trend}
        <div class="diag-grid">
          ${catRows.length ? `<div class="diag-box"><h3>题库 · 按主题错误率</h3>${barRows(catRows)}</div>` : ''}
          ${streetRows.length ? `<div class="diag-box"><h3>对局 · 按街失误率</h3>${barRows(streetRows)}</div>` : ''}
          ${drawRows.length ? `<div class="diag-box"><h3>听牌 · 按题型错误率</h3>${barRows(drawRows)}</div>` : ''}
          ${drillRows.length ? `<div class="diag-box"><h3>场景 · 按类别错误率</h3>${barRows(drillRows)}</div>` : ''}
          ${rangeRows.length ? `<div class="diag-box"><h3>范围 · 按情境错误率</h3>${barRows(rangeRows)}</div>` : ''}
        </div>
      </div>`;
  }

  function barRows(rows) {
    return rows.map(r => `
      <div class="bar-row">
        <span class="bar-label">${esc(r.label)}</span>
        <span class="bar-track"><span class="bar-fill ${r.rate >= 0.4 ? 'high' : r.rate >= 0.2 ? 'mid' : ''}" style="width:${Math.round(r.rate * 100)}%"></span></span>
        <span class="bar-num">${Math.round(r.rate * 100)}%（${r.n} 次）</span>
      </div>`).join('');
  }

  function renderTrend(seq) {
    // 最近 20 条成绩折线
    const pts = seq.slice(-20).map(r => ({score:recordScore(r),type:r.type}));
    if (!pts.length) return '';
    // 坐标随容器缩放，刻度和圆点的像素尺寸固定，窄屏也能辨认。
    const x = i => (pts.length === 1 ? 54 : 11 + 85 * i / (pts.length - 1)) + '%';
    const y = v => 90 - Math.max(0,Math.min(v,100)) * .8 + '%';
    const colorOf = t => t === 'quiz' ? '#175cd3' : t === 'game' ? '#0e7a46' : t === 'range' ? '#7c3aed' : t === 'drill' ? '#d97706' : '#b54708';
    return `
      <div class="trend-wrap">
        <h3 style="font-size:14px;margin-bottom:6px">最近 ${pts.length} 次训练成绩走势</h3>
        <svg class="trend-svg" role="img" aria-label="从早到晚，${pts.map(p=>esc(TYPE_CN[p.type])+' '+p.score+' 分').join('，')}">
          ${[80,55].map(n=>`<line x1="11%" y1="${y(n)}" x2="96%" y2="${y(n)}" stroke="#d6ddee" stroke-dasharray="4 4"/>
            <text x="4" y="${y(n)}" dy="4" font-size="12" fill="var(--text-dim)">${n}</text>`).join('')}
          ${pts.slice(1).map((p,i)=>`<line x1="${x(i)}" y1="${y(pts[i].score)}" x2="${x(i+1)}" y2="${y(p.score)}"
            stroke="#8794af" stroke-width="2"/>`).join('')}
          ${pts.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p.score)}" r="4" fill="${colorOf(p.type)}"><title>${esc(TYPE_CN[p.type])} ${p.score} 分</title></circle>`).join('')}
        </svg>
        <div class="trend-legend">
          <span><i style="background:#175cd3"></i>题库</span>
          <span><i style="background:#0e7a46"></i>对局</span>
          <span><i style="background:#b54708"></i>听牌</span>
          <span><i style="background:#d97706"></i>场景</span>
          <span><i style="background:#7c3aed"></i>范围</span>
        </div>
      </div>`;
  }

  function jump(node) {
    if (!node) return;
    node.focus({preventScroll:true});
    node.scrollIntoView({block:'start'});
  }

  function render({favorites=false,ref} = {}) {
    const records = Store.loadAll();
    const panel = $('#history-panel');
    panel.onclick = null;
    if (favorites) return showFavorites(panel,records);
    panel.innerHTML = `
      <div class="h-intro"><div class="h-width">
        <h1>最近能独立做出哪些判断？</h1>
        <p>按最近练过的题型看实际表现。限时、提示和超时分开记录，旧档只在历史中展示。</p>
        <div class="h-tools">
          <select id="h-days" aria-label="能力观察时间范围">
            <option value="30">近 30 天的练习</option><option value="7">近 7 天的练习</option><option value="all">全部已存练习</option>
          </select>
          <button class="gold-link" id="h-all">查看全部训练记录 ↓</button>
        </div>
      </div></div>
      <section class="h-width h-observations" aria-label="能力观察">
        <div class="h-columns" aria-hidden="true"><span>能力</span><span>最近练习</span><span>判断依据</span><span>可选练习</span></div>
        <div id="h-observed" aria-live="polite"></div>
        <p class="h-help">只统计已保存的练习，重复作答分别计次。实战请在具体决定下查看点评。</p>
      </section>
      <section class="h-width h-records">
        <div class="h-tools"><h2 tabindex="-1" id="h-heading">历史记录 · ${records.length} 条</h2>
          <button class="gold-link" id="h-stats-link">查看训练诊断 ↓</button></div>
        <p class="h-help">本机保留最近 500 条。复练完成后会另存一组，实战重答不计分。</p>
        <div class="filters">
          <label class="filter-group">类型<select id="h-type"><option value="all">全部类型</option>
            ${Object.entries(TYPE_CN).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="filter-group">时间范围<select id="h-range">
            ${Object.entries(RANGE).map(([k,v])=>`<option value="${k}">${v.label}</option>`).join('')}</select></label>
          <label class="filter-group">计时方式<select id="h-mode">
            <option value="all">全部方式</option><option value="on">限时</option><option value="off">不限时</option><option value="unknown">未记录</option>
          </select></label>
          <button class="btn danger" id="h-clear">清空全部记录</button>
        </div>
        <div id="h-list"></div>
        <div id="h-stats" tabindex="-1"></div>
      </section>`;
    const observe = () => Observations.render($('#h-observed'),records,$('#h-days').value,locate);
    $('#h-days').onchange = observe;
    $('#h-all').onclick = () => { resetFilters(); renderList(); jump($('#h-heading')); };
    $('#h-stats-link').onclick = () => jump($('#h-stats'));
    for (const id of ['#h-type','#h-range','#h-mode']) $(id).addEventListener('change',()=>{
      openId = null;
      renderList();
    });
    $('#h-clear').addEventListener('click', () => {
      if (!confirm('清空本浏览器下的所有训练记录、备份和收藏？未完成的练习与偏好会保留。此操作不可恢复。')) return;
      if (Store.clear()) Evidence.clearFavorites();
      openId = null;
      render();
    });
    observe();
    renderList();
    if (ref) locate(ref);
  }

  function resetFilters() {
    for (const id of ['#h-type','#h-range','#h-mode']) $(id).value = 'all';
  }

  function findRef(records,ref) {
    if (!ref.sessionId) return null;
    const record = records.find(r=>session(r) === ref.sessionId);
    const d = record?.details?.[ref.index];
    if (!d || !Number.isSafeInteger(ref.index) || ref.index < 0) return null;
    if (ref.decision != null && (record.type !== 'game' || !Number.isSafeInteger(ref.decision)
      || ref.decision < 0 || !d.reviews?.[ref.decision])) return null;
    return record;
  }

  function locate(ref) {
    const record = findRef(Store.loadAll(),ref);
    if (!record) return Store.warn('找不到这条记录或对应决定，可能已过期。');
    resetFilters();
    openId = record.id;
    renderList();
    const selector = `#h-list [data-item="${ref.index}"]` +
      (ref.decision == null ? '' : ` [data-coach-row="${ref.decision}"]`);
    const target = $(selector);
    if (!target) return Store.warn('这条记录无法定位到指定的决定。');
    target.tabIndex = -1;
    target.classList.add('h-target');
    // App 在切换视图后会复位页面滚动位置。
    requestAnimationFrame(()=>{ if (target.isConnected) jump(target); });
  }

  function renderList() {
    const type = $('#h-type').value;
    const range = RANGE[$('#h-range').value] || RANGE.all;
    const mode = $('#h-mode').value;
    const filter = {};
    if (type !== 'all') filter.type = type;
    if (range.days !== null) {
      const now = new Date();
      filter.from = range.days === 0
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
        : Date.now() - range.days * 864e5;
    }
    const records = Store.query(filter).filter(r =>
      (!filter.from || Number.isFinite(r.ts)) &&
      (!mode || mode === 'all' || mode === (r.timed === true ? 'on' : r.timed === false ? 'off' : 'unknown')));
    const list = $('#h-list');
    $('#h-heading').textContent = '历史记录 · ' + records.length + ' 条';
    $('#h-stats-link').hidden = !records.length;
    $('#h-stats').innerHTML = renderStats(records);
    if (records.length) $('#h-filter-link').onclick = () => jump($('#h-heading'));
    if (!records.length) {
      list.innerHTML = '<div class="empty">暂无符合条件的记录。完成一组练习或查看实战总结后，记录会出现在这里。</div>';
      return;
    }
    list.innerHTML = records.map(r => {
      const score = recordScore(r);
      const game = r.type === 'game';
      const summary = game
        ? `${r.hands} 手 · 总盈亏 ${r.totalDelta >= 0 ? '+' : ''}${r.totalDelta} BB · 优秀 ${r.goodActions} / 失误 ${r.badActions}`
        : `${r.count} ${r.variant ? '手' : '题'} · ${r.type === 'draw' ? '答对' : '优秀'} ${r.good}/${r.count}`;
      const mode = r.timed === true ? '限时' : r.timed === false ? '不限时' : '计时未知';
      const open = openId === r.id;
      return `<div class="record" data-id="${esc(r.id)}">
          <button class="r-top" aria-expanded="${open}">
            <span class="tag">${esc(TYPE_CN[r.type])}</span>
            <b>${esc(r.title)}</b>
            <span class="score-pill ${scoreCls(score)}">${score == null ? '—' : esc(score) + ' 分'}</span>
            <span class="r-time">${fmtTime(r.ts)}</span>
          </button>
          <div class="r-summary">${r.v !== 2 ? '旧档 · ' : ''}${mode} · ${esc(summary)}</div>
          ${open ? renderDetail(r) : ''}
        </div>`;
    }).join('');
    document.querySelectorAll('.record').forEach((el,i) => {
      el.addEventListener('click', ev => {
        if (ev.target.closest('.detail-body, .lib-link')) return;
        openId = openId === el.dataset.id ? null : el.dataset.id;
        renderList();
        const button = document.querySelectorAll('#h-list .r-top')[i];
        if (button) jump(button);
      });
    });
    const opened = records.find(r => r.id === openId);
    window.Coaching.bind($('#history-panel'),opened?.type === 'game' ? opened.details || [] : [],
      {returnView:'history',returnLabel:'历史复盘'});
    if (opened) bindDetail(opened);
  }

  function bindDetail(r) {
    document.querySelectorAll('#h-list .lib-link[data-lib]').forEach(btn =>
      btn.onclick = () => window.Library.open(CAT_TO_LIB[btn.dataset.lib] || btn.dataset.lib,
        { returnView:'history', returnLabel:'历史复盘' }));
    if (r.type === 'game') {
      const rows = Evidence.read(r);
      document.querySelectorAll('#h-list [data-coach-row]').forEach(el=>{
        const row = rows.find(x=>x.ref?.index === Number(el.dataset.coachHand) &&
          x.ref.decision === Number(el.dataset.coachRow));
        if (!row) return;
        el.insertAdjacentHTML('beforeend',`<div class="h-actions"><span>${statusText(row)}</span>
          ${favoriteButton(row.ref)}</div>`);
      });
    }
    document.querySelectorAll('#h-list [data-save]').forEach(btn=>btn.onclick = () => {
      const ref = {sessionId:session(r),index:Number(btn.dataset.save),
        decision:btn.dataset.decision === '' ? null : Number(btn.dataset.decision)};
      const on = btn.getAttribute('aria-pressed') !== 'true';
      if (Evidence.setFavorite(ref,on)) {
        btn.setAttribute('aria-pressed',String(on));
        btn.textContent = on ? '已收藏' : '收藏';
      }
    });
    document.querySelectorAll('#h-list [data-replay]').forEach(btn=>btn.onclick = () => replay(r,r.details[btn.dataset.replay]));
  }

  function favoriteButton(ref) {
    if (!ref) return '';
    const on = Evidence.isFavorite(ref);
    return `<button class="btn" data-save="${ref.index}" data-decision="${ref.decision ?? ''}" aria-pressed="${on}">${on ? '已收藏' : '收藏'}</button>`;
  }

  function replayView(r,d) {
    if (r.type === 'quiz' && window.QuizData?.QUESTIONS.some(q=>q.id === d.qid)) return 'quiz';
    if (r.type === 'draw' && items(d.hole).length === 2 && [3,4].includes(items(d.board).length) &&
        items(d.values).length && (d.type !== 'odds' || (d.pot > 0 && d.bet > 0))) return 'draws';
    if (r.type === 'drill' && d.id) {
      const contrast = d.cat === 'contrast';
      if ((contrast ? window.Contrast : window.Drill)?.question(d.id)) return contrast ? 'contrast' : 'drill';
    }
    if (r.type === 'range') {
      const {posKey:p,actionKey:a} = d;
      if (p === 'UTG' && ['call','3bet'].includes(a) || p === 'BB' && ['open','call3bet'].includes(a)) return;
      if (window.RangeCore.POSITIONS.includes(p) && Object.hasOwn(RANGE_ACT_CN,a) && window.RangeCore.lookupRange(p,a)) return 'range';
    }
  }

  function replay(r,d) {
    const view = replayView(r,d);
    if (view) window.App.switchView(view,{mode:'quiz',replay:d});
  }

  function replayButton(r,d,i) {
    if (!replayView(r,d)) return '<span>原题资料不足或情境已失效，无法复练。</span>';
    return `<button class="btn primary" data-replay="${i}">${r.v === 2 ? '重新练习' : '练当前版本'}</button>`;
  }

  function statusText(row) {
    const state = Observations.status(row);
    const parts = [state === '信息不全' ? '独立作答情况未知' : state];
    if (row.hintUsed && state !== '用过提示') parts.push('用过提示');
    if (row.elapsedMs != null) parts.push(row.elapsedMs < 100 ? '不足 0.1 秒' : (row.elapsedMs / 1000).toFixed(1) + ' 秒');
    return parts.join(' · ');
  }

  function describe(r,d) {
    if (r.type === 'range') return `${esc(d.posKey)} · ${esc(RANGE_ACT_CN[d.actionKey] || d.actionKey)}`;
    if (r.type === 'draw') return `${esc({outs:'数补牌',rule:'算胜率',odds:'赔率决策'}[d.type] || d.type)} · ${esc(STREET_CN[d.street] || '街道未知')}`;
    if (r.type === 'quiz') return `${esc(d.category)} · ${esc(d.title)}${[1,2,3].includes(d.difficulty) ? ' · ' + '★'.repeat(d.difficulty) : ''}`;
    if (d.cat === 'contrast') return esc(d.title);
    return `${esc(DRILL_CAT_CN[d.cat] || d.cat)} · ${esc(d.title)}`;
  }

  function cardGroup(cards) {
    return items(cards).filter(c=>typeof c === 'string' && /^[2-9TJQKA][shdc]$/.test(c)).map(c=>{
      const {text,color} = window.PokerCore.cardDisplay(c);
      return `<b class="h-card ${color}" aria-label="${text}">${text[0]}<br>${text[1]}</b>`;
    }).join('');
  }

  function answer(r,d) {
    if (r.type === 'range') {
      const pct = n => Number.isFinite(n) ? n+'%' : '未知';
      const diff = (k,title) => Array.isArray(d[k]) ? `<p>${title} · ${esc(d[k].join('、') || '无')}</p>` : '';
      return `<p>精确率 ${pct(d.precision)} · 召回率 ${pct(d.recall)}</p>
        ${diff('extra','多选')}${diff('miss','漏选')}`;
    }
    const chosen = d.timedOut ? '超时未作答' : d.answered === false ? '未作答' :
      d.chosenLabel || ACT_CN[d.chosen] || d.chosen;
    const best = d.bestLabel || ACT_CN[d.best] || d.best;
    return `
      ${d.hole || d.board ? `<div class="h-cards"><span>${cardGroup(d.hole)}</span><span>${cardGroup(d.board)}</span></div>` : ''}
      ${d.opponent ? `<p>对手 · ${esc(d.opponent)}</p>` : ''}
      ${Number.isFinite(d.pot) ? `<p>${d.bet ? '原' : ''}底池 ${esc(d.pot)} BB${d.bet ? ' · 对手下注 ' + esc(d.bet) + ' BB' : ''}</p>` : ''}
      ${chosen || best ? `<p class="h-comparison"><span>你的选择　<b>${esc(chosen || '未记录')}</b></span><span>题目建议　<b>${esc(best || '未记录')}</b></span></p>` : ''}
      ${d.theory ? `<p class="r-theory">${esc(d.theory)}</p>` : ''}`;
  }

  function renderDetail(r) {
    if (r.type === 'game') return `<div class="detail-body">
      ${items(r.details).map((h,i) => !h ? '' : `
        <div class="q-card coaching-reading history-coaching" data-item="${i}">
          <div class="q-head">
            <span class="badge cat">第 ${esc(h.handNo)} 手 · ${esc(h.heroHand)}</span>
            ${h.aiHand ? `<span class="badge d2">AI：${esc(h.aiHand)}${h.aiMade ? ' · ' + esc(h.aiMade) : ''}</span>` : ''}
            <span>${esc(h.result)}（${h.heroDelta >= 0 ? '+' : ''}${esc(h.heroDelta)} BB）</span>
            <span class="q-status">${esc(h.score)} 分</span>
          </div>
          ${window.Coaching.renderHand(h.reviews,i)}
          <details><summary>完整行动日志</summary><div class="log-box">
            ${items(h.handLog).map(l => `<div>${esc(l)}</div>`).join('')}</div></details>
        </div>`).join('')}</div>`;
    return `<div class="detail-body">${Evidence.read(r).map(row=>{
      const {detail:d,ref} = row;
      if (!ref) return '';
      const verdict = d.ok == null || d.timedOut ? '' : r.type === 'draw' ? (d.ok ? '正确' : '错误') :
        (d.ok ? '符合题目建议' : '与题目建议不同');
      const chapter = CAT_TO_LIB[d.catKey] || d.catKey;
      return `<article class="review-item h-response" data-item="${ref.index}">
        <h3>第 ${ref.index+1} ${d.cat === 'contrast' ? '手' : '题'} · ${describe(r,d)}</h3>
        <div class="h-meta">${statusText(row)} · ${esc(d.score)} 分${d.bonus ? '（含速度奖励 +' + esc(d.bonus) + '）' : ''} ${verdict}</div>
        ${answer(r,d)}
        <div class="h-actions">${replayButton(r,d,ref.index)}${favoriteButton(ref)}
        ${Object.hasOwn(LIB_LABEL,chapter) ? `<button class="btn lib-link" data-lib="${esc(chapter)}">去读章节</button>` : ''}</div>
      </article>`;
    }).join('')}</div>`;
  }

  function showFavorites(panel,records) {
    const refs = Evidence.favorites();
    const entries = refs.map(ref=>({ref,record:findRef(records,ref)}));
    panel.innerHTML = `<section class="h-width h-favorites">
      <div class="h-tools"><h1>我的收藏</h1><button class="gold-link" id="h-return">返回复盘 →</button></div>
      <p class="h-help">${refs.length ? '收藏只保存原记录的位置。原记录过期后，收藏仍可移除。' :
        '还没有收藏。在练习解析、实战或历史记录里，收藏想再想一次的决定。'}</p>
      ${entries.map(({ref,record:r},i)=>{
        const d = r?.details[ref.index];
        const game = r?.type === 'game';
        const title = !r ? '原记录已过期或无法定位' : game ?
          '第 ' + (ref.index+1) + ' 手' + (ref.decision == null ? '' : ' · 第 ' + (ref.decision+1) + ' 个决定 · ' +
            esc(STREET_CN[d.reviews?.[ref.decision]?.action?.street] || '街道未知')) :
          '第 ' + (ref.index+1) + (d.cat === 'contrast' ? ' 手 · ' : ' 题 · ') + describe(r,d);
        const blind = game && d.reviews?.[ref.decision]?.level && Evidence.context(r,ref);
        return `<article class="h-fav">
          <div><h3>${title}</h3>${r ? `<p>${fmtTime(r.ts)} · ${esc(r.title)}</p>` : ''}</div>
          <div class="h-actions">
            ${!r ? '' : game ? (blind ? `<button class="btn primary" data-blind="${i}">先自己重答</button>` :
              '<span>缺少行动前快照或点评依据</span>') : replayButton(r,d,i)}
            ${r ? `<button class="btn" data-locate="${i}">查看原记录</button>` : ''}
            <button class="gold-link" data-remove="${i}">取消收藏</button>
          </div></article>`;
      }).join('')}</section>`;
    $('#h-return').onclick = () => window.App.switchView('history');
    document.querySelectorAll('#history-panel [data-remove]').forEach(btn=>btn.onclick = () => {
      if (Evidence.setFavorite(refs[btn.dataset.remove],false)) showFavorites(panel,records);
    });
    document.querySelectorAll('#history-panel [data-locate]').forEach(btn=>btn.onclick = () =>
      window.App.switchView('history',{ref:refs[btn.dataset.locate]}));
    document.querySelectorAll('#history-panel [data-replay]').forEach(btn=>btn.onclick = () => {
      const {record,ref} = entries[btn.dataset.replay];
      replay(record,record.details[ref.index]);
    });
    document.querySelectorAll('#history-panel [data-blind]').forEach(btn=>btn.onclick = ev => {
      ev.stopPropagation();
      const {record,ref} = entries[btn.dataset.blind];
      if (!window.Coaching.openFavorite(panel,record,ref,btn)) Store.warn('当前记录无法重建这次决定。');
    });
  }

  window.History = { render };
})();
