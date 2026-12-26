/**
 * 经营层：食材库存与保质期、每日采购、员工招募与技能、房租与结算。
 * 纯函数 + 可注入随机源，前端游戏与 Node 测试共用同一套数值。
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// A good first shift covers one lasting investment with cash left for wages.
// Existing save files keep their boolean ownership flags.
export const UPGRADES = [
  { id:'fastGrill', name:'速烤铁板', desc:'肉饼煎熟速度 +45%', price:228 },
  { id:'warmLamp', name:'保温射灯', desc:'保温多 4 秒，耐心 +35%', price:208 },
  { id:'secretSauce', name:'秘制酱料', desc:'85 分起，餐费收入 +50%', price:318 },
];

/* ------------------------------------------------------------------ 食材 */

/**
 * 每种食材：单价（¥/份）、保质期（天）、一包几份、分类。
 * 保质期是「从进货当天算起还能用几天」，打烊时统一 -1，归零就报废。
 */
export const INGREDIENTS = {
  bun: { name: '面包', price: 1.2, shelf: 4, pack: 6, cat: '主食' },
  patty: { name: '牛肉饼', price: 4.2, shelf: 3, pack: 6, cat: '主食' },
  cheese: { name: '芝士片', price: 1.1, shelf: 8, pack: 8, cat: '配料' },
  lettuce: { name: '生菜', price: 0.6, shelf: 3, pack: 8, cat: '配料' },
  tomato: { name: '番茄', price: 0.8, shelf: 3, pack: 8, cat: '配料' },
  onion: { name: '洋葱', price: 0.7, shelf: 6, pack: 8, cat: '配料' },
  pickle: { name: '酸黄瓜', price: 0.5, shelf: 14, pack: 8, cat: '配料' },
  bacon: { name: '培根', price: 1.6, shelf: 5, pack: 6, cat: '配料' },
  sauce: { name: '秘制酱', price: 0.4, shelf: 12, pack: 10, cat: '配料' },
  mushroom: { name: '煎蘑菇', price: 1.3, shelf: 3, pack: 6, cat: '配料' },
  jalapeno: { name: '墨西哥椒', price: 0.8, shelf: 7, pack: 8, cat: '配料' },
  pineapple: { name: '菠萝圈', price: 1.1, shelf: 5, pack: 6, cat: '配料' },
  egg: { name: '鸡蛋', price: 0.9, shelf: 6, pack: 6, cat: '配料' },
  truffle: { name: '松露酱', price: 2.2, shelf: 16, pack: 4, cat: '配料' },
  potato: { name: '冷冻薯条', price: 1.5, shelf: 20, pack: 6, cat: '薯条' },
  cola: { name: '可乐糖浆', price: 0.9, shelf: 30, pack: 10, cat: '饮料' },
  lemonade: { name: '柠檬汽水', price: 1.0, shelf: 21, pack: 10, cat: '饮料' },
  coffee: { name: '咖啡豆', price: 1.2, shelf: 25, pack: 10, cat: '饮料' },
};

/** 饮料机上的三款（id 与食材 id 一致，点一杯消耗一份） */
export const DRINKS = {
  cola: { name: '可乐', color: '#7b3b22', price: 8, emoji: '🥤' },
  lemonade: { name: '柠檬水', color: '#e8c13c', price: 9, emoji: '🍋' },
  coffee: { name: '咖啡', color: '#4a2c1b', price: 10, emoji: '☕' },
};

export const DRINK_IDS = Object.keys(DRINKS);

/** 一单只用一份的食材（面包：上下两片算一份） */
export function ingredientOfLayer(type) {
  if (type === 'bun_bottom' || type === 'bun_top') return 'bun';
  return INGREDIENTS[type] ? type : null;
}

/* ------------------------------- 库存：按批次存 {qty, days}，先到期的先吃掉 */

export function emptyInventory() {
  return {};
}

export function addStock(inv, id, qty, days = INGREDIENTS[id]?.shelf ?? 7) {
  const n = Math.max(0, Math.round(qty));
  if (!n) return inv;
  if (!inv[id]) inv[id] = [];
  inv[id].push({ qty: n, days: Math.max(1, Math.round(days)) });
  return inv;
}

/** 总库存 */
export function stockOf(inv, id) {
  const list = inv?.[id];
  if (!list?.length) return 0;
  return list.reduce((s, b) => s + b.qty, 0);
}

/** 最早到期还剩几天（没有库存返回 null） */
export function freshnessOf(inv, id) {
  const list = (inv?.[id] || []).filter((b) => b.qty > 0);
  if (!list.length) return null;
  return Math.min(...list.map((b) => b.days));
}

/** 先吃快到期的：返回实际扣掉的份数 */
export function takeStock(inv, id, n = 1) {
  const need = Math.max(0, n);
  const list = inv?.[id];
  if (!list?.length || need <= 0) return 0;
  list.sort((a, b) => a.days - b.days);
  let left = need;
  let got = 0;
  for (const b of list) {
    if (left <= 0) break;
    const use = Math.min(b.qty, left);
    b.qty -= use;
    left -= use;
    got += use;
  }
  inv[id] = list.filter((b) => b.qty > 0);
  return got;
}

