/**
 * 游戏核心：订单队列 / 烤制 / 装配 / 评分 / 天数循环 / 对战模式
 * 坐标系统一为 1280×760 的逻辑分辨率。
 */
import { HOT_SECONDS, PRIORITY_BONUS, newFlame, cookHeat, prioritySeconds, priorityTip } from './shared/flame.js';
import { WISHES, waitGrade, platingGrade, serviceOrders, gapAfter, planBurger, servingHeat, freshTip, serviceGrade, sear, GREEN, OVER, PRESS_DELAY } from './shared/service.js';
import { stackOf, lcsLength, SHELF, unlockedShelf, mulberry32 } from './shared/recipes.js';
import {
  INGREDIENTS, DRINKS, DRINK_IDS, starterStock, infiniteStock, stockOf, freshnessOf,
  takeStock, ageInventory, inventoryValue, orderIngredients, staffEffects as computeStaff,
  dailyWages, dayCosts, rentOf, addStock,
} from './shared/business.js';
import { dayXp, gainXp, levelPerks, serveXp, titleOf, xpNeed } from './shared/progress.js';
import { makeDayGoals, checkGoals, goalStats, goalPayout, assessBusiness, warnLevel } from './shared/goals.js';
import { PALETTE, roundRect, text, drawIcon } from './art.js';
import { drawHeader, drawTickets, drawCounterBase, box, label, colors } from './counter.js';
import { drawPortrait, portraitZone } from './portrait.js';
import { feedback } from './feedback.js';
import { drawKitchen } from './kitchen.js';
import { guide, LESSONS, trainingOrder } from './guidance.js';
import { Restaurant } from './restaurant.js';
import { DECOR_BY_ID, decorEffects, setProgress } from './decor.js';
// Defer three.js, its loader and model data until a landscape player asks for them.
let sceneModule;

export const VIEW = { W: 1280, H: 760 };

const L = {
  hud: { x: 0, y: 0, w: VIEW.W, h: 64 },
  // 左栏：上面是小票，中间炸台，最下面是新加的「水吧」（饮料）
  tickets: { x: 18, y: 78, w: 296, h: 400 },
  fry: { x: 18, y: 486, w: 296, h: 128 },
  drink: { x: 18, y: 622, w: 296, h: 120 },
  grill: { x: 330, y: 78, w: 572, h: 258 },
  tray: { x: 330, y: 346, w: 572, h: 80 },
  assembly: { x: 330, y: 440, w: 572, h: 302 },
  side: { x: 916, y: 78, w: 346, h: 664 },
  plate: { x: 346, y: 108, w: 540, h: 214 },
  board: { x: 348, y: 476, w: 536, h: 246 },
  serveBtn: { x: 932, y: 664, w: 314, h: 62 },
};

const COOK_TIME = 6.4;        // 单面烤熟所需秒数
const FRY_TIME = 8.8;         // 薯条炸到「刚好」所需秒数
const DRINK_TIME = 2.6;       // 一杯饮料注满所需秒数
const DRINK_OVERFLOW = 4.2;   // 超过这个时间就溢出来（品质下降）
const EMERGENCY_FEE = 5;      // 缺货时的加急调货费（每份）
const MAX_STACK = 12;
/** 需要用「挤」的配料：拿起来按住拖过面包，覆盖度决定品质 */
const SPREAD_TYPES = ['sauce', 'truffle'];
const MAX_QUEUE = 3;
const GRILL_SLOTS = 4;
const FRY_SLOTS = 2;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** 先探一下 WebGL2，别让 three.js 自己抛错刷一屏 console */
let glProbe;
function canUseWebGL2() {
  if (glProbe !== undefined) return glProbe;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    glProbe = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    glProbe = false;
  }
  return glProbe;
}

/** 单面熟度 → 0~1 质量 */
function sideQuality(p) {
  if (p < 0.5) return (p / 0.5) * 0.4;
  if (p < 0.78) return 0.4 + ((p - 0.5) / 0.28) * 0.56;
  if (p <= 1.03) return 1;
  return Math.max(0, 1 - (p - 1.03) * 2.6);
}

/** 薯条熟度 t：1 = 刚好；和肉饼一样给一段「完美」宽容区 */
function friesQuality(t) {
  if (t <= 0) return 0;
  if (t < 0.5) return (t / 0.5) * 0.55;          // 还没熟透
  if (t < 0.85) return 0.55 + ((t - 0.5) / 0.35) * 0.45;
  if (t <= 1.08) return 1;
  return Math.max(0, 1 - (t - 1.08) * 1.5);        // 越炸越黑
}

export class Game {
  constructor({ audio, onDayEnd, onServe, onFinish, onQuit, onToast, onManage, onBankrupt } = {}) {
    this.audio = audio;
    this.onDayEnd = onDayEnd || (() => {});
    this.onServe = onServe || (() => {});
    this.onFinish = onFinish || (() => {});
    this.onQuit = onQuit || (() => {});
    this.onToast = onToast || (() => {});
    this.onManage = onManage || (() => {});
    this.onBankrupt = onBankrupt || (() => {});

    this.reset();
    this.hits = [];
    this.pointer = { x: -1, y: -1, down: false };
    this.quality = 1;
    this.time = 0;
    this.restaurant = new Restaurant(this);
    this.fx = { heat: 0.3, chroma: 0.02, shake: 0, flash: 0, flashColor: [1, 0.8, 0.5], mood: 0.5 };
  }

  reset() {
    this.mode = 'solo';
    this.lesson = null;
    this.hits = [];
    this.running = false;
    this.day = 1;
    this.money = 0;
    this.rep = 72;
    this.combo = 0;
    this.bestCombo = 0;
    this.flame = newFlame();
    this.press = null;
    this.turning = null;
    if (this.scene3d) {
      this.scene3d.station.spin=0;
      this.scene3d.yaw=0;
    }
    this.passClock = 0;
    this.freshCount = 0;
    this.freshMoney = 0;
    this.handoff = 0;
    this.receipt = null;
    this.actionFx = [];
    this.served = 0;
    this.lost = 0;
    this.scoreSum = 0;
    this.perfects = 0;
    this.target = 5;
    this.queue = [];
    this.pending = [];
    this.spawnDelay = 0.4;
    this.grill = Array.from({ length: GRILL_SLOTS }, () => null);
    this.fryers = Array.from({ length: FRY_SLOTS }, () => null);   // { orderId, t }
    this.tray = [];
    this.stacks = {};           // 每张单独立的装配进度 { orderId: [layer] }
    this.drinks = {};           // 水吧：{ cola: { fill, orderId, ready, spilled } }
    this._emptyStack = [];
    this.clearArm = 0;          // 「清空」二次确认的到期时间
    this.selected = 0;
    this.drag = null;           // 手上拿着的配料 { type, x, y, mode, coverage… }
    this.effects = [];
    this.particles = [];
    this.dayOver = false;
    this.startedAt = 0;
    this.elapsed = 0;
    this.upgrades = { fastGrill: false, warmLamp: false, secretSauce: false };
    this.duel = null;
    this.latency = 0;           // 联机 RTT（ms），由 net.js 心跳更新
    // Use the illustrated diner by default. Reuse the renderer across days.
    this.use3d = localStorage.getItem('burgeria.3d') === 'on';
    this.scene3d ??= null;
    this.spectators = 0;
    this.lastResult = null;
    this.hint = '';
    this.hintLife = 0;
    this.sizzleTimer = 0;
    this.pattySeq = 0;
    this.newOrderPulse = 0;
    this.room = '';
    this.paused = false;
    this.view = 'lobby';        // lobby 前厅 / kitchen 厨房
    this.serving = null;        // 端在手上、还没交给客人的单 { orderId }
    this.serveReturn = 0;       // 交付后回厨房的倒计时
    this.stat = { seq: 0, patty: 0, fries: 0, drink: 0, speed: 0, n: 0, baskets: 0, cups: 0 };
    this.decor = {};            // 已购家具 { id: true }
    this.reserved = 0;          // 已从 pending 取出、还没下单的顾客
    this.takeawayServed = 0;    // 打包带走的单数（不占座，翻台压力小）
    this.shelf = SHELF;         // 当前可用配料（随天数解锁）
    this.maxQueue = MAX_QUEUE;
    this.level = 1;             // 玩家等级（跨天保留）
    this.xp = 0;
    this.xpGainRun = 0;         // 本局拿到的经验
    this.xpFlash = 0;
    this.unlockNotice = '';
    // ---- 经营层 ----
    this.inv = starterStock(1);  // 食材库存（按批次存，带保质期）
    this.staff = [];            // 已录用员工
    this._eff = null;
    this._effAt = -1;
    this.hype = 0;              // 网红带来的流量：+1 爆红 / -1 差评，按天衰减
    this.influencer = null;     // 本单的网红事件 { orderId, verdict }
    this.influencerLog = [];    // 当天的网红结果
    this.dayRevenue = 0;        // 当天营业收入（出餐进账）
    this.spent = { purchases: 0, emergency: 0, wages: 0, rent: 0, waste: 0, hiring: 0 };
    this.consumed = {};         // 当天用掉的食材（备忘，不重复计费）
    this.lastFinance = null;
    // ---- 每日目标与倒闭判定 ----
    this.goals = [];            // 今日目标 [{ id, icon, name, target, done, actual }]
    this.goalPayout = null;     // 结算后的目标奖金 { cash, rep, hit, missed, allDone }
    this.goalFlash = 0;         // 达成瞬间的横幅倒计时
    this.bankrupt = null;       // 非空即已倒闭 { reason, title, detail }
  }

  /** 员工队伍加成（按帧缓存，员工最多几人，开销可忽略） */
  get effect() {
    if (!this._eff || this._effAt !== this.time) {
      this._eff = computeStaff(this.staff);
      this._effAt = this.time;
    }
    return this._eff;
  }

  /** 库存够不够、最早到期还剩几天 */
  stock(type) {
    return stockOf(this.inv, type);
  }

  freshDays(type) {
    return freshnessOf(this.inv, type);
  }

  /** 家具效果汇总（单件 + 套系） */
  get decorBonus() {
    return decorEffects(this.decor);
  }

  /** 等级带来的加成 */
  get perks() {
    return levelPerks(this.level);
  }

  /** 家具 + 等级的总加成 */
  get bonus() {
    const d = this.decorBonus;
    const p = this.perks;
    return {
      tip: d.tip + p.tip,
      patience: d.patience + p.patience,
      rep: d.rep,
      queue: d.queue + p.queue,
    };
  }

  get title() {
    return titleOf(this.level);
  }

  /**
   * 同时压在手上的单数：前两天只放 2 张（3 张一起上会让人手忙脚乱），
   * 之后 3 张，买了卡座沙发 / 升到对应等级再加。
   */
  get queueBase() {
    return this.day <= 2 ? 2 : MAX_QUEUE;
  }

  refreshQueueCap() {
    this.maxQueue = this.queueBase + this.bonus.queue;
    return this.maxQueue;
  }

  arrivalGap(index = 0) {
    return this.mode === 'duel' ? 7 : gapAfter(index, this.day, this.hype);
  }

  get xpTarget() {
    return xpNeed(this.level);
  }

  /** 加经验，处理连升；返回升级信息 */
  addXp(amount) {
    const res = gainXp({ level: this.level, xp: this.xp }, amount);
    this.level = res.level;
    this.xp = res.xp;
    this.xpGainRun += res.gained;
    if (res.levels.length) {
      this.xpFlash = 1;
      this.audio.perfect();
      this.popText(`升级！Lv.${this.level} ${titleOf(this.level)}`, VIEW.W / 2, 330, PALETTE.gold, 30, 2.2);
      this.fx.flash = 0.5;
      this.fx.flashColor = [1, 0.92, 0.6];
      this.refreshQueueCap();
    }
    return res;
  }

