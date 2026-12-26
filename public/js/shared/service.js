/** Shared, renderer-independent rules of a shift. All times are simulation seconds. */
import { DRINKS } from './business.js';
import { makeOrderSeries, stackOf } from './recipes.js';

export const GREEN = .82;
export const OVER = 1.03;
export const PRESS_DELAY = .16;
export const HOT_WINDOW = 8;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/**
 * Let the cook build the cold layers while the meat is still on the grill.
 * A patty can be missing between two placed layers. No other holes are legal.
 * slots[i] and the paper recipe always share indices, including double burgers.
 */
export function planBurger(order, stack = []) {
  const recipe = order ? stackOf(order.recipe) : [];
  const slots = Array(recipe.length).fill(null);
  let cursor = 0, insertedAt = -1, missing = -1, wrong = -1, filled = 0;
  for (let i = 0; i < recipe.length; ++i) {
    const layer = stack[cursor];
    if (recipe[i] === 'patty' && layer?.type !== 'patty') {
      if (missing < 0) { missing = i; insertedAt = cursor; }
      continue;
    }
    if (!layer) continue;
    slots[i] = layer;
    if (layer.type !== recipe[i]) { wrong = i; break; }
    cursor++; filled++;
  }
  if (wrong < 0 && cursor < stack.length) wrong = recipe.length;
  const next = slots.indexOf(null);
  const prep = recipe.findIndex((v, i) => v !== 'patty' && !slots[i]);
  const complete = !!order && wrong < 0 && next === -1;
  return { recipe, slots, missing, insertedAt, next, prep, filled, wrong, complete,
    canAddPatty: wrong < 0 && missing >= 0 && next === missing,
    staged: missing >= 0 && insertedAt < filled && wrong < 0 };
}

/**
 * The spatula speeds up the raw part only. Split at the green band so a frame
 * arriving late never skips it. At least .58 s to react, even with upgrades.
 */
export function sear(progress, dt, rate, pressing, hot) {
  if (dt <= 0) return progress;
  if (hot && progress >= .94) return progress;
  const quick = rate * (pressing ? 3.8 : 1) * (hot ? 2.25 : 1);
  const toGreen = Math.max(0, GREEN - progress) / quick;
  const raw = Math.min(dt, toGreen);
  const finish = pressing ? Math.min(.36, rate * 1.9) : rate;
  return Math.min(hot ? .94 : 1.8, progress + raw * quick + (dt - raw) * finish);
}

/** Heat starts with the earliest *cooked* item, even if it spent time on the tray. */
export function servingHeat(order, stack, clock, lamp = false) {
  const window = HOT_WINDOW + (lamp ? 4 : 0);
  let started = Infinity;
  for (const layer of stack || []) {
    if (layer.type === 'patty' && Number.isFinite(layer.cookedAt)) started = Math.min(started, layer.cookedAt);
  }
  if (Number.isFinite(order?.friesDone?.cookedAt)) started = Math.min(started, order.friesDone.cookedAt);
  const active = started !== Infinity;
  const age = active ? Math.max(0, clock - started) : 0;
  return { active, window, age, left: Math.max(0, window - age),
    freshness: active ? clamp(1 - (age - window) / 9, 0, 1) : 1 };
}

// Only later, non-gold tickets lean on the returning customer's existing
// personality. Players can still serve the same recipe in any order.
export const WISHES = {
  express: {label:'赶时间', ask:'赶时间，先帮我打包吧', happy:'正好赶上车！', missed:'下次快一点吧'},
  plate: {label:'摆得齐', ask:'想拍张照，帮我叠整齐点', happy:'摆盘真漂亮！', missed:'配料再对齐点'},
  sear: {label:'讲火候', ask:'肉饼要两面都煎香', happy:'两面都煎得好！', missed:'再留意下火候'},
  warm: {label:'趁热吃', ask:'刚出锅就叫我哦', happy:'就爱这股热乎劲！', missed:'下次趁热给我'},
};

