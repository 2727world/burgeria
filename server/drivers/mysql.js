/**
 * MySQL / MariaDB 驱动（mysql2）
 * 用法：DATABASE_URL=mysql://user:pass@host:3306/burgeria npm start
 */
export async function createMysqlStore({ url }) {
  let mysql;
  try {
    mysql = await import('mysql2/promise');
  } catch {
    throw new Error('切换 MySQL 需要先安装驱动：npm i mysql2');
  }

  const pool = mysql.createPool({
    uri: url,
    connectionLimit: 8,
    waitForConnections: true,
    timezone: 'Z',
  });
  await pool.query('SELECT 1');

  return {
    kind: 'mysql',
    label: new URL(url).hostname + new URL(url).pathname,
    async exec(sql) {
      await pool.query(sql);
    },
    async all(sql, params = []) {
      const [rows] = await pool.query(sql, params);
      return Array.isArray(rows) ? rows : [];
    },
    async get(sql, params = []) {
      const [rows] = await pool.query(sql, params);
      return Array.isArray(rows) ? rows[0] : undefined;
    },
    async run(sql, params = []) {
      const [result] = await pool.query(sql, params);
      return result;
    },
    async close() {
      await pool.end();
    },
  };
}
