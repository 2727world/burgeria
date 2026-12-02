/**
 * 跨数据库的 SQL 定义
 * ---------------------------------------------------------------
 * 三个驱动共用同一份 SQL 文本，只有少数方言差异（主键写法、upsert、取最大值）
 * 通过 DIALECTS 里的开关处理；执行时统一用 ? 占位，PG 驱动再转成 $1..$n。
 */

export const DIALECTS = {
  sqlite: {
    name: 'sqlite',
    text: 'TEXT',
    int: 'INTEGER',
    real: 'REAL',
    pk: 'INTEGER PRIMARY KEY AUTOINCREMENT',
    max: 'MAX',
    upsert: 'onConflict',
    indexIfNotExists: true,
  },
  postgres: {
    name: 'postgres',
    text: 'VARCHAR(64)',
    int: 'INTEGER',
    real: 'DOUBLE PRECISION',
    pk: 'SERIAL PRIMARY KEY',
    max: 'GREATEST',
    upsert: 'onConflict',
    indexIfNotExists: true,
  },
  mysql: {
    name: 'mysql',
    text: 'VARCHAR(64)',
    int: 'INT',
    real: 'DOUBLE',
    pk: 'INT AUTO_INCREMENT PRIMARY KEY',
    max: 'GREATEST',
    upsert: 'onDuplicate',
    indexIfNotExists: false,
  },
};

/** 建表语句（按方言拼好列类型） */
export function schemaStatements(d) {
  return [
    `CREATE TABLE IF NOT EXISTS players (
      name        ${d.text} PRIMARY KEY,
      runs        ${d.int} NOT NULL DEFAULT 0,
      best_score  ${d.int} NOT NULL DEFAULT 0,
      total_money ${d.int} NOT NULL DEFAULT 0,
      created_at  ${d.text} NOT NULL,
      last_seen   ${d.text} NOT NULL,
      level       ${d.int} NOT NULL DEFAULT 1,
      xp          ${d.int} NOT NULL DEFAULT 0,
      title       ${d.text} NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS runs (
      id          ${d.pk},
      player      ${d.text} NOT NULL,
      mode        ${d.text} NOT NULL DEFAULT 'solo',
      score       ${d.int} NOT NULL DEFAULT 0,
      money       ${d.int} NOT NULL DEFAULT 0,
      orders      ${d.int} NOT NULL DEFAULT 0,
      day         ${d.int} NOT NULL DEFAULT 1,
      best_combo  ${d.int} NOT NULL DEFAULT 0,
      accuracy    ${d.real} NOT NULL DEFAULT 0,
      upgrades    ${d.text} NOT NULL,
      duration_ms ${d.int} NOT NULL DEFAULT 0,
      created_at  ${d.text} NOT NULL,
      level       ${d.int} NOT NULL DEFAULT 1,
      xp          ${d.int} NOT NULL DEFAULT 0,
      title       ${d.text} NOT NULL DEFAULT '',
      season      ${d.text} NOT NULL DEFAULT '',
      turnovers   ${d.int} NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS matches (
      id          ${d.pk},
      room        ${d.text} NOT NULL,
      winner      ${d.text} NOT NULL,
      score_a     ${d.int} NOT NULL DEFAULT 0,
      score_b     ${d.int} NOT NULL DEFAULT 0,
      rounds      ${d.int} NOT NULL DEFAULT 0,
      duration_ms ${d.int} NOT NULL DEFAULT 0,
      created_at  ${d.text} NOT NULL,
      season      ${d.text} NOT NULL DEFAULT ''
    )`,
    'CREATE INDEX idx_runs_mode_score ON runs(mode, score)',
    'CREATE INDEX idx_runs_season ON runs(season, mode, score)',
    'CREATE INDEX idx_matches_created ON matches(created_at)',
  ];
}

