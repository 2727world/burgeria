/**
 * 业务流程回归：单机一天结算 → 升级 → 双端联机对战 → 结果页
 * 用法：node scripts/flow.mjs [baseUrl]
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const errors = [];

function watch(page, tag) {
  page.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text()}`);
  });
}

const ctxA = await browser.newContext({ viewport: { width: 1000, height: 640 } });
const page = await ctxA.newPage();
watch(page, 'solo');
await page.addInitScript(() => {
  localStorage.setItem('burgeria.quality', 'low');
  localStorage.setItem('burgeria.3d', 'off');
});
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/10-menu.png` });

await page.click('#btn-solo');
await page.waitForTimeout(400);
if (await page.locator('#modal-tutorial.is-active').count()) {
  await page.screenshot({ path: `${OUT}/09-tutorial.png` });
  await page.click('#btn-tutorial-ok');
}
await page.waitForTimeout(1400);
await page.screenshot({ path: `${OUT}/11-play.png` });

// 顾客进店需要时间（第一天约 17 秒一位），循环跑到打烊
let servedCount = 0;
for (let i = 0; i < 300; i += 1) {
  const done = await page.evaluate(() => !!document.querySelector('#screen-dayend.is-active'));
  if (done) break;
  const ok = await page.evaluate(() => {
    const g = window.__burgeria.game;
    if (!g.activeOrder) return false;
    const o = g.activeOrder;
    g.stack = o.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
    // 走完整流程：炸好薯条 → 端起 → 在前厅点对客人
    if (o.fries) o.friesDone = { quality: 1 };
    if (o.drink) g.drinks[o.drink] = { fill: 1, orderId: o.id, ready: true };
    g.startServe();
    if (!g.serving) return false;
    return g.handTo(o.customerId);
  });
  if (ok) servedCount += 1;
  await page.waitForTimeout(600);
}
console.log('served in test:', servedCount);

await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/12-dayend.png` });
const dayendVisible = await page.locator('#screen-dayend.is-active').count();

// 买第一个升级
await page.click('#upgrade-list .upgrade');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/13-upgrade.png` });
await page.click('#btn-next-day');
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/14-day2.png` });

// ---------------- 双端联机
const ctxB = await browser.newContext({ viewport: { width: 1000, height: 640 } });
const pageB = await ctxB.newPage();
watch(pageB, 'rival');
await pageB.addInitScript(() => {
  localStorage.setItem('burgeria.quality', 'low');
  localStorage.setItem('burgeria.3d', 'off');
});
await pageB.goto(BASE, { waitUntil: 'networkidle' });
await pageB.waitForTimeout(800);
await pageB.evaluate(() => localStorage.setItem('burgeria.name', '对手阿铁'));
await pageB.reload({ waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.setItem('burgeria.name', '我是一号'));
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(600);

await page.click('#btn-duel');
await pageB.click('#btn-duel');
await page.waitForTimeout(2200);
await page.screenshot({ path: `${OUT}/15-duel-start.png` });
await pageB.screenshot({ path: `${OUT}/15-duel-start-b.png` });

// A 方连出三单（等顾客走到点单台）
let duelServed = 0;
for (let i = 0; i < 160; i += 1) {
  const done = await page.evaluate(() => !!document.querySelector('#screen-result.is-active'));
  if (done) break;
  const ok = await page.evaluate(() => {
    const g = window.__burgeria.game;
    if (!g.activeOrder) return false;
    const o = g.activeOrder;
    g.stack = o.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
    if (o.fries) o.friesDone = { quality: 1 };
    if (o.drink) g.drinks[o.drink] = { fill: 1, orderId: o.id, ready: true };
    g.startServe();
    if (!g.serving) return false;
    return g.handTo(o.customerId);
  });
  if (ok) duelServed += 1;
  await page.waitForTimeout(500);
}
console.log('duel served:', duelServed);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/16-result.png` });
await pageB.screenshot({ path: `${OUT}/16-result-b.png` });

const resultText = await page.locator('#result-title').textContent();
const rivalText = await pageB.locator('#result-title').textContent();

const board = await page.evaluate(async () => {
  const r = await fetch('/api/leaderboard?mode=duel&limit=5');
  return r.json();
});

console.log(JSON.stringify({
  dayendVisible,
  resultText,
  rivalText,
  duelRows: board.rows.length,
  errors,
}, null, 2));

await browser.close();
assert.deepEqual(errors, []);
assert.equal(servedCount, 4);
assert.equal(dayendVisible, 1);
assert.equal(duelServed, 3);
assert.equal(resultText.replace(/\s/g, ''), '胜利');
assert.equal(rivalText.replace(/\s/g, ''), '惜败');
assert(board.rows.length > 0, '对战结算后应有榜单记录');
