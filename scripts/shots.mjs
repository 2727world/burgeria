/**
 * 生成 README 配图。
 * 2D 管线：菜单 / 前厅排队 / 厨房 / 水吧 / 装修商店 / 经营面板·招聘 / 打烊结算 / 倒闭结算 / 联机对战 / 对战结果
 * 3D 管线：three.js 前厅 / three.js 烤盘
 * 观战与赛季：观战大厅 / 观战界面 / 赛季排行榜
 * 用法：node scripts/shots.mjs [baseUrl]
 * 输出：docs/screenshots/*.jpg（只截 #stage，1280×760 逻辑像素）
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const errors = [];

function watch(page, tag) {
  page.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${tag}] ${m.text()}`); });
}

async function newPage(tag, { three = false, name = '铁板小王' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page, tag);
  await page.goto(three ? new URL('?gpu=1',BASE).href : BASE, { waitUntil: 'networkidle' });
  await page.evaluate(({ on, who }) => {
    localStorage.setItem('burgeria.tutorial', 'done');
    localStorage.setItem('burgeria.name', who);
    localStorage.setItem('burgeria.3d', on ? 'on' : 'off');
    localStorage.removeItem('burgeria.save');
  }, { on: three, who: name });
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

// 统一输出 jpg（同样画质只有 png 的 1/15，README 里加载也快）
const shot = (page, name) => page.locator('#stage').screenshot({ path: `${OUT}/${name}`, type: 'jpeg', quality: 94 });
const wait = (page, ms) => page.waitForTimeout(ms);

// 把店装满，截图里能看出装修效果
const decorate = (page) => page.evaluate(() => {
  const g = window.__burgeria.game;
  g.money = 2000;
  const ids = ['plaid', 'plant', 'rug', 'register'];
  for (const id of ids) g.buyDecor(id);
  g.money = 146;
  return { owned: Object.keys(g.decor).length, money: g.money, bonus: g.bonus };
});

// Prepare an illustrative lunch rush in an isolated browser profile.
async function waitLobby(page) {
  return page.evaluate(async()=>{
    const {makeOrderSeries}=await import('/js/shared/recipes.js');
    const g=window.__burgeria.game;
    g.restaurant.reset();
    g.pending=makeOrderSeries(234,8);
    g.reserved=0;
    g.queue=[];
    for (let i=0;i<3;i++) g.pending[i].takeaway=i===0;
    for(let i=0;i<3;i++){
      g.restaurant.spawnTimer=0;
      for(let k=0;k<76;k++) g.update(.05);
    }
    const customers=g.restaurant.walkers;
    for(const w of customers.slice(0,2)) if(w.stage==='order_chat') g.restaurant.takeOrder(w.id);
    g.restaurant.notice.life=0;
    document.querySelector('#toast').classList.remove('is-on');
    g.effects=[];
    return {walkers:customers.length,queue:g.queue.length,three:g.is3d()};
  });
}

/* ---------------------------- ① 主菜单 ---------------------------- */
const menu = await newPage('menu');
await wait(menu, 650);
await shot(menu, 'menu.jpg');
console.log('menu.jpg ✓');
await menu.click('#btn-rush');
await menu.click('#rush-start');
await menu.evaluate(()=>{
  const r=window.__burgeria.rush;
  for(let i=0;i<3;i++) r.game.drop(r.game.nextAt+Math.round(820/r.game.speed));
  r.updateTicket();
  r.startAt=performance.now()-(r.game.nextAt+255);
});
await wait(menu,220);
await shot(menu,'rush.jpg');
await menu.click('#rush-home');
await menu.click('#rush-back');
await menu.click('#btn-practice');
await wait(menu,320);
await shot(menu,'lessons.jpg');
await menu.click('[data-lesson="2"]');
await menu.waitForFunction(()=>window.__burgeria.game.running);
await menu.setViewportSize({width:390,height:844});
await menu.evaluate(()=>{
  const g=window.__burgeria.game;
  g.stack=g.activeOrder.recipe.slice(1,-2).map(type=>({type,cook:.92,quality:1}));
  g.clickFry(0);
  g.fryers[0].t=.6;
  g.addRawPatty();
  g.grill[0].a=.83;
});
await wait(menu,240);
await shot(menu,'portrait.jpg');
await menu.context().close();