/** 老库补列（SQLite 用 PRAGMA 判断；PG/MySQL 用 information_schema） */
export const MIGRATION_COLUMNS = [
  ['players', 'level', { sqlite: 'INTEGER NOT NULL DEFAULT 1', postgres: 'INTEGER NOT NULL DEFAULT 1', mysql: 'INT NOT NULL DEFAULT 1' }],
  ['players', 'xp', { sqlite: 'INTEGER NOT NULL DEFAULT 0', postgres: 'INTEGER NOT NULL DEFAULT 0', mysql: 'INT NOT NULL DEFAULT 0' }],
  ['players', 'title', { sqlite: "TEXT NOT NULL DEFAULT ''", postgres: "VARCHAR(64) NOT NULL DEFAULT ''", mysql: "VARCHAR(64) NOT NULL DEFAULT ''" }],
  ['runs', 'level', { sqlite: 'INTEGER NOT NULL DEFAULT 1', postgres: 'INTEGER NOT NULL DEFAULT 1', mysql: 'INT NOT NULL DEFAULT 1' }],
  ['runs', 'xp', { sqlite: 'INTEGER NOT NULL DEFAULT 0', postgres: 'INTEGER NOT NULL DEFAULT 0', mysql: 'INT NOT NULL DEFAULT 0' }],
  ['runs', 'title', { sqlite: "TEXT NOT NULL DEFAULT ''", postgres: "VARCHAR(64) NOT NULL DEFAULT ''", mysql: "VARCHAR(64) NOT NULL DEFAULT ''" }],
  ['runs', 'season', { sqlite: "TEXT NOT NULL DEFAULT ''", postgres: "VARCHAR(64) NOT NULL DEFAULT ''", mysql: "VARCHAR(64) NOT NULL DEFAULT ''" }],
  ['runs', 'turnovers', { sqlite: 'INTEGER NOT NULL DEFAULT 0', postgres: 'INTEGER NOT NULL DEFAULT 0', mysql: 'INT NOT NULL DEFAULT 0' }],
  ['matches', 'season', { sqlite: "TEXT NOT NULL DEFAULT ''", postgres: "VARCHAR(64) NOT NULL DEFAULT ''", mysql: "VARCHAR(64) NOT NULL DEFAULT ''" }],
];

/* ------------------------------------------------------------------ 查询 */

export const SQL = {
  insertRun: `
    INSERT INTO runs (player, mode, score, money, orders, day, best_combo, accuracy, upgrades,
                      duration_ms, created_at, level, xp, title, season, turnovers)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,

  topRuns: `
    SELECT player, score, money, orders, day, best_combo, accuracy, mode, created_at,
           level, xp, title, season
    FROM runs
    WHERE mode = ? AND (? = '' OR season = ?)
    ORDER BY score DESC, money DESC, id ASC
    LIMIT ?
  `,

  playerRuns: `
    SELECT score, money, day, created_at, level, title, season FROM runs
    WHERE player = ? ORDER BY id DESC LIMIT ?
  `,

  rankOf: 'SELECT COUNT(*) + 1 AS r FROM runs WHERE mode = ? AND season = ? AND score > ?',

  insertMatch: `
    INSERT INTO matches (room, winner, score_a, score_b, rounds, duration_ms, created_at, season)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,

  recentMatches: `
    SELECT winner, score_a, score_b, rounds, created_at, season
    FROM matches ORDER BY id DESC LIMIT ?
  `,

  seasons: `
    SELECT season, COUNT(*) AS runs, MAX(score) AS best, COUNT(DISTINCT player) AS players
    FROM runs WHERE season <> ''
    GROUP BY season ORDER BY season DESC LIMIT ?
  `,

  stats: `
    SELECT
      (SELECT COUNT(*) FROM runs)                          AS runs,
      (SELECT COUNT(*) FROM players)                        AS players,
      (SELECT COUNT(*) FROM matches)                        AS matches,
      (SELECT COALESCE(MAX(score), 0) FROM runs)            AS best_score,
      (SELECT COALESCE(SUM(orders), 0) FROM runs)           AS burgers,
      (SELECT COALESCE(ROUND(AVG(level), 1), 1) FROM players) AS avg_level
  `,
};

/** 玩家档案 upsert：SQLite/PG 走 ON CONFLICT，MySQL 走 ON DUPLICATE KEY */
export function upsertPlayerSql(d) {
  if (d.upsert === 'onDuplicate') {
    return `
      INSERT INTO players (name, runs, best_score, total_money, created_at, last_seen, level, xp, title)
      VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        runs        = runs + 1,
        best_score  = ${d.max}(best_score, VALUES(best_score)),
        total_money = total_money + VALUES(total_money),
        last_seen   = VALUES(last_seen),
        level       = ${d.max}(level, VALUES(level)),
        xp          = IF(VALUES(level) >= level, VALUES(xp), xp),
        title       = IF(VALUES(level) >= level, VALUES(title), title)
    `;
  }
  return `
    INSERT INTO players (name, runs, best_score, total_money, created_at, last_seen, level, xp, title)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      runs        = players.runs + 1,
      best_score  = ${d.max}(players.best_score, excluded.best_score),
      total_money = players.total_money + excluded.total_money,
      last_seen   = excluded.last_seen,
      level       = ${d.max}(players.level, excluded.level),
      xp          = CASE WHEN excluded.level >= players.level THEN excluded.xp ELSE players.xp END,
      title       = CASE WHEN excluded.level >= players.level THEN excluded.title ELSE players.title END
  `;
}

/** ? → $1..$n（PostgreSQL 用） */
export function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${(i += 1)}`);
}
