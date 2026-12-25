import { LAYERS, makeOrderSeries, stackOf } from './shared/recipes.js';
import { DRINKS } from './shared/business.js';

export const LESSONS = [
  { title: '招牌芝士堡', skill: '翻面和装配', detail: '烤台到完美区会保温，放心练习翻面。',
    layers: ['patty', 'cheese', 'lettuce'], fries: false, drink: null },
  { title: '脆薯培根堡', skill: '挤酱和炸薯条', detail: '抹匀秘制酱，肉饼翻面后就能下薯条。',
    layers: ['sauce', 'patty', 'bacon', 'tomato'], fries: true, drink: null },
  { title: '海湾双层套餐', skill: '多工位配合', detail: '两片肉饼可以同时煎。最后再接可乐，避免溢杯。',
    layers: ['patty', 'cheese', 'patty', 'pickle', 'egg'], fries: true, drink: 'cola' },
];

export function trainingOrder(index) {
  const lesson = LESSONS[index];
  const [base] = makeOrderSeries(1051 + index * 13, 1);
  return {
    ...base,
    recipe: ['bun_bottom', ...lesson.layers, 'bun_top'],
    pattyCount: lesson.layers.filter(type => type === 'patty').length,
    takeaway: false, fries: lesson.fries, drink: lesson.drink,
  };
}

/** The next manual action, shared by desktop highlights and the phone controls.
 * Urgent timing windows take precedence over a recipe step. No auto-playing. */
export function guide(game) {
  const o = game.activeOrder;
  const action = (id, label, hint, index = null) => ({ id, label, hint, index });
  if (!o) return action('view','等待顾客下单','客人会在柜台或外带窗口点单');
  const layers = stackOf(o.recipe);
  const i = game.firstMismatch();
  const next = layers[i];
  const grill = game.grill;
  const basket = game.fryers.find(b => b?.orderId === o.id);
  const hot = grill.findIndex(p => p && (p.flipped ? p.b : p.a) >= .82);
  if (hot >= 0) {
    const p = grill[hot];
    return action('grill', (p.flipped ? '起锅' : '翻面') + ' · 烤位 ' + (hot+1),
      p.flipped ? '点肉饼，取到保温盘' : '点肉饼，接着烤另一面', hot);
  }
  if (basket?.t >= .85) return action('fry','薯条起锅','点金黄的炸篮装盒',game.fryers.indexOf(basket));
  if (i < game.stack.length) return action('undo','撤销放错的配料',
    next ? '第 ' + (i+1) + ' 层应该是' + LAYERS[next].name : '小票上的配料已经齐了');
  const missing = o.pattyCount - game.stack.filter(l => l.type === 'patty').length;
  const free = grill.indexOf(null);
  if (missing > game.tray.length + grill.filter(Boolean).length && free !== -1)
    return action('grill','放一片生肉饼','点空烤位，或按 R 下肉饼',free);
  if (next === 'patty' && game.tray.length) return action('tray', '放上牛肉饼','点保温盘里的熟肉饼',0);
  if (next && next !== 'patty') {
    const sauce = next === 'sauce' || next === 'truffle';
    return action('shelf:' + next, (sauce ? '挤上' : '放上') + LAYERS[next].name,
      sauce ? '按住酱瓶，从面包一侧抹到另一侧' : '从配料台拖到面包正中，或轻点添加');
  }
  if (o.fries && !o.friesDone && !basket) {
    const empty = game.fryers.indexOf(null);
    if (empty >= 0) return action('fry','炸一份薯条','点空炸篮，变金黄后再点一次',empty);
  }
  if (next === 'patty') {
    const slot = grill.findIndex(Boolean);
    if (slot < 0) return action('grill','烤一片肉饼','点空烤位放入生肉饼',0);
    return action('wait',grill[slot].flipped ? '正在烤第二面' : '正在烤第一面',
      grill[slot].flipped ? '等指针到绿色区域，再点肉饼起锅' : '等指针到绿色区域，再点肉饼翻面');
  }
  if (o.fries && !o.friesDone) return action('wait','等待薯条变金黄','到绿色区域时点炸篮起锅');
  if (o.drink && !game.drinkReady(o)) {
    const name = DRINKS[o.drink].name;
    return game.drinks[o.drink]?.orderId === o.id
      ? action('wait','正在接' + name,'杯子满了就能出餐')
      : action('drink','接一杯' + name,'点击水吧里的' + name);
  }
  return action('serve','可以出餐了','端到前厅，点 ' + o.customer.name + ' 交付');
}