  /* ------------------------------------------------------------ 前厅 ↔ 厨房 */

  setView(v) {
    this.pointerCancel();
    this.serveReturn = 0;
    if (v === 'kitchen') {
      this.serving = null;
      this.handoff = 0;
    }
    this.view = v;
    this.audio.click();
    if (this.restaurant) this.restaurant.shopOpen = false;
  }

  /** 前厅要人：还能不能再进一位顾客 */
  reserveCustomer() {
    if (!this.pending.length) return null;
    const cap = this.served + this.lost + this.queue.length + this.reserved;
    if (cap >= this.target) return null;
    // 堂食与外卖各有各的容量
    const takeoutRoom = this.restaurant?.takeoutCapacity ?? 0;
    if (this.queue.length >= this.maxQueue + takeoutRoom) return null;
    const order = this.pending.shift();
    this.reserved += 1;
    return order;
  }

  /** 顾客走到点单台，正式下单 */
  placeOrder(customerId) {
    const w = this.restaurant.byId(customerId);
    if (!w || !w.reserved) return null;
    const takeaway = (w.kind || 'dine') === 'takeaway';
    // 两条队伍分别限流
    const cap = takeaway
      ? this.restaurant.takeoutCapacity
      : this.restaurant.capacity;
    const sameKind = this.queue.filter((o) => !!o.takeaway === takeaway).length;
    if (sameKind >= cap) return null;
    const base = w.reserved;
    const lamp = 1 + (this.upgrades.warmLamp ? 0.35 : 0) + this.bonus.patience;
    const order = {
      ...base,
      customerId,
      patience: base.patience * lamp,
      patienceLeft: base.patience * lamp,
      maxPatience: base.patience * lamp,
      state: 'waiting',
      bornAt: this.elapsed,
      mood: 1,
    };
    if(this.mode==='solo') {
      order.priorityLeft=prioritySeconds(order.index,this.day);
      if(order.priorityLeft) this.flashHint('金牌单 #'+(order.index+1)+' · 限时配方全对且达 85 分，奖励 ¥'+PRIORITY_BONUS);
    }
    this.queue.push(order);
    w.reserved = null;
    this.reserved = Math.max(0, this.reserved - 1);
    this.newOrderPulse = 1;
    this.audio.bell();
    return order;
  }

  /** 装修：买家具 */
  buyDecor(id) {
    if (this.mode !== 'solo') return false;
    const item = DECOR_BY_ID[id];
    if (!item || this.decor[id]) return false;
    if (this.money < item.price) {
      this.flashHint('钱不够，先多做几单');
      this.audio.error();
      return false;
    }
    const doneBefore = new Set(setProgress(this.decor).filter((s) => s.complete).map((s) => s.id));
    this.money -= item.price;
    // 同槽位只能有一件
    for (const other of Object.values(DECOR_BY_ID)) {
      if (other.slot === item.slot && this.decor[other.id]) delete this.decor[other.id];
    }
    this.decor[id] = true;
    this.refreshQueueCap();
    this.audio.money();
    this.fx.flash = 0.3;
    this.fx.flashColor = [1, 0.85, 0.5];

    // 集齐一个风格套系 → 额外加成 + 提示
    const justDone = setProgress(this.decor)
      .filter((s) => s.complete && !doneBefore.has(s.id) && s.items.includes(id));
    if (justDone.length) {
      const s = justDone[0];
      this.flashHint(`集齐「${s.name}」：${s.tip}`);
      this.fx.flash = 0.5;
      this.fx.flashColor = [1, 0.9, 0.6];
      this.popText(`${s.name} 集齐！`, 640, 300, PALETTE.gold, 26, 1.6);
    } else {
      this.flashHint(`${item.name} 已布置好`);
    }
    return true;
  }

  /* ------------------------------------------------------------ 启动 */

  startSolo({
    day = 1, money = 0, rep = 72, upgrades = {}, decor = null, view = 'lobby',
    level = 1, xp = 0, inv = null, staff = null, hype = 0, spent = null,
  } = {}) {
    const carryMoney = money;
    const carryRep = rep;
    const carryDecor = decor || this.decor;
    const carryLevel = level;
    const carryXp = xp;
    // 继续经营时沿用存档里的库存与员工；新开局（day 1）给一份开店备货
    const carryInv = inv || this.inv || starterStock(day);
    const carryStaff = staff ? staff.map((e) => ({ ...e })) : [...this.staff];
    this.reset();
    this.mode = 'solo';
    this.day = day;
    this.money = carryMoney;
    this.rep = carryRep;
    this.upgrades = { ...this.upgrades, ...upgrades };
    this.decor = { ...carryDecor };
    this.level = carryLevel;
    this.xp = carryXp;
    this.inv = carryInv;
    this.staff = carryStaff;
    this.hype = clamp(hype, -1, 1);
    if (spent) this.spent = { ...this.spent, ...spent };
    this.refreshMenu();
    // 第一天 4 单起手（每单多了炸薯条与「端给客人」两步，比老版本费时）
    this.target = clamp(3 + day, 4, 12);
    this.refreshQueueCap();
    // 今日目标：门槛以「今天要出几单」为基准，同一天重开抽到的目标一致（种子固定）
    this.goals = makeDayGoals(day, mulberry32((day * 104729 + 17) >>> 0), { orders: this.target });
    this.goalPayout = null;
    this.bankrupt = null;
    const seed = (Date.now() ^ (day * 7919)) >>> 0;
    const drinks = DRINK_IDS.filter((id) => this.stock(id) > 0);
    this.pending = serviceOrders(seed, this.target, {
      day,
      unlocks: this.shelf,
      allowFries: this.stock('potato') > 0,
      drinks,
    });
    this.running = true;
    this.startedAt = performance.now();
    this.newOrderPulse = 1;
    this.view = view;
    this.restaurant.reset();
    this.restaurant.spawnTimer = 0;
    // 开局在画布上播报今天的两个目标：HUD 那行字太小，不播一次等于没交代
    if (this.goals.length) {
      this.flashHint(`今日目标：${this.goals.map((g) => `${g.icon}${g.name}`).join(' · ')}`, true);
    }
  }

  /**
   * 按库存刷新可用配料：缺货的配料从菜单下线，
   * 新生成的订单也不会再点它 —— 这就是「按食材存量决定卖什么」。
   */
  refreshMenu() {
    const base = unlockedShelf(this.day);
    const inStock = base.filter((t) => this.stock(t) > 0);
    // 全空时不要生成「只有面包」的空单：退回基础菜单，缺货走加急调货费
    this.shelf = inStock.length ? inStock : base;
    this.outOfStock = base.filter((t) => this.stock(t) <= 0);
    return this.shelf;
  }

  /** 缺货菜品从常规菜单下线。已接单的缺料仅对该单临时显示，走加急调货流程。 */
  get availableToppings() {
    if (this.mode !== 'solo' || !this.activeOrder) return this.shelf;
    const extra = stackOf(this.activeOrder.recipe).filter(t=>t!=='patty' && !this.shelf.includes(t));
    return extra.length ? [...new Set([...this.shelf,...extra])] : this.shelf;
  }

  /** 有没有这道菜可卖（水吧/炸台/配料台共用） */
  hasStock(id) {
    return this.stock(id) > 0;
  }

  /**
   * 缺货时的加急调货：不卡流程，但每份收 ¥5。
   * 玩家如果提前采购就不会遇到；忘了买就会一点点被这笔钱教育。
   */
  emergency(id, n = 1) {
    const fee = EMERGENCY_FEE * n;
    this.money -= fee;
    this.spent.emergency += fee;
    this.consumed[id] = (this.consumed[id] || 0) + n;
    this.flashHint(`缺 ${INGREDIENTS[id]?.name || id}，加急调货 -¥${fee}`);
    return fee;
  }

  startPractice(index = 0) {
    if (!Number.isInteger(index) || !LESSONS[index]) return;
    this.reset();
    this.mode = 'practice';
    this.lesson = index;
    this.inv = infiniteStock();
    this.shelf = unlockedShelf(index === 2 ? 5 : 1);
    this.target = 1;
    this.running = true;
    this.startedAt = performance.now();
    this.view = 'kitchen';
    this.restaurant.reset();
    this.restaurant.seatTrainee(trainingOrder(index));
  }

  get guidance() { return guide(this); }

  addHeat(amount) {
    const f=this.flame;
    if(this.mode!=='solo' || f.left>0 || f.charge>=100) return;
    f.charge=Math.min(100,f.charge+amount);
    if(f.charge===100) {
      this.audio.perfect();
      if (this.view==='kitchen') this.action('fire',0,'火力已满');
    }
  }

  fireUp() {
    if(this.mode!=='solo' || this.view!=='kitchen' || !this.running || this.paused || this.serving) return false;
    const f=this.flame;
    if(f.left>0) return false;
    if(f.charge<100) {
      this.flashHint('火力 '+f.charge+'% · 绿色区翻面、起锅、正确加料或高分出餐都能充能');
      return false;
    }
    f.charge=0; f.left=HOT_SECONDS; f.uses++;
    this.audio.start();
    this.fx.flashColor=[1,.5,.12]; this.fx.flash=.19;
    this.flashHint('火力全开！加速烹饪，保温并暂停倒计时');
    return true;
  }

  startDuel({ orders, target, opponent }) {
    this.reset();
    this.mode = 'duel';
    // Use only the duel recipe pool. Store upgrades would otherwise change the grill speed.
    const extras = orders.flatMap(o => stackOf(o.recipe)).filter(t => t !== 'patty');
    this.shelf = [...new Set([...SHELF, ...extras])];
    // 对战不考核经营：食材管够、没有员工，双方条件一致才公平
    this.inv = infiniteStock();
    this.staff = [];
    this.target = target || orders.length;
    this.refreshQueueCap();
    this.pending = orders.map((o) => ({ ...o, patience: Math.max(30000, o.patience) }));
    this.duel = {
      opponent: { name: opponent?.name || '对手', served: 0, score: 0 },
      you: { served: 0, score: 0 },
      target: this.target,
      lastScore: 0,
      opponentLastScore: 0,
    };
    this.spectators = 0;
    this.running = true;
    this.startedAt = performance.now();
    this.newOrderPulse = 1;
    this.restaurant.reset();
  }

  /* ------------------------------------------------------------ 订单 */

  get activeOrder() {
    return this.queue[clamp(this.selected, 0, Math.max(0, this.queue.length - 1))] || null;
  }

  /**
   * 装配进度按单分开存：切小票不会把手上叠好的汉堡弄丢，
   * 也就等于可以「这个烤着、那个炸着、手上叠第三张单」——同时给几个人做。
   */
  get stack() {
    const o = this.activeOrder;
    if (!o) return this._emptyStack;
    if (!this.stacks[o.id]) this.stacks[o.id] = [];
    return this.stacks[o.id];
  }

  set stack(v) {
    const o = this.activeOrder;
    if (!o) {
      this._emptyStack = v;
      return;
    }
    this.stacks[o.id] = v;
  }

  /** 某张单已叠好的层（小票卡片上显示每单各自的进度） */
  stackOfOrder(orderId) {
    return this.stacks[orderId] || [];
  }

  /* ------------------------------------------------------------ 烤台 */

  addRawPatty(slot = -1) {
    const idx = this.grill[slot] === null ? slot : this.grill.findIndex((s) => s === null);
    if (idx < 0) {
      this.flashHint('烤台满了');
      this.audio.error();
      return;
    }
    const paid = this.usePortion('patty');
    this.pattySeq += 1;
    this.grill[idx] = { id: this.pattySeq, paid, a: 0, b: 0, active: 0, flipped: false, born: this.elapsed };
    this.audio.click();
  }

