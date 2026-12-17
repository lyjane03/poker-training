/* 嵌入式教练。默认只展示本地练法；自述和建议只在当前面板保留。 */
(function () {
  'use strict';
  const { MentorCore:Core, TableView, Store } = window;
  const { groups, targets } = Core;
  const variants = Object.keys(groups);
  const next = v => variants[(variants.indexOf(v)+1) % variants.length];
  const start = variant => variants.includes(variant) ? App.switchView('contrast',{ variant }) : App.switchView(variant,{mode:'quiz'});
  const esc = s => String(s ?? '').replace(/[&<>"']/g,
    c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  const active = node => node.isConnected && !!node.closest('.view.active');
  const online = Core.online;
  const coach = online ? 'GPT-6.3 Astra · medium' : '本机教练';
  const unavailable = '本机中文模型不可用。使用账号教练请打开「德扑训练室」应用。';
  const failed = online ? 'GPT 解读未完成或无法核实。请检查网络，你仍可继续本地练习。' : '本机解读未完成或无法核实，已保留原练习。';
  const errors = { missing:'未找到 ChatGPT 桌面端。你可以继续离线练习。', busy:'正在解读另一项练习，请稍后重试。', login:'请重新登录 ChatGPT 账号后重试。',
    limit:'本次请求达到使用限制，请稍后重试。可继续本地练习。' };
  const label = (fact) => [
    fact.timed == null ? '计时未知' : fact.timed ? '限时' : '学习',
    fact.timedOut ? '超时' : fact.answered === false ? '未作答' : fact.answered == null ? '作答未知' :
      fact.hintUsed == null ? '提示未知' : fact.hintUsed ? '用过提示' : fact.timedOut !== false ? '超时未知' : fact.timed == null ? '未用提示' : '独立完成'
  ].join(' · ');
  function answer(fact) {
    if (fact.timedOut || !fact.answered) return '';
    return esc(fact.choice) + (fact.percent ? ' · 约 ' + fact.percent + '% 底池' : '');
  }

  function evidence(rows) {
    return rows.map(({ fact, ref, ts },i) => {
      const date = new Date(ts);
      const time = date.getMonth()+1 + '月' + date.getDate() + '日';
      const hand = fact.hole ? [fact.hole,fact.board].map(c => c.length ?
        '<span class="mn-cards">' + c.map(TableView.card).join('') + '</span>' : '').join('') : '';
      const action = answer(fact);
      return `<button class="mn-row" data-evidence="${i}">
        <span>${esc(fact.topic)}<small>${time} · 第 ${ref.index+1} ${fact.pot ? '手' : '题'}</small></span>
        <span class="mn-hand">${hand}</span>
        <span>${action}<small>${label(fact)}</small></span>
        <span aria-label="查看记录">›</span></button>`;
    }).join('');
  }

  function bindEvidence(node, rows) {
    node.querySelectorAll('[data-evidence]').forEach(button => {
      button.onclick = () => App.switchView('history',{ ref:rows[Number(button.dataset.evidence)].ref });
    });
  }

  // 展开面板不请求推理。授权仅限本次按钮操作。
  function ask(node, rows, scope, onResult, thought, variant) {
    const slot = node.querySelector('.mn-model');
    if (!rows.length || !slot) return;
    slot.innerHTML = '<small role="status"></small>';
    const status = slot.firstChild;
    Core.available().then(ok => {
      if (!status.isConnected) return;
      if (!ok) { status.textContent = unavailable; return; }
      status.textContent = scope === 'review' ? '仅在本机使用当前行动前的公开信息和你的手牌。' :
        '仅在本机使用' + (scope === 'explain' ? '本题与' : '') + '这里的练习信息' + (thought ? '和这次自述' : '') + '。';
      if (online) {
        const info = scope === 'review' ? '你的底牌和行动前的公开信息' :
          (scope === 'explain' ? '本题及' : '') + '所列练习摘录' + (thought ? '和本次想法' : '');
        status.textContent = coach + '。点击后将' + info + '发送给 OpenAI，使用 ChatGPT 账号的 Codex 额度。';
      }
      const run = document.createElement('button');
      run.className = 'gold-link mn-ask';
      run.textContent = scope === 'home' ? thought ? '按我的想法重新建议' : '请本机教练建议' : '请本机教练解读';
      if (online) run.textContent = scope === 'home' ? thought ? '请 GPT 重新建议' : '请 GPT 建议' : '请 GPT 解读';
      slot.append(run);
      run.onclick = async () => {
        if (!active(run) || run.disabled) return;
        run.disabled = true;
        status.textContent = coach + ' 正在解读，可直接继续练习。';
        const result = await Core.suggest(rows,scope,thought,variant);
        if (!active(run)) { run.disabled = false; status.textContent = '已离开原页面，本次解读已取消。'; return; }
        if (!result || result.error) { status.textContent = Object.hasOwn(errors,result?.error) ? errors[result.error] : failed; run.disabled = false; return; }
        onResult(result);
      };
    });
  }

  function interpretation(result, rows) {
    const { ref, fact } = rows[result.index];
    const reason = fact.mode === 'review' ? '行动前' : fact.topic + (fact.percent ? ' · 约 ' + fact.percent + '% 底池' : '');
    return `<strong class="accent">${coach} · ${esc(result.stage)}</strong>
      <p>${esc(result.question)}</p>
      ${ref ? `<button class="mn-source gold-link" data-evidence="${result.index}">依据 · ${esc(reason)} · 第 ${ref.index+1} ${fact.mode === 'contrast' ? '手' : '题'} ›</button>` :
        '<small>依据 · ' + esc(fact.topic) + '</small>'}`;
  }

  function home(node, variant = 'flop') {
    const group = groups[variant];
    node.innerHTML = `<strong class="accent">${online && !Core.desktop ? coach : '本地练习'} · ${group.label}</strong>
      <h1>${group.title}</h1><p>${group.purpose}</p>
      <div class="mn-actions">
        <button class="gold-btn" id="start-contrast">练 3 手</button>
        <button class="gold-link" id="mentor-why">${Core.desktop ? 'AI 教练' : '为什么练这组？'}</button>
        <button class="gold-link" id="another">换一个</button>
        <button class="gold-link" id="mentor-skip">跳过</button>
      </div>`;
    node.querySelector('#start-contrast').onclick = () => start(variant);
    node.querySelector('#another').onclick = () => {
      home(node,next(variant));
      node.querySelector('#another').focus({preventScroll:true});
    };
    node.querySelector('#mentor-why').onclick = () => details(node,variant);
    node.querySelector('#mentor-skip').onclick = () => {
      const daily = node.closest('#daily');
      daily.innerHTML = '<div class="mn-skip"><button class="gold-link">再看对照练习</button></div>';
      daily.querySelector('button').onclick = () => App.switchView('practice');
      document.querySelector('#view-practice .choice-title button').focus();
    };
  }

  function details(node, variant) {
    const daily = node.closest('#daily');
    const rows = Core.recent(Store.loadAll());
    const group = groups[variant];
    daily.innerHTML = `<div class="mn-details">
      <div class="mn-recent">
        <button class="gold-link mn-back">←　回到练习</button>
        <h1>为什么练「${group.label}」？</h1>
        <p>${group.purpose}</p>
        ${rows.length ? `<h3>近 30 天练习摘录</h3><p>每项能力先选最近一次，再补入近期练习。选一条回看。</p>${evidence(rows)}` :
          '<h3>还没有近期可核对的练习</h3><p>可以先试做三手。完成后，再来对照你的选择。早期记录仍可在复盘里查看。</p>'}
      </div>
      <aside class="mn-plan"></aside>
    </div>`;
    const panel = daily.querySelector('.mn-plan');
    daily.querySelector('.mn-back').onclick = () => App.switchView('practice');
    bindEvidence(daily,rows);
    window.scrollTo(0,0);
    let thought = '', result;
    function show() {
      const proposed = result?.variant || variant;
      const changed = proposed !== variant;
      panel.innerHTML = `
        ${thought ? '<strong class="accent">你补充的想法</strong><blockquote>' + esc(thought) + '</blockquote>' : ''}
        ${result ? interpretation(result,rows) : `<strong class="accent">本地练法</strong>
          <h2>这次只换一个条件</h2><p>先说说对手可能拿什么牌，再决定过牌还是下注。练完后，对照三次选择和题目的假设。</p>
          <p>单看行动无法确认你的理由。</p>`}
        <div class="mn-model"></div>
        <div class="mn-note">${thought ? '' : '<button class="gold-link mn-add">＋ 补充我的想法</button>'}</div>
        <div class="mn-pick">
          <h3>${changed ? '可选调整' : '当前练习'} · ${targets[proposed].label}</h3>
          ${changed ? '<p>' + targets[proposed].purpose + '</p>' : ''}
          <div class="mn-actions">
            <button class="gold-btn mn-start">${!variants.includes(proposed) ? '去选题' : changed ? '改练这 3 手' : '练 3 手'}</button>
            ${changed ? '<button class="gold-link mn-keep">保留原练习</button>' : ''}
          </div>
          <div class="mn-actions">${variants.filter(v => v !== proposed && v !== variant).map(v =>
            '<button class="gold-link" data-variant="' + v + '">自选 · ' + groups[v].label + '</button>').join('')}</div>
        </div>`;
      daily.querySelectorAll('.mn-row').forEach((b,i) => b.classList.toggle('mn-cited',i === result?.index));
      bindEvidence(panel,rows);
      panel.querySelector('.mn-start').onclick = () => start(proposed);
      if (changed) panel.querySelector('.mn-keep').onclick = () => start(variant);
      panel.querySelectorAll('[data-variant]').forEach(b => { b.onclick = () => start(b.dataset.variant); });
      if (!result && rows.length) ask(panel,rows,'home',value => { result = value; show(); },thought,variant);
      if (!rows.length) panel.querySelector('.mn-model').textContent = '暂无练习依据，只在本页保留想法，可自行选题。';
      if (thought) return;
      panel.querySelector('.mn-add').onclick = () => {
        panel.querySelector('.mn-model').replaceChildren();
        const note = panel.querySelector('.mn-note');
        note.innerHTML = `<label>你当时怎么想的？
          <textarea rows="3" maxlength="240" placeholder="例如，我觉得他拿小对子也愿意跟大注。"></textarea>
          </label><small>想法不存入训练历史。${online ? '点击请求 GPT 建议时才发送。' : '只在本页保留一次。'}</small>
          <div class="mn-actions"><button class="gold-link mn-confirm" disabled>确认想法</button>
          <button class="gold-link mn-cancel">取消</button></div>`;
        const input = note.querySelector('textarea');
        const confirm = note.querySelector('.mn-confirm');
        input.oninput = () => { confirm.disabled = !input.value.trim(); };
        confirm.onclick = () => { thought = input.value.trim().slice(0,240); result = null; show(); };
        note.querySelector('.mn-cancel').onclick = show;
        input.focus();
      };
    }
    show();
  }

  function inline(node, title, scope, fact, dimension, days, current) {
    node.innerHTML = `<details class="mn-inline"><summary>${Core.desktop ? 'AI 教练 · ' : ''}${title}</summary><div class="mn-body"></div></details>`;
    const drawer = node.firstChild;
    drawer.ontoggle = () => {
      if (!drawer.open || !active(drawer)) return;
      const body = drawer.lastChild;
      const past = scope === 'review' ? [] : Core.recent(Store.loadAll(),dimension,days,Date.now(),current);
      const rows = fact ? [{fact},...past] : past;
      const context = scope === 'review' ?
        `行动前底池 ${fact.pot} BB，${fact.callCost ? '跟注需再付 ' + fact.callCost + ' BB' : '可以过牌'}。只看当时可见的信息。` :
        fact ? `${esc(fact.topic)} · ${label(fact)}<br>${answer(fact)}` :
        `${Core.dimensions[dimension]} · ${past.length ? '以下是本项练习摘录' : '暂缺可核对的近期练习'}`;
      body.innerHTML = `<p>${context}</p>
        <div class="mn-model"></div>
        ${past.length ? '<small>' + (scope === 'explain' ? '近 30 天同项练习摘录' : '点开查看详情') + '</small>' : ''}
        ${past.map(({fact:f,ref},i) => `<button class="mn-entry" data-evidence="${i + (fact ? 1 : 0)}">
          ${esc(f.topic)} · 第 ${ref.index+1} 项 · ${label(f)}<br>${answer(f)} ›</button>`).join('')}`;
      bindEvidence(body,rows);
      ask(body,rows,scope,value => {
        body.querySelector('.mn-model').innerHTML = interpretation(value,rows);
        bindEvidence(body,rows);
      });
    };
  }

  function explain(node,detail,ref) {
    const fact = detail && Core.practice(detail);
    if (fact) inline(node,'看看这次怎么想','explain',fact,fact.dimension,30,ref);
  }
  function review(node,ctx) {
    const fact = Core.decision(ctx);
    if (fact) inline(node,'只看行动前的信息','review',fact);
  }
  function observe(node,dimension) {
    if (Object.hasOwn(Core.dimensions,dimension)) inline(node,'展开练习依据',dimension,null,dimension,node.dataset.days || 30);
  }
  window.Mentor = { home, explain, review, observe };
})();
