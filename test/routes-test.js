/* node test/routes-test.js [新截图目录]
 * 每个尺寸都是第一次离线打开。通过可见导航逐项访问原八个模块，不直接调用 App。
 */
'use strict';
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser');

const screens = [[1440, 900], [1280, 707], [1160, 707], [720, 707], [663, 707], [390, 844], [320, 707]];
const tabs = ['practice', 'game', 'history', 'tools'];
// 每个目标检查其专属控件。范围测验和范围速查共用视图，必须分别验证。
const practice = {
  quiz: ['#quiz-count', '#quiz-start'],
  draws: ['#draws-count', '#draws-start'],
  drill: ['#drill-cat', '#drill-start'],
  range: ['#rq-size', '#rq-start']
};
const tools = {
  library: ['#lib-search-input', '#lib-body'],
  equity: ['#hero-picker [data-card]', '#calc-btn'],
  range: ['[data-lpos]', '[data-lact]']
};

async function runScreen(width, height) {
  await withBrowser(async ({ resize, navigateTrainer, click, evaluate, shot }) => {
    const captured = new Set();
    async function check(view, controls, label = view) {
      const name = `routes-${width}-${label}`;
      const state = await evaluate(`(async () => {
        const active = document.querySelector('.view.active');
        if (!active) return {};
        // 等待当前面板切入，避免截图恰好落在透明的第一帧。
        await Promise.allSettled(active.getAnimations().filter(a =>
          a.effect.getComputedTiming().endTime < 1000).map(a => a.finished));
        const visible = el => el && el.checkVisibility({opacityProperty:true, visibilityProperty:true})
          && el.offsetWidth > 0 && el.offsetHeight > 0;
        const nav = [...document.querySelectorAll('.tab')];
        return {
          active: [...document.querySelectorAll('.view.active')].map(el => el.id),
          content: visible(active) && active.innerText.trim().length > 0,
          width: document.documentElement.scrollWidth,
          tabs: nav.map(el => el.dataset.view).sort(),
          badTabs: nav.filter(el => {
            const r = el.getBoundingClientRect();
            return !visible(el) || el.disabled || r.left < -0.5 || r.right > innerWidth + 0.5
              || (innerWidth <= 720 && (r.height < 44 || r.width < 44));
          }).map(el => el.dataset.view),
          missing: ${JSON.stringify(controls)}.filter(sel =>
            ![...active.querySelectorAll(sel)].some(el => visible(el) && !el.matches(':disabled'))),
          cells: [...active.querySelectorAll('[data-key]')].filter(visible).map(el => el.dataset.key),
          chapter: active.querySelector('#lib-body')?.innerText.trim(),
          list: active.querySelector('#h-list')?.innerText.trim()
        };
      })()`);
      if ((width === 1440 || width === 320) && !captured.has(name)) {
        await shot(name, false);
        captured.add(name);
      }
      assert.deepEqual(state.active, ['view-' + view], name + ' 应唯一激活目标视图');
      assert.ok(state.content, name + ' 目标视图无可见内容');
      assert.equal(state.width, width, name + ' 页面横向溢出');
      assert.deepEqual(state.tabs, [...tabs].sort(), name + ' 顶层入口不符');
      assert.deepEqual(state.badTabs, [], name + ' 导航隐藏、溢出或触控区域过小');
      assert.deepEqual(state.missing, [], name + ' 缺少可操作控件或正文');
      if (view === 'library') assert.ok(state.chapter, name + ' 章节正文为空');
      if (view === 'history') assert.ok(state.list, name + ' 新用户记录空态未展示');
      if (label === 'tools-range') assert.equal(new Set(state.cells).size, 169, name + ' 缺少完整速查矩阵');
    }
    async function enter(tab, controls = []) {
      await click(`.tab[data-view="${tab}"]`);
      await check(tab, controls);
    }
    async function children(tab, routes) {
      for (const [view, controls] of Object.entries(routes)) {
        await enter(tab);
        await click(`#view-${tab}.active [data-open="${view}"]`);
        if (view === 'equity') {
          assert.ok(await evaluate('document.querySelector("#calc-btn").disabled'));
          for (const [who, cards] of [['hero',['As','Kh']],['villain',['Qd','Qc']]]) {
            for (const card of cards) await click(`#${who}-picker [data-card="${card}"]`);
          }
        }
        await check(view, controls, tab + '-' + view);
      }
    }

    await resize(width, height);
    await navigateTrainer();
    try {
      assert.equal(await evaluate('document.documentElement.scrollWidth'), width, '首次示范横向溢出');
      await shot(`routes-${width}-demo`, false);
      await click('#skip-demo');
      await check('practice', ['[data-open=quiz]'], 'skip');
      await click(width <= 720 ? '#mobile-demo' : '#show-demo');
      await check('practice', ['#skip-demo','[data-open=contrast]'], 'demo-again');
      await click('#skip-demo');
      await children('practice', practice);
      await enter('game', ['#game-hands', '#game-start']);
      await enter('history', ['#h-type', '#h-range', '#h-list']);
      await children('tools', tools);
      console.log(`${width}×${height} 离线首次跳过、四入口、原八项能力及范围测验与速查分流通过`);
    } catch (error) {
      await shot(`routes-${width}-failure`, false);
      throw error;
    }
  }, process.argv[2]);
}

async function main() {
  for (const [width, height] of screens) await runScreen(width, height);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
