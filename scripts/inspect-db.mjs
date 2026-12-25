/**
 * Verify a populated database without running migrations or exposing player names.
 * Run with the same environment as the app. Only fixed SELECT statements are used.
 */
import { pickTarget } from '../server/db-target.js';
import { createSqliteStore } from '../server/drivers/sqlite.js';
import { createMysqlStore } from '../server/drivers/mysql.js';
import { createPostgresStore } from '../server/drivers/postgres.js';
import { ROUTES } from '../public/js/shared/voyage.js';

const tables = ['players','runs','matches','events','rush_scores','voyage_scores'];
const target = pickTarget();
const open = {sqlite:createSqliteStore, mysql:createMysqlStore, postgres:createPostgresStore};
let store;
try {
  store = await open[target.kind]({...target, readOnly:true});
  const totals = await store.get('SELECT ' + tables.map(name =>
    '(SELECT COUNT(*) FROM ' + name + ') AS ' + name).join(', '));
  const scores = await store.all(`
    SELECT route, COUNT(*) AS records, MAX(score) AS best, MAX(stars) AS stars
    FROM voyage_scores GROUP BY route ORDER BY route`);
  const recent = await store.all(`
    SELECT CASE WHEN room LIKE 'sea-%' THEN '快送' ELSE '厨房' END AS mode,
      score_a, score_b, rounds, duration_ms, created_at
    FROM matches ORDER BY id DESC LIMIT 5`);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({db:target.kind,totals,scores,recent}));
  } else {
    console.log('汉堡工坊 · ' + target.kind + ' · 六张业务表的记录数');
    console.table(totals);
    console.log('单人快送 · 各航线的记录数、最高分与最高星章');
    console.table(scores.map(row=>({...row, route:ROUTES[row.route]?.name || row.route})));
    console.log('最近五场联机对战 · 时长单位为毫秒');
    console.table(recent);
  }
} catch (err) {
  // Never print a connection string from a driver exception.
  const code = String(err.code || '');
  console.error('无法读取 ' + target.kind + ' 数据库。请确认连接配置和读权限，先启动一次游戏服务建表。',
    /^[A-Z_0-9]{1,40}$/.test(code) ? code : '');
  process.exitCode = 1;
} finally {
  await store?.close();
}
