/**
 * 数据持久化层（多数据库适配）
 * ---------------------------------------------------------------
 * 默认 SQLite（Node 22 内置 node:sqlite，零配置）；
 * 设置 DATABASE_URL 即可切到 PostgreSQL / MySQL，业务代码完全不用改：
 *
 *   DATABASE_URL=postgres://user:pass@localhost:5432/burgeria npm start
 *   DATABASE_URL=mysql://user:pass@localhost:3306/burgeria npm start
 *
 * 三种驱动共用 server/sql.js 里的同一份 SQL，只有方言差异单独处理。
 * 表结构：runs（每局战绩）/ matches（联机对战）/ players（玩家档案）
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { currentSeason, isSeason } from '../public/js/shared/season.js';
import { MAX_LEVEL } from '../public/js/shared/progress.js';
import { DIALECTS, MIGRATION_COLUMNS, SQL, schemaStatements, upsertPlayerSql, upsertRushSql, upsertVoyageSql } from './sql.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, '..', 'data');

/* ------------------------------------------------------------------ 选库 */

function pickTarget() {
  const url = process.env.DATABASE_URL || process.env.BURGERIA_DB_URL || '';
  if (/^postgres(ql)?:\/\//i.test(url)) return { kind: 'postgres', url };
  if (/^mysql:\/\//i.test(url)) return { kind: 'mysql', url };
  const file = process.env.BURGERIA_DB_PATH
    || (process.env.BURGERIA_DB && !process.env.BURGERIA_DB.includes('://')
      ? process.env.BURGERIA_DB
      : resolve(DATA_DIR, 'burgeria.db'));
  return { kind: 'sqlite', path: file };
}

const target = pickTarget();
const dialect = DIALECTS[target.kind];

const { createSqliteStore } = await import('./drivers/sqlite.js');
const { createPostgresStore } = await import('./drivers/postgres.js');
const { createMysqlStore } = await import('./drivers/mysql.js');

/**
 * 打开 SQLite：项目目录万一不可写（只读的容器 / 云沙箱），退到系统临时目录，
 * 让服务先跑起来 —— 数据落在临时盘上，重启会回到空库，但不至于开不了机。
 */
async function openSqlite(t) {
  try {
    return await createSqliteStore(t);
  } catch (err) {
    const fallback = resolve(tmpdir(), 'burgeria-data', 'burgeria.db');
    console.warn(`[db] ${t.path} 不可写（${err.code || err.message}），改用 ${fallback}`);
    return createSqliteStore({ ...t, path: fallback });
  }
}

export const store = target.kind === 'postgres'
  ? await createPostgresStore(target)
  : target.kind === 'mysql'
    ? await createMysqlStore(target)
    : await openSqlite(target);

export const dbKind = store.kind;
export const dbLabel = store.label;

/* ------------------------------------------------------------------ 建表 / 迁移 */

const schema = schemaStatements(dialect);
for (const sql of schema) {
  if (sql.startsWith('CREATE TABLE')) await store.exec(sql);
}

/** 老库补列：缺什么补什么，不删档 */
async function ensureColumns() {
  for (const [table, column, ddl] of MIGRATION_COLUMNS) {
    let cols = [];
    if (store.kind === 'sqlite') {
      cols = (await store.all(`PRAGMA table_info(${table})`)).map((c) => c.name);
    } else {
      const row = await store.get(
        `SELECT COUNT(*) AS n FROM information_schema.columns
         WHERE table_schema = ${store.kind === 'mysql' ? 'DATABASE()' : 'current_schema()'}
           AND table_name = ? AND column_name = ?`,
        [table, column]
      );
      const n = Number(row?.n ?? 0);
      if (n > 0) continue;
      await store.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl[store.kind]}`);
      console.log(`[db] 迁移：${table}.${column} 已添加`);
      continue;
    }
    if (!cols.includes(column)) {
      await store.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl[store.kind]}`);
      console.log(`[db] 迁移：${table}.${column} 已添加`);
    }
  }
}
await ensureColumns();