  // Heating and pouring commit stock. Reversible cold toppings and the bun
  // are billed at handoff. Old saves carry no 'paid' flag and settle there.
  usePortion(id) {
    if (this.mode !== 'solo') return false;
    if (takeStock(this.inv, id, 1)) this.consumed[id] = (this.consumed[id] || 0) + 1;
    else this.emergency(id);
    return true;
  }

  // A tap is still the relaxed way to cook. Holding commits one spatula to
  // just this side. Identifiers guard against releasing after an employee flip.
  beginPress(i, source = 'pointer') {
    if (this.press || this.drag || this.paused || this.serving || this.view !== 'kitchen') return;
    if (!this.grill[i]) this.addRawPatty(i);
    const p = this.grill[i];
    if (!p) return;
    if ((p.flipped ? p.b : p.a) >= GREEN) {
      const lifted = p.flipped;
      this.clickGrillSlot(i);
      if (source === 'pointer' && lifted) this.grabCooked(p.id, true);
      return;
    }
    this.press = { i, side: p.active, id: p.id, since: this.elapsed, source,
      x:this.pointer.x, y:this.pointer.y };
  }

  endPress(source) {
    const hold = this.press;
    if (!hold || hold.source !== source) return;
    this.press = null;
    const p = this.grill[hold.i];
    if (!this.running || this.paused || this.view !== 'kitchen' ||
        p?.id !== hold.id || p.active !== hold.side || this.elapsed - hold.since < PRESS_DELAY) return;
    if ((p.flipped ? p.b : p.a) >= GREEN) {
      const lifted = p.flipped;
      this.clickGrillSlot(hold.i);
      if (source==='pointer' && lifted) this.grabCooked(p.id,true);
    } else this.flashHint('松早了，肉饼会继续慢煎。再按住就能加速', true);
  }

  pressing(i) {
    return this.press?.i === i && this.elapsed - this.press.since >= PRESS_DELAY;
  }

  clickGrillSlot(i) {
    const patty = this.grill[i];
    if (!patty) {
      this.addRawPatty(i);
      return;
    }
    const value = patty.flipped ? patty.b : patty.a;
    if (value < GREEN) {
      this.flashHint('等指针进入绿色区域再点肉饼');
      return;
    }
    this.press = null;
    const q = this.pattyQuality(patty);

    if (!patty.flipped) {
      if (patty.a <= OVER) this.addHeat(15);
      patty.flippedAt = this.elapsed;
      patty.flipped = true;
      patty.active = 1;
      this.audio.flip();
      this.action('grill', i, value <= OVER ? '漂亮翻面' : '翻晚了', value <= OVER);
      this.fx.shake = Math.max(this.fx.shake, 0.25);
      return;
    }

    if (q < 0.2 || Math.max(patty.a, patty.b) >= 1.6 && !this.effect.burnRelief) {
      this.grill[i] = null;
      this.audio.burn();
      this.action('grill', i, '烤糊了', false);
      this.fx.shake = Math.max(this.fx.shake, 0.4);
      this.fx.flash = 0.25;
      this.fx.flashColor = [1, 0.3, 0.2];
      return;
    }

    if(this.pullPatty(i,q) && patty.b>=GREEN && patty.b<=OVER) this.addHeat(15);
  }

  /** 把烤好的肉饼移到保温盘（手动点 / 厨师自动都用这一条路径） */
  pullPatty(i, q = null) {
    if (this.tray.length >= 4) {
      this.flashHint('保温盘满了');
      return false;
    }
    const patty = this.grill[i];
    if (!patty) return false;
    const quality = q ?? this.pattyQuality(patty);
    this.grill[i] = null;
    this.tray.push({ id: patty.id, quality, cook: patty.b, paid: patty.paid, cookedAt: this.passClock });
    this.audio.ready();
    this.action('tray', this.tray.length - 1, quality > .92 ? '双面完美' : '已起锅', quality > .92);
    return true;
  }

  /** 厨师自动流程：到火候翻面，第二面熟了直接进保温盘 */
  autoCookPatty(eff) {
    for (let i = 0; i < GRILL_SLOTS; i += 1) {
      const patty = this.grill[i];
      if (!patty || this.pressing(i)) continue;
      if (!patty.flipped) {
        if (patty.a >= 0.9) {
          patty.flipped = true;
          patty.active = 1;
          patty.flippedAt = this.elapsed;
          this.audio.flip();
          this.popText(`${eff.chef?.name || '厨师'}翻面`, L.plate.x + 60 + i * 135, L.plate.y + 30, '#9fdcff', 12, 0.7);
        }
        continue;
      }
      if (patty.b >= 0.88 && this.pattyQuality(patty) >= 0.8 && this.tray.length < 4) {
        this.pullPatty(i);
      }
    }
  }

  pattyQuality(patty) {
    const qa = sideQuality(patty.a);
    const qb = patty.flipped ? sideQuality(patty.b) : 0;
    const q = (qa + qb) / 2;
    // 「稳当」厨师：过火了也能救回来一点，不至于直接报废
    if (this.effect.burnRelief && (patty.a > 1.06 || patty.b > 1.06)) {
      return Math.max(q, 0.7);
    }
    return q;
  }

  /* ------------------------------------------------------------ 炸台 */

  /** 某张单的薯条状态：null / 炸篮里的 / { quality } 已起锅 */
  friesOf(orderId) {
    const order = this.queue.find((o) => o.id === orderId);
    if (!order) return null;
    if (order.friesDone) return order.friesDone;
    const basket = this.fryers.find((b) => b && b.orderId === orderId);
    return basket ? { cooking: basket.t } : null;
  }

  /**
   * 炸篮点击：空篮 → 下薯条；有薯条 → 起锅装盒。
   * 薯条和肉饼一样是「卡时间」的小游戏，但只有两篮，逼玩家排一下顺序。
   */
  clickFry(i) {
    const basket = this.fryers[i];
    const order = this.activeOrder;

    if (!basket) {
      if (!order) {
        this.flashHint('先选一张小票');
        this.audio.error();
        return;
      }
      // 薯条不再是每单必点：这单没点就别浪费油和冷冻薯条
      if (!order.fries) {
        this.flashHint(`#${order.index + 1} 没点薯条，不用炸`);
        this.audio.error();
        return;
      }
      if (order.friesDone) {
        this.flashHint(`#${order.index + 1} 的薯条已经炸好了`);
        this.audio.error();
        return;
      }
      if (this.fryers.some((b) => b && b.orderId === order.id)) {
        this.flashHint(`#${order.index + 1} 的薯条正在炸`);
        return;
      }
      this.fryers[i] = { orderId: order.id, index: order.index, t: 0, paid:this.usePortion('potato') };
      this.audio.click();
      this.popText(`下薯条 #${order.index + 1}`, L.fry.x + 70 + i * 130, L.fry.y + 46, '#ffe0b8', 13, 0.9);
      return;
    }

    // 太生起锅等于浪费一份，直接拦下（篮子继续炸）
    if (basket.t < 0.42) {
      this.flashHint('薯条还没熟，再等一会');
      this.audio.error();
      return;
    }

    const target = this.queue.find((o) => o.id === basket.orderId);
    this.fryers[i] = null;
    if (!target) {
      this.audio.burn();
      this.flashHint('这单已经结了，薯条白炸');
      return;
    }

    const q = friesQuality(basket.t);
    target.friesDone = { quality: q, paid:basket.paid, cookedAt: this.passClock };
    const px = L.fry.x + 70 + i * 130;
    if (q >= 0.92) {
      this.addHeat(12);
      this.audio.ready();
      this.popText('薯条金黄', px, L.fry.y + 46, PALETTE.good, 15, 0.9);
    } else {
      this.audio.click();
      this.popText(q > 0.45 ? '薯条偏软' : '薯条糊了', px, L.fry.y + 46,
        q > 0.45 ? PALETTE.gold : PALETTE.bad, 15, 1);
    }
  }

  /* ------------------------------------------------------------ 装配 */

  get plan() { return planBurger(this.activeOrder, this.stack); }

  get heat() { return this.heatOf(this.activeOrder); }

  heatOf(o) {
    return servingHeat(o, this.stacks[o?.id], this.passClock, this.upgrades.warmLamp);
  }

  firstMismatch() {
    const plan = this.plan;
    return plan.wrong >= 0 ? plan.wrong : plan.complete ? plan.recipe.length : plan.next;
  }

  /** 当前订单每种食材「要几片 / 已放几片」，配料台的角标用它 */
  needCounts() {
    const order = this.activeOrder;
    const need = {};
    if (order) {
      for (const t of stackOf(order.recipe)) need[t] = (need[t] || 0) + 1;
    }
    const got = {};
    for (const l of this.stack) got[l.type] = (got[l.type] || 0) + 1;
    return { need, got };
  }

  pushLayer(type, extra = {}, o = this.activeOrder) {
    if (!o) {
      this.flashHint('先接一张订单');
      return false;
    }
    const stack = this.stacks[o.id] ??= [];
    if (stack.length >= MAX_STACK) {
      this.flashHint('汉堡太高了');
      return false;
    }
    const plan = planBurger(o,stack);
    const layer = { type, ...extra, serial: 1 + Math.max(0, ...stack.map(l => l.serial || 0)), placedAt: this.elapsed };
    const insert = type === 'patty' && plan.canAddPatty;
    // A patty fills the first reserved gap, even in the middle of a double.
    if (insert) {
      layer.slidIn = plan.insertedAt < stack.length;
      stack.splice(plan.insertedAt, 0, layer);
    } else stack.push(layer);
    const after = planBurger(o,stack);
    const n = stack.length;
    if (this.mode === 'solo' && n > (o.chargedLayers || 0) && after.wrong < 0) {
      o.chargedLayers = n;
      const precise = extra.align >= .98 || extra.coverage >= .92;
      this.addHeat(precise ? 10 : 3);
    }
    if (o !== this.activeOrder) this.action('ticket', this.queue.indexOf(o), '已夹入 #' + (o.index+1));
    else if (after.wrong >= 0) this.action('undo', 0, '顺序不对', false);
    else if (after.complete) this.action('board', 0, '汉堡完成');
    else if (after.staged && !plan.staged) this.action('board', 0, '已留肉饼位');
    this.audio.add();
    return true;
  }

  /* -------------------------------------------------- 手动落位 / 挤酱 */

  /**
   * 装配台的「可落点」区域。2D 和 3D 走同一套判定：
   * 3D 时用相机把汉堡底座投回屏幕，2D 时就是画面上那一摞的位置。
   */
  assemblyZone() {
    if (this.phone) return portraitZone(this);
    const b = L.board;
    if (this.is3d() && this.scene3d?.assemblyAnchor) {
      const rect = this.scene3d.prepRect(b);
      const a = this.scene3d.assemblyAnchor();
      const cx = rect.x + a.x;
      const baseY = rect.y + a.y;
      const top = rect.y + this.scene3d.stackTopY(this.stack);
      // 纵向放宽到整个窗口：落位考的是「横向对准」，不是让玩家瞄准一个几十像素的横条
      return {
        cx, baseY, top,
        halfW: a.r,
        x0: cx - a.r * 1.2, x1: cx + a.r * 1.2,
        y0: rect.y + rect.h * 0.2, y1: rect.y + rect.h - 4,
      };
    }
    const cx = b.x + 148;
    const lh = Math.min(19, 198 / (this.stack.length + 3.8));
    const baseY = b.y + b.h - 38;
    const top = baseY - (this.stack.length + 1) * lh;
    return {
      cx, baseY, top,
      halfW: 108,
      x0: cx - 132, x1: cx + 132,
      y0: top - 34, y1: baseY + 16,
    };
  }

