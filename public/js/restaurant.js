/**
 * 前厅：店铺空间、顾客走动 / 排队 / 点单 / 就座用餐、装修商店
 * 视角是「面朝店内的斜俯视」，所有物体按脚底 y 排序，实现前后遮挡。
 */
import { PALETTE, roundRect, text, drawWalker, drawMiniBurger } from './art.js';
import { bay, drawRoom, diningTable, clockHands, drawCounter, ledge } from './diner.js';
import { box, colors, label, keycap, meter, tag } from './counter.js';
import {
  DECOR, DECOR_SETS, DECOR_SET_OF, drawDecor, drawShopIcon,
  decorEffects, setProgress,
} from './decor.js';
import { WISHES } from './shared/service.js';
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
export const TABLES = [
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

  /** 练习直接从已经记好的单开始，出餐仍需在前厅交给真人物。 */
  seatTrainee(order) {
    this.spawn(order);
    const w = this.byId(order.id);
    const { x, y } = QUEUE_SLOTS[0];
    Object.assign(w, { x, y, tx:x, ty:y, stage:'order_chat' });
    this.takeOrder(order.id);
    this.notice.life = 0;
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
    const lines = [WISHES[w.reserved?.wish]?.ask || '老板，点单！'];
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
    if (this.game.mode === 'solo' && !this.game.queue.length && !this.game.reserved) {
      this.spawnTimer = Math.min(this.spawnTimer, .22);
    }
    const nextTakeaway = !!this.game.pending?.[0]?.takeaway;
    const hasRoom = nextTakeaway
      ? this.line('takeaway').length < this.takeoutCapacity
      : this.line('dine').length < this.capacity;
    if (this.spawnTimer <= 0 && hasRoom) {
      const reserved = this.game.reserveCustomer();
      if (reserved) {
        this.spawn(reserved);
        if (this.game.mode === 'solo' && reserved.index === 0) {
          // At opening the first guest is already at the till.
          const w = this.byId(reserved.id);
          const slot = reserved.takeaway ? TAKEOUT_SLOTS[0] : QUEUE_SLOTS[0];
          Object.assign(w, slot, { tx: slot.x, ty: slot.y, stage: 'queue' });
        }
        this.spawnTimer = this.game.arrivalGap(reserved.index);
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
      if (w.stage === 'queue' || w.stage === 'ordering' || w.stage === 'order_chat') {
        const idx = queueList.indexOf(w);
        if (idx >= 0 && idx < slots.length) {
          w.tx = slots[idx].x;
          w.ty = slots[idx].y;
        }
      }

      // 移动
      if (w.stage !== 'eat') {
        const d = dist(w.x, w.y, w.tx, w.ty);
        if (d > 2) {
          const rate = this.game.mode === 'solo' && ['enter','queue'].includes(w.stage) ? 206 : WALK_SPEED;
          const step = Math.min(d, rate * dt);
          const nx = (w.tx - w.x) / d;
          const ny = (w.ty - w.y) / d;
          w.x += nx * step;
          w.y += ny * step;
          w.dir = nx > 0.06 ? 1 : nx < -0.06 ? -1 : w.dir;
          w.walkPhase += step / 16;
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

      // 排队到位便可点气泡接单。营业时人在厨房，店员会更快地帮忙记单。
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
        const solo = this.game.mode === 'solo';
        const wait = this.game.view === 'kitchen' ? 1.2 : 3.6;
        const auto = solo ? wait * (eff.autoOrder ?? 6.5) / 6.5 : (eff.autoOrder ?? 6.5);
        if (this.time - (w.chatAt || 0) > auto) this.takeOrder(w.id);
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
    if (id === 'r:shop' && this.game.mode === 'solo') {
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
    const scale = Math.min(2, Math.max(1, ctx.getTransform().a));
    const key = [bay.naturalWidth, scale, document.fonts?.status, ...['poster','neon','lamp','window'].map(k=>!!this.game.decor[k])].join('/');
    if (!this.cache || this.cacheKey !== key) {
      const cv = document.createElement('canvas');
      cv.width = Math.ceil(1280*scale);
      cv.height = Math.ceil(760*scale);
      const roomCtx = cv.getContext('2d');
      roomCtx.scale(cv.width/1280,cv.height/760);
      drawRoom(roomCtx,ROOM,this.game.decor);
      this.cache = cv;
      this.cacheKey = key;
    }
    ctx.drawImage(this.cache,0,0,1280,760);
    clockHands(ctx,this.time);

    const items = [];
    // 地面装饰按 y 排序（地毯先画，当成地面）
    const owned = this.game.decor || {};
    if (owned.rug) drawDecor(ctx, 'rug', 300, 540, 1);

    TABLES.forEach((t, ti) => {
      const dirty = this.seats.some((s) => s.table === t && s.dirty > 0);
      items.push({
        y: t.y,
        fn: () => {
          diningTable(ctx,t,owned.plaid);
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
    items.push({ y: ROOM.counter.y + ROOM.counter.h, fn: () => drawCounter(ctx,this.time,owned) });
    items.push({ y: ROOM.takeout.ledge.y + 18, fn: () => ledge(ctx) });

    for (const w of this.walkers) {
      items.push({ y: w.y, fn: () => this.drawWalkerEntity(ctx, w) });
    }
    items.sort((a, b) => a.y - b.y).forEach((it) => it.fn());

    this.drawBubbles(ctx);
    if (this.game.serving && !this.game.phone) this.drawServe(ctx);
    else if (!this.game.phone) this.drawControls(ctx);
    this.drawNotice(ctx);
  }

  /** 3D 分支：房间、桌椅、家具、顾客都由 three.js 画，这里只补交互层 */
  render3d(ctx, hits) {
    this.game.scene3d.renderLobby(ctx, this);
    for (const t of TABLES) {
      if (!this.seats.some(s=>s.table===t && s.dirty>0)) continue;
      const pt=this.game.scene3d.project(t.x,t.y,63);
      tag(ctx,'点我收桌',pt.x-34,pt.y-14,68,colors.light,colors.ink,13,25);
    }
    this.registerTableHits(hits);
    this.registerServeHits(hits);
    this.registerOrderHits(hits);
    this.drawBubbles(ctx);
    if (this.game.serving && !this.game.phone) this.drawServe(ctx);
    else if (!this.game.phone) this.drawControls(ctx);
    this.drawNotice(ctx);
  }

  /** 脏桌的点击热区（3D / 2D 共用） */
  registerTableHits(hits) {
    TABLES.forEach((t, ti) => {
      const dirty = this.seats.some((s) => s.table === t && s.dirty > 0);
      if (!dirty) return;
      if (this.game.is3d()) {
        const pt=this.game.scene3d.project(t.x,t.y,54);
        hits.push({id:'r:clean',index:ti,x:pt.x-t.r,y:pt.y-31,w:2*t.r,h:62});
        return;
      }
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
  screenGuests() {
    const g=this.game;
    if (!g.is3d() || !g.scene3d.yaw) return this.walkers;
    return this.walkers.map(w=>({...w,...g.scene3d.project(w.x,w.y),source:w}));
  }

  chatAnchor(w) {
    const take = (w.kind || 'dine') === 'takeaway';
    const list = this.line(w.kind || 'dine');
    const idx = Math.max(0, list.indexOf(w.source || w));
    const lift = Math.min(2, idx) * 88;
    const line = w.chat?.[w.chatIdx] || '老板，点单！';
    return {
      take,
      bx: take ? w.x + 8 : this.game.is3d() ? [552,565,734,823][idx]??552 : Math.min(824,w.x),
      by: take ? w.y - 129 : this.game.is3d() ? [464,379,494,406][idx]??464 : w.y - 216 - lift,
      bw: Math.max(130, 30 + line.length * 14),
      bh: 44,
    };
  }

  /** 「正在点单」的客人：热区对着气泡和「接单」按钮 */
  registerOrderHits(hits) {
    if (this.game.serving) return;
    for (const w of this.screenGuests()) {
      if (w.stage !== 'order_chat') continue;
      const { bx, by, bw, bh } = this.chatAnchor(w);
      hits.push({id:'r:order:'+w.id,x:w.x-33,y:w.y-106,w:66,h:112});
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
    for (const w of this.screenGuests()) {
      if (w.stage !== 'queue' && w.stage !== 'ordering') continue;
      hits.push({
        id: `r:hand:${w.id}`,
        x: w.x - 38, y: w.y - 116, w: 76, h: 149,
      });
    }
  }

  /**
   * 交付模式的前厅层：客人头顶挂名字牌 + 顶部一条「端给谁」的横幅。
   * 故意不把目标客人高亮 —— 对上名字本身就是流程的一环。
   */
  drawServe(ctx) {
    const order = this.game.queue.find(o=>o.id===this.game.serving?.orderId);
    if (!order) return;
    for (const w of this.screenGuests()) {
      if (w.stage !== 'queue' && w.stage !== 'ordering') continue;
      const name = (w.order ? '#'+(w.order.index+1)+' ' : '')+w.customer.name;
      const width = Math.max(68,16+name.length*11);
      tag(ctx,name,w.x-width/2,Math.min(w.y+5,710),width,colors.light,colors.ink,14,25);
    }
    box(ctx,265,91,440,70,colors.paper,15,colors.ink,3);
    drawMiniBurger(ctx,order.recipe,314,146,67,Math.min(8,42/order.recipe.length));
    label(ctx,'端给 '+order.customer.name,365,114,19,colors.red);
    label(ctx,'#'+(order.index+1)+'  ·  '+(order.takeaway?'外带窗口':'堂食')+'  ·  点客人或按空格',365,141,14);
    keycap(ctx,this.game,'r:cancelServe','放回去',601,104,89,41);
  }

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

  drawWalkerEntity(ctx, w, overlayOnly = false) {
    const sitting = w.stage === 'eat';
    const walking = w.stage === 'enter' || w.stage === 'toSeat' || w.stage === 'leave'
      || dist(w.x, w.y, w.tx, w.ty) > 3;
    const scale = sitting ? 0.94 : 1;
    if (!overlayOnly) {
      ctx.save();
      if (sitting) ctx.globalAlpha = 0.99;
      drawWalker(ctx, w.customer, w.x, w.y, {
        t: w.t, phase: w.walkPhase,
        dir: w.dir,
        scale,
        mood: w.mood,
        walking,
        sitting,
        carrying: w.carrying,
      });
      ctx.restore();
    }

  }

  // Draw speech bubbles after the whole room so the next guest cannot obscure a button.
  drawBubbles(ctx) {
    if (this.game.serving) return;
    for (const w of this.screenGuests()) {
      if (w.stage === 'order_chat') {
        const line=w.chat?.[w.chatIdx] || '老板，点单！';
        const {bx,by,bw,bh}=this.chatAnchor(w);
        const pulse = Math.sin(this.time*4)*2;
        ctx.save();
        ctx.lineWidth=2;
        ctx.strokeStyle='#9e5129';
        ctx.setLineDash([4,5]);
        ctx.beginPath(); ctx.moveTo(bx,by); ctx.lineTo(w.x,w.y-96); ctx.stroke();
        ctx.restore();
        box(ctx,bx-bw/2,by-bh+4,bw,bh,'#80362a69',14);
        box(ctx,bx-bw/2,by-bh,bw,bh,colors.light,14,colors.ink,2.3);
        label(ctx,line,bx,by-19,14,colors.ink,'center');
        box(ctx,bx-51,by-bh-23+pulse,102,29,colors.gold,14,colors.ink,2);
        label(ctx,'接单  ▶',bx,by-bh-8+pulse,14,colors.ink,'center');
        label(ctx,'▼',bx,by+4,15,colors.ink,'center');
      } else if(w.order && w.stage==='ordering') {
        const p=w.order;
        const ratio=p.patienceLeft/p.maxPatience;
        const name='#'+(p.index+1)+'  '+w.customer.name;
        const width = Math.max(74,17+name.length*11);
        const y=Math.min(w.y+6,709);
        box(ctx,w.x-width/2,y,width,25,colors.light,10,colors.ink,2);
        label(ctx,name,w.x,y+11,13,colors.ink,'center');
        meter(ctx,w.x-width/2+9,y+20,width-18,4,ratio,ratio<.3?colors.red:colors.teal);
      }
      if(w.customer.kind==='influencer' && !['eat','leave','toSeat'].includes(w.stage)) {
        tag(ctx,'探店中',w.x-33,w.y-129,66,colors.light,'#c43b70',13,23);
      }
    }
  }

  drawControls(ctx) {
    const g=this.game;
    keycap(ctx,g,'r:cook',g.queue.length?'去厨房做餐  ▶':'去厨房备餐  ▶',529,683,170,46,'primary',17);
    if(g.mode==='solo') keycap(ctx,g,'r:shop','装修',846,352,82,44,'gold',17);
  }

  drawNotice(ctx) {
    if (this.notice.life <= 0 || this.game.serving || this.game.phone) return;
    ctx.save();
    ctx.globalAlpha=clamp(this.notice.life,0,1);
    const width=36+this.notice.text.length*15;
    tag(ctx,this.notice.text,327-width/2,172,width,colors.light,'#40252bec',14,34);
    ctx.restore();
  }

  hover(r) {
    const p = this.game.pointer;
    return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  }

  /* ------------------------------------------------------------ 装修商店 */

  drawShop(ctx,hits) {
    const g=this.game;
    const {ink,soft,paper,red,mint,teal,light}=colors;
    ctx.save();
    ctx.fillStyle='#1e1826a1';
    ctx.fillRect(0,0,1280,760);
    box(ctx,120,80,1040,614,'#9f512a',23,ink,4);
    box(ctx,120,72,1040,614,paper,23,ink,4);
    label(ctx,'装修商店',149,111,25,red);
    label(ctx,'集齐同色家具，解锁额外加成',298,112,15,soft);
    label(ctx,'现金  ¥'+g.money,1057,111,20,teal,'right');
    keycap(ctx,g,'r:shop','×',1093,88,42,40,'danger',23);

    setProgress(g.decor).forEach((s,i)=>{
      const x=146+i*334;
      box(ctx,x,148,320,74,s.complete?mint:'#f8deab',12,'#d3a369',1.6);
      tag(ctx,s.name,x+12,156,92,ink,s.color,14,26);
      label(ctx,s.complete?'已集齐 ✓':s.count+' / '+s.total,x+302,170,15,ink,'right');
      label(ctx,s.tip,x+15,202,13,soft);
    });

    DECOR.forEach((item,i)=>{
      const x=146+i%5*200,y=238+Math.floor(i/5)*216;
      const owned=g.decor[item.id];
      const afford=g.money>=item.price;
      const rect={id:'r:buy:'+item.id,x,y,w:187,h:202,disabled:!!owned || !afford};
      const set=DECOR_SETS.find(s=>s.id===DECOR_SET_OF[item.id]);
      const hot=!rect.disabled && this.hover(rect);
      box(ctx,x,y+3,187,202,'#c47739',14);
      box(ctx,x,y,187,202,owned?'#e6f7d9':light,14,hot?red:'#9e5b33',hot?3:1.8);
      box(ctx,x+8,y+8,171,83,hot?'#ffdb89':'#f7e0bb',10);
      drawShopIcon(ctx,item.id,x+94,y+50,66);
      if (set) box(ctx,x+15,y+15,18,18,set.color,10,ink,1.6);
      label(ctx,item.name,x+94,y+113,17,ink,'center');
      label(ctx,item.tip,x+94,y+137,12,soft,'center');
      const text=owned?'已布置 ✓':(afford?'购买  ':'还差  ')+'¥'+(afford?item.price:item.price-g.money);
      tag(ctx,text,x+13,y+155,161,owned?teal:afford?light:soft,owned?mint:afford?red:'#f2dfbd',16,34);
      hits.push(rect);
    });
    ctx.restore();
  }
}
