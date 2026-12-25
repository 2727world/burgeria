/**
 * 网络层：REST（战绩 / 排行榜）+ WebSocket（联机对战）
 *
 * WebSocket 这块负责四件事：
 *  1. 连接与心跳：每 2.5s 发一次 ping，算出 RTT 显示在界面上
 *  2. 断线重连：指数退避重试，最多 5 次；对局中掉线有 12s 宽限期，回来接着打
 *  3. 发送队列：连接还没 OPEN 时的消息先缓存，握手后按序补发
 *  4. 进度节流：120ms 内的多次上菜合并成一条，避免刷爆上行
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
  voyageBoard: route => request('/api/voyage?route=' + encodeURIComponent(route), { signal: AbortSignal.timeout(6500) }),
  submitVoyage: payload => request('/api/voyage', {
    method: 'POST', body: JSON.stringify(payload), signal: AbortSignal.timeout(6500),
  }),
  rushBoard: () => request('/api/rush'),
  submitRush: (payload) =>
    request('/api/rush', { method: 'POST', body: JSON.stringify(payload), signal: AbortSignal.timeout(6500) }),
  leaderboard: (mode = 'solo', limit = 8, season = 'current') =>
    request(`/api/leaderboard?mode=${mode}&limit=${limit}&season=${encodeURIComponent(season)}`),
  seasons: () => request('/api/seasons'),
  rooms: () => request('/api/rooms'),
  submitRun: (payload) =>
    request('/api/runs', { method: 'POST', body: JSON.stringify(payload) }),
};

/**
 * 埋点：只记五个节点（进店 / 开局 / 日结 / 倒闭 / 主动退出）。
 * 不阻塞游戏 —— 失败就当没发生；页面关闭时用 sendBeacon 发最后一条。
 */
const trackQueue = [];
let trackTimer = 0;

function flushTrack(useBeacon = false) {
  if (!trackQueue.length) return;
  const batch = trackQueue.splice(0, trackQueue.length);
  for (const ev of batch) {
    const body = JSON.stringify(ev);
    try {
      if (useBeacon && navigator.sendBeacon) {
        navigator.sendBeacon('/api/events', new Blob([body], { type: 'application/json' }));
      } else {
        fetch('/api/events', {
          method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true,
        }).catch(() => {});
      }
    } catch {
      /* 埋点失败不影响玩 */
    }
  }
}

export function track(kind, player, { day = 1, value = 0 } = {}) {
  trackQueue.push({ kind, player, day, value, season: undefined });
  // 合并 800ms 内的多条，避免连点时刷接口
  if (trackTimer) return;
  trackTimer = setTimeout(() => {
    trackTimer = 0;
    flushTrack();
  }, 800);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flushTrack(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushTrack(true);
  });
}

const TOKEN_KEY = 'burgeria.net.token';
const PING_EVERY = 2500;
const PROGRESS_GAP = 120;
const MAX_RETRIES = 5;

