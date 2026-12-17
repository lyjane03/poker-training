/* =========================================================
 * store.js — 数据持久化（localStorage）
 * 记录结构：
 * { id, ts, type:'quiz'|'draw'|'drill'|'range'|'game', ...payload }
 * ========================================================= */
(function () {
  'use strict';

  // ⚠️ 迭代红线：KEY 永远不许改，禁止整体清空存储，
  // 否则用户历史记录会丢。新增功能一律走新 key。
  const KEY = 'poker_trainer_records_v1';
  const BACKUP_KEY = KEY + '_backup';
  const MAX_RECORDS = 500;

  function warn(message) {
    if (window.dispatchEvent && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('storage-warning', { detail: message }));
    } else {
      console.warn(message);
    }
  }

  // 只有缺键代表尚未建档。读取异常不能当作空数组继续追加。
  const INVALID = Symbol('invalid');
  const BLOCKED = Symbol('blocked');
  function readKey(key) {
    let raw;
    try { raw = localStorage.getItem(key); } catch { return BLOCKED; }
    if (raw == null) return null;
    try {
      const records = JSON.parse(raw);
      return Array.isArray(records) && records.every(r => r && typeof r === 'object' && !Array.isArray(r))
        ? records : INVALID;
    } catch {
      return INVALID;
    }
  }

  function readRecords() {
    const main = readKey(KEY);
    if (Array.isArray(main)) return main; // 包括主动清空后的 []
    if (main === BLOCKED) {
      warn('无法读取本地历史，已暂停保存。请检查浏览器存储权限。');
      return null;
    }
    const backup = readKey(BACKUP_KEY);
    if (main === null && backup === null) return [];
    if (Array.isArray(backup) && backup.length) {
      try {
        localStorage.setItem(KEY, JSON.stringify(backup));
        warn('主记录缺失或损坏，已从备份恢复 ' + backup.length + ' 条记录。');
      } catch {
        warn('主记录恢复失败，当前显示备份。请检查本地空间和存储权限。');
      }
      return backup;
    }
    if (main === null && Array.isArray(backup)) return [];
    warn('历史记录和备份无法正常读取，已暂停保存并保留原数据。');
    return null;
  }

  function loadAll() {
    return readRecords() || [];
  }

  function saveAll(records) {
    let json;
    try {
      json = JSON.stringify(records);
      localStorage.setItem(KEY, json);
    } catch {
      warn('本次历史记录未保存，原记录已保留。请检查本地空间和存储权限。');
      return false;
    }
    try {
      localStorage.setItem(BACKUP_KEY, json);
    } catch {
      warn(records.length ? '记录已保存，备份更新失败。请检查本地空间和存储权限。'
        : '历史已清空，但备份未能清空。请检查存储权限后重试。');
      return records.length > 0;
    }
    return true;
  }

  /** 原入口始终追加。V2 提交可按同一次练习去重，不按题号或内容去重。 */
  function add(record, { once = false } = {}) {
    const records = readRecords();
    if (!records) return null;
    if (once && record.sessionId) {
      const saved = records.find(r => r.sessionId === record.sessionId);
      if (saved) return saved;
    }
    record.id = 'r' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    record.ts = Date.now();
    records.unshift(record);
    if (records.length > MAX_RECORDS) records.length = MAX_RECORDS;
    return saveAll(records) ? record : null;
  }

  /** 查询：{ type?, from?: ts, to?: ts } */
  function query(filter) {
    filter = filter || {};
    return loadAll().filter(r => {
      if (filter.type && r.type !== filter.type) return false;
      if (filter.from && r.ts < filter.from) return false;
      if (filter.to && r.ts > filter.to) return false;
      return true;
    });
  }

  function stats() {
    const all = loadAll();
    const quiz = all.filter(r => r.type === 'quiz');
    const game = all.filter(r => r.type === 'game');
    const draw = all.filter(r => r.type === 'draw');
    const quizAvg = quiz.length
      ? Math.round(quiz.reduce((s, r) => s + (r.avgScore || 0), 0) / quiz.length)
      : null;
    const gameAvg = game.length
      ? Math.round(game.reduce((s, r) => s + (r.score || 0), 0) / game.length)
      : null;
    const drawAvg = draw.length
      ? Math.round(draw.reduce((s, r) => s + (r.avgScore || 0), 0) / draw.length)
      : null;
    const drawBest = draw.length
      ? Math.max(...draw.map(r => r.avgScore || 0))
      : null;
    const range = all.filter(r => r.type === 'range');
    const rangeAvg = range.length
      ? Math.round(range.reduce((s, r) => s + (r.avgScore || 0), 0) / range.length)
      : null;
    const drill = all.filter(r => r.type === 'drill');
    const drillAvg = drill.length
      ? Math.round(drill.reduce((s, r) => s + (r.avgScore || 0), 0) / drill.length)
      : null;
    return { total: all.length, quizCount: quiz.length, gameCount: game.length, quizAvg, gameAvg, drawCount: draw.length, drawAvg, drawBest, rangeCount: range.length, rangeAvg, drillCount: drill.length, drillAvg };
  }

  function clear() { return saveAll([]); }

  window.Store = { add, query, loadAll, stats, clear, warn };
})();
