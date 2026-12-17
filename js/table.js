// 只读牌局。调用方只传当时可见的牌、以 BB 计的金额和纯文本日志。
// layout 的两个片段及 panel 的 bodyHtml / footerHtml 只接收调用方构造的可信 HTML。
(function () {
  'use strict';

  const positions = { BTN: '按钮位', SB: '小盲位', BB: '大盲位', UTG: '前位', MP: '中位', CO: '后位' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const money = value => Number.isFinite(value) ? `${Number(value.toFixed(2))} BB` : '';

  function card(code) {
    if (!/^[2-9TJQKA][shdc]$/.test(code)) return '';
    const { text, color } = window.PokerCore.cardDisplay(code);
    const corner = `<span class="tv-corner" aria-hidden="true"><span class="rank">${text[0]}</span><span class="suit">${text[1]}</span></span>`;
    return `<span class="pcard tv-card ${color}" role="img" aria-label="${text}">${corner}<span class="tv-pip" aria-hidden="true">${text[1]}</span>${corner}</span>`;
  }

  function seatHtml(s, dealer, actor, hole) {
    const hero = s.idx === 0;
    const acting = actor === s.idx && !s.folded && !s.allIn;
    const pos = esc(s.position);
    const short = Object.hasOwn(positions, s.position);
    const label = short ? positions[s.position] : pos;
    const stack = money(s.stack);
    const player = [s.name, s.styleName].filter(Boolean).map(esc).join(' · ');
    const shown = hero ? hole : s.folded ? [] : s.hole || [];
    const action = s.folded ? '弃牌' : [s.action, s.allIn && !s.action?.includes('全下') && '全下'].filter(Boolean).join(' · ');
    const extra = !s.folded && s.bet > 0 && money(s.bet);
    const classes = ['club-seat', hero ? 'tv-hero' : 'tv-foe', s.folded && 'folded', acting && 'to-act'].filter(Boolean).join(' ');
    return `<div class="${classes}" data-seat="${esc(s.idx)}" data-position="${pos}"${acting ? ' aria-current="true"' : ''}>
      ${shown.length ? `<div class="tv-hole">${shown.map(card).join('')}</div>` :
        !hero && !s.folded ? '<div class="tv-backs" aria-hidden="true"><i></i><i></i></div>' : ''}
      <div class="tv-badge">
        <span class="tv-position">${hero ? pos ? '你在' : '你' : ''}${label}<b>${short ? pos : ''}</b></span>
        ${!hero && player ? `<span class="tv-player">${player}</span>` : ''}
        ${stack && (!s.folded || hero) ? `<strong class="tv-stack">${stack}</strong>` : ''}
        ${s.idx === dealer ? '<span class="dealer-marker" aria-label="庄家">D</span>' : ''}
        ${acting ? '<span class="tv-turn">行动中</span>' : ''}
      </div>
      ${action || extra ? `<div class="tv-action${extra ? ' tv-bet' : ''}">${action ? `<span>${esc(action)}</span>` : ''}${extra ? `<span>本街 ${extra}</span>` : ''}</div>` : ''}
    </div>`;
  }

  function render({ hole, board = [], pot, seats = [], dealer, actor, log = [], street, review = false } = {}) {
    const hero = seats.find(s => s.idx === 0);
    const others = seats.filter(s => s.idx !== 0);
    const live = others.filter(s => !s.folded);
    const lines = Array.isArray(log) ? log : [log];
    const title = seats.length === 6 ? '六人桌' : '';
    const heroCards = hole || hero?.hole || [];
    const amount = money(pot);
    return `<div class="tv-stage">
      <div class="club-felt tv-felt${live.length <= 1 ? ' tv-duel' : ''}">
        <div class="tv-rail" aria-hidden="true"></div>
        <div class="tv-meta">
          <div class="table-info">${street ? `<strong>${esc(street)}</strong>` : ''}${title ? `<span>${title}</span><span>${live.length + (hero && !hero.folded ? 1 : 0)} 人在池</span>` : ''}</div>
          ${lines.length ? `<details class="tv-log"><summary aria-label="行动记录"><span>行动记录</span></summary><ol>${lines.map(line => `<li>${esc(line)}</li>`).join('')}</ol></details>` : ''}
        </div>
        ${hero || heroCards.length ? seatHtml(hero || { idx: 0 }, dealer, actor, heroCards) : ''}
        <div class="tv-foes">${others.map(s => seatHtml(s, dealer, actor)).join('')}</div>
        <div class="board-area tv-board" aria-label="底池与公共牌">
          ${amount ? `<div class="tv-pot"><i aria-hidden="true"></i>底池<strong>${amount}</strong></div>` : ''}
          ${board.length ? `<div class="tv-community" data-count="${board.length}"${review ? ' data-coach-board' : ''}>${board.map(card).join('')}</div>` : ''}
        </div>
      </div></div>`;
  }

  function layout(tableHtml, panelHtml) {
    return `<div class="tv-layout"><div class="tv-table">${tableHtml}</div><div class="tv-panel">${panelHtml}</div></div>`;
  }

  function options(items) {
    return `<div class="tv-options">${items.map((item, i) => {
      const { label, detail, disabled } = typeof item === 'string' ? { label: item } : item;
      return `<button type="button" class="tv-option" data-choice="${i}"${disabled ? ' disabled' : ''}><kbd>${i + 1}</kbd><span>${esc(label)}</span>${detail ? `<small>${esc(detail)}</small>` : ''}</button>`;
    }).join('')}</div>`;
  }

  function panel({ eyebrow, title, description, bodyHtml = '', options: items, footerHtml = '' }) {
    return `<div class="tv-decision">
      ${eyebrow ? `<div class="tv-eyebrow">${esc(eyebrow)}</div>` : ''}
      ${title ? `<h2 class="tv-title">${esc(title)}</h2>` : ''}
      ${description ? `<p class="tv-description">${esc(description)}</p>` : ''}
      ${bodyHtml}${items?.length ? options(items) : ''}
      ${footerHtml ? `<div class="tv-footer">${footerHtml}</div>` : ''}
    </div>`;
  }

  // 每次挂载仅接受一次选择。视图离开时可提前解绑，输入或弹窗期间保留默认行为。
  const bindings = new WeakMap();
  function bindOptions(root, onChoice) {
    bindings.get(root)?.();
    const group = root.querySelector('.tv-options');
    const controller = new AbortController();
    const stop = () => controller.abort();
    if (!group) return stop;
    bindings.set(root, stop);
    group.addEventListener('click', event => {
      const button = event.target.closest('.tv-option');
      if (!button || button.disabled) return;
      stop();
      onChoice(Number(button.dataset.choice));
    }, { signal: controller.signal });
    document.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !/^[1-9]$/.test(event.key) ||
          event.target.isContentEditable || event.target.closest?.('input,textarea,select,[role="textbox"]') ||
          document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])') || !group.getClientRects().length) return;
      const button = group.querySelector(`[data-choice="${Number(event.key) - 1}"]`);
      if (!button || button.disabled) return;
      event.preventDefault();
      button.click();
    }, { signal: controller.signal });
    return stop;
  }

  window.TableView = { render, layout, card, options, panel, bindOptions };
})();
