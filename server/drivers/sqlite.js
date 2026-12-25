/**
 * SQLite 驱动（Node 22 内置 node:sqlite，零依赖、默认方案）
 * 对外暴露统一的 async 接口，和 PG / MySQL 驱动保持一致
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export async function createSqliteStore({ path, readOnly = false }) {
  const { DatabaseSync } = await import('node:sqlite');
  if (!readOnly) mkdirSync(dirname(path), { recursive: true });

  const raw = new DatabaseSync(path, { readOnly });
  if (!readOnly) {
    raw.exec('PRAGMA journal_mode = WAL;');
    raw.exec('PRAGMA foreign_keys = ON;');
  }

  const cache = new Map();
  const prep = (sql) => {
    if (!cache.has(sql)) cache.set(sql, raw.prepare(sql));
    return cache.get(sql);
  };
  const norm = (v) => (typeof v === 'bigint' ? Number(v) : v);
  const normRows = (rows) => rows.map((r) => {
    const out = {};
    for (const k of Object.keys(r)) out[k] = norm(r[k]);
    return out;
  });

  return {
    kind: 'sqlite',
    label: path,
    async exec(sql) {
      raw.exec(sql);
    },
    async all(sql, params = []) {
      return normRows(prep(sql).all(...params));
    },
    async get(sql, params = []) {
      const row = prep(sql).get(...params);
      if (!row) return undefined;
      const out = {};
      for (const k of Object.keys(row)) out[k] = norm(row[k]);
      return out;
    },
    async run(sql, params = []) {
      return prep(sql).run(...params);
    },
    async close() {
      raw.close();
    },
  };
}
