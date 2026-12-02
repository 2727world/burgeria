/**
 * 演示数据：清空战绩表并写入一批可信的示例记录
 * 用法：node scripts/seed.mjs [--keep]
 *   --keep  只补数据，不清空
 */
import { db, addRun, recordMatch } from '../server/db.js';

const keep = process.argv.includes('--keep');

if (!keep) {
  db.exec('DELETE FROM runs; DELETE FROM players; DELETE FROM matches;');
  db.exec("DELETE FROM sqlite_sequence WHERE name IN ('runs','matches');");
  console.log('已清空 runs / players / matches');
}

const NAMES = ['铁板小王', '洋葱骑士', '芝士狂热', '双层堡主', '番茄诗人', '烤肉师傅', '酱汁学徒'];

// 手工编的几组成绩：分数、天数、单数、连击、准确率
const ROWS = [
  { player: '铁板小王', score: 1284, day: 4, orders: 22, bestCombo: 9, accuracy: 0.94, money: 736 },
  { player: '洋葱骑士', score: 1103, day: 3, orders: 19, bestCombo: 8, accuracy: 0.91, money: 612 },
  { player: '芝士狂热', score: 968, day: 3, orders: 17, bestCombo: 7, accuracy: 0.89, money: 540 },
  { player: '双层堡主', score: 812, day: 2, orders: 14, bestCombo: 6, accuracy: 0.86, money: 438 },
  { player: '番茄诗人', score: 655, day: 2, orders: 12, bestCombo: 5, accuracy: 0.83, money: 350 },
  { player: '烤肉师傅', score: 498, day: 2, orders: 10, bestCombo: 4, accuracy: 0.79, money: 286 },
  { player: '酱汁学徒', score: 322, day: 1, orders: 7, bestCombo: 3, accuracy: 0.74, money: 190 },
];

for (const row of ROWS) {
  addRun({
    ...row,
    mode: 'solo',
    durationMs: row.day * 180000 + Math.round(Math.random() * 40000),
    upgrades: row.day > 2 ? ['fastGrill'] : [],
  });
}

// 两条对战记录
recordMatch({ room: 'R-2048', winner: ROWS[0].player, scoreA: 300, scoreB: 200, rounds: 3, durationMs: 96400 });
recordMatch({ room: 'R-3197', winner: ROWS[1].player, scoreA: 300, scoreB: 300, rounds: 4, durationMs: 121500 });

const total = db.prepare('SELECT COUNT(*) c FROM runs').get().c;
console.log(`已写入 ${ROWS.length} 条单机战绩 + 2 场对战，当前共 ${total} 条记录`);
console.log('排行榜前 3：', db.prepare('SELECT name, best_score FROM players ORDER BY best_score DESC LIMIT 3').all());
console.log('可用名字：', NAMES.join(' / '));
