// node test/table-test.js [evidence-directory] — isolated Chrome, file://, synthetic hands only.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'table-fixture-'));
const out = process.argv[2] || temp;
const fixture = path.join(temp, 'table.html');
const base = pathToFileURL(path.resolve(__dirname, '..') + path.sep).href;
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(fixture, `<!doctype html><meta charset="utf-8"><base href="${base}">
<link rel="stylesheet" href="css/style.css"><link rel="stylesheet" href="css/table.css">
<style>body{background:#2f3856}header{height:var(--header-h,80px);display:flex;align-items:center;justify-content:space-around;color:white;font-weight:bold}
@media(max-width:720px){:root{--header-h:66px}}</style>
<header><span>翻牌下注</span><span>第 2 / 3 手</span><span>暂停</span></header>
<main></main><script src="js/cards.js"></script><script src="js/table.js"></script>
<script>const show = ${show.toString()};</script>`);

function show(count, live, mode) {
  const full = live === 6;
  const seats = ['BTN','SB','BB','UTG','MP','CO'].map((position, idx) => ({
    position, idx, stack: 97.5, folded: !full && idx !== 0 && idx !== 2,
    action: idx === 2 ? '已过牌' : '',
    ...(full && {
      name: idx ? 'AI·北' : '你', styleName: '松被动跟注站',
      bet: idx === 2 ? 97.5 : 12.5, stack: idx === 2 ? 0 : 85, allIn: idx === 2,
      action: idx === 2 ? '加到 97.5 BB' : '跟注 12.5 BB',
      hole: mode === 'reveal' ? [String(idx + 2) + 'h',String(idx + 2) + 'd'] : undefined
    })
  }));
  const table = TableView.render({
    seats, actor: mode === 'reveal' ? undefined : 0, dealer: full ? 3 : 0, hole: ['As','Kh'],
    board: ['Kd','7c','2s','Tc','9d'].slice(0,count), pot: full ? 165.5 : 5.5,
    log: ['按钮位加到 2.5 BB','小盲弃牌','大盲跟注','大盲过牌']
  });
  const panel = TableView.panel({
    eyebrow: '翻牌圈', title: '大盲过牌，你会怎么打？', description: '翻牌前你加注到 2.5 BB，大盲跟注。',
    options: ['过牌',{label:'下注 2 BB',detail:'约 36% 底池'},{label:'下注 4.5 BB',detail:'约 82% 底池'}],
    footerHtml: '<button>看提示</button><span>可用数字键作答</span>'
  });
  document.querySelector('main').innerHTML = TableView.layout(table, panel);
}
const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'poker-club-layout-'));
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
    throw new Error('Timeout: ' + expression);
  }
  await c('Runtime.enable');
  await c('Page.enable');
  await c('Page.navigate', { url: pathToFileURL(fixture).href });
  await until("window.TableView && document.readyState==='complete'");
  for (const [width, height] of [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]]) {
    await c('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false});
    for (const live of [2,6]) for (const count of [3,4,5]) {
      const run = width + '-' + live + '-' + count;
      await evaluate(`show(${count},${live},${count===5 ? "'reveal'" : "null"})`);
      const {cssContentSize: {height: pageHeight}} = await c('Page.getLayoutMetrics');
      const {data} = await c('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width,height:pageHeight,scale:1}});
      fs.writeFileSync(path.join(out,run+'.png'),Buffer.from(data,'base64'));
    }
  }
  assert.deepEqual(runtimeErrors,[]);
  console.log('Passed:', out);
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (!stopped) await call('Browser.close').catch(() => {});
  browser.kill();
});
