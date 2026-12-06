/**
 * 观战 / 表情 / 赛季回归
 * 三方：选手 A、选手 B、观战者 C
 * 视图：观战大厅 → 进入观战 → 实时比分 → 双向表情 → 结局播报 → 排行榜赛季切换
 * 用法：node scripts/watch.mjs [baseUrl]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const errors = [];
const watch = (page, tag) => {
  page.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text()}`);
  });
};

async function newPlayer(tag, name) {
  // 三个页面同时跑软件 WebGL 很吃 CPU：视口收小 + 关 Bloom，游戏时间才接近真实速度
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 } });
  const page = await ctx.newPage();
  watch(page, tag);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate((n) => {
    localStorage.setItem('burgeria.tutorial', 'done');
    localStorage.setItem('burgeria.quality', 'low');
    localStorage.setItem('burgeria.3d', 'off');
    localStorage.setItem('burgeria.name', n);
  }, name);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  return page;
}

const log = (label, value) => console.log(`${label}:`, JSON.stringify(value));

const pageA = await newPlayer('playerA', '我是一号');
const pageB = await newPlayer('playerB', '对手阿铁');
const pageC = await newPlayer('spectator', '围观群众');

// ---------------- 开局：A、B 匹配
await pageA.click('#btn-duel');
await pageB.click('#btn-duel');
await pageA.waitForTimeout(2400);

const matched = await pageA.evaluate(() => window.__burgeria.game.duel !== null);
log('A 已进入对局', matched);

// ---------------- 观战大厅
await pageC.click('#btn-watch');
await pageC.waitForTimeout(900);
await pageC.screenshot({ path: `${OUT}/40-watch-list.png` });
const rooms = await pageC.$$eval('#watch-list li', (els) =>
  els.map((el) => el.textContent.replace(/\s+/g, ' ').trim()));
log('观战大厅', rooms);

const hasButton = await pageC.locator('#watch-list [data-room]').count();
if (!hasButton) {
  console.log('!! 没有可观的房间，用例中止');
  console.log('errors:', JSON.stringify(errors));
  await browser.close();
  process.exit(1);
}
await pageC.click('#watch-list [data-room]');
await pageC.waitForTimeout(900);
await pageC.screenshot({ path: `${OUT}/41-spectate.png` });

const specVisible = await pageC.locator('#screen-spectate.is-active').count();
const specNames = await pageC.$$eval('.spec-side .who b', (els) => els.map((e) => e.textContent));
log('进入观战', { specVisible, specNames });

// ---------------- 实时比分：A 出一单
const serveOnce = () =>
  pageA.evaluate(() => {
    const g = window.__burgeria.game;
    if (!g.activeOrder) return false;
    g.stack = g.activeOrder.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
    g.activeOrder.friesDone = { quality: 0.95 };
    g.serve();
    return true;
  });

for (let i = 0; i < 40; i += 1) {
  if (await serveOnce()) break;
  await pageA.waitForTimeout(500);
}
await pageC.waitForTimeout(800);
const specScore = await pageC.$$eval('.spec-side .big', (els) => els.map((e) => e.textContent));
const specPips = await pageC.$$eval('.spec-side .pips i.on', (els) => els.length);
log('观战实时比分', { specScore, specPips });
await pageC.screenshot({ path: `${OUT}/42-spectate-live.png` });

// ---------------- 双向表情
// A 用界面上的表情坞发一个
await pageA.click('#btn-emote');
await pageA.waitForTimeout(250);
await pageA.screenshot({ path: `${OUT}/47-duel-emote.png` });
await pageA.click('#emote-panel button[data-e="🔥"]');
await pageA.waitForTimeout(700);
const aOwn = await pageA.$$eval('#emote-feed .emote-bubble b', (els) => els.map((e) => e.textContent));
const cSeesA = await pageC.$$eval('#emote-feed .emote-bubble b', (els) => els.map((e) => e.textContent));
log('A 发表情', { aOwn, cSeesA });

// 观战者回一个
await pageC.click('#spec-emotes button[data-e="👏"]');
await pageC.waitForTimeout(700);
const aSeesC = await pageA.$$eval('#emote-feed .emote-bubble', (els) =>
  els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
log('观战者发表情 → A 收到', aSeesC);
await pageC.screenshot({ path: `${OUT}/43-spectate-emote.png` });

// ---------------- 打完：A 连出三单
for (let i = 0; i < 160; i += 1) {
  const done = await pageA.evaluate(() => !!document.querySelector('#screen-result.is-active'));
  if (done) break;
  await serveOnce();
  await pageA.waitForTimeout(450);
}
await pageC.waitForTimeout(1200);
const specResult = await pageC.locator('#screen-result.is-active').count();
const specTitle = await pageC.locator('#result-title').textContent();
const againHidden = await pageC.locator('#btn-again').isHidden();
log('观战结局', { specResult, specTitle, againHidden });
await pageC.screenshot({ path: `${OUT}/44-spectate-result.png` });

// ---------------- 排行榜赛季切换
await pageC.click('#btn-result-menu');
await pageC.waitForTimeout(600);
await pageC.click('#btn-board');
await pageC.waitForTimeout(700);
const seasonLine = await pageC.locator('#season-line').textContent();
await pageC.screenshot({ path: `${OUT}/45-board-season.png` });
await pageC.click('#season-tabs .tab[data-season="all"]');
await pageC.waitForTimeout(700);
const seasonLineAll = await pageC.locator('#season-line').textContent();
const rowsAll = await pageC.locator('#board-list li').count();
log('排行榜赛季', { seasonLine, seasonLineAll, rowsAll });
await pageC.screenshot({ path: `${OUT}/46-board-all.png` });

console.log('errors:', JSON.stringify(errors));
await browser.close();
process.exit(errors.length ? 1 : 0);