/* ---------------------------- ② 前厅 / ③ 厨房 / ④ 商店（2D 管线） ---------------------------- */
const page = await newPage('solo', { three: false });
await page.click('#btn-solo');
await wait(page, 900);
console.log('decor:', JSON.stringify(await decorate(page)));
console.log('lobby:', JSON.stringify(await waitLobby(page)));
await wait(page, 400);
await shot(page, 'lobby.jpg');
console.log('lobby.jpg ✓');

// 厨房：放两块饼，一块煎到一半、一块正在翻面；装配台上叠到一半，好让「步骤轨道」有内容
await page.evaluate(() => window.__burgeria.game.setView('kitchen'));
await wait(page, 400);
await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.addRawPatty();
  g.addRawPatty();
  if (g.grill[0]) g.grill[0].a = 0.76;
  if (g.grill[1]) { g.grill[1].a = 0.9; g.grill[1].flipped = true; g.grill[1].b = 0.34; g.grill[1].active = 1; }
  // 选中一单，按小票顺序先叠几层：截图里能看到绿勾、橙框高亮与「下一层」提示。
  // 第 1 天的单最多 3 层，摊开成食材卡不够看，这里把首单换成长单只为摆拍。
  if (g.queue.length) {
    const demo = ['sauce', 'patty', 'cheese', 'lettuce', 'tomato', 'bacon'];
    g.queue[0].recipe = ['bun_bottom', ...demo, 'bun_top'];
    g.queue[0].pattyCount = 1;
    g.queue[0].fries = true;
    if (g.queue[1]) g.queue[1].fries = true;
    g.shelf = ['cheese', 'lettuce', 'tomato', 'onion', 'pickle', 'bacon', 'sauce'];
    g.selected = 0;
    g.stack = demo.slice(0, 3).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
  }
});
await wait(page, 820);
// 炸篮状态在截图前一刻再设：等待期间 t 会继续涨，容易截成「过火」
await page.evaluate(() => {
  const g = window.__burgeria.game;
  if (!g.queue.length) return;
  g.fryers[0] = { orderId: g.queue[0].id, index: 0, t: 0.88, rang:true };
  if (g.queue[1]) g.fryers[1] = { orderId: g.queue[1].id, index: 1, t: 0.34 };
});
await wait(page, 120);
await shot(page, 'kitchen.jpg');
console.log('kitchen.jpg ✓');

// 水吧：接一杯可乐到一半，小票上能看到饮料徽章与「待接」状态
await page.evaluate(() => {
  const g = window.__burgeria.game;
  const o = g.queue[0];
  if (!o) return;
  o.drink = 'cola';
  if (g.queue[1]) g.queue[1].drink = 'lemonade';
  g.drinks.cola = { fill: 0.58, orderId: o.id, ready: false, spilled: false };
});
await wait(page, 130);
await shot(page, 'drink.jpg');
console.log('drink.jpg ✓');

// 端菜交付：汉堡 + 薯条 + 饮料齐了，切到前厅点客人
const serveState = await page.evaluate(() => {
  const g = window.__burgeria.game;
  const o = g.activeOrder;
  if (!o) return null;
  g.stack = o.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.92 }));
  if (o.fries) o.friesDone = { quality: 0.96 };
  if (o.drink) g.drinks[o.drink] = { fill: 1, orderId: o.id, ready: true, spilled: false };
  g.startServe();
  return { serving: !!g.serving, view: g.view };
});
console.log('serve:', JSON.stringify(serveState));
await wait(page, 900);
await shot(page, 'serve.jpg');
console.log('serve.jpg ✓');
await page.evaluate(() => window.__burgeria.game.cancelServe());

// 装修商店
await page.evaluate(() => window.__burgeria.game.setView('lobby'));
await wait(page, 300);
await page.evaluate(() => window.__burgeria.game.restaurant.dispatch('r:shop'));
await wait(page, 700);
await shot(page, 'shop.jpg');
console.log('shop.jpg ✓');
await page.evaluate(() => window.__burgeria.game.restaurant.dispatch('r:shop'));

