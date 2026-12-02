/**
 * 联机对战房间（WebSocket）
 * 匹配 → 双方收到同一份种子订单 → 各自本地做菜 → 实时互通进度 → 先完成者胜
 */
import { WebSocketServer } from 'ws';
import { makeOrderSeries, hashSeed } from '../public/js/shared/recipes.js';
import { recordMatch } from './db.js';
import { currentSeason } from '../public/js/shared/season.js';

export const TARGET_ORDERS = 3;

/** 允许的表情（白名单，避免被塞任意字符） */
export const EMOTES = ['🔥', '👏', '😭', '🙌', '😤', '🍔'];

const clients = new Map(); // ws -> { id, name, room, watching, served, score, finished, alive }
const queue = []; // 等待匹配的 ws
const rooms = new Map(); // roomId -> { id, players:[ws], spectators:[ws], seed, orders, startedAt, ended }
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
  return [...rooms.values()].map((room) => {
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
  const i = queue.indexOf(ws);
  if (i >= 0) queue.splice(i, 1);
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

function leaveRoom(ws, reason = 'left') {
  const me = clients.get(ws);
  if (me?.watching) leaveSpectate(ws);
  const room = me?.room && rooms.get(me.room);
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
  while (queue.length >= 2) {
    const a = queue.shift();
    const b = queue.shift();
    if (!a || !b || a.readyState !== a.OPEN || b.readyState !== b.OPEN) {
      if (b && b.readyState === b.OPEN) queue.unshift(b);
      continue;
    }
    const id = roomId();
    const seed = hashSeed(id);
    const orders = makeOrderSeries(seed, TARGET_ORDERS, { day: 2 });
    const room = { id, players: [a, b], spectators: [], seed, orders, startedAt: Date.now(), ended: false };
    rooms.set(id, room);

    for (const [idx, ws] of [a, b].entries()) {
      const me = clients.get(ws);
      const rival = clients.get(idx === 0 ? b : a);
      me.room = id;
      me.served = 0;
      me.score = 0;
      me.finished = false;
      send(ws, {
        t: 'matched',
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

  try {
    recordMatch({
      room: room.id,
      winner: winnerInfo?.name || '-',
      scoreA,
      scoreB,
      rounds: TARGET_ORDERS,
      durationMs: Date.now() - room.startedAt,
      season: currentSeason(),
    });
  } catch (err) {
    console.warn('[db] 记录对战失败：', err.message);
  }

  rooms.delete(room.id);
  for (const ws of room.players) {
    const me = clients.get(ws);
    if (me) {
      me.room = null;
      me.finished = true;
    }
  }
  broadcastOnline();
}

export function attachRooms(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  let seq = 0;

  wss.on('connection', (ws, req) => {
    const info = {
      id: `P${Date.now().toString(36)}${(seq += 1).toString(36)}`,
      name: '匿名厨师',
      room: null,
      watching: null,
      served: 0,
      score: 0,
      finished: false,
      alive: true,
      ip: req.socket.remoteAddress,
    };
    clients.set(ws, info);
    send(ws, { t: 'welcome', id: info.id, target: TARGET_ORDERS, online: onlineCount() });
    broadcastOnline();

    ws.on('pong', () => {
      info.alive = true;
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return send(ws, { t: 'error', msg: 'bad json' });
      }
      if (!msg || typeof msg.t !== 'string') return;
      info.alive = true;

      switch (msg.t) {
        case 'hello': {
          info.name = String(msg.name || '匿名厨师').replace(/[<>&"']/g, '').slice(0, 16) || '匿名厨师';
          send(ws, { t: 'hello_ok', name: info.name, id: info.id });
          break;
        }
        case 'queue': {
          if (info.room) return send(ws, { t: 'error', msg: 'already in room' });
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
          broadcast(room, { t: 'opp', served, score, lastScore: Number(msg.lastScore) || 0 }, ws);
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
          if (!room) return send(ws, { t: 'spec_end', reason: 'room_closed' });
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
      if (me) me.alive = false;
      removeFromQueue(ws);
      leaveRoom(ws, 'disconnected');
      clients.delete(ws);
      broadcastOnline();
    });
    ws.on('error', () => ws.terminate());
  });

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
  wss.on('close', () => clearInterval(heartbeat));

  console.log('  ⚡ WebSocket 对战房间已挂载  →  ws://localhost/ws');
  return wss;
}
