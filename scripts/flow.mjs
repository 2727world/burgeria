/**
 * 业务流程回归：单机一天结算 → 升级 → 双端联机对战 → 结果页
 * 用法：node scripts/flow.mjs [baseUrl]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];

function watch(page, tag) {
  page.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text()}`);
  });
}

const ctxA = await browser.newContext({ viewport: { width: 1400, height: 880 } });
const page = await ctxA.newPage();
watch(page, 'solo');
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

// 直接把当天订单全部按完美配方出餐
const serveTimes = 6;
for (let i = 0; i < serveTimes; i += 1) {
  const ok = await page.evaluate(() => {
    const g = window.__burgeria.game;
    if (!g.activeOrder) return false;
    g.stack = g.activeOrder.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
    g.serve();
    return true;
  });
  if (!ok) break;
  await page.waitForTimeout(700);
}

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
const ctxB = await browser.newContext({ viewport: { width: 1400, height: 880 } });
const pageB = await ctxB.newPage();
watch(pageB, 'rival');
await pageB.goto(BASE, { waitUntil: 'networkidle' });
await pageB.waitForTimeout(800);
await page.evaluate(() => localStorage.setItem('burgeria.name', '对手阿铁'));
await pageB.reload({ waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.setItem('burgeria.name', '我是一号'));
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(600);

await page.click('#btn-duel');
await pageB.click('#btn-duel');
await page.waitForTimeout(2200);
await page.screenshot({ path: `${OUT}/15-duel-start.png` });
await pageB.screenshot({ path: `${OUT}/15-duel-start-b.png` });

// A 方连出三单
for (let i = 0; i < 3; i += 1) {
  await page.evaluate(() => {
    const g = window.__burgeria.game;
    if (!g.activeOrder) return;
    g.stack = g.activeOrder.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
    g.serve();
  });
  await page.waitForTimeout(900);
}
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
process.exit(errors.length ? 1 : 0);
