/**
 * 经营层游戏内回归：采购入库 → 招人 → 厨师自动烤肉 → 保洁自动收桌
 * → 缺货下线菜品 → 网红爆款/差评 → 打烊扣工资房租。
 * 用法：node scripts/manage.mjs [baseUrl]          普通运行
 *      THROTTLE=6 node scripts/manage.mjs          模拟 CI 低帧率（CPU 降速 6 倍）
 * 结果同时写到 shots/manage-report.json，CI 挂了可以直接看是哪条断言。
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'shots';
const THROTTLE = Number(process.env.THROTTLE || 0);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

// 软件渲染 + 低配机器上 dt 被钳到 0.05，游戏内时间比真实时间慢，等待必须放宽
if (THROTTLE > 0) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
}

const fails = [];
const ok = (cond, label) => {
  if (!cond) { fails.push(label); console.error('✗', label); }
};

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.evaluate(() => {
  localStorage.setItem('burgeria.tutorial', 'done');
  localStorage.setItem('burgeria.quality', 'low');
  localStorage.setItem('burgeria.3d', 'off');
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await page.click('#btn-solo');
await page.waitForTimeout(1200);
await page.evaluate(() => { window.__burgeria.game.money = 600; });

/* ---------------- 采购 ---------------- */

const buyResult = await page.evaluate(() => {
  const g = window.__burgeria.game;
  const before = { money: g.money, bun: g.stock('bun'), patty: g.stock('patty') };
  // 走真实 UI：打开面板 → 点 ＋ → 下单（每次点完会重渲染，必须重新查询节点）
  g.toggleManage();
  document.querySelector('[data-inc="bun"]')?.click();
  document.querySelector('[data-inc="bun"]')?.click();
  document.querySelector('[data-inc="patty"]')?.click();
  const cartTotal = document.querySelector('.manage__cart b')?.textContent || '';
  document.querySelector('#btn-buy')?.click();
  return {
    before, cartTotal,
    after: { money: g.money, bun: g.stock('bun'), patty: g.stock('patty') },
    batches: (g.inv.bun || []).length,
  };
});
await page.screenshot({ path: `${OUT}/45-buy.png` });
ok(buyResult.after.bun === buyResult.before.bun + 12, '一键订 2 包面包 → 库存 +12');
ok(buyResult.after.patty === buyResult.before.patty + 6, '订 1 包牛肉饼 → 库存 +6');
ok(buyResult.after.money < buyResult.before.money, '采购当场扣现金');
ok(buyResult.batches >= 2, '每次采购单独存一批（各自算保质期）');

/* ---------------- 滚动位置：加购不许把人弹回顶部 ---------------- */
// 采购表 18 行，滑到中间点 ＋ 是全流程最高频的操作。
// 早期实现每次加购都整块 innerHTML 重渲染，.manage__scroll 被换成新节点，
// 滚动位置跟着归零 —— 用户滑到第 12 行点一下就被弹回开头。这里钉住这个行为。

const scrollTest = await page.evaluate(() => {
  const g = window.__burgeria.game;
  document.querySelector('#manage-tabs [data-tab="stock"]')?.click();
  const el = document.querySelector('.manage__scroll');
  const canScroll = el.scrollHeight > el.clientHeight + 4;
  el.scrollTop = Math.min(220, el.scrollHeight - el.clientHeight);
  const before = el.scrollTop;

  const rows = [...document.querySelectorAll('.manage__table tbody tr')];
  const target = rows[Math.min(8, rows.length - 1)];
  const id = target.dataset.row;
  const qtyBefore = Number(target.querySelector('[data-qty]').textContent);
  target.querySelector('[data-inc]').click();

  // 同一个 tr 节点还在 ⇒ 没有重建表格（重建的话最省事的证据就是节点身份变了）
  const sameNode = document.querySelector(`tr[data-row="${id}"]`) === target;
  return {
    canScroll, before,
    after: document.querySelector('.manage__scroll')?.scrollTop ?? -1,
    id, qtyBefore,
    qtyAfter: Number(document.querySelector(`tr[data-row="${id}"] [data-qty]`).textContent),
    subTxt: document.querySelector(`tr[data-row="${id}"] [data-sub]`)?.textContent || '',
    totalTxt: document.querySelector('.manage__cart b')?.textContent || '',
    buyDisabled: document.querySelector('#btn-buy')?.disabled,
    sameNode,
  };
});
ok(scrollTest.canScroll, '采购表内容超过可视高度（确实是可滚动的长表）');
ok(scrollTest.sameNode, `加购不重建表格（${scrollTest.id} 行的 tr 节点身份未变）`);
ok(Math.abs(scrollTest.after - scrollTest.before) <= 2,
  `加购后滚动位置不变（${scrollTest.before} → ${scrollTest.after}）`);
