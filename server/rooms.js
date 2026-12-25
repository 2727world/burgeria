/**
 * 联机对战房间（WebSocket）
 * 匹配 → 双方收到同一份种子订单 → 各自本地做菜 → 实时互通进度 → 先完成者胜
 */
import { Regattas } from './regatta.js';
import { Invitations, INVITE_MS } from './invites.js';
import { WebSocketServer } from 'ws';
import { makeOrderSeries, hashSeed } from '../public/js/shared/recipes.js';
import { recordMatch } from './db.js';
import { currentSeason } from '../public/js/shared/season.js';

export const TARGET_ORDERS = 3;

/** 允许的表情（白名单，避免被塞任意字符） */
export const EMOTES = ['🔥', '👏', '😭', '🙌', '😤', '🍔'];

/** 断线后保留房间的宽限时间：这段时间内重连可以接着打 */
export const RESUME_GRACE_MS = 12000;
/** 单连接每秒最多处理多少条上行消息（progress 正常每秒不到 2 条） */
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 1000;
/** 单条上行消息上限，防止有人塞几百 KB 的 JSON */
export const MAX_PAYLOAD = 4096;

const clients = new Map(); // ws -> { id, name, room, watching, served, score, finished, alive, token }
const invites = new Invitations();
const queue = []; // 等待匹配的 ws
const rooms = new Map(); // roomId -> { id, players:[ws], spectators:[ws], seed, orders, startedAt, ended }
const sessions = new Map(); // token -> { token, name, ws, room, watching, served, score, timer }
let onlinePeak = 0;
let roomSeq = 0;

const roomId = () => `R${Date.now().toString(36)}${(roomSeq += 1).toString(36)}`;

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

/** 广播给房间里的所有人（含观战） */
function broadcast(room, payload, except) {
  for (const ws of room.players) if (ws !== except) send(ws, payload);
  for (const ws of room.spectators || []) if (ws !== except) send(ws, payload);
}

/** 只广播给观战者 */
function broadcastSpec(room, payload) {
  for (const ws of room.spectators || []) send(ws, payload);
}

/** 房间快照（给观战列表 / 观战者初次进入用） */
function roomSnapshot(room) {
  return {
    room: room.id,
    target: TARGET_ORDERS,
    startedAt: room.startedAt,
    spectators: (room.spectators || []).length,
    players: room.players.map((ws) => {
      const c = clients.get(ws);
      return { name: c?.name || '厨师', served: c?.served || 0, score: c?.score || 0 };
    }),
  };
}

/** 正在进行的房间列表（REST / 观战弹窗用） */
export function listRooms() {
  return [...rooms.values()].filter(room=>!room.privateMatch).map((room) => {
    const snap = roomSnapshot(room);
    return {
      id: snap.room,
      target: snap.target,
      elapsedMs: Date.now() - snap.startedAt,
      spectators: snap.spectators,
      players: snap.players,
    };
  });
}

function onlineCount() {
  let n = 0;
  for (const c of clients.values()) if (c.alive) n += 1;
  onlinePeak = Math.max(onlinePeak, n);
  return n;
}

function broadcastOnline() {
  let specs = 0;
  for (const room of rooms.values()) specs += room.spectators.length;
  const payload = {
    t: 'online',
    n: onlineCount(),
    peak: onlinePeak,
    rooms: rooms.size,
    spectators: specs,
  };
  for (const ws of clients.keys()) send(ws, payload);
}

function removeFromQueue(ws) {
  invites.cancel(ws);
  const i = queue.indexOf(ws);
  if (i >= 0) queue.splice(i, 1);
}

