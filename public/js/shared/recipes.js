/**
 * 配方与订单生成（前后端共享，保证联机双方拿到完全一致的订单）
 * 纯函数 + 可注入随机源，便于服务端用种子复现。
 */
import { DRINKS, DRINK_IDS } from './business.js';

export const PATTY = 'patty';

export const LAYERS = {
  bun_bottom: { name: '下层堡', color: '#e8b268', patty: false },
  bun_top: { name: '上层堡', color: '#efbd72', patty: false },
  patty: { name: '牛肉饼', color: '#8b4a2f', patty: true },
  cheese: { name: '芝士', color: '#ffcf4d', patty: false },
  lettuce: { name: '生菜', color: '#7ec35a', patty: false },
  tomato: { name: '番茄', color: '#e0503f', patty: false },
  onion: { name: '洋葱圈', color: '#c9a1d8', patty: false },
  pickle: { name: '酸黄瓜', color: '#9cc65a', patty: false },
  bacon: { name: '培根', color: '#c9603f', patty: false },
  sauce: { name: '秘制酱', color: '#f0873a', patty: false },
  // ---- 后续解锁 ----
  mushroom: { name: '煎蘑菇', color: '#c9ab86', patty: false, unlockDay: 2 },
  jalapeno: { name: '墨西哥椒', color: '#4fa83f', patty: false, unlockDay: 3 },
  pineapple: { name: '菠萝圈', color: '#f2d14a', patty: false, unlockDay: 4 },
  egg: { name: '太阳蛋', color: '#f7f0d8', patty: false, unlockDay: 5 },
  truffle: { name: '松露酱', color: '#6a5a45', patty: false, unlockDay: 6 },
};

/** 右侧货架上可点击的配料（顺序即 UI 顺序） */
export const SHELF = ['cheese', 'lettuce', 'tomato', 'onion', 'pickle', 'bacon', 'sauce'];

/** 按顺序解锁的新食材 */
export const UNLOCK_ORDER = ['mushroom', 'jalapeno', 'pineapple', 'egg', 'truffle'];

/** 到第 day 天时可用的配料清单 */
export function unlockedShelf(day = 1) {
  const extra = UNLOCK_ORDER.filter((t) => (LAYERS[t]?.unlockDay ?? 99) <= day);
  return [...SHELF, ...extra];
}

/**
 * 顾客类型：决定耐心、小费、单价与外观细节。
 * fromDay 到了才可能出现，给玩家"店里客人变花样"的成长感。
 */
export const CUSTOMER_TYPES = [
  { id: 'student', name: '学生党', tag: '🎒', fromDay: 1, patience: 0.88, tip: 0.9, price: 0.92, colors: ['#4a86c9', '#57a773', '#e0a13c'] },
  { id: 'worker', name: '上班族', tag: '💼', fromDay: 1, patience: 1.0, tip: 1.0, price: 1.0, colors: ['#8b6bb1', '#4fb0b8', '#e2604a'] },
  { id: 'regular', name: '老主顾', tag: '🧓', fromDay: 2, patience: 1.32, tip: 1.18, price: 1.06, colors: ['#57a773', '#a8703c', '#7c8fa8'] },
  { id: 'critic', name: '美食评论家', tag: '📝', fromDay: 3, patience: 1.45, tip: 1.85, price: 1.4, strict: true, colors: ['#2b2f36', '#4a3a52'] },
  { id: 'foodie', name: '美食博主', tag: '📸', fromDay: 4, patience: 0.8, tip: 1.55, price: 1.22, colors: ['#e2604a', '#e05a8a', '#f0862f'] },
  /**
   * 探店网红：镜头对着你，耐心极短、要求极高，但给的钱和流量也是最高档的。
   * 做砸了会挂差评（见 Game.evaluateInfluencer），是这一版最刺激的变数。
   */
  {
    id: 'influencer', name: '探店网红', tag: '📹', fromDay: 2, patience: 0.62,
    tip: 2.1, price: 1.6, strict: true, mustDineIn: true,
    colors: ['#e05a8a', '#8b6bb1', '#f0862f'],
  },
];