  /** 拿起一种配料（或拿起酱瓶）—— 松手才落位 */
  beginDrag(type, x, y) {
    if (!this.activeOrder) {
      this.flashHint('先选一张小票，再拿配料');
      this.audio.error();
      return;
    }
    if (this.stack.length >= MAX_STACK) {
      this.flashHint('汉堡太高了');
      this.audio.error();
      return;
    }
    const squeeze = SPREAD_TYPES.includes(type);
    this.drag = {
      type, x, y, ox: x, oy: y, orderId: this.activeOrder.id, moved: false,
      mode: squeeze ? 'squeeze' : 'place',
      coverage: 0, minX: null, maxX: null, lastSquirt: 0,
    };
    this.audio.pick ? this.audio.pick() : this.audio.click();
  }

  /**
   * 挤酱：只有在面包上方那一段才挤得出来；覆盖度按「横向扫过多少」算，
   * 所以真的得从左到右挪一遍，戳一下是挤不满的。
   */
  squeezeAt(x, y) {
    const d = this.drag;
    const z = this.assemblyZone();
    if (!z) return;
    // The visible top of the 3D bun is an ellipse. Its back half extends
    // above the projected center, especially on the empty lower bun.
    const reach = this.is3d() ? z.halfW * .51 : Math.min(36,z.halfW*.4);
    const inside = Math.abs(x-z.cx) <= z.halfW * 1.15 &&
      y >= z.top - reach && y <= z.baseY + 18;
    if (!inside) return;
    if (d.minX === null) { d.minX = x; d.maxX = x; }
    d.minX = Math.min(d.minX, x);
    d.maxX = Math.max(d.maxX, x);
    const before = d.coverage;
    d.coverage = clamp((d.maxX - d.minX) / (z.halfW * 1.7), 0, 1);
    // 一边拖一边「噗叽」：每挤出 12% 来一声，别把音效堆成噪音
    if (d.coverage - before > 0.05 && this.elapsed - d.lastSquirt > 0.14) {
      d.lastSquirt = this.elapsed;
      this.audio.squirt?.();
    }
  }

  // Drag straight from a ready grill or the pass to the burger, or to a
  // different ticket. Keep the meat on the pass until the destination accepts.
  grabCooked(id, fromGrill = false) {
    if (!this.activeOrder || !this.tray.some(p=>p.id===id)) return;
    const {x,y}=this.pointer;
    this.drag={type:'patty',mode:'cooked',pattyId:id,fromGrill,x,y,ox:x,oy:y,
      orderId:this.activeOrder.id,moved:false};
  }

  dropCooked(d, x, y) {
    const idx=this.tray.findIndex(p=>p.id===d.pattyId);
    if (idx<0) return;
    const spot=this.hits.find(h=>h.id==='ticket' && this.inRect(x,y,h.x,h.y,h.w,h.h));
    const z=this.assemblyZone();
    const overBoard=x>=z.x0 && x<=z.x1 && y>=z.y0 && y<=z.y1;
    const tap=!d.fromGrill && !d.moved && Math.hypot(x-d.ox,y-d.oy)<9;
    if (!spot && !overBoard && !tap) return;
    const target=spot ? this.queue[spot.index] : this.activeOrder;
    if (!target || (spot && spot.orderId!==target.id)) return;
    this.takeTray(idx,target);
  }

  /** 松手：落在汉堡上才算放好；落在别处既不扣料也不加层 */
  endDrag(x, y) {
    const d = this.drag;
    this.drag = null;
    if (!d || d.orderId !== this.activeOrder?.id || this.paused) return;
    if (d.mode === 'cooked') {
      this.dropCooked(d,x,y);
      return;
    }
    // A short tap is a deliberate accessible alternative to a drag.
    if (!d.moved && Math.hypot(x - d.ox, y - d.oy) < 9) {
      this.pushLayer(d.type, d.mode === 'squeeze' ? { coverage: .86, align: .93 } : { offset: 0, align: .95 });
      return;
    }

    const z = this.assemblyZone();
    const onX = x > z.x0 && x < z.x1;
    const onY = y > z.y0 && y < z.y1;

    if (d.mode === 'squeeze') {
      if (d.coverage < 0.16) {
        this.flashHint('酱挤得太少了 —— 按住瓶子，从汉堡这头拖到那头');
        this.audio.error();
        this.popText('挤太少', z.cx, z.top - 18, PALETTE.bad, 12, 0.8);
        return;
      }
      const off = clamp((d.minX + d.maxX) / 2 - z.cx, -z.halfW, z.halfW) / z.halfW;
      this.pushLayer(d.type, {
        offset: off, coverage: d.coverage, align: Math.min(1, 0.55 + d.coverage * 0.45),
      });
      this.popText(d.coverage > 0.72 ? '酱挤得漂亮' : '酱挤到了',
        z.cx, z.top - 16, d.coverage > 0.72 ? PALETTE.good : PALETTE.gold, 12, 0.9);
      return;
    }

    if (!onX || !onY) {
      this.flashHint('要放到汉堡上 —— 拖到装配台中间那摞面包上');
      this.audio.error();
      return;
    }
    const off = clamp((x - z.cx) / z.halfW, -1, 1);
    const align = 1 - Math.abs(off) * 0.8;
    if (!this.pushLayer(d.type, { offset: off, align })) return;
    // 落点反馈：正中 / 有点歪 / 歪出去了
    if (Math.abs(off) < 0.24) {
      this.popText('正中', x, z.top - 10, PALETTE.good, 12, 0.8);
    } else if (Math.abs(off) < 0.62) {
      this.popText('有点歪', x, z.top - 10, PALETTE.gold, 12, 0.75);
    } else {
      this.popText('歪出去了', x, z.top - 10, PALETTE.bad, 12, 0.85);
    }
  }

  /** 平均落位质量：进评分用。没有 offset 的老数据（存档 / 快捷加料）按正中算 */
  get stackAlign() {
    const layers = this.stack;
    if (!layers.length) return 1;
    let sum = 0;
    for (const l of layers) sum += l.align ?? 1;
    return sum / layers.length;
  }

  undo() {
    if (!this.stack.length) return;
    // Undo the last gesture, including a patty slid underneath staged toppings.
    const idx = this.stack.reduce((best,l,i,a) => (l.serial || 0) >= (a[best].serial || 0) ? i : best, 0);
    if (this.stack[idx].type === 'patty' && this.tray.length >= 4) {
      this.flashHint('先腾出一个保温盘位置');
      return;
    }
    const [previous] = this.stack.splice(idx, 1);
    if (previous.type === 'patty' && this.tray.length < 4) {
      this.tray.unshift({ id: ++this.pattySeq, quality: previous.quality, cook: previous.cook, paid: previous.paid, cookedAt: previous.cookedAt });
    }
    this.clearArm = 0;
    this.audio.click();
  }

  /** 「清空」要连点两次才生效：和撤销挨着，误触一次就全没了太伤 */
  armClear() {
    if (!this.stack.length) return;
    if (this.elapsed < this.clearArm) {
      this.clearStack();
      this.clearArm = 0;
      return;
    }
    this.clearArm = this.elapsed + 3;
    this.audio.click();
    this.flashHint('再点一次「清空」才会真的清掉');
  }

  clearStack() {
    this.clearArm = 0;
    if (!this.stack.length) return;
    this.stack.length = 0;
    this.audio.click();
  }

  takeTray(i, target = this.activeOrder) {
    const patty = this.tray[i];
    if (!patty || !target) return;
    const plan = planBurger(target,this.stackOfOrder(target.id));
    if (!plan.canAddPatty) {
      this.flashHint(plan.wrong >= 0 ? '先撤销放错的配料' : plan.missing < 0 ?
        '这份汉堡不缺肉饼' : '先照小票铺好肉饼前面的配料');
      return;
    }
    const {quality,cook,paid,cookedAt} = patty;
    if (this.pushLayer('patty',{quality,cook,paid,cookedAt},target)) this.tray.splice(i,1);
  }

  /* ------------------------------------------------------------ 水吧 */

  /** 某张单的饮料是否已经倒好（没点饮料的单永远算「不需要」） */
  drinkReady(order) {
    if (!order?.drink) return true;
    const d = this.drinks[order.drink];
    return !!d && d.orderId === order.id && d.ready;
  }

  /**
   * 点饮料机：一下开始注杯，满了自动停；放着不管会溢出来（品质下降）。
   * 只有「这单真的点了这款」才允许接，和薯条一样是「点了才做」。
   */
  clickDrink(type) {
    const order = this.activeOrder;
    if (!order) {
      this.flashHint('先选一张小票');
      this.audio.error();
      return;
    }
    if (!DRINKS[type]) return;
    if (!order.drink) {
      this.flashHint(`#${order.index + 1} 没点饮料`);
      this.audio.error();
      return;
    }
    if (order.drink !== type) {
      this.flashHint(`#${order.index + 1} 要的是${DRINKS[order.drink].name}`);
      this.audio.error();
      return;
    }
    const cur = this.drinks[type];
    if (cur && cur.orderId !== order.id) {
      this.flashHint('另一张单正在使用这台饮料机，请先出餐');
      return;
    }
    if (cur && !cur.spilled) {
      this.flashHint(cur.ready ? `${DRINKS[type].name}已经倒好了` : '饮料还在接，请稍等');
      return;
    }
    this.drinks[type] = { fill: 0, orderId: order.id, ready: false, spilled: false, paid:this.usePortion(type) };
    this.audio.click();
    this.popText(`接${DRINKS[type].name}`, L.drink.x + 60, L.drink.y + 30, '#ffe0b8', 13, 0.9);
  }

  /* ------------------------------------------------------------ 出餐 */

  /** 出餐前置检查：返回「还差什么」，空串表示可以端走了 */
  serveBlock() {
    const order = this.activeOrder;
    if (!order) return '现在没有待做的单';
    if (!this.stack.length) return '先做一个汉堡';
    const plan = this.plan;
    if (plan.wrong >= 0) return '配料顺序有误，点撤销再试';
    if (!plan.complete) return plan.canAddPatty ? '还缺肉饼，点保温盘里的熟饼补上' : '按小票补齐剩下的配料';
    if (order.fries && !order.friesDone) {
      return this.fryers.some((b) => b && b.orderId === order.id)
        ? '薯条还在锅里，等一下'
        : '这单点了薯条，去炸台下一篮';
    }
    if (order.drink && !this.drinkReady(order)) {
      const d = this.drinks[order.drink];
      return d && d.orderId === order.id && d.fill > 0
        ? `${DRINKS[order.drink].name}正在接，等一下`
        : `这单点了${DRINKS[order.drink].name}（左下角水吧）`;
    }
    return '';
  }

  /** 第一步：把做好的汉堡 + 薯条端起来，切到前厅找客人 */
  startServe() {
    if (this.serving) {
      this.view = 'lobby';
      return;
    }
    const block = this.serveBlock();
    if (block) {
      this.flashHint(block);
      this.audio.error();
      return;
    }
    const order = this.activeOrder;
    this.pointerCancel();
    this.hintLife = 0;
    this.serving = { orderId: order.id, customerId: order.customerId };
    this.handoff = this.mode === 'solo' ? Math.max(0, 2 - (order.graceUsed || 0)) : 0;
    this.serveReturn = 0;
    this.view = 'lobby';
    this.audio.bell();
  }

  /**
   * 第二步：在前厅点客人交付。
   * 端错人不会扣分，但会拦下来 —— 「看小票对上人」本身就是流程的一环。
   */
  handTo(customerId) {
    const s = this.serving;
    if (!s) return false;
    const order = this.queue.find((o) => o.id === s.orderId);
    if (!order) {
      this.serving = null;
      return false;
    }
    if (customerId !== order.customerId) {
      const w = this.restaurant.byId(customerId);
      this.audio.error();
      this.fx.shake = Math.max(this.fx.shake, 0.35);
      this.flashHint(`这是 ${w?.customer?.name || '别的客人'}，不是 #${order.index + 1} 的客人`);
      return false;
    }
    this.serving = null;
    this.serve(s.orderId);
    this.serveReturn = this.mode === 'solo' ? .95 : 1.9;
    this.handoff = Math.min(this.handoff, this.serveReturn);
    return true;
  }