ok(scrollTest.qtyAfter > scrollTest.qtyBefore, `加购数量确实 +1 包（${scrollTest.qtyBefore} → ${scrollTest.qtyAfter}）`);
ok(scrollTest.subTxt !== '—', `该行小计已算出（${scrollTest.subTxt}）`);
ok(scrollTest.totalTxt !== '¥0' && scrollTest.buyDisabled === false, `底部合计与下单按钮同步（${scrollTest.totalTxt}）`);

/* 下单是整表重渲染（库存/到期都变了），滚动位置同样要留住 */
const buyScroll = await page.evaluate(() => {
  const el = document.querySelector('.manage__scroll');
  el.scrollTop = Math.min(150, el.scrollHeight - el.clientHeight);
  const before = el.scrollTop;
  const moneyBefore = window.__burgeria.game.money;
  document.querySelector('#btn-buy')?.click();
  return {
    before,
    after: document.querySelector('.manage__scroll')?.scrollTop ?? -1,
    paid: window.__burgeria.game.money < moneyBefore,
    cartTxt: document.querySelector('.manage__cart b')?.textContent || '',
  };
});
ok(buyScroll.paid, '下单后扣了钱（是真实完成的重渲染路径）');
ok(buyScroll.cartTxt === '¥0', '下单后购物车清零');
ok(Math.abs(buyScroll.after - buyScroll.before) <= 2,
  `下单重渲染后滚动位置仍保留（${buyScroll.before} → ${buyScroll.after}）`);

/* ---------------- 招聘 ---------------- */

const hireResult = await page.evaluate(() => {
  const g = window.__burgeria.game;
  document.querySelector('#manage-tabs [data-tab="staff"]')?.click();
  document.querySelector('[data-role="chef"]')?.click();
  document.querySelector('[data-platform="headhunt"]')?.click();
  for (let i = 0; i < 6; i += 1) document.querySelector('#btn-find')?.click();
  const card = document.querySelector('.cand__head');
  const tier = document.querySelector('.cand__tier')?.textContent || '';
  const fee = document.querySelector('#btn-hire')?.textContent || '';
  const before = g.money;
  document.querySelector('#btn-hire')?.click();
  return {
    tier, fee,
    staff: g.staff.map((e) => `${e.name}/${e.role}/${e.tierName}/w${e.wage}`),
    moneyBefore: before, moneyAfter: g.money,
    effect: { autoFlip: g.effect.autoFlip, cookBoost: g.effect.cookBoost },
    staffLine: document.querySelector('#manage-staffline')?.textContent || '',
    hasCard: !!card,
  };
});
await page.screenshot({ path: `${OUT}/46-hire.png` });
ok(hireResult.hasCard, '猎头渠道能找到候选人');
ok(hireResult.staff.length === 1, '录用后员工列表里有 1 人');
ok(hireResult.moneyAfter === hireResult.moneyBefore - 130, '猎头服务费 ¥130 已扣');
ok(hireResult.effect.autoFlip === true, '厨师上岗后开启自动翻面/起锅');
ok(/日薪/.test(hireResult.staffLine), '顶部显示日薪合计');

/* ---------------- 厨师自动烤肉 ---------------- */

await page.evaluate(() => {
  window.__burgeria.game.toggleManage?.();
  document.querySelector('#modal-manage [data-close]')?.click();
  window.__burgeria.game.setView('kitchen');
});
await page.waitForTimeout(400);
const autoCook = await page.evaluate(async () => {
  const g = window.__burgeria.game;
  g.addRawPatty();
  const t0 = performance.now();
  while (performance.now() - t0 < 60000 && g.tray.length === 0) {
    await new Promise((r) => setTimeout(r, 120));
  }
  return { tray: g.tray.length, quality: g.tray[0]?.quality ?? 0, sec: Math.round((performance.now() - t0) / 100) / 10 };
});
await page.screenshot({ path: `${OUT}/47-autocook.png` });
ok(autoCook.tray > 0, `厨师自动翻面并起锅（${autoCook.sec}s）`);
ok(autoCook.quality >= 0.85, `自动烤出来的肉饼品质合格（${autoCook.quality.toFixed(2)}）`);

/* ---------------- 保洁自动收桌 ---------------- */

const clean = await page.evaluate(async () => {
  const g = window.__burgeria.game;
  g.hire({ id: 'cleaner-test', name: '测试保洁', role: 'cleaner', tier: 2, tierName: '熟练工', skill: 0.7, wage: 14, stats: { speed: 60, craft: 50, tidy: 80 } });
  const seat = g.restaurant.seats[0];
  seat.dirty = 9;
  const t0 = performance.now();
  while (performance.now() - t0 < 32000 && seat.dirty > 0) {
    await new Promise((r) => setTimeout(r, 120));
  }
  return { dirty: seat.dirty, cleanSpeed: g.effect.cleanSpeed, sec: Math.round((performance.now() - t0) / 100) / 10 };
});
ok(clean.cleanSpeed > 1.5, '保洁让脏桌自愈速度变快');
ok(clean.dirty === 0, `脏桌被自动收拾（${clean.sec}s）`);

