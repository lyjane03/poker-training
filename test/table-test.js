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
function measure(width, count, live) {
  const errors = [];
  const all = selector => Array.from(document.querySelectorAll(selector)).filter(el => el.getClientRects().length);
  const first = selector => document.querySelector(selector);
  const rect = el => el.getBoundingClientRect();
  const table = rect(first('.tv-table'));
  const hero = rect(first('.tv-hero'));
  if (Math.abs(hero.left + hero.right - table.left - table.right) > 1) errors.push('hero not centered');
  if (document.documentElement.scrollWidth > width) errors.push('horizontal scroll');
  const active = all('.club-seat:not(.folded)');
  if (active.length !== live || all('.tv-stack').length !== live) errors.push('missing seat or stack');
  if (all('.tv-community .pcard').length !== count) errors.push('missing card');
  if (all('.tv-foe .pcard').length !== (live === 6 && count === 5 ? 10 : 0)) errors.push('incorrect reveal');
  if (live === 6 && (!first('.tv-felt').innerText.includes('全下') || all('.tv-bet').length !== 6)) errors.push('missing action');
  if (first('.dealer-marker').closest('[data-seat]').dataset.seat !== (live === 6 ? '3' : '0')) errors.push('wrong dealer');
  if (width === 1440 && count === 3) {
    if (Math.abs(table.width / width - .68) > .01) errors.push('wrong columns');
    if (Math.abs(first('.tv-community .pcard').offsetWidth - 100) > 5) errors.push('wrong board width');
    if (Math.abs(first('.tv-hero .pcard').offsetWidth - 112) > 5) errors.push('wrong hand width');
  }
  const boxes = all('.tv-log summary,.table-info,.tv-badge,.tv-hole,.tv-action,.tv-pot,.tv-community,.tv-option');
  const label = el => el.className + ':' + el.innerText.replaceAll('\n','');
  boxes.forEach((el, i) => {
    const a = rect(el);
    if (a.left < -.5 || a.right > width + .5) errors.push('overflow ' + label(el));
    if (width >= 1160 && (a.top < 0 || a.bottom > innerHeight)) errors.push('off screen ' + label(el));
    for (const other of boxes.slice(i + 1)) {
      const b = rect(other);
      if (a.right > b.left + .5 && a.left < b.right - .5 && a.bottom > b.top + .5 && a.top < b.bottom - .5)
        errors.push('overlap ' + label(el) + '/' + label(other));
    }
  });
  // Tilted cards and the dealer disc intentionally overhang their containers.
  // Check the actual leaves against the visible table instead of the parent's scrollWidth.
  for (const el of all('.tv-stack,.tv-action span,.tv-player,.dealer-marker,.tv-card')) {
    const r = rect(el);
    if (r.left < table.left || r.right > table.right || r.top < table.top || r.bottom > table.bottom ||
        el.scrollWidth > el.clientWidth + 1) errors.push('clipped ' + label(el));
  }
  for (const el of all('button,summary')) {
    const r = rect(el);
    if (r.width < 44 || r.height < 44) errors.push('small target ' + label(el));
  }
  if (getComputedStyle(first('.tv-community .red')).color === getComputedStyle(first('.tv-community .black')).color) errors.push('suit colors');
  // Changing the decision column must not move the table.
  const panel = first('.tv-panel');
  panel.innerHTML = TableView.panel({title:'复盘',description:'逐街点评。'.repeat(500),footerHtml:'<button>下一手</button>'});
  panel.scrollTop = 500;
  const after = rect(first('.tv-hero'));
  if (after.left !== hero.left || after.top !== hero.top || (width > 720 && panel.scrollTop === 0)) errors.push('table jump');
  return errors;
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
  const failures = [];
  for (const [width, height] of [[1440,900],[1280,707],[1160,707],[720,707],[663,707],[390,844],[320,707]]) {
    await c('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false});
    for (const live of [2,6]) for (const count of [3,4,5]) {
      const run = width + '-' + live + '-' + count;
      await evaluate(`show(${count},${live},${count===5 ? "'reveal'" : "null"})`);
      const {cssContentSize: {height: pageHeight}} = await c('Page.getLayoutMetrics');
      const {data} = await c('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width,height:pageHeight,scale:1}});
      fs.writeFileSync(path.join(out,run+'.png'),Buffer.from(data,'base64'));
      const errors = await evaluate(`(${measure})(${width},${count},${live})`);
      if (errors.length) failures.push([run,errors]);
    }
  }
  assert.deepEqual(failures,[]);
  // Browser-generated mouse and key events must lead to exactly one identical decision.
  await evaluate(`show(3,2); window.results=[];
    const mount = () => TableView.bindOptions(document.querySelector('main'), i => results.push(i));
    mount(); mount();
    document.body.insertAdjacentHTML('beforeend','<input><dialog></dialog>');
    document.querySelector('input').focus(); true`);
  async function press() {
    const event = { key:'2',code:'Digit2',windowsVirtualKeyCode:50 };
    await c('Input.dispatchKeyEvent',{type:'keyDown',...event,text:'2'});
    await c('Input.dispatchKeyEvent',{type:'keyUp',...event});
  }
  await press();
  await evaluate('document.querySelector("dialog").showModal()');
  await press();
  await evaluate(`document.querySelector('dialog').close();
    document.querySelector('input').blur();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'2',isComposing:true}));`);
  assert.deepEqual(await evaluate('results'), []);
  await press();
  await press();
  assert.deepEqual(await evaluate('results'), [1]);
  const point = await evaluate(`mount();
    const button=document.querySelector('[data-choice="1"]');
    button.scrollIntoView({block:'center'});
    const r=button.getBoundingClientRect();
    ({x:r.left+r.width/2,y:r.top+r.height/2,button:'left',clickCount:1})`);
  for (const type of ['mousePressed','mouseReleased','mousePressed','mouseReleased'])
    await c('Input.dispatchMouseEvent',{type,...point});
  assert.deepEqual(await evaluate('results'), [1,1]);
  await evaluate('mount()()');
  await press();
  assert.deepEqual(await evaluate('results'), [1,1]);
  const simple = await evaluate(`TableView.render({hole:['Ac','Kd'],log:['<b>文本</b>']})`);
  assert.match(simple,/&lt;b&gt;文本/);
  assert.doesNotMatch(simple,/tv-pot|tv-stack|tv-foe"|六人桌|dealer-marker|<b>文本/);
  assert.deepEqual(runtimeErrors,[]);
  console.log('Passed:', out);
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (!stopped) await call('Browser.close').catch(() => {});
  browser.kill();
});
