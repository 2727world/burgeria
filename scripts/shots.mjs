/**
 * 生成 README 配图：菜单 / 前厅排队 / 厨房 / 装修商店 / 打烊结算 / 联机对战 / 对战结果
 * 用法：node scripts/shots.mjs [baseUrl]
 * 输出：docs/screenshots/*.jpg（只截 #stage，1280×760 逻辑像素）
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];

function watch(page, tag) {
  page.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${tag}] ${m.text()}`); });
}

async function newPage(tag) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page, tag);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('burgeria.tutorial', 'done');
    localStorage.setItem('burgeria.name', '铁板小王');
    localStorage.removeItem('burgeria.save');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

// 统一输出 jpg（同样画质只有 png 的 1/15，README 里加载也快）
const shot = (page, name) => page.locator('#stage').screenshot({ path: `${OUT}/${name}`, type: 'jpeg', quality: 90 });
const wait = (page, ms) => page.waitForTimeout(ms);

/* ---------------------------- ① 主菜单 ---------------------------- */
const menu = await newPage('menu');
await wait(menu, 2600); // 等着色器氛围跑热
await shot(menu, 'menu.jpg');
console.log('menu.jpg ✓');
await menu.context().close();

/* ---------------------------- ② 前厅 / ③ 厨房 / ④ 商店 ---------------------------- */
const page = await newPage('solo');
await page.click('#btn-solo');

// 先把店装起来（买家具会立刻重绘背景）
await wait(page, 900);
const decor = await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.money = 2000;
  const ids = ['plaid', 'plant', 'rug', 'lamp', 'neon', 'window', 'booth', 'register'];
  for (const id of ids) g.buyDecor(id);
  g.money = 40; // 截图里让"营业收入"看起来像真实一局
  return { owned: Object.keys(g.decor).length, money: g.money, bonus: g.bonus };
});
console.log('decor:', JSON.stringify(decor));

// 等人排队：至少 3 位，且有人正在点单
let lobby = null;
for (let i = 0; i < 60; i += 1) {
  lobby = await page.evaluate(() => {
    const g = window.__burgeria.game;
    return {
      walkers: g.restaurant.walkers.length,
      ordering: g.restaurant.walkers.filter((w) => w.stage === 'ordering').length,
      queue: g.queue.length,
    };
  });
  if (lobby.walkers >= 3 && lobby.ordering >= 1) break;
  await wait(page, 500);
}
console.log('lobby:', JSON.stringify(lobby));
await wait(page, 400);
await shot(page, 'lobby.jpg');
console.log('lobby.jpg ✓');

// 厨房：放两块饼，一块煎到一半、一块正在翻面
await page.evaluate(() => window.__burgeria.game.setView('kitchen'));
await wait(page, 400);
await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.addRawPatty();
  g.addRawPatty();
  if (g.grill[0]) g.grill[0].a = 0.62;
  if (g.grill[1]) { g.grill[1].a = 0.9; g.grill[1].flipped = true; g.grill[1].b = 0.34; g.grill[1].active = 1; }
});
await wait(page, 1400);
await shot(page, 'kitchen.jpg');
console.log('kitchen.jpg ✓');

// 装修商店
await page.evaluate(() => window.__burgeria.game.setView('lobby'));
await wait(page, 300);
await page.evaluate(() => window.__burgeria.game.restaurant.dispatch('r:shop'));
await wait(page, 700);
await shot(page, 'shop.jpg');
console.log('shop.jpg ✓');
await page.evaluate(() => window.__burgeria.game.restaurant.dispatch('r:shop-close'));

/* ---------------------------- ⑤ 打烊结算 ---------------------------- */
for (let i = 0; i < 90; i += 1) {
  const done = await page.evaluate(() => !!document.querySelector('#screen-dayend.is-active'));
  if (done) break;
  await page.evaluate(() => {
    const g = window.__burgeria.game;
    if (!g.activeOrder) return;
    g.stack = g.activeOrder.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.92 }));
    g.serve();
  });
  await wait(page, 600);
}
await wait(page, 1100);
await shot(page, 'dayend.jpg');
console.log('dayend.jpg ✓');
await page.context().close();

/* ---------------------------- ⑥ 联机对战 / ⑦ 结果 ---------------------------- */
const a = await newPage('duel-a');
const b = await newPage('duel-b');
await b.evaluate(() => localStorage.setItem('burgeria.name', '对手阿铁'));
await b.reload({ waitUntil: 'networkidle' });
await a.evaluate(() => localStorage.setItem('burgeria.name', '我是一号'));
await a.reload({ waitUntil: 'networkidle' });
await wait(a, 700);

await a.click('#btn-duel');
await b.click('#btn-duel');
await wait(a, 2600);

// 等顾客走到点单台再出餐，双方各出一单，HUD 才有真实进度
async function serveOnce(p, timeout = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const ok = await p.evaluate(() => {
      const g = window.__burgeria.game;
      if (!g.activeOrder) return false;
      g.stack = g.activeOrder.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
      g.serve();
      return true;
    });
    if (ok) return true;
    await wait(p, 400);
  }
  return false;
}
console.log('rival serve:', await serveOnce(b), 'me serve:', await serveOnce(a));
await a.evaluate(() => window.__burgeria.game.setView('lobby'));
await wait(a, 2000);
await shot(a, 'duel.jpg');
console.log('duel.jpg ✓', JSON.stringify(await a.evaluate(() => {
  const g = window.__burgeria.game;
  return { you: g.duel.you.score, opp: g.duel.opponent.score, oppServed: g.duel.opponent.served, served: g.served };
})));

for (let i = 0; i < 80; i += 1) {
  const done = await a.evaluate(() => !!document.querySelector('#screen-result.is-active'));
  if (done) break;
  await a.evaluate(() => {
    const g = window.__burgeria.game;
    if (!g.activeOrder) return;
    g.stack = g.activeOrder.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
    g.serve();
  });
  await wait(a, 500);
}
await wait(a, 1300);
await shot(a, 'result.jpg');
console.log('result.jpg ✓');

console.log(JSON.stringify({ resultTitle: await a.locator('#result-title').textContent(), errors }, null, 2));
await browser.close();
process.exit(errors.length ? 1 : 0);
