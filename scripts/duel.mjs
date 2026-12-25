/**
 * WebSocket 传输层回归：匹配 → 进度同步 → 服务端 tick → 结算 →
 * 观战 / 表情 → 断线重连（12s 宽限） → 心跳 RTT → 上行限流
 *
 * 自己起一个 5199 端口的服务，跑完关掉，不影响正在开发的那个。
 * 用法：node scripts/duel.mjs
 */
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { Invitations, INVITE_MS } from '../server/invites.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = Number(process.env.DUEL_PORT) || 5199;
const BASE = `http://localhost:${PORT}`;
const WS_URL = `ws://localhost:${PORT}/ws`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (label, value) => console.log(`${label}:`, JSON.stringify(value));

let passed = 0;
function ok(cond, label, extra) {
  if (!cond) throw new Error(`断言失败：${label} ${extra ? JSON.stringify(extra) : ''}`);
  passed += 1;
  console.log(`  ✓ ${label}`);
}

const temp = mkdtempSync(join(tmpdir(), 'burgeria-duel-'));
const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(PORT), BURGERIA_LOG: 'quiet',
    DATABASE_URL:'', BURGERIA_DB_URL:'', BURGERIA_DB_PATH:join(temp,'duel.db') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', () => {});
server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));

async function waitServer() {
  const started = Date.now();
  while (Date.now() - started < 10000) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* not ready */
    }
    await sleep(150);
  }
  throw new Error('服务没有起来');
}

/** 极简测试客户端：把收到的消息堆在 msgs 里，按类型取用 */
function connect(token) {
  const ws = new WebSocket(`${WS_URL}?token=${token}`);
  const c = { ws, msgs: [], closed: false };
  ws.on('message', (raw) => {
    try {
      c.msgs.push(JSON.parse(raw.toString()));
    } catch {
      /* ignore */
    }
  });
  ws.on('close', () => {
    c.closed = true;
  });
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(c));
    ws.once('error', reject);
  });
}

async function waitType(c, type, timeout = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const i = c.msgs.findIndex((m) => m.t === type);
    if (i >= 0) return c.msgs.splice(i, 1)[0];
    await sleep(20);
  }
  throw new Error(`等 ${type} 超时，手上还有：${c.msgs.map((m) => m.t).join(',') || '空'}`);
}

const send = (c, payload) => c.ws.send(JSON.stringify(payload));

