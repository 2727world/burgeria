/**
 * 经营层单元回归：库存保质期 / 采购 / 员工数值与技能 / 财务结算 / 订单与食材的对账。
 * 纯 Node，不依赖浏览器也不依赖服务器：node scripts/business.mjs
 */
import {
  INGREDIENTS, DRINKS, DRINK_IDS, starterStock, infiniteStock, addStock, stockOf,
  takeStock, freshnessOf, ageInventory, inventoryValue, cartTotal, orderIngredients,
  makeCandidate, staffEffects, dailyWages, dayCosts, rentOf, ingredientOfLayer,
} from '../public/js/shared/business.js';
import { makeOrderSeries, makeOrder, mulberry32 } from '../public/js/shared/recipes.js';

let pass = 0;
const fails = [];
function ok(cond, label) {
  if (cond) { pass += 1; return; }
  fails.push(label);
  console.error('✗', label);
}
function eq(a, b, label) {
  ok(JSON.stringify(a) === JSON.stringify(b), `${label}（期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}）`);
}

/* ---------------- 库存与保质期 ---------------- */

const inv = starterStock(1);
ok(stockOf(inv, 'bun') === 30, '首日备货：面包 30 份');
ok(stockOf(inv, 'patty') === 24, '首日备货：肉饼 24 份');

// 先到期的先吃
const batch = {};
addStock(batch, 'cheese', 3, 8);
addStock(batch, 'cheese', 2, 2);
eq(freshnessOf(batch, 'cheese'), 2, '保鲜期取最早到期的那批');
takeStock(batch, 'cheese', 2);
eq(stockOf(batch, 'cheese'), 3, '扣货后总数正确');
eq(freshnessOf(batch, 'cheese'), 8, '先吃掉快到期的，剩下的保鲜期变长');

// 打烊减值
const spoil = {};
addStock(spoil, 'lettuce', 4, 1);
addStock(spoil, 'patty', 2, 3);
const aged = ageInventory(spoil);
eq(aged.spoiled.lettuce, 4, '保质期 1 天的生菜第二天报废');
ok(aged.value === Math.round(4 * INGREDIENTS.lettuce.price), '报废按进价计价');
ok(stockOf(spoil, 'patty') === 2 && freshnessOf(spoil, 'patty') === 2, '还有 2 天的肉饼继续可用');
eq(stockOf(spoil, 'lettuce'), 0, '报废后库存归零');

eq(inventoryValue({ cheese: [{ qty: 4, days: 3 }] }), Math.round(4 * INGREDIENTS.cheese.price), '库存估值');
eq(cartTotal({ bun: 6, patty: 6 }), Math.round((6 * INGREDIENTS.bun.price + 6 * INGREDIENTS.patty.price) * 10) / 10, '采购合计');
ok(stockOf(infiniteStock(), 'truffle') > 100, '对战库存无限');

/* ---------------- 员工与招聘 ---------------- */

const rng = mulberry32(20261206);
const chef = makeCandidate(rng, { role: 'chef', platformId: 'headhunt', day: 4 });
ok(chef.tier >= 2, '猎头渠道至少挖到熟练工');
ok(chef.wage > ROLES_BASE('chef'), '熟练厨师工资高于学徒底薪');
ok(chef.stats.craft >= chef.stats.tidy, '厨师的手艺数值更高');
const elite = Array.from({ length: 40 }, (_, i) => makeCandidate(mulberry32(1000 + i), { role: 'chef', platformId: 'headhunt' }))
  .find((c) => c.tier === 3);
ok(!!elite, '猎头能挖到金牌员工');
ok(!!elite.skillId && !!elite.skillName, '金牌员工带特殊技能');
const flyer = Array.from({ length: 30 }, (_, i) => makeCandidate(mulberry32(50 + i), { role: 'chef', platformId: 'flyer' }));
ok(flyer.every((c) => c.tier <= 2), '门口贴广告挖不到金牌');
ok(flyer.some((c) => c.tier === 1), '门口贴广告出现学徒');

function ROLES_BASE(role) {
  return { chef: 24, waiter: 18, cleaner: 12 }[role];
}