export function preference(order,day) {
  if(day<=1 || order.index%3===1) return null;
  const {kind}=order.customer;
  if(kind==='critic'||kind==='influencer') return 'plate';
  if(order.takeaway) return 'express';
  if(kind==='foodie') return 'sear';
  if(kind==='regular') return 'warm';
  return null;
}

export function waitGrade(order) {
  const seconds = Math.max(0,(order.maxPatience-order.patienceLeft)/1000);
  const budget = 9 + 3*(order.pattyCount-1) + (order.fries?3:0) + (order.drink?1.5:0);
  const rush=order.wish==='express';
  return clamp(1-(seconds-(rush?budget-2:budget))/(rush?12:22),0,1);
}

export function platingGrade(align,order) {
  // Tapping remains a reliable 95% placement. A deliberate centered drop
  // distinguishes a perfect build, especially for guests taking pictures.
  const precise=order.wish==='plate';
  return 1-clamp((1-align)*(precise?2.1:.72),0,precise?.34:.15);
}

/** Reward coordinated service. Speed stops costing points inside a realistic
 * preparation time, but parking several burgers on the pass costs freshness. */
export function serviceGrade(order, heat, patienceRatio) {
  if (!heat.active) return patienceRatio;
  const wait=waitGrade(order);
  const weight=order.wish==='express'?.77:order.wish==='warm'?.18:.42;
  return weight*wait + (1-weight)*heat.freshness;
}

export function freshTip(heat, score, exact, streak) {
  return heat.active && heat.left > 0 && exact && score >= 85
    ? 4 + Math.min(4, Math.max(0, streak - 1)) * 2 : 0;
}

/** The first shift teaches one thing at a time. Later days alternate a
 * substantial meal with a quick ticket and draw recipes from the day's stock. */
export function serviceOrders(seed, count, options) {
  const orders = makeOrderSeries(seed, count, options);
  const { day, unlocks, allowFries, drinks } = options;
  const openers = [
    ['patty', 'cheese', 'lettuce'],
    ['sauce', 'patty', 'bacon', 'tomato'],
    ['patty', 'pickle', 'onion'],
    ['patty', 'cheese', 'patty', 'lettuce', 'tomato'],
  ];
  for (const o of orders) {
    const i = o.index;
    const simple = i % 3 === 2;
    let layers = stackOf(o.recipe);
    if (day === 1 && openers[i]) {
      layers = openers[i];
      o.fries = !!allowFries && (i === 1 || i === 3);
      o.drink = i >= 2 && drinks.length ? drinks[(i - 2) % drinks.length] : null;
      o.takeaway = i === 2;
    } else if (simple && !o.customer.mustDineIn) {
      layers = ['patty', ...layers.filter(t => t !== 'patty').slice(-2)];
      o.takeaway = true;
      o.fries = false;
    } else if (i % 3 === 1 && allowFries) {
      o.fries = true;
    }
    // The generic recipe generator can append extra sauce even when sold out.
    layers = layers.filter(t => t === 'patty' || unlocks.includes(t));
    o.recipe = ['bun_bottom', ...layers, 'bun_top'];
    o.wish = preference(o,day);
    o.pattyCount = layers.filter(t => t === 'patty').length;
    o.reward = Math.round((10 + layers.length * 3) * o.customer.price * (o.takeaway ? 1.12 : 1)
      + (o.drink ? DRINKS[o.drink].price : 0) * .55 + (o.fries ? 3 : 0));
    const base = Math.max(33, 53 - 2.5 * (day - 1)) + Math.max(0, layers.length - 3) * 2;
    o.patience = 1000 * Math.round(Math.max(25, base * o.customer.patience * (o.takeaway ? .87 : 1)));
  }
  return orders;
}

/** Stagger pairs, then leave a breather. The queue still enforces a hard cap. */
export function gapAfter(index, day, hype) {
  const gap = [8.5, 4.5, 11][index % 3] - Math.min(3.5, (day - 1) * .55);
  return clamp(gap * (1 - hype * .24), 3, 14);
}