/** 只保留可打印字符，长度收敛到 48，避免 token 被拿来塞垃圾 */
function cleanToken(raw) {
  return String(raw || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
}

function sessionOf(ws) {
  const me = clients.get(ws);
  return me?.token ? sessions.get(me.token) : null;
}

/**
 * 断线重连：同一个 token 回来时，把新连接接回原房间。
 * 返回 true 表示已经处理完（已经发过 resumed），调用方不用再发 hello_ok。
 */
function resumeSession(ws, info, token) {
  info.token = token;
  const s = sessions.get(token);
  if (!s) {
    sessions.set(token, {
      token,
      name: info.name,
      ws,
      room: null,
      watching: null,
      served: 0,
      score: 0,
      timer: null,
    });
    return false;
  }

  const oldWs = s.ws;
  if (oldWs && oldWs !== ws) {
    removeFromQueue(oldWs);
    leaveSpectate(oldWs);
    clients.delete(oldWs);
    try {
      if (oldWs.readyState === 1) oldWs.close(4000, 'replaced');
    } catch {
      /* ignore */
    }
  }
  s.ws = ws;
  info.name = s.name || info.name;
  if (s.timer) {
    clearTimeout(s.timer);
    s.timer = null;
  }

  const room = s.room && rooms.get(s.room);
  if (room && !room.ended) {
    const idx = room.players.indexOf(oldWs);
    if (idx >= 0) room.players[idx] = ws;
    info.room = room.id;
    info.served = s.served || 0;
    info.score = s.score || 0;
    send(ws, {
      t: 'resumed',
      room: room.id,
      privateMatch: room.privateMatch,
      target: TARGET_ORDERS,
      seed: room.seed,
      orders: room.orders,
      players: roomSnapshot(room).players,
      you: { name: info.name, served: info.served, score: info.score },
      youIdx: Math.max(0, room.players.indexOf(ws)),
      graceMs: RESUME_GRACE_MS,
    });
    const rival = room.players.find((p) => p !== ws);
    if (rival) send(rival, { t: 'opp_back', name: info.name });
    broadcastOnline();
    return true;
  }

  // 不在对局里：只恢复昵称，顺手把过期的房间引用清掉
  s.room = null;
  s.served = 0;
  s.score = 0;
  send(ws, { t: 'resumed', room: null, name: info.name, players: [] });
  broadcastOnline();
  return true;
}

/** 记下这局属于哪个 session，掉线时好找回 */
function bindSession(ws, roomId) {
  const s = sessionOf(ws);
  if (!s) return;
  s.room = roomId;
  s.served = 0;
  s.score = 0;
  s.name = clients.get(ws).name;
  s.watching = null;
  if (s.timer) clearTimeout(s.timer);
  s.timer = null;
}

function releaseSession(ws) {
  const s = sessionOf(ws);
  if (!s) return;
  s.room = null;
  s.watching = null;
  if (s.timer) clearTimeout(s.timer);
  s.timer = null;
}

/** 观战者退出（只从 spectators 里摘掉，不动房间） */
function leaveSpectate(ws) {
  const me = clients.get(ws);
  if (!me?.watching) return;
  const room = rooms.get(me.watching);
  me.watching = null;
  if (!room) return;
  const i = room.spectators.indexOf(ws);
  if (i >= 0) room.spectators.splice(i, 1);
  sendCounts(room);
}

/** 把观战人数同步给房间里的人（客户端顶部显示「N 人围观」） */
function sendCounts(room) {
  const n = room.spectators.length;
  broadcast(room, { t: 'spec_count', n });
}

function leaveRoom(ws, reason = 'left', meOverride) {
  // 掉线的连接已经从 clients 里摘掉了，这里允许传入断线当时的快照
  const me = clients.get(ws) || meOverride;
  if (!me) return;
  if (me.watching) {
    const room = rooms.get(me.watching);
    me.watching = null;
    if (room) {
      const i = room.spectators.indexOf(ws);
      if (i >= 0) room.spectators.splice(i, 1);
      sendCounts(room);
    }
  }
  const room = me.room && rooms.get(me.room);
  releaseSession(ws);
  if (!room) return;
  const other = room.players.find((p) => p !== ws);
  if (other) send(other, { t: 'opp_left', reason });
  rooms.delete(room.id);
  for (const p of room.players) {
    const info = clients.get(p);
    if (info) info.room = null;
  }
  // 房间没了，观战者留在原地也没意义，转为「观战结束」回到菜单
  for (const spec of room.spectators) {
    const info = clients.get(spec);
    if (info) info.watching = null;
    send(spec, { t: 'spec_end', reason: 'room_closed' });
  }
  room.spectators.length = 0;
  broadcastOnline();
}

function tryMatch() {
  // Remove stale sockets without losing a waiting opponent.
  for(let i=queue.length-1;i>=0;i--) {
    const ws=queue[i];
    if(!clients.has(ws)||ws.readyState!==ws.OPEN) queue.splice(i,1);
  }
  while(queue.length>=2) createMatch(queue.shift(),queue.shift(),false);
}

function createMatch(a,b,privateMatch) {
  const id = roomId();
  const seed = hashSeed(id);
  const orders = makeOrderSeries(seed, TARGET_ORDERS, { day: 2 });
  const room = { id, privateMatch, players: [a, b], spectators: [], seed, orders, startedAt: Date.now(), ended: false };
  rooms.set(id, room);

  for (const [idx, ws] of [a, b].entries()) {
    const me = clients.get(ws);
    const rival = clients.get(idx === 0 ? b : a);
    me.room = id;
    me.served = 0;
    me.score = 0;
    me.finished = false;
    bindSession(ws, id);
    send(ws, {
      t: 'matched',
      privateMatch,
      room: id,
      seed,
      target: TARGET_ORDERS,
      orders,
      you: { name: me.name },
      opponent: { name: rival?.name || '对手' },
    });
  }
  broadcastOnline();
}

function finishRoom(room, winnerWs, reason) {
  if (room.ended) return;
  room.ended = true;
  const [a, b] = room.players;
  const infoA = clients.get(a);
  const infoB = clients.get(b);
  const scoreA = infoA?.score || 0;
  const scoreB = infoB?.score || 0;
  const winnerInfo = clients.get(winnerWs);

  for (const ws of room.players) {
    const me = clients.get(ws);
    const rival = clients.get(ws === a ? b : a);
    send(ws, {
      t: 'result',
      winner: winnerInfo?.name || '-',
      youWon: ws === winnerWs,
      reason,
      you: { served: me?.served || 0, score: me?.score || 0 },
      opponent: { name: rival?.name || '对手', served: rival?.served || 0, score: rival?.score || 0 },
    });
  }

  // 观战者收到「结局播报」，随后被请回菜单
  for (const spec of room.spectators) {
    const info = clients.get(spec);
    if (info) info.watching = null;
    send(spec, {
      t: 'result',
      spectated: true,
      winner: winnerInfo?.name || '-',
      reason,
      players: [scoreA, scoreB].map((score, i) => {
        const c = clients.get(room.players[i]);
        return { name: c?.name || '厨师', served: c?.served || 0, score };
      }),
    });
  }
  room.spectators.length = 0;

  recordMatch({
    room: room.id,
    winner: winnerInfo?.name || '-',
    scoreA,
    scoreB,
    rounds: TARGET_ORDERS,
    durationMs: Date.now() - room.startedAt,
    season: currentSeason(),
  }).catch((err) => console.warn('[db] 记录对战失败：', err.message));

  rooms.delete(room.id);
  for (const ws of room.players) {
    releaseSession(ws);
    const me = clients.get(ws);
    if (me) {
      me.room = null;
      me.finished = true;
    }
  }
  broadcastOnline();
}

export function attachRooms(server) {
  // 上行只收小消息；下行不受影响
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_PAYLOAD });
  let seq = 0;
  const races=new Regattas(invites,send,match=>recordMatch(match)
    .catch(err=>console.warn('[db] 保存快送对决失败',err.message)));

  wss.on('connection', (ws, req) => {
    const racing=new URL(req.url,'http://localhost').searchParams.get('race')==='1';
    let queryToken = '';
    try {
      queryToken = cleanToken(new URL(req.url, 'http://localhost').searchParams.get('token'));
    } catch {
      /* ignore */
    }
    const info = {
      id: `P${Date.now().toString(36)}${(seq += 1).toString(36)}`,
      name: '匿名厨师',
      room: null,
      watching: null,
      served: 0,
      score: 0,
      finished: false,
      alive: true,
      token: racing ? null : queryToken || null,
      ip: req.socket.remoteAddress,
      rate: { count: 0, reset: Date.now() + RATE_WINDOW_MS, warned: false },
    };
    clients.set(ws, info);
    send(ws, {
      t: 'welcome',
      id: info.id,
      target: TARGET_ORDERS,
      online: onlineCount(),
      graceMs: RESUME_GRACE_MS,
      tickMs: 1000,
      ts: Date.now(),
    });
    broadcastOnline();

    ws.on('pong', () => {
      info.alive = true;
    });

    ws.on('message', (raw) => {
      // 令牌桶：每秒超过 30 条就直接丢弃，只提醒一次
      const now = Date.now();
      if (now > info.rate.reset) {
        info.rate.count = 0;
        info.rate.reset = now + RATE_WINDOW_MS;
        info.rate.warned = false;
      }
      info.rate.count += 1;
      if (info.rate.count > RATE_LIMIT) {
        if (!info.rate.warned) {
          info.rate.warned = true;
          send(ws, { t: 'error', code: 'rate_limited', msg: '操作太快了，慢一点' });
        }
        return;
      }

      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return send(ws, { t: 'error', msg: 'bad json' });
      }
      if (!msg || typeof msg.t !== 'string') return;
      info.alive = true;

      // A racing socket never joins the kitchen queue or a spectator session.
      if(racing) { races.message(ws,msg,now); return; }
      switch (msg.t) {
        case 'hello': {
          info.name = String(msg.name || '匿名厨师').replace(/[<>&"']/g, '').slice(0, 16) || '匿名厨师';
          const token = cleanToken(msg.token);
          if (token) {
            const resumed = resumeSession(ws, info, token);
            if (resumed) break;
          }
          send(ws, { t: 'hello_ok', name: info.name, id: info.id, token: info.token || null });
          break;
        }
        case 'invite_host':
        case 'invite_join': {
          if(info.room || info.watching) return send(ws,{t:'invite_error',msg:'请先离开当前对局'});
          removeFromQueue(ws);
          info.name=String(msg.name||info.name).replace(/[<>&"']/g,'').trim().slice(0,16)||'匿名厨师';
          if(msg.t==='invite_host') {
            const {code}=invites.open(ws,'kitchen');
            send(ws,{t:'invite_ready',code,ttlMs:INVITE_MS});
          } else {
            const slot=invites.claim(ws,'kitchen',msg.code);
            if(!slot || !clients.has(slot.host) || slot.host.readyState!==slot.host.OPEN) {
              return send(ws,{t:'invite_error',msg:'房间码无效或已过期，请检查后重试'});
            }
            createMatch(slot.host,ws,true);
          }
          break;
        }
        case 'queue': {
          if (info.room||info.watching) return send(ws, { t: 'error', msg: '请先离开当前对局' });
          info.name = String(msg.name || info.name).replace(/[<>&"']/g, '').slice(0, 16) || info.name;
          removeFromQueue(ws);
          queue.push(ws);
          send(ws, { t: 'queued', online: onlineCount(), waiting: queue.length });
          tryMatch();
          break;
        }
        case 'cancel': {
          removeFromQueue(ws);
          send(ws, { t: 'cancelled' });
          break;
        }
        case 'progress': {
          const room = info.room && rooms.get(info.room);
          if (!room || room.ended) return;
          const served = Math.max(0, Math.min(TARGET_ORDERS, Number(msg.served) || 0));
          const score = Math.max(0, Math.min(999999, Number(msg.score) || 0));
          info.served = served;
          info.score = score;
          broadcast(room, { t: 'opp', room: room.id, served, score, lastScore: Number(msg.lastScore) || 0 }, ws);
          // 观战者需要知道是谁在涨分
          broadcastSpec(room, {
            t: 'spec',
            ...roomSnapshot(room),
            last: { name: info.name, score, served },
          });

          if (served >= TARGET_ORDERS) {
            const [a, b] = room.players;
            const rival = clients.get(ws === a ? b : a);
            if (rival?.served >= TARGET_ORDERS) {
              const winnerWs = rival.score >= info.score ? (ws === a ? b : a) : ws;
              finishRoom(room, winnerWs, 'both_done');
            } else {
              finishRoom(room, ws, 'race');
            }
          }
          break;
        }
        case 'spectate': {
          if (info.room) return send(ws, { t: 'error', msg: '对战中不能观战' });
          const room = rooms.get(String(msg.room || ''));
          if (!room || room.privateMatch) return send(ws, { t: 'spec_end', reason: 'room_closed' });
          removeFromQueue(ws);
          if (room.ended) return send(ws, { t: 'spec_end', reason: 'ended' });
          if (info.watching === room.id) return send(ws, { t: 'spectate_ok', ...roomSnapshot(room) });
          if (info.watching) leaveSpectate(ws);
          if (room.spectators.length >= 40) return send(ws, { t: 'error', msg: '围观人数已满' });
          room.spectators.push(ws);
          info.watching = room.id;
          send(ws, { t: 'spectate_ok', ...roomSnapshot(room) });
          sendCounts(room);
          break;
        }
        case 'unspectate': {
          leaveSpectate(ws);
          send(ws, { t: 'spec_end', reason: 'left' });
          break;
        }
        case 'emote': {
          const emote = String(msg.e || '');
          if (!EMOTES.includes(emote)) return;
          const room = (info.room && rooms.get(info.room)) || (info.watching && rooms.get(info.watching));
          if (!room) return;
          broadcast(room, { t: 'emote', from: info.name, e: emote }, ws);
          break;
        }
        case 'rooms': {
          send(ws, { t: 'rooms', rows: listRooms() });
          break;
        }
        case 'surrender': {
          const room = info.room && rooms.get(info.room);
          if (!room) return;
          const rival = room.players.find((p) => p !== ws);
          if (rival) finishRoom(room, rival, 'surrender');
          break;
        }
        case 'leave': {
          removeFromQueue(ws);
          leaveRoom(ws);
          break;
        }
        case 'ping':
          send(ws, { t: 'pong', ts: msg.ts });
          break;
        default:
          break;
      }
    });

    ws.on('close', () => {
      const me = clients.get(ws);
      if (!me) return;
      me.alive = false;
      me.disconnected = true;
      if(racing) races.leave(ws);
      removeFromQueue(ws);

      const room = me.room && rooms.get(me.room);
      const session = me.token && sessions.get(me.token);

      // 对局中掉线：先留一个 12 秒的宽限窗口等重连，不急着判负
      if (session && room && !room.ended && room.players.includes(ws)) {
        session.room = room.id;
        session.served = me.served;
        session.score = me.score;
        session.ws = ws;
        if (session.timer) clearTimeout(session.timer);
        session.timer = setTimeout(() => {
          session.timer = null;
          sessions.delete(session.token);
          clients.delete(ws);
          leaveRoom(ws, 'disconnected', me);
          broadcastOnline();
        }, RESUME_GRACE_MS);
        const rival = room.players.find((p) => p !== ws);
        if (rival) send(rival, { t: 'opp_away', graceMs: RESUME_GRACE_MS, name: me.name });
        broadcastOnline();
        return;
      }

      clients.delete(ws);
      if (session) {
        if (session.timer) clearTimeout(session.timer);
        sessions.delete(session.token);
      }
      leaveRoom(ws, 'disconnected', me);
      broadcastOnline();
    });
    ws.on('error', () => ws.terminate());
  });

  // 服务端每秒给所有进行中的房间推一次权威快照：
  // 客户端即使漏掉一条 opp / spec，也能在一个 tick 内对齐
  const tick = setInterval(() => {
    for(const host of invites.expire()) send(host,{t:'invite_expired'});
    for (const room of rooms.values()) {
      if (room.ended) continue;
      const snapshot = roomSnapshot(room);
      const players = snapshot.players.map((p, i) => ({
        ...p,
        away: !clients.get(room.players[i])?.alive,
      }));
      const payload = {
        t: 'tick',
        room: room.id,
        elapsedMs: Math.max(0, Date.now() - room.startedAt),
        target: TARGET_ORDERS,
        players,
        spectators: room.spectators.length,
        ts: Date.now(),
      };
      // 每个选手单独发一份，带 you 索引，同名也不会认错对手
      room.players.forEach((playerWs, idx) => send(playerWs, { ...payload, you: idx }));
      broadcastSpec(room, { t: 'spec', ...snapshot });
    }
  }, 1000);

  const raceTimer=setInterval(()=>{ if(races.races.size) races.step(); },60);
  const heartbeat = setInterval(() => {
    for (const [ws, info] of clients) {
      if (!info.alive) {
        ws.terminate();
        continue;
      }
      info.alive = false;
      try {
        ws.ping();
      } catch {
        /* ignore */
      }
    }
  }, 25000);
  wss.on('close', () => {
    clearInterval(heartbeat);
    clearInterval(raceTimer);
    clearInterval(tick);
  });

  console.log('  ⚡ WebSocket 对战房间已挂载  →  ws://localhost/ws');
  return wss;
}
