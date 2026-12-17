/* =========================================================
 * quiz.js — 题库训练模块
 * 流程：选题（难度/分类/题数）→ 逐题作答 → 评分+解析 → 结算存档
 * ========================================================= */
(function () {
  'use strict';

  const { CATEGORIES, QUESTIONS } = window.QuizData;
  const DIFF_NAME = { 1: '入门', 2: '进阶', 3: '高阶' };
  // 新分类 → 知识库章节映射（multiway/postflop/range 无独立章节，映射到最相关章节）
  const CAT_TO_LIB = { multiway: 'gto', postflop: 'gto', range: 'gto', '3bet': 'sizing' };
  const catToLib = c => CAT_TO_LIB[c] || c;

  const $ = sel => document.querySelector(sel);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- 首页 ---------- */
  // 每题的历史最好成绩：{ qid: bestScore }
  function bestScores() {
    const best = Object.create(null);
    window.Store.query({ type: 'quiz' }).forEach(r =>
      (r.details || []).forEach(d => {
        if (!d || !QUESTIONS.some(q => q.id === d.qid)) return;
        best[d.qid] = Math.max(best[d.qid] || 0, d.score || 0);
      }));
    return best;
  }

  function renderHome(options) {
    if (flow.restore(options)) return;
    const best = bestScores();
    const mastered = Object.values(best).filter(s => s >= 80).length;
    const wrong = Object.values(best).filter(s => s < 80).length;

    const catOptions = ['<option value="all">全部主题</option>']
      .concat(Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}">${v}</option>`)).join('');

    $('#quiz-home').innerHTML = `
      <div class="panel">
        <h2>策略题库训练</h2>
        <p class="sub">覆盖起手牌、位置、下注尺度、GTO 基础、剥削打法、多人底池、翻牌后多街、范围阅读、3Bet/4Bet 底池九大主题，按难度循序渐进。提交后立即获得评分与理论解析。</p>
        <div class="quiz-stats">
          <span class="stat-chip">题库共 ${QUESTIONS.length} 题</span>
          <span class="stat-chip">历史最佳达到 80 分 ${mastered} 题</span>
          ${wrong ? `<span class="stat-chip" style="background:#fff1f0;color:var(--red)">待巩固 ${wrong} 题</span>` : ''}
          ${Practice.stats('quiz')}
        </div>
        <div class="filters">
          <div class="filter-group">
            <label>主题分类</label>
            <select id="quiz-cat">${catOptions}</select>
          </div>
          <div class="filter-group">
            <label>难度</label>
            <select id="quiz-diff">
              <option value="all">由浅入深（全部）</option>
              <option value="1">入门</option>
              <option value="2">进阶</option>
              <option value="3">高阶</option>
            </select>
          </div>
          <div class="filter-group">
            <label>题目范围</label>
            <select id="quiz-scope">
              <option value="all">全部题目</option>
              <option value="unmastered">只练未掌握（&lt;80 分或未作答）</option>
              <option value="wrong">只练错题（作答过但 &lt;80 分）</option>
            </select>
          </div>
          <div class="filter-group">
            <label>本次题数</label>
            <select id="quiz-count">
              <option value="3">3 题</option>
              <option value="5">5 题</option>
              <option value="10" selected>10 题</option>
              <option value="0">全部</option>
            </select>
          </div>
          ${Practice.timing('quiz', '每题 30 秒')}
          <button class="btn primary" id="quiz-start">开始训练</button>
        </div>
      </div>
      <div class="panel">
        <h2>题目预览</h2>
        <p class="sub">按历史最高分筛选错题。同难度题目随机抽取，每题选项顺序打乱。</p>
        <div id="quiz-preview"></div>
      </div>`;

    renderPreview();
    $('#quiz-cat').addEventListener('change', renderPreview);
    $('#quiz-diff').addEventListener('change', renderPreview);
    $('#quiz-scope').addEventListener('change', renderPreview);
    $('#quiz-start').addEventListener('click', startSession);
  }

  function poolByFilters() {
    const cat = $('#quiz-cat').value;
    const diff = $('#quiz-diff').value;
    const scope = $('#quiz-scope').value;
    const best = bestScores();
    return QUESTIONS.filter(q => {
      if (cat !== 'all' && q.category !== cat) return false;
      if (diff !== 'all' && q.difficulty !== Number(diff)) return false;
      const b = best[q.id];
      if (scope === 'unmastered' && b !== undefined && b >= 80) return false;
      if (scope === 'wrong' && (b === undefined || b >= 80)) return false;
      return true;
    });
  }

  function pickQuestions() {
    let pool = poolByFilters();
    // 由浅入深：先难度升序，同难度内随机
    pool = PokerCore.shuffle(pool).sort((a, b) => a.difficulty - b.difficulty);
    const count = Number($('#quiz-count').value);
    return count > 0 ? pool.slice(0, count) : pool;
  }

  function renderPreview() {
    const pool = poolByFilters();
    const best = bestScores();

    $('#quiz-preview').innerHTML = pool.length
      ? pool.map(q => {
        const b = best[q.id];
        const status = b === undefined ? '' : b >= 80 ? '✓ 已掌握' : '✗ 待巩固';
        const cls = b === undefined ? '' : b >= 80 ? 'done' : 'wrong';
        return `
        <div class="q-card">
          <div class="q-head">
            <span class="badge cat">${CATEGORIES[q.category]}</span>
            <span class="badge d${q.difficulty}">${DIFF_NAME[q.difficulty]}</span>
            <span class="q-title">${esc(q.title)}</span>
            <span class="q-status ${cls}">${status}</span>
          </div>
          <div class="q-scenario">${esc(q.scenario.villainAction)}</div>
        </div>`;
      }).join('')
      : '<div class="empty">该筛选条件下暂无题目</div>';
  }

  const hints = {
    starting: '比较你和对手可能拿到的高牌。即使击中一对，你的踢脚够好吗？',
    position: '看你身后还有几人，以及翻牌后谁先行动。',
    sizing: '先确定下注目标。更弱的牌会跟多少？更强的牌可能弃掉吗？',
    gto: '把价值牌和诈唬分开，比较继续投入的代价和可赢底池。',
    exploit: '对手哪种行动偏多？这种倾向会改变他的跟注或弃牌范围吗？',
    multiway: '有几个人可能继续跟注？多一个对手会怎样改变你的领先机会？',
    postflop: '比较上一街和当前牌面。哪些听牌成了？原本愿意跟注的弱牌还在吗？',
    range: '从翻牌前开始缩小对手范围，留意哪些强牌或弱牌符合整条行动线。',
    '3bet': '谁先加注，谁再加注？比较剩余筹码和继续投入后形成的底池。'
  };
  const suits = { '♠':'s', '♥':'h', '♦':'d', '♣':'c' };
  function cards(text) {
    return Array.from(text.matchAll(/([2-9TJQKA])([♠♥♦♣])/g), ([, rank, suit]) => rank + suits[suit]);
  }

  function question(id) {
    const q = QUESTIONS.find(item => item.id === id);
    if (!q) return null;
    const { scenario: s, category, title, difficulty, theory } = q;
    const hole = cards(s.heroHand), board = cards(s.board);
    return {
      title, topic: CATEGORIES[category] + ' · ' + DIFF_NAME[difficulty],
      table: { hole, board, street: ['翻牌前', '', '', '翻牌圈', '转牌圈', '河牌圈'][board.length] },
      facts: [s.position + ' · ' + s.stackDepth, s.potInfo, s.villainAction, s.extra],
      options: q.options, focus: theory.name, theory: theory.points, hint: hints[category], lib: catToLib(category),
      detail: { qid:id, title, category:CATEGORIES[category], catKey:category, difficulty, theory:theory.name, hole, board },
      selection: (chosen, best) => ({ chosen:chosen?.key ?? null, best:best.key })
    };
  }

  function startSession() {
    const keys = pickQuestions().map(q => q.id);
    if (!keys.length) { alert('该条件下没有题目，请调整筛选。'); return; }
    flow.start(keys, { timed: $('#quiz-timed').value === 'on' });
  }
  const flow = Practice.create({
    view:'quiz', type:'quiz', name:'题库训练', key:d => d.qid, question,
    repeat: (keys, timed) => $('#quiz-count') ? startSession() : flow.start(keys, { timed })
  });
  window.Quiz = { renderHome, pause:flow.pause, resume:flow.resume };
})();
