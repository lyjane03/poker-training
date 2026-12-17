// 用 WebKit 的异步脚本执行，所有记录由临时测试包自己创建。
return (async () => {
  const sleep = t=>new Promise(r=>setTimeout(r,t));
  const get = s=>document.querySelector(s);
  const check = (ok,msg)=>{if(!ok)throw new Error(msg);};
  const wait = async s=>{
    for(let i=0;i<(mode==="live" ? 1500 : 440);i++) {
      const el=get(s);
      if(el && el.getClientRects().length && !el.disabled) return el;
      await sleep(50);
    }
    throw new Error('超时 '+s);
  };
  const click = async s=>{(await wait(s)).click(); await sleep(80);};
  const choose = s=>click('.view.active '+s);
  const store = ()=>JSON.stringify(localStorage);
  await sleep(250);
  check(window.App && MentorCore.desktop && MentorCore.online,'未加载原生教练或页面');
  check(!get('#warning').innerText.trim().replace('×','').trim(),'存储警告');
  if (mode==='first') {
    check(!Store.loadAll().length && !Evidence.loadDraft(),'必须使用独立空档案');
    await click('#skip-demo');
    await click('#start-contrast');
    await choose('.tv-option[data-choice="1"]');
    await click('#contrast-next');
    check(Evidence.loadDraft().idx===1,'进度未保存');
    return 'PASS 首次启动和离线练习，已记录第一手';
  }
  if (mode==='continue') {
    await click('#continue-draft');
    check(Evidence.loadDraft().idx===1,'未恢复第二手');
    for(let n=0;n<2;n++) {
      await choose('.tv-option[data-choice="2"]');
      await click('#contrast-next');
    }
    check(Store.loadAll().length===1 && !Evidence.loadDraft(),'三手未结算');
    await click('#contrast-back');
    return 'PASS 再次启动后恢复草稿，完成三手并保存';
  }
  check(Store.loadAll().length>0,'没有恢复已存档的三手');
  if(mode==='live' || mode==='missing') {
    check((mode!=='live' || Store.loadAll().length===1) && Store.loadAll().at(-1).details.map(d=>d.paid).join()==='2,4.5,4.5','仅限新建合成样例');
    const before=store();
    check(get('#mentor-why').innerText.includes('AI 教练'),'首页缺少教练入口');
    await click('#mentor-why');
    await click('.mn-ask');
    await wait('.mn-source,.mn-ask:not(:disabled)');
    const result=get('.mn-plan').innerText;
    check(before===store(),'教练改写了训练记录');
    if(mode==='live') check(get('.mn-source') && result.includes('GPT-6.3 Astra · medium ·'),result);
    else {
      check(result.includes('未找到 ChatGPT'),result);
      await click('.mn-back');
      await click('#start-contrast');
      await choose('.tv-option[data-choice="0"]');
      check(Evidence.loadDraft().results.length===1,'断开教练后不能作答');
      await choose('.mn-inline summary');
      await choose('.mn-inline .mn-ask');
      await wait('.view.active .mn-inline .mn-ask:not(:disabled)');
      check(get('.view.active .mn-inline').innerText.includes('未找到 ChatGPT'),'题后教练未正确提示');
      await choose('#contrast-next');
      check(Evidence.loadDraft().idx===1,'断开教练后不能继续练习');
    }
    return 'PASS '+result;
  }
  check(mode==='journey','未知测试');
  for(const view of ['quiz','draws','drill']) {
    await choose('.choice-list [data-open='+view+']');
    get('#'+view+'-count').value='3';
    await choose('#'+view+'-start');
    for(let i=0;i<3;i++){
      await choose('.tv-option:not([disabled])');
      await choose('#'+view+'-next');
    }
    await choose('#'+view+'-back');
  }
  await click('[data-view=tools]');
  await choose('[data-open=library]');
  await click('#return-session');
  await click('[data-view=game]');
  get('#game-hands').value='3';
  await click('#game-start');
  for(let i=0;i<3;i++) {
    await choose('[data-act=fold]');
    await wait('#hand-next');
    check(get('.view.active').innerText.includes('弃牌'),'单手结算');
    await choose('#hand-next');
  }
  await click('#gm-history');
  await choose('.record .r-top');
  check(Store.loadAll().map(r=>r.type).join()==='game,drill,draw,quiz,drill','历史不完整');
  check(document.documentElement.scrollWidth<=innerWidth,'横向溢出');
  return 'PASS 题库、听牌、场景、查阅工具、三手实战和历史';
})().catch(e=>'FAIL '+e.message+' '+e.stack);
