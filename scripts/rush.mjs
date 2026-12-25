/** Deterministic drop, scoring and daily board checks, always on an isolated DB. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Rush, rushDay, rushStars, ROUND_MS, DROP_MS, SERVE_MS, replayRush } from '../public/js/shared/rush.js';

assert.equal(rushDay(Date.parse('2026-01-01T15:59:59Z')), '2026-01-01');
assert.equal(rushDay(Date.parse('2026-01-01T16:00:00Z')), '2026-01-02');
assert.deepEqual([999,1000,2999,3000,5999,6000].map(rushStars), [0,1,1,2,2,3]);

const game = new Rush();
const click = (offset = 0) => game.drop(game.nextAt + Math.round((.82-offset)/game.speed*1000));
assert.equal(game.drop(0).miss, true);
assert.equal(game.drop(0), null);
assert.equal(game.drop(DROP_MS-1), null);
assert.equal(game.drop(ROUND_MS), null);
assert.equal(click(.25).points, 40);
assert.equal(click(.25).perfect, false);
for (let i=0; i<16; i++) {
  const target = game.target;
  const hit = click(game.direction * target);
  assert.ok(hit.perfect);
  assert.equal(game.multiplier, i<3 ? 1 : i<7 ? 2 : 3);
  assert.equal(hit.points, 100*game.multiplier + (hit.complete ? 200 : 0));
  assert.equal(game.nextAt,hit.ms+DROP_MS+(hit.complete?SERVE_MS:0));
}
assert.ok(game.served>=3);
assert.equal(game.bestStreak,16);
assert.equal(game.drop(game.nextAt).miss,true);
assert.equal(game.streak,0);
assert.deepEqual(replayRush(game.day,game.drops), {
  score:game.score, served:game.served, perfects:game.perfects, bestStreak:game.bestStreak,
});
for(const bad of [null,{},[],[0,0],[-1],[300.01],['100'],[ROUND_MS],[0,300,2],[0,NaN]]) {
  assert.equal(replayRush(game.day, bad), null);
}

delete process.env.DATABASE_URL;
delete process.env.BURGERIA_DB_URL;
const temp = mkdtempSync(join(tmpdir(), 'burgeria-test-'));
process.env.BURGERIA_DB_PATH = join(temp,'daily.db');
const { createServer } = await import('../server/index.js');
const { store } = await import('../server/db.js');
const server = await createServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/api/';
const post = (data) => fetch(url+'rush',{method:'POST',body:JSON.stringify({
  player:'叠堡厨师', day:game.day, score:999999, drops:game.drops, ...data,
})});

try {
  assert.equal((await post({drops:[0,1]})).status,400);
  assert.equal((await post({day:'2020-01-01'})).status,400);
  const res = await post({});
  assert.equal(res.status,201);
  const { score,rank } = await res.json();
  assert.equal(score,game.score);
  assert.equal(rank,1);
  const short = game.drops.slice(0,3);
  const less = await (await post({drops:short})).json();
  assert.equal(less.best,score);
  const other = await (await post({player:'薯条',drops:short})).json();
  assert.equal(other.rank,2);
  const { rows } = await (await fetch(url+'rush')).json();
  assert.equal(rows.length,2);
  assert.equal(rows[0].score,score);
  assert.equal((await (await fetch(url+'leaderboard')).json()).rows.length,0);
  console.log('✓ 计时边界、居中判定、连击倍率、动作重放、跨日、最高分与独立榜单');
} finally {
  await new Promise(resolve=>server.close(resolve));
  await store.close?.();
  rmSync(temp,{recursive:true,force:true});
}
