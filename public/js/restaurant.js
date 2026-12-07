/**
 * 前厅：店铺空间、顾客走动 / 排队 / 点单 / 就座用餐、装修商店
 * 视角是「面朝店内的斜俯视」，所有物体按脚底 y 排序，实现前后遮挡。
 */
import {
  PALETTE, roundRect, panel, text, drawWalker, drawMoodBubble,
  drawMiniBurger, drawCustomer,
} from './art.js';
import {
  DECOR, DECOR_BY_ID, DECOR_SETS, DECOR_SET_OF, drawDecor, drawShopIcon,
  decorEffects, setProgress,
} from './decor.js';
import { LAYERS } from './shared/recipes.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

/** 房间几何（逻辑分辨率 1280×760，顶部 64px 是 HUD） */
export const ROOM = {
  frame: { x: 20, y: 74, w: 930, h: 666 },
  wall: { x: 20, y: 74, w: 930, h: 186 },
  floor: { x: 20, y: 260, w: 930, h: 480 },
  counter: { x: 548, y: 446, w: 386, h: 110 },
  chef: { x: 742, y: 500 },
  door: { x: 470, y: 726 },
  doorTop: { x: 470, y: 664 },
  exit: { x: 470, y: 810 },
  // 后墙左侧的外带窗口 + 窗口前的小台面
  takeout: { x: 30, y: 124, w: 106, h: 92, ledge: { x: 24, y: 298, w: 120, h: 34 } },
};

// 堂食排队位：默认最多 3 人在队里（MAX_QUEUE），买了「卡座沙发」+1 才会用上第 4 个位置
// 斜着往后退（x 增、y 也增），后来的客人从门口走进来才不用从前面那位的身体里穿过去
const QUEUE_SLOTS = [
  { x: 612, y: 608 },
  { x: 696, y: 642 },
  { x: 780, y: 676 },
  { x: 864, y: 710 },
];

// 外带排队位（站在外带窗口前的小台面前，拿到汉堡直接走）
const TAKEOUT_SLOTS = [
  { x: 188, y: 396 },
  { x: 188, y: 488 },
];

/**
 * 座位区一分为二：
 * - window 靠窗区（左上，离窗近、光线好）
 * - hall   大厅（中下，离门近、进出方便）
 */
const TABLES = [
  { x: 300, y: 352, r: 46, zone: 'window' },
  { x: 452, y: 330, r: 42, zone: 'window' },
  { x: 330, y: 540, r: 48, zone: 'hall' },
  { x: 140, y: 640, r: 46, zone: 'hall' },
  { x: 300, y: 704, r: 42, zone: 'hall' },
];

const WALK_SPEED = 132;
const DIRTY_TIME = 9; // 桌子脏了之后多久自动收拾干净

export class Restaurant {
  constructor(game) {
    this.game = game;
    this.time = 0;
    this.walkers = [];
    this.hits = [];
    this.shopOpen = false;
    this.spawnTimer = 2.4;
    this.seatSeq = 0;
    this.turnovers = 0;      // 翻台次数（收拾过的脏桌）
    this.cleaned = 0;
    this.notice = { text: '', life: 0 };
    this.seats = this.buildSeats();
  }

  buildSeats() {
    const seats = [];
    for (const t of TABLES) {
      seats.push({ x: t.x - t.r - 22, y: t.y + 6, face: 1, taken: null, dirty: 0, table: t });
      seats.push({ x: t.x + t.r + 22, y: t.y + 6, face: -1, taken: null, dirty: 0, table: t });
    }
    return seats;
  }

  /** 有空位的桌子（脏桌不算） */
  freeSeat() {
    return this.seats.find((s) => !s.taken && s.dirty <= 0);
  }

  reset() {
    this.walkers = [];
    this.spawnTimer = 2.4;
    this.seats = this.buildSeats();
    this.shopOpen = false;
    this.turnovers = 0;
    this.cleaned = 0;
    this.notice = { text: '', life: 0 };
  }

  get decor() {
    return decorEffects(this.game.decor);
  }

  /* ------------------------------------------------------------ 顾客 */

  spawn(order) {
    const takeaway = !!order.takeaway;
    this.walkers.push({
      id: order.id,
      order: null,
      reserved: order,
      customer: order.customer,
      kind: takeaway ? 'takeaway' : 'dine',
      x: ROOM.door.x,
      y: ROOM.exit.y,
      tx: ROOM.doorTop.x,
      ty: ROOM.doorTop.y,
      stage: 'enter',
      dir: 1,
      mood: 1,
      t: Math.random() * 10,
      seat: null,
      eating: 0,
      walkPhase: 0,
      carrying: false,
      bubble: 0,
    });
    const isInfluencer = order.customer.kind === 'influencer';
    this.notice = {
      text: isInfluencer
        ? '📹 探店网红进店了！做砸会被挂差评'
        : `${order.customer.name} 进店了${takeaway ? '（外带）' : ''}`,
      life: isInfluencer ? 3.4 : 2.4,
    };
    if (isInfluencer) this.game.onToast?.('📹 网红探店 · 优先出这一单');
  }

  /** 排队中的人；传 kind 只取对应动线 */
  line(kind) {
    return this.walkers.filter((w) => (
      (w.stage === 'queue' || w.stage === 'ordering' || w.stage === 'enter'
        || w.stage === 'order_chat')
      && (!kind || (w.kind || 'dine') === kind)
    ));
  }

  /** 堂食队列上限：排队位数量与"同时接单容量"取小（买卡座沙发可 +1） */
  get capacity() {
    return Math.min(QUEUE_SLOTS.length, this.game.maxQueue ?? QUEUE_SLOTS.length);
  }

  /** 外带队列上限 */
  get takeoutCapacity() {
    return TAKEOUT_SLOTS.length;
  }

  /** 还没拿到餐的顾客数量（用来判断这一天能不能打烊） */
  get pending() {
    return this.line().length;
  }

  byId(id) {
    return this.walkers.find((w) => w.id === id);
  }

  /** 出餐成功：外带客人拿到就走，堂食客人端着盘子去坐下 */
  serve(customerId) {
    const w = this.byId(customerId);
    if (!w) return;
    const takeaway = (w.kind || 'dine') === 'takeaway';

    if (!takeaway) {
      const seat = this.freeSeat();
      if (seat) {
        seat.taken = w.id;
        w.seat = seat;
        w.stage = 'toSeat';
        w.tx = seat.x;
        w.ty = seat.y;
        w.carrying = true;
        w.mood = 1;
        this.notice = { text: `${w.customer.name} 入座了`, life: 2 };
        return;
      }
      // 没空桌（都坐满或都是脏桌）→ 只好打包
      this.notice = { text: '没空桌了，这单打包带走', life: 2.6 };
    } else {
      this.notice = { text: `${w.customer.name} 打包带走`, life: 2 };
    }

    w.stage = 'leave';
    w.carrying = true;
    w.mood = 1;
    w.tx = ROOM.exit.x;
    w.ty = ROOM.exit.y;
  }

  /** 等太久走了 */
  leave(customerId) {
    const w = this.byId(customerId);
    if (!w) return;
    if (w.seat) {
      w.seat.taken = null;
      w.seat = null;
    }
    w.stage = 'leave';
    w.mood = 0.05;
    w.carrying = false;
    w.tx = ROOM.exit.x;
    w.ty = ROOM.exit.y;
    this.notice = { text: `${w.customer.name} 等不及走了`, life: 2.4 };
  }

  /**
   * 点单台词：把预留订单拆成一句一句，客人是「说」出来的。
   * 这是「点单快感」的核心 —— 单子不是凭空出现在左栏的。
   */
  orderChat(w) {
    const recipe = w.reserved?.recipe || [];
    const counts = {};
    for (const t of recipe.slice(1, -1)) {
      if (t === 'patty') continue;
      counts[t] = (counts[t] || 0) + 1;
    }
    const lines = [w.customer.kind === 'critic' ? '我评过的店不少，别让我失望。' : '老板，点单！'];
    for (const [t, n] of Object.entries(counts)) {
      lines.push(`要 ${LAYERS[t]?.name || t}${n > 1 ? ` ×${n}` : ''}`);
    }
    lines.push((w.kind || 'dine') === 'takeaway' ? '帮我打包，赶时间' : '在店里吃');
    return lines;
  }

