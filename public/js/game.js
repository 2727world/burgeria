/**
 * 游戏核心：订单队列 / 烤制 / 装配 / 评分 / 天数循环 / 对战模式
 * 坐标系统一为 1280×760 的逻辑分辨率。
 */
import { stackOf, lcsLength, makeOrderSeries, LAYERS, SHELF, unlockedShelf, mulberry32 } from './shared/recipes.js';
import {
  INGREDIENTS, DRINKS, DRINK_IDS, ROLES, starterStock, infiniteStock, stockOf, freshnessOf,
  takeStock, ageInventory, inventoryValue, orderIngredients, staffEffects as computeStaff,
  dailyWages, dayCosts, rentOf, addStock, ingredientOfLayer,
} from './shared/business.js';
import { dayXp, gainXp, levelPerks, levelProgress, serveXp, titleOf, xpNeed } from './shared/progress.js';
import { makeDayGoals, checkGoals, goalStats, goalPayout, assessBusiness, warnLevel } from './shared/goals.js';
import {
  PALETTE, roundRect, panel, text, drawLayer, drawMiniBurger, drawIcon,
  drawIngredientChip, drawPatty, drawCustomer, layerName,
} from './art.js';
import { Restaurant } from './restaurant.js';
import { DECOR_BY_ID, decorEffects, setProgress } from './decor.js';
import { Scene3d } from './scene3d.js';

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

function donenessLabel(p) {
  if (p < 0.32) return { label: '生', color: '#ff9f9f' };
  if (p < 0.62) return { label: '半熟', color: '#ffc46b' };
  if (p < 0.82) return { label: '刚好', color: PALETTE.good };
  if (p <= 1.06) return { label: '完美', color: PALETTE.good };
  if (p < 1.3) return { label: '过火', color: '#ffab6b' };
  return { label: '焦了', color: PALETTE.bad };
}

/** 薯条熟度 t：1 = 刚好；和肉饼一样给一段「完美」宽容区 */
function friesQuality(t) {
  if (t <= 0) return 0;
  if (t < 0.5) return (t / 0.5) * 0.55;          // 还没熟透
  if (t < 0.85) return 0.55 + ((t - 0.5) / 0.35) * 0.45;
  if (t <= 1.08) return 1;
  return Math.max(0, 1 - (t - 1.08) * 1.5);        // 越炸越黑
}

function friesLabel(t) {
  if (t < 0.3) return { label: '下锅', color: 'rgba(230,215,190,0.55)' };
  if (t < 0.62) return { label: '还软', color: '#ffd79a' };
  if (t < 0.85) return { label: '快好了', color: '#ffc46b' };
  if (t <= 1.08) return { label: '金黄！起锅', color: PALETTE.good };
  if (t < 1.45) return { label: '过火了', color: '#ffab6b' };
  return { label: '糊了', color: PALETTE.bad };
}