async function main() {
  await waitServer();
  console.log(`\n▶ WebSocket 传输层回归  (${WS_URL})\n`);

  // ---------- 1. 握手 / 心跳 ----------
  const a = await connect('tokA123456');
  const welcome = await waitType(a, 'welcome');
  ok(welcome.tickMs === 1000 && welcome.graceMs === 12000, 'welcome 带 tick 周期与重连宽限期', welcome);
  send(a, { t: 'hello', name: '测试A', token: 'tokA123456' });
  const helloA = await waitType(a, 'hello_ok');
  ok(helloA.name === '测试A', 'hello 回昵称');

  const t0 = performance.now();
  send(a, { t: 'ping', ts: t0 });
  const pong = await waitType(a, 'pong');
  ok(Math.abs(pong.ts - t0) < 1, 'ping/pong 原样回传时间戳（用于 RTT）');

  // ---------- 2. 匹配 ----------
  const b = await connect('tokB123456');
  await waitType(b, 'welcome');
  send(b, { t: 'hello', name: '测试B', token: 'tokB123456' });
  await waitType(b, 'hello_ok');

  send(a, { t: 'queue', name: '测试A' });
  send(b, { t: 'queue', name: '测试B' });
  const [ma, mb] = await Promise.all([waitType(a, 'matched'), waitType(b, 'matched')]);
  ok(ma.room === mb.room, '双方进入同一个房间', { a: ma.room, b: mb.room });
  ok(JSON.stringify(ma.orders) === JSON.stringify(mb.orders), '双方收到同一份种子订单');
  ok(ma.opponent.name === '测试B' && mb.opponent.name === '测试A', '对手昵称互换正确');
  log('房间', { room: ma.room, orders: ma.orders.length });

  // ---------- 3. 进度同步 + 服务端 tick ----------
  send(a, { t: 'progress', served: 1, score: 120, lastScore: 120 });
  const opp1 = await waitType(b, 'opp');
  ok(opp1.served === 1 && opp1.score === 120, 'A 出餐后 B 实时收到对手进度', opp1);

  const tickB = await waitType(b, 'tick', 2500);
  ok(tickB.you === 1 && tickB.players?.length === 2, 'tick 带 you 索引，同名的对手也不会认错', tickB);
  ok(tickB.players[0].served === 1 || tickB.players[1].served === 1, 'tick 里的比分是服务端权威值');
  ok(tickB.elapsedMs >= 0 && tickB.target === 3, 'tick 带对局时长与目标单数');

  // ---------- 4. 观战 + 表情（另开一局） ----------
  const c = await connect('tokC123456');
  await waitType(c, 'welcome');
  send(c, { t: 'hello', name: '观众C', token: 'tokC123456' });
  await waitType(c, 'hello_ok');
  send(c, { t: 'spectate', room: ma.room });
  const spec = await waitType(c, 'spectate_ok');
  ok(spec.room === ma.room && spec.players.length === 2, '观战者拿到房间快照');

  send(b, { t: 'progress', served: 1, score: 95, lastScore: 95 });
  const specTick = await waitType(c, 'spec', 2500);
  ok(specTick.players.find((p) => p.name === '测试B')?.score === 95, '观战者收到实时比分');

  send(c, { t: 'emote', e: '🔥' });
  const emote = await waitType(a, 'emote');
  ok(emote.from === '观众C' && emote.e === '🔥', '表情从观战者广播到选手');
  send(c, { t: 'emote', e: '<script>' });
  await sleep(150);
  ok(!a.msgs.some((m) => m.t === 'emote'), '非白名单表情被丢弃');

  // ---------- 5. 断线重连（12s 宽限） ----------
  a.ws.close();
  await sleep(300);
  const away = await waitType(b, 'opp_away', 2500);
  ok(away.graceMs === 12000, '对手掉线时通知宽限时间', away);

  const a2 = await connect('tokA123456');
  await waitType(a2, 'welcome');
  send(a2, { t: 'hello', name: '测试A', token: 'tokA123456' });
  const resumed = await waitType(a2, 'resumed', 3000);
  ok(resumed.room === ma.room, '重连后接回原房间', resumed.room);
  ok(resumed.you?.served === 1, '重连后恢复已出餐数', resumed.you);
  ok(Array.isArray(resumed.orders) && resumed.orders.length === 3, '重连后重新下发订单，可从断点继续');
  const back = await waitType(b, 'opp_back', 2500);
  ok(back.name === '测试A', '对手收到「回来了」通知');

  // ---------- 6. 结算 ----------
  send(a2, { t: 'progress', served: 3, score: 360, lastScore: 120 });
  const [ra, rb] = await Promise.all([waitType(a2, 'result'), waitType(b, 'result')]);
  ok(ra.youWon && rb.youWon === false, '先完成 3 单者胜，双方结果一致', { a: ra.youWon, b: rb.youWon });
  ok(ra.winner === '测试A' && ra.reason === 'race', '结果里带胜者与获胜方式');
  const specEnd = await waitType(c, 'result', 2500);
  ok(specEnd.spectated === true, '观战者单独收到结局播报');

  // ---------- 好友房、公开队列隔离与一次性房间码 ----------
  const tempInvites=new Invitations();
  const expired=tempInvites.open('a','kitchen',{},0);
  ok(!tempInvites.claim('b','kitchen',expired.code,INVITE_MS),'房间码过期后拒绝入房');
  ok(tempInvites.expire(INVITE_MS).length===1&&!tempInvites.byCode.size,'过期记录两端都已释放');
  send(a2,{t:'queue'});
  await waitType(a2,'queued');
  send(a2,{t:'invite_host'});
  const first=await waitType(a2,'invite_ready');
  ok(/^[1-9]\d{5}$/.test(first.code),'生成六位房间码');
  send(a2,{t:'cancel'});
  await waitType(a2,'cancelled');
  send(b,{t:'invite_join',code:first.code});
  ok((await waitType(b,'invite_error')).msg,'取消后拒绝旧码');
  send(a2,{t:'invite_host'});
  const invite=await waitType(a2,'invite_ready');
  send(c,{t:'queue'}); await waitType(c,'queued');
  send(b,{t:'invite_join',name:'厨师B',code:invite.code});
  const [pa,pb]=await Promise.all([waitType(a2,'matched'),waitType(b,'matched')]);
  ok(pa.room===pb.room&&pa.privateMatch&&pa.opponent.name==='厨师B','好友匹配独立于公开队列');
  ok(JSON.stringify(pa.orders)===JSON.stringify(pb.orders),'好友双方使用完全相同的订单');
  send(c,{t:'cancel'}); await waitType(c,'cancelled');
  send(c,{t:'invite_join',code:invite.code});
  ok((await waitType(c,'invite_error')).msg,'房间码用后失效');
  const active=await (await fetch(BASE+'/api/rooms')).json();
  ok(!active.rows.some(row=>row.id===pa.room),'好友房不会出现在观战大厅');
  send(c,{t:'spectate',room:pa.room});
  ok((await waitType(c,'spec_end')).reason==='room_closed','禁止旁观私人房');
  b.msgs=b.msgs.filter(m=>m.t!=='opp');
  send(a2,{t:'progress',served:1,score:96});
  const live=await waitType(b,'opp');
  ok(live.room===pa.room&&live.score===96,'好友对战同步成绩');
  send(b,{t:'surrender'});
  const [qa,qb]=await Promise.all([waitType(a2,'result'),waitType(b,'result')]);
  ok(qa.youWon&&!qb.youWon&&qa.reason==='surrender','好友对战结束并结算');

  // ---------- 7. 上行限流 ----------
  const d = await connect('tokD123456');
  await waitType(d, 'welcome');
  for (let i = 0; i < 45; i += 1) send(d, { t: 'ping', ts: performance.now() });
  const limited = await waitType(d, 'error', 2500);
  ok(limited.code === 'rate_limited', '超过 30 条/秒被限流并提示一次', limited);

  // ---------- 8. 主动退出 ----------
  d.ws.close();
  c.ws.close();
  a2.ws.close();
  b.ws.close();
  await sleep(200);

  console.log(`\n✅ WebSocket 传输层全部通过：${passed} 项断言\n`);
}

try {
  await main();
} catch(err) {
  console.error('❌ '+err.message);
  process.exitCode=1;
} finally {
  if(server.exitCode===null&&server.signalCode===null) {
    await new Promise(resolve=>{server.once('exit',resolve);server.kill();});
  }
  rmSync(temp,{recursive:true,force:true});
}