  /** 玩家点了客人 → 正式下单，小票进左栏（带一声铃和「记单」飘字） */
  takeOrder(id) {
    const w = this.byId(id);
    if (!w || w.stage !== 'order_chat') return false;
    const placed = this.game.placeOrder(id);
    if (!placed) return false;
    w.order = placed;
    w.stage = 'ordering';
    w.bubble = 1.6;
    w.chat = null;
    w.mood = 1;
    this.game.audio.bell();
    this.game.popText('✓ 记单', w.x, w.y - 158, PALETTE.good, 16, 1);
    this.notice = { text: `${w.customer.name} 的单已记下`, life: 2 };
    return true;
  }

  /** 一天结束：清场 */
  clear() {
    for (const w of this.walkers) if (w.seat) w.seat.taken = null;
    this.walkers = [];
  }

  /* ------------------------------------------------------------ 更新 */

  update(dt) {
    this.time += dt;
    if (this.notice.life > 0) this.notice.life -= dt;
    const eff = this.game.effect || {};

    // 脏桌：有保洁就自动收拾，没保洁基本只能玩家自己点（自愈极慢）
    for (const s of this.seats) {
      if (s.dirty > 0) {
        s.dirty = Math.max(0, s.dirty - dt * (eff.cleanSpeed ?? 0.35));
        if (s.dirty <= 0 && !s.taken) {
          this.turnovers += 1;
          const rep = (eff.cleanRep || 0) * 0.6;
          if (rep) this.game.rep = clamp(this.game.rep + rep, 0, 100);
        }
      }
    }

    // 进店：看下一位客人是堂食还是外带，各看各的队列有没有空
    this.spawnTimer -= dt;
    const nextTakeaway = !!this.game.pending?.[0]?.takeaway;
    const hasRoom = nextTakeaway
      ? this.line('takeaway').length < this.takeoutCapacity
      : this.line('dine').length < this.capacity;
    if (this.spawnTimer <= 0 && hasRoom) {
      const reserved = this.game.reserveCustomer();
      if (reserved) {
        this.spawn(reserved);
        // 到店间隔由 Game.arrivalGap() 给：前几天的客人不会一拥而上
        this.spawnTimer = this.game.arrivalGap() * (0.86 + Math.random() * 0.28);
      } else {
        this.spawnTimer = 0.5;
      }
    }

    const dineLine = this.line('dine');
    const takeLine = this.line('takeaway');
    for (const w of this.walkers) {
      w.t += dt;
      const kind = w.kind || 'dine';
      const slots = kind === 'takeaway' ? TAKEOUT_SLOTS : QUEUE_SLOTS;
      const queueList = kind === 'takeaway' ? takeLine : dineLine;

      // 排队位随队列变化（两条队伍各排各的）
      if (w.stage === 'queue' || w.stage === 'ordering') {
        const idx = queueList.indexOf(w);
        if (idx >= 0 && idx < slots.length) {
          w.tx = slots[idx].x;
          w.ty = slots[idx].y;
        }
      }

      // 移动
      if (w.stage !== 'eating' && w.stage !== 'ordering') {
        const d = dist(w.x, w.y, w.tx, w.ty);
        if (d > 2) {
          const step = Math.min(d, WALK_SPEED * dt);
          const nx = (w.tx - w.x) / d;
          const ny = (w.ty - w.y) / d;
          w.x += nx * step;
          w.y += ny * step;
          w.dir = nx > 0.06 ? 1 : nx < -0.06 ? -1 : w.dir;
          w.walkPhase += dt * (step / 22);
        } else {
          w.x = w.tx;
          w.y = w.ty;
          if (w.stage === 'enter') {
            // 进门后立刻改去自己的排队位，否则会在门口就"点单"
            w.stage = 'queue';
            const idx = Math.max(0, queueList.indexOf(w));
            const slot = slots[Math.min(idx, slots.length - 1)];
            w.tx = slot.x;
            w.ty = slot.y;
          } else if (w.stage === 'toSeat') {
            w.stage = 'eat';
            w.eating = 7 + Math.random() * 4;
            if (w.seat) w.dir = w.seat.face;
          } else if (w.stage === 'leave') {
            w.stage = 'done';
          }
        }
      }

      // 坐下吃饭 → 吃完留下一桌脏盘子（翻台的开始）
      if (w.stage === 'eat') {
        w.eating -= dt;
        if (w.eating <= 0) {
          if (w.seat) {
            w.seat.taken = null;
            w.seat.dirty = DIRTY_TIME;
            w.seat = null;
          }
          w.stage = 'leave';
          w.carrying = false;
          w.tx = ROOM.exit.x;
          w.ty = ROOM.exit.y;
        }
      }

      // 排队到位 → 开始点单（等玩家点「接单」，6.5 秒没反应就自己下单，免得卡流程）
      if (w.stage === 'queue' && dist(w.x, w.y, w.tx, w.ty) < 6) {
        w.stage = 'order_chat';
        w.chat = this.orderChat(w);
        w.chatIdx = 0;
        w.chatT = 0.9;
        w.chatAt = this.time;
        this.notice = { text: `${w.customer.name} 在点单台等你`, life: 2.4 };
        this.game.audio.bell();
      }

      if (w.stage === 'order_chat') {
        w.chatT -= dt;
        if (w.chatT <= 0 && w.chatIdx < (w.chat?.length ?? 0) - 1) {
          w.chatIdx += 1;
          w.chatT = 0.62;
          this.game.audio.talk?.();
        }
        // 服务员在岗时几秒就记好单；没人的时候 6.5 秒兜底，免得流程卡死
        if (this.time - (w.chatAt || 0) > (eff.autoOrder ?? 6.5)) this.takeOrder(w.id);
      }

      // 心情（由订单剩余耐心决定）
      if (w.order && w.order.state === 'waiting') {
        w.mood = clamp(w.order.patienceLeft / w.order.maxPatience, 0, 1);
      }
      if (w.bubble > 0) w.bubble -= dt;
    }

    // 谁也别踩到谁身上：站定的人不动，赶路的人让开（这一步必须在位置更新之后）
    this.separate();

    this.walkers = this.walkers.filter((w) => w.stage !== 'done');
  }

