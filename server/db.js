/**
 * 数据持久化层 —— 基于 Node 22 内置 node:sqlite
 * 表结构：runs（每局战绩）/ matches（联机对战记录）/ players（玩家档案）
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentSeason, isSeason } from '../public/js/shared/season.js';
import { MAX_LEVEL } from '../public/js/shared/progress.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, '..', 'data');
const DB_PATH = process.env.BURGERIA_DB || resolve(DATA_DIR, 'burgeria.db');

mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    name        TEXT PRIMARY KEY,
    runs        INTEGER NOT NULL DEFAULT 0,
    best_score  INTEGER NOT NULL DEFAULT 0,
    total_money INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    last_seen   TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS runs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    player      TEXT NOT NULL,
    mode        TEXT NOT NULL DEFAULT 'solo',
    score       INTEGER NOT NULL DEFAULT 0,
    money       INTEGER NOT NULL DEFAULT 0,
    orders      INTEGER NOT NULL DEFAULT 0,
    day         INTEGER NOT NULL DEFAULT 1,
    best_combo  INTEGER NOT NULL DEFAULT 0,
    accuracy    REAL NOT NULL DEFAULT 0,
    upgrades    TEXT NOT NULL DEFAULT '[]',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_runs_mode_score ON runs(mode, score DESC);

  CREATE TABLE IF NOT EXISTS matches (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    room        TEXT NOT NULL,
    winner      TEXT NOT NULL,
    score_a     INTEGER NOT NULL DEFAULT 0,
    score_b     INTEGER NOT NULL DEFAULT 0,
    rounds      INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL
  );
`);

/**
 * 轻量迁移：老库直接 ALTER 补列，不用删档。
 * 每次加字段只要往这里追加一条即可。
 */
const COLUMNS = [
  ['players', 'level', "INTEGER NOT NULL DEFAULT 1"],
  ['players', 'xp', "INTEGER NOT NULL DEFAULT 0"],
  ['players', 'title', "TEXT NOT NULL DEFAULT ''"],
  ['runs', 'level', "INTEGER NOT NULL DEFAULT 1"],
  ['runs', 'xp', "INTEGER NOT NULL DEFAULT 0"],
  ['runs', 'title', "TEXT NOT NULL DEFAULT ''"],
  ['runs', 'season', "TEXT NOT NULL DEFAULT ''"],
  ['runs', 'turnovers', "INTEGER NOT NULL DEFAULT 0"],
  ['matches', 'season', "TEXT NOT NULL DEFAULT ''"],
];

function ensureColumns() {
  for (const [table, column, ddl] of COLUMNS) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
      console.log(`[db] 迁移：${table}.${column} 已添加`);
    }
  }
}
ensureColumns();

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_runs_season ON runs(season, mode, score DESC);
`);

const now = () => new Date().toISOString();

const stmt = {
  insertRun: db.prepare(`
    INSERT INTO runs (player, mode, score, money, orders, day, best_combo, accuracy, upgrades,
                      duration_ms, created_at, level, xp, title, season, turnovers)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  topRuns: db.prepare(`
    SELECT player, score, money, orders, day, best_combo, accuracy, mode, created_at,
           level, xp, title, season
    FROM runs
    WHERE mode = ? AND (? = '' OR season = ?)
    ORDER BY score DESC, money DESC, id ASC
    LIMIT ?
  `),
  playerRuns: db.prepare(`
    SELECT score, money, day, created_at, level, title, season FROM runs
    WHERE player = ? ORDER BY id DESC LIMIT ?
  `),
  upsertPlayer: db.prepare(`
    INSERT INTO players (name, runs, best_score, total_money, created_at, last_seen, level, xp, title)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      runs        = runs + 1,
      best_score  = MAX(best_score, excluded.best_score),
      total_money = total_money + excluded.total_money,
      last_seen   = excluded.last_seen,
      level       = MAX(level, excluded.level),
      xp          = CASE WHEN excluded.level >= level THEN excluded.xp ELSE xp END,
      title       = CASE WHEN excluded.level >= level THEN excluded.title ELSE title END
  `),
  stats: db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM runs)                          AS runs,
      (SELECT COUNT(*) FROM players)                        AS players,
      (SELECT COUNT(*) FROM matches)                        AS matches,
      (SELECT IFNULL(MAX(score), 0) FROM runs)              AS best_score,
      (SELECT IFNULL(SUM(orders), 0) FROM runs)             AS burgers,
      (SELECT IFNULL(ROUND(AVG(level), 1), 1) FROM players) AS avg_level
  `),
  insertMatch: db.prepare(`
    INSERT INTO matches (room, winner, score_a, score_b, rounds, duration_ms, created_at, season)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),
  recentMatches: db.prepare(`
    SELECT winner, score_a, score_b, rounds, created_at, season
    FROM matches ORDER BY id DESC LIMIT ?
  `),
  seasons: db.prepare(`
    SELECT season, COUNT(*) AS runs, MAX(score) AS best, COUNT(DISTINCT player) AS players
    FROM runs WHERE season <> ''
    GROUP BY season ORDER BY season DESC LIMIT ?
  `),
};

const clampInt = (v, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const cleanName = (v) =>
  String(v ?? '匿名厨师').replace(/[<>&"']/g, '').trim().slice(0, 16) || '匿名厨师';

export function addRun(payload = {}) {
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

  stmt.insertRun.run(
    player, mode, score, money, orders, day, bestCombo, accuracy, upgrades,
    duration, ts, level, xp, title, season, turnovers
  );
  stmt.upsertPlayer.run(player, score, money, ts, ts, level, xp, title);

  const rank = db
    .prepare('SELECT COUNT(*) + 1 AS r FROM runs WHERE mode = ? AND season = ? AND score > ?')
    .get(mode, season, score);
  return { ok: true, player, score, mode, season, level, title, rank: rank.r };
}

/** 排行榜：season 传 'all' 看历史总榜，传具体赛季看本赛季 */
export function leaderboard(mode = 'solo', limit = 10, season = 'current') {
  const m = mode === 'duel' ? 'duel' : 'solo';
  const s = season === 'all' ? '' : (isSeason(season) ? season : currentSeason());
  return stmt.topRuns.all(m, s, s, clampInt(limit, 1, 50));
}

/** 有战绩的赛季列表 */
export function seasonList(limit = 8) {
  return stmt.seasons.all(clampInt(limit, 1, 24));
}

export function playerHistory(name, limit = 5) {
  return stmt.playerRuns.all(cleanName(name), clampInt(limit, 1, 20));
}

export function stats() {
  return stmt.stats.get();
}

export function recordMatch({ room, winner, scoreA, scoreB, rounds, durationMs, season }) {
  stmt.insertMatch.run(
    String(room).slice(0, 40),
    String(winner).slice(0, 32),
    clampInt(scoreA, 0, 99999),
    clampInt(scoreB, 0, 99999),
    clampInt(rounds, 0, 99),
    clampInt(durationMs, 0, 86_400_000),
    now(),
    isSeason(season) ? season : currentSeason()
  );
}

export function recentMatches(limit = 5) {
  return stmt.recentMatches.all(clampInt(limit, 1, 20));
}
