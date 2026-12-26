/**
 * 每日目标与倒闭流程的游戏内回归：
 *   目标显示 → 全达成发奖金 → 现金为负触发倒闭 → 声望归零触发倒闭 → 存档清盘但保留等级
 *
 * 用法：node scripts/bankrupt.mjs [baseUrl]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

if (process.env.THROTTLE) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE) });
}

const fails = [];
const ok = (cond, label) => {
  if (!cond) { fails.push(label); console.error('✗', label); }
};
const wait = (ms) => page.waitForTimeout(ms);

/* ---------------------------------------------------------------- 开局 */

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.evaluate(() => {
  localStorage.setItem('burgeria.3d', 'off');
  localStorage.setItem('burgeria.quality', 'low');
  localStorage.removeItem('burgeria.save');
});
await page.reload({ waitUntil: 'networkidle' });
await wait(1400);

await page.locator('#btn-solo').click({ timeout: 15000 })
  .catch(() => page.evaluate(() => document.querySelector('#btn-solo')?.click()));
for (let i = 0; i < 20; i += 1) {
  if (await page.locator('#modal-tutorial.is-active').count()) {
    await page.click('#btn-tutorial-ok');
    break;
  }
  await wait(200);
}
await wait(900);

/* ------------------------------------------------- 目标已经生成并显示 */

const dayOne = await page.evaluate(() => {
  const g = window.__burgeria.game;
  return {
    goals: g.goals.map((x) => ({ id: x.id, target: x.target })),
    hasSnap: g.goalSnapshot().length,
    cashWarn: g.cashWarn,
    money: g.money,
  };
});
ok(dayOne.goals.length === 2, '第 1 天生成 2 个目标');
ok(dayOne.hasSnap === 2, 'HUD 能拿到实时目标快照');
ok(dayOne.cashWarn === 'safe', `开局现金宽裕（${dayOne.money} → ${dayOne.cashWarn}）`);
await page.screenshot({ path: `${OUT}/50-goals-hud.png` });

/* -------------------------------------------- 全达成：结算页 + 奖金入账 */

// 把门槛压到 0，保证这一局「全部达成」，只看奖励链路通不通
const beforeMoney = await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.goals = g.goals.map((x) => ({ ...x, target: x.reverse ? 0 : 0 }));
  g.lost = 0;
  // 直接走到打烊：单量凑满、场地清空
  g.queue = [];
  g.pending = [];
  g.reserved = 0;
  g.restaurant.clear();
  g.served = g.target;
  return g.money;
});

for (let i = 0; i < 60; i += 1) {
  if (await page.locator('#screen-dayend.is-active').count()) break;
  await wait(200);
}
const dayend = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#dayend-goals .goals__row')];
  const head = document.querySelector('#dayend-goals .goals__head em')?.textContent || '';
  const finRows = [...document.querySelectorAll('#dayend-finance .finance__row')]
    .map((el) => el.textContent.replace(/\s+/g, ' ').trim());
  return {
    active: !!document.querySelector('#screen-dayend.is-active'),
    rowCount: rows.length,
    allDone: rows.every((r) => r.classList.contains('is-done')),
    head,
    bonusRow: finRows.find((s) => s.includes('目标奖金')) || '',
    payout: window.__burgeria.game.goalPayout,
    finance: window.__burgeria.game.lastFinance,
    money: window.__burgeria.game.money,
  };
});
ok(dayend.active, '打烊后进入结算页');
ok(dayend.rowCount === 2, `结算页列出 2 条目标（实际 ${dayend.rowCount}）`);
ok(dayend.allDone, '压到 0 门槛后两条都判为达成');
ok(dayend.bonusRow.includes('+¥'), '收支表出现「目标奖金」收入行');
ok(dayend.payout?.allDone === true, '全达成标记正确');
ok(dayend.payout?.cash > 0, `全达成拿到奖金（¥${dayend.payout?.cash}）`);
ok(dayend.finance?.bonus === dayend.payout?.cash, '奖金金额与财报一致');
ok(
  dayend.finance?.net === dayend.finance.revenue + dayend.finance.bonus - dayend.finance.out,
  '净额把奖金算进收入侧',
);
ok(dayend.money > beforeMoney - 100, '奖金确实进了账（没有被房租吃掉到异常值）');

