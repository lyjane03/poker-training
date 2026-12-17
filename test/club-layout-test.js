/* 独立浏览器回归。Node 原生 Chrome DevTools pipe，无项目依赖。
 * node test/club-layout-test.js [截图目录] [--full | --coaching-only]
 * 始终新建系统临时 Chrome profile，不接触日常浏览器或用户存档。
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');

const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'poker-club-layout-'));
const out = process.argv[2];
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-pipe', `--user-data-dir=${profile}`], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
let next = 0, buffer = '', stderr = '', stopped = null;
const pending = new Map();
const runtimeErrors = [];
function stop(error) {
  stopped = error;
  for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error); }
  pending.clear();
}
browser.on('error', stop);
browser.on('exit', (code, signal) => stop(new Error(`Chrome 已退出：${signal || code}\n${stderr.slice(-2000)}`)));
browser.stdio[3].on('error', stop);
browser.stderr.on('data', chunk => { stderr += chunk; });
browser.stdio[4].on('data', chunk => {
  buffer += chunk.toString();
  let i;
  while ((i = buffer.indexOf('\0')) >= 0) {
    const raw = buffer.slice(0, i); buffer = buffer.slice(i + 1);
    if (!raw) continue;
    const data = JSON.parse(raw), request = pending.get(data.id);
    if (data.method === 'Runtime.exceptionThrown') {
      const d=data.params.exceptionDetails;
      runtimeErrors.push(d.exception?.description || d.text);
    }
    if (!request) continue;
    clearTimeout(request.timer); pending.delete(data.id);
    data.error ? request.reject(new Error(JSON.stringify(data.error))) : request.resolve(data.result);
  }
});
function call(method, params = {}, sessionId) {
  if (stopped) return Promise.reject(stopped);
  return new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out. ${stderr.slice(-2000)}`)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    browser.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const c = (method, params) => call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  async function until(expression, attempts = 500) {
    while (attempts--) {
      try { const x = await evaluate(expression); if (x) return x; }
      catch (error) {
        // 仅导航过程中旧 JS 执行上下文消失可重试；普通页面异常直接失败。
        if (!/Execution context was destroyed|Cannot find context|Inspected target navigated|Cannot find default execution context/i.test(error.message)) throw error;
      }
      await pause(25);
    }
    throw new Error(`Timeout: ${expression}`);
  }
  async function key(selector) {
    const focused = await evaluate(`(() => {
      const e=document.querySelector(${JSON.stringify(selector)});
      if(!e||e.disabled)return false;
      const probe={events:[],clicks:0};
      window.__clubKeyProbe=probe;
      for(const type of ['keydown','keypress','keyup','click']) e.addEventListener(type,ev=>{
        probe.events.push({type,key:ev.key||null,trusted:ev.isTrusted});
        if(type==='click'&&ev.isTrusted)probe.clicks++;
      });
      e.focus();
      return document.activeElement===e;
    })()`);
    assert.ok(focused, `键盘控件不可聚焦: ${selector}`);
    // CDP 的 keyDown 需要携带实际字符，才能模拟 Enter 的默认按钮激活。
    // 只发送 macOS 下不匹配的物理键码会出现按键返回成功、却没有 click 的情况。
    const event={key:'Enter',code:'Enter',windowsVirtualKeyCode:13};
    await c('Input.dispatchKeyEvent',{type:'keyDown',...event,text:'\r',unmodifiedText:'\r'});
    await c('Input.dispatchKeyEvent',{type:'keyUp',...event});
    let probe=await evaluate('window.__clubKeyProbe');
    // Space 也是按钮/summary 的标准键盘激活方式。若 Enter 没有产生真实 click，
    // 只在原控件仍在页面上且可聚焦时尝试 Space；不使用程序化 click 作为回退。
    if(probe.clicks===0) {
      const stillFocused=await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return false;e.focus();return document.activeElement===e;})()`);
      if(stillFocused) {
        const space={key:' ',code:'Space',windowsVirtualKeyCode:32};
        await c('Input.dispatchKeyEvent',{type:'keyDown',...space,text:' ',unmodifiedText:' '});
        await c('Input.dispatchKeyEvent',{type:'keyUp',...space});
        probe=await evaluate('window.__clubKeyProbe');
        if(probe.clicks===1) console.log(`键盘激活使用 Space（Enter 未触发）：${selector}`);
      }
    }
    assert.equal(probe.clicks,1,`键盘没有恰好激活一次 ${selector}：${JSON.stringify(probe.events)}`);
  }
  async function navigateTrainer() {
    // 同一 file URL 反复打开，先辨别旧 document，避免读取尚未卸载的上一次牌局。
    const previous = await evaluate('performance.timeOrigin');
    await c('Page.navigate', { url: pathToFileURL(path.resolve(__dirname, '../index.html')).href });
    await until(`performance.timeOrigin !== ${previous} && window.App && document.readyState==='complete'`);
  }
  async function shot(name, fullPage = true) {
    if (!out) return;
    fs.mkdirSync(out, { recursive: true });
    const { cssContentSize } = await c('Page.getLayoutMetrics');
    const { data } = await c('Page.captureScreenshot', fullPage ? { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 } } : {format:'png'});
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, 'base64'));
  }
  await c('Page.enable'); await c('DOM.enable'); await c('CSS.enable'); await c('Runtime.enable');
  await c('Page.bringToFront');
  await c('Emulation.setFocusEmulationEnabled', { enabled:true });
  await c('Page.addScriptToEvaluateOnNewDocument', { source: `let seed = 12345; Math.random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296); const originalTimeout = window.setTimeout; window.setTimeout = (f, t, ...a) => originalTimeout(f, Math.min(t || 0, 15), ...a);` });
  if (process.argv.includes('--coaching-only')) {
    await require('./coaching-browser-cases').run({c,evaluate,until,shot,key,navigateTrainer});
    assert.deepEqual(runtimeErrors,[],'浏览器运行期异常');
    return;
  }
  for (const width of [320, 663, 720, 1280]) {
    await c('Emulation.setDeviceMetricsOverride', { width, height: 707, deviceScaleFactor: 1, mobile: false });
    await navigateTrainer();
    if (await evaluate('!!document.querySelector("#skip-demo")')) await key('#skip-demo');
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.tab'), el=>el.dataset.view)`),
      ['practice','game','history','tools']);
    for (const [parent, routes] of Object.entries({
      practice:['quiz','draws','drill','range'], tools:['range','library','equity'], history:['history'], game:['game']
    })) {
      for (const dest of routes) {
        await key(`.tab[data-view=${parent}]`);
        if (dest!==parent) await key(`#view-${parent} [data-open=${dest}]`);
        assert.ok(await evaluate(`document.querySelector('#view-${dest}.active')?.innerText.trim().length>0`), dest);
      }
    }
    assert.equal(await evaluate(`document.documentElement.scrollWidth`), width, `home overflow ${width}`);
    if (width === 1280) {
      await shot('step1-home-1280');
      // 在实际可见的入口标题上检查混排字体，避免查询尚未布局/绘制的临时节点。
      const originalTitle = await evaluate(`(async () => {
        const heading = document.querySelector('#game-home .club-welcome h2');
        const original = heading.textContent;
        heading.textContent = '按钮位的同花 AQ';
        await document.fonts.ready;
        heading.scrollIntoView({ block: 'center' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return original;
      })()`);
      const { root } = await c('DOM.getDocument');
      const { nodeId } = await c('DOM.querySelector', { nodeId: root.nodeId, selector: '#game-home .club-welcome h2' });
      assert.ok(nodeId, 'visible heading not found');
      const geometry = await evaluate(`(() => {
        const el = document.querySelector('#game-home .club-welcome h2');
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return { width: r.width, height: r.height, top: r.top, bottom: r.bottom, viewport: innerHeight, fontFamily: s.fontFamily, fontWeight: s.fontWeight };
      })()`);
      assert.ok(geometry.width > 0 && geometry.height > 0 && geometry.bottom > 0 && geometry.top < geometry.viewport, `heading not visible: ${JSON.stringify(geometry)}`);
      console.log('混排标题样式:', JSON.stringify(geometry));
      // 截图强制完成绘制；空结果重试，仍为空则明确失败。
      let fonts = [];
      for (let attempt = 0; attempt < 3 && !fonts.length; attempt++) {
        await c('Page.captureScreenshot', { format: 'png' });
        ({ fonts } = await c('CSS.getPlatformFontsForNode', { nodeId }));
      }
      console.log('混排实际字体:', JSON.stringify(fonts));
      assert.ok(fonts.length === 1 && /PingFang/i.test(fonts[0].familyName) && fonts[0].glyphCount > 0, 'mixed Chinese/Latin text did not use one PingFang family');
      await evaluate(`document.querySelector('#game-home .club-welcome h2').textContent = ${JSON.stringify(originalTitle)}`);
    }
    await evaluate(`document.querySelector('#game-hands').value = '3'`);
    await key('#game-start');
    for (let hand = 0; hand < 2; hand++) {
      const expected = hand ? 'CO' : 'BTN';
      let actionCount = 0, savedAction = false;
      while (true) {
        await until(`document.querySelector('#hand-next') || document.querySelector('.action-buttons [data-act]')`);
        const layout = await evaluate(`(() => {
          const nodes = Array.from(document.querySelectorAll('.club-felt [data-seat]'));
          const rect = el => { const r = el.getBoundingClientRect(); return { x:r.x, y:r.y, right:r.right, bottom:r.bottom, w:r.width, h:r.height }; };
          const seats = nodes.map(el => ({ ...rect(el), idx:Number(el.dataset.seat), pos:el.dataset.position }));
          const board = rect(document.querySelector('.club-felt .board-area'));
          const visible = [...nodes, ...document.querySelectorAll('.club-felt .pcard, .club-table .action-bar, .club-table .action-bar button, .club-table .raise-box input')];
          return { seats, board, table:rect(document.querySelector('.club-felt')), over:document.documentElement.scrollWidth, bad:visible.filter(el => { const r=rect(el); return r.x < -0.5 || r.right > innerWidth + .5; }).map(el => el.className), dealer:Number(document.querySelector('.dealer-marker').closest('[data-seat]').dataset.seat), ended:!!document.querySelector('#hand-next'), buttons:[...document.querySelectorAll('.action-buttons button')].map(el => rect(el).h), street:document.querySelector('.club-table .table-info').innerText };
        })()`);
        assert.equal(layout.over, width, `page overflow ${width}: ${JSON.stringify(layout)}`);
        assert.equal(layout.bad.length, 0, `element overflow ${width}: ${JSON.stringify(layout)}`);
        assert.equal(layout.seats.length, 6); assert.equal(new Set(layout.seats.map(s => s.pos)).size, 6);
        assert.equal(layout.seats[0].pos, expected); assert.equal(layout.dealer, hand);
        const hero = layout.seats[0]; assert.ok(Math.abs((hero.x + hero.right) / 2 - (layout.table.x + layout.table.right) / 2) < 1, `hero not centered at ${width}`);
        assert.ok(hero.y >= Math.max(...layout.seats.slice(1).map(s => s.y)), `hero not at bottom at ${width}`);
        assert.ok(layout.buttons.every(h => h >= 44), `small action button ${width}`);
        if (layout.ended) { await shot(`step1-settlement-${width}-hand${hand+1}`); break; }
        if (!savedAction) { await shot(`step1-table-${width}-hand${hand+1}`); savedAction = true; }
        if (++actionCount > 40) throw new Error('More than 40 hero decisions');
        const action = await evaluate(`(document.querySelector('.action-buttons [data-act=call]') || document.querySelector('.action-buttons [data-act=check]') || document.querySelector('.action-buttons [data-act=fold]')).dataset.act`);
        await key(`.action-buttons [data-act=${action}]`);
      }
      console.log(`${width}px · 手${hand+1} · 你 ${expected} · 庄家座位${hand} · ${actionCount} 次玩家决策，布局通过`);
      if (!hand) await key('#hand-next');
    }
  }
  console.log('全部 4 个宽度、2 手庄位、8 个入口与混排字体回归通过。');
  if (process.argv.includes('--full')) {
    const api={c,evaluate,until,shot,key,navigateTrainer};
    await require('./normal-browser-cases').run(api);
    await require('./coaching-browser-cases').run(api);
    assert.deepEqual(runtimeErrors,[],'浏览器运行期异常');
    console.log('完整浏览器验收（普通训练、固定牌例、旧五类历史、无运行期异常）全部通过。');
  }
  assert.deepEqual(runtimeErrors,[],'浏览器运行期异常');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (!stopped) await call('Browser.close').catch(() => {});
  browser.kill();
});
