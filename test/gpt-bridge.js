// 不调用真实模型，验证监听范围、鉴权、请求限制与出错时不回传内部信息。
'use strict';
const {launch,model,effort}=require('../coach.cjs');
const assert = require('node:assert/strict');
async function run() {
  assert.equal(model,'gpt-6.3-astra');
  assert.equal(effort,'medium');
  let calls=0;
  const bridge=await launch(async ()=>{calls++; throw Error('private details');});
  try {
    const [port,key]=new URL(bridge.url).hash.slice(7).split('.');
    const target='http://127.0.0.1:'+port+'/coach';
    const data={scope:'home',variant:'flop',evidence:{E1:{mode:'contrast'}}};
    const send=(d=data,token=key,origin='null')=>fetch(target,{method:'POST',
      headers:{Origin:origin,'Content-Type':'application/json','X-Poker-Session':token},body:JSON.stringify(d)});
    assert.equal((await send(data,'wrong')).status,403);
    assert.equal((await send(data,key,'https://example.com')).status,403);
    assert.equal((await send({prompt:'hello'})).status,400);
    assert.equal((await send({...data,scope:'review'})).status,400);
    assert.equal((await send({...data,thought:'a'.repeat(25000)})).status,413);
    assert.equal(calls,0);
    const resp=await send();
    assert.equal(resp.status,503);
    assert.deepEqual(await resp.json(),{error:'unavailable'});
    assert.equal(calls,1);
    console.log('账号默认值、外部来源拒绝、临时凭据、请求限制和错误隔离通过');
  } finally {bridge.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
