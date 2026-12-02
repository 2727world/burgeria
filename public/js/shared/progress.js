/**
 * 玩家成长：经验、等级、称号与等级加成
 * 纯函数，前端存档与后端入库共用同一套曲线。
 */

export const MAX_LEVEL = 30;

/** 升到下一级需要多少经验（当前等级 → 下一级） */
export function xpNeed(level = 1) {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
  return Math.round(160 + (lv - 1) * 120);
}

/** 等级称号 */
export const TITLES = [
  { from: 1, name: '街头小摊' },
  { from: 3, name: '新手厨师' },
  { from: 6, name: '掌勺' },
  { from: 10, name: '主厨' },
  { from: 15, name: '名厨' },
  { from: 21, name: '传奇主厨' },
];

export function titleOf(level = 1) {
  let out = TITLES[0].name;
  for (const t of TITLES) if (level >= t.from) out = t.name;
  return out;
}

/**
 * 等级带来的经营加成：
 * - 每级 小费 +2%、顾客耐心 +1%（累计）
 * - 每 3 级 同时接单 +1
 */
export function levelPerks(level = 1) {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
  return {
    tip: 0.02 * (lv - 1),
    patience: 0.01 * (lv - 1),
    queue: Math.floor((lv - 1) / 3),
  };
}

/** 出餐一次获得多少经验：做得越好给得越多 */
export function serveXp(score = 0, { exact = false } = {}) {
  const base = 6 + Math.round(Math.max(0, Math.min(100, score)) * 0.2);
  return base + (score >= 95 ? 4 : 0) + (exact ? 2 : 0);
}

/** 一天结束的额外经验（打完一整天、没流失客人都有奖励） */
export function dayXp({ served = 0, lost = 0, day = 1 } = {}) {
  const clean = lost === 0 ? 25 : 0;
  return Math.round(served * 4 + day * 6 + clean);
}

/**
 * 结算经验：处理连续升级。
 * @returns {{level:number, xp:number, gained:number, levels:number[], overflow:number}}
 */
export function gainXp(state = {}, amount = 0) {
  let level = Math.max(1, Math.min(MAX_LEVEL, Math.round(state.level || 1)));
  let xp = Math.max(0, Math.round(state.xp || 0)) + Math.max(0, Math.round(amount));
  const levels = [];
  while (level < MAX_LEVEL && xp >= xpNeed(level)) {
    xp -= xpNeed(level);
    level += 1;
    levels.push(level);
  }
  if (level >= MAX_LEVEL) xp = Math.min(xp, xpNeed(MAX_LEVEL));
  return { level, xp, gained: Math.max(0, Math.round(amount)), levels };
}

/** 当前等级的进度（0~1），满级恒为 1 */
export function levelProgress(level = 1, xp = 0) {
  if (level >= MAX_LEVEL) return 1;
  return Math.max(0, Math.min(1, xp / xpNeed(level)));
}
