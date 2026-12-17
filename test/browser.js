/* 零依赖离线浏览器测试。每次 withBrowser 都使用独立的临时 Chrome 档案。
 * await withBrowser(async ({resize,navigateTrainer,click,shot}) => {
 *   await resize(1440,900); await navigateTrainer(); await click('#skip-demo'); await shot('home');
 * }, process.argv[2]);
 */
'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// 通过私有管道通信，不监听调试端口，也不连接已有 Chrome 实例。
function connect(browser, errors) {
  const pending = new Map();
  let seq = 0, buffer = '', stderr = '', stopped;
  function stop(error) {
    stopped = error;
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  }
  browser.on('error', stop);
  browser.once('exit', (code, signal) => stop(new Error(`Chrome 退出 ${signal || code} ${stderr}`)));
  browser.stderr.setEncoding('utf8').on('data', s => { stderr = (stderr + s).slice(-2000); });
  browser.stdio[3].on('error', stop);
  browser.stdio[4].on('error', stop).setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) !== -1) {
      const raw = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      if (!raw) continue;
      const { id, result, method, params, error } = JSON.parse(raw);
      if (method === 'Runtime.exceptionThrown') {
        const d = params.exceptionDetails;
        errors.push(d.exception?.description || d.text);
      }
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
        errors.push(params.args.map(a => a.description || a.value).join(' '));
      }
      const request = pending.get(id);
      if (!request) continue;
      clearTimeout(request.timer);
      pending.delete(id);
      if (error) request.reject(new Error(JSON.stringify(error)));
      else request.resolve(result);
    }
  });
  return function call(method, params = {}, sessionId) {
    if (stopped) return Promise.reject(stopped);
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} 超时 ${stderr}`));
      }, 15000);
      pending.set(id, { resolve, reject, timer });
      browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  };
}

async function withBrowser(run, out) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'poker-offline-'));
  const browser = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-pipe', `--user-data-dir=${profile}`
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  // Chrome 退出后，独立的更新进程可能仍持有继承的 stderr 写端。
  // 仅断开本测试的读端，避免子进程 close 一直等待，无需操作后台服务。
  browser.once('exit', () => browser.stderr.destroy());
  const closed = new Promise(resolve => browser.once('close', resolve));
  const errors = [];
  const call = connect(browser, errors);
  try {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const c = (method, params) => call(method, params, sessionId);
    for (const domain of ['Page', 'Runtime', 'Network']) await c(domain + '.enable');
    await c('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
    });
    await c('Page.bringToFront');
    await c('Emulation.setFocusEmulationEnabled', { enabled: true });

    async function evaluate(expression) {
      const { result, exceptionDetails } = await c('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    }
    async function until(expression, attempts = 500) {
      while (attempts--) {
        try {
          const value = await evaluate(expression);
          if (value) return value;
        } catch (error) {
          if (!/Execution context was destroyed|Cannot find context|Inspected target navigated|Cannot find default execution context/i.test(error.message)) throw error;
        }
        await pause(25);
      }
      throw new Error(`等待超时 ${expression}`);
    }
    async function navigateTrainer() {
      const origin = await evaluate('performance.timeOrigin');
      const page = await c('Page.navigate', { url });
      assert.ok(!page.errorText, page.errorText);
      await until(`performance.timeOrigin !== ${origin} && !!window.App && document.readyState === 'complete'`);
      assert.equal(await evaluate('location.href'), url);
      assert.equal(await evaluate('navigator.onLine'), false, '未进入离线模式');
      await evaluate('document.fonts.ready.then(() => true)');
    }
    function resize(width, height = 900) {
      return c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    }
    async function shot(name, fullPage = true) {
      if (!out) return;
      fs.mkdirSync(out, { recursive: true });
      const { cssContentSize: { width, height } } = await c('Page.getLayoutMetrics');
      const { data } = await c('Page.captureScreenshot', fullPage
        ? { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } }
        : { format: 'png' });
      fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64'));
    }
    async function activate(selector, keyboard) {
      const target = await evaluate(`(async () => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el || el.matches(':disabled')) return {error: '不存在或已禁用'};
        el.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'});
        if (${keyboard}) el.focus();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (!el.checkVisibility({opacityProperty:true, visibilityProperty:true})) return {error:'不可见'};
        const r = el.getBoundingClientRect();
        const x = r.x + r.width/2, y = r.y + r.height/2;
        if (${keyboard} ? document.activeElement !== el : !el.contains(document.elementFromPoint(x, y))) {
          return {error:'无法聚焦或中心被遮挡', x, y};
        }
        window.__trustedClicks = 0;
        el.addEventListener('click', e => { if (e.isTrusted) window.__trustedClicks++; }, {once:true, capture:true});
        return {x, y};
      })()`);
      assert.ok(!target.error, `${selector} ${JSON.stringify(target)}`);
      if (keyboard) {
        const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
        await c('Input.dispatchKeyEvent', { type: 'keyDown', ...enter, text: '\r', unmodifiedText: '\r' });
        await c('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
      } else {
        for (const type of ['mousePressed', 'mouseReleased']) {
          await c('Input.dispatchMouseEvent', { type, ...target, button: 'left', clickCount: 1 });
        }
      }
      assert.equal(await evaluate('window.__trustedClicks'), 1, `${selector} 未收到真实点击`);
    }
    const click = selector => activate(selector, false);
    const key = selector => activate(selector, true);
    const result = await run({ c, evaluate, until, resize, navigateTrainer, shot, click, key });
    assert.deepEqual(errors, [], '浏览器运行期异常');
    return result;
  } finally {
    await call('Browser.close').catch(() => browser.kill());
    const timeout = setTimeout(() => browser.kill('SIGKILL'), 5000);
    await closed;
    clearTimeout(timeout);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

module.exports = { withBrowser };