  /**
   * 顾客之间不许重叠（截图里「一个人从另一个人身体里穿过去」的根因）。
   * 判定用椭圆：2.5D 斜俯视下，横向肩宽比纵向进深更占地方，
   * 所以 x 半径 30、y 半径 22；站定的人（点单中 / 等出餐 / 坐着）不推，
   * 只推正在走的那位 —— 这样队头不会被挤得离开自己的位置。
   */
  separate() {
    const ws = this.walkers;
    if (ws.length < 2) return;
    const NX = 30;
    const NY = 22;
    const fixed = (w) => w.stage === 'eat' || w.stage === 'ordering' || w.stage === 'order_chat'
      || (w.stage === 'queue' && dist(w.x, w.y, w.tx, w.ty) < 3);

    for (let i = 0; i < ws.length; i += 1) {
      for (let j = i + 1; j < ws.length; j += 1) {
        const a = ws[i];
        const b = ws[j];
        if (a.stage === 'done' || b.stage === 'done') continue;
        const fa = fixed(a);
        const fb = fixed(b);
        if (fa && fb) continue;

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx / NX, dy / NY);
        if (d < 0.0001) {
          // 完全重合：给一个确定的分离方向，别让它们原地抽搐
          dx = i % 2 ? NX : -NX;
          dy = 6;
          d = Math.hypot(dx / NX, dy / NY);
        }
        if (d >= 1) continue;

        const ux = dx / NX / d;
        const uy = dy / NY / d;
        const ovX = (1 - d) * NX;
        const ovY = (1 - d) * NY;
        // 站定的那位不承担位移，全推给赶路的
        const shareA = fa ? 0 : fb ? 1 : 0.5;
        const shareB = 1 - shareA;
        a.x -= ux * ovX * shareA;
        a.y -= uy * ovY * shareA;
        b.x += ux * ovX * shareB;
        b.y += uy * ovY * shareB;
      }
    }
  }

  /* ------------------------------------------------------------ 交互 */

  dispatch(id, hit) {
    if (id.startsWith('r:hand:')) {
      this.game.handTo(id.slice(7));
      return true;
    }
    if (id === 'r:cancelServe') {
      this.game.cancelServe();
      return true;
    }
    if (id.startsWith('r:order:')) {
      this.takeOrder(id.slice(8));
      return true;
    }
    if (id === 'r:shop') {
      this.shopOpen = !this.shopOpen;
      return true;
    }
    if (id === 'r:cook') {
      this.game.setView('kitchen');
      return true;
    }
    if (id === 'r:clean') {
      this.cleanTable(hit?.index ?? 0);
      return true;
    }
    if (id.startsWith('r:buy:')) {
      this.game.buyDecor(id.slice(6));
      return true;
    }
    return false;
  }

  /** 收拾一张桌子：脏桌立刻恢复可用，顺手加一点声望 */
  cleanTable(tableIndex) {
    const table = TABLES[tableIndex];
    if (!table) return;
    const seats = this.seats.filter((s) => s.table === table && s.dirty > 0);
    if (!seats.length) return;
    for (const s of seats) s.dirty = 0;
    this.turnovers += 1;
    this.cleaned += 1;
    this.game.rep = Math.min(100, this.game.rep + 0.8);
    this.game.audio.click();
    this.game.popText('收拾干净 +声望', table.x, table.y - 60, '#9fe8c0', 13, 0.9);
    this.notice = { text: '桌子收拾好了，翻台 +1', life: 1.8 };
  }

  /* ------------------------------------------------------------ 渲染 */

  render(ctx, hits) {
    this.hits = hits;
    this.lastHits = hits;

    if (this.game.is3d() && this.game.scene3d) {
      this.render3d(ctx, hits);
      return;
    }

    // 房间背景是静态的，缓存到离屏画布，避免每帧重复画几十个渐变
    const key = ['poster', 'neon', 'lamp', 'window'].map((k) => (this.game.decor?.[k] ? 1 : 0)).join('');
    if (!this.cache || this.cacheKey !== key) {
      const cv = document.createElement('canvas');
      cv.width = 1280;
      cv.height = 760;
      this.drawRoom(cv.getContext('2d'));
      this.cache = cv;
      this.cacheKey = key;
    }
    ctx.drawImage(this.cache, 0, 0);
    this.drawClockHands(ctx);

    const items = [];
    // 地面装饰按 y 排序（地毯先画，当成地面）
    const owned = this.game.decor || {};
    if (owned.rug) drawDecor(ctx, 'rug', 300, 540, 1);

    TABLES.forEach((t, ti) => {
      const dirty = this.seats.some((s) => s.table === t && s.dirty > 0);
      items.push({
        y: t.y,
        fn: () => {
          this.drawTable(ctx, t);
          if (dirty) this.drawDirty(ctx, t);
        },
      });
    });
    this.registerTableHits(hits);
    this.registerServeHits(hits);
    this.registerOrderHits(hits);
    if (owned.plant) items.push({ y: 330, fn: () => drawDecor(ctx, 'plant', 884, 330, 0.92) });
    if (owned.jukebox) items.push({ y: 320, fn: () => drawDecor(ctx, 'jukebox', 505, 320, 0.86) });
    if (owned.booth) items.push({ y: 316, fn: () => drawDecor(ctx, 'booth', 636, 316, 0.95) });
    items.push({ y: ROOM.counter.y + ROOM.counter.h, fn: () => this.drawCounter(ctx) });
    items.push({ y: ROOM.takeout.ledge.y + 18, fn: () => this.drawTakeoutLedge(ctx) });

    for (const w of this.walkers) {
      items.push({ y: w.y, fn: () => this.drawWalkerEntity(ctx, w) });
    }
    items.sort((a, b) => a.y - b.y).forEach((it) => it.fn());

    this.drawQueueHints(ctx);
    if (this.game.serving) this.drawServe(ctx, hits);
    else this.drawControls(ctx, hits);
    this.drawNotice(ctx);
  }

  /** 3D 分支：房间、桌椅、家具、顾客都由 three.js 画，这里只补交互层 */
  render3d(ctx, hits) {
    this.game.scene3d.renderLobby(ctx, this);
    for (const w of this.walkers) this.drawWalkerEntity(ctx, w, true);
    this.registerTableHits(hits);
    this.registerServeHits(hits);
    this.registerOrderHits(hits);
    this.drawQueueHints(ctx);
    if (this.game.serving) this.drawServe(ctx, hits);
    else this.drawControls(ctx, hits);
    this.drawNotice(ctx);
  }

  /** 脏桌的点击热区（3D / 2D 共用） */
  registerTableHits(hits) {
    TABLES.forEach((t, ti) => {
      const dirty = this.seats.some((s) => s.table === t && s.dirty > 0);
      if (!dirty) return;
      hits.push({
        id: 'r:clean', index: ti,
        x: t.x - t.r, y: t.y - t.r * 0.62, w: t.r * 2, h: t.r * 0.8,
      });
    });
  }

  /**
   * 点单气泡的位置。排队的人站得近，后排的气泡往上错开一格，
   * 否则两个人的气泡和「接单」按钮会叠成一团，根本分不清该点哪个。
   */
  chatAnchor(w) {
    const take = (w.kind || 'dine') === 'takeaway';
    const list = this.line(w.kind || 'dine');
    const idx = Math.max(0, list.indexOf(w));
    const lift = Math.min(2, idx) * 88;
    const line = w.chat?.[w.chatIdx] || '老板，点单！';
    return {
      take,
      bx: take ? w.x + 8 : w.x,
      by: (take ? w.y - 130 : w.y - 246) - lift,
      bw: Math.max(96, 34 + line.length * 13.5),
      bh: 44,
    };
  }

  /** 「正在点单」的客人：热区对着气泡和「接单」按钮 */
  registerOrderHits(hits) {
    if (this.game.serving) return;
    for (const w of this.walkers) {
      if (w.stage !== 'order_chat') continue;
      const { bx, by, bw, bh } = this.chatAnchor(w);
      hits.push({
        id: `r:order:${w.id}`,
        x: bx - bw / 2 - 8, y: by - bh - 28, w: bw + 16, h: bh + 62,
      });
    }
  }

  /* ------------------------------------------------------------ 端菜交付 */

  /** 交付模式：给排队中的客人加点击热区（3D / 2D 共用） */
  registerServeHits(hits) {
    if (!this.game.serving) return;
    for (const w of this.walkers) {
      if (w.stage !== 'queue' && w.stage !== 'ordering') continue;
      hits.push({
        id: `r:hand:${w.id}`,
        x: w.x - 34, y: w.y - 128, w: 68, h: 138,
      });
    }
  }

  /**
   * 交付模式的前厅层：客人头顶挂名字牌 + 顶部一条「端给谁」的横幅。
   * 故意不把目标客人高亮 —— 对上名字本身就是流程的一环。
   */
  drawServe(ctx, hits) {
    const s = this.game.serving;
    if (!s) return;
    const order = this.game.queue.find((o) => o.id === s.orderId);
    if (!order) return;

    for (const w of this.walkers) {
      if (w.stage !== 'queue' && w.stage !== 'ordering') continue;
      const pending = w.reserved || w.order || w.stage === 'queue';
      if (!pending) continue;
      const label = w.customer.name;
      const tw = 18 + label.length * 13;
      // 挂在脚前的地面上：头顶那条是点单台挡板，名字牌放上去会和招牌糊在一起
      const ny = w.y + 10;
      ctx.save();
      roundRect(ctx, w.x - tw / 2, ny, tw, 22, 11);
      ctx.fillStyle = 'rgba(20,13,14,0.88)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,205,150,0.45)';
      ctx.stroke();
      text(ctx, label, w.x, ny + 15, { size: 12, weight: 600, align: 'center' });
      ctx.restore();
    }

    // 顶部横幅
    const bw = 420;
    const bx = 480 - bw / 2;
    const by = 78;
    const pulse = 0.55 + Math.sin(this.time * 4) * 0.18;
    ctx.save();
    roundRect(ctx, bx, by, bw, 56, 16);
    ctx.fillStyle = 'rgba(24,15,14,0.94)';
    ctx.fill();
    ctx.strokeStyle = `rgba(255,190,110,${pulse})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    text(ctx, '🍔', bx + 30, by + 34, { size: 22, align: 'center' });
    text(ctx, `端给 ${order.customer.name}`, bx + 56, by + 24, { size: 16, weight: 800, color: PALETTE.accent });
    text(ctx, `#${order.index + 1} · ${order.takeaway ? '外带窗口' : '堂食'} · 点一下客人交付`, bx + 56, by + 44, {
      size: 11, color: 'rgba(230,210,190,0.65)',
    });

    const cb = { x: bx + bw - 92, y: by + 14, w: 78, h: 28 };
    const hover = this.hover(cb);
    roundRect(ctx, cb.x, cb.y, cb.w, cb.h, 9);
    ctx.fillStyle = hover ? 'rgba(255,180,90,0.22)' : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,150,0.22)';
    ctx.stroke();
    text(ctx, '放回去', cb.x + cb.w / 2, cb.y + 19, { size: 12, align: 'center' });
    hits.push({ ...cb, id: 'r:cancelServe' });
  }

  drawClockHands(ctx) {
    const hh = (((this.time / 60) % 12) / 12) * Math.PI * 2 - Math.PI / 2;
    const mm = ((this.time % 60) / 60) * Math.PI * 2 - Math.PI / 2;
    ctx.strokeStyle = 'rgba(255,230,200,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(470, 132);
    ctx.lineTo(470 + Math.cos(hh) * 11, 132 + Math.sin(hh) * 11);
    ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(470, 132);
    ctx.lineTo(470 + Math.cos(mm) * 16, 132 + Math.sin(mm) * 16);
    ctx.stroke();
  }

  drawRoom(ctx) {
    const { wall, floor, frame } = ROOM;
    // 墙
    const wg = ctx.createLinearGradient(0, wall.y, 0, wall.y + wall.h);
    wg.addColorStop(0, '#33211f');
    wg.addColorStop(0.6, '#4a2f26');
    wg.addColorStop(1, '#2b1b17');
    ctx.fillStyle = wg;
    ctx.fillRect(wall.x, wall.y, wall.w, wall.h);

    // 墙裙
    ctx.fillStyle = '#221512';
    ctx.fillRect(wall.x, wall.y + wall.h - 36, wall.w, 36);
    ctx.strokeStyle = 'rgba(255,200,150,0.10)';
    ctx.lineWidth = 1;
    for (let x = wall.x + 12; x < wall.x + wall.w; x += 26) {
      ctx.beginPath();
      ctx.moveTo(x, wall.y + wall.h - 34);
      ctx.lineTo(x, wall.y + wall.h - 2);
      ctx.stroke();
    }
    // 墙面微光
    const glow = ctx.createRadialGradient(470, 210, 20, 470, 210, 320);
    glow.addColorStop(0, 'rgba(255,190,120,0.16)');
    glow.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(wall.x, wall.y, wall.w, wall.h);

    // 地板
    const fg = ctx.createLinearGradient(0, floor.y, 0, floor.y + floor.h);
    fg.addColorStop(0, '#6a4632');
    fg.addColorStop(0.4, '#5c3b2a');
    fg.addColorStop(1, '#3a261e');
    ctx.fillStyle = fg;
    ctx.fillRect(floor.x, floor.y, floor.w, floor.h);

    // 木地板缝
    for (let i = 0; i < 12; i += 1) {
      const y = floor.y + 22 + i * 42;
      ctx.strokeStyle = 'rgba(24,14,10,0.35)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(floor.x, y);
      ctx.lineTo(floor.x + floor.w, y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,214,170,0.045)';
      ctx.beginPath();
      ctx.moveTo(floor.x, y + 2);
      ctx.lineTo(floor.x + floor.w, y + 2);
      ctx.stroke();
    }
    for (let i = 0; i < 24; i += 1) {
      const x = floor.x + i * 40;
      ctx.strokeStyle = 'rgba(24,14,10,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, floor.y);
      ctx.lineTo(x + (i % 2 ? 10 : -10), floor.y + floor.h);
      ctx.stroke();
    }

    // 窗光落在地上
    for (const wx of [206, 326]) {
      const lg = ctx.createRadialGradient(wx, floor.y + 30, 10, wx, floor.y + 120, 220);
      lg.addColorStop(0, 'rgba(255,210,150,0.14)');
      lg.addColorStop(1, 'rgba(255,210,150,0)');
      ctx.fillStyle = lg;
      ctx.fillRect(floor.x, floor.y, floor.w, floor.h);
    }

    // 踢脚线阴影
    ctx.fillStyle = 'rgba(10,6,5,0.45)';
    ctx.fillRect(frame.x, wall.y + wall.h, frame.w, 8);

    // 门（底部入口）
    const d = ROOM.door;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(d.x, d.y - 6, 80, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(36,22,18,0.9)';
    roundRect(ctx, d.x - 56, d.y - 28, 112, 34, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,150,0.22)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    text(ctx, '入 口', d.x, d.y - 10, { size: 13, color: 'rgba(255,214,170,0.85)', align: 'center', weight: 600 });
    // OPEN 灯牌
    ctx.save();
    ctx.shadowColor = 'rgba(110,231,168,0.9)';
    ctx.shadowBlur = 20;
    text(ctx, 'OPEN', d.x, d.y - 48, { size: 16, color: '#6ee7a8', align: 'center', weight: 800 });
    ctx.restore();

    this.drawWindows(ctx);
    this.drawTakeout(ctx);
  }

  /** 后墙上的外带窗口（静态，跟着背景一起烘焙） */
  drawTakeout(ctx) {
    const t = ROOM.takeout;
    const cx = t.x + t.w / 2;

    // 洞口外框
    ctx.fillStyle = '#2a1a15';
    roundRect(ctx, t.x - 12, t.y - 12, t.w + 24, t.h + 26, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,120,0.30)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 窗口里的暖光（后厨的灯）
    const g = ctx.createLinearGradient(0, t.y, 0, t.y + t.h);
    g.addColorStop(0, '#ffd79a');
    g.addColorStop(0.55, '#e9a95d');
    g.addColorStop(1, '#a9622c');
    ctx.fillStyle = g;
    roundRect(ctx, t.x, t.y, t.w, t.h, 7);
    ctx.fill();

    // 窗内架子 + 待取的纸袋剪影
    ctx.fillStyle = 'rgba(94,54,26,0.32)';
    roundRect(ctx, t.x + 8, t.y + t.h - 26, t.w - 16, 7, 4);
    ctx.fill();
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = 'rgba(120,74,40,0.45)';
      roundRect(ctx, t.x + 16 + i * 25, t.y + t.h - 50, 18, 25, 4);
      ctx.fill();
    }

    // 玻璃反光
    ctx.save();
    roundRect(ctx, t.x, t.y, t.w, t.h, 7);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(t.x - 10, t.y + t.h * 0.85);
    ctx.lineTo(t.x + t.w * 0.55, t.y - 6);
    ctx.lineTo(t.x + t.w * 0.85, t.y - 6);
    ctx.lineTo(t.x + 20, t.y + t.h + 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 窗台
    ctx.fillStyle = '#e2bd8f';
    roundRect(ctx, t.x - 10, t.y + t.h - 2, t.w + 20, 12, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,245,220,0.35)';
    roundRect(ctx, t.x - 8, t.y + t.h, t.w + 16, 4, 2);
    ctx.fill();

    // 灯牌
    ctx.save();
    ctx.shadowColor = 'rgba(255,170,80,0.9)';
    ctx.shadowBlur = 16;
    text(ctx, '外 带', cx, t.y - 26, { size: 15, weight: 800, color: '#ffcf6b', align: 'center' });
    ctx.restore();
    text(ctx, 'TAKE OUT', cx, t.y - 10, { size: 8, color: 'rgba(255,225,180,0.7)', align: 'center' });
  }

  /** 外带窗口前的小台面（动态画，顾客可以站在它前面） */
  drawTakeoutLedge(ctx) {
    const l = ROOM.takeout.ledge;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(l.x + l.w / 2, l.y + l.h + 6, l.w / 2 + 8, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    const g = ctx.createLinearGradient(0, l.y, 0, l.y + l.h);
    g.addColorStop(0, '#d9b184');
    g.addColorStop(0.5, '#b98a58');
    g.addColorStop(1, '#7d5330');
    ctx.fillStyle = g;
    roundRect(ctx, l.x, l.y, l.w, l.h, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,170,0.28)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 台上的打包纸袋与杯子
    ctx.fillStyle = 'rgba(226,196,150,0.95)';
    roundRect(ctx, l.x + 16, l.y - 18, 22, 22, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,110,60,0.55)';
    roundRect(ctx, l.x + 20, l.y - 14, 14, 5, 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(240,238,232,0.9)';
    roundRect(ctx, l.x + 52, l.y - 10, 10, 12, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,196,120,0.5)';
    roundRect(ctx, l.x + 78, l.y - 6, 26, 8, 3);
    ctx.fill();

    text(ctx, '取 餐 处', l.x + l.w / 2, l.y + l.h + 16, {
      size: 10, color: 'rgba(255,215,170,0.6)', align: 'center',
    });
    ctx.restore();
  }

  /** 桌上吃完没收拾的盘子（翻台可见） */
  drawDirty(ctx, t) {
    const y = t.y - 26;
    for (const s of [-1, 1]) {
      const px = t.x + s * t.r * 0.44;
      ctx.fillStyle = 'rgba(242,236,222,0.95)';
      ctx.beginPath();
      ctx.ellipse(px, y + 2, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(198,176,146,0.6)';
      ctx.beginPath();
      ctx.ellipse(px, y + 1, 8, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(146,96,56,0.7)';
      ctx.beginPath();
      ctx.arc(px - 3, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px + 4, y + 1, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(232,238,242,0.9)';
    roundRect(ctx, t.x + 6, y - 13, 9, 13, 3);
    ctx.fill();

    const box = { x: t.x - t.r, y: t.y - t.r * 0.62, w: t.r * 2, h: t.r * 0.8 };
    const hover = this.hover(box);
    ctx.save();
    ctx.globalAlpha = hover ? 1 : 0.75;
    ctx.fillStyle = hover ? 'rgba(255,196,120,0.9)' : 'rgba(255,200,150,0.6)';
    roundRect(ctx, t.x - 26, y - 30, 52, 18, 9);
    ctx.fill();
    text(ctx, hover ? '点击收拾' : '待收拾', t.x, y - 17, {
      size: 10, align: 'center', color: '#2a1608', weight: 700,
    });
    ctx.restore();
  }

  drawWindows(ctx) {
    // 买了落地窗 → 换成两扇临街大窗，墙外能看见楼房和路灯
    const big = !!this.game.decor?.window;
    for (const wx of [210, 330]) {
      const w = big ? 136 : 104;
      const h = big ? 122 : 78;
      const top = big ? 58 : 96;
      ctx.fillStyle = 'rgba(18,26,40,0.85)';
      roundRect(ctx, wx - w / 2 - 4, top - 4, w + 8, h + 8, 6);
      ctx.fill();
      ctx.fillStyle = 'rgba(60,90,130,0.35)';
      roundRect(ctx, wx - w / 2, top, w, h, 4);
      ctx.fill();

      // 窗外街景
      if (big) {
        ctx.save();
        roundRect(ctx, wx - w / 2, top, w, h, 4);
        ctx.clip();
        ctx.fillStyle = 'rgba(28,42,64,0.9)';
        ctx.fillRect(wx - w / 2, top + h * 0.5, w, h * 0.5);
        // 楼房剪影
        const bw = [22, 16, 28, 18, 24];
        let bx = wx - w / 2 - 4;
        for (let i = 0; i < bw.length; i += 1) {
          const bh = 26 + ((i * 13) % 34);
          ctx.fillStyle = i % 2 ? 'rgba(24,32,48,0.95)' : 'rgba(34,44,62,0.95)';
          ctx.fillRect(bx, top + h - bh, bw[i], bh);
          // 亮着的窗
          ctx.fillStyle = 'rgba(255,205,140,0.55)';
          for (let r = 0; r < Math.floor(bh / 12); r += 1) {
            for (let c = 0; c < 2; c += 1) {
              if ((i + r + c) % 3 === 0) {
                ctx.fillRect(bx + 5 + c * 9, top + h - bh + 6 + r * 12, 4, 5);
              }
            }
          }
          bx += bw[i] + 3;
        }
        // 路灯光晕
        const gl = ctx.createRadialGradient(wx + w * 0.3, top + h * 0.62, 2, wx + w * 0.3, top + h * 0.62, 46);
        gl.addColorStop(0, 'rgba(255,210,150,0.5)');
        gl.addColorStop(1, 'rgba(255,200,140,0)');
        ctx.fillStyle = gl;
        ctx.fillRect(wx - w / 2, top, w, h);
        ctx.restore();
      }

      // 夜色光斑
      const g = ctx.createLinearGradient(0, top, 0, top + h);
      g.addColorStop(0, `rgba(255,220,160,${big ? 0.28 : 0.22})`);
      g.addColorStop(1, 'rgba(255,180,110,0.02)');
      ctx.fillStyle = g;
      roundRect(ctx, wx - w / 2, top, w, h, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(80,52,40,0.9)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(wx, top + 4);
      ctx.lineTo(wx, top + h - 4);
      ctx.moveTo(wx - w / 2 + 4, top + h / 2);
      ctx.lineTo(wx + w / 2 - 4, top + h / 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,200,150,0.14)';
      ctx.lineWidth = 2;
      roundRect(ctx, wx - w / 2 - 4, top - 4, w + 8, h + 8, 6);
      ctx.stroke();
    }

    // 墙上的钟
    ctx.fillStyle = '#1c1412';
    ctx.beginPath();
    ctx.arc(470, 132, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,160,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,230,200,0.25)';
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(470 + Math.cos(a) * 19, 132 + Math.sin(a) * 19, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 招牌
    ctx.save();
    text(ctx, 'BURGERIA', 606, 126, {
      size: 26, weight: 800, color: 'rgba(255,179,71,0.9)', align: 'center',
    });
    text(ctx, '汉堡工坊 · 今日营业', 606, 148, {
      size: 11, color: 'rgba(220,190,160,0.55)', align: 'center',
    });
    ctx.restore();

    if (this.game.decor?.poster) drawDecor(ctx, 'poster', 762, 210, 0.78);
    if (this.game.decor?.neon) drawDecor(ctx, 'neon', 862, 206, 0.66);
    if (this.game.decor?.lamp) drawDecor(ctx, 'lamp', 512, 96, 0.92);
  }

  drawTable(ctx, t) {
    const plaid = !!this.game.decor?.plaid;
    // 地面投影
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(t.x, t.y + 12, t.r + 16, 16, 0, 0, Math.PI * 2);
    ctx.fill();

    // 吧凳（左右各一）：圆坐垫 + 黄铜柱 + 落地盘 —— 和 3D 那边同一款
    for (const side of [-1, 1]) {
      const cx = t.x + side * (t.r + 24);
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.beginPath();
      ctx.ellipse(cx, t.y + 9, 17, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // 落地盘
      ctx.fillStyle = '#33231b';
      ctx.beginPath();
      ctx.ellipse(cx, t.y + 6, 11, 4.4, 0, 0, Math.PI * 2);
      ctx.fill();

      // 黄铜立柱
      const col = ctx.createLinearGradient(cx - 3, 0, cx + 3, 0);
      col.addColorStop(0, '#7d5c33');
      col.addColorStop(0.45, '#d2a862');
      col.addColorStop(1, '#6a4c28');
      ctx.fillStyle = col;
      roundRect(ctx, cx - 3, t.y - 8, 6, 15, 3);
      ctx.fill();

      // 坐垫：先一层暗边，再铺受光面
      ctx.fillStyle = '#3b251c';
      ctx.beginPath();
      ctx.ellipse(cx, t.y - 6, 15.5, 8.6, 0, 0, Math.PI * 2);
      ctx.fill();
      const seat = ctx.createRadialGradient(cx - 5, t.y - 10, 2, cx, t.y - 7, 17);
      seat.addColorStop(0, '#dcc199');
      seat.addColorStop(1, '#9a7b54');
      ctx.fillStyle = seat;
      ctx.beginPath();
      ctx.ellipse(cx, t.y - 7, 14, 7.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,210,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(cx, t.y - 7, 14, 7.6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 桌腿
    ctx.fillStyle = '#2e1f19';
    roundRect(ctx, t.x - 8, t.y - 16, 16, 24, 5);
    ctx.fill();

    // 桌面厚度：先铺一层更低的椭圆当侧壁，桌面才不是一张纸
    ctx.fillStyle = '#33201a';
    ctx.beginPath();
    ctx.ellipse(t.x, t.y - 16, t.r, t.r * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    const side = ctx.createLinearGradient(t.x, t.y - 30, t.x, t.y - 8);
    side.addColorStop(0, '#4a2d1f');
    side.addColorStop(1, '#22130e');
    ctx.fillStyle = side;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y - 22, t.r, t.r * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // 桌面：暗胡桃木，受光偏左上（原来中心透亮，看着像一张发光圆饼）
    const g = ctx.createRadialGradient(t.x - t.r * 0.34, t.y - 40, 4, t.x, t.y - 26, t.r + 14);
    g.addColorStop(0, '#9d6d47');
    g.addColorStop(0.45, '#7a4e30');
    g.addColorStop(1, '#4b2e1c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y - 26, t.r, t.r * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // 木纹 + 吊灯落下的一圈暖光（都裁在桌面内）
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(t.x, t.y - 26, t.r - 1, t.r * 0.44 - 1, 0, 0, Math.PI * 2);
    ctx.clip();
    for (let i = 1; i <= 4; i += 1) {
      ctx.strokeStyle = `rgba(38,20,10,${0.15 - i * 0.025})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(t.x, t.y - 26, (t.r - 3) * (i / 4.4), (t.r * 0.44 - 2) * (i / 4.4), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const pool = ctx.createRadialGradient(t.x, t.y - 32, 2, t.x, t.y - 28, t.r * 0.96);
    pool.addColorStop(0, 'rgba(255,198,128,0.24)');
    pool.addColorStop(0.58, 'rgba(255,172,92,0.08)');
    pool.addColorStop(1, 'rgba(255,150,70,0)');
    ctx.fillStyle = pool;
    ctx.fillRect(t.x - t.r, t.y - 26 - t.r * 0.44, t.r * 2, t.r * 0.92);
    ctx.restore();

    if (plaid) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(t.x, t.y - 26, t.r - 2, t.r * 0.44 - 1, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(198,78,70,0.55)';
      for (let i = -3; i <= 3; i += 1) {
        ctx.fillRect(t.x + i * 19 - 6, t.y - 70, 13, 60);
      }
      ctx.fillStyle = 'rgba(255,240,220,0.28)';
      for (let i = -3; i <= 3; i += 1) {
        ctx.fillRect(t.x - 60, t.y - 26 + i * 9 - 4, 120, 6);
      }
      ctx.restore();
    }

    // 高光与边缘
    ctx.strokeStyle = 'rgba(255,220,170,0.30)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y - 26, t.r, t.r * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,210,0.16)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y - 27, t.r - 8, t.r * 0.36, 0, Math.PI * 1.1, Math.PI * 1.7);
    ctx.stroke();

    // 桌上小物
    ctx.fillStyle = 'rgba(242,233,214,0.95)';
    roundRect(ctx, t.x + 12, t.y - 34, 16, 10, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,186,92,0.9)';
    ctx.beginPath();
    ctx.ellipse(t.x - 20, t.y - 30, 7, 3.4, -0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  drawCounter(ctx) {
    const c = ROOM.counter;
    const ch = ROOM.chef;

    // 台后的厨师（你）
    ctx.save();
    // 身体
    ctx.fillStyle = '#f4f1e8';
    roundRect(ctx, ch.x - 34, ch.y - 62, 68, 62, 16);
    ctx.fill();
    ctx.fillStyle = 'rgba(210,200,180,0.35)';
    roundRect(ctx, ch.x - 34, ch.y - 30, 68, 30, 12);
    ctx.fill();
    // 领口
    ctx.fillStyle = '#e6e0d2';
    ctx.beginPath();
    ctx.moveTo(ch.x - 14, ch.y - 62);
    ctx.lineTo(ch.x, ch.y - 44);
    ctx.lineTo(ch.x + 14, ch.y - 62);
    ctx.closePath();
    ctx.fill();
    // 头
    drawCustomer(ctx, { skin: '#f0c8a4', hair: '#33241d', shirt: '#f4f1e8', hairstyle: 1, face: 0 },
      ch.x, ch.y - 82, 22, 1);
    // 厨师帽
    ctx.fillStyle = '#fbf7ee';
    roundRect(ctx, ch.x - 19, ch.y - 118, 38, 13, 6);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(ch.x - 9, ch.y - 120, 10, 9, 0, 0, Math.PI * 2);
    ctx.ellipse(ch.x + 9, ch.y - 120, 10, 9, 0, 0, Math.PI * 2);
    ctx.ellipse(ch.x, ch.y - 126, 11, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 吧台投影
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    roundRect(ctx, c.x - 6, c.y + 40, c.w + 12, c.h + 22, 14);
    ctx.fill();

    // 吧台
    const g = ctx.createLinearGradient(0, c.y, 0, c.y + c.h);
    g.addColorStop(0, '#57351f');
    g.addColorStop(0.45, '#3d2417');
    g.addColorStop(1, '#241310');
    ctx.fillStyle = g;
    roundRect(ctx, c.x, c.y + 24, c.w, c.h - 24, 12);
    ctx.fill();

    // 台面（厚板）
    const tg = ctx.createLinearGradient(0, c.y, 0, c.y + 36);
    tg.addColorStop(0, '#e3c59a');
    tg.addColorStop(0.45, '#c69a68');
    tg.addColorStop(1, '#8d6238');
    ctx.fillStyle = tg;
    roundRect(ctx, c.x - 8, c.y, c.w + 16, 34, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,245,220,0.28)';
    roundRect(ctx, c.x - 4, c.y + 2, c.w + 8, 9, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(60,36,20,0.35)';
    roundRect(ctx, c.x - 8, c.y + 30, c.w + 16, 6, 3);
    ctx.fill();

    // 台面木纹
    ctx.strokeStyle = 'rgba(96,62,32,0.20)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 5; i += 1) {
      ctx.beginPath();
      ctx.moveTo(c.x + 12, c.y + 9 + i * 5);
      ctx.lineTo(c.x + c.w - 12, c.y + 9 + i * 5);
      ctx.stroke();
    }

    // 前脸竖条
    ctx.strokeStyle = 'rgba(255,196,140,0.07)';
    ctx.lineWidth = 2;
    for (let x = c.x + 26; x < c.x + c.w; x += 38) {
      ctx.beginPath();
      ctx.moveTo(x, c.y + 38);
      ctx.lineTo(x, c.y + c.h - 6);
      ctx.stroke();
    }
    // 前脸高光
    ctx.fillStyle = 'rgba(255,180,110,0.06)';
    roundRect(ctx, c.x + 10, c.y + 40, c.w - 20, 16, 8);
    ctx.fill();

    // 点单牌
    ctx.save();
    ctx.translate(c.x + 74, c.y + 58);
    ctx.fillStyle = 'rgba(20,13,11,0.85)';
    roundRect(ctx, -48, -18, 96, 38, 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,120,0.4)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    text(ctx, '点 单 台', 0, -3, { size: 14, color: PALETTE.accent, align: 'center', weight: 700 });
    text(ctx, 'ORDER HERE', 0, 13, { size: 8, color: 'rgba(200,170,140,0.65)', align: 'center' });
    ctx.restore();

    // 纸巾盒 + 呼叫铃
    ctx.fillStyle = 'rgba(244,238,224,0.95)';
    roundRect(ctx, c.x + c.w - 104, c.y - 20, 38, 22, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(200,60,50,0.85)';
    roundRect(ctx, c.x + c.w - 100, c.y - 16, 30, 6, 3);
    ctx.fill();
    ctx.fillStyle = '#c9a24a';
    ctx.beginPath();
    ctx.arc(c.x + c.w - 46, c.y - 8, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f3dc9a';
    ctx.beginPath();
    ctx.arc(c.x + c.w - 46, c.y - 12, 6, 0, Math.PI * 2);
    ctx.fill();

    if (this.game.decor?.register) drawDecor(ctx, 'register', c.x + c.w - 176, c.y + 26, 0.88);
  }

  drawWalkerEntity(ctx, w, overlayOnly = false) {
    const sitting = w.stage === 'eat';
    const walking = w.stage === 'enter' || w.stage === 'toSeat' || w.stage === 'leave'
      || dist(w.x, w.y, w.tx, w.ty) > 3;
    const scale = sitting ? 0.94 : 1;
    if (!overlayOnly) {
      ctx.save();
      if (sitting) ctx.globalAlpha = 0.99;
      drawWalker(ctx, w.customer, w.x, w.y, {
        t: w.t,
        dir: w.dir,
        scale,
        mood: w.mood,
        walking,
        sitting,
        carrying: w.carrying,
      });
      ctx.restore();
    }

    // 点单气泡：堂食挂在头顶上方，外带贴在头顶（左侧是窗口和桌子，没有空间拉高）
    // 交付模式下先收起来 —— 这时候要看的是名字和脸，不是那张迷你汉堡
    // 点单中：客人把需求一句一句说出来，玩家点他（或点气泡）才记单
    if (w.stage === 'order_chat' && !this.game.serving) {
      const line = w.chat?.[w.chatIdx] || '老板，点单！';
      const { take, bx, by, bw, bh } = this.chatAnchor(w);
      const total = w.chat?.length || 1;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.2);
      ctx.save();

      // 脚下光圈：告诉玩家「这个可以点」
      ctx.strokeStyle = `rgba(255,196,120,${0.22 + pulse * 0.34})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(w.x, w.y + 2, 30 + pulse * 5, 10 + pulse * 2, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 气泡影子 + 本体
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      roundRect(ctx, bx - bw / 2 + 2, by - bh + 10, bw, bh, 12);
      ctx.fill();
      ctx.fillStyle = 'rgba(26,17,18,0.96)';
      roundRect(ctx, bx - bw / 2, by - bh + 8, bw, bh, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,196,120,0.6)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // 引线 + 尖角
      ctx.strokeStyle = 'rgba(255,196,120,0.4)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(bx, by + 8);
      ctx.lineTo(bx, w.y - 92);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(bx - 7, by + 7);
      ctx.lineTo(bx, by + 16);
      ctx.lineTo(bx + 7, by + 7);
      ctx.closePath();
      ctx.fillStyle = 'rgba(26,17,18,0.96)';
      ctx.fill();

      text(ctx, line, bx, by - bh / 2 + 10, { size: 12.5, weight: 600, align: 'center' });

      // 说到第几句：小圆点进度
      for (let k = 0; k < total; k += 1) {
        ctx.beginPath();
        ctx.arc(bx - (total - 1) * 5 + k * 10, by + 3, 2, 0, Math.PI * 2);
        ctx.fillStyle = k <= (w.chatIdx || 0) ? 'rgba(255,196,120,0.9)' : 'rgba(255,255,255,0.18)';
        ctx.fill();
      }

      // 「点我接单」按钮：气泡上方，跟着呼吸
      const cw = 96;
      const cx2 = bx;
      const cy2 = by - bh + 8 - 24;
      roundRect(ctx, cx2 - cw / 2, cy2, cw, 22, 11);
      ctx.fillStyle = `rgba(255,150,60,${0.55 + pulse * 0.35})`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,225,180,0.7)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      text(ctx, '接单 ▸', cx2, cy2 + 11.5, { size: 12, weight: 800, align: 'center', color: '#2b1408' });
      ctx.restore();
    } else if (w.stage === 'ordering' && w.order && !this.game.serving) {
      const take = (w.kind || 'dine') === 'takeaway';
      const bw = take ? 78 : 88;
      const bh = take ? 44 : 54;
      const bx = take ? w.x + 8 : w.x;
      const by = take ? w.y - 130 : w.y - 246;
      ctx.save();
      // 阴影，避免气泡和吧台糊在一起
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      roundRect(ctx, bx - bw / 2 + 2, by - bh + 4, bw, bh, 11);
      ctx.fill();
      ctx.fillStyle = 'rgba(26,17,18,0.95)';
      roundRect(ctx, bx - bw / 2, by - bh + 8, bw, bh, 11);
      ctx.fill();
      ctx.strokeStyle = take ? 'rgba(140,200,255,0.55)' : 'rgba(255,196,120,0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // 虚线引到顾客头顶
      ctx.strokeStyle = take ? 'rgba(140,200,255,0.4)' : 'rgba(255,196,120,0.4)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      if (take) {
        ctx.moveTo(bx - 6, by - 12);
        ctx.lineTo(w.x - 2, w.y - 96);
      } else {
        ctx.moveTo(bx, by + 8);
        ctx.lineTo(bx, w.y - 92);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // 小尖角
      ctx.beginPath();
      if (take) {
        ctx.moveTo(bx - 12, by - 14);
        ctx.lineTo(bx - 22, by - 2);
        ctx.lineTo(bx - 6, by - 2);
      } else {
        ctx.moveTo(bx - 7, by + 7);
        ctx.lineTo(bx, by + 16);
        ctx.lineTo(bx + 7, by + 7);
      }
      ctx.fillStyle = 'rgba(26,17,18,0.95)';
      ctx.fill();

      drawMiniBurger(ctx, w.order.recipe, bx, take ? by - 26 : by - 15, take ? 42 : 50, 6);
      ctx.restore();
      if (w.bubble > 0) {
        text(ctx, take ? '打包！' : '我要这个！', bx, by - bh - 2, {
          size: 11, color: take ? '#9fdcff' : PALETTE.accent, align: 'center',
        });
      }
    } else if ((w.stage === 'ordering' || w.stage === 'queue') && !this.game.serving) {
      drawMoodBubble(ctx, w.x, w.y - 96, w.mood);
    } else if (w.stage === 'eat') {
      if (Math.sin(w.t * 3) > 0.2) {
        text(ctx, '🍔', w.x + 14, w.y - 62, { size: 14, align: 'center' });
      }
    }

    // 顾客类型标签（小）
    if (w.stage !== 'eat' && w.stage !== 'leave' && w.customer.tag) {
      text(ctx, w.customer.tag, w.x - 20, w.y - 96, { size: 12, align: 'center' });
    }

    // 探店网红：头顶挂一块会呼吸的粉色牌子，全场只此一位，绝不能被忽略
    if (w.customer.kind === 'influencer' && w.stage !== 'eat' && w.stage !== 'leave') {
      const bw = 62;
      const bh = 20;
      const bx = w.x;
      const by = w.y - 132;
      const pulse = 0.55 + 0.45 * Math.sin(this.time * 5);
      roundRect(ctx, bx - bw / 2, by - bh / 2, bw, bh, bh / 2);
      ctx.fillStyle = `rgba(224,90,138,${0.55 + pulse * 0.3})`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,220,235,0.85)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      text(ctx, '📹 探店中', bx, by + 1, {
        size: 10.5, weight: 800, color: '#fff5fa', align: 'center',
      });
      ctx.lineWidth = 1;
    }
  }

  drawQueueHints(ctx) {
    // 两条队伍空着时，各自的第一个位置轻轻呼吸一下
    const hints = [
      { empty: this.line('dine').length === 0, slot: QUEUE_SLOTS[0], rx: 30 },
      { empty: this.line('takeaway').length === 0, slot: TAKEOUT_SLOTS[0], rx: 26 },
    ];
    for (const h of hints) {
      if (!h.empty) continue;
      ctx.save();
      ctx.globalAlpha = 0.4 + Math.sin(this.time * 2) * 0.12;
      ctx.fillStyle = 'rgba(255,196,120,0.14)';
      ctx.beginPath();
      ctx.ellipse(h.slot.x, h.slot.y + 2, h.rx, h.rx / 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawControls(ctx, hits) {
    // 去厨房
    const b = { x: 640, y: 664, w: 280, h: 52 };
    const hover = this.hover(b);
    const g = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    g.addColorStop(0, hover ? '#ffcf6b' : '#ffb347');
    g.addColorStop(1, '#ff7a3d');
    ctx.save();
    ctx.shadowColor = 'rgba(255,140,60,0.45)';
    ctx.shadowBlur = hover ? 24 : 12;
    ctx.fillStyle = g;
    roundRect(ctx, b.x, b.y, b.w, b.h, 14);
    ctx.fill();
    ctx.restore();
    text(ctx, '去厨房做菜  ▸', b.x + b.w / 2, b.y + b.h / 2 + 1, {
      size: 19, color: '#2b1408', align: 'center', weight: 800,
    });
    hits.push({ ...b, id: 'r:cook' });

    // 装修
    const s = { x: 936, y: 664, w: 112, h: 52 };
    const sh = this.hover(s);
    ctx.fillStyle = sh ? 'rgba(255,190,120,0.22)' : 'rgba(255,255,255,0.06)';
    roundRect(ctx, s.x, s.y, s.w, s.h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,120,0.3)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    text(ctx, '装修', s.x + s.w / 2, s.y + 20, { size: 15, align: 'center', weight: 700 });
    text(ctx, '🪑', s.x + s.w / 2, s.y + 38, { size: 13, align: 'center' });
    hits.push({ ...s, id: 'r:shop' });
  }

  drawNotice(ctx) {
    if (this.notice.life <= 0) return;
    const a = clamp(this.notice.life, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(18,12,10,0.75)';
    const w = 26 + this.notice.text.length * 13;
    roundRect(ctx, 480 - w / 2, 268, w, 30, 15);
    ctx.fill();
    text(ctx, this.notice.text, 480, 284, { size: 13, color: 'rgba(255,220,180,0.9)', align: 'center' });
    ctx.restore();
  }

  hover(r) {
    const p = this.game.pointer;
    return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  }

  /* ------------------------------------------------------------ 装修商店 */

  drawShop(ctx, hits) {
    ctx.save();
    ctx.fillStyle = 'rgba(6,4,5,0.72)';
    ctx.fillRect(0, 0, 1280, 760);

    const px = 150;
    const py = 92;
    const pw = 980;
    const ph = 604;
    panel(ctx, px, py, pw, ph, { r: 22, fill: 'rgba(26,18,18,0.97)', edge: 'rgba(255,196,120,0.22)' });

    text(ctx, '小店装修', px + 30, py + 32, { size: 22, weight: 800, color: PALETTE.accent });
    text(ctx, `钱包 ¥${this.game.money}`, px + pw - 120, py + 32, {
      size: 16, weight: 700, color: PALETTE.gold, align: 'right',
    });
    text(ctx, '同类只会保留一件 · 集齐一个风格套系有额外加成', px + 30, py + 54, {
      size: 11.5, color: PALETTE.muted,
    });

    // ---- 风格套系进度
    const sets = setProgress(this.game.decor);
    const scw = (pw - 56 - 28) / 3;
    sets.forEach((s, i) => {
      const x = px + 28 + i * (scw + 14);
      const y = py + 68;
      const h = 62;
      const done = s.complete;
      roundRect(ctx, x, y, scw, h, 12);
      ctx.fillStyle = done ? 'rgba(255,200,140,0.14)' : 'rgba(255,255,255,0.035)';
      ctx.fill();
      ctx.strokeStyle = done ? s.color : 'rgba(255,196,120,0.14)';
      ctx.lineWidth = done ? 1.8 : 1.2;
      ctx.stroke();
      ctx.lineWidth = 1;

      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(x + 16, y + 18, 4.5, 0, Math.PI * 2);
      ctx.fill();
      text(ctx, s.name, x + 28, y + 22, { size: 13, weight: 700 });
      text(ctx, `${s.count}/${s.total}`, x + scw - 14, y + 22, {
        size: 12, weight: 700, align: 'right',
        color: done ? PALETTE.good : PALETTE.muted,
      });

      // 收集进度小方块
      const dotW = Math.min(16, (scw - 40) / s.total - 4);
      s.items.forEach((id, k) => {
        const dx = x + 14 + k * (dotW + 4);
        roundRect(ctx, dx, y + 30, dotW, 6, 3);
        ctx.fillStyle = this.game.decor?.[id] ? s.color : 'rgba(255,255,255,0.12)';
        ctx.fill();
      });

      text(ctx, done ? `已集齐 · ${s.tip}` : s.tip, x + 14, y + 52, {
        size: 10, color: done ? 'rgba(255,225,180,0.95)' : 'rgba(190,170,155,0.75)',
      });
    });

    // ---- 家具卡片
    const cols = 5;
    const cw = 172;
    const chh = 194;
    const gapX = 16;
    const gapY = 14;
    const startX = px + 28;
    const startY = py + 144;

    DECOR.forEach((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = startX + col * (cw + gapX);
      const y = startY + row * (chh + gapY);
      const owned = !!this.game.decor?.[item.id];
      const afford = this.game.money >= item.price;
      const rect = { x, y, w: cw, h: chh };
      const hover = this.hover(rect) && (owned || afford);
      const set = DECOR_SETS.find((s) => s.id === DECOR_SET_OF[item.id]);

      ctx.fillStyle = hover ? 'rgba(255,190,120,0.12)' : 'rgba(255,255,255,0.035)';
      roundRect(ctx, x, y, cw, chh, 13);
      ctx.fill();
      ctx.strokeStyle = owned ? 'rgba(110,231,168,0.5)' : 'rgba(255,196,120,0.16)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // 图标
      ctx.save();
      ctx.beginPath();
      roundRect(ctx, x + 8, y + 8, cw - 16, 84, 9);
      ctx.clip();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(x + 8, y + 8, cw - 16, 84);
      drawShopIcon(ctx, item.id, x + cw / 2, y + 50, 64);
      ctx.restore();

      // 套系小色点
      if (set) {
        ctx.fillStyle = set.color;
        ctx.beginPath();
        ctx.arc(x + 14, y + 106, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      text(ctx, item.name, x + (set ? 22 : 12), y + 110, { size: 13.5, weight: 700 });
      text(ctx, item.tip, x + 12, y + 128, { size: 10.5, color: PALETTE.muted });
      text(ctx, item.desc.length > 13 ? `${item.desc.slice(0, 13)}…` : item.desc, x + 12, y + 144, {
        size: 9.5, color: 'rgba(180,160,145,0.7)',
      });

      if (owned) {
        text(ctx, '已布置 ✓', x + cw - 12, y + 170, { size: 12, color: PALETTE.good, align: 'right', weight: 700 });
      } else {
        text(ctx, `¥ ${item.price}`, x + 12, y + 170, {
          size: 15, weight: 800, color: afford ? PALETTE.gold : 'rgba(255,107,107,0.75)',
        });
        if (!afford) text(ctx, '钱不够', x + cw - 12, y + 170, { size: 11, color: 'rgba(255,107,107,0.8)', align: 'right' });
      }
      hits.push({ ...rect, id: `r:buy:${item.id}`, disabled: owned || !afford });
    });

    // 关闭
    const close = { x: px + pw - 56, y: py + 12, w: 40, h: 40 };
    ctx.fillStyle = this.hover(close) ? 'rgba(255,120,90,0.25)' : 'rgba(255,255,255,0.06)';
    roundRect(ctx, close.x, close.y, close.w, close.h, 10);
    ctx.fill();
    text(ctx, '✕', close.x + close.w / 2, close.y + close.h / 2, { size: 16, align: 'center' });
    hits.push({ ...close, id: 'r:shop' });

    ctx.restore();
  }
}
