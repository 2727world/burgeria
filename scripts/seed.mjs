/**
 * 演示数据：清空战绩表并写入一批可信的示例记录
 * 用法：node scripts/seed.mjs [--keep]
 *   --keep  只补数据，不清空
 */
import { store, dbKind, addRun, recordMatch } from '../server/db.js';
import { currentSeason, seasonOf } from '../public/js/shared/season.js';
import { titleOf } from '../public/js/shared/progress.js';

const keep = process.argv.includes('--keep');

if (!keep) {
  await store.exec('DELETE FROM runs');
  await store.exec('DELETE FROM players');
  await store.exec('DELETE FROM matches');
  if (dbKind === 'sqlite') {
    await store.exec("DELETE FROM sqlite_sequence WHERE name IN ('runs','matches')");
  } else if (dbKind === 'postgres') {
    await store.exec('ALTER SEQUENCE runs_id_seq RESTART WITH 1');
    await store.exec('ALTER SEQUENCE matches_id_seq RESTART WITH 1');
  } else {
    await store.exec('ALTER TABLE runs AUTO_INCREMENT = 1');
    await store.exec('ALTER TABLE matches AUTO_INCREMENT = 1');
  }
  console.log('已清空 runs / players / matches');
}

const NAMES = ['铁板小王', '洋葱骑士', '芝士狂热', '双层堡主', '番茄诗人', '烤肉师傅', '酱汁学徒'];

// 手工编的几组成绩：分数、天数、单数、连击、准确率、等级
const ROWS = [
  { player: '铁板小王', score: 1284, day: 4, orders: 22, bestCombo: 9, accuracy: 0.94, money: 736, level: 9, xp: 320 },
  { player: '洋葱骑士', score: 1103, day: 3, orders: 19, bestCombo: 8, accuracy: 0.91, money: 612, level: 7, xp: 180 },
  { player: '芝士狂热', score: 968, day: 3, orders: 17, bestCombo: 7, accuracy: 0.89, money: 540, level: 6, xp: 260 },
  { player: '双层堡主', score: 812, day: 2, orders: 14, bestCombo: 6, accuracy: 0.86, money: 438, level: 4, xp: 90 },
  { player: '番茄诗人', score: 655, day: 2, orders: 12, bestCombo: 5, accuracy: 0.83, money: 350, level: 3, xp: 140 },
  { player: '烤肉师傅', score: 498, day: 2, orders: 10, bestCombo: 4, accuracy: 0.79, money: 286, level: 2, xp: 60 },
  { player: '酱汁学徒', score: 322, day: 1, orders: 7, bestCombo: 3, accuracy: 0.74, money: 190, level: 1, xp: 40 },
];

// 本赛季 + 上赛季各写一批，方便演示"赛季切换"
const THIS = currentSeason();
const prevQuarter = (() => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - 3);
  return seasonOf(d);
})();

for (const row of ROWS) {
  await addRun({
    ...row,
    title: titleOf(row.level),
    mode: 'solo',
    season: THIS,
    durationMs: row.day * 180000 + Math.round(Math.random() * 40000),
    upgrades: row.day > 2 ? ['fastGrill'] : [],
  });
}

// 上赛季的旧成绩（分数略低一档，用来对比历史榜）
for (const row of ROWS.slice(0, 4)) {
  await addRun({
    ...row,
    score: Math.round(row.score * 0.82),
    title: titleOf(Math.max(1, row.level - 2)),
    level: Math.max(1, row.level - 2),
    mode: 'solo',
    season: prevQuarter,
    durationMs: row.day * 190000,
    upgrades: [],
  });
}

// 两条对战记录
await recordMatch({ room: 'R-2048', winner: ROWS[0].player, scoreA: 300, scoreB: 200, rounds: 3, durationMs: 96400, season: THIS });
await recordMatch({ room: 'R-3197', winner: ROWS[1].player, scoreA: 300, scoreB: 300, rounds: 4, durationMs: 121500, season: THIS });

const total = (await store.get('SELECT COUNT(*) AS c FROM runs')).c;
console.log(`已写入 ${ROWS.length} 条单机战绩 + 2 场对战，当前共 ${Number(total)} 条记录`);
console.log('排行榜前 3：', await store.all('SELECT name, best_score FROM players ORDER BY best_score DESC LIMIT 3'));
console.log('可用名字：', NAMES.join(' / '));
console.log(`当前数据库：${dbKind}`);
