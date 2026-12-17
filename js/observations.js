/* 复盘的可核对事实。保留每次选择，观察与错题本的历史最高分互相独立。 */
(function () {
  'use strict';
  const { Evidence } = window;
  const names = { math:'数学基础', strategy:'策略理解', speed:'限时决策', opponent:'针对对手调整' };
  const exercises = {
    math:['听牌与赔率','draws'], strategy:['对比不同翻牌','contrast',{variant:'flop'}],
    speed:['限时练三手','contrast',{variant:'flop',timed:true}], opponent:['同牌换对手','contrast',{variant:'opponent'}]
  };
  const empty = {
    math:'数补牌、估算命中率或比较底池赔率。', strategy:'练习选牌、下注尺度或圈选范围。',
    speed:'在规定时间内作答，超时单列。', opponent:'翻牌不变，只改变对手的行动倾向。'
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]));

  function status(row) {
    if (row.timedOut === true) return '超时';
    if (row.answered === false) return '未作答';
    if (row.v !== 2 || row.answered !== true || row.timedOut !== false ||
        row.timed === null || row.hintUsed === null) return '信息不全';
    return row.hintUsed ? '用过提示' : '独立完成';
  }

  // 同一口径内才统计分子分母。计时与不限时分开，同一题的多次作答均保留。
  function topic({type,detail:d}) {
    if (type === 'draw') {
      const street = {flop:'翻牌圈',turn:'转牌圈'}[d.street];
      const subject = {outs:'数补牌',rule:'二四法则',odds:'赔率决策'}[d.type];
      return street && subject && street + ' · ' + subject;
    }
    if (type === 'range') {
      const action = window.RangeCore.ACTIONS.find(a=>a.key === d.actionKey);
      return action && window.RangeCore.POSITIONS.includes(d.posKey) && d.posKey + ' · ' + action.label;
    }
    if (type === 'quiz') return d.category && d.difficulty && d.category + ' · ' + d.difficulty + ' 星';
    if (d.cat === 'contrast') return {flop:'只换翻牌',transfer:'陌生牌面',opponent:'只换对手'}[d.variant];
    return {preflop:'翻牌前',cbet:'持续下注',defense:'防守反击',river:'河牌决断',odds:'赔率全下'}[d.cat];
  }

  function summarize(records, days, now = Date.now()) {
    const sets = Object.fromEntries(Object.keys(names).map(key=>[key,new Map()]));
    for (const record of records) {
      if (record.v !== 2 || record.type === 'game' || !Number.isFinite(record.ts) ||
          record.ts > now || days !== 'all' && record.ts < now - Number(days) * 864e5) continue;
      for (const row of Evidence.read(record)) {
        const {type,detail:d,timed,ref} = row;
        const title = topic(row);
        if (!title || !ref || timed === null) continue;
        const dimension = type === 'draw' ? 'math' :
          type === 'drill' && d.cat === 'contrast' && d.variant === 'opponent' ? 'opponent' : 'strategy';
        const state = status(row);
        const ok = type === 'range' ? (Number.isFinite(d.score) ? d.score >= 80 : null) : d.ok;
        const label = (timed ? '限时' : '不限时') + ' · ' + title;
        for (const key of timed ? [dimension,'speed'] : [dimension]) {
          const id = type + ':' + label;
          if (!sets[key].has(id)) sets[key].set(id, {label, type, events:[]});
          sets[key].get(id).events.push({ref,state,ok,ts:record.ts,unit:d.cat === 'contrast' ? '手' : '题'});
        }
      }
    }
    return Object.fromEntries(Object.entries(sets).map(([k,map])=>[k,[...map.values()]]));
  }

  function counts(group) {
    const n = label => group.events.filter(e=>e.state === label).length;
    const independent = group.events.filter(e=>e.state === '独立完成' && typeof e.ok === 'boolean');
    const criterion = group.type === 'draw' ? '正确' : group.type === 'range' ? '达到 80 分' : '符合题目建议';
    const facts = [independent.length ? independent.filter(e=>e.ok).length + '/' + independent.length +
      ' 次独立作答' + criterion : '暂无可核对的独立成绩'];
    for (const s of ['用过提示','超时','未作答','信息不全']) if (n(s)) facts.push(s + ' ' + n(s) + ' 次');
    return facts.join('，');
  }

  function render(node, records, days, locate) {
    const groups = summarize(records, days);
    const refs = [];
    node.innerHTML = Object.entries(groups).map(([key,list])=>{
      const [first] = list;
      const detail = first ? `<details><summary>查看依据</summary>
        ${list.map(g=>`<p>${esc(g.label)} · ${counts(g)}</p>
          ${g.events.slice(0,5).map(event=>{
            const date = new Date(event.ts);
            return `<button class="gold-link" data-evidence="${refs.push(event.ref)-1}">${date.getMonth()+1}/${date.getDate()} · 第 ${event.ref.index+1} ${event.unit} · ${event.state} ›</button>`;
          }).join('')}${g.events.length>5 ? '<small>仅列最近 5 次入口，其余见历史记录。</small>' : ''}`).join('')}
        </details>` : '';
      return `<section class="h-dimension" data-dimension="${key}">
        <h3>${names[key]}</h3><b>${first ? esc(first.label) : '有待观察'}</b>
        <div>${first ? counts(first) : empty[key]}${detail}<div data-observe="${key}" data-days="${days}"></div></div>
        <button class="gold-link" data-exercise="${key}">${exercises[key][0]}<span aria-hidden="true">›</span></button></section>`;
    }).join('');
    document.querySelectorAll('#h-observed [data-exercise]').forEach(btn=>btn.onclick = () => {
      const [,view,options] = exercises[btn.dataset.exercise];
      window.App.switchView(view,options);
    });
    document.querySelectorAll('#h-observed [data-evidence]').forEach(btn=>btn.onclick = () => locate(refs[btn.dataset.evidence]));
    document.querySelectorAll('#h-observed [data-observe]').forEach(el => window.Mentor?.observe?.(el,el.dataset.observe));
  }
  window.Observations = { render, summarize, status, counts };
})();