export function unlockedCustomerTypes(day = 1) {
  return CUSTOMER_TYPES.filter((t) => t.fromDay <= day);
}


const CUSTOMER_NAMES = [
  '小圆', '阿乐', '陈师傅', 'Nina', '大熊', '阿岚', '豆豆', '老张',
  'Kiki', '小满', '阿哲', '糖糖', '老王', 'Yuki', '小七', '阿海',
];

const SKIN = ['#f5c9a6', '#e8b18c', '#c98b63', '#9a6440', '#f7d7bd'];
const HAIR = ['#2b1c17', '#4a342b', '#7a4a2a', '#1d1d22', '#a8703c', '#d9c7a1'];
const SHIRT = ['#e2604a', '#4a86c9', '#57a773', '#8b6bb1', '#e0a13c', '#4fb0b8'];

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];

/** mulberry32：小而稳的可复现 PRNG */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeCustomer(rng, day = 1) {
  // 网红是「事件」而不是常规客群：先按普通客群挑，再按概率替换，避免每天都来
  const normal = unlockedCustomerTypes(day).filter((t) => t.id !== 'influencer');
  const type = normal[Math.floor(rng() * normal.length) % normal.length];
  const influencer = day >= 2 && rng() < 0.16 ? CUSTOMER_TYPES.find((t) => t.id === 'influencer') : null;
  const finalType = influencer || type;
  return {
    name: pick(rng, CUSTOMER_NAMES),
    skin: pick(rng, SKIN),
    hair: pick(rng, HAIR),
    shirt: pick(rng, finalType.colors) || pick(rng, SHIRT),
    hairstyle: Math.floor(rng() * 4),
    face: Math.floor(rng() * 3),
    kind: finalType.id,
    kindName: finalType.name,
    tag: finalType.tag,
    patience: finalType.patience,
    tip: finalType.tip,
    price: finalType.price,
    strict: !!finalType.strict,
    mustDineIn: !!finalType.mustDineIn,
  };
}

/**
 * 外带概率：按顾客类型不同。
 * 上班族最常打包（赶时间），评论家几乎一定要堂食（要坐下来品）。
 */
export const TAKEOUT_RATE = {
  student: 0.28,
  worker: 0.46,
  regular: 0.12,
  critic: 0.03,
  foodie: 0.2,
};

/**
 * 生成一张订单。
 * 配方规则：面包底 →（酱）→ 肉饼 + 贴肉饼的芝士 → 蔬菜/配料 → 面包顶
 *
 * 这一版起：薯条不再是每单必点（order.fries），饮料是可选的加项（order.drink），
 * 两者都只有「点了才要做」——所以 ticket / 出餐检查 / 评分权重都要跟着看这两个字段。
 */