/** 打烊：所有批次减一天，归零的报废。返回 { spoiled:{id:qty}, value } */
export function ageInventory(inv) {
  const spoiled = {};
  let value = 0;
  for (const id of Object.keys(inv || {})) {
    const keep = [];
    for (const b of inv[id]) {
      b.days -= 1;
      if (b.days <= 0) {
        spoiled[id] = (spoiled[id] || 0) + b.qty;
        value += b.qty * (INGREDIENTS[id]?.price || 0);
      } else if (b.qty > 0) {
        keep.push(b);
      }
    }
    inv[id] = keep;
    if (!keep.length) delete inv[id];
  }
  return { spoiled, value: Math.round(value) };
}

/** 库存总价值（¥） */
export function inventoryValue(inv) {
  let v = 0;
  for (const [id, list] of Object.entries(inv || {})) {
    for (const b of list) v += b.qty * (INGREDIENTS[id]?.price || 0);
  }
  return Math.round(v);
}

/** 开店首日送的备货（不吃钱），之后要自己买 */
export function starterStock(day = 1) {
  const inv = emptyInventory();
  const generous = day <= 1;
  const base = generous
    ? { bun: 30, patty: 24, cheese: 24, lettuce: 24, tomato: 24, onion: 18, pickle: 18, bacon: 14, sauce: 24, potato: 24, cola: 14, lemonade: 14 }
    : { bun: 12, patty: 10, cheese: 10, lettuce: 10, tomato: 10, onion: 8, pickle: 8, bacon: 6, sauce: 10, potato: 10, cola: 6, lemonade: 6 };
  for (const [id, qty] of Object.entries(base)) addStock(inv, id, qty);
  return inv;
}

/** 对战模式：不缺货（不考核经营） */
export function infiniteStock() {
  const inv = emptyInventory();
  for (const id of Object.keys(INGREDIENTS)) addStock(inv, id, 999, 99);
  return inv;
}

/* ------------------------------------------------------------------ 员工 */

export const ROLES = {
  chef: { name: '厨师', emoji: '👨‍🍳', baseWage: 24, desc: '自动翻面、自动起锅' },
  waiter: { name: '服务员', emoji: '🧑‍🍳', baseWage: 18, desc: '秒接单、护住耐心、多小费' },
  cleaner: { name: '保洁', emoji: '🧹', baseWage: 12, desc: '自动收桌，脏桌不占座' },
};

/** 招聘渠道：越贵的手续费，候选人的水平区间越高 */
export const PLATFORMS = [
  { id: 'flyer', name: '门口贴招聘', fee: 0, range: [0.25, 0.55], note: '免费，来的人参差' },
  { id: 'app', name: '招聘 APP', fee: 45, range: [0.45, 0.8], note: '花点钱，靠谱一些' },
  { id: 'headhunt', name: '猎头直聘', fee: 130, range: [0.7, 1], note: '贵，但能挖到金牌' },
];

export const PLATFORM_BY_ID = Object.fromEntries(PLATFORMS.map((p) => [p.id, p]));

/** 金牌员工的特殊技能 */
export const ROLE_SKILLS = {
  chef: [
    { id: 'quickHand', name: '快手', desc: '肉饼熟得更快 +18%' },
    { id: 'steady', name: '稳当', desc: '过火掉分减半，几乎不糊' },
  ],
  waiter: [
    { id: 'goldenVoice', name: '金嗓子', desc: '小费再 +15%' },
    { id: 'charm', name: '亲和力', desc: '顾客耐心消耗 -12%' },
  ],
  cleaner: [
    { id: 'neat', name: '洁癖', desc: '每收一张桌 +1 声望' },
    { id: 'swift', name: '麻利', desc: '收桌速度快一倍' },
  ],
};

const STAFF_NAMES = [
  '小蔡', '阿强', '翠花', '老周', '阿明', '小唐', '阿珍', '大刘',
  '阿凤', '小赵', '阿杰', 'Helen', '小彭', '阿坤', '小许', '阿兰',
];

const TIER_NAME = { 1: '学徒', 2: '熟练工', 3: '金牌' };

/** 按平台水准生成一位候选人 */
export function makeCandidate(rng, { role = 'chef', platformId = 'app', day = 1 } = {}) {
  const p = PLATFORM_BY_ID[platformId] || PLATFORMS[1];
  const skill = clamp(p.range[0] + (p.range[1] - p.range[0]) * rng(), 0.05, 1);
  const tier = skill >= 0.78 ? 3 : skill >= 0.55 ? 2 : 1;
  const base = ROLES[role]?.baseWage ?? 18;
  const wage = Math.max(6, Math.round(base * (0.8 + skill * 0.85) + (day - 1) * 0.6));
  const skills = ROLE_SKILLS[role] || [];
  const skillDef = tier === 3 && skills.length
    ? skills[Math.floor(rng() * skills.length) % skills.length]
    : null;
  // 三项可见数值：速度 / 手艺 / 态度，围绕 skill 抖动，方便玩家比较
  const jitter = (k) => Math.round(clamp(100 * skill + (rng() - 0.5) * 34 * k, 30, 99));
  return {
    id: `s${Math.floor(rng() * 1e9).toString(36)}`,
    name: STAFF_NAMES[Math.floor(rng() * STAFF_NAMES.length) % STAFF_NAMES.length],
    role,
    platform: p.id,
    tier,
    tierName: TIER_NAME[tier],
    skill: Math.round(skill * 100) / 100,
    stats: {
      speed: jitter(1),
      craft: jitter(role === 'chef' ? 1.15 : 0.7),
      tidy: jitter(role === 'cleaner' ? 1.15 : 0.55),
    },
    skillId: skillDef?.id || null,
    skillName: skillDef?.name || null,
    skillDesc: skillDef?.desc || null,
    wage,
  };
}