/* ---------------- 缺货 → 菜单下线 ---------------- */

const offline = await page.evaluate(() => {
  const g = window.__burgeria.game;
  const before = [...g.shelf];
  g.inv.cheese = [];
  g.refreshMenu();
  const after = [...g.shelf];
  return { before, after, dropped: before.filter((t) => !after.includes(t)), outOfStock: g.outOfStock };
});
ok(offline.dropped.includes('cheese'), '芝士缺货后从配料台下线');
ok(offline.after.length === offline.before.length - 1, '菜单只少了缺货那一种');

/* ---------------- 网红点评 ---------------- */

const inf = await page.evaluate(() => {
  const g = window.__burgeria.game;
  const order = { id: 'inf1', drink: null, customer: { kind: 'influencer', name: '网红' } };
  const out = {};
  const cash0 = g.money;
  const rep0 = g.rep;
  g.evaluateInfluencer(order, 95);
  out.viral = { hype: g.hype, rep: g.rep - rep0, cash: g.money - cash0, log: g.influencerLog.at(-1)?.verdict };
  const cash1 = g.money;
  const rep1 = g.rep;
  g.evaluateInfluencer(order, 55);
  out.bad = { hype: g.hype, rep: g.rep - rep1, cash: g.money - cash1, log: g.influencerLog.at(-1)?.verdict };
  out.arrival = g.arrivalGap();
  return out;
});
ok(inf.viral.log === 'viral' && inf.viral.hype > 0.5, '90 分以上判爆款，流量上升');
ok(inf.viral.rep > 0 && inf.viral.cash > 0, '爆款加声望、还带来现金');
ok(inf.bad.log === 'bad' && inf.bad.rep < 0 && inf.bad.cash < 0, '低分挂差评，掉声望并赔公关费');
ok(inf.bad.hype < inf.viral.hype, '差评把流量打下来');
ok(inf.arrival < 17, '流量上升后客人来得更快');

/* ---------------- 打烊结算 ---------------- */

const fin = await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.dayRevenue = 260;
  g.spent.purchases = 40;
  g.spent.emergency = 5;
  g.spent.hiring = 130;
  const before = g.money;
  const f = g.finishFinance();
  return { f, before, after: g.money, wages: f.wages, rent: f.rent };
});
ok(fin.f.wages > 0 && fin.f.rent > 0, '打烊扣了人工工资与房租');
ok(fin.after === fin.before - fin.wages - fin.rent, '现金减少额正好等于工资 + 房租');
ok(fin.f.net === fin.f.revenue - fin.f.out, '净额 = 营收 - 各项支出');
ok(fin.f.hiring === 130 && fin.f.out > fin.f.wages + fin.f.rent, '招聘服务费计入支出');

/* ---------------- 连击奖励与端菜锁单 ---------------- */

const comboServe = await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.startSolo({ day: 1, money: 0, rep: 72 });
  const makeOrder = (id, index) => ({
    id, index, customerId: id, customer: { name: `测试客人${index + 1}`, kind: 'worker' },
    recipe: ['bun_bottom', 'patty', 'bun_top'], pattyCount: 1,
    reward: 40, fries: false, drink: null, takeaway: false,
    patience: 100000, patienceLeft: 100000, maxPatience: 100000, state: 'waiting',
  });
  const first = makeOrder('combo-a', 0);
  const second = makeOrder('combo-b', 1);
  g.queue = [first, second];
  g.selected = 0;
  g.stacks = {
    [first.id]: [{ type: 'patty', quality: 1, align: 1 }],
    [second.id]: [{ type: 'patty', quality: 1, align: 1 }],
  };
  g.combo = 0;
  g.startServe();
  g.selected = 1;
  const firstDelivered = g.handTo(first.customerId);
  const firstState = { served: g.served, combo: g.combo, nextOrder: g.activeOrder?.id };
  g.startServe();
  const secondDelivered = g.handTo(second.customerId);
  return {
    firstDelivered, secondDelivered, firstState,
    secondPay: g.lastResult?.pay, combo: g.combo,
  };
});
ok(comboServe.firstDelivered && comboServe.firstState.served === 1, '端菜时切换小票仍结算手中那一单');
ok(comboServe.firstState.combo === 1 && comboServe.firstState.nextOrder === 'combo-b', '首单交付后连击与剩余小票正确');
ok(comboServe.secondDelivered && comboServe.combo === 2, '连续高分出餐累计连击');
ok(comboServe.secondPay === 63, `第二单按 2% 连击小费结算（¥${comboServe.secondPay}）`);

const report = { throttle: THROTTLE, buyResult, hireResult, autoCook, clean, offline, inf, fin, comboServe, fails, errors };
console.log(JSON.stringify(report, null, 2));
writeFileSync(`${OUT}/manage-report.json`, JSON.stringify(report, null, 2));
await browser.close();
process.exit(fails.length || errors.length ? 1 : 0);
