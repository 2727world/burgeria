/**
 * Burgeria 服务端：静态资源 + JSON API（后续挂载 WebSocket 对战房间）
 */
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, resolve, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addRun, saveRush, rushBoard, saveVoyage, voyageBoard, leaderboard, stats, playerHistory, recentMatches, seasonList, dbKind,
  addEvent, eventSummary, todayFlow,
} from './db.js';
import { validRoute, replayVoyage, VOYAGE_VERSION } from '../public/js/shared/voyage.js';
import { replayRush, rushDay, ROUND_MS } from '../public/js/shared/rush.js';
import { currentSeason } from '../public/js/shared/season.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, '..', 'public');
const PORT = Number(process.env.PORT) || 5173;
const STARTED_AT = Date.now();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  // Blender 导出的后厨模型：不写 glb 这条，浏览器会当二进制流拒绝解析
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
};

/** 极简令牌桶：防止有人刷榜单 */
const buckets = new Map();
function allow(ip, limit, windowMs) {
  const now = Date.now();
  const bucket = buckets.get(ip);
  if (!bucket || now > bucket.reset) {
    buckets.set(ip, { count: 1, reset: now + windowMs });
    if (buckets.size > 5000) buckets.clear();
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

function sendJSON(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 32 * 1024) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolveBody({});
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, urlPath) {
  const rel = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  const filePath = join(PUBLIC_DIR, rel || 'index.html');
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  let stats;
  try {
    stats = statSync(filePath);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
    return;
  }
  if (stats.isDirectory()) {
    res.writeHead(302, { Location: `${urlPath.replace(/\/$/, '')}/index.html` }).end();
    return;
  }
  const ext = extname(filePath).toLowerCase();
  // 所有静态资源都走「每次重验证」：带 ETag，没变就回 304（几字节），变了立刻给新的。
  // 原来是 public, max-age=60 —— 改完代码得干等一分钟才生效，改完 bug 一刷新还是旧的，
  // 很容易被当成「没修好」。这个游戏在持续迭代，正确性优先于省这几十毫秒。
  const etag = `W/"${stats.size.toString(16)}-${Math.round(stats.mtimeMs).toString(16)}"`;
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    ETag: etag,
    'Last-Modified': stats.mtime.toUTCString(),
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers).end();
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': stats.size });
  createReadStream(filePath).pipe(res);
}

