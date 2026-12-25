/**
 * 机器人整局试玩：验证「烤 → 炸 → 装配 → 端给客人」这套流程打得完、节奏跟得上。
 * 用法：node scripts/botplay.mjs [day] [baseUrl]
 * 输出：每单耗时 / 分数 / 当天总耗时 / 流失客人，任何一步卡住都会超时退出。
 */
import { chromium } from 'playwright';

const DAY = Number(process.argv[2] || 1);
const BASE = process.argv[3] || 'http://localhost:5173';

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

await page.addInitScript(() => {
  localStorage.setItem('burgeria.tutorial', 'done');
  localStorage.setItem('burgeria.quality', 'low');
  localStorage.setItem('burgeria.3d', 'off');
});
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.click('#btn-solo');
await page.waitForTimeout(300);

const report = await page.evaluate(async (day) => {
  const g = window.__burgeria.game;
  g.startSolo({ day, money: 0, rep: 72, level: 1, xp: 0 });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /** 等条件成立；每一轮都顺手看一眼薯条，别让它在等待里过火 */
  let tick = () => {};
  const waitFor = async (fn, ms = 20000) => {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      tick();
      if (fn()) return true;
      await sleep(60);
    }
    return false;
  };

  const orders = [];
  const deadline = performance.now() + 8 * 60 * 1000;
  let guard = 0;

  /** 薯条：t 到 0.9 就起锅（再晚就过火） */
  const pollFries = () => {
    for (let i = 0; i < g.fryers.length; i += 1) {
      const b = g.fryers[i];
      if (b && b.t >= 0.9) g.clickFry(i);
    }
  };

  const cookPatty = async (orderId) => {
    const free = await waitFor(() => g.grill.includes(null), 20000);
    if (!free) throw new Error('烤台一直满着');
    const before = g.pattySeq;
    g.addRawPatty();
    const patty = g.grill.find((p) => p && p.id === before + 1);
    if (!patty) throw new Error('肉饼没放上去');
    const idx = g.grill.indexOf(patty);
    if (!(await waitFor(() => patty.a >= 0.9, 20000))) throw new Error('第一面没烤好');
    g.clickGrillSlot(idx);
    if (!(await waitFor(() => patty.b >= 0.9, 20000))) throw new Error('第二面没烤好');
    g.clickGrillSlot(idx);
    const trayIdx = g.tray.findIndex((t) => t.id === patty.id);
    if (trayIdx < 0) throw new Error('肉饼没进保温盘');
    g.takeTray(trayIdx);
    return orderId;
  };

  while (g.running && !g.dayOver && performance.now() < deadline && guard < 40) {
    const order = g.activeOrder;
    if (!order) {
      await sleep(150);
      continue;
    }
    guard += 1;
    const startedAt = performance.now();
    pollFries();
    // 薯条是「点了才做」：这单要才下锅（8.8s，正好在烤肉时炸完）
    if (order.fries && !order.friesDone && !g.fryers.some((b) => b && b.orderId === order.id)) {
      const i = g.fryers.findIndex((b) => !b);
      if (i >= 0) g.clickFry(i);
    }
    tick = pollFries;
    const need = order.recipe.slice(1, -1);
    for (const type of need) {
      if (type === 'patty') {
        await cookPatty(order.id);
      } else {
        g.pushLayer(type);
      }
      pollFries();
      if (!g.running) break;
    }

    if (order.fries) {
      const friesOk = await waitFor(() => {
        pollFries();
        return !!order.friesDone;
      }, 20000);
      if (!friesOk) throw new Error('薯条没炸好');
    }
    if (order.drink) {
      // 最后再接，避免在烤双面肉饼的十几秒里溢杯。
      if (!g.drinkReady(order)) g.clickDrink(order.drink);
      const drinkOk = await waitFor(() => g.drinkReady(order), 12000);
      if (!drinkOk) throw new Error('饮料没接好');
    }
    if (!g.stack.length) break;

    g.startServe();
    const ok = g.handTo(order.customerId);
    orders.push({
      n: order.index + 1,
      sec: Math.round((performance.now() - startedAt) / 1000),
      score: g.lastResult?.score ?? 0,
      ok,
    });
    await sleep(120);
  }

  return {
    day: g.day,
    served: g.served,
    lost: g.lost,
    target: g.target,
    seconds: Math.round(g.elapsed),
    dayOver: g.dayOver,
    orders,
    breakdown: g.summary().breakdown,
    fireUps: g.summary().fireUps,
    goldTickets: g.summary().goldTickets,
    lastHint: g.hint,
  };
}, DAY);

console.log(JSON.stringify({ report, errors }, null, 2));
await browser.close();
const complete = report.dayOver && report.served > 0 && report.orders.every(o => o.ok);
process.exit(errors.length || !complete ? 1 : 0);
