/**
 * 联机对战房间（WebSocket）
 * 匹配 → 双方收到同一份种子订单 → 各自本地做菜 → 实时互通进度 → 先完成者胜
 */
import { WebSocketServer } from 'ws';
import { makeOrderSeries, hashSeed } from '../public/js/shared/recipes.js';
import { recordMatch } from './db.js';

export const TARGET_ORDERS = 3;

const clients = new Map(); // ws -> { id, name, room, served, score, finished, alive }
const queue = []; // 等待匹配的 ws
const rooms = new Map(); // roomId -> { id, players:[ws], seed, orders, startedAt, ended }
let onlinePeak = 0;
let roomSeq = 0;

const roomId = () => `R${Date.now().toString(36)}${(roomSeq += 1).toString(36)}`;

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

function broadcast(room, payload, except) {
  for (const ws of room.players) if (ws !== except) send(ws, payload);
}

function onlineCount() {
  let n = 0;
  for (const c of clients.values()) if (c.alive) n += 1;
  onlinePeak = Math.max(onlinePeak, n);
  return n;
}

function broadcastOnline() {
  const payload = { t: 'online', n: onlineCount(), peak: onlinePeak, rooms: rooms.size };
  for (const ws of clients.keys()) send(ws, payload);
}

function removeFromQueue(ws) {
  const i = queue.indexOf(ws);
  if (i >= 0) queue.splice(i, 1);
}

function leaveRoom(ws, reason = 'left') {
  const me = clients.get(ws);
  const room = me?.room && rooms.get(me.room);
  if (!room) return;
  const other = room.players.find((p) => p !== ws);
  if (other) send(other, { t: 'opp_left', reason });
  rooms.delete(room.id);
  for (const p of room.players) {
    const info = clients.get(p);
    if (info) info.room = null;
  }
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
    const room = { id, players: [a, b], seed, orders, startedAt: Date.now(), ended: false };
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

  try {
    recordMatch({
      room: room.id,
      winner: winnerInfo?.name || '-',
      scoreA,
      scoreB,
      rounds: TARGET_ORDERS,
      durationMs: Date.now() - room.startedAt,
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