export async function createServer() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const path = url.pathname;

    try {
      if (path === '/api/health') {
        return sendJSON(res, 200, {
          ok: true,
          uptimeMs: Date.now() - STARTED_AT,
          node: process.version,
          db: dbKind,
        });
      }

      if (path === '/api/stats' && req.method === 'GET') {
        // 基础总量 + 埋点口径（今日开局 / 七日内漏斗 / 回访率）
        const [base, events, today] = await Promise.all([stats(), eventSummary(), todayFlow()]);
        return sendJSON(res, 200, {
          ok: true, ...base, today, events, recent: await recentMatches(5),
        });
      }

      if (path === '/api/voyage' && req.method === 'GET') {
        const key = url.searchParams.get('route') ?? '0';
        const route = Number(key);
        if (!validRoute(route) || String(route) !== key) {
          return sendJSON(res, 400, { ok: false, error: '航线不存在' });
        }
        return sendJSON(res, 200, { ok: true, route, rows: await voyageBoard(route) });
      }

      if (path === '/api/voyage' && req.method === 'POST') {
        if (!allow('voyage:' + req.socket.remoteAddress, 12, 60_000)) {
          return sendJSON(res, 429, { ok: false, error: '提交过于频繁' });
        }
        const input = await readBody(req);
        const result = input?.version === VOYAGE_VERSION && typeof input.player === 'string' &&
          replayVoyage(input.route, input.gear, input.inputs);
        if (!result) return sendJSON(res, 400, { ok: false, error: '无效或未过关的航行记录' });
        const placement = await saveVoyage(input.route, input.player, result);
        return sendJSON(res, 201, { ok: true, route: input.route, ...result, ...placement });
      }

      if (path === '/api/rush' && req.method === 'GET') {
        const day = rushDay();
        return sendJSON(res, 200, { ok: true, day, rows: await rushBoard(day) });
      }

      if (path === '/api/rush' && req.method === 'POST') {
        const ip = req.socket.remoteAddress || 'unknown';
        if (!allow('rush:' + ip, 10, 60_000)) {
          return sendJSON(res, 429, { ok: false, error: '提交过于频繁' });
        }
        const body = await readBody(req);
        const day = body?.day;
        // Allow a round that began just before midnight to finish on yesterday's board.
        const now = Date.now();
        const validDay = day === rushDay(now) || day === rushDay(now - ROUND_MS - 30_000);
        const result = validDay && replayRush(day, body.drops);
        if (!result || !result.score || typeof body.player !== 'string') {
          return sendJSON(res, 400, { ok: false, error: '日期或落点记录无效' });
        }
        const placement = await saveRush(day, body.player, result.score);
        return sendJSON(res, 201, { ok: true, day, ...result, ...placement });
      }

      if (path === '/api/leaderboard' && req.method === 'GET') {
        const mode = url.searchParams.get('mode') || 'solo';
        const limit = Number(url.searchParams.get('limit')) || 10;
        const season = url.searchParams.get('season') || 'current';
        return sendJSON(res, 200, {
          ok: true, mode, season: season === 'all' ? 'all' : (season === 'current' ? currentSeason() : season),
          rows: await leaderboard(mode, limit, season),
        });
      }

      if (path === '/api/seasons' && req.method === 'GET') {
        return sendJSON(res, 200, {
          ok: true,
          current: currentSeason(),
          rows: await seasonList(8),
        });
      }

      if (path === '/api/rooms' && req.method === 'GET') {
        try {
          const { listRooms, EMOTES } = await import('./rooms.js');
          return sendJSON(res, 200, { ok: true, rows: listRooms(), emotes: EMOTES });
        } catch {
          return sendJSON(res, 200, { ok: true, rows: [], emotes: [] });
        }
      }

      if (path.startsWith('/api/players/') && req.method === 'GET') {
        const name = decodeURIComponent(path.slice('/api/players/'.length));
        return sendJSON(res, 200, { ok: true, name, rows: await playerHistory(name, 5) });
      }

      if (path === '/api/events' && req.method === 'POST') {
        // 埋点比战绩频繁：同一 IP 每分钟 120 条上限，超了就静默丢弃，绝不报错打断游戏
        const ip = req.socket.remoteAddress || 'unknown';
        if (!allow(ip, 120, 60_000)) return sendJSON(res, 202, { ok: true, dropped: true });
        const body = await readBody(req);
        try {
          return sendJSON(res, 201, await addEvent(body));
        } catch {
          return sendJSON(res, 202, { ok: false, skipped: true });
        }
      }

      if (path === '/api/runs' && req.method === 'POST') {
        const ip = req.socket.remoteAddress || 'unknown';
        if (!allow(ip, 30, 60_000)) {
          return sendJSON(res, 429, { ok: false, error: '提交太频繁，休息一下' });
        }
        const body = await readBody(req);
        return sendJSON(res, 201, { ok: true, ...(await addRun(body)) });
      }

      if (path.startsWith('/api/')) {
        return sendJSON(res, 404, { ok: false, error: 'unknown endpoint' });
      }

      return serveStatic(req, res, path);
    } catch (err) {
      const code = err.message === 'invalid json' ? 400 : 500;
      return sendJSON(res, code, { ok: false, error: err.message });
    }
  });

  return server;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const server = await createServer();
  try {
    const { attachRooms } = await import('./rooms.js');
    attachRooms(server);
  } catch (err) {
    console.warn('[ws] 对战房间未加载：', err.message);
  }
  // 绑定 0.0.0.0：本地是 localhost，部署到云上要走反代就得听所有网卡
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  🍔 Burgeria 已启动  →  http://localhost:${PORT}\n`);
  });
}
