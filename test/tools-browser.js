/* node test/tools-browser.js [独立截图目录]。
 * 断网 file://，只通过页面控件操作。逐题核实答题证据、切换工具与重开恢复。
 */
'use strict';
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser');

const screens = [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]];

async function verify({resize, navigateTrainer, evaluate, until, click, key, shot, c}) {
  const draft = () => evaluate('Evidence.loadDraft()');
  const history = () => evaluate("Store.query({type:'range'})");
  const text = sel => evaluate(`document.querySelector('${sel}').innerText`);
  const enter = async (selector, value) => {
    await click(selector);
    await evaluate(`document.querySelector('${selector}').select()`);
    await c('Input.insertText',{text:value});
  };
  async function layout(name, action) {
    for (const [width,height] of screens) {
      await resize(width,height);
      const actual = await evaluate(`(() => {
        const hit = [...document.querySelectorAll('.active.view :is(button,summary,select,input)')]
          .filter(b => b.checkVisibility() && !b.disabled && (b.offsetWidth < 44 || b.offsetHeight < 44));
        const action = ${JSON.stringify(action || '')};
        return {width:document.documentElement.scrollWidth,
          clipped:hit.map(b => b.outerHTML.slice(0,100)),
          outside:!!action && innerWidth > 720 && document.querySelector(action).getBoundingClientRect().bottom > innerHeight};
      })()`);
      assert.equal(actual.width, width, name + ' 页面溢出');
      if (width <= 720) assert.deepEqual(actual.clipped, [], name + ' 触控小于 44px');
      assert.equal(actual.outside, false, name + ' ' + width + ' 桌面主要操作不可见');
      if ([1440,320].includes(width)) await shot(`${name}-${width}`, false);
    }
  }

  await resize(1440,900);
  await navigateTrainer();
  await click('#skip-demo');
  await click('#view-practice [data-open=range]');
  await evaluate(`(() => { const s = document.querySelector('#rq-size'); s.selectedIndex = s.length - 1;
    s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await key('#rq-start');
  const initial = await draft();
  assert.equal(initial.queue.length, 20);
  assert.equal(new Set(initial.queue.map(q => q.posKey + '-' + q.actionKey)).size, 20);
  assert.equal(new Set(initial.queue.map(q => q.rangeKey)).size, 10);
  const impossible = ['UTG-call','UTG-3bet','BB-open','BB-call3bet'];
  assert.ok(initial.queue.every(q => !impossible.includes(q.posKey + '-' + q.actionKey)));
  assert.equal(await evaluate("document.querySelectorAll('#quiz-matrix button:not(:disabled)').length"),169);
  await key('#quiz-matrix [data-key=AKs]');
  await layout('range-start', '#rq-submit');
  await click('#quiz-matrix [data-key="22"]');
  await click('#rq-clear');
  assert.deepEqual((await draft()).selected,[]);
  await click('#quiz-matrix [data-key=AA]');
  await click('#quiz-matrix [data-key="72o"]');
  await click('.tab[data-view=tools]');
  await click('#view-tools [data-open=range]');
  assert.equal(await evaluate("document.querySelectorAll('#lookup-matrix [data-key]').length"),169);
  for (const name of impossible) {
    const [pos,act] = name.split('-');
    await click(`[data-lpos="${pos}"]`);
    await click(`[data-lact="${act}"]`);
    assert.match(await text('#range-panel'),/请换一个位置/);
  }
  const first = initial.queue[0];
  await click(`[data-lpos="${first.posKey}"]`);
  await click(`[data-lact="${first.actionKey}"]`);
  const note = await text('.rg-note');
  await layout('range-lookup');
  await click('#return-session');
  assert.equal(await evaluate("document.querySelectorAll('#quiz-matrix .on').length"),2);
  assert.ok((await draft()).hintUsed);
  await navigateTrainer();
  await click('#continue-draft');
  assert.deepEqual((await draft()).selected,['AA','72o']);
  assert.equal((await draft()).sessionId,initial.sessionId);
  await click('#rq-submit');
  await layout('range-result','#rq-next');
  assert.equal(await text('.rg-note'),note);
  const row = (await draft()).details[0];
  assert.ok(row.extra.includes('72o'));
  assert.ok(row.miss.length > 0);
  assert.ok(row.answered && row.hintUsed && !row.timedOut && row.elapsedMs > 0);
  const combos = cards => cards.reduce((n,k) => n + (k.length === 2 ? 6 : k.endsWith('s') ? 4 : 12),0);
  const hit = combos(row.selected) - combos(row.extra);
  assert.equal(row.score,Math.round(200 * hit / (combos(row.selected) + hit + combos(row.miss))));
  await click('#rq-chapter');
  assert.match(await text('#lib-body header'),/起手牌选择/);
  await enter('#lib-search-input','按钮位');
  await click('#lib-body .lib-result');
  assert.equal(await text('#lib-body mark'),'按钮位');
  await click('[data-ch=appendix]');
  assert.match(await text('#lib-body header'), /速查手册/);
  await click('#lib-return-source');
  assert.deepEqual((await draft()).details,[row]);
  await navigateTrainer();
  await click('#continue-draft');
  assert.equal(await text('.rg-note'),note);
  await click('#rq-next');
  await click('#rq-quit');
  await click('#continue-draft');
  assert.equal((await draft()).index,1);
  await resize(1280,707);
  for (let i=1; i<initial.queue.length; i++) {
    if (initial.queue[i].rangeKey === '3bet-IP') {
      for (const hand of ['TT','JJ','QQ','KK','AA','AJs','AQs','AKs','KQs','AQo','AKo','A5s','A4s']) {
        await click(`#quiz-matrix [data-key="${hand}"]`);
      }
    } else {
      await click('#quiz-matrix [data-key=AA]');
    }
    await key('#rq-submit');
    if (i === initial.queue.length - 1) {
      // 仅在本测试的临时档案制造一次主记录配额失败。重试仍使用原 sessionId。
      await evaluate(`(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k,v) {
          if (k === 'poker_trainer_records_v1') {
            Storage.prototype.setItem = write;
            throw new DOMException('测试配额不足','QuotaExceededError');
          }
          return write.call(this,k,v);
        };
      })()`);
      await click('#rq-next');
      assert.deepEqual(await history(),[]);
      assert.equal((await draft()).details.length,20);
      assert.match(await text('#warning'),/未保存/);
      await click('#warning button');
    }
    await click('#rq-next');
  }
  const [record] = await history();
  assert.equal(record.details.length,20);
  assert.equal(record.sessionId,initial.sessionId);
  assert.equal(record.timed,false);
  assert.ok(record.details.some(r => r.rangeKey === '3bet-IP' && r.score === 100 &&
    r.precision === 100 && r.recall === 100 && !r.extra.length && !r.miss.length));
  assert.equal(record.details[1].hintUsed,false);
  assert.deepEqual(record.details[0],row);
  assert.equal(await draft(),null);
  await click('#rq-lookup');
  await click('#return-session');
  await click('#rq-end');
  await navigateTrainer();
  assert.deepEqual(await history(),[record]);
  console.log('测验与速查 20 个情境、10 张表、169 格，排除不可能情境，查表/返回/重开/计分/配额失败重试/入库通过');

  await click('.tab[data-view=tools]');
  await click('#view-tools [data-open=library]');
  assert.equal(await evaluate("!!document.querySelector('#lib-return-source')"),false);
  await enter('#lib-search-input','<b>88</b>');
  assert.match(await text('#lib-body'),/<b>88<\/b>/);
  await click('#lib-search-clear');
  await enter('#lib-search-input','补牌');
  await layout('library-search');
  await click('#lib-body .lib-result');
  assert.equal(await text('#lib-body mark'),'补牌');
  await click('[data-ch=starting]');
  await click('#lib-body [data-goto=position]');
  assert.match(await text('#lib-body header'),/位置/);
  console.log('知识库正文搜索、高亮、纯文本处理、跨章节、一次性来源返回通过');

  await click('.tab[data-view=tools]');
  await click('#view-tools [data-open=equity]');
  const card = (group, value) => click(`#${group}-picker [data-card="${value}"]`);
  const disabled = () => evaluate("document.querySelector('#calc-btn').disabled");
  await card('hero','As');
  await card('hero','Ah');
  assert.ok(await evaluate("document.querySelector('#villain-picker [data-card=As]').disabled"));
  await card('villain','Ks');
  await card('villain','Kh');
  assert.equal(await disabled(),false);
  await card('board','Tc');
  assert.equal(await disabled(),true);
  await card('board','Jc');
  assert.equal(await disabled(),true);
  for (const value of ['Qc','Kc','Ac']) {
    await card('board',value);
    assert.equal(await disabled(),false);
  }
  await key('#calc-btn');
  await until("document.querySelector('#equity-result').innerText.includes('平 5000 次')");
  assert.match(await text('#equity-result'),/50.0%/);
  await click('#equity-panel [data-mode=range]');
  await enter('#range-input','QQ+,XX');
  assert.ok(await disabled());
  assert.match(await text('#eq-status'),/无效/);
  await enter('#range-input','AA');
  await click('#calc-btn');
  await until("document.querySelector('#equity-result').innerText.includes('没有可用')");
  await enter('#range-input','QQ+,AKs');
  assert.equal(await text('#equity-result'),'');
  await click('#eq-edit summary');
  await key('#range-matrix [data-key="22"]');
  assert.equal(await evaluate("document.querySelectorAll('#range-matrix button').length"),169);
  await click('#eq-edit summary');
  await evaluate('window.scrollTo(0,0)');
  await layout('equity-input');
  await click('#calc-btn');
  await until("document.querySelector('#equity-result').innerText.includes('平 5000 次')");
  assert.match(await text('#equity-result'),/50.0%/);
  await shot('equity-tie-mobile',false);
  await click('#hero-selected [data-remove="0"]');
  assert.equal(await text('#equity-result'),'');
  assert.ok(await disabled());
  await click('#reset-btn');
  await card('hero','As');
  await card('hero','Kh');
  await click('#equity-panel .preset-chip');
  await click('#calc-btn');
  await until("document.querySelector('#equity-result').innerText.includes('5000 次模拟')");
  assert.match(await text('#equity-result'),/QQ\+,AKs/);
  await layout('equity-result');
  assert.deepEqual(await history(),[record]);
  console.log('指定手牌与范围各模拟 5000 次、平分、牌冲突、混合无效输入、结果失效、尺寸和触控通过');
}
withBrowser(verify,process.argv[2]).catch(error => { console.error(error); process.exitCode=1; });
