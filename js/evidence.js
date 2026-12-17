/* V2 练习证据。历史仍由 Store 追加，草稿、收藏和偏好独立保存。 */
(function () {
  'use strict';

  const { Store } = window;
  const TYPES = ['quiz', 'draw', 'drill', 'range', 'game'];
  const DRAFT = 'poker_trainer_draft_v1';
  const FAVORITES = 'poker_trainer_favorites_v1';
  const PREFERENCES = 'poker_trainer_preferences_v1';
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const validId = id => typeof id === 'string' && id.trim().length > 0;
  const validIndex = n => Number.isSafeInteger(n) && n >= 0;
  const validRef = ref => object(ref) && validId(ref.sessionId) && validIndex(ref.index) &&
    (ref.decision == null || validIndex(ref.decision));
  const validDraft = d => object(d) && validId(d.sessionId) && TYPES.includes(d.type) && d.type !== 'game';
  const validFavorites = refs => Array.isArray(refs) && refs.every(validRef);
  const bool = value => typeof value === 'boolean' ? value : null;

  // 从开始到提交重用同一个 sessionId，包括刷新后恢复。不同组可有相同题目。
  function newSession() {
    return window.crypto?.randomUUID?.() ||
      's' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2);
  }

  function commit(record) {
    if (!validId(record?.sessionId) || !TYPES.includes(record.type) ||
        !Array.isArray(record.details) || !record.details.length || !record.details.every(object)) {
      Store.warn('缺少有效的练习编号或明细，本次记录未保存。');
      return null;
    }
    const saved = Store.add({ ...record, v: 2 }, { once: true });
    if (saved && record.type !== 'game') clearDraft(record.sessionId);
    return saved;
  }

  // 只读投影。缺证据保留 null，不能从分数、题型推断是否独立完成或用时。
  // index 是 details 下标；decision 是该手 reviews 下标。二者从零开始。
  function read(record) {
    if (!TYPES.includes(record?.type) || !Array.isArray(record.details)) return [];
    const sessionId = record.sessionId || record.id;
    const rows = [];
    record.details.forEach((detail, index) => {
      if (!object(detail)) return;
      const append = (review, decision) => {
        const item = review || detail;
        rows.push({
          ref: validId(sessionId) ? { sessionId, index, decision } : null,
          type: record.type, v: record.v ?? null, detail, review,
          answered: bool(item.answered), timedOut: bool(item.timedOut),
          hintUsed: bool(item.hintUsed), timed: bool(item.timed ?? record.timed),
          elapsedMs: Number.isFinite(item.elapsedMs) && item.elapsedMs >= 0 ? item.elapsedMs : null
        });
      };
      if (record.type === 'game' && Array.isArray(detail.reviews) && detail.reviews.length) {
        detail.reviews.forEach((review, decision) => {
          if (object(review)) append(review, decision);
        });
      } else {
        append(null, null);
      }
    });
    return rows;
  }

  // 盲答只传此结果。read 的明细包含原选、评分和结算，不能用作盲答或模型输入。
  function context(record, ref) {
    if (!validRef(ref) || ref.decision == null || record?.type !== 'game' ||
        ref.sessionId !== (record.sessionId || record.id)) return null;
    const action = record.details?.[ref.index]?.reviews?.[ref.decision]?.action;
    return action ? window.Game?.decisionContext(action) ?? null : null;
  }

  // 辅助存储：空键用初值，损坏或禁读则阻止读改写，保留原内容。
  const FAILED = Symbol('failed');
  function get(key, label, initial, valid) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return initial;
      const data = JSON.parse(raw);
      if (valid(data)) return data;
    } catch {
      // 读取受限与格式损坏都不能用默认值覆盖。
    }
    Store.warn(label + '无法读取，已保留原数据。');
    return FAILED;
  }

  function put(key, label, data) {
    try {
      if (data === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(data));
      return true;
    } catch {
      Store.warn(label + (data === null ? '未能移除' : '未能保存') + '，请检查本地空间和存储权限。');
      return false;
    }
  }

  const draft = () => get(DRAFT, '练习草稿', null, validDraft);
  function loadDraft() {
    const data = draft();
    if (!data || data === FAILED) return null;
    // 主键已写成功但尚未移除草稿时关闭了页面，重开不能再次邀请作答。
    return Store.loadAll().some(r => r.sessionId === data.sessionId) ? null : data;
  }

  function saveDraft(data) {
    if (!validDraft(data)) {
      Store.warn('练习草稿未保存，请检查练习类型和编号。');
      return false;
    }
    const previous = draft();
    if (previous === FAILED) return false;
    if (previous && previous.sessionId !== data.sessionId &&
        !Store.loadAll().some(r => r.sessionId === previous.sessionId)) {
      Store.warn('还有另一组未完成的练习，已保留原草稿。请先继续或结束那一组。');
      return false;
    }
    return put(DRAFT, '练习草稿', data);
  }

  function clearDraft(sessionId) {
    const data = draft();
    if (data === FAILED) return false;
    if (!data) return true;
    return data.sessionId === sessionId && put(DRAFT, '练习草稿', null);
  }

  // 收藏只存定位信息，过期引用留给复盘页标注；不复制历史里的牌局或点评。
  const refs = () => get(FAVORITES, '收藏', [], validFavorites);
  const same = (a, b) => a.sessionId === b.sessionId && a.index === b.index &&
    (a.decision ?? null) === (b.decision ?? null);

  function favorites() {
    const items = refs();
    return items === FAILED ? [] : items;
  }

  function isFavorite(ref) {
    return validRef(ref) && favorites().some(item => same(item, ref));
  }

  function setFavorite(ref, on) {
    if (!validRef(ref) || typeof on !== 'boolean') {
      Store.warn('缺少有效的题目或决策编号，收藏未更新。');
      return false;
    }
    const items = refs();
    if (items === FAILED) return false;
    const i = items.findIndex(item => same(item, ref));
    if (on === (i >= 0)) return true;
    if (on) items.unshift({ sessionId: ref.sessionId, index: ref.index, decision: ref.decision ?? null });
    else items.splice(i, 1);
    return put(FAVORITES, '收藏', items);
  }

  const clearFavorites = () => put(FAVORITES, '收藏', null);
  const prefs = () => get(PREFERENCES, '偏好设置', {}, object);
  function preferences() {
    const data = prefs();
    return data === FAILED ? {} : data;
  }

  function setPreferences(patch) {
    if (!object(patch)) {
      Store.warn('偏好设置格式不正确，未保存。');
      return false;
    }
    const data = prefs();
    return data !== FAILED && put(PREFERENCES, '偏好设置', { ...data, ...patch });
  }

  window.Evidence = {
    newSession, commit, read, context, saveDraft, loadDraft, clearDraft,
    favorites, isFavorite, setFavorite, clearFavorites, preferences, setPreferences
  };
})();
