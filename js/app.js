/* 离线入口。切工具只切换可见视图，避免重新抽题、计时或关闭解析。 */
(function () {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const tabs = Array.from(document.querySelectorAll('.tab'));
  const back = $('#return-session');
  const modules = {
    quiz: window.Quiz, draws: window.Draws, drill: window.Drill, game: window.Game,
    contrast: window.Contrast, range: window.RangeTrainer, history: window.History,
    library: window.Library, equity: window.Equity
  };
  let current, source, rangeMode, demo = false;

  window.addEventListener('storage-warning', e => {
    $('#warning span').textContent = e.detail;
    $('#warning').hidden = false;
  });
  $('#warning button').onclick = () => { $('#warning').hidden = true; };

  function positionDemo() {
    const seats = ['BTN','SB','BB','UTG','MP','CO'].map((position, idx) => ({
      position, idx, folded: idx > 2, stack: [100,99.5,99,100,100,100][idx],
      bet: [0,.5,1,0,0,0][idx], action: idx > 2 ? '弃牌' : idx ? '待行动' : '轮到你'
    }));
    const table = TableView.render({ seats, actor:0, dealer:0, board:[], hole:['As','Kh'], pot:1.5,
      street:'翻牌前', log:['小盲投入 0.5 BB','大盲投入 1 BB','前位、中位、后位依次弃牌'] });
    const panel = TableView.panel({ eyebrow:'位置示范 · 翻牌前', title:'轮到你了，身后还有谁？',
      description:'你坐在按钮位。前面三人都弃了牌，小盲和大盲已经投入筹码，还要等你行动后再决定。',
      bodyHtml:'<p class="demo-note">翻牌后，如果两盲都跟注，他们先行动，你最后行动。先看他们怎么打，再决定是否下注。</p>',
      footerHtml:'<button class="gold-btn" data-open="contrast">试做 3 手</button><button id="skip-demo">跳过示范</button>' });
    $('#daily').innerHTML = TableView.layout(table, panel);
  }

  function canStart() {
    const draft = Evidence.loadDraft();
    if (!draft) return true;
    if (!confirm('还有一组练习未完成。结束那一组并开始新练习吗？未完成的部分不会计分。')) return false;
    return Evidence.clearDraft(draft.sessionId);
  }

  function home() {
    if (demo) return positionDemo();
    const node = $('#daily');
    node.innerHTML = `<div class="spotlight">
      <div id="suggestion"><strong class="accent">自主练习</strong>
        <h1>同样是顶对，下多大？</h1>
        <p>拿着同一手 A K，只换翻牌。想一想，哪些更弱的牌愿意跟注？</p>
        <button class="gold-btn" id="start-contrast" data-open="contrast">练 3 手</button>
        <button class="gold-link" id="another">换一个</button>
      </div>
      <div class="home-art" aria-hidden="true">
        <div class="home-felt"></div>
        <b data-rank="A">♠</b><b data-rank="K">♥</b>
        <i class="token"></i><i class="token purple"></i><i class="token"></i><i class="token purple"></i>
      </div></div>`;
    $('#another').onclick = () => switchView('contrast', {variant:'transfer'});
    const draft = Evidence.loadDraft();
    const suggestion = $('#suggestion');
    if (draft && ['quiz','draws','drill','range','contrast'].includes(draft.view)) {
      const labels = {quiz:'题库训练', draws:'听牌与赔率', drill:'场景特训', range:'范围测验', contrast:'对照练习'};
      suggestion.innerHTML = `<strong class="accent">上次练到这里</strong>
        <h1>继续${labels[draft.view]}</h1><p>保留了上次的牌面和进度。结束这组后，未完成的部分不会计分。</p>
        <button class="gold-btn" id="continue-draft">继续练习</button>
        <button class="gold-link" id="end-draft">结束这组</button>`;
      $('#continue-draft').onclick = () => switchView(draft.view, {draft, mode:'quiz'});
      $('#end-draft').onclick = () => {
        if (confirm('确认结束这组练习？已保存的其他训练记录会保留。') && Evidence.clearDraft(draft.sessionId)) home();
      };
    }
  }

  function section(name, mode = rangeMode) {
    if (name === 'range') return mode === 'lookup' ? 'tools' : 'practice';
    if (['library','equity','tools'].includes(name)) return 'tools';
    return ['game','history'].includes(name) ? name : 'practice';
  }

  function switchView(name, options = {}) {
    const target = $('#view-' + name);
    if (!target) return;
    const previous = current;
    const was = section(previous);
    if (name !== 'practice' && demo) dismiss();
    const mode = options.mode || (previous === 'tools' ? 'lookup' : 'quiz');
    const tool = name === 'range' ? mode === 'lookup' : section(name) === 'tools';
    if (tool && previous && was !== 'tools') source = { name:previous, scroll:scrollY, mode:rangeMode };
    const returning = !tool && source?.name === name && !options.replay && !options.favorites && !options.ref;
    const resume = returning && name !== 'range' && (name !== 'practice' || $('#daily').childElementCount > 0);
    if (previous !== name || name === 'range') modules[previous]?.pause?.();
    if (name !== 'library') Library.clearReturnContext();
    if (!tool && !resume) Coaching.close();
    if (name === 'range') rangeMode = mode;
    current = name;
    tabs.forEach(t => {
      const on = t.dataset.view === section(name);
      t.classList.toggle('active', on);
      if (on) t.setAttribute('aria-current','page');
      else t.removeAttribute('aria-current');
    });
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v === target));
    back.hidden = !tool || !source;
    back.textContent = '返回' + (tabs.find(t => t.dataset.view === section(source?.name, source?.mode))?.textContent || '原处');
    $('#show-demo').hidden = !back.hidden;
    if (resume) modules[name]?.resume?.();
    else if (name === 'practice') home();
    else if (name === 'range') {
      RangeTrainer.render(mode, {...options, returning});
    } else if (modules[name]?.renderHome) modules[name].renderHome(options);
    else modules[name]?.render(options);
    window.scrollTo(0, returning ? source.scroll : 0);
    if (!tool) source = null;
  }

  function dismiss() {
    if (!demo) return;
    demo = false;
    $('#daily').replaceChildren();
    Evidence.setPreferences({ demoSeen:true });
  }

  document.addEventListener('click', e => {
    const route = e.target.closest('.tab,[data-open],#skip-demo');
    if (!route) return;
    dismiss();
    switchView(route.dataset.view || route.dataset.open || 'practice');
  });
  back.onclick = () => { if (source) switchView(source.name, {mode:source.mode}); };
  $('#show-demo').onclick = () => { source = null; demo = true; switchView('practice'); };
  window.App = { switchView, canStart, current: () => current };
  demo = !Evidence.preferences().demoSeen && !Evidence.loadDraft() && !Store.loadAll().length;
  switchView('practice');
})();