// Old databases may not have runs.season until the migration above has completed.
for (const sql of schema) {
  if (!sql.startsWith('CREATE INDEX')) continue;
  try {
    await store.exec(dialect.indexIfNotExists
      ? sql.replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS') : sql);
  } catch (err) {
    if (err.code !== 'ER_DUP_KEYNAME') throw err;
  }
}

console.log(`  🗄  数据库：${store.kind}  →  ${store.label}`);

/* ------------------------------------------------------------------ 业务 */

const now = () => new Date().toISOString();

const clampInt = (v, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const cleanName = (v) =>
  String(v ?? '匿名厨师').replace(/[<>&"']/g, '').trim().slice(0, 16) || '匿名厨师';

/** 叠堡单独计榜，不给经营档加钱、涨经验或改动赛季排名。 */
export async function saveRush(day, name, score) {
  const player = cleanName(name);
  await store.run(upsertRushSql(dialect), [day, player, score]);
  const row = await store.get(SQL.dailyRank, [day, player]);
  return { rank: Number(row.place), best: Number(row.score) };
}

export const rushBoard = (day) => store.all(SQL.dailyBoard, [day]);

export const voyageBoard = route => store.all(SQL.voyageBoard, [route]);

export async function saveVoyage(route, name, result) {
  const player = cleanName(name);
  await store.run(upsertVoyageSql(dialect), [route, player, result.score, result.stars]);
  const row = await store.get(SQL.voyageRank, [route, player]);
  return { rank: Number(row.place), best: Number(row.score), bestStars: Number(row.stars) };
}

/** 提交一局战绩，返回本局在本赛季的排名 */
export async function addRun(payload = {}) {
  const player = cleanName(payload.player);
  const mode = payload.mode === 'duel' ? 'duel' : 'solo';
  const score = clampInt(payload.score, 0, 99999);
  const money = clampInt(payload.money, 0, 999999);
  const orders = clampInt(payload.orders, 0, 9999);
  const day = clampInt(payload.day, 1, 999);
  const bestCombo = clampInt(payload.bestCombo, 0, 9999);
  const accuracy = Math.min(1, Math.max(0, Number(payload.accuracy) || 0));
  const duration = clampInt(payload.durationMs, 0, 86_400_000);
  const level = clampInt(payload.level ?? 1, 1, MAX_LEVEL);
  const xp = clampInt(payload.xp ?? 0, 0, 999_999);
  const title = String(payload.title || '').slice(0, 16);
  const turnovers = clampInt(payload.turnovers ?? 0, 0, 9999);
  const season = isSeason(payload.season) ? payload.season : currentSeason();
  const upgrades = JSON.stringify(
    Array.isArray(payload.upgrades) ? payload.upgrades.slice(0, 12).map(String) : []
  );
  const ts = now();

  await store.run(SQL.insertRun, [
    player, mode, score, money, orders, day, bestCombo, accuracy, upgrades,
    duration, ts, level, xp, title, season, turnovers,
  ]);
  await store.run(upsertPlayerSql(dialect), [player, score, money, ts, ts, level, xp, title]);

  const rank = await store.get(SQL.rankOf, [mode, season, score]);
  return { ok: true, player, score, mode, season, level, title, rank: Number(rank?.r ?? 1) };
}

/** 排行榜：season 传 'all' 看历史总榜，传具体赛季看本赛季 */
export async function leaderboard(mode = 'solo', limit = 10, season = 'current') {
  const m = mode === 'duel' ? 'duel' : 'solo';
  const s = season === 'all' ? '' : (isSeason(season) ? season : currentSeason());
  return store.all(SQL.topRuns, [m, s, s, clampInt(limit, 1, 50)]);
}

/** 有战绩的赛季列表 */
export async function seasonList(limit = 8) {
  const rows = await store.all(SQL.seasons, [clampInt(limit, 1, 24)]);
  return rows.map((r) => ({
    season: r.season,
    runs: Number(r.runs) || 0,
    best: Number(r.best) || 0,
    players: Number(r.players) || 0,
  }));
}

export async function playerHistory(name, limit = 5) {
  return store.all(SQL.playerRuns, [cleanName(name), clampInt(limit, 1, 20)]);
}

export async function stats() {
  const row = (await store.get(SQL.stats)) || {};
  const out = {};
  for (const k of ['runs', 'players', 'matches', 'best_score', 'burgers']) {
    out[k] = Number(row[k] ?? 0) || 0;
  }
  out.avg_level = Number(row.avg_level ?? 1) || 1;
  return out;
}

/* ------------------------------------------------------------------ 埋点 */

const EVENT_KINDS = new Set(['boot', 'start', 'day', 'bankrupt', 'quit']);

/**
 * 记一条行为事件。只收五个节点，不收点击、不收路径 ——
 * 目的是回答「来了多少人 / 第几天走 / 是没钱了还是口碑塌了」，
 * 而不是做行为画像。玩家名沿用战绩表里的昵称，不额外收集任何身份信息。
 */
export async function addEvent(payload = {}) {
  const kind = EVENT_KINDS.has(payload.kind) ? payload.kind : null;
  if (!kind) return { ok: false, error: 'unknown kind' };
  const player = cleanName(payload.player);
  const day = clampInt(payload.day ?? 1, 1, 999);
  const value = clampInt(payload.value ?? 0, -999999, 999999);
  const season = isSeason(payload.season) ? payload.season : currentSeason();
  await store.run(SQL.insertEvent, [player, kind, day, value, now(), season]);
  return { ok: true, kind };
}

/**
 * 埋点汇总：每种事件的总量、最近 24 小时量、涉及的玩家数；
 * 留存只按「来自 boot 事件的不同自然日」算，简单、可解释、不依赖 cookie。
 */
export async function eventSummary() {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const rows = await store.all(SQL.eventCounts, [since]);
  const kinds = {};
  for (const r of rows) {
    kinds[r.kind] = {
      total: Number(r.total) || 0,
      players: Number(r.players) || 0,
      recent: Number(r.recent) || 0,
    };
  }

  const visits = await store.all(SQL.visitDays, []);
  const multi = visits.filter((v) => Number(v.days) > 1).length;
  const retention = visits.length ? Math.round((multi / visits.length) * 1000) / 10 : 0;

  const funnel = (await store.all(SQL.dailyFunnel, [7])).map((r) => ({
    day: r.day,
    started: Number(r.started) || 0,
    reached_day: Number(r.reached_day) || 0,
    bankrupt: Number(r.bankrupt) || 0,
  }));

  return { kinds, visitors: visits.length, returning: multi, retention, funnel };
}

/** 当天（UTC 自然日）的开局 / 结算 / 倒闭数，面板上直接显示 */
export async function todayFlow() {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await store.all(SQL.dailyFunnel, [1]);
  const row = rows[0] && rows[0].day === today ? rows[0] : null;
  return {
    day: today,
    started: Number(row?.started) || 0,
    reached_day: Number(row?.reached_day) || 0,
    bankrupt: Number(row?.bankrupt) || 0,
  };
}

export async function recordMatch({ room, winner, scoreA, scoreB, rounds, durationMs, season }) {
  await store.run(SQL.insertMatch, [
    String(room).slice(0, 40),
    String(winner).slice(0, 32),
    clampInt(scoreA, 0, 99999),
    clampInt(scoreB, 0, 99999),
    clampInt(rounds, 0, 99),
    clampInt(durationMs, 0, 86_400_000),
    now(),
    isSeason(season) ? season : currentSeason(),
  ]);
}

export async function recentMatches(limit = 5) {
  const rows = await store.all(SQL.recentMatches, [clampInt(limit, 1, 20)]);
  return rows.map((r) => ({
    ...r,
    score_a: Number(r.score_a) || 0,
    score_b: Number(r.score_b) || 0,
    rounds: Number(r.rounds) || 0,
  }));
}
