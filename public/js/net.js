/**
 * 网络层：REST（战绩 / 排行榜）+ WebSocket（联机对战）
 */
const API_BASE = '';

async function request(path, options = {}) {
  const res = await fetch(API_BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const api = {
  health: () => request('/api/health'),
  stats: () => request('/api/stats'),
  leaderboard: (mode = 'solo', limit = 8, season = 'current') =>
    request(`/api/leaderboard?mode=${mode}&limit=${limit}&season=${encodeURIComponent(season)}`),
  seasons: () => request('/api/seasons'),
  rooms: () => request('/api/rooms'),
  submitRun: (payload) =>
    request('/api/runs', { method: 'POST', body: JSON.stringify(payload) }),
};

export class DuelClient {
  constructor() {
    this.ws = null;
    this.listeners = new Map();
    this.status = 'idle'; // idle | connecting | online | queued | matched | closed
    this.name = '厨师';
    this.online = 0;
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type).delete(fn);
  }

  emit(type, payload) {
    for (const fn of this.listeners.get(type) || []) fn(payload);
  }

  connect(name) {
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return Promise.resolve();
    this.name = name || this.name;
    this.status = 'connecting';
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws = ws;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('连接超时')), 8000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        this.status = 'online';
        this.send({ t: 'hello', name: this.name });
        resolve();
      });
      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.t === 'welcome' || msg.t === 'online') this.online = msg.n ?? msg.online ?? this.online;
        if (msg.t === 'queued') this.status = 'queued';
        if (msg.t === 'matched') this.status = 'matched';
        if (msg.t === 'result') this.status = 'online';
        this.emit(msg.t, msg);
      });
      ws.addEventListener('close', () => {
        this.status = 'closed';
        this.emit('closed');
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('无法连接对战服务器'));
      });
    });
  }

  send(payload) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(payload));
  }

  queue(name) {
    this.name = name || this.name;
    this.send({ t: 'hello', name: this.name });
    this.send({ t: 'queue', name: this.name });
  }

  cancel() {
    this.send({ t: 'cancel' });
    this.status = 'online';
  }

  progress(payload) {
    this.send({ t: 'progress', ...payload });
  }

  surrender() {
    this.send({ t: 'surrender' });
  }

  /** 进入观战：room 为房间号，服务端回 spectate_ok / spec_end */
  spectate(room) {
    this.send({ t: 'spectate', room });
  }

  unspectate() {
    this.send({ t: 'unspectate' });
  }

  /** 表情：只接受服务端白名单里的字符 */
  emote(e) {
    this.send({ t: 'emote', e });
  }

  /** 拉一次进行中的房间列表（走 ws，省一次 REST） */
  fetchRooms() {
    this.send({ t: 'rooms' });
  }

  close() {
    this.send({ t: 'leave' });
    if (this.ws) this.ws.close();
    this.ws = null;
    this.status = 'idle';
  }
}
