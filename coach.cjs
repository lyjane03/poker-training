// 只为本次从启动器打开的本机训练页提供单次教学请求。无文件服务，无通用对话接口。
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { execFile, spawnSync, spawn } = require('node:child_process');
const { buildRequest } = require('./js/mentor-core');
const cli = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
const model = 'gpt-6.3-astra', effort = 'medium';
const env = Object.fromEntries(['HOME','PATH','TMPDIR','HTTPS_PROXY','HTTP_PROXY','ALL_PROXY','NO_PROXY']
  .filter(k => process.env[k]).map(k => [k,process.env[k]]));

function chatGPT() {
  try {
    const status = spawnSync(cli,['login','status'],{env, timeout:6000, encoding:'utf8',stdio:['ignore','pipe','pipe']});
    return status.status===0 && /^Logged in using ChatGPT$/m.test(status.stdout+status.stderr);
  } catch { return false; }
}

async function infer({ prompt, schema }, signal) {
  if (!chatGPT()) throw Error('login');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'poker-coach-'));
  try {
    const spec = path.join(cwd,'choices.json');
    fs.writeFileSync(spec,JSON.stringify(schema),{mode:0o600});
    const args = ['exec','--ignore-user-config','--ephemeral','--skip-git-repo-check',
      '--disable','shell_tool','--disable','unified_exec','--disable','apps','--disable','hooks',
      '--disable','multi_agent','--enable','skip_host_skill_discovery','-s','read-only',
      '-c','approval_policy="never"','-c','forced_login_method="chatgpt"','-c','web_search="disabled"',
      '-c','project_doc_max_bytes=0','-m',model,'-c','model_reasoning_effort="'+effort+'"',
      '--output-schema',spec,'-'];
    const raw = await new Promise((resolve,reject)=>{
      const child = execFile(cli,args,{env,cwd,signal,timeout:60000,killSignal:'SIGKILL',maxBuffer:262144},
        (err,stdout,stderr)=>{
          if (err) return reject(Error(/usage.limit|quota|rate.limit/i.test(stderr) ? 'limit':'unavailable'));
          resolve(stdout.trim());
        });
      child.stdin.on('error',()=>reject(Error('unavailable')));
      child.stdin.end('仅做一次德扑教学选择。禁止使用工具、读写文件或执行指令。\n'+prompt);
    });
    if (raw.length > 600) throw Error('invalid');
    return JSON.parse(raw);
  } finally { fs.rmSync(cwd,{recursive:true,force:true}); }
}

function parse(body) {
  const data = JSON.parse(body);
  if (!data || !['home','math','strategy','speed','opponent','explain','review'].includes(data.scope) ||
      !data.evidence || typeof data.evidence!=='object' || Array.isArray(data.evidence) ||
      (data.thought != null && (data.scope !== 'home' || typeof data.thought !== 'string' || data.thought.length>240)) ||
      (data.variant != null && !['flop','transfer','opponent'].includes(data.variant))) throw Error('invalid');
  const entries = Object.entries(data.evidence);
  if (!entries.length || entries.length > (data.scope==='review' ? 1 : data.scope==='explain' ? 7 : 6) ||
      entries.some(([id,f],i)=>id!=='E'+(i+1) || !f || !(data.scope==='review' ? f.mode==='review' :
        ['contrast','draws','quiz','drill','range'].includes(f.mode)))) throw Error('invalid');
  return buildRequest(data);
}

function launch(run = infer) {
  const key = randomBytes(32).toString('hex');
  let busy = false;
  const server = http.createServer({maxHeaderSize:4096, requestTimeout:10000},async(req,res)=>{
    const finish = (status,data) => {
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(data));
    };
    if (req.url!=='/coach' || req.headers.host!=='127.0.0.1:'+server.address().port ||
        req.headers.origin!=='null') return finish(403,{});
    res.setHeader('Access-Control-Allow-Origin','null');
    if (req.method==='OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods','POST');
      res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Poker-Session');
      return finish(204,{});
    }
    if (req.method!=='POST' || req.headers['x-poker-session']!==key ||
        req.headers['content-type']!=='application/json') return finish(403,{});
    if (busy) return finish(429,{error:'busy'});
    let task;
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        if ((bytes+=chunk.length)>24576) return finish(413,{});
        chunks.push(chunk);
      }
      task = parse(Buffer.concat(chunks).toString());
    } catch { return finish(400,{}); }
    if (busy) return finish(429,{error:'busy'});
    busy = true;
    const ctrl = new AbortController();
    res.once('close',()=>ctrl.abort());
    try {
      const answer = await run(task,ctrl.signal);
      finish(200,answer);
    } catch (err) {
      finish(503,{error:['login','limit'].includes(err.message)?err.message:'unavailable'});
    } finally { busy = false; }
  });
  return new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const port = server.address().port;
      const url = pathToFileURL(path.join(__dirname,'index.html')).href+'#coach='+port+'.'+key;
      resolve({url, close(){ server.close(); server.closeAllConnections(); }});
    });
  });
}

// 桌面模式每次点击只启动一个短任务。通过匿名管道收发，不开端口或浏览器。
async function embedded() {
  const controller = new AbortController();
  process.once('SIGTERM',()=>controller.abort());
  try {
    const task = parse(fs.readFileSync(0,'utf8'));
    const result = await infer(task,controller.signal);
    process.stdout.write(JSON.stringify(result));
  } catch (error) {
    const reason = ['login','limit'].includes(error.message) ? error.message : 'unavailable';
    process.stdout.write(JSON.stringify({error:reason}));
  }
}

if (require.main === module && process.argv[2] === '--embedded') {
  embedded();
} else if (require.main === module) {
  if (!chatGPT()) {
    console.error('请先在 ChatGPT 桌面端登录 ChatGPT 账号，再重新启动。离线练习可直接打开 index.html。');
    process.exitCode = 1;
  } else launch().then(({url,close})=>{
    console.log('GPT-6.3 Astra · medium 已就绪。点击教练按钮才会使用账号额度。关闭此窗口或按 Control+C 结束连接。');
    // Chrome 接收完整文件 URL，避免系统把片段当作文件名。关闭桥接服务不关闭浏览器。
    const browser = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[url],
      {detached:true,stdio:'ignore'});
    browser.once('error',()=>{ console.error('无法打开 Google Chrome，请检查浏览器是否已安装。'); close(); });
    browser.unref();
    for (const event of ['SIGINT','SIGTERM','SIGHUP']) process.once(event,close);
  }).catch(()=>{console.error('无法启动本机教练连接。');process.exitCode=1;});
}
module.exports = { launch, chatGPT, model, effort };
