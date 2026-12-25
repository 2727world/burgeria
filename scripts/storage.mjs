/** Only a disposable CI MySQL instance or a private temporary SQLite file. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Voyage, VOYAGE_VERSION } from '../public/js/shared/voyage.js';

delete process.env.DATABASE_URL;
delete process.env.BURGERIA_DB_URL;
const mysql = process.env.BURGERIA_TEST_MYSQL;
const temp = mkdtempSync(join(tmpdir(), 'burgeria-storage-'));
if (mysql) {
  const target = new URL(mysql);
  assert.equal(target.protocol, 'mysql:');
  assert.equal(target.hostname, '127.0.0.1');
  assert.equal(target.pathname, '/burgeria_test');
  process.env.DATABASE_URL = mysql;
} else {
  const { DatabaseSync } = await import('node:sqlite');
  const path = process.env.BURGERIA_DB_PATH = join(temp, 'upgrade.db');
  // A pre-season schema must be migrated before creating the season index.
  const legacy = new DatabaseSync(path);
  legacy.exec(`CREATE TABLE runs (
    id INTEGER PRIMARY KEY, player TEXT, mode TEXT, score INTEGER, money INTEGER,
    orders INTEGER, day INTEGER, best_combo INTEGER, accuracy REAL, upgrades TEXT,
    duration_ms INTEGER, created_at TEXT);
    INSERT INTO runs (player, mode, score, money, orders) VALUES ('旧店长','solo',1,0,0)`);
  legacy.close();
}
const db = await import('../server/db.js');
const { createServer } = await import('../server/index.js');
const server = await createServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/api/voyage';
const board = async id => (await (await fetch(url + '?route=' + id)).json()).rows;
const player = '椰子船长';
const run = (route = 0, missLast = false) => {
  const game = new Voyage(route);
  for (const gate of game.gates) {
    if (gate === game.gates.at(-1) && missLast) game.input(gate.at - 250, (gate.lane+1)%3);
    else game.input(gate.at - 250, gate.lane);
  }
  game.advance(game.duration);
  return game;
};
const first = run();
const post = (overrides = {}) => fetch(url, { method:'POST', body: JSON.stringify({
  player, version: VOYAGE_VERSION, route: 0, gear: 0, inputs: first.inputs, score: 999999, ...overrides,
}) });
try {
  assert.equal(db.dbKind, mysql ? 'mysql' : 'sqlite');
  if (mysql) console.log('MySQL', (await db.store.get('SELECT VERSION() AS version')).version);
  else assert.equal((await db.playerHistory('旧店长'))[0].score, 1);
  assert.equal((await fetch(url + '?route=hello')).status,400);
  for (const overrides of [{ route: 7 },{ gear: -1 },{ inputs:[[200, 0],[10, 2]] },{ version:0 },{ inputs:[] }]) {
    assert.equal((await post(overrides)).status,400);
  }
  assert.deepEqual(await board(0),[]);
  const res = await post();
  assert.equal(res.status,201);
  const result = await res.json();
  assert.equal(result.score, first.score);
  assert.equal(result.bestStars,3);
  assert.equal(result.rank,1);
  const low = run(0,true);
  assert.equal(low.stars,2);
  const lower = await (await post({inputs:low.inputs})).json();
  assert.equal(lower.best, first.score);
  assert.equal(lower.bestStars,3);
  const second = await (await post({player:'薯条', inputs:low.inputs})).json();
  assert.equal(second.rank,2);
  assert.equal((await board(0)).length,2);
  assert.deepEqual(await board(1),[]);
  assert.equal((await post({route:1,inputs:run(1).inputs})).status,201);
  assert.equal((await board(1))[0].score, run(1).score);
  await Promise.all([1,3,2].map(stars => db.saveVoyage(2,player,{score: 120 - stars, stars})));
  assert.deepEqual((await board(2))[0], {player,score:119,stars:3});
  assert.deepEqual(await db.leaderboard(),[]);
  await db.addRun({player,mode:'solo',score:3600,orders:4});
  await db.addRun({player,mode:'duel',score:680,orders:1});
  assert.equal((await db.leaderboard())[0].score,3600);
  assert.equal((await db.playerHistory(player)).length,2);
  assert.equal((await db.seasonList())[0].runs,2);
  await db.recordMatch({ room:'abc',winner:player,scoreA:680,scoreB:120,rounds:3,durationMs:30000 });
  assert.equal((await db.recentMatches())[0].winner,player);
  assert.equal((await db.stats()).burgers,5);
  await db.saveRush('2026-11-01',player,90);
  await db.saveRush('2026-11-01',player,50);
  assert.equal((await db.rushBoard('2026-11-01'))[0].score,90);
  for (const kind of ['boot','start','day']) await db.addEvent({kind,player});
  assert.equal((await db.eventSummary()).kinds.start.total,1);

  const inspect = () => JSON.parse(execFileSync(process.execPath,
    [fileURLToPath(new URL('./inspect-db.mjs',import.meta.url)),'--json'],{encoding:'utf8'}));
  const report = inspect();
  assert.equal(report.db,db.dbKind);
  assert.deepEqual(report.totals,{players:1,runs:mysql?2:3,matches:1,events:3,rush_scores:1,voyage_scores:4});
  assert.equal(report.recent[0].mode,'厨房');
  assert.equal(report.scores[0].best,first.score);
  assert(!JSON.stringify(report).includes(player));
  assert.deepEqual(report,inspect());
  console.log('✓ 只读验收命令核对六张表、三条航线和比赛比分，重复读取结果一致');
  console.log('✓ 快送重放与拒绝伪分、独立分榜、并发最佳、赛季、玩家、对战、叠堡、事件存取');
} finally {
  await new Promise(resolve => server.close(resolve));
  await db.store.close();
  rmSync(temp,{recursive:true,force:true});
}
