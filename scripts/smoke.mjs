/**
 * 冒烟测试：启动无头浏览器跑一遍核心流程，截图 + 收集控制台错误
 * 用法：node scripts/smoke.mjs [baseUrl]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/01-menu.png` });

// 开始营业（首次会弹出新手引导）
await page.click('#btn-solo');
await page.waitForTimeout(400);
if (await page.locator('#modal-tutorial.is-active').count()) {
  await page.screenshot({ path: `${OUT}/01b-tutorial.png` });
  await page.click('#btn-tutorial-ok');
}
await page.waitForTimeout(2200);
await page.screenshot({ path: `${OUT}/02-play.png` });  // 前厅：顾客进店

// 切到厨房（HUD 右上"厨房"按钮，逻辑坐标 947,31）
const stageBox = await page.locator('#gl').boundingBox();
await page.mouse.click(stageBox.x + (947 / 1280) * stageBox.width, stageBox.y + (31 / 760) * stageBox.height);
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/02c-kitchen.png` });

// 暂停 / 恢复
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
const paused = await page.evaluate(() => window.__burgeria.game.paused);
await page.screenshot({ path: `${OUT}/02b-paused.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const resumed = await page.evaluate(() => !window.__burgeria.game.paused);

const box = await page.locator('#gl').boundingBox();
const click = async (lx, ly) => {
  await page.mouse.click(box.x + (lx / 1280) * box.width, box.y + (ly / 760) * box.height);
  await page.waitForTimeout(120);
};

// 点击烤台第 1 个位置（空位 → 放生肉饼）
await click(425, 220);
await page.waitForTimeout(2600);
await page.screenshot({ path: `${OUT}/03-grill.png` });

// 翻面
await click(425, 220);
await page.waitForTimeout(2600);

// 取下肉饼到保温盘
await click(425, 220);
await page.screenshot({ path: `${OUT}/04-tray.png` });

// 加几层配料
await click(1008, 150); // cheese
await click(1008, 228); // lettuce
await click(1008, 306); // tomato
await page.screenshot({ path: `${OUT}/05-stack.png` });

// 点保温盘的肉饼
await click(422, 392);
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/06-assembled.png` });

// 炸薯条：点空篮下锅 → 等金黄 → 再点起锅
await click(96, 667);
await page.waitForFunction(() => (window.__burgeria.game.fryers[0]?.t ?? 0) >= 0.88, { timeout: 20000 });
await page.screenshot({ path: `${OUT}/06b-fries.png` });
await click(96, 667);
await page.waitForTimeout(250);

// 端起 → 切到前厅 → 点对客人交付
await click(1089, 695);
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/07-serve.png` });
const cust = await page.evaluate(() => {
  const g = window.__burgeria.game;
  const o = g.queue.find((x) => x.id === g.serving?.orderId);
  const w = o && g.restaurant.byId(o.customerId);
  return w ? { x: w.x, y: w.y } : null;
});
if (cust) await click(cust.x, cust.y - 40);
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/07b-served.png` });

// 退出对局回到菜单
await click(1166, 31);
await page.waitForTimeout(700);
const backToMenu = await page.locator('#screen-menu.is-active').count();
await page.screenshot({ path: `${OUT}/08-quit.png` });

const info = await page.evaluate(() => ({
  title: document.title,
  screens: [...document.querySelectorAll('.screen.is-active')].map((e) => e.id),
}));

console.log(JSON.stringify({ info, backToMenu, paused, resumed, errors }, null, 2));
await browser.close();
process.exit(errors.length || !backToMenu || !paused || !resumed ? 1 : 0);