// 桌面结算用两栏摆下完整账单和三件设备，底部操作行独立。短屏滚动由 linecook 覆盖。
const fit = await page.evaluate(() => {
  // 新布局：卡片自己滚，按钮独立占底部一行。按钮必须在视口内且不压住卡片内容
  const card = document.querySelector('.card--wide.dayend');
  const btns = document.querySelector('#screen-dayend .btns--dock');
  if (!card || !btns) return null;
  const c = card.getBoundingClientRect();
  const b = btns.getBoundingClientRect();
  const vh = document.querySelector('#screen-dayend').getBoundingClientRect();
  return {
    inside: b.top >= c.bottom - 1,
    inView: b.bottom <= vh.bottom + 1 && b.top >= vh.top,
    btnsTop: Math.round(b.top),
    cardBottom: Math.round(c.bottom),
    btnsH: Math.round(b.height),
    visible: [...card.querySelectorAll('.upgrade')].filter(el=>{
      const r=el.getBoundingClientRect();
      return r.top>=c.top && r.bottom<=c.bottom && r.left>=c.left && r.right<=c.right &&
        el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }).length,
  };
});
ok(fit?.inside, `按钮在卡片下方、不遮挡内容（按钮顶 ${fit?.btnsTop} / 卡片底 ${fit?.cardBottom}）`);
ok(fit?.inView, `按钮完整落在视口内（高 ${fit?.btnsH}）`);
ok(fit?.visible===3, '首日打烊时三件设备完整可见，可以直接点击');
// 开局那条 toast 2.2s 才消失，会压在标题上，截图前收掉
await page.evaluate(() => document.querySelector('#toast')?.classList.remove('is-on'));
await wait(300);
ok(fit?.btnsH >= 40, `按钮高度正常（${fit?.btnsH}px）`);
await page.screenshot({ path: `${OUT}/51-goals-dayend.png` });

/* -------------------------------------------- 倒闭路径一：现金为负 */

const bankruptCash = await page.evaluate(() => {
  const g = window.__burgeria.game;
  // 下一局：钱不够、目标全失败，结算后必然为负
  g.startSolo({ day: 3, money: -40, rep: 70, level: 4, xp: 220, inv: g.inv, staff: [], hype: 0 });
  g.goals = g.goals.map((x) => ({ ...x, target: x.reverse ? 0 : 99999 }));
  g.lost = 1;                                   // 让「零流失」也失败
  g.queue = [];
  g.pending = [];
  g.reserved = 0;
  g.restaurant.clear();
  g.served = g.target;
  return { goals: g.goals.length, money: g.money };
});
ok(bankruptCash.goals === 2, '重开局仍然有目标');

for (let i = 0; i < 60; i += 1) {
  if (await page.locator('#screen-bankrupt.is-active').count()) break;
  await wait(200);
}
const bkCash = await page.evaluate(() => {
  const card = document.querySelector('#screen-bankrupt');
  return {
    active: !!card?.classList.contains('is-active'),
    dayendOff: !document.querySelector('#screen-dayend')?.classList.contains('is-active'),
    title: document.querySelector('#bankrupt-title')?.textContent || '',
    detail: document.querySelector('#bankrupt-detail')?.textContent || '',
    stats: [...document.querySelectorAll('#bankrupt-stats div')].map((d) => d.textContent.replace(/\s+/g, ' ').trim()),
    goals: document.querySelectorAll('#bankrupt-goals .goals__row').length,
    miss: document.querySelectorAll('#bankrupt-goals .goals__row.is-miss').length,
    note: document.querySelector('#bankrupt-note')?.textContent || '',
    reason: window.__burgeria.game.bankrupt?.reason,
    money: window.__burgeria.game.money,
    save: localStorage.getItem('burgeria.save'),
    bestDay: localStorage.getItem('burgeria.bestDay'),
  };
});
ok(bkCash.active, '现金为负 → 进入倒闭页');
ok(bkCash.dayendOff, '倒闭页不显示「继续营业」的结算页');
ok(bkCash.reason === 'cash', `倒闭原因判定为资金链（${bkCash.reason}，现金 ¥${bkCash.money}）`);
ok(bkCash.title.includes('资金'), `标题点明原因（${bkCash.title}）`);
ok(bkCash.detail.includes('12') || /\d/.test(bkCash.detail), '描述里带上具体金额');
ok(bkCash.stats.length === 6, '倒闭页有 6 项生涯统计');
ok(bkCash.goals === 2 && bkCash.miss === 2, '倒闭页也列出当天两个未达成目标');
ok(bkCash.note.includes('第 3 天'), '提示里写了撑到第几天');
const saved = JSON.parse(bkCash.save || '{}');
ok(saved.day === undefined, '倒闭后存档里没有「第几天」（不能接着开）');
// 打烊当天还会结算当日经验，所以只校验「没有丢」，不校验精确值
ok(saved.level >= 4 && saved.xp >= 220, `等级与经验保留给下一家店（Lv.${saved.level} / ${saved.xp} XP）`);
ok(Number(bkCash.bestDay) >= 3, `最远天数被记下（${bkCash.bestDay}）`);
await page.screenshot({ path: `${OUT}/52-bankrupt.png` });