  cancelServe() {
    if (!this.serving) return false;
    this.serving = null;
    this.handoff = 0;
    this.view = 'kitchen';
    return true;
  }

  serve(orderId = this.serving?.orderId || null) {
    const order = orderId
      ? this.queue.find((candidate) => candidate.id === orderId)
      : this.activeOrder;
    if (!order) return;
    const stack = this.stacks[order.id] || (this.activeOrder?.id === order.id ? this.stack : []);
    if (!stack.length) {
      this.flashHint('先做个汉堡吧');
      this.audio.error();
      return;
    }

    const need = stackOf(order.recipe);
    const got = stack.map((l) => l.type);
    const exact = need.length === got.length && need.every((t, i) => t === got[i]);
    const match = lcsLength(need, got) / Math.max(need.length, got.length, 1);
    const patties = stack.filter((l) => l.type === 'patty');
    const pattyQ = patties.length ? patties.reduce((s, p) => s + (p.quality ?? 0), 0) / patties.length : 0;
    const friesQ = order.fries ? (order.friesDone?.quality ?? 0) : 1;
    const drinkQ = order.drink ? (this.drinkQuality(order)) : 1;
    const timeRatio = clamp((order.patienceLeft ?? order.patience ?? 0) / (order.maxPatience || order.patience || 1), 0, 1);

    /**
     * 评分权重按「这单到底要做什么」算：汉堡本体 78 分打底，
     * 点了薯条 / 饮料才把对应的分数加进分母，避免没点薯条的单永远拿不到 100。
     */
    const w = {
      seq: order.wish==='plate' ? 54 : 40,
      patty: order.wish==='sear' ? 43 : 20,
      speed: order.wish==='express'||order.wish==='warm' ? 36 : 18,
      fries: order.fries ? 12 : 0,
      drink: order.drink ? 10 : 0,
    };
    const total = w.seq + w.patty + w.speed + w.fries + w.drink;
    // 营业时对准中心会提高得分。竞速和练习沿用原来较宽的落点容差。
    const alignQ = stack.length
      ? stack.reduce((sum, layer) => sum + (layer.align ?? 1), 0) / stack.length
      : 1;
    const plating=this.mode==='solo' ? platingGrade(alignQ,order) : .86+.14*alignQ;
    const seqPart = w.seq * (exact ? 1 : Math.pow(match, 1.7)) * plating;
    const pattyPart = w.patty * (order.pattyCount ? clamp(patties.length / order.pattyCount, 0, 1) * pattyQ : 1);
    const friesPart = w.fries * friesQ;
    const drinkPart = w.drink * drinkQ;
    const heat = this.heatOf(order);
    const speedQ = this.mode === 'solo' ? serviceGrade(order, heat, timeRatio) : timeRatio;
    const speedPart = w.speed * speedQ;
    let score = Math.round(clamp(((seqPart + pattyPart + friesPart + drinkPart + speedPart) / total) * 100, 0, 100));

    const typo = stack.length !== need.length || patties.length !== order.pattyCount;
    if (exact && typo) score = Math.min(score, 78);
    if (!exact) score = Math.min(score, 74);
    // 点了薯条却没炸 / 糊了 → 上限压到 62，逼玩家别跳过这一步
    if (order.fries && friesQ < 0.35) score = Math.min(score, 62);
    if (order.drink && drinkQ < 0.5) score = Math.min(score, 68);

    // 分项记进当天统计，结算页能看到「汉堡 / 薯条 / 速度」各自多少分
    this.stat.seq += seqPart / w.seq;
    this.stat.patty += order.pattyCount ? clamp(patties.length / order.pattyCount, 0, 1) * pattyQ : 1;
    // Older saves counted absent sides as perfect. Keep that denominator
    // for their existing scores, then average only actual side orders.
    this.stat.baskets ??= this.stat.n;
    this.stat.cups ??= this.stat.n;
    if (order.fries) { this.stat.fries += friesQ; this.stat.baskets++; }
    if (order.drink) { this.stat.drink += drinkQ; this.stat.cups++; }
    this.stat.speed += speedQ;
    this.stat.n += 1;

    const streak = score >= 85 ? this.combo + 1 : 0;
    const comboTip = this.mode === 'solo' && streak > 1
      ? Math.min(0.1, (streak - 1) * 0.02)
      : 0;
    const tipMult = (1 + (this.upgrades.secretSauce && score >= 85 ? 0.5 : 0))
      * (1 + this.bonus.tip)
      * (1 + this.effect.tip)
      * (1 + comboTip);
    const bonus = this.mode==='solo' ? priorityTip(order,score,exact) : 0;
    if(score>=85) this.addHeat(score>=95 ? 18 : 10);
    if(bonus) this.flame.specials++;
    const fresh = this.mode === 'solo' ? freshTip(heat, score, exact, streak) : 0;
    if (fresh) {
      this.addHeat(4);
      this.freshCount++;
      this.freshMoney += fresh;
    }
    const pay = Math.round((8 + order.reward * (0.35 + score / 100)) * tipMult) + bonus + fresh;
    this.money += pay;
    this.dayRevenue += pay;
    this.served += 1;
    this.scoreSum += score;
    // 结算面包、冷配料和旧存档中尚未扣除的热食。
    this.consumeOrder(order);

    // 出餐经验（做得越好给得越多，升到 95 分以上额外加）
    const gained = this.addXp(serveXp(score, { exact }));
    if (score >= 95) this.perfects += 1;
    if (score >= 85) {
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.audio.perfect();
    } else {
      this.combo = 0;
    }
    const repGain = score >= 85 ? 1.4 : score >= 60 ? 0.5 : -1.8;
    this.rep = clamp(this.rep + repGain + this.bonus.rep, 0, 100);

    this.lastResult = { score, exact, pay, order, need, got, bonus, fresh, heatAge: heat.age };

    // 视觉反馈：在前厅交付时，分数要飘在前厅中间（厨房的坐标玩家看不到）
    const lobby = this.view === 'lobby';
    const boardCx = lobby ? 480 : L.board.x + L.board.w / 2;
    const boardY = lobby ? 218 : L.board.y;
    const wish = WISHES[order.wish];
    const satisfied = order.wish==='plate' ? alignQ>=.98 : order.wish==='express' ? waitGrade(order)>=.82 :
      order.wish==='sear' ? pattyQ>=.92 : heat.active && heat.left>0;
    const review = !exact ? '配料顺序不对' : pattyQ < .88 ? '肉饼有点过火' :
      friesQ < .85 ? '薯条火候差一点' : drinkQ < 1 ? '饮料溢出来了' :
      wish && !satisfied ? wish.missed : wish && score>=85 ? wish.happy :
      fresh ? '趁热上桌' : heat.active && !heat.left ? '下次趁热送来吧' :
      score >= 95 ? '完美出餐' : '谢谢款待';
    this.receipt = { review, score, pay, xp: gained.gained, fresh, bonus, streak, name: order.customer.name, t: this.time };
    const servedWalker = this.restaurant.byId(order.customerId);
    if (servedWalker) servedWalker.reaction = { score, t: this.elapsed, fresh };
    if (typeof navigator !== 'undefined' && navigator.vibrate && this.phone && fresh) navigator.vibrate(18);

    // 网红现场打分：爆款 / 一般 / 差评，直接影响声望、现金与明天的客流
    if (order.customer.kind === 'influencer') this.evaluateInfluencer(order, score, boardCx, boardY);

    this.fx.flash = exact && score >= 85 ? 0.5 : 0.22;
    this.fx.flashColor = exact && score >= 85 ? [1, 0.85, 0.4] : [1, 0.45, 0.3];
    this.fx.shake = Math.max(this.fx.shake, exact ? 0.5 : 0.9);
    this.audio.money();

    for (let i = 0; i < 14; i += 1) {
      this.particles.push({
        x: boardCx + (Math.random() - 0.5) * 120,
        y: L.board.y + 60,
        vx: (Math.random() - 0.5) * 220,
        vy: -Math.random() * 240 - 60,
        life: 0.9,
        max: 0.9,
        color: i % 2 ? PALETTE.gold : '#fff2d0',
        size: 3 + Math.random() * 3,
      });
    }

    this.queue.splice(this.queue.indexOf(order), 1);
    this.selected = 0;
    delete this.stacks[order.id];
    this.serving = null;
    // 这单的薯条篮 / 饮料杯一并清掉（还没起锅的、还没端走的）
    this.fryers = this.fryers.map((b) => (b && b.orderId === order.id ? null : b));
    this.clearDrinks(order.id);
    if (order.takeaway) {
      this.takeawayServed += 1;
      this.popText('打包带走', boardCx, L.board.y + 66, '#9fdcff', 18, 1.1);
    }
    if (order.customerId) this.restaurant.serve(order.customerId);
    this.audio.seat();

    if (this.mode === 'practice') {
      this.running = false;
      this.onFinish(this.summary());
      return;
    }

    if (this.mode === 'duel' && this.duel) {
      this.duel.you.served = this.served;
      this.duel.you.score += score;
      this.duel.lastScore = score;
      this.onServe({
        served: this.served,
        score: this.duel.you.score,
        lastScore: score,
        total: this.target,
      });
      if (this.served >= this.target) {
        this.running = false;
        this.onFinish({ served: this.served, score: this.duel.you.score });
      }
    }
  }

  customerLeave(order) {
    this.lost += 1;
    this.combo = 0;
    this.rep = clamp(this.rep - 6, 0, 100);
    this.audio.error();
    this.fx.flash = 0.35;
    this.fx.flashColor = [1, 0.25, 0.2];
    this.flashHint(`${order.customer.name} 等太久，走了`);
    // 网红等到走人 → 差评，这一单的代价远大于普通客人
    if (order.customer.kind === 'influencer') {
      this.rep = clamp(this.rep - 8, 0, 100);
      this.hype = clamp(this.hype - 0.7, -1, 1);
      this.money -= 15;
      this.spent.emergency += 15;
      this.influencerLog.push({ verdict: 'walkout', score: 0, text: '网红没等到餐，直接发了差评' });
      this.popText('差评！', VIEW.W / 2, 250, PALETTE.bad, 34, 2);
      this.popText('公关费 -¥15', VIEW.W / 2, 286, '#ff9f9f', 18, 2);
    }
    const current = this.activeOrder;
    const idx = this.queue.indexOf(order);
    if (idx >= 0) this.queue.splice(idx, 1);
    this.selected = Math.max(0, this.queue.indexOf(current));
    // A leaving ticket can move another customer under a stationary finger.
    if (this.drag?.orderId === order.id || this.drag?.mode === 'cooked') this.pointerCancel();
    delete this.stacks[order.id];
    // 端在手上的正好是这单 → 放回厨房，别让玩家卡在「找人」状态
    if (this.serving?.orderId === order.id) {
      this.handoff = 0;
      this.serving = null;
      this.view = 'kitchen';
    }
    this.fryers = this.fryers.map((b) => (b && b.orderId === order.id ? null : b));
    this.clearDrinks(order.id);
    if (order.customerId) this.restaurant.leave(order.customerId);
  }

  /* ------------------------------------------------------------ 经营：库存 / 网红 / 结算 */

  /** 一杯饮料的品质：注满 = 1，溢出来打折 */
  drinkQuality(order) {
    const d = this.drinks[order.drink];
    if (!d || d.orderId !== order.id) return 0;
    if (!d.ready) return 0;
    return d.spilled ? 0.55 : 1;
  }