/** 每个标签页一个会话 id：重连时服务端靠它把连接接回原房间 */
function readToken() {
  try {
    let token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) {
      token = (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
      sessionStorage.setItem(TOKEN_KEY, token);
    }
    return token;
  } catch {
    return `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  }
}

export class DuelClient {
  constructor() {
    this.ws = null;
    this.listeners = new Map();
    this.status = 'idle'; // idle | connecting | online | queued | matched | reconnecting | closed
    this.name = '厨师';
    this.online = 0;
    this.latency = 0;
    this.token = readToken();
    this.pending = [];
    this.attempts = 0;
    this.manualClose = false;
    this.intent = 'idle'; // idle | queue
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.progressTimer = null;
    this.progressLast = null;
    this.progressSentAt = 0;
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type).delete(fn);
  }

  emit(type, payload) {
    for (const fn of this.listeners.get(type) || []) fn(payload);
  }

  get connected() {
    return !!this.ws && this.ws.readyState === 1;
  }

  connect(name) {
    if (this.connected) return Promise.resolve();
    if (this.ws?.readyState === 0) return this.connecting;
    this.name = name || this.name;
    this.manualClose = false;
    this.status = 'connecting';

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?token=${encodeURIComponent(this.token)}`);
    this.ws = ws;

    return this.connecting = new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('连接超时'));
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      }, 8000);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        if(this.ws!==ws) { ws.close(); return; }
        this.status = 'online';
        this.attempts = 0;
        this.send({ t: 'hello', name: this.name, token: this.token }, true);
        this.flush();
        this.startPing();
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      ws.addEventListener('message', (ev) => {
        if(this.ws!==ws) return;
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.t === 'pong') {
          const rtt = Math.max(0, Math.round(performance.now() - msg.ts));
          this.latency = this.latency ? Math.round(this.latency * 0.6 + rtt * 0.4) : rtt;
          this.emit('latency', this.latency);
          return;
        }
        if (msg.t === 'welcome' || msg.t === 'online') this.online = msg.n ?? msg.online ?? this.online;
        if (msg.t === 'queued') this.status = 'queued';
        if (msg.t === 'matched') {
          this.status = 'matched';
          this.intent = 'matched';
        }
        if (msg.t === 'resumed' && msg.room) this.status = 'matched';
        if (msg.t === 'result') {
          this.status = 'online';
          this.intent = 'idle';
        }
        this.emit(msg.t, msg);
      });

      ws.addEventListener('close', () => {
        clearTimeout(timer);
        if (!settled) {settled=true; reject(new Error('连接已关闭'));}
        if(this.ws!==ws) return;
        this.stopPing();
        if (this.manualClose) {
          this.status = 'idle';
          this.emit('closed', { manual: true });
          return;
        }
        this.status = 'closed';
        this.emit('closed');
        this.scheduleReconnect();
      });

      ws.addEventListener('error', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error('无法连接对战服务器'));
        }
      });
    });
  }

  /** 指数退避重连：0.8s / 1.6s / 3.2s / 6.4s / 8s */
  scheduleReconnect() {
    if (this.manualClose) return;
    if (this.reconnectTimer) return;
    if (this.attempts >= MAX_RETRIES) {
      this.status = 'closed';
      this.emit('offline', { attempts: this.attempts });
      return;
    }
    this.attempts += 1;
    const delay = Math.min(8000, 800 * 2 ** (this.attempts - 1));
    this.status = 'reconnecting';
    this.emit('reconnecting', { attempt: this.attempts, delay });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect(this.name)
        .then(() => {
          this.attempts = 0;
          this.emit('reconnected', { name: this.name });
          if (this.intent === 'queue' && this.status !== 'matched') this.queue(this.name);
        })
        .catch(() => {
          /* close 事件会继续安排下一次 */
        });
    }, delay);
  }

  startPing() {
    this.stopPing();
    const beat = () => {
      if (!this.connected) return;
      this.send({ t: 'ping', ts: performance.now() });
    };
    beat();
    this.pingTimer = setInterval(beat, PING_EVERY);
  }

  stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  /** immediate=true 时无视队列直接发（握手消息用） */
  send(payload, immediate = false) {
    const text = JSON.stringify(payload);
    if (this.connected) {
      this.ws.send(text);
      return true;
    }
    if (immediate || this.manualClose) return false;
    if (this.pending.length < 20) this.pending.push(text);
    return false;
  }

  flush() {
    if (!this.connected) return;
    const rows = this.pending.splice(0);
    for (const row of rows) this.ws.send(row);
  }

  queue(name) {
    this.name = name || this.name;
    this.intent = 'queue';
    this.send({ t: 'hello', name: this.name, token: this.token });
    this.send({ t: 'queue', name: this.name });
  }

  invite(code='') {
    this.intent='idle';
    this.status='inviting';
    this.send({t:code?'invite_join':'invite_host',name:this.name,code});
  }

  cancel() {
    this.intent = 'idle';
    this.send({ t: 'cancel' });
    this.status = 'online';
  }

  /** 120ms 窗口内合并多次上菜上报，窗口结束时补发最后一次 */
  progress(payload) {
    this.progressLast = payload;
    const now = performance.now();
    if (now - this.progressSentAt >= PROGRESS_GAP && !this.progressTimer) {
      this.progressSentAt = now;
      this.send({ t: 'progress', ...payload });
      return;
    }
    if (this.progressTimer) return;
    this.progressTimer = setTimeout(() => {
      this.progressTimer = null;
      if (!this.progressLast) return;
      this.progressSentAt = performance.now();
      this.send({ t: 'progress', ...this.progressLast });
    }, PROGRESS_GAP);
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
    this.manualClose = true;
    this.intent = 'idle';
    this.stopPing();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.progressTimer) clearTimeout(this.progressTimer);
    this.progressTimer = null;
    this.pending.length = 0;
    this.send({ t: 'leave' });
    if (this.ws) this.ws.close();
    this.ws = null;
    this.status = 'idle';
  }
}
