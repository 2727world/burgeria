/**
 * 赛季：按自然季度切分（1-3 月 S1、4-6 月 S2、7-9 月 S3、10-12 月 S4）
 * 前后端共用，保证"本赛季"的判定一致。
 */

export function seasonOf(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return seasonOf(new Date());
  return `${d.getUTCFullYear()}-S${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

export function currentSeason() {
  return seasonOf(new Date());
}

/** 赛季起止（UTC） */
export function seasonRange(season = currentSeason()) {
  const m = /^(\d{4})-S([1-4])$/.exec(String(season));
  if (!m) return null;
  const year = Number(m[1]);
  const q = Number(m[2]);
  const startMonth = (q - 1) * 3;
  const start = new Date(Date.UTC(year, startMonth, 1));
  const end = new Date(Date.UTC(year, startMonth + 3, 1));
  return { start, end, year, quarter: q };
}

/** 展示用：2026-S4 → 2026 第 4 季 */
export function seasonLabel(season = currentSeason()) {
  const m = /^(\d{4})-S([1-4])$/.exec(String(season));
  return m ? `${m[1]} 第 ${m[2]} 季` : String(season);
}

/** 赛季还剩多少天（用于"赛季倒计时"提示） */
export function seasonDaysLeft(season = currentSeason(), now = new Date()) {
  const range = seasonRange(season);
  if (!range) return 0;
  return Math.max(0, Math.ceil((range.end.getTime() - now.getTime()) / 86_400_000));
}

export function isSeason(value) {
  return /^\d{4}-S[1-4]$/.test(String(value));
}