/* ---------------------------- ⑥ 店铺经营：库存与保质期 / 招聘 ---------------------------- */
await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.money = 420;
  g.buy('bun', 20);
  g.buy('patty', 14);
  g.buy('cheese', 12);
  g.buy('lettuce', 10);
  g.buy('potato', 12);
  g.buy('cola', 10);
  g.buy('lemonade', 10);
  // 摆出「快到期」与「缺货」两种状态，截图里能看见橙色临期与灰色缺货
  g.inv.onion = [{ qty: 2, days: 1 }];
  g.inv.bacon = [];
  g.refreshMenu();
  g.toggleManage();
});
await wait(page, 800);
// 在采购单里加几样（每次点击会重渲染，节点会失效，所以每次重新查）
for (const id of ['bun', 'bun', 'patty', 'cheese', 'lettuce']) {
  await page.evaluate((k) => document.querySelector(`[data-inc="${k}"]`)?.click(), id);
  await wait(page, 90);
}
await wait(page, 300);
await shot(page, 'manage.jpg');
console.log('manage.jpg ✓', JSON.stringify(await page.evaluate(() => ({
  rows: document.querySelectorAll('.manage__table tbody tr').length,
  cart: document.querySelector('.manage__cart span')?.textContent?.replace(/\s+/g, ' ').trim(),
  low: [...document.querySelectorAll('.manage__table .is-low')].map((n) => n.textContent.trim()).slice(0, 4),
}))));

// 招聘页签：在岗两位 + 猎头挖到的金牌候选人
await page.evaluate(() => {
  const g = window.__burgeria.game;
  g.staff = [
    { id: 'shot-chef', name: '老周', role: 'chef', platform: 'headhunt', tier: 3, tierName: '金牌', skill: 0.93, stats: { speed: 88, craft: 96, tidy: 62 }, skillId: 'quickHand', skillName: '快手', skillDesc: '肉饼熟得更快 +18%', wage: 32 },
    { id: 'shot-waiter', name: '小满', role: 'waiter', platform: 'app', tier: 2, tierName: '熟练工', skill: 0.67, stats: { speed: 76, craft: 58, tidy: 81 }, skillId: null, skillName: null, skillDesc: null, wage: 23 },
  ];
  g._eff = null;
  document.querySelector('#manage-tabs [data-tab="staff"]')?.click();
});
await wait(page, 400);
// 通过界面点「猎头直聘 → 找候选人」，最多试 8 次直到出现金牌
for (let i = 0; i < 8; i += 1) {
  await page.evaluate(() => {
    document.querySelector('[data-platform="headhunt"]')?.click();
    document.querySelector('#btn-find')?.click();
  });
  await wait(page, 120);
  const tier = await page.locator('.cand__tier').textContent().catch(() => '');
  if (tier.includes('金牌')) break;
}
await wait(page, 400);
// 候选人卡在折叠线下面，滚到「招聘」小标题处再拍，让「金牌 + 特殊技能」露出来
await page.evaluate(() => {
  const box = document.querySelector('#manage-body .manage__scroll');
  if (!box) return;
  const h4 = [...box.querySelectorAll('.manage__h4')].find((n) => n.textContent.includes('招聘'));
  const offset = h4 ? h4.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop : 0;
  box.scrollTop = Math.max(0, offset);
});
await wait(page, 300);
await shot(page, 'hire.jpg');
console.log('hire.jpg ✓', JSON.stringify(await page.evaluate(() => ({
  tier: document.querySelector('.cand__tier')?.textContent?.trim(),
  crew: document.querySelectorAll('.crew .hire').length,
  staffline: document.querySelector('#manage-staffline')?.textContent?.trim(),
}))));
await page.evaluate(() => document.querySelector('#modal-manage [data-close]')?.click());
await wait(page, 400);

