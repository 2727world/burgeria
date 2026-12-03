/**
 * 前厅回归：顾客进店→点单→出餐→就座→离开，装修商店购买
 * 用法：node scripts/room.mjs [baseUrl]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

const log = (label, value) => console.log(`${label}:`, JSON.stringify(value));

await page.goto(BASE, { waitUntil: 'load' });
await page.evaluate(() => {
  localStorage.setItem('burgeria.tutorial', 'done');
  localStorage.setItem('burgeria.quality', 'low');
});
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(900);
await page.click('#btn-solo');
// 首帧要编译 3D 着色器，慢机器上开局会晚几秒，等第一位客人真的出现再断言
await page
  .waitForFunction(() => window.__burgeria?.game?.restaurant?.walkers?.length > 0, null, { timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(1200);

log('进店后', await page.evaluate(() => {
  const g = window.__burgeria.game;
  return {
    walkers: g.restaurant.walkers.map((w) => `${w.customer.name}:${w.stage}`),
    queue: g.queue.length,
    reserved: g.reserved,
  };
}));
await page.screenshot({ path: `${OUT}/30-lobby.png` });

// 切到厨房做出餐
await page.evaluate(() => window.__burgeria.game.setView('kitchen'));
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/31-kitchen.png` });

// 直接装配并出餐（等订单出现）
const served = await page.evaluate(async () => {
  const g = window.__burgeria.game;
  for (let i = 0; i < 40 && !g.activeOrder; i += 1) {
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!g.activeOrder) return { ok: false, reason: 'no order' };
  g.stack = g.activeOrder.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
  const name = g.activeOrder.customer.name;
  g.serve();
  return { ok: true, name, served: g.served, money: g.money };
});
log('出餐', served);

await page.waitForTimeout(1500);
await page.evaluate(() => window.__burgeria.game.setView('lobby'));
await page.waitForTimeout(800);
log('出餐后', await page.evaluate(() => {
  const g = window.__burgeria.game;
  return {
    walkers: g.restaurant.walkers.map((w) => `${w.customer.name}:${w.stage}`),
    seated: g.restaurant.seats.filter((s) => s.taken).length,
    queue: g.queue.length,
  };
}));
await page.screenshot({ path: `${OUT}/32-seated.png` });

// 装修商店：买一件便宜的
await page.evaluate(() => { window.__burgeria.game.money = 500; });
await page.evaluate(() => window.__burgeria.game.restaurant.dispatch('r:shop'));
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/33-shop.png` });
const bought = await page.evaluate(() => {
  const g = window.__burgeria.game;
  const before = g.money;
  g.buyDecor('plant');
  return { before, after: g.money, decor: g.decor };
});
log('买家具', bought);
await page.evaluate(() => window.__burgeria.game.restaurant.dispatch('r:shop'));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/34-decor.png` });

// 等顾客吃完离开
await page.waitForTimeout(12000);
log('顾客离开后', await page.evaluate(() => {
  const g = window.__burgeria.game;
  return {
    walkers: g.restaurant.walkers.map((w) => `${w.customer.name}:${w.stage}`),
    seated: g.restaurant.seats.filter((s) => s.taken).length,
    lost: g.lost,
    served: g.served,
  };
}));

console.log('errors:', JSON.stringify(errors));
await browser.close();
process.exit(errors.length ? 1 : 0);
