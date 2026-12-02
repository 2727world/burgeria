/**
 * 配方与订单生成（前后端共享，保证联机双方拿到完全一致的订单）
 * 纯函数 + 可注入随机源，便于服务端用种子复现。
 */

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
};

/** 右侧货架上可点击的配料（顺序即 UI 顺序） */
export const SHELF = ['cheese', 'lettuce', 'tomato', 'onion', 'pickle', 'bacon', 'sauce'];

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

function makeCustomer(rng) {
  return {
    name: pick(rng, CUSTOMER_NAMES),
    skin: pick(rng, SKIN),
    hair: pick(rng, HAIR),
    shirt: pick(rng, SHIRT),
    hairstyle: Math.floor(rng() * 4),
    face: Math.floor(rng() * 3),
  };
}

/**
 * 生成一张订单。
 * 配方规则：面包底 →（酱）→ 肉饼 + 贴肉饼的芝士 → 蔬菜/配料 → 面包顶
 */
export function makeOrder(rng, { index = 0, day = 1 } = {}) {
  const pattyCount = day <= 1 ? 1 : rng() < 0.55 ? 1 : 2;
  const pool = [...SHELF];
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
  middle.push(...toppings);
  if (toppings.length && rng() < 0.35) middle.push('sauce');

  const recipe = ['bun_bottom', ...middle, 'bun_top'];
  const patience = Math.max(38000, 72000 - (day - 1) * 3200) + Math.round(rng() * 6000);

  return {
    id: `o${index}-${Math.floor(rng() * 1e6).toString(36)}`,
    index,
    recipe,
    pattyCount,
    customer: makeCustomer(rng),
    patience,
    reward: 10 + middle.length * 3,
  };
}

/** 一局 / 一场对战的订单序列 */
export function makeOrderSeries(seed, count, { day = 1, startIndex = 0 } = {}) {
  const rng = mulberry32(seed);
  const series = [];
  for (let i = 0; i < count; i += 1) {
    const order = makeOrder(rng, { index: startIndex + i, day });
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