/** 薯条颜色：从生白 → 浅金 → 深金 → 焦褐 */
const FRY_STOPS = [
  [0, [246, 231, 190]],
  [0.55, [242, 205, 113]],
  [1, [233, 160, 47]],
  [1.3, [165, 103, 31]],
  [1.7, [47, 28, 18]],
];
function friesColor(t) {
  const v = clamp(t, 0, 1.7);
  for (let i = 1; i < FRY_STOPS.length; i += 1) {
    const [p1, c1] = FRY_STOPS[i];
    const [p0, c0] = FRY_STOPS[i - 1];
    if (v <= p1) {
      const k = (v - p0) / Math.max(1e-4, p1 - p0);
      return `rgb(${c0.map((c, j) => Math.round(c + (c1[j] - c) * k)).join(',')})`;
    }
  }
  return 'rgb(47,28,18)';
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
    this.running = false;
    this.day = 1;
    this.money = 0;
    this.rep = 72;
    this.combo = 0;
    this.bestCombo = 0;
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
    this.use3d = localStorage.getItem('burgeria.3d') !== 'off';
    this.scene3d = null;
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
    this.stat = { seq: 0, patty: 0, fries: 0, drink: 0, speed: 0, n: 0 };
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

  /**
   * 两位客人之间隔多久：
   * 老版本是 2.6~4.8s，三张单瞬间就满了 —— 玩家还没烤完第一片饼就被告知"又来一单"。
   * 现在按天给到店间隔，第一天 17s 够从容做完一单，后期逐天加快到 8.5s。
   * 网红的流量（hype）会在这个基础上再开/关水龙头。
   */
  arrivalGap() {
    if (this.mode === 'duel') return 7;
    const base = Math.max(8.5, 17 - (this.day - 1) * 1.6);
    return clamp(base * (1 - this.hype * 0.28), 5.5, 26);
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
    this.view = v;
    this.audio.click();
    if (v === 'lobby' && this.restaurant) this.restaurant.shopOpen = false;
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
    this.queue.push(order);
    w.reserved = null;
    this.reserved = Math.max(0, this.reserved - 1);
    this.newOrderPulse = 1;
    this.audio.bell();
    return order;
  }

  /** 装修：买家具 */
  buyDecor(id) {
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
    this.pending = makeOrderSeries(seed, this.target + 4, {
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

  startDuel({ orders, target, opponent }) {
    const carry = { money: this.money, rep: this.rep, upgrades: this.upgrades, decor: this.decor };
    this.reset();
    this.mode = 'duel';
    this.money = carry.money;
    this.rep = carry.rep;
    this.upgrades = carry.upgrades;
    this.decor = { ...carry.decor };
    this.shelf = unlockedShelf(1);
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

  addRawPatty() {
    const idx = this.grill.findIndex((s) => s === null);
    if (idx < 0) {
      this.flashHint('烤台满了');
      this.audio.error();
      return;
    }
    this.ensureStock('patty');
    this.pattySeq += 1;
    this.grill[idx] = { id: this.pattySeq, a: 0, b: 0, active: 0, flipped: false, born: this.elapsed };
    this.audio.click();
  }

  /** 取用一份食材：没货就当场加急调一份（收加急费），不卡流程 */
  ensureStock(id) {
    if (!id || this.mode === 'duel') return true;
    if (this.stock(id) > 0) return true;
    addStock(this.inv, id, 1);
    this.emergency(id);
    return false;
  }

  clickGrillSlot(i) {
    const patty = this.grill[i];
    if (!patty) {
      this.addRawPatty();
      return;
    }
    const q = this.pattyQuality(patty);

    if (!patty.flipped) {
      patty.flipped = true;
      patty.active = 1;
      this.audio.flip();
      this.popText(`翻面！`, L.plate.x + 60 + i * 135, L.plate.y + 30, PALETTE.gold, 16, 0.8);
      this.fx.shake = Math.max(this.fx.shake, 0.25);
      return;
    }

    if (q < 0.2) {
      this.grill[i] = null;
      this.audio.burn();
      this.popText('焦了，丢掉', L.plate.x + 60 + i * 135, L.plate.y + 30, PALETTE.bad, 16, 0.9);
      this.fx.shake = Math.max(this.fx.shake, 0.4);
      this.fx.flash = 0.25;
      this.fx.flashColor = [1, 0.3, 0.2];
      return;
    }

    this.pullPatty(i, q);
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
    this.tray.push({ id: patty.id, quality, cook: patty.b });
    this.audio.ready();
    if (quality > 0.92) this.popText('完美肉饼', L.plate.x + 60 + i * 135, L.plate.y + 24, PALETTE.good, 16, 0.9);
    else this.popText('出餐', L.plate.x + 60 + i * 135, L.plate.y + 24, PALETTE.text, 15, 0.7);
    return true;
  }

  /** 厨师自动流程：到火候翻面，第二面熟了直接进保温盘 */
  autoCookPatty(eff) {
    for (let i = 0; i < GRILL_SLOTS; i += 1) {
      const patty = this.grill[i];
      if (!patty) continue;
      if (!patty.flipped) {
        if (patty.a >= 0.9) {
          patty.flipped = true;
          patty.active = 1;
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
      if (order.friesReady) {
        this.flashHint(`#${order.index + 1} 的薯条已经炸好了`);
        this.audio.error();
        return;
      }
      if (this.fryers.some((b) => b && b.orderId === order.id)) {
        this.flashHint(`#${order.index + 1} 的薯条正在炸`);
        return;
      }
      this.ensureStock('potato');
      this.fryers[i] = { orderId: order.id, index: order.index, t: 0 };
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
    target.friesDone = { quality: q };
    const px = L.fry.x + 70 + i * 130;
    if (q >= 0.92) {
      this.audio.ready();
      this.popText('薯条金黄', px, L.fry.y + 46, PALETTE.good, 15, 0.9);
    } else {
      this.audio.click();
      this.popText(q > 0.45 ? '薯条偏软' : '薯条糊了', px, L.fry.y + 46,
        q > 0.45 ? PALETTE.gold : PALETTE.bad, 15, 1);
    }
  }

  /* ------------------------------------------------------------ 装配 */

  /** 小票要求与当前堆叠的第一处不符；前缀全对时返回「下一层」的索引 */
  firstMismatch() {
    const order = this.activeOrder;
    if (!order) return -1;
    const need = stackOf(order.recipe);
    for (let i = 0; i < Math.max(need.length, this.stack.length); i += 1) {
      if (need[i] !== this.stack[i]?.type) return i;
    }
    return need.length;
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

  pushLayer(type, extra = {}) {
    if (this.stack.length >= MAX_STACK) {
      this.flashHint('汉堡太高了');
      return false;
    }
    this.ensureStock(ingredientOfLayer(type));
    this.stack.push({ type, ...extra });
    this.audio.add();
    return true;
  }

  /* -------------------------------------------------- 手动落位 / 挤酱 */

  /**
   * 装配台的「可落点」区域。2D 和 3D 走同一套判定：
   * 3D 时用相机把汉堡底座投回屏幕，2D 时就是画面上那一摞的位置。
   */
  assemblyZone() {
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
        halfW: a.r * 1.25,
        x0: cx - a.r * 1.7, x1: cx + a.r * 1.7,
        y0: rect.y + rect.h * 0.2, y1: rect.y + rect.h - 4,
      };
    }
    const cx = b.x + 148;
    const lh = this.stack.length > 8 ? 16 : 19;
    const baseY = b.y + b.h - 26;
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
      type, x, y, ox: x, oy: y,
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
    const inside = x > z.cx - z.halfW * 1.15 && x < z.cx + z.halfW * 1.15
      && y > z.top - 20 && y < z.baseY + 14;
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

  /** 松手：落在汉堡上才算放好；落在别处既不扣料也不加层 */
  endDrag(x, y) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;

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
    this.stack.pop();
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

  takeTray(i) {
    const patty = this.tray[i];
    if (!patty) return;
    this.tray.splice(i, 1);
    this.pushLayer('patty', { quality: patty.quality, cook: patty.cook });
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
    if (cur && cur.orderId === order.id && cur.ready) {
      this.flashHint(`${DRINKS[type].name}已经倒好了`);
      return;
    }
    this.ensureStock(type);
    this.drinks[type] = { fill: 0, orderId: order.id, ready: false, spilled: false };
    this.audio.click();
    this.popText(`接${DRINKS[type].name}`, L.drink.x + 60, L.drink.y + 30, '#ffe0b8', 13, 0.9);
  }

  /* ------------------------------------------------------------ 出餐 */

  /** 出餐前置检查：返回「还差什么」，空串表示可以端走了 */
  serveBlock() {
    const order = this.activeOrder;
    if (!order) return '现在没有待做的单';
    if (!this.stack.length) return '先做一个汉堡';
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
    this.serving = { orderId: order.id, customerId: order.customerId };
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
    this.serveReturn = 1.9;
    return true;
  }

  cancelServe() {
    if (!this.serving) return false;
    this.serving = null;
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
      seq: 40,
      patty: 20,
      speed: 18,
      fries: order.fries ? 12 : 0,
      drink: order.drink ? 10 : 0,
    };
    const total = w.seq + w.patty + w.speed + w.fries + w.drink;
    // 落位系数：层叠得正不正、酱挤得匀不匀 —— 满分那条路必须真的拖到中间，
    // 但权重压得轻（最多扣 3 分左右），别让「菜谱对了却因为手抖」变成劝退。
    const alignQ = stack.length
      ? stack.reduce((sum, layer) => sum + (layer.align ?? 1), 0) / stack.length
      : 1;
    const seqPart = w.seq * (exact ? 1 : Math.pow(match, 1.7)) * (0.86 + 0.14 * alignQ);
    const pattyPart = w.patty * (order.pattyCount ? clamp(patties.length / order.pattyCount, 0, 1) * pattyQ : 1);
    const friesPart = w.fries * friesQ;
    const drinkPart = w.drink * drinkQ;
    const speedPart = w.speed * timeRatio;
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
    this.stat.fries += order.fries ? friesQ : 1;
    this.stat.drink += order.drink ? drinkQ : 1;
    this.stat.speed += timeRatio;
    this.stat.n += 1;

    const streak = score >= 85 ? this.combo + 1 : 0;
    const comboTip = this.mode === 'solo' && streak > 1
      ? Math.min(0.1, (streak - 1) * 0.02)
      : 0;
    const tipMult = (1 + (this.upgrades.secretSauce ? 0.5 : 0))
      * (1 + this.bonus.tip)
      * (1 + this.effect.tip)
      * (1 + comboTip);
    const pay = Math.round((8 + order.reward * (0.35 + score / 100)) * tipMult);
    this.money += pay;
    this.dayRevenue += pay;
    this.served += 1;
    this.scoreSum += score;
    // 用掉的食材从库存里扣（先进先出），同一天缺货的份数走加急费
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

    this.lastResult = { score, exact, pay, order, need, got };

    // 视觉反馈：在前厅交付时，分数要飘在前厅中间（厨房的坐标玩家看不到）
    const lobby = this.view === 'lobby';
    const boardCx = lobby ? 480 : L.board.x + L.board.w / 2;
    const boardY = lobby ? 218 : L.board.y;
    this.popText(`+¥${pay}`, boardCx, boardY + 108, PALETTE.gold, 30, 1.2);
    this.popText(`+${gained.gained} XP`, boardCx + 152, boardY + 108, '#9fdcff', 15, 1.1);
    if (comboTip > 0) this.popText(`连击小费 +${Math.round(comboTip * 100)}%`, boardCx + 190, boardY + 120, PALETTE.gold, 14, 1.1);
    this.popText(`${score} 分`, boardCx, boardY + 156, score >= 85 ? PALETTE.good : score >= 60 ? PALETTE.text : PALETTE.bad, 22, 1.2);
    if (exact && score >= 95) this.popText('完美出餐！', boardCx, boardY + 182, PALETTE.gold, 26, 1.5);
    else if (!exact) this.popText('配料顺序不对', boardCx, boardY + 182, PALETTE.bad, 18, 1.3);
    else if (order.fries && friesQ < 0.5) this.popText('薯条拖了后腿', boardCx, boardY + 182, PALETTE.bad, 17, 1.3);
    else if (order.drink && drinkQ < 0.5) this.popText('饮料溢出来了', boardCx, boardY + 182, PALETTE.bad, 17, 1.3);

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
    const idx = this.queue.indexOf(order);
    if (idx >= 0) this.queue.splice(idx, 1);
    this.selected = 0;
    delete this.stacks[order.id];
    // 端在手上的正好是这单 → 放回厨房，别让玩家卡在「找人」状态
    if (this.serving?.orderId === order.id) {
      this.serving = null;
      this.view = 'kitchen';
    }
    this.fryers = this.fryers.map((b) => (b && b.orderId === order.id ? null : b));
    this.clearDrinks(order.id);
    if (order.customerId) this.restaurant.leave(order.customerId);
    if (this.mode === 'duel' && this.duel) {
      this.duel.you.score = Math.max(0, this.duel.you.score - 8);
    }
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
    if (this.mode === 'duel') return;
    const need = orderIngredients(order);
    for (const [id, n] of Object.entries(need)) {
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
    this.money -= cost;
    this.spent.purchases += cost;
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
    const eff = this.effect;
    const cookRate = (1 / COOK_TIME) * (this.upgrades.fastGrill ? 1.45 : 1) * (1 + eff.cookBoost);
    let cookingCount = 0;

    for (const patty of this.grill) {
      if (!patty) continue;
      cookingCount += 1;
      if (patty.active === 0) patty.a = Math.min(1.8, patty.a + dt * cookRate);
      else patty.b = Math.min(1.8, patty.b + dt * cookRate);
    }

    // 厨师：自动翻面 + 自动起锅（雇了人才有这待遇，也是花钱买省心）
    if (eff.autoFlip) this.autoCookPatty(eff);

    // 水吧：注杯 → 满杯 → 溢出来
    for (const [type, d] of Object.entries(this.drinks)) {
      if (!d || d.ready) continue;
      d.fill += dt / DRINK_TIME;
      if (d.fill >= 1) {
        d.ready = true;
        this.audio.ready();
        this.popText(`${DRINKS[type].name} 好了`, L.drink.x + 60, L.drink.y + 30, PALETTE.good, 13, 0.9);
      }
    }
    for (const [type, d] of Object.entries(this.drinks)) {
      if (!d || !d.ready) continue;
      d.hold = (d.hold || 0) + dt;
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
      b.t += dt / FRY_TIME;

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
      this.serveReturn -= dt;
      if (this.serveReturn <= 0 && this.view === 'lobby' && !this.restaurant.shopOpen) {
        this.view = 'kitchen';
      }
    }

    // 前厅：顾客进店、走动、点单、就座
    this.restaurant.update(dt);

    // 耐心（服务员在岗时消耗更慢，体现「有人帮忙盯着」）
    for (const order of [...this.queue]) {
      if (order.state !== 'waiting') continue;
      order.patienceLeft -= dt * 1000 * eff.patienceDrain;
      const maxP = order.maxPatience || order.patience || 1;
      const ratio = (order.patienceLeft ?? maxP) / maxP;
      order.mood = clamp(ratio, 0, 1);
      if (order.patienceLeft <= 0) this.customerLeave(order);
    }

    // 烤盘滋啦声
    this.sizzleTimer -= dt;
    if (this.sizzleTimer <= 0) {
      this.audio.setSizzle(cookingCount / GRILL_SLOTS);
      this.sizzleTimer = 0.25;
      if (cookingCount > 0) {
        for (let i = 0; i < cookingCount; i += 1) {
          if (Math.random() < 0.6) this.addSmoke(i);
        }
      }
    }

    // 烤盘热度 → 着色器
    const targetHeat = 0.25 + (cookingCount / GRILL_SLOTS) * 1.15;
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
    return {
      day: this.day,
      money: this.money,
      rep: Math.round(this.rep),
      served: this.served,
      lost: this.lost,
      score: this.scoreSum,
      bestCombo: this.bestCombo,
      perfects: this.perfects,
      accuracy: this.served ? this.scoreSum / this.served / 100 : 0,
      // 分项平均分：结算页用它告诉玩家「是汉堡叠错了，还是薯条炸糊了」
      breakdown: {
        burger: Math.round((this.stat.seq / n) * 100),
        patty: Math.round((this.stat.patty / n) * 100),
        fries: Math.round((this.stat.fries / n) * 100),
        drink: Math.round((this.stat.drink / n) * 100),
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

  popText(str, x, y, color, size = 18, life = 1) {
    this.effects.push({ str, x, y, color, size, life, max: life, vy: -34 });
  }

  flashHint(str, silent = false) {
    this.hint = str;
    this.hintLife = 2.2;
    // silent：只画在画布上，不弹 DOM 小条（开局播报目标时用，免得和「第 N 天」的提示打架）
    if (!silent) this.onToast?.(str);
  }

  slotX(i) {
    const pad = 18;
    const usable = L.plate.w - pad * 2;
    return L.plate.x + pad + usable * ((i + 0.5) / GRILL_SLOTS);
  }

  /* ------------------------------------------------------------ 渲染 */

  render(ctx) {
    this.hits = [];
    const shakeAmp = this.fx.shake * 7;
    ctx.save();
    if (shakeAmp > 0.2) {
      ctx.translate(
        Math.sin(this.time * 61) * shakeAmp,
        Math.cos(this.time * 53) * shakeAmp
      );
    }
    // 房间/厨房先画（3D 时会整屏覆盖），小票与 HUD 叠在上面
    if (this.view === 'lobby') {
      this.restaurant.render(ctx, this.hits);
      this.drawTickets(ctx, { x: 962, y: 78, w: 300, h: 664 });
      this.drawHud(ctx);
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
      this.drawTickets(ctx);
      this.drawGrill(ctx);
      this.drawTray(ctx);
      this.drawFry(ctx);
      this.drawDrink(ctx);
      this.drawAssembly(ctx);
      this.drawSide(ctx);
      this.drawHud(ctx);
      this.drawParticles(ctx);
      this.drawEffects(ctx);
      this.drawDrag(ctx);
    }
    ctx.restore();
    this.drawHint(ctx);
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

  /** HUD 里的目标行：只显示「最接近完成」的一条，避免顶栏被文字塞满 */
  drawGoalLine(ctx, x, y, w) {
    if (this.mode === 'duel' || !this.goals?.length) return;
    const snap = this.goalSnapshot();
    const hit = snap.filter((g) => g.done).length;
    const pending = snap.filter((g) => !g.done).sort((a, b) => b.ratio - a.ratio);
    const near = pending[0];
    const all = snap.length > 0 && hit === snap.length;

    if (all) {
      text(ctx, `🎯 目标全达成 ${hit}/${snap.length} · 打烊发奖金`, x, y, {
        size: 9.5, weight: 700, color: PALETTE.good,
      });
      return;
    }
    if (!near) return;
    const tone = this.cashWarn === 'danger' ? '#ff8a8a' : this.cashWarn === 'tight' ? '#ffb15c' : 'rgba(255,255,255,0.62)';
    // 一条目标进度条贴在文字右边，让「还差多少」是眼睛能直接量出来的
    text(ctx, `🎯 ${hit}/${snap.length} · ${near.icon}${near.name} ${near.text}`, x, y, {
      size: 9.5, weight: 600, color: tone,
    });
    const bw = 64;
    const bx = x + w - bw;
    this.progressBar(ctx, bx, y - 7, bw, 5, near.ratio, near.ratio > 0.8 ? PALETTE.good : tone);
  }

  drawHud(ctx) {
    const { hud } = L;
    const g = ctx.createLinearGradient(0, 0, 0, hud.h);
    g.addColorStop(0, 'rgba(12,8,9,0.88)');
    g.addColorStop(1, 'rgba(12,8,9,0.10)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, hud.w, hud.h);

    // logo
    ctx.save();
    ctx.shadowColor = 'rgba(255,140,50,0.65)';
    ctx.shadowBlur = 18;
    text(ctx, 'BURGERIA', 26, 28, { size: 24, weight: 800, color: PALETTE.accent });
    ctx.restore();
    text(ctx, '汉堡工坊', 26, 48, { size: 11, color: PALETTE.muted, weight: 500 });

    // 等级 + 经验（跨天、跨局保留）
    text(ctx, `Lv.${this.level} ${this.title}`, 158, 25, {
      size: 11.5, weight: 700, color: '#9fdcff',
    });
    text(ctx, `${this.xp}/${this.xpTarget} XP`, 290, 25, {
      size: 9.5, color: 'rgba(170,200,230,0.6)', align: 'right',
    });
    this.xpBar(ctx, 158, 32, 132, 5);

    // 进度
    if (this.mode === 'duel' && this.duel) {
      // 两个进度条 + 紧凑的分数标签，名字放在标题行里，避免和右侧钱包面板相撞
      const bw = 88;
      const oppName = (this.duel.opponent.name || '对手').slice(0, 4);
      const away = this.duel.opponent.away ? '（掉线）' : '';
      const ping = this.latency ? ` · ${this.latency}ms` : '';
      const watch = this.spectators > 0 ? ` · ${this.spectators} 人围观` : '';
      text(ctx, `对战${this.room ? ` · ${this.room}` : ''} · ${oppName}${away} · 先出餐 ${this.duel.target} 单${ping}${watch}`, 300, 15, {
        size: 11, color: PALETTE.muted,
      });
      this.progressBar(ctx, 300, 30, bw, 8, this.served / this.duel.target, PALETTE.accent);
      text(ctx, `你 ${this.duel.you.score} 分`, 300 + bw + 8, 34, { size: 11, color: PALETTE.accent });
      this.progressBar(ctx, 472, 30, bw, 8, this.duel.opponent.served / this.duel.target, '#7bb0ff');
      text(ctx, `对手 ${this.duel.opponent.score} 分`, 472 + bw + 8, 34, { size: 11, color: '#9dc4ff' });
    } else {
      text(ctx, `第 ${this.day} 天`, 300, 17, { size: 11, color: PALETTE.muted });
      this.progressBar(ctx, 300, 32, 238, 9, (this.served + this.lost) / this.target, PALETTE.accent,
        `顾客 ${this.served} / ${this.target}`);
    }

    // 数值（现金见底就橙/红，别让玩家在不知不觉中破产）
    const warn = this.cashWarn;
    const cashTone = warn === 'danger' ? '#ff6b6b' : warn === 'tight' ? '#ffb15c' : PALETTE.gold;
    this.chip(ctx, 640, 18, 168, 30, `¥ ${this.money}`, cashTone, `${Math.round(this.rep)} 声望`);
    if (this.combo > 1) this.chip(ctx, 816, 18, 70, 30, `x${this.combo}`, '#ff9c4a');
    // 今日目标：贴在钱包下面一行（网红提示条在左边，互不打扰）
    this.drawGoalLine(ctx, 640, 60, 246);
    // 网红在店 → 顶部一条醒目的提示，别让玩家把最贵的一单晾在那儿
    if (this.queue.some((o) => o.customer.kind === 'influencer')) {
      const pulse = 0.55 + 0.45 * Math.sin(this.time * 4.5);
      roundRect(ctx, 300, 44, 316, 15, 7);
      ctx.fillStyle = `rgba(224,90,138,${0.20 + pulse * 0.16})`;
      ctx.fill();
      text(ctx, '📹 网红在店 · 优先出这一单', 458, 53, {
        size: 9.5, weight: 700, color: '#ffb6ce', align: 'center',
      });
    }

    // 小按钮
    this.hudButton(ctx, 902, 14, 58, 34, this.view === 'lobby' ? '厨房 ▸' : '◂ 前厅', 'view');
    this.hudButton(ctx, 966, 14, 54, 34, '经营', 'manage');
    this.hudButton(ctx, 1026, 14, 34, 34, 'II', 'pause');
    this.hudButton(ctx, 1066, 14, 52, 34, this.quality > 0.5 ? '高清' : '流畅', 'quality');
    this.hudButton(ctx, 1124, 14, 40, 34, this.audio.enabled ? '🔊' : '🔇', 'toggleAudio');
    this.hudButton(ctx, 1170, 14, 34, 34, '✕', 'quit');
    this.hudButton(ctx, 1210, 14, 44, 34, this.is3d() ? '3D' : '2D', 'toggle3d', this.is3d());
  }

  togglePause() {
    if (!this.running) return;
    this.paused = !this.paused;
    if (this.paused) this.audio.setSizzle(0);
    this.audio.click();
  }

  /** 打开经营面板（采购 / 员工 / 账本），对战模式不开放 */
  toggleManage() {
    if (this.mode === 'duel') {
      this.flashHint('对战模式下不考核经营');
      this.audio.error();
      return;
    }
    this.audio.click();
    this.onManage(this);
  }

  drawPause(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,4,5,0.62)';
    ctx.fillRect(0, 0, VIEW.W, VIEW.H);
    const w = 420;
    const h = 170;
    const x = VIEW.W / 2 - w / 2;
    const y = VIEW.H / 2 - h / 2;
    panel(ctx, x, y, w, h, { glow: 1 });
    text(ctx, '已暂停', VIEW.W / 2, y + 52, { size: 30, weight: 800, align: 'center' });
    text(ctx, '烤盘已经关火，客人也在等', VIEW.W / 2, y + 92, {
      size: 12, color: PALETTE.muted, align: 'center',
    });
    text(ctx, '点击任意位置 / 按 ESC 继续', VIEW.W / 2, y + 124, {
      size: 13, color: PALETTE.accent, align: 'center',
    });
    ctx.restore();
  }

  hudButton(ctx, x, y, w, h, label, id, active = false) {
    const hover = this.inRect(this.pointer.x, this.pointer.y, x, y, w, h);
    roundRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = active
      ? 'rgba(255,179,71,0.26)'
      : hover ? 'rgba(255,180,90,0.22)' : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = active ? 'rgba(255,200,140,0.55)' : 'rgba(255,200,140,0.18)';
    ctx.stroke();
    text(ctx, label, x + w / 2, y + h / 2 + 1, { size: 15, align: 'center' });
    this.hits.push({ id, x, y, w, h });
  }

  chip(ctx, x, y, w, h, label, color, sub) {
    roundRect(ctx, x, y, w, h, 9);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.stroke();
    text(ctx, label, x + 12, y + h / 2 + 1, { size: 13, color, weight: 700 });
    if (sub) text(ctx, sub, x + w - 12, y + h / 2 + 1, { size: 11, color: PALETTE.muted, align: 'right' });
  }

  /** 经验条（HUD 左上角） */
  xpBar(ctx, x, y, w, h) {
    const ratio = levelProgress(this.level, this.xp);
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();
    const fw = Math.max(ratio > 0 ? 3 : 0, ratio * w);
    if (fw > 0) {
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, '#5f9fe0');
      g.addColorStop(1, '#a9e0ff');
      roundRect(ctx, x, y, fw, h, h / 2);
      ctx.fillStyle = g;
      ctx.fill();
    }
    if (this.xpFlash > 0) {
      ctx.save();
      ctx.globalAlpha = this.xpFlash * 0.8;
      roundRect(ctx, x - 2, y - 2, w + 4, h + 4, (h + 4) / 2);
      ctx.strokeStyle = '#ffd27a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }
  }

  progressBar(ctx, x, y, w, h, ratio, color, label) {    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fill();
    const fw = clamp(ratio, 0, 1) * w;
    if (fw > 2) {
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, color);
      g.addColorStop(1, '#fff0c0');
      roundRect(ctx, x, y, fw, h, h / 2);
      ctx.fillStyle = g;
      ctx.fill();
    }
    if (label) text(ctx, label, x + w + 10, y + h / 2 + 1, { size: 11, color: PALETTE.muted });
  }

  drawTickets(ctx, rect = L.tickets) {
    const p = rect;
    panel(ctx, p.x, p.y, p.w, p.h, { glow: this.newOrderPulse * 0.6 });
    text(ctx, '订单小票', p.x + 18, p.y + 24, { size: 15, weight: 700, color: PALETTE.text });
    const takeoutCount = this.queue.filter((o) => o.takeaway).length;
    text(ctx, takeoutCount ? `${this.queue.length} 单 · 外带 ${takeoutCount}` : `${this.queue.length} 单`, p.x + p.w - 20, p.y + 24, {
      size: 12, color: PALETTE.muted, align: 'right',
    });

    if (!this.queue.length) {
      text(ctx, '等待客人点单…', p.x + p.w / 2, p.y + 200, { size: 14, color: PALETTE.muted, align: 'center' });
      text(ctx, this.mode === 'duel' ? '把 3 单都做出来' : '慢慢来，先熟悉流程', p.x + p.w / 2, p.y + 224, {
        size: 12, color: 'rgba(200,180,160,0.55)', align: 'center',
      });
      return;
    }

    // 卡片高度跟着面板走：3 张单挤在 480 高的左栏里，1 张单在前厅那根窄栏里
    const gap = 8;
    const cardH = clamp((p.h - 42 - gap * Math.max(0, this.queue.length - 1)) / Math.max(1, this.queue.length), 112, 178);
    const compact = cardH < 165;

    this.queue.forEach((order, i) => {
      const x = p.x + 10;
      const y = p.y + 42 + i * (cardH + gap);
      const w = p.w - 20;
      const h = cardH;
      const active = i === this.selected;
      const hover = this.inRect(this.pointer.x, this.pointer.y, x, y, w, h);

      roundRect(ctx, x, y, w, h, 14);
      ctx.fillStyle = active ? 'rgba(255,178,86,0.14)' : hover ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.035)';
      ctx.fill();
      ctx.strokeStyle = active ? 'rgba(255,190,110,0.75)' : 'rgba(255,255,255,0.09)';
      ctx.lineWidth = active ? 2 : 1;
      ctx.stroke();
      ctx.lineWidth = 1;

      // 顾客
      const av = compact ? 19 : 22;
      drawCustomer(ctx, order.customer, x + (compact ? 32 : 38), y + (compact ? 30 : 36), av, order.mood);
      text(ctx, order.customer.name, x + (compact ? 60 : 70), y + (compact ? 22 : 26), { size: compact ? 13 : 14, weight: 600 });
      if (order.takeaway) {
        const tx = x + (compact ? 60 : 70) + 6 + order.customer.name.length * (compact ? 14 : 15);
        roundRect(ctx, tx, y + (compact ? 11 : 14), 40, 16, 8);
        ctx.fillStyle = 'rgba(120,190,255,0.18)';
        ctx.fill();
        text(ctx, '外带', tx + 20, y + (compact ? 23 : 26), { size: 10, color: '#9fdcff', align: 'center' });
      }
      text(ctx, `#${order.index + 1}`, x + w - 12, y + (compact ? 20 : 22), { size: 12, color: PALETTE.muted, align: 'right' });
      // 右侧第二行：层数 + 「这单要不要薯条/饮料」的图标状态（点了才显示）
      let badgeX = x + w - 12;
      const done = [];
      if (order.drink) {
        const dr = this.drinks[order.drink];
        const ok = this.drinkReady(order);
        done.push({ txt: DRINKS[order.drink].emoji, ok });
      }
      if (order.fries) done.push({ txt: '🍟', ok: !!order.friesDone });
      if (done.length) {
        for (let k = done.length - 1; k >= 0; k -= 1) {
          const b = done[k];
          ctx.save();
          ctx.globalAlpha = b.ok ? 1 : 0.42;
          text(ctx, b.txt, badgeX - 6, y + (compact ? 36 : 40), { size: 14, align: 'center' });
          if (b.ok) {
            ctx.strokeStyle = 'rgba(110,231,168,0.85)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(badgeX - 6, y + (compact ? 31 : 35), 9, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
          badgeX -= 24;
        }
        text(ctx, `${order.recipe.length - 2} 层`, badgeX - 2, y + (compact ? 36 : 40), {
          size: 10, color: 'rgba(173,156,139,0.7)', align: 'right',
        });
      } else {
        text(ctx, `${order.recipe.length - 2} 层`, x + w - 12, y + (compact ? 36 : 40), {
          size: 10, color: 'rgba(173,156,139,0.7)', align: 'right',
        });
      }

      // 耐心
      const ratio = clamp((order.patienceLeft ?? order.patience ?? 0) / (order.maxPatience || order.patience || 1), 0, 1);
      const col = ratio > 0.55 ? PALETTE.good : ratio > 0.28 ? PALETTE.gold : PALETTE.bad;
      this.progressBar(ctx, x + (compact ? 60 : 70), y + (compact ? 34 : 38), compact ? 78 : 96, compact ? 6 : 7, ratio, col);

      // 食材序列：第几层放什么，一格一层，图标 + 序号
      // 原本这里画的是迷你汉堡，但层高只有 6~8px：生菜/酸黄瓜/墨西哥椒全是绿的，
      // 芝士/菠萝/煎蛋全是黄白的，叠在 60px 高的剖面里根本认不出来。
      // 现在改成把每层摊开成一张卡（图标 + 序号），顺序与种类一眼可读。
      const seq = stackOf(order.recipe);
      const chipS = compact ? 25 : 28;
      const chipGap = 3;
      const chipCols = 7;
      const gx = x + 14;
      const gy = y + (compact ? 58 : 86);
      const rowGap = compact ? 31 : 36;
      const step = active ? this.firstMismatch() : -1;
      seq.forEach((t, k) => {
        const cc = k % chipCols;
        const cr = Math.floor(k / chipCols);
        if (cr > 1) return;
        const cxp = gx + cc * (chipS + chipGap) + chipS / 2;
        const cyp = gy + cr * rowGap;
        // 每张单显示自己的装配进度（不是只有当前选中的那张）
        const mine = (this.stacks[order.id] || [])[k];
        const state = mine ? (mine.type === t ? 'done' : 'wrong')
          : active && k === step ? 'current' : undefined;
        drawIngredientChip(ctx, t, cxp, cyp, chipS, { state });
        text(ctx, String(k + 1), cxp, cyp + chipS / 2 + 8, {
          size: 9, align: 'center',
          color: state === 'done' ? 'rgba(110,231,168,0.9)'
            : state === 'current' ? PALETTE.accent
              : 'rgba(200,185,170,0.55)',
        });
      });
      if (seq.length > chipCols * 2) {
        text(ctx, `+${seq.length - chipCols * 2}`, x + 14 + chipCols * (chipS + chipGap), gy + rowGap, {
          size: 11, color: PALETTE.muted,
        });
      }

      // 薯条/饮料状态：只有这单点了才显示（点了才做，不点不催）
      const basket = this.fryers.find((b) => b && b.orderId === order.id);
      const fState = order.fries ? (order.friesDone ? 'ready' : basket ? 'cooking' : 'none') : 'skip';
      const drinkTxt = order.drink
        ? this.drinkReady(order) ? `${DRINKS[order.drink].name} ✓` : `${DRINKS[order.drink].name} 待接`
        : '';
      if (fState === 'ready' || fState === 'cooking' || drinkTxt) {
        const label = [fState === 'ready' ? '薯条 ✓' : fState === 'cooking' ? '薯条 炸中' : '', drinkTxt]
          .filter(Boolean).join(' · ');
        const pw = Math.min(w - 24, 26 + label.length * 8);
        const px2 = x + w - pw - 10;
        const py2 = y + h - 28;
        roundRect(ctx, px2, py2, pw, 18, 9);
        ctx.fillStyle = fState === 'ready' && (!order.drink || this.drinkReady(order))
          ? 'rgba(110,231,168,0.18)' : 'rgba(255,180,90,0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,190,110,0.32)';
        ctx.stroke();
        text(ctx, label, px2 + pw / 2, py2 + 10, {
          size: 9.5, align: 'center', color: PALETTE.gold,
        });
      }

      // 标签
      text(ctx, active ? '正在制作' : '点击接单', x + 12, y + h - 12, {
        size: 11, color: active ? PALETTE.accent : 'rgba(220,200,180,0.5)',
      });

      this.hits.push({ id: 'ticket', index: i, x, y, w, h });
    });
  }

  /** 炸台：两个炸篮，谁的单先下、什么时候起锅，是这一版新增的时间管理 */
  drawFry(ctx) {
    const p = L.fry;
    panel(ctx, p.x, p.y, p.w, p.h);
    text(ctx, '炸台', p.x + 18, p.y + 24, { size: 15, weight: 700 });
    text(ctx, '点空篮下薯条 · 金黄后再点起锅', p.x + 62, p.y + 24, { size: 10, color: PALETTE.muted });

    for (let i = 0; i < FRY_SLOTS; i += 1) {
      const b = this.fryers[i];
      const x = p.x + 12 + i * 136;
      const y = p.y + 38;
      const w = 132;
      const h = p.h - 44;
      const hover = this.inRect(this.pointer.x, this.pointer.y, x, y, w, h);

      roundRect(ctx, x, y, w, h, 12);
      if (hover) {
        ctx.fillStyle = 'rgba(255,190,110,0.12)';
      } else {
        const bg = ctx.createLinearGradient(0, y, 0, y + h);
        bg.addColorStop(0, 'rgba(255,255,255,0.05)');
        bg.addColorStop(1, 'rgba(0,0,0,0.28)');
        ctx.fillStyle = bg;
      }
      ctx.fill();
      // 框色：完美区绿色脉冲（喊你起锅）→ 过火红色（喊你要废了）
      const golden = b && b.t >= 0.85 && b.t <= 1.08;
      const past = b && b.t > 1.08;
      if (golden) {
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 8.5);
        ctx.strokeStyle = `rgba(110,231,168,${0.45 + pulse * 0.5})`;
        ctx.lineWidth = 2.5;
      } else if (past) {
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 12);
        ctx.strokeStyle = `rgba(255,120,110,${0.35 + pulse * 0.4})`;
        ctx.lineWidth = 2;
      } else {
        ctx.strokeStyle = hover ? 'rgba(255,190,110,0.55)' : 'rgba(255,255,255,0.1)';
        ctx.lineWidth = hover ? 2 : 1;
      }
      ctx.stroke();
      ctx.lineWidth = 1;

      // 油槽（高度跟着面板缩，别把薯条挤出卡片）
      const oilTop = y + 26;
      const oilH = Math.max(24, h - 62);
      roundRect(ctx, x + 8, oilTop, w - 16, oilH, 8);
      const oil = ctx.createLinearGradient(0, oilTop, 0, oilTop + oilH);
      oil.addColorStop(0, 'rgba(255,170,70,0.16)');
      oil.addColorStop(1, 'rgba(120,60,20,0.32)');
      ctx.fillStyle = oil;
      ctx.fill();

      if (!b) {
        // 空篮：两条提示语上下分开，别和虚线框、熟度条挤在一起
        text(ctx, '空 篮', x + w / 2, y + h / 2 - 6, { size: 12, color: 'rgba(220,200,180,0.42)', align: 'center' });
        text(ctx, '点一下下薯条', x + w / 2, y + h / 2 + 12, {
          size: 10, color: 'rgba(220,200,180,0.3)', align: 'center',
        });
      } else {
        // 薯条：位置用固定伪随机，重绘不会抖动
        const color = friesColor(b.t);
        ctx.save();
        roundRect(ctx, x + 8, oilTop, w - 16, oilH, 8);
        ctx.clip();
        // 22 根细薯条，用低差异序列铺开，避免叠成一团色块
        const lenScale = oilH / 38;
        for (let k = 0; k < 22; k += 1) {
          const r1 = Math.abs((Math.sin((k + 1) * 127.1 + i * 311.7) * 43758.5453) % 1);
          const r2 = Math.abs((Math.sin((k + 1) * 269.5 + i * 183.3) * 43758.5453) % 1);
          const fx = x + 13 + ((k + r1 * 0.9) / 22) * (w - 26);
          const len = (16 + r2 * 16) * lenScale;
          const fy = oilTop + oilH - 6 - r1 * 10;
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate((r2 - 0.5) * 0.55);
          ctx.fillStyle = color;
          roundRect(ctx, -2.2, -len, 4.4, len, 2.2);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        const lab = friesLabel(b.t);
        text(ctx, `#${(b.index ?? 0) + 1}`, x + 14, y + 18, { size: 11, weight: 700, color: 'rgba(255,220,180,0.75)' });
        text(ctx, lab.label, x + w - 14, y + 18, { size: 11, weight: 700, color: lab.color, align: 'right' });
      }

      // 熟度条：0~1.7，绿色那一段是「完美区」
      const bx = x + 14;
      const bw = w - 28;
      const by = y + h - 24;
      const toX = (v) => bx + bw * clamp(v / 1.7, 0, 1);
      roundRect(ctx, bx, by, bw, 6, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fill();
      ctx.fillStyle = 'rgba(110,231,168,0.28)';
      roundRect(ctx, toX(0.85), by, Math.max(3, toX(1.08) - toX(0.85)), 6, 3);
      ctx.fill();
      if (b) {
        roundRect(ctx, bx, by, Math.max(2, toX(b.t) - bx), 6, 3);
        ctx.fillStyle = b.t > 1.08 ? PALETTE.bad : b.t >= 0.85 ? PALETTE.good : '#ffc46b';
        ctx.fill();
      }

      this.hits.push({ id: 'fry', index: i, x, y, w, h });
    }
  }

  /**
   * 水吧：三款饮料各一个龙头。点一下开始接，满了自动停，放太久会溢出来。
   * 只有小票上写了的那一款才允许接 —— 和薯条一样「点了才做」。
   */
  drawDrink(ctx) {
    const p = L.drink;
    panel(ctx, p.x, p.y, p.w, p.h);
    text(ctx, '水吧', p.x + 18, p.y + 24, { size: 15, weight: 700 });
    const order = this.activeOrder;
    const needTxt = order?.drink ? `#${order.index + 1} 要${DRINKS[order.drink].name}` : '这单没点饮料';
    text(ctx, needTxt, p.x + 60, p.y + 22, {
      size: 10, color: order?.drink ? '#ffd9a0' : PALETTE.muted,
    });

    DRINK_IDS.forEach((type, i) => {
      const d = DRINKS[type];
      const w = (p.w - 28) / 3 - 4;
      const x = p.x + 14 + i * (w + 6);
      const y = p.y + 34;
      const h = p.h - 44;
      const state = this.drinks[type];
      const wanted = !!order?.drink && order.drink === type;
      const ready = state && state.orderId === order?.id && state.ready;
      const filling = state && !state.ready;
      const hover = this.inRect(this.pointer.x, this.pointer.y, x, y, w, h);

      roundRect(ctx, x, y, w, h, 11);
      ctx.fillStyle = ready
        ? 'rgba(110,231,168,0.14)'
        : wanted ? (hover ? 'rgba(255,190,110,0.22)' : 'rgba(255,180,90,0.12)')
          : hover ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.04)';
      ctx.fill();
      if (wanted) {
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 6);
        ctx.strokeStyle = ready ? 'rgba(110,231,168,0.7)' : `rgba(255,180,90,${0.42 + pulse * 0.35})`;
        ctx.lineWidth = 1.8;
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
      }
      ctx.stroke();
      ctx.lineWidth = 1;

      // 杯子：外轮廓 + 液体高度
      const cupW = 24;
      const cupH = h - 40;
      const cx = x + w / 2 - cupW / 2;
      const cy = y + 22;
      roundRect(ctx, cx, cy, cupW, cupH, 5);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.stroke();
      const fill = clamp(state?.fill ?? 0, 0, 1);
      if (fill > 0) {
        const fh = Math.max(2, (cupH - 5) * fill);
        roundRect(ctx, cx + 2, cy + cupH - 3 - fh, cupW - 4, fh, 3);
        ctx.fillStyle = d.color;
        ctx.fill();
        if (state.spilled) {
          ctx.fillStyle = 'rgba(255,120,110,0.75)';
          roundRect(ctx, cx + 2, cy + 2, cupW - 4, 3, 2);
          ctx.fill();
        }
      }

      // 文字：名字在左、状态在右（顶部一行），库存压底
      text(ctx, d.name, x + 7, y + 14, { size: 11, weight: 700 });
      const st = ready ? '✓' : filling ? `${Math.round(fill * 100)}%` : '空';
      text(ctx, st, x + w - 7, y + 14, {
        size: 9.5, align: 'right',
        color: ready ? PALETTE.good : filling ? PALETTE.gold : 'rgba(220,200,180,0.45)',
      });
      // 库存
      const left = this.stock(type);
      text(ctx, `存 ${left}`, x + 7, y + h - 5, {
        size: 9.5, color: left > 3 ? 'rgba(190,175,160,0.55)' : 'rgba(255,140,120,0.85)',
      });

      this.hits.push({ id: 'drink', type, index: i, x, y, w, h });
    });
  }

  /** 是否走 three.js 渲染（失败自动回退 2D） */
  is3d() {
    if (!this.use3d) return false;
    if (this.scene3d) return true;
    if (!canUseWebGL2()) {
      console.warn('[3d] 当前环境没有 WebGL2，走 Canvas2D 渲染');
      this.use3d = false;
      return false;
    }
    try {
      this.scene3d = new Scene3d(this);
      return true;
    } catch (err) {
      console.warn('[3d] 初始化失败，回退 2D：', err.message);
      this.use3d = false;
      return false;
    }
  }

  toggle3d() {
    this.use3d = !this.use3d;
    localStorage.setItem('burgeria.3d', this.use3d ? 'on' : 'off');
    if (this.use3d) this.is3d();
    this.flashHint(this.use3d ? '场景：three.js 三维网格' : '场景：Canvas2D 手绘');
    this.audio.click();
  }

  /** 烤位中心：3D 模式下由三维投影反推，让标签与热区贴着肉饼 */
  slotPos(i) {
    if (this.is3d()) return this.scene3d.grillSlotPos(i);
    return { x: this.slotX(i), y: L.plate.y + 112 };
  }

  drawGrill(ctx) {
    const p = L.grill;
    const pl = L.plate;
    const use3d = this.is3d();
    panel(ctx, p.x, p.y, p.w, p.h);
    text(ctx, '烤台', p.x + 18, p.y + 24, { size: 15, weight: 700 });
    text(ctx, '点击下饼 · 再点翻面 · 再三点击出餐', p.x + 62, p.y + 24, { size: 11, color: PALETTE.muted });

    // 烤盘下方的热辐射（会被 Bloom 拾取，形成辉光）
    const heatGlow = ctx.createRadialGradient(
      pl.x + pl.w / 2, pl.y + pl.h * 0.9, 20,
      pl.x + pl.w / 2, pl.y + pl.h * 0.9, 300
    );
    heatGlow.addColorStop(0, `rgba(255,110,30,${0.10 + this.fx.heat * 0.12})`);
    heatGlow.addColorStop(1, 'rgba(255,80,0,0)');
    ctx.fillStyle = heatGlow;
    ctx.fillRect(p.x, p.y, p.w, p.h);

    if (use3d) {
      // 真实网格：金属盘 + 加热丝 + 可翻面的肉饼
      this.scene3d.renderGrill(ctx, this, pl);
      const vg = ctx.createRadialGradient(
        pl.x + pl.w / 2, pl.y + pl.h / 2, pl.h * 0.3,
        pl.x + pl.w / 2, pl.y + pl.h / 2, pl.w * 0.72
      );
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(12,7,8,0.42)');
      ctx.fillStyle = vg;
      ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
    } else {
      roundRect(ctx, pl.x, pl.y, pl.w, pl.h, 16);
      const g = ctx.createLinearGradient(0, pl.y, 0, pl.y + pl.h);
      g.addColorStop(0, 'rgba(52,38,34,0.95)');
      g.addColorStop(1, 'rgba(28,20,18,0.98)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,150,70,0.22)';
      ctx.stroke();

      // 加热丝
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.strokeStyle = '#ff5d16';
      ctx.lineWidth = 3;
      for (let i = 0; i < 6; i += 1) {
        const y = pl.y + 12 + i * 10;
        ctx.beginPath();
        ctx.moveTo(pl.x + 20, y);
        for (let k = 0; k < 12; k += 1) {
          ctx.lineTo(pl.x + 20 + k * 42, y + (k % 2 ? 4 : -4));
        }
        ctx.stroke();
      }
      ctx.restore();

      for (let i = 0; i < GRILL_SLOTS; i += 1) {
        const cx = this.slotX(i);
        const cy = pl.y + 112;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, cy, 46, 22, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 0.18;
        ctx.strokeStyle = '#ffb98a';
        ctx.lineWidth = 1.5;
        for (let k = -1; k <= 1; k += 1) {
          ctx.beginPath();
          ctx.moveTo(cx - 34, cy + k * 9);
          ctx.lineTo(cx + 34, cy + k * 9);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 烤位标签与热区：两种模式共用，位置由 slotPos 决定
    for (let i = 0; i < GRILL_SLOTS; i += 1) {
      const { x: cx, y: cy } = this.slotPos(i);
      const patty = this.grill[i];
      const hover = this.inRect(this.pointer.x, this.pointer.y, cx - 44, cy - 44, 88, 88) ||
        (patty && Math.hypot(this.pointer.x - cx, (this.pointer.y - cy) / 0.5) < 50);

      if (use3d && hover) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, cy, 44, 24, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,200,120,0.55)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      if (!patty) {
        text(ctx, '空位', cx, cy - 20, { size: 11, color: 'rgba(200,180,160,0.4)', align: 'center' });
      } else {
        if (!use3d) {
          const cook = patty.flipped ? patty.b : patty.a;
          drawPatty(ctx, cx, cy, 40, { cook, flipped: patty.flipped });
        }
        const info = donenessLabel(patty.flipped ? Math.min(patty.a, patty.b) : patty.a);
        text(ctx, info.label, cx, cy - (use3d ? 54 : 38), {
          size: 13, color: info.color, align: 'center', weight: 700,
        });

        if (use3d) {
          // 3D 下肉饼本身是网格，熟度改成两条贴在饼下方的细进度条，不抢画面
          const bar = (v, y, color) => {
            ctx.save();
            roundRect(ctx, cx - 26, y, 52, 4, 2);
            ctx.fillStyle = 'rgba(0,0,0,0.5)';
            ctx.fill();
            ctx.globalAlpha = 0.8;
            roundRect(ctx, cx - 26, y, 52 * clamp(v / 1.2, 0, 1), 4, 2);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.restore();
          };
          bar(patty.a, cy + 4, patty.a > 1.06 ? PALETTE.bad : PALETTE.good);
          if (patty.flipped) bar(patty.b, cy + 12, patty.b > 1.06 ? PALETTE.bad : '#9fdcff');
        } else {
          // 双面熟度弧
          ctx.save();
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(255,255,255,0.15)';
          ctx.beginPath();
          ctx.arc(cx, cy, 50, Math.PI * 1.05, Math.PI * 1.95);
          ctx.stroke();
          ctx.strokeStyle = patty.a > 1.06 ? PALETTE.bad : PALETTE.good;
          ctx.beginPath();
          ctx.arc(cx, cy, 50, Math.PI * 1.05, Math.PI * 1.05 + Math.PI * 0.9 * clamp(patty.a / 1.2, 0, 1));
          ctx.stroke();
          if (patty.flipped) {
            ctx.strokeStyle = 'rgba(255,255,255,0.15)';
            ctx.beginPath();
            ctx.arc(cx, cy, 58, Math.PI * 1.05, Math.PI * 1.95);
            ctx.stroke();
            ctx.strokeStyle = patty.b > 1.06 ? PALETTE.bad : '#9fdcff';
            ctx.beginPath();
            ctx.arc(cx, cy, 58, Math.PI * 1.05, Math.PI * 1.05 + Math.PI * 0.9 * clamp(patty.b / 1.2, 0, 1));
            ctx.stroke();
          }
          ctx.restore();
        }

        const q = this.pattyQuality(patty);
        if (patty.flipped && q > 0.55) {
          text(ctx, '熟了，点它出餐', cx, cy + (use3d ? 34 : 44), {
            size: 10, color: 'rgba(180,255,200,0.65)', align: 'center',
          });
        }
      }

      this.hits.push({ id: 'grill', index: i, x: cx - 48, y: cy - 44, w: 96, h: 96 });
    }
  }

  drawTray(ctx) {
    const p = L.tray;
    panel(ctx, p.x, p.y, p.w, p.h);
    text(ctx, '保温盘', p.x + 18, p.y + 22, { size: 13, weight: 700 });
    if (!this.tray.length) {
      text(ctx, '做好的肉饼会放在这里，点它就能夹进汉堡', p.x + 78, p.y + 22, { size: 11, color: PALETTE.muted });
    }
    for (let i = 0; i < 4; i += 1) {
      const x = p.x + 92 + i * 88;
      const y = p.y + 46;
      const patty = this.tray[i];
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(x, y, 34, 16, 0, 0, Math.PI * 2);
      ctx.fillStyle = patty ? 'rgba(255,180,90,0.10)' : 'rgba(255,255,255,0.03)';
      ctx.fill();
      ctx.strokeStyle = patty ? 'rgba(255,200,140,0.35)' : 'rgba(255,255,255,0.07)';
      ctx.stroke();
      ctx.restore();
      if (patty) {
        drawPatty(ctx, x, y - 2, 30, { cook: patty.cook ?? 0.9, quality: patty.quality });
        const hover = this.inRect(this.pointer.x, this.pointer.y, x - 34, y - 26, 68, 52);
        if (hover) {
          roundRect(ctx, x - 30, y + 12, 60, 16, 8);
          ctx.fillStyle = 'rgba(255,180,80,0.22)';
          ctx.fill();
        }
        text(ctx, `点击夹入`, x, y + 20, { size: 9, color: PALETTE.accent, align: 'center' });
        this.hits.push({ id: 'tray', index: i, x: x - 34, y: y - 28, w: 68, h: 56 });
      }
    }
  }

  drawAssembly(ctx) {
    const p = L.assembly;
    panel(ctx, p.x, p.y, p.w, p.h);
    text(ctx, '装配台', p.x + 18, p.y + 24, { size: 15, weight: 700 });
    text(ctx, '从下往上叠，顺序要和小票一致', p.x + 78, p.y + 24, { size: 11, color: PALETTE.muted });

    const b = L.board;
    const use3d = this.is3d();
    const cx = b.x + 148;
    const baseY = b.y + b.h - 26;
    const layerW = 196;
    const lh = this.stack.length > 8 ? 16 : 19;

    if (use3d) {
      // 3D 窗口：相机取景框裁到后厨传菜口，汉堡就摆在出餐盘上。
      // 先铺一层深底 —— 模型没加载完时窗口也不会露出底色。
      const rect = this.scene3d.prepRect(b);
      ctx.save();
      roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 12);
      ctx.fillStyle = '#120c0e';
      ctx.fill();
      ctx.clip();
      this.scene3d.renderAssembly(ctx, this, rect);
      // 四边压暗：取景裁进来的边缘（左墙外侧）不该是硬切
      const vg = ctx.createRadialGradient(
        rect.x + rect.w * 0.5, rect.y + rect.h * 0.56, rect.w * 0.18,
        rect.x + rect.w * 0.5, rect.y + rect.h * 0.56, rect.w * 0.78,
      );
      vg.addColorStop(0, 'rgba(10,6,7,0)');
      vg.addColorStop(1, 'rgba(10,6,7,0.82)');
      ctx.fillStyle = vg;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.restore();

      roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 12);
      ctx.strokeStyle = 'rgba(255,190,120,0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // 层号贴着 3D 汉堡往上排：和模型用的是同一张厚度表，不会飘
      const rectA = rect;
      const anchor = this.scene3d.assemblyAnchor();
      let acc = 0;
      this.stack.forEach((layer, i) => {
        const top = rectA.y + anchor.y - acc - 5;
        text(ctx, String(i + 1), rectA.x + rectA.w - 7, top, {
          size: 10, align: 'right', color: 'rgba(255,255,255,0.3)',
        });
        const off = layer.offset ?? 0;
        if (Math.abs(off) > 0.3) {
          text(ctx, '歪', rectA.x + rectA.w - 17, top, {
            size: 8.5, align: 'right',
            color: Math.abs(off) > 0.62 ? PALETTE.bad : 'rgba(255,190,110,0.5)',
          });
        }
        acc += this.scene3d.layerHeight(layer.type);
      });

      // 空台提示：拖拽时不画（那时玩家已经知道该放哪了，别拿字挡视线）
      if (!this.stack.length && !this.effects.length && !this.drag) {
        roundRect(ctx, rectA.x + 14, rectA.y + 12, rectA.w - 28, 44, 10);
        ctx.fillStyle = 'rgba(12,8,9,0.66)';
        ctx.fill();
        text(ctx, '从右边拿配料，拖到面包上松手', rectA.x + rectA.w / 2, rectA.y + 29, {
          size: 11.5, color: 'rgba(240,222,198,0.88)', align: 'center', weight: 600,
        });
        text(ctx, '酱要按住瓶子，从面包这头拖到那头', rectA.x + rectA.w / 2, rectA.y + 45, {
          size: 10.5, color: 'rgba(224,205,182,0.62)', align: 'center',
        });
      }
    } else {
      roundRect(ctx, b.x, b.y, b.w, b.h, 14);
      const g = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
      g.addColorStop(0, 'rgba(58,40,32,0.55)');
      g.addColorStop(1, 'rgba(32,22,18,0.75)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,190,120,0.13)';
      ctx.stroke();

      if (!this.stack.length) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        drawLayer(ctx, 'bun_bottom', cx, baseY, layerW, lh);
        ctx.restore();
        if (!this.effects.length) {
          text(ctx, '从右边拖配料放到面包上', cx, baseY - 62, {
            size: 13, color: 'rgba(220,200,175,0.6)', align: 'center',
          });
          text(ctx, '酱要按住瓶子拖过整个面包', cx, baseY - 40, {
            size: 11, color: 'rgba(220,200,175,0.4)', align: 'center',
          });
        }
      } else {
        let y = baseY;
        drawLayer(ctx, 'bun_bottom', cx, y, layerW, lh);
        y -= lh - 1;
        this.stack.forEach((layer, i) => {
          const off = layer.offset ?? 0;
          drawLayer(ctx, layer.type, cx + off * layerW * 0.17, y, layerW, lh, {
            cook: layer.cook ?? 0.85,
            coverage: layer.coverage,
            seeds: null,
          });
          // 层号：留出虚线尺的位置，别和虚线粘在一起
          text(ctx, String(i + 1), cx - layerW / 2 - 26, y - lh / 2, {
            size: 10, color: 'rgba(255,255,255,0.28)', align: 'right',
          });
          y -= lh - 1;
        });
        // 顶堡半透明悬空
        ctx.save();
        ctx.globalAlpha = 0.55;
        drawLayer(ctx, 'bun_top', cx, y + 4, layerW, lh * 1.2);
        ctx.restore();
        text(ctx, '顶堡', cx + layerW / 2 + 22, y - 4, { size: 10, color: 'rgba(255,255,255,0.3)' });
      }

      // 层高尺
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = PALETTE.accent;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(b.x + 40, baseY + 6);
      ctx.lineTo(b.x + 40, b.y + 18);
      ctx.stroke();
      ctx.restore();
    }

    // 撤销 / 清空（撤销高频 → 大按钮；清空危险 → 小按钮 + 二次确认）
    this.smallButton(ctx, p.x + p.w - 176, p.y + 6, 96, 28, '↶ 撤销', 'undo', { tone: 'primary' });
    const armed = this.elapsed < this.clearArm;
    this.smallButton(ctx, p.x + p.w - 74, p.y + 6, 62, 28, armed ? '确认?' : '清空', 'clear',
      { tone: armed ? 'danger' : 'plain' });

    // 目标对比：一整条「步骤轨道」，当前该放的那层高亮
    const order = this.activeOrder;
    if (order) {
      const need = stackOf(order.recipe);
      const got = this.stack.map((l) => l.type);
      const step = this.firstMismatch();
      const done = step >= need.length && this.stack.length === need.length;

      const panelX = b.x + 312;
      const listTop = b.y + 42;
      const listH = b.h - 52;
      const rowH = Math.min(19, listH / Math.max(need.length, 1));

      // 顶部一句话说清「现在该放什么」
      roundRect(ctx, panelX, b.y + 10, b.w - 312 - 6, 24, 8);
      ctx.fillStyle = done ? 'rgba(110,231,168,0.14)' : 'rgba(255,180,90,0.13)';
      ctx.fill();
      ctx.strokeStyle = done ? 'rgba(110,231,168,0.45)' : 'rgba(255,190,110,0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
      const extra = this.stack.length > need.length;
      const wrongAt = step < Math.min(need.length, this.stack.length) ? step : -1;
      const tip = done ? '配料齐了，炸好薯条再端走'
        : extra ? `多放了 ${this.stack.length - need.length} 层，撤销一下`
          : wrongAt >= 0 ? `第 ${wrongAt + 1} 层放错了：应该是${layerName(need[wrongAt])}`
            : `下一层 ${step + 1}/${need.length}：${layerName(need[step])}`;
      text(ctx, tip, panelX + 10, b.y + 23, {
        size: 12, weight: 700,
        color: done ? PALETTE.good : extra || wrongAt >= 0 ? PALETTE.bad : '#ffd9a0',
      });

      need.forEach((t, i) => {
        const mine = got[i];
        const ok = mine === t;
        // 已经叠到这一层却放错了 → 打叉；还没叠到 → 高亮成「该放这个」
        const wrong = !ok && i < this.stack.length;
        const cur = !ok && i >= this.stack.length && i === step;
        const rowY = listTop + i * rowH + rowH / 2;
        if (cur) {
          // 当前该放的一行：底色 + 左侧竖条，扫一眼就能定位
          roundRect(ctx, panelX - 4, rowY - rowH / 2 + 1, b.w - 312 + 4, rowH - 2, 6);
          ctx.fillStyle = 'rgba(255,180,90,0.16)';
          ctx.fill();
        }
        const iconSize = Math.min(18, rowH - 2);
        drawIngredientChip(ctx, t, panelX + 9, rowY, iconSize, {
          state: ok ? 'done' : wrong ? 'wrong' : cur ? 'current' : undefined,
        });
        text(ctx, `${i + 1}`, panelX + 28, rowY + 1, {
          size: 10, align: 'right',
          color: ok ? 'rgba(110,231,168,0.85)' : cur ? PALETTE.accent : 'rgba(255,255,255,0.32)',
        });
        const runLen = need.filter((x) => x === t).length;
        const runIdx = need.slice(0, i + 1).filter((x) => x === t).length;
        text(ctx, runLen > 1 ? `${layerName(t)} ${runIdx}/${runLen}` : layerName(t), panelX + 36, rowY + 1, {
          size: 12, weight: cur ? 700 : 500,
          color: ok ? 'rgba(160,235,190,0.9)' : wrong ? PALETTE.bad : cur ? '#ffe0b8' : 'rgba(220,205,190,0.68)',
        });
        if (ok) text(ctx, '✓', panelX + 150, rowY + 1, { size: 12, color: PALETTE.good });
        else if (wrong) text(ctx, '✗', panelX + 150, rowY + 1, { size: 12, color: PALETTE.bad });
      });
    }
  }

  /**
   * 手上的东西：拖拽中的配料跟着指针走，面包上方画出落点环；
   * 挤酱时在面包上实时画出酱线 + 一条覆盖度条。
   */
  drawDrag(ctx) {
    const d = this.drag;
    if (!d) return;
    // 拖到一半按 Tab 切到前厅：前厅不画这套提示，但手上还拿着（松手仍然落位）
    if (this.view !== 'kitchen') return;
    const z = this.assemblyZone();
    const padY = z.top + 2;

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

  drawSide(ctx) {
    const p = L.side;
    panel(ctx, p.x, p.y, p.w, p.h);
    text(ctx, '配料台', p.x + 18, p.y + 26, { size: 15, weight: 700 });
    text(ctx, `拖到左边的面包上 · 快捷键 1-${this.shelf.length}`, p.x + p.w - 18, p.y + 26,
      { size: 11, color: PALETTE.muted, align: 'right' });

    // 配料格子：4 列等宽小格，一格一种料，点一下直接加一片（要两片的单会显示 ×2）
    const items = this.shelf;
    const cols = 4;
    const gap = 6;
    const cellW = (p.w - 28 - gap * (cols - 1)) / cols;
    const cellH = 76;
    const rows = Math.ceil(items.length / cols);
    const { need, got } = this.needCounts();
    items.forEach((type, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = p.x + 14 + col * (cellW + gap);
      const y = p.y + 42 + row * (cellH + gap);
      this.shelfButton(ctx, x, y, cellW, cellH, type, `shelf:${type}`, {
        cell: true,
        need: need[type] || 0,
        got: got[type] || 0,
        stock: this.stock(type),
        fresh: this.freshDays(type),
      });
    });

    // 生肉饼
    const rawY = p.y + 42 + rows * (cellH + gap) + 4;
    this.shelfButton(ctx, p.x + 14, rawY, p.w - 28, 54, 'patty', 'rawPatty', {
      label: '生肉饼 → 烤台', sub: '空格键',
      need: this.activeOrder?.pattyCount || 0,
      got: this.tray.length,
      stock: this.stock('patty'),
      fresh: this.freshDays('patty'),
    });

    // 当前订单信息
    const infoY = rawY + 72;
    // 信息卡铺满剩余高度：没单的时候不至于剩一大块空面板
    const infoH = Math.max(96, p.y + p.h - 90 - infoY);
    roundRect(ctx, p.x + 14, infoY, p.w - 28, infoH, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.stroke();
    const order = this.activeOrder;
    if (order) {
      text(ctx, `当前 #${order.index + 1} · ${order.customer.name}`, p.x + 28, infoY + 22, { size: 12, weight: 600 });
      const ratio = clamp((order.patienceLeft ?? order.patience ?? 0) / (order.maxPatience || order.patience || 1), 0, 1);
      this.progressBar(ctx, p.x + 28, infoY + 42, p.w - 84, 8, ratio,
        ratio > 0.5 ? PALETTE.good : ratio > 0.25 ? PALETTE.gold : PALETTE.bad);
      text(ctx, `${Math.ceil((order.patienceLeft ?? 0) / 1000)}s`, p.x + p.w - 24, infoY + 46, {
        size: 12, color: PALETTE.muted, align: 'right',
      });
      const patties = this.stack.filter((l) => l.type === 'patty').length;
      text(ctx, `需要肉饼 ${order.pattyCount} 个 · 已放 ${patties} 个`, p.x + 28, infoY + 68, {
        size: 11, color: patties === order.pattyCount ? PALETTE.good : PALETTE.muted,
      });
      // 下一步做什么
      const need = stackOf(order.recipe);
      const step = this.firstMismatch();
      const nextTip = step >= need.length ? '配料齐了，把薯条/饮料备好就能端走'
        : `下一步：第 ${Math.min(step + 1, need.length)} 层 ${layerName(need[step])}`;
      text(ctx, nextTip, p.x + 28, infoY + 92, { size: 11, color: 'rgba(255,215,170,0.85)' });
      // 薯条 / 饮料状态：没点的直接标「不需要」，别让玩家白等
      const basket = this.fryers.find((b) => b && b.orderId === order.id);
      const fryTip = !order.fries ? '薯条：这单没点'
        : order.friesDone ? '薯条 ✓ 已装盒'
          : basket ? `薯条炸中（${friesLabel(basket.t).label}）` : '薯条：还没下锅';
      text(ctx, fryTip, p.x + 28, infoY + 114, {
        size: 11,
        color: !order.fries ? 'rgba(190,175,160,0.55)'
          : order.friesDone ? PALETTE.good : basket ? PALETTE.gold : 'rgba(255,140,120,0.9)',
      });
      const drinkTip = !order.drink ? '饮料：这单没点'
        : this.drinkReady(order) ? `${DRINKS[order.drink].name} ✓ 已接好`
          : `${DRINKS[order.drink].name}：去水吧接一杯`;
      text(ctx, drinkTip, p.x + 28, infoY + 134, {
        size: 11,
        color: !order.drink ? 'rgba(190,175,160,0.55)'
          : this.drinkReady(order) ? PALETTE.good : 'rgba(255,140,120,0.9)',
      });
      if (infoH > 170) {
        const haves = this.staff.map((e) => `${ROLES[e.role]?.emoji || ''}${e.name}`).join(' ');
        text(ctx, haves ? `在岗：${haves}` : '没雇人：全得自己来', p.x + 28, infoY + 160, {
          size: 10.5, color: 'rgba(160,210,255,0.7)',
        });
        text(ctx, '点右上「经营」可采购/招人', p.x + 28, infoY + 178, {
          size: 10.5, color: 'rgba(190,175,160,0.6)',
        });
      }
    } else {
      text(ctx, '还没接到单', p.x + p.w / 2, infoY + infoH / 2 - 12, {
        size: 13, color: 'rgba(220,200,180,0.55)', align: 'center',
      });
      text(ctx, '去前厅点客人头顶的「接单」', p.x + p.w / 2, infoY + infoH / 2 + 10, {
        size: 11, color: 'rgba(200,185,170,0.4)', align: 'center',
      });
    }

    // 出餐
    this.serveButton(ctx);
  }

  shelfButton(ctx, x, y, w, h, type, id, opts = {}) {
    const hover = this.inRect(this.pointer.x, this.pointer.y, x, y, w, h);
    const need = opts.need || 0;
    const got = opts.got || 0;
    const left = Math.max(0, need - got);
    const enough = need > 0 && left === 0;
    const unnecessary = need === 0;

    // 已经放够的配料整体压暗，视线自然会落到「还差的那几个」上
    ctx.save();
    if (enough) ctx.globalAlpha = 0.55;
    roundRect(ctx, x, y, w, h, 12);
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, hover ? 'rgba(255,190,110,0.20)' : 'rgba(255,255,255,0.055)');
    g.addColorStop(1, hover ? 'rgba(255,140,60,0.10)' : 'rgba(255,255,255,0.025)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = left > 0 ? 'rgba(255,190,110,0.42)' : hover ? 'rgba(255,190,110,0.55)' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = left > 0 ? 1.6 : hover ? 2 : 1;
    ctx.stroke();
    ctx.lineWidth = 1;

    const label = opts.label || LAYERS[type]?.name || type;
    if (opts.cell) {
      // 格子：图标居中、名字压在下沿，一眼全是「同一种东西」
      const isz = Math.min(34, Math.round(w * 0.46));
      drawIcon(ctx, type, x + w / 2, y + h / 2 - 6, isz);
      text(ctx, label, x + w / 2, y + h - 13, { size: 10.5, weight: 600, align: 'center' });
    } else if (opts.compact) {
      drawIcon(ctx, type, x + w / 2, y + h / 2 - 8, 26);
      text(ctx, label, x + w / 2, y + h - 14, { size: 11, weight: 600, align: 'center' });
    } else {
      drawIcon(ctx, type, x + 30, y + h / 2, 34);
      text(ctx, label, x + 56, y + h / 2 - (opts.sub ? 8 : 0), { size: 13, weight: 600 });
      if (opts.sub) text(ctx, opts.sub, x + 56, y + h / 2 + 12, { size: 10, color: PALETTE.muted });
    }
    ctx.restore();

    // 数量角标：「这张单还要几片」，比任何文字说明都直接
    if (need > 0) {
      const pillW = enough ? 26 : 32;
      const pillH = 17;
      const px = x + w - pillW - 6;
      const py = y + 6;
      roundRect(ctx, px, py, pillW, pillH, pillH / 2);
      ctx.fillStyle = enough ? 'rgba(110,231,168,0.2)' : 'rgba(255,140,60,0.9)';
      ctx.fill();
      ctx.strokeStyle = enough ? 'rgba(110,231,168,0.5)' : 'rgba(255,210,150,0.55)';
      ctx.stroke();
      text(ctx, enough ? '✓' : `×${left}`, px + pillW / 2, py + pillH / 2 + 0.5, {
        size: enough ? 12 : 11, weight: 800, align: 'center',
        color: enough ? PALETTE.good : '#301605',
      });
    } else if (unnecessary && opts.need !== undefined) {
      // 这张单用不到：给个极淡的标记，免得以为是坏掉的按钮
      text(ctx, '—', x + w - 14, y + 18, { size: 11, color: 'rgba(255,255,255,0.18)', align: 'center' });
    }

    // 库存角标：还剩几份、是不是临期；没货标红（点了会走加急调货）
    if (opts.stock !== undefined) {
      const low = opts.stock <= 0;
      const nearly = !low && opts.fresh !== null && opts.fresh !== undefined && opts.fresh <= 1;
      if (opts.cell) {
        text(ctx, low ? '缺货' : `存${opts.stock}`, x + 6, y + h - 3, {
          size: 9, weight: 700,
          color: low ? 'rgba(255,120,110,0.95)' : 'rgba(200,185,170,0.5)',
        });
        if (nearly) {
          text(ctx, `${opts.fresh}天到期`, x + w - 6, y + h - 3, {
            size: 8.5, align: 'right', color: 'rgba(255,170,90,0.9)',
          });
        }
      } else {
        text(ctx, low ? '缺货 · 点击加急' : `库存 ${opts.stock} 份`, x + w - 10, y + h - 7, {
          size: 9.5, weight: 600, align: 'right',
          color: low ? 'rgba(255,120,110,0.95)' : 'rgba(200,185,170,0.55)',
        });
      }
    }

    // 正在被拿起的那一格：描一圈亮边 + 一句「拿着呢」，手感上才像真的拎起来了
    if (this.drag?.type === type) {
      roundRect(ctx, x - 1, y - 1, w + 2, h + 2, 12);
      ctx.strokeStyle = 'rgba(255,205,130,0.75)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineWidth = 1;
      text(ctx, '拿着呢', x + w / 2, y + h - 26, {
        size: 9.5, weight: 700, align: 'center', color: PALETTE.accent,
      });
    }

    this.hits.push({ id, x, y, w, h });
  }

  serveButton(ctx) {
    const b = L.serveBtn;
    const order = this.activeOrder;
    const block = this.serveBlock();
    const enabled = !!order && !block;
    const hover = this.inRect(this.pointer.x, this.pointer.y, b.x, b.y, b.w, b.h);
    roundRect(ctx, b.x, b.y, b.w, b.h, 14);
    if (enabled) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.2);
      const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
      g.addColorStop(0, hover ? '#ffcf6b' : '#ffb347');
      g.addColorStop(1, '#ff7a3d');
      ctx.fillStyle = g;
      ctx.save();
      ctx.shadowColor = 'rgba(255,140,60,0.55)';
      ctx.shadowBlur = (hover ? 30 : 16) + pulse * 8;
      ctx.fill();
      ctx.restore();
      text(ctx, '端给客人 ▸', b.x + b.w / 2, b.y + b.h / 2 - 8, {
        size: 17, weight: 800, color: '#2b1408', align: 'center',
      });
      text(ctx, '端到前厅点客人 · 空格键', b.x + b.w / 2, b.y + b.h / 2 + 14, {
        size: 10, color: 'rgba(43,20,8,0.6)', align: 'center',
      });
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fill();
      text(ctx, block || '先选一张小票', b.x + b.w / 2, b.y + b.h / 2 - 6, {
        size: 14, color: 'rgba(220,200,180,0.45)', align: 'center',
      });
      text(ctx, '汉堡 → 薯条/饮料 → 装配 → 端过去', b.x + b.w / 2, b.y + b.h / 2 + 14, {
        size: 9.5, color: 'rgba(220,200,180,0.28)', align: 'center',
      });
    }
    ctx.strokeStyle = enabled ? 'rgba(255,230,180,0.5)' : 'rgba(255,255,255,0.08)';
    ctx.stroke();
    this.hits.push({ id: 'serve', x: b.x, y: b.y, w: b.w, h: b.h });
  }

  smallButton(ctx, x, y, w, h, label, id, { tone = 'plain' } = {}) {
    const hover = this.inRect(this.pointer.x, this.pointer.y, x, y, w, h);
    roundRect(ctx, x, y, w, h, 9);
    if (tone === 'primary') ctx.fillStyle = hover ? 'rgba(255,180,90,0.30)' : 'rgba(255,178,86,0.16)';
    else if (tone === 'danger') ctx.fillStyle = hover ? 'rgba(255,90,80,0.28)' : 'rgba(255,255,255,0.05)';
    else ctx.fillStyle = hover ? 'rgba(255,180,90,0.20)' : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = tone === 'primary' ? 'rgba(255,190,110,0.55)'
      : tone === 'danger' ? 'rgba(255,120,100,0.4)' : 'rgba(255,200,150,0.18)';
    ctx.stroke();
    text(ctx, label, x + w / 2, y + h / 2 + 1, {
      size: 12, color: tone === 'primary' ? '#ffe4c0' : PALETTE.text, align: 'center',
    });
    this.hits.push({ id, x, y, w, h });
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
    const w = 300;
    const x = VIEW.W / 2 - w / 2;
    const y = 78;
    roundRect(ctx, x, y, w, 40, 20);
    ctx.fillStyle = 'rgba(220,60,50,0.85)';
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
  }

  pointerMove(x, y) {
    this.pointer.x = x;
    this.pointer.y = y;
    const d = this.drag;
    if (!d) return;
    d.x = x;
    d.y = y;
    if (d.mode === 'squeeze') this.squeezeAt(x, y);
  }

  /** 松手：拖拽中的配料就地落位 / 结束挤酱 */
  pointerUp(x, y) {
    if (!this.drag) return;
    this.endDrag(x, y);
  }

  /** 指针跑出画面 / 被打断：当成「没放好」，不扣料 */
  pointerCancel() {
    this.drag = null;
  }

  dispatch(hit) {
    const { id } = hit;
    if (id === 'ticket') {
      this.selected = hit.index;
      this.audio.click();
    } else if (id === 'grill') {
      this.clickGrillSlot(hit.index);
    } else if (id === 'tray') {
      this.takeTray(hit.index);
    } else if (id === 'fry') {
      this.clickFry(hit.index);
    } else if (id === 'drink') {
      this.clickDrink(hit.type);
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
    } else if (id === 'pause') {
      this.togglePause();
    } else if (id === 'toggle3d') {
      this.toggle3d();
    } else if (id === 'quality') {
      this.quality = this.quality > 0.5 ? 0.5 : 1;
      this.flashHint(this.quality > 0.5 ? '画质：高清（含 Bloom）' : '画质：流畅（关闭 Bloom）');
    } else if (id === 'quit') {
      this.running = false;
      this.onQuit(this.summary());
    } else if (id === 'view') {
      this.setView(this.view === 'lobby' ? 'kitchen' : 'lobby');
    } else if (id.startsWith('r:')) {
      this.restaurant.dispatch(id, hit);
    } else if (id.startsWith('shelf:')) {
      // 不再是「点一下就直接加一层」：配料要自己拿起来、放到汉堡上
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
    if (key === 'Tab') {
      if (this.serving) {
        this.cancelServe();
        return true;
      }
      this.setView(this.view === 'lobby' ? 'kitchen' : 'lobby');
      return true;
    }
    const n = Number(key);
    if (n >= 1 && n <= this.shelf.length) {
      this.pushLayer(this.shelf[n - 1]);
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
