/**
 * PostgreSQL 驱动（pg）
 * 用法：DATABASE_URL=postgres://user:pass@host:5432/burgeria npm start
 */
import { toPg } from '../sql.js';

export async function createPostgresStore({ url }) {
  let pg;
  try {
    pg = (await import('pg')).default;
  } catch {
    throw new Error('切换 PostgreSQL 需要先安装驱动：npm i pg');
  }

  const pool = new pg.Pool({
    connectionString: url,
    max: 8,
    idleTimeoutMillis: 30_000,
    ssl: /sslmode=require/.test(url) ? { rejectUnauthorized: false } : undefined,
  });
  await pool.query('SELECT 1');

  const num = (v) => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);
  const norm = (row) => {
    if (!row) return row;
    const out = {};
    for (const k of Object.keys(row)) out[k] = num(row[k]);
    return out;
  };

  return {
    kind: 'postgres',
    label: url.replace(/:[^:@/]+@/, ':***@'),
    async exec(sql) {
      await pool.query(sql);
    },
    async all(sql, params = []) {
      const res = await pool.query(toPg(sql), params);
      return res.rows.map(norm);
    },
    async get(sql, params = []) {
      const res = await pool.query(toPg(sql), params);
      return norm(res.rows[0]);
    },
    async run(sql, params = []) {
      return pool.query(toPg(sql), params);
    },
    async close() {
      await pool.end();
    },
  };
}