  clearDrinks(orderId) {
    for (const [type, d] of Object.entries(this.drinks)) {
      if (!d || d.orderId === orderId) delete this.drinks[type];
    }
  }

  /** 从库存扣掉这一单用掉的食材（先到期先出）；不够的当场加急 */
  consumeOrder(order) {
    if (this.mode !== 'solo') return;
    const need = orderIngredients(order);
    const stack = this.stackOfOrder(order.id);
    const paid = stack.filter(l=>l.type==='patty' && l.paid).length;
    if (paid) need.patty = Math.max(0,(need.patty || 0) - paid);
    if (order.friesDone?.paid) delete need.potato;
    const cup = this.drinks[order.drink];
    if (cup?.paid && cup.orderId === order.id) delete need[order.drink];
    for (const [id, n] of Object.entries(need)) {
      if (!n) continue;
      const got = takeStock(this.inv, id, n);
      const miss = n - got;
      if (miss > 0) {
        const fee = EMERGENCY_FEE * miss;
        this.money -= fee;
        this.spent.emergency += fee;
      }
      this.consumed[id] = (this.consumed[id] || 0) + n;
    }
    this.refreshMenu();
  }

  /**
   * 网红评分：90 分以上是爆款（加声望 + 导流），70~89 算过关，
   * 70 以下挂差评（掉声望、赔公关费、明天客人变少）。
   */
  evaluateInfluencer(order, score, cx = VIEW.W / 2, cy = 300) {
    if (score >= 90) {
      const followers = 200 + Math.round((score - 90) * 60);
      this.hype = clamp(this.hype + 0.65, -1, 1);
      this.rep = clamp(this.rep + 7, 0, 100);
      const bonus = Math.round(20 + (score - 90) * 4);
      this.money += bonus;
      this.dayRevenue += bonus;
      this.influencerLog.push({ verdict: 'viral', score, text: `网红爆款：${followers} 人围观，+¥${bonus}` });
      this.popText('爆款！', cx, cy + 210, PALETTE.gold, 32, 2.2);
      this.popText(`+${followers} 围观 · +¥${bonus}`, cx, cy + 244, '#ffe0b8', 15, 2);
      this.fx.flash = 0.6;
      this.fx.flashColor = [1, 0.9, 0.55];
      this.audio.perfect();
      return;
    }
    if (score >= 70) {
      this.hype = clamp(this.hype + 0.15, -1, 1);
      this.rep = clamp(this.rep + 1, 0, 100);
      this.influencerLog.push({ verdict: 'ok', score, text: '网红给了个中评，流量小幅上涨' });
      this.popText('中评', cx, cy + 210, PALETTE.gold, 26, 1.8);
      return;
    }
    this.hype = clamp(this.hype - 0.5, -1, 1);
    this.rep = clamp(this.rep - 9, 0, 100);
    this.money -= 25;
    this.spent.emergency += 25;
    this.influencerLog.push({ verdict: 'bad', score, text: '网红发了差评：公关费 -¥25' });
    this.popText('差评！', cx, cy + 210, PALETTE.bad, 30, 2.2);
    this.popText('声望 -9 · 公关费 -¥25', cx, cy + 244, '#ff9f9f', 15, 2);
    this.fx.flash = 0.5;
    this.fx.flashColor = [1, 0.25, 0.2];
    this.audio.error();
  }

  /** 采购：买入一批（钱当场付，批次带自己的保质期） */
  buy(id, qty) {
    const item = INGREDIENTS[id];
    const n = Math.max(0, Math.round(qty));
    if (!item || !n) return 0;
    const cost = Math.round(item.price * n * 10) / 10;
    if (this.money < cost) {
      this.flashHint('钱不够，少订一点');
      this.audio.error();
      return 0;
    }
    this.money = Math.round((this.money - cost) * 10) / 10;
    this.spent.purchases = Math.round((this.spent.purchases + cost) * 10) / 10;
    addStock(this.inv, id, n, item.shelf);
    this.refreshMenu();
    this.audio.money();
    return cost;
  }

  /** 录用 / 解雇 */
  hire(candidate) {
    if (!candidate) return false;
    this.staff = [...this.staff, { ...candidate }];
    this._eff = null;
    this.audio.money();
    this.flashHint(`${candidate.name} 入职了（日薪 ¥${candidate.wage}）`);
    return true;
  }

  fire(staffId) {
    const e = this.staff.find((s) => s.id === staffId);
    if (!e) return false;
    this.staff = this.staff.filter((s) => s.id !== staffId);
    this._eff = null;
    this.flashHint(`${e.name} 已结清工资离职`);
    return true;
  }

  /** 今天的成本 / 净利（打烊时算一次） */
  finishFinance(bonus = 0) {
    const wages = dailyWages(this.staff);
    const rent = rentOf(this.day);
    this.money -= wages + rent;
    this.spent.wages = wages;
    this.spent.rent = rent;
    return dayCosts({
      revenue: this.dayRevenue,
      purchases: this.spent.purchases,
      wages,
      rent,
      emergency: this.spent.emergency,
      hiring: this.spent.hiring,
      waste: this.spent.waste,
      bonus,
    });
  }

  /**
   * 每日目标结算：判定 → 发现金与声望。
   * 奖金直接进账，财报里作为独立的收入行（不是营业流水）。
   */
  settleGoals() {
    const stats = goalStats({
      revenue: this.dayRevenue,
      accuracy: this.served ? this.scoreSum / this.served / 100 : 0,
      bestCombo: this.bestCombo,
      turnovers: this.restaurant?.turnovers || 0,
      lost: this.lost,
      served: this.served,
    });
    this.goals = checkGoals(this.goals, stats);
    const payout = goalPayout(this.goals, this.day);
    this.goalPayout = payout;
    this.money += payout.cash;
    this.rep = clamp(this.rep + payout.rep, 0, 100);
    if (payout.hit > 0) this.audio.perfect();
    else this.audio.error();
    return payout;
  }

  /* ------------------------------------------------------------ 更新 */

  update(dt) {
    this.time += dt;
    this.fx.shake = Math.max(0, this.fx.shake - dt * 3.2);
    this.fx.flash = Math.max(0, this.fx.flash - dt * 2.4);
    this.newOrderPulse = Math.max(0, this.newOrderPulse - dt * 2);
    this.hintLife = Math.max(0, this.hintLife - dt);
    this.xpFlash = Math.max(0, this.xpFlash - dt * 1.4);

    if (!this.running || this.paused) {
      this.fx.heat = lerp(this.fx.heat, 0.25, dt * 3);
      this.audio.setSizzle(0);
      if (!this.paused) this.updateEffects(dt);
      return;
    }

    this.elapsed += dt;
    // A single short grace period for a real delivery. Cancel and collect
    // again cannot reset it. Returning early puts the kitchen back in motion.
    const grace = Math.min(dt, this.handoff);
    this.handoff -= grace;
    if (grace && this.serving) {
      const held = this.queue.find(o => o.id === this.serving.orderId);
      if (held) held.graceUsed = (held.graceUsed || 0) + grace;
    }
    dt -= grace;
    const hot=this.mode==='solo' ? Math.min(dt,this.flame.left) : 0;
    this.flame.left=Math.max(0,this.flame.left-hot);
    this.passClock += dt - hot;
    const eff = this.effect;
    const cookRate = (1 / COOK_TIME) * (this.upgrades.fastGrill ? 1.45 : 1) * (1 + eff.cookBoost);
    let cookingCount = 0;

    for (const [i, patty] of this.grill.entries()) {
      if (!patty) continue;
      cookingCount += 1;
      const side = patty.active === 0 ? 'a' : 'b';
      const before = patty[side];
      const pressed = this.pressing(i);
      const afterHot = sear(before, hot, cookRate, pressed, true);
      patty[side] = Math.min(this.lesson === 0 ? .92 : 1.8, sear(afterHot, dt - hot, cookRate, pressed, false));
      if (before < .82 && patty[side] >= .82 && !eff.autoFlip) this.audio.ready();
    }

    // 厨师：自动翻面 + 自动起锅（雇了人才有这待遇，也是花钱买省心）
    if (eff.autoFlip) this.autoCookPatty(eff);

    // 水吧：注杯 → 满杯 → 溢出来
    for (const [type, d] of Object.entries(this.drinks)) {
      if (!d || d.ready) continue;
      d.fill = Math.min(1, d.fill+(dt+hot*1.25)/DRINK_TIME);
      if (d.fill >= 1) {
        d.ready = true;
        this.audio.ready();
        this.popText(`${DRINKS[type].name} 好了`, L.drink.x + 60, L.drink.y + 30, PALETTE.good, 13, 0.9);
      }
    }
    for (const [type, d] of Object.entries(this.drinks)) {
      if (!d || !d.ready) continue;
      d.hold = (d.hold || 0) + (dt-hot);
      if (!d.spilled && d.hold >= DRINK_OVERFLOW) {
        d.spilled = true;
        this.flashHint(`${DRINKS[type].name}放太久，溢出来了`);
        this.audio.error();
      }
    }

    // 炸篮：t 以「刚好」为 1，超过 1.7 自动糊掉倒掉
    for (let i = 0; i < FRY_SLOTS; i += 1) {
      const b = this.fryers[i];
      if (!b) continue;
      b.t = cookHeat(b.t,1/FRY_TIME,dt,hot,.97);

      // 进完美区响一声「叮」，只响一次 —— 两个炸篮同时到点也不会漏
      if (!b.rang && b.t >= 0.85) {
        b.rang = true;
        this.audio.fryReady();
        this.popText(`#${b.index + 1} 起锅`, L.fry.x + 70 + i * 130, L.fry.y + 46, PALETTE.good, 14, 0.95);
      }

      // 过了完美区就开始冒烟，提醒「再不管就废了」
      if (b.t > 1.2 && Math.random() < dt * 5) {
        this.particles.push({
          x: L.fry.x + 40 + i * 136 + Math.random() * 100,
          y: L.fry.y + 100,
          vx: (Math.random() - 0.5) * 10,
          vy: -18 - Math.random() * 16,
          life: 0.9, max: 0.9,
          color: 'rgba(130,118,110,0.3)',
          size: 8 + Math.random() * 8,
          smoke: true,
        });
      }

      if (b.t >= 1.7) {
        this.fryers[i] = null;
        this.audio.burn();
        this.flashHint(`#${b.index + 1} 的薯条炸糊了，只能倒掉`);
        this.fx.shake = Math.max(this.fx.shake, 0.25);
        for (let k = 0; k < 6; k += 1) {
          this.particles.push({
            x: L.fry.x + 70 + i * 130 + (Math.random() - 0.5) * 60,
            y: L.fry.y + 110,
            vx: (Math.random() - 0.5) * 20,
            vy: -26 - Math.random() * 26,
            life: 1.2, max: 1.2,
            color: 'rgba(120,110,105,0.55)',
            size: 10 + Math.random() * 10,
            smoke: true,
          });
        }
      }
    }

    // 交付后在前厅停留一会儿看客人入座，再自动回厨房
    if (this.serveReturn > 0) {
      this.serveReturn -= dt + grace;
      if (this.serveReturn <= 0 && this.view === 'lobby' && !this.restaurant.shopOpen) {
        this.view = 'kitchen';
        this.handoff = 0;
      }
    }

    // 前厅：顾客进店、走动、点单、就座
    this.restaurant.update(dt + grace);

    // 耐心（服务员在岗时消耗更慢，体现「有人帮忙盯着」）
    for (const order of [...this.queue]) {
      if (order.state !== 'waiting' || this.mode === 'practice') continue;
      // Race tickets are a finite set. Losing one would make reaching the target impossible.
      if(order.priorityLeft>0) order.priorityLeft=Math.max(0,order.priorityLeft-(dt-hot));
      order.patienceLeft = Math.max(0,order.patienceLeft - (dt-hot)*1000*eff.patienceDrain);
      const maxP = order.maxPatience || order.patience || 1;
      const ratio = (order.patienceLeft ?? maxP) / maxP;
      order.mood = clamp(ratio, 0, 1);
      if (order.patienceLeft <= 0 && this.mode === 'solo') this.customerLeave(order);
    }

    // 烤盘滋啦声
    this.sizzleTimer -= dt;
    if (this.sizzleTimer <= 0) {
      this.audio.setSizzle(cookingCount / GRILL_SLOTS + (this.press ? .5 : 0));
      this.sizzleTimer = 0.25;
      if (cookingCount > 0 && !this.is3d()) {
        this.grill.forEach((p, i) => {
          if (p && Math.random() < .6) this.addSmoke(i);
        });
      }
    }

    // 烤盘热度 → 着色器
    const targetHeat = 0.25 + (cookingCount / GRILL_SLOTS) * 1.15 + (hot>0?.52:0);
    this.fx.heat = lerp(this.fx.heat, targetHeat, dt * 2);
    this.fx.chroma = 0.02 + this.fx.shake * 0.24;
    this.fx.mood = lerp(this.fx.mood, 0.35 + (this.rep / 100) * 0.65, dt * 0.8);

    this.updateEffects(dt);

    // 一天结束（前厅也清空了才算）
    if (!this.dayOver && this.mode === 'solo' &&
        this.queue.length === 0 && this.reserved === 0 && this.restaurant.pending === 0 &&
        this.served + this.lost >= this.target) {
      this.dayOver = true;
      this.running = false;
      this.restaurant.clear();
      // 打烊结算：食材过期报废 → 目标奖金 → 扣人工与房租 → 出财务报表
      const aged = ageInventory(this.inv);
      this.spent.waste = aged.value;
      // 顺序有讲究：先结算目标（奖金进账、声望变化），再扣工资房租，
      // 否则「差一点就够付房租」的目标奖金会被排到房租后面，判定破产时看不出来
      const payout = this.settleGoals();
      this.lastFinance = this.finishFinance(payout.cash);
      this.addXp(dayXp({ served: this.served, lost: this.lost, day: this.day }));

      // 真倒闭：现金付不出、或声望归零。这时候不再给「继续营业」的机会
      const verdict = assessBusiness({ money: this.money, rep: this.rep });
      if (verdict.bankrupt) {
        this.bankrupt = verdict;
        this.onBankrupt(this.summary());
        return;
      }

      this.onDayEnd(this.summary());
    }
  }

