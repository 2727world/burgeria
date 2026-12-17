/**
 * 冒烟测试：启动无头浏览器跑一遍核心流程，截图 + 收集控制台错误
 * 用法：node scripts/smoke.mjs [baseUrl]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

// SMOKE_CPU=6 可以模拟 CI 那种慢机器，方便本地复现超时问题
if (process.env.SMOKE_CPU) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.SMOKE_CPU) });
}

const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

console.log('▶ 打开菜单');
await page.goto(BASE, { waitUntil: 'networkidle' });
// 冒烟只验证流程，固定走 Canvas2D：CI 的软件渲染跑 three.js 太慢，
// 低帧率下 dt 被钳制，顾客进店会慢到超时。3D 由 shots / preview 单独覆盖。
await page.evaluate(() => {
  localStorage.setItem('burgeria.3d', 'off');
  localStorage.setItem('burgeria.quality', 'low');
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/01-menu.png` });

console.log('▶ 开始营业');
// 开始营业（首次会弹出新手引导）
// 兜底：如果按钮因为布局/字体原因被判不可点，直接派发一次原生 click
await page
  .locator('#btn-solo')
  .click({ timeout: 15000 })
  .catch(() => page.evaluate(() => document.querySelector('#btn-solo')?.click()));
// 引导可能晚一两帧才挂上，轮询一小段时间
for (let i = 0; i < 20; i += 1) {
  if (await page.locator('#modal-tutorial.is-active').count()) {
    await page.screenshot({ path: `${OUT}/01b-tutorial.png` });
    await page.click('#btn-tutorial-ok');
    break;
  }
  await page.waitForTimeout(100);
}
await page.waitForTimeout(2200);
await page.screenshot({ path: `${OUT}/02-play.png` });  // 前厅：顾客进店

const viewBeforeHelp = await page.evaluate(() => window.__burgeria.game.view);
await page.evaluate(() => document.querySelector('#modal-help').classList.add('is-active'));
await page.keyboard.press('Tab');
const viewAfterHelpShortcut = await page.evaluate(() => window.__burgeria.game.view);
await page.keyboard.press('Escape');
if (viewAfterHelpShortcut !== viewBeforeHelp) {
  throw new Error('Tab changed the game view while a modal was open');
}

console.log('▶ 等客人点单');
// 点单：等客人走到点单台，点他头顶的「接单」按钮（新流程要玩家自己记单）
const stageBox = await page.locator('#gl').boundingBox();
let tookOrder = false;
for (let i = 0; i < 160 && !tookOrder; i += 1) {
  const hit = await page.evaluate(() => {
    const g = window.__burgeria.game;
    const h = g.hits.find((x) => String(x.id).startsWith('r:order:'));
    return h ? { x: h.x + h.w / 2, y: h.y + h.h / 2 } : null;
  });
  if (hit) {
    await page.mouse.click(stageBox.x + (hit.x / 1280) * stageBox.width, stageBox.y + (hit.y / 760) * stageBox.height);
    tookOrder = true;
  } else {
    await page.waitForTimeout(200);
  }
}
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/02d-order.png` });
const queued = await page.evaluate(() => window.__burgeria.game.queue.length);
if (!queued) {
  const diag = await page.evaluate(() => {
    const g = window.__burgeria?.game;
    return g
      ? {
          running: g.running,
          paused: g.paused,
          view: g.view,
          use3d: g.use3d,
          walkers: g.restaurant.walkers.map((w) => `${w.customer.name}:${w.stage}`),
          hits: g.hits.filter((h) => String(h.id).startsWith('r:')).map((h) => h.id),
          pending: g.pending.length,
          reserved: g.reserved,
        }
      : { missingGame: true };
  });
  console.error('点单失败诊断：', JSON.stringify(diag));
  throw new Error(`点单后左栏没有小票：${JSON.stringify(diag)}`);
}

console.log('▶ 切厨房');
// 切到厨房（走热区，布局改动后不用改坐标）
await page.evaluate(() => window.__burgeria.game.hits.find((h) => h.id === 'view')?.x);
const viewBox = await page.evaluate(() => {
  const h = window.__burgeria.game.hits.find((x) => x.id === 'view');
  return h ? { x: h.x + h.w / 2, y: h.y + h.h / 2 } : null;
});
if (viewBox) {
  await page.mouse.click(stageBox.x + (viewBox.x / 1280) * stageBox.width, stageBox.y + (viewBox.y / 760) * stageBox.height);
}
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

// 按「热区 id」点击：布局改动时不会因为写死坐标而失效
const clickHit = async (id) => {
  const h = await page.evaluate((key) => {
    const g = window.__burgeria.game;
    const hit = g.hits.find((x) => x.id === key && !x.disabled);
    return hit ? { x: hit.x + hit.w / 2, y: hit.y + hit.h / 2 } : null;
  }, id);
  if (!h) throw new Error(`找不到热区：${id}`);
  await click(h.x, h.y);
};

console.log('▶ 烤饼');
// 点击烤台第 1 个位置（空位 → 放生肉饼）
// 等「熟度」而不是等固定秒数：CI 的软件渲染帧率低，dt 被钳制后真实时间和游戏时间不成正比
await clickHit('grill');
await page.waitForFunction(() => (window.__burgeria.game.grill[0]?.a ?? 0) >= 0.88, { timeout: 30000 });
await page.screenshot({ path: `${OUT}/03-grill.png` });

// 翻面
await clickHit('grill');
await page.waitForFunction(() => {
  const p = window.__burgeria.game.grill[0];
  return !!p && p.flipped && p.b >= 0.88;
}, { timeout: 30000 });

// 取下肉饼到保温盘，等它真的进了 tray 再继续
await clickHit('grill');
await page.waitForFunction(() => (window.__burgeria.game.tray?.length ?? 0) > 0, { timeout: 8000 });
await page.screenshot({ path: `${OUT}/04-tray.png` });

console.log('▶ 装配');
// 配料要手动落位：从配料台按下 → 拖到面包上 → 松手（点一下不再直接加层）
const dragHit = async (id, tx, ty) => {
  const h = await page.evaluate((key) => {
    const g = window.__burgeria.game;
    const hit = g.hits.find((x) => x.id === key && !x.disabled);
    return hit ? { x: hit.x + hit.w / 2, y: hit.y + hit.h / 2 } : null;
  }, id);
  if (!h) throw new Error(`找不到热区：${id}`);
  const from = {
    x: box.x + (h.x / 1280) * box.width,
    y: box.y + (h.y / 760) * box.height,
  };
  const to = {
    x: box.x + (tx / 1280) * box.width,
    y: box.y + (ty / 760) * box.height,
  };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(160);
};
const zone = () => page.evaluate(() => window.__burgeria.game.assemblyZone());
let z = await zone();
await dragHit('shelf:cheese', z.cx, z.top + 8);
z = await zone();
await dragHit('shelf:lettuce', z.cx - z.halfW * 0.3, z.top + 8);
z = await zone();
await dragHit('shelf:tomato', z.cx, z.top + 8);
// 酱是「挤」出来的：按住酱瓶横向拖过面包
z = await zone();
{
  const h = await page.evaluate(() => {
    const hit = window.__burgeria.game.hits.find((x) => x.id === 'shelf:sauce' && !x.disabled);
    return hit ? { x: hit.x + hit.w / 2, y: hit.y + hit.h / 2 } : null;
  });
  if (h) {
    const from = { x: box.x + (h.x / 1280) * box.width, y: box.y + (h.y / 760) * box.height };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const a = { x: box.x + ((z.cx - z.halfW) / 1280) * box.width, y: box.y + ((z.top + 4) / 760) * box.height };
    const b2 = { x: box.x + ((z.cx + z.halfW) / 1280) * box.width, y: box.y + ((z.top + 4) / 760) * box.height };
    await page.mouse.move(a.x, a.y, { steps: 6 });
    await page.mouse.move(b2.x, b2.y, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  }
}
const placed = await page.evaluate(() => window.__burgeria.game.stack.map((l) => l.type));
console.log('  已落位：', placed.join(' → '));
await page.screenshot({ path: `${OUT}/05-stack.png` });

// 点保温盘的肉饼
await clickHit('tray');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/06-assembled.png` });

console.log('▶ 薯条 / 饮料（点了才做）');
const line = await page.evaluate(() => {
  const o = window.__burgeria.game.activeOrder;
  return o ? { fries: !!o.fries, drink: o.drink || null } : {};
});
if (line.fries) {
  await clickHit('fry');
  await page.waitForFunction(() => (window.__burgeria.game.fryers[0]?.t ?? 0) >= 0.88, { timeout: 20000 });
  await page.screenshot({ path: `${OUT}/06b-fries.png` });
  await clickHit('fry');
  await page.waitForTimeout(250);
} else {
  console.log('  （这单没点薯条）');
}
if (line.drink) {
  const spot = await page.evaluate((type) => {
    const h = window.__burgeria.game.hits.find((x) => x.id === 'drink' && x.type === type);
    return h ? { x: h.x + h.w / 2, y: h.y + h.h / 2 } : null;
  }, line.drink);
  if (!spot) throw new Error('找不到水吧热区：' + line.drink);
  await click(spot.x, spot.y);
  await page.waitForFunction(() => {
    const g = window.__burgeria.game;
    const o = g.activeOrder;
    return !!o && g.drinkReady(o);
  }, { timeout: 12000 });
  await page.screenshot({ path: `${OUT}/06c-drink.png` });
} else {
  console.log('  （这单没点饮料）');
}

console.log('▶ 出餐');
// 端起 → 切到前厅 → 点对客人交付
await clickHit('serve');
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

console.log('▶ 退出');
// 退出对局回到菜单
await clickHit('quit');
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