/* -------------------------------------------- 倒闭路径二：声望归零 */

await page.click('#btn-reborn');
await wait(1200);
const reborn = await page.evaluate(() => {
  const g = window.__burgeria.game;
  return { running: g.running, day: g.day, level: g.level, money: g.money, goals: g.goals.length };
});
ok(reborn.running, '点「重新开店」直接进入新一局');
ok(reborn.day === 1, '新局从第 1 天开始');
ok(reborn.level === 4, '等级沿用倒闭前的手艺');
ok(reborn.goals === 2, '新局重新抽了目标');

const bankruptRep = await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.rep = 0;
  g.money = 400;                                 // 钱够，只让声望触发出局
  g.goals = g.goals.map((x) => ({ ...x, target: x.reverse ? 0 : 99999 }));
  g.lost = 3;
  g.queue = [];
  g.pending = [];
  g.reserved = 0;
  g.restaurant.clear();
  g.served = g.target;
  return true;
});
for (let i = 0; i < 60; i += 1) {
  if (await page.locator('#screen-bankrupt.is-active').count()) break;
  await wait(200);
}
const bkRep = await page.evaluate(() => ({
  active: !!document.querySelector('#screen-bankrupt')?.classList.contains('is-active'),
  title: document.querySelector('#bankrupt-title')?.textContent || '',
  reason: window.__burgeria.game.bankrupt?.reason,
  rep: window.__burgeria.game.rep,
}));
ok(bkRep.active, '声望归零 → 进入倒闭页');
ok(bkRep.reason === 'rep', `倒闭原因判定为口碑（${bkRep.reason}，声望 ${bkRep.rep}）`);
ok(bkRep.title.includes('口碑'), `标题点明原因（${bkRep.title}）`);

/* -------------------------------------------- 未达成也要有惩罚 */

await page.click('#btn-bankrupt-menu');
await wait(600);
const backMenu = await page.evaluate(() => ({
  menu: !!document.querySelector('#screen-menu.is-active'),
  soloLabel: document.querySelector('#btn-solo .btn--hero__label')?.textContent
    || document.querySelector('#btn-solo')?.textContent,
  contHidden: document.querySelector('#btn-continue')?.hidden,
}));
ok(backMenu.menu, '倒闭页可以回菜单');
ok(backMenu.contHidden !== false, '菜单不再提供「继续第 N 天」');

/* -------------------------------------------- 存档恢复后目标照常生成 */

await page.click('#btn-solo').catch(() => {});
await wait(1000);
for (let i = 0; i < 12; i += 1) {
  if (await page.locator('#modal-tutorial.is-active').count()) {
    await page.click('#btn-tutorial-ok');
    break;
  }
  await wait(150);
}
const fresh = await page.evaluate(() => {
  const g = window.__burgeria.game;
  return { day: g.day, goals: g.goals.length, warn: g.cashWarn, money: g.money };
});
ok(fresh.day === 1 && fresh.goals === 2, '重开一家店，第 1 天照样有两个目标');

console.log(JSON.stringify({ fit, dayOne, dayend, bkCash: { ...bkCash, save: undefined }, bkRep, fresh, fails, errors }, null, 2));
await browser.close();
process.exit(fails.length || errors.length ? 1 : 0);