  summary() {
    const n = Math.max(1, this.stat.n);
    const baskets = this.stat.baskets ?? this.stat.n;
    const cups = this.stat.cups ?? this.stat.n;
    return {
      day: this.day,
      money: this.money,
      rep: Math.round(this.rep),
      served: this.served,
      lost: this.lost,
      score: this.scoreSum,
      bestCombo: this.bestCombo,
      perfects: this.perfects,
      fireUps: this.flame.uses,
      goldTickets: this.flame.specials,
      goldBonus: this.flame.specials*PRIORITY_BONUS,
      freshCount: this.freshCount,
      freshMoney: this.freshMoney,
      accuracy: this.served ? this.scoreSum / this.served / 100 : 0,
      // 分项平均分：结算页用它告诉玩家「是汉堡叠错了，还是薯条炸糊了」
      breakdown: {
        burger: Math.round((this.stat.seq / n) * 100),
        patty: Math.round((this.stat.patty / n) * 100),
        fries: baskets ? Math.round(this.stat.fries / baskets * 100) : null,
        drink: cups ? Math.round(this.stat.drink / cups * 100) : null,
        speed: Math.round((this.stat.speed / n) * 100),
      },
      finance: this.lastFinance || dayCosts({ revenue: this.dayRevenue }),
      // 每日目标：达标情况与奖金，结算页直接用
      goals: this.goals,
      goalPayout: this.goalPayout,
      bankrupt: this.bankrupt,
      warn: warnLevel({ money: this.money, rep: this.rep, day: this.day }),
      influencer: this.influencerLog,
      hype: Math.round(this.hype * 100) / 100,
      staff: this.staff.map((e) => ({ name: e.name, role: e.role, wage: e.wage })),
      stockDays: inventoryValue(this.inv),
      durationMs: Math.round(this.elapsed * 1000),
      turnovers: this.restaurant?.turnovers || 0,
      takeaway: this.takeawayServed,
      level: this.level,
      xp: this.xp,
      xpTarget: this.xpTarget,
      xpGain: this.xpGainRun,
      leveledToday: this.leveledToday,
      title: this.title,
      decorSets: setProgress(this.decor).filter((s) => s.complete).map((s) => s.name),
      upgrades: Object.entries(this.upgrades).filter(([, v]) => v).map(([k]) => k),
    };
  }

  addSmoke(slot) {
    const cx = this.slotX(slot);
    this.particles.push({
      x: cx + (Math.random() - 0.5) * 40,
      y: L.plate.y + 120,
      vx: (Math.random() - 0.5) * 18,
      vy: -30 - Math.random() * 30,
      life: 1.4,
      max: 1.4,
      color: 'rgba(255,235,210,0.5)',
      size: 12 + Math.random() * 14,
      smoke: true,
    });
  }

  updateEffects(dt) {
    for (const e of this.effects) {
      e.life -= dt;
      e.y += (e.vy || 0) * dt;
    }
    this.effects = this.effects.filter((e) => e.life > 0);
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.smoke ? 12 : 240) * dt;
      p.vx *= 0.99;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  action(id, index, text, good = true) {
    this.actionFx = this.actionFx.filter(f => this.time - f.t < .8 && (f.id !== id || f.index !== index));
    this.actionFx.push({ id, index, text, good, t: this.time });
  }

  popText(str, x, y, color, size = 18, life = 1) {
    this.effects.push({ str, x, y, color, size, life, max: life, vy: -34 });
  }

  flashHint(str, silent = false) {
    this.hint = str;
    const inline = this.running && !this.phone && !this.paused && !this.restaurant?.shopOpen;
    this.hintLife = silent || inline ? 2.2 : 0;
    if (!silent && !inline) this.onToast?.(str);
  }

  slotX(i) {
    const pad = 18;
    const usable = L.plate.w - pad * 2;
    return L.plate.x + pad + usable * ((i + 0.5) / GRILL_SLOTS);
  }

  /* ------------------------------------------------------------ 渲染 */

  render(ctx) {
    this.hits = [];
    if (this.phone) {
      drawCounterBase(ctx, this.phone);
      drawPortrait(ctx,this);
      feedback(ctx,this);
      return;
    }
    const shakeAmp = this.fx.shake * 7;
    ctx.save();
    if (shakeAmp > 0.2) {
      ctx.translate(
        Math.sin(this.time * 61) * shakeAmp,
        Math.cos(this.time * 53) * shakeAmp
      );
    }
    drawCounterBase(ctx);
    if (this.view === 'lobby') {
      this.restaurant.render(ctx, this.hits);
      drawTickets(ctx, this, { x: 962, y: 78, w: 300, h: 664 });
      drawHeader(ctx, this);
      this.drawParticles(ctx);
      this.drawEffects(ctx);
      // 装修是模态层：画在 HUD / 小票之上，并且只保留商店自己的热区，
      // 否则小票卡片会盖住右上角的关闭按钮，点上去变成「选单」——就是之前卡在装修里的原因。
      if (this.restaurant.shopOpen) {
        this.restaurant.drawShop(ctx, this.hits);
        this.hits = this.hits.filter((h) => (
          h.id === 'r:shop' || String(h.id).startsWith('r:buy:')
        ));
      }
    } else {
      if (this.is3d()) this.scene3d.renderKitchen(ctx,this);
      drawTickets(ctx, this, L.tickets);
      drawKitchen(ctx, this, L);
      drawHeader(ctx, this);
      this.drawParticles(ctx);
      this.drawEffects(ctx);
      this.drawDrag(ctx);
    }
    ctx.restore();
    if (this.view==='lobby' && !this.serving && !this.restaurant.shopOpen &&
        (!this.receipt || this.time-this.receipt.t > 1.86)) this.drawHint(ctx);
    feedback(ctx,this);
    if (this.paused) this.drawPause(ctx);
  }

  /** 当天目标的实时快照：HUD、经营面板、结算页共用同一套判定 */
  goalSnapshot() {
    if (!this.goals?.length) return [];
    const stats = goalStats({
      revenue: this.dayRevenue,
      accuracy: this.served ? this.scoreSum / this.served / 100 : 0,
      bestCombo: this.bestCombo,
      turnovers: this.restaurant?.turnovers || 0,
      lost: this.lost,
      served: this.served,
    });
    return checkGoals(this.goals, stats);
  }

  /** 现金还撑不撑得住（HUD 变色 + 经营面板预警共用） */
  get cashWarn() {
    return warnLevel({ money: this.money, rep: this.rep, day: this.day });
  }

  togglePause() {
    if (!this.running) return;
    this.pointerCancel();
    this.paused = !this.paused;
    if (this.paused) this.audio.setSizzle(0);
    this.audio.click();
  }

  /** 打开经营面板（采购 / 员工 / 账本），对战模式不开放 */
  toggleManage() {
    if (this.mode !== 'solo') {
      this.flashHint('经营面板仅在营业时开放');
      this.audio.error();
      return;
    }
    this.audio.click();
    this.onManage(this);
  }

  drawPause(ctx) {
    ctx.save();
    ctx.fillStyle = '#21131999';
    ctx.fillRect(0,0,VIEW.W,VIEW.H);
    box(ctx,426,288,428,190,colors.paper,24,colors.ink,4);
    label(ctx,'暂停休息',640,337,29,colors.ink,'center');
    label(ctx,this.mode === 'duel' ? '对手仍可继续出餐' : '烤台和顾客等待时间都已暂停',640,390,16,colors.soft,'center');
    label(ctx,'轻点画面或按 Esc 继续',640,438,17,colors.teal,'center');
    ctx.restore();
  }

  is3d() {
    if (this.phone || !this.use3d) return false;
    if (this.scene3d) return true;
    if (!canUseWebGL2()) {
      this.unavailable3d();
      return false;
    }
    if (!this.loading3d) {
      this.loading3d = true;
      sceneModule ??= import('./scene3d.js');
      sceneModule.then(({Scene3d})=>{
        if (this.use3d && !this.scene3d && !this.phone) {
          this.scene3d = new Scene3d(this);
        }
      }).catch(err=>{
        console.warn('[3d] 初始化失败，回退到手绘模式',err);
        sceneModule = null;
        this.unavailable3d();
      }).finally(()=>{ this.loading3d=false; });
    }
    return false;
  }

  unavailable3d() {
    this.use3d = false;
    localStorage.setItem('burgeria.3d','off');
    this.flashHint('当前设备无法启动 3D，已切换到手绘模式');
  }

  toggle3d() {
    this.pointerCancel();
    this.use3d = !this.use3d;
    localStorage.setItem('burgeria.3d', this.use3d ? 'on' : 'off');
    if (this.use3d) this.is3d();
    if (this.use3d || canUseWebGL2()) this.flashHint(this.use3d ? this.view==='lobby' ? '3D 前厅 · 在地面左右拖动旋转视角' : '3D 厨房 · 左右拖动盘中的汉堡' : '已切换到手绘模式');
    this.audio.click();
  }

  /** 烤位中心：3D 模式下由三维投影反推，让标签与热区贴着肉饼 */
  slotPos(i) {
    if (this.is3d()) return this.scene3d.grillSlotPos(i);
    return { x: this.slotX(i), y: L.plate.y + 112 };
  }