/* ---------------------------- ⑦ 打烊结算 ---------------------------- */
for (let i = 0; i < 320; i += 1) {
  const done = await page.evaluate(() => !!document.querySelector('#screen-dayend.is-active'));
  if (done) break;
  await page.evaluate(() => {
    const g = window.__burgeria.game;
    if (!g.activeOrder) { for(let j=0;j<80;j++) g.update(.05); return; }
    const o = g.activeOrder;
    g.stack = o.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.92 }));
    if (o.fries) o.friesDone = { quality: 0.95 };
    if (o.drink) g.drinks[o.drink] = { fill: 1, orderId: o.id, ready: true, spilled: false };
    g.serve();
  });
  await wait(page, 600);
}
await wait(page, 1100);
// 打烊页的标题会被开局那条 toast 正好压住，截图前先收掉
await page.evaluate(() => document.querySelector('#toast')?.classList.remove('is-on'));
await wait(page, 320);
await shot(page, 'dayend.jpg');
console.log('dayend.jpg ✓');

/* ---------------------------- ⑧ 倒闭结算 ---------------------------- */
// 结算页已经拍完，这里把这家店做死，补一张「经营结束」的图。
// 数值按「真打过一天但没赚够」来造：营业额差一截、连击达标、还有一份报废，
// 比直接写死 target=99999 更像真实牌局
await page.evaluate(() => {
  const g = window.__burgeria.game;
  // 起始 -275：今天赚的 240 在服务过程中已经逐单进账，账面净额 +143 正好收窄到 -14，
  // 免得配图出现「净额是正的却倒闭」这种自相矛盾的数
  g.startSolo({ day: 6, money: -275, rep: 58, level: 7, xp: 1240, inv: g.inv, staff: [], hype: 0 });
  g.goals = [
    { id: 'revenue', icon: '💰', name: '营业额', target: 300 },
    { id: 'combo', icon: '🔥', name: '连击', target: 5 },
  ];
  g.lost = 1;
  g.queue = [];
  g.pending = [];
  g.reserved = 0;
  g.restaurant.clear();
  // 出餐数凑满，成绩单按一天的手感填：平均 70 分、最高连击 x5、翻台 2 次
  g.served = g.target;
  g.scoreSum = g.target * 70;
  g.bestCombo = 5;
  g.dayRevenue = 240;
  g.money += 240;   // 这一天赚的 240 已经在服务过程中逐单进账了
  g.restaurant.turnovers = 2;
  g.stat = { seq: 7.0, patty: 7.56, fries: 6.48, drink: 5.85, speed: 5.4, n: g.target };
  g.spent.purchases = 118;
  g.money -= 118;   // 采购是开门前付的钱，账目和现金得对上
  g.spent.waste = 9;
});
for (let i = 0; i < 60; i += 1) {
  const done = await page.evaluate(() => !!document.querySelector('#screen-bankrupt.is-active'));
  if (done) break;
  await wait(page, 220);
}
await wait(page, 1000);
await page.evaluate(() => document.querySelector('#toast')?.classList.remove('is-on'));
await wait(page, 320);
await shot(page, 'bankrupt.jpg');
console.log('bankrupt.jpg ✓');
await page.context().close();

/* ---------------------------- ⑥ three.js 前厅 / ⑦ three.js 烤盘 ---------------------------- */
const three = await newPage('3d', { three: true });
await three.click('#btn-solo');
await wait(three, 1200);
console.log('3d decor:', JSON.stringify(await decorate(three)));
console.log('3d lobby:', JSON.stringify(await waitLobby(three)));
await wait(three, 1500); // 让 3D 首帧与顾客动画稳定下来
await shot(three, 'lobby3d.jpg');
console.log('lobby3d.jpg ✓');

await three.evaluate(() => window.__burgeria.game.setView('kitchen'));
await wait(three, 700);
await three.evaluate(() => {
  const g = window.__burgeria.game;
  for (let i = 0; i < 3; i += 1) g.addRawPatty();
  if (g.grill[0]) g.grill[0].a = 0.35;
  if (g.grill[1]) g.grill[1].a = 0.78;
  if (g.grill[2]) { g.grill[2].a = 0.95; g.grill[2].flipped = true; g.grill[2].b = 0.5; g.grill[2].active = 1; }
});
await wait(three, 430);
await shot(three, 'grill3d.jpg');
console.log('grill3d.jpg ✓');
await three.evaluate(()=>{
  const g=window.__burgeria.game;
  g.activeOrder.recipe=['bun_bottom','patty','cheese','tomato','lettuce','bacon','bun_top'];
  g.stack=g.activeOrder.recipe.slice(1,-2).map(type=>({type,cook:.94,quality:1}));
});
await wait(three,450);
await shot(three,'kitchen3d.jpg');