export function makeOrder(rng, {
  index = 0, day = 1, unlocks = null, allowFries = true, drinks = DRINK_IDS,
} = {}) {
  const pattyCount = day <= 1 ? 1 : rng() < 0.55 ? 1 : 2;
  const pool = [...(unlocks || unlockedShelf(day))];
  const maxToppings = Math.min(6, 2 + Math.floor(day / 2));
  const wanted = Math.max(1, Math.min(maxToppings, 1 + Math.floor(rng() * (maxToppings + 1))));

  const toppings = [];
  while (toppings.length < wanted && pool.length) {
    const idx = Math.floor(rng() * pool.length);
    toppings.push(pool.splice(idx, 1)[0]);
  }

  const middle = [];
  if (toppings.includes('sauce')) {
    middle.push('sauce');
    toppings.splice(toppings.indexOf('sauce'), 1);
  }
  if (toppings.includes('truffle')) {
    middle.unshift('truffle');
    toppings.splice(toppings.indexOf('truffle'), 1);
  }
  if (toppings.includes('cheese')) {
    middle.push(...Array.from({ length: pattyCount }, () => PATTY), 'cheese');
    toppings.splice(toppings.indexOf('cheese'), 1);
  } else {
    middle.push(...Array.from({ length: pattyCount }, () => PATTY));
  }
  // 剩余配料按随机顺序铺在肉饼上面
  for (let i = toppings.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [toppings[i], toppings[j]] = [toppings[j], toppings[i]];
  }
  /**
   * 数量需求：一张单可能要「酸黄瓜 ×2」「洋葱 ×3」。
   * 配菜台按格子供料，格子上会显示还差几片，所以这里必须真的产出重复层。
   */
  const MULTI_OK = ['pickle', 'onion', 'lettuce', 'tomato', 'jalapeno', 'bacon'];
  const countable = toppings.filter((t) => MULTI_OK.includes(t));
  let multiType = null;
  let multiCount = 1;
  if (countable.length && rng() < (day >= 3 ? 0.6 : 0.32)) {
    multiType = countable[Math.floor(rng() * countable.length) % countable.length];
    multiCount = day >= 4 && rng() < 0.4 ? 3 : 2;
  }
  for (const t of toppings) {
    middle.push(t);
    if (t === multiType) {
      for (let k = 1; k < multiCount; k += 1) middle.push(t);
    }
  }
  if (toppings.length && rng() < 0.35) middle.push('sauce');

  const recipe = ['bun_bottom', ...middle, 'bun_top'];
  const customer = makeCustomer(rng, day);
  // 薯条/饮料：约六成单配薯条、四成单配饮料；店里没货时由调用方关掉这两个选项
  const fries = allowFries ? rng() < 0.62 : false;
  const drink = drinks?.length && rng() < 0.45
    ? drinks[Math.floor(rng() * drinks.length) % drinks.length]
    : null;
  // 外带：不用等座位，但通常催得更紧、单价略高（省了餐具与服务）
  const takeaway = !customer.mustDineIn && rng() < (TAKEOUT_RATE[customer.kind] ?? 0.15);
  /**
   * 耐心：一单的完整工序是「烤两片饼（约 13s）+ 炸薯条（约 9s）+ 装配 + 端过去」，
   * 同时手上还有 2~3 张单，所以 38s 那种老数值根本不够用（玩家会一直被抢单）。
   * 现在按「一天最少 1 分钟、随天数略降」给，够从容做完一轮再去接下一单。
   */
  const patience = Math.round(
    (Math.max(64000, 104000 - (day - 1) * 4000) + rng() * 8000)
    * customer.patience * (takeaway ? 0.9 : 1)
  );

  return {
    id: `o${index}-${Math.floor(rng() * 1e6).toString(36)}`,
    index,
    recipe,
    pattyCount,
    customer,
    patience,
    takeaway,
    fries,
    drink,
    reward: Math.round((10 + middle.length * 3) * customer.price * (takeaway ? 1.12 : 1)
      + (drink ? DRINKS[drink].price : 0) * 0.55),
  };
}

/** 一局 / 一场对战的订单序列 */
export function makeOrderSeries(seed, count, {
  day = 1, startIndex = 0, unlocks = null, allowFries = true, drinks = DRINK_IDS,
} = {}) {
  const rng = mulberry32(seed);
  const series = [];
  for (let i = 0; i < count; i += 1) {
    const order = makeOrder(rng, { index: startIndex + i, day, unlocks, allowFries, drinks });
    // 相邻两单不出现同一位顾客，避免视觉上重复
    const prev = series[i - 1]?.customer.name;
    if (prev && order.customer.name === prev) {
      order.customer.name = CUSTOMER_NAMES[(CUSTOMER_NAMES.indexOf(prev) + 3) % CUSTOMER_NAMES.length];
    }
    series.push(order);
  }
  return series;
}

/** 只比较"配料序列"，忽略面包 */
export function stackOf(recipe) {
  return recipe.slice(1, -1);
}

export function lcsLength(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
}
