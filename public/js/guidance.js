import { LAYERS, makeOrderSeries } from './shared/recipes.js';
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
  const {recipe:layers, prep, next:i, wrong, missing:gap, staged} = game.plan;
  const next = layers[i];
  const grill = game.grill;
  const basket = game.fryers.find(b => b?.orderId === o.id);
  if (game.press && game.pressing(game.press.i)) {
    const idx = game.press.i, patty = grill[idx];
    if (patty) {
      const v = patty.flipped ? patty.b : patty.a;
      const verb = patty.flipped ? '起锅' : '翻面';
      return action('grill', v < .82 ? '正在压煎' : '松手' + verb + '！',
        v < .82 ? '看到绿色就松手' : '现在松开，别错过火候', idx);
    }
  }
  const hot = grill.findIndex(p => p && (p.flipped ? p.b : p.a) >= .82 &&
    (!p.flipped || game.tray.length < 4 || Math.max(p.a,p.b) >= 1.6 && !game.effect.burnRelief));
  if (hot >= 0) {
    const p = grill[hot];
    if (p.flipped && Math.max(p.a,p.b) >= 1.6 && !game.effect.burnRelief)
      return action('grill','清理烤位 ' + (hot+1),'肉饼烤糊了，点一下腾出烤位',hot);
    return action('grill', (p.flipped ? '起锅' : '翻面') + ' · 烤位 ' + (hot+1),
      p.flipped ? '点一下起锅，或直接拖到汉堡上' : '点一下翻面，按住能加速压煎', hot);
  }
  const ready = game.fryers.findIndex(b => b?.t >= .85);
  if (ready >= 0) return action('fry','薯条起锅 · #' + (game.fryers[ready].index+1),'点金黄的炸篮装盒',ready);
  if (wrong >= 0) return action('undo','撤销放错的配料',
    layers[wrong] ? '第 ' + (wrong+1) + ' 层应该是' + LAYERS[layers[wrong]].name : '小票上的配料已经齐了');
  const missing = o.pattyCount - game.stack.filter(l => l.type === 'patty').length;
  const free = grill.indexOf(null);
  if (missing > game.tray.length + grill.filter(Boolean).length && free !== -1)
    return action('grill',missing > 1 ? '双层堡 · 同时煎两片' : '放一片生肉饼','按住烤位加速，绿区松手翻面',free);
  if (next === 'patty' && game.tray.length) return action('tray', staged ? '补上牛肉饼' : '放上牛肉饼',
    staged ? '点熟饼，夹进预留的位置' : '点熟饼，也能拖到其他小票',0);
  if (o.fries && !o.friesDone && !basket) {
    const empty = game.fryers.indexOf(null);
    if (empty >= 0) return action('fry','炸一份薯条','点空炸篮，变金黄后再点一次',empty);
  }
  if (prep >= 0) {
    const type = layers[prep], sauce = ['sauce','truffle'].includes(type);
    const reserve = gap >= 0 && gap < prep;
    return action('shelf:' + type, (reserve ? '先铺' : sauce ? '挤上' : '放上') + LAYERS[type].name,
      reserve ? '肉饼位已预留，烤好再夹入' : sauce ? '按住酱瓶，从面包一侧抹到另一侧' : '拖到面包正中，或轻点添加');
  }
  if (next === 'patty') {
    const slot = grill.findIndex(Boolean);
    if (slot < 0) return action('grill','烤一片肉饼','点空烤位放入生肉饼',0);
    return action('wait',grill[slot].flipped ? '正在烤第二面' : '正在烤第一面',
      grill[slot].flipped ? '按住加速，绿区松手起锅' : '按住加速，绿区松手翻面');
  }
  if (o.fries && !o.friesDone) return action('wait','等待薯条变金黄','到绿色区域时点炸篮起锅');
  if (o.drink && !game.drinkReady(o)) {
    const name = DRINKS[o.drink].name;
    const machine = game.drinks[o.drink];
    if (machine && machine.orderId !== o.id) {
      const idx = game.queue.findIndex(other => other.id === machine.orderId);
      if (idx >= 0) return action('ticket','先送 #' + (game.queue[idx].index+1) + ' 的饮料','同一台水吧一次只能接一杯',idx);
    }
    return game.drinks[o.drink]?.orderId === o.id
      ? action('wait','正在接' + name,'杯子满了就能出餐')
      : action('drink','接一杯' + name,'点击水吧里的' + name);
  }
  return action('serve','可以出餐了','端到前厅，点 ' + o.customer.name + ' 交付');
}