/* ---------------------------- ⑧ 赛季排行榜 ---------------------------- */
await three.evaluate(() => window.__burgeria.game.setView('lobby'));
await wait(three, 300);
const seasonShot = async (target, file) => {
  await three.evaluate(() => {
    const btn = document.querySelector('#btn-board');
    if (btn) btn.click();
  });
  await wait(three, 900);
  await three.evaluate((sel) => {
    const tab = document.querySelector(sel);
    if (tab) tab.click();
  }, target);
  await wait(three, 900);
  await shot(three, file);
  console.log(`${file} ✓`, JSON.stringify(await three.evaluate(() => ({
    line: document.querySelector('#season-line')?.textContent?.trim(),
    rows: document.querySelectorAll('#board-list li').length,
  }))));
  await three.evaluate(() => document.querySelector('#modal-board [data-close]')?.click());
  await wait(three, 300);
};
await seasonShot('#season-tabs [data-season="all"]', 'season.jpg');
await three.context().close();

/* ---------------------------- ⑨ 观战大厅 / ⑩ 观战界面 / ⑪ 对战 / ⑫ 结果 ---------------------------- */
const a = await newPage('duel-a', { name: '我是一号' });
const b = await newPage('duel-b', { name: '对手阿铁' });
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
      const o = g.activeOrder;
      if (!o) return false;
      g.stack = o.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
      if (o.fries) o.friesDone = { quality: 0.95 };
      if (o.drink) g.drinks[o.drink] = { fill: 1, orderId: o.id, ready: true, spilled: false };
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

// 观战大厅：第三位玩家打开「观战」列表
const c = await newPage('spec-c', { name: '围观的老李' });
await c.click('#btn-watch');
let roomCount = 0;
for (let i = 0; i < 30; i += 1) {
  roomCount = await c.evaluate(() => document.querySelectorAll('#watch-list [data-room]').length);
  if (roomCount > 0) break;
  await wait(c, 300);
}
await wait(c, 500);
await shot(c, 'watch.jpg');
console.log('watch.jpg ✓', 'rooms:', roomCount);

// 观战界面：进入房间，等双方数据推过来
await c.evaluate(() => document.querySelector('#watch-list [data-room]')?.click());
await wait(c, 1800);
// 再拉一个观众，凑成 "2 人围观"
const d = await newPage('spec-d', { name: '看热闹的阿花' });
await d.click('#btn-watch');
await wait(d, 900);
await d.evaluate(() => document.querySelector('#watch-list [data-room]')?.click());
await wait(d, 1400);

// 送两个表情，让表情栏和飘屏有内容
await c.evaluate(() => {
  const btns = document.querySelectorAll('#spec-emotes [data-e]');
  if (btns[0]) btns[0].click();
  setTimeout(() => { if (btns[3]) btns[3].click(); }, 260);
});
await wait(c, 1200);
await shot(c, 'spectate.jpg');
console.log('spectate.jpg ✓', JSON.stringify(await c.evaluate(() => ({
  count: document.querySelector('#spec-count')?.textContent?.trim(),
  sides: [...document.querySelectorAll('#spec-arena .spec-side .big')].map((n) => n.textContent),
  feed: [...document.querySelectorAll('#emote-feed .emote-bubble')].map((n) => n.textContent.trim()),
}))));
await c.context().close();
await d.context().close();

for (let i = 0; i < 80; i += 1) {
  const done = await a.evaluate(() => !!document.querySelector('#screen-result.is-active'));
  if (done) break;
  await a.evaluate(() => {
    const g = window.__burgeria.game;
    const o = g.activeOrder;
    if (!o) return;
    g.stack = o.recipe.slice(1, -1).map((t) => ({ type: t, quality: 1, cook: 0.9 }));
    if (o.fries) o.friesDone = { quality: 0.95 };
    if (o.drink) g.drinks[o.drink] = { fill: 1, orderId: o.id, ready: true, spilled: false };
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