  drawDrag(ctx) {
    const d = this.drag;
    if (!d || (d.mode==='cooked' && !d.moved)) return;
    // 切换工位时取消拖动，前厅不画落点环。
    if (this.view !== 'kitchen') return;
    const z = this.assemblyZone();
    const padY = z.top + 2;

    if (d.mode === 'cooked') {
      for (const h of this.hits.filter(h=>h.id==='ticket')) {
        const o=this.queue[h.index];
        if (!o) continue;
        const plan=planBurger(o,this.stackOfOrder(o.id));
        if (plan.canAddPatty) {
          const inside=this.inRect(d.x,d.y,h.x,h.y,h.w,h.h);
          box(ctx,h.x,h.y,h.w,h.h,inside?'#55ecb967':null,12,colors.teal,inside?5:3);
        }
      }
    }
    if (d.mode === 'squeeze') {
      // 已经挤出来的那一段：从中间往两边长，和 3D 里那条酱线同一个比例
      // （3D 模式下酱线本身就在模型上长出来，再画一遍就重了）
      const half = this.is3d() ? 0 : z.halfW * 1.05 * d.coverage;
      if (half > 2) {
        ctx.save();
        ctx.strokeStyle = '#f0873a';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const n = 10;
        for (let i = 0; i <= n; i += 1) {
          const px = z.cx - half + (half * 2 * i) / n;
          const py = padY - 4 + (i % 2 ? -3.4 : 3.4);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.quadraticCurveTo(px - (half * 2) / n / 2, py, px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
      // 覆盖度条：贴在窗口下沿，挤够 100% 是绿的
      const barW = z.halfW * 2.1;
      const barX = z.cx - barW / 2;
      const barY = z.y1 - 6;
      roundRect(ctx, barX, barY, barW, 5, 2.5);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fill();
      roundRect(ctx, barX, barY, barW * d.coverage, 5, 2.5);
      ctx.fillStyle = d.coverage > 0.72 ? PALETTE.good : PALETTE.accent2;
      ctx.fill();
      text(ctx, `酱 ${Math.round(d.coverage * 100)}%`, z.cx, barY - 9, {
        size: 9.5, align: 'center', color: d.coverage > 0.72 ? PALETTE.good : '#ffcf9a',
      });
    } else {
      // 落点环：把「面包有多大」直接画出来，偏了多少一眼看得见
      const inside = d.x > z.x0 && d.x < z.x1 && d.y > z.y0 && d.y < z.y1;
      ctx.save();
      // 场景本身是暖黄的一片，暖色标记会糊进面包里 —— 落点一律用「白线 + 黑描边」压出来
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 5;
      ctx.setLineDash(inside ? [7, 5] : [2, 6]);
      ctx.strokeStyle = inside ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.2)';
      ctx.lineWidth = inside ? 1.8 : 1.4;
      ctx.beginPath();
      ctx.ellipse(z.cx, padY, z.halfW, z.halfW * 0.36, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      if (inside) {
        const off = clamp((d.x - z.cx) / z.halfW, -1, 1);
        const good = Math.abs(off) < 0.24;
        const tone = good ? PALETTE.good : Math.abs(off) > 0.62 ? PALETTE.bad : PALETTE.gold;
        const dx = z.cx + off * z.halfW;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 6;
        // 从指针垂到落点的一条虚线 + 落点心
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255,255,255,0.72)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(dx, Math.min(padY - 14, d.y + 14));
        ctx.lineTo(dx, padY - 6);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(dx, padY - 6, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10,7,8,0.88)';
        ctx.fill();
        ctx.strokeStyle = tone;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 手上的东西：画在指针下方一点，像拎着
    ctx.save();
    ctx.translate(d.x, d.y + 16);
    ctx.rotate(Math.sin(this.time * 3) * 0.12);
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    drawIcon(ctx, d.type, 0, 0, 34);
    ctx.restore();
    // 3D 模式下面包上已经有落点环 / 酱线 / 覆盖度条了，文字只留 2D
    if (!this.is3d()) {
      const labelY = Math.min(d.y + 42, z.y1 + 4);
      text(ctx, d.mode === 'squeeze' ? '按住拖过面包' : '松手放下', d.x, labelY, {
        size: 9.5, align: 'center', color: 'rgba(255,235,210,0.7)',
      });
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      const a = clamp(p.life / p.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = a * (p.smoke ? 0.5 : 0.95);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (p.smoke ? 1 + (1 - a) * 1.8 : 1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawEffects(ctx) {
    for (const e of this.effects) {
      const a = clamp(e.life / e.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 8;
      text(ctx, e.str, e.x, e.y, { size: e.size, color: e.color, align: 'center', weight: 800 });
      ctx.restore();
    }
  }

  drawHint(ctx) {
    if (this.hintLife <= 0) return;
    const a = Math.min(1, this.hintLife / 0.5);
    ctx.save();
    ctx.globalAlpha = a;
    const w = Math.max(300, this.hint.length * 15 + 36);
    const x = VIEW.W / 2 - w / 2;
    const y = 78;
    roundRect(ctx, x, y, w, 40, 20);
    ctx.fillStyle = '#40252bf2';
    ctx.fill();
    text(ctx, this.hint, VIEW.W / 2, y + 21, { size: 14, align: 'center', weight: 700 });
    ctx.restore();
  }

  /* ------------------------------------------------------------ 交互 */

  inRect(px, py, x, y, w, h) {
    return px >= x && px <= x + w && py >= y && py <= y + h;
  }

  pointerDown(x, y) {
    this.pointer.x = x;
    this.pointer.y = y;
    if (this.paused) {
      this.togglePause();
      return;
    }
    if (!this.running) return;
    for (let i = this.hits.length - 1; i >= 0; i -= 1) {
      const h = this.hits[i];
      if (h.disabled) continue;
      if (this.inRect(x, y, h.x, h.y, h.w, h.h)) {
        this.dispatch(h);
        return;
      }
    }
    if (!this.is3d() || this.restaurant.shopOpen || this.drag || this.press) return;
    if (this.view==='lobby' && this.inRect(x,y,20,74,930,666)) {
      this.turning={type:'lobby',start:x,offset:this.scene3d.yaw};
    } else if (this.view==='kitchen' && this.inRect(x,y,348,476,315,246)) {
      this.turning={type:'board',start:x,offset:this.scene3d.station.spin||0};
    }
  }

  pointerMove(x, y) {
    if (this.turning) {
      const {type,start,offset}=this.turning;
      const delta=x-start;
      if(type==='lobby') this.scene3d.yaw=clamp(offset-delta*.0011,-.18,.18);
      else this.scene3d.station.spin=offset+delta*.015;
    }
    this.pointer.x = x;
    this.pointer.y = y;
    // After pressing the second side, lift as soon as the player pulls away.
    // They can see the patty and compatible tickets before letting go.
    const hold=this.press;
    if (hold?.source==='pointer' && hold.side===1 && !this.paused &&
        Math.hypot(x-hold.x,y-hold.y)>26) {
      const p=this.grill[hold.i];
      if (p?.id===hold.id && p.b>=GREEN) {
        this.clickGrillSlot(hold.i);
        this.grabCooked(hold.id,true);
        if(this.drag) this.drag.moved=true;
      }
    }
    const d = this.drag;
    if (!d) return;
    d.x = x;
    d.y = y;
    if (Math.hypot(x - d.ox,y - d.oy) >= 9) d.moved = true;
    if (d.mode === 'squeeze') this.squeezeAt(x, y);
  }

  /** 松手：拖拽中的配料就地落位 / 结束挤酱 */
  pointerUp(x, y) {
    this.turning=null;
    this.endPress('pointer');
    if (this.drag) this.endDrag(x, y);
  }

  /** 被打断时取消手势。已下锅的食材仍在原工位。 */
  pointerCancel() {
    this.turning = null;
    this.press = null;
    this.drag = null;
  }

  dispatch(hit) {
    const { id } = hit;
    if (id === 'ticket') {
      this.pointerCancel();
      this.clearArm = 0;
      this.selected = hit.index;
      this.audio.click();
    } else if(id==='fire') {
      this.fireUp();
    } else if (id === 'grill') {
      this.beginPress(hit.index);
    } else if (id === 'tray') {
      const patty = this.tray[hit.index];
      if (patty) this.grabCooked(patty.id);
    } else if (id === 'fry') {
      this.clickFry(hit.index);
    } else if (id === 'drink') {
      this.clickDrink(hit.type);
    } else if (id === 'retryPractice' && this.mode === 'practice') {
      this.startPractice(this.lesson);
    } else if (id === 'manage') {
      this.toggleManage();
    } else if (id === 'rawPatty') {
      this.addRawPatty();
    } else if (id === 'serve') {
      this.startServe();
    } else if (id === 'undo') {
      this.undo();
    } else if (id === 'clear') {
      this.armClear();
    } else if (id === 'toggleAudio') {
      this.audio.setEnabled(!this.audio.enabled);
      localStorage.setItem('burgeria.sound', this.audio.enabled ? 'on' : 'off');
    } else if (id === 'pause') {
      this.togglePause();
    } else if (id === 'toggle3d') {
      this.toggle3d();
    } else if (id === 'quality') {
      this.quality = this.quality > 0.5 ? 0.5 : 1;
      if (this.quality===1 && this.scene3d) this.scene3d.lite=false;
      this.flashHint(this.quality > 0.5 ? '画质：高清（含 Bloom）' : '画质：流畅（关闭 Bloom）');
    } else if (id === 'quit') {
      this.running = false;
      this.onQuit(this.summary());
    } else if (id === 'view') {
      this.setView(this.view === 'lobby' ? 'kitchen' : 'lobby');
    } else if (id.startsWith('r:')) {
      this.restaurant.dispatch(id, hit);
    } else if (id.startsWith('shelf:')) {
      // 松手时区分轻点添加与手动拖拽。
      this.beginDrag(id.slice(6), this.pointer.x, this.pointer.y);
    }
  }

  key(code, key) {
    if (!this.running) return false;
    if (key === 'Escape') {
      // 装修是模态层，Esc 先关它，别直接弹暂停菜单
      if (this.restaurant?.shopOpen) {
        this.restaurant.shopOpen = false;
        this.audio.click();
        return true;
      }
      this.togglePause();
      return true;
    }
    if (this.paused) return false;
    if (this.restaurant?.shopOpen) return false;
    if (this.serving && key === ' ') return this.handTo(this.serving.customerId);
    if (this.serving && key!=='Tab') return false;
    if (key === 'Tab') {
      if (this.serving) {
        this.cancelServe();
        return true;
      }
      this.setView(this.view === 'lobby' ? 'kitchen' : 'lobby');
      return true;
    }
    if (this.view !== 'kitchen') return false;
    if (['KeyJ','KeyK','KeyL','Semicolon'].includes(code)) {
      this.beginPress(['KeyJ','KeyK','KeyL','Semicolon'].indexOf(code), code);
      return true;
    }
    if (code === 'KeyQ' || code === 'KeyE') {
      if (this.queue.length) this.dispatch({id:'ticket',index:(this.selected + (code === 'KeyE' ? 1 : -1) + this.queue.length) % this.queue.length});
      return true;
    }
    if (code === 'KeyT') { this.takeTray(0); return true; }
    if(code==='KeyF' && this.mode==='solo' && this.view==='kitchen') {
      this.fireUp();
      return true;
    }
    const n = Number(key);
    if (n >= 1 && n <= this.availableToppings.length) {
      const type=this.availableToppings[n-1];
      this.pushLayer(type, SPREAD_TYPES.includes(type) ? {coverage:.86,align:.93} : {align:.95});
      return true;
    }
    if (key === ' ') {
      if (this.serving) return true;
      this.startServe();
      return true;
    }
    if (key === 'z' || key === 'Z') {
      this.undo();
      return true;
    }
    if (key === 'r' || key === 'R') {
      this.addRawPatty();
      return true;
    }
    return false;
  }
}