export function dailyWages(staff = []) {
  return staff.reduce((s, e) => s + (e.wage || 0), 0);
}

/**
 * 员工队伍的整体加成。同岗位只取最强的那个（不叠技能），工资却是叠加的。
 */
export function staffEffects(staff = []) {
  const out = {
    chef: null, waiter: null, cleaner: null,
    cookBoost: 0,          // 烤制速度倍率加成
    burnRelief: 0,         // 过火掉分减免（0~0.5）
    autoFlip: false,
    autoPull: false,
    autoOrder: 6.5,        // 顾客点完单后多久自动记单（秒）
    patienceDrain: 1,      // 耐心消耗倍率
    tip: 0,                // 小费加成
    cleanSpeed: 0.35,      // 脏桌自愈速度倍率（没保洁很慢）
    cleanRep: 0,           // 每收一张桌加的声望
  };
  for (const e of staff) {
    if (!e || (e.role && !ROLES[e.role])) continue;
    const s = clamp(e.skill ?? 0.5, 0, 1);
    if (e.role === 'chef') {
      if (!out.chef || s > (out.chef.skill ?? 0)) out.chef = e;
      out.autoFlip = true;
      out.autoPull = true;
      out.cookBoost = Math.max(out.cookBoost, 0.1 + s * 0.25);
      if (e.skillId === 'quickHand') out.cookBoost += 0.18;
      if (e.skillId === 'steady') out.burnRelief = 0.5;
    } else if (e.role === 'waiter') {
      if (!out.waiter || s > (out.waiter.skill ?? 0)) out.waiter = e;
      out.autoOrder = Math.min(out.autoOrder, Math.max(1.2, 5.4 - s * 4.2));
      out.patienceDrain = Math.min(out.patienceDrain, Math.max(0.72, 1 - s * 0.22));
      out.tip = Math.max(out.tip, s * 0.16);
      if (e.skillId === 'goldenVoice') out.tip += 0.15;
      if (e.skillId === 'charm') out.patienceDrain = Math.min(out.patienceDrain, 0.76);
    } else if (e.role === 'cleaner') {
      if (!out.cleaner || s > (out.cleaner.skill ?? 0)) out.cleaner = e;
      out.cleanSpeed = Math.max(out.cleanSpeed, 1 + s * 3);
      out.cleanRep = Math.max(out.cleanRep, s);
      if (e.skillId === 'swift') out.cleanSpeed += 2;
      if (e.skillId === 'neat') out.cleanRep = Math.max(out.cleanRep, 1);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ 财务 */

/** 每天的房租：越往后店面越大，但涨幅远低于营收 */
export function rentOf(day = 1) {
  return 12 + Math.max(0, day - 1) * 3;
}

/**
 * 一天的成本汇总。purchases 是当天采购真正付出去的钱，
 * consumed 只是「用掉了多少货」的备忘，不重复计入现金。
 */
export function dayCosts({
  revenue = 0, purchases = 0, wages = 0, rent = 0, emergency = 0, waste = 0, hiring = 0, bonus = 0,
} = {}) {
  const out = Math.round(purchases + wages + rent + emergency + hiring);
  return {
    revenue: Math.round(revenue),
    purchases: Math.round(purchases),
    wages: Math.round(wages),
    rent: Math.round(rent),
    emergency: Math.round(emergency),
    hiring: Math.round(hiring),
    waste: Math.round(waste),
    /** 每日目标奖金：算收入，不是营业流水，所以单列一行 */
    bonus: Math.round(bonus),
    out,
    net: Math.round(revenue) + Math.round(bonus) - out,
  };
}

/** 采购清单的总价 */
export function cartTotal(cart = {}) {
  let sum = 0;
  for (const [id, qty] of Object.entries(cart)) {
    sum += (INGREDIENTS[id]?.price || 0) * Math.max(0, Math.round(qty));
  }
  return Math.round(sum * 10) / 10;
}

/** 一单要消耗的食材（recipe 里的层 + 薯条 + 饮料） */
export function orderIngredients(order) {
  const items = { bun: 1 };
  for (const t of (order?.recipe || []).slice(1, -1)) {
    const id = ingredientOfLayer(t);
    if (id) items[id] = (items[id] || 0) + 1;
  }
  if (order?.fries) items.potato = (items.potato || 0) + 1;
  if (order?.drink) items[order.drink] = (items[order.drink] || 0) + 1;
  return items;
}