const crew = [
  { role: 'chef', skill: 0.9, skillId: 'quickHand', wage: 30 },
  { role: 'waiter', skill: 0.6, skillId: null, wage: 20 },
  { role: 'cleaner', skill: 0.4, skillId: null, wage: 10 },
];
const eff = staffEffects(crew);
ok(eff.autoFlip && eff.autoPull, '有厨师 → 自动翻面起锅');
ok(eff.cookBoost >= 0.3, '快手厨师烤得更快');
ok(eff.autoOrder < 3, '服务员让记单更快');
ok(eff.patienceDrain < 1, '服务员减缓耐心消耗');
ok(eff.tip > 0, '服务员加小费');
ok(eff.cleanSpeed > 2, '保洁让脏桌自愈更快');
eq(dailyWages(crew), 60, '工资合计');

const empty = staffEffects([]);
ok(!empty.autoFlip && empty.cleanSpeed < 1, '没员工时既不会自动翻面，收桌也很慢');
eq(empty.autoOrder, 6.5, '没服务员时靠 6.5 秒自动记单兜底');

/* ---------------- 财务 ---------------- */

eq(rentOf(1), 12, '第一天房租 12');
eq(rentOf(5), 24, '第五天房租 24');
const fin = dayCosts({ revenue: 240, purchases: 90, wages: 60, rent: 15, emergency: 5, waste: 12 });
eq(fin.out, 170, '支出合计不含「用掉多少货」的备忘');
eq(fin.net, 70, '净利 = 营收 - 支出');
ok(fin.waste === 12, '损耗单独列示');

/* ---------------- 订单 ↔ 食材 ---------------- */

const order = {
  recipe: ['bun_bottom', 'patty', 'cheese', 'patty', 'sauce', 'bun_top'],
  fries: true,
  drink: 'cola',
};
const need = orderIngredients(order);
eq(need.bun, 1, '上下两片面包算一份');
eq(need.patty, 2, '双层堡要两份肉饼');
eq(need.cheese, 1, '芝士一份');
eq(need.potato, 1, '点了薯条才扣薯条原料');
eq(need.cola, 1, '点了可乐才扣糖浆');
eq(ingredientOfLayer('bun_top'), 'bun', '面包映射');
eq(ingredientOfLayer('pineapple'), 'pineapple', '同 id 配料直通');

// 不点薯条/饮料的单子不扣、也不需要做
const plain = makeOrder(mulberry32(7), { day: 1, allowFries: false, drinks: [] });
ok(plain.fries === false && plain.drink === null, '关掉薯条与饮料后订单不会点它们');

// 有货才点，且只点店里的饮料
const onlyCola = Array.from({ length: 30 }, (_, i) => makeOrder(mulberry32(90 + i), { day: 3, drinks: ['cola'] }));
ok(onlyCola.every((o) => o.drink === null || o.drink === 'cola'), '只能点到有货的饮料');
ok(onlyCola.some((o) => o.drink === 'cola'), '有货时会点到该饮料');
ok(onlyCola.some((o) => o.fries), '默认会有一部分单点薯条');

// 网红：概率出现，且必须堂食
const many = Array.from({ length: 120 }, (_, i) => makeOrder(mulberry32(500 + i), { day: 3 }));
const inf = many.filter((o) => o.customer.kind === 'influencer');
ok(inf.length > 3 && inf.length < 60, `网红出现频率合理（${inf.length}/120）`);
ok(inf.every((o) => o.takeaway === false), '网红必须堂食');
ok(inf.every((o) => o.customer.strict === true), '网红评分更严');
ok(many.every((o) => DRINK_IDS.includes(o.drink) || o.drink === null), '饮料 id 合法');

// 种子复现（联机双方必须完全一致）
const s1 = makeOrderSeries(12345, 5, { day: 3 });
const s2 = makeOrderSeries(12345, 5, { day: 3 });
eq(s1, s2, '同一颗种子生成完全相同的订单序列');
ok(s1.some((o) => o.fries) && s1.some((o) => o.drink), '序列里薯条与饮料都有');

console.log(`\n经营层：${pass} 项通过，${fails.length} 项失败`);
if (fails.length) {
  console.error(fails.map((f) => ` - ${f}`).join('\n'));
  process.exit(1);
}
