/**
 * 海湾快送的航线、操控与碰撞判定。界面、服务器和录像回放使用同一份规则。
 * 距离用通过检查点的时间表示，单位为毫秒。游戏时钟在暂停时停止。
 */
import { hashSeed, mulberry32 } from './recipes.js';

export const ROUTES = [
  { name: '椰风码头', place: '椰风', stops: 3, goal: 2, gap: 1250, rows: 5,
    story: '第一班船来了！先接汉堡，再去挥手的客人那条航道。' },
  { name: '落日灯塔', place: '灯塔', stops: 5, goal: 3, gap: 1100, rows: 6,
    story: '浮箱封住了近路。攒满能量，开冲浪穿过去。' },
  { name: '珊瑚双湾', place: '珊瑚', stops: 5, goal: 3, gap: 1020, rows: 6,
    story: '双人订单要两个汉堡。留意码头上方的数量。' },
  { name: '星灯夜市', place: '夜市', stops: 6, goal: 4, gap: 925, rows: 6,
    story: '夜市开张！水面有成排浮箱，绿色跳板能帮你飞过去。' },
  { name: '章鱼海峡', place: '海峡', stops: 6, goal: 5, gap: 855, rows: 7,
    story: '每送一单就能击退一条触手。突破封锁，救出灯塔！' },
];

export const GEAR = [
  { name: '救生圈', note: '抵挡首次撞击' },
  { name: '磁力钩', note: '吸取邻道星星' },
  { name: '涡轮机', note: '能量积攒更快' },
];
export const MOVE_MS = 145;
export const BOOST_MS = 3100;
export const FIRST_GATE = 3450;
export const MAX_INPUTS = 850;
export const CAPACITY = 3;
export const VOYAGE_VERSION = 1;
const lanes = [0, 1, 2];
// Alternate piers deliberately. An unlucky random run could put every stop in the middle.
const PIERS = [[2,0,1], [0,1,2,1,0], [2,1,0,2,1], [0,2,1,2,0,1], [1,0,2,1,2,0]];

export function validRoute(id) {
  return Number.isInteger(id) && id >= 0 && id < ROUTES.length;
}

export function makeCourse(id) {
  if (!validRoute(id)) throw new RangeError('航线不存在');
  const route = ROUTES[id];
  const random = mulberry32(hashSeed('islands-' + VOYAGE_VERSION + '-' + id));
  const pick = a => a[Math.floor(random() * a.length)];
  const gates = [];
  let at = FIRST_GATE;
  let last = 1;
  const add = (lane, kind, count = 0, hazard = 0) => {
    const cells = ['water', 'water', 'water'];
    const sides = lanes.filter(l => l !== lane);
    if (random() > .5) sides.reverse();
    cells[lane] = kind;
    for (let i = 0; i < hazard; i++) cells[sides[i]] = id === 4 ? 'arm' : 'box';
    if (kind !== 'pier' && !hazard && random() < .6) cells[sides[0]] = 'star';
    if (kind === 'food' && hazard === 1 && random() < .55) cells[sides[1]] = 'star';
    gates.push({ at, cells, lane, kind, count });
    last = lane;
  };
  for (let stop = 0; stop < route.stops; stop++) {
    const count = id >= 2 && stop % 2 ? 2 : 1;
    const gap = route.gap - Math.floor(stop / 2) * 32;
    for (let row = 0; row < route.rows; row++) {
      const near = lanes.filter(l => l !== last && (id >= 2 || Math.abs(l - last) <= 1));
      const lane = pick(near);
      if (id === 0 && stop === 0) {
        // Easy first delivery. Standing still gets the meal but not the first customer.
        const opening = [[1,'food'],[0,'star'],[1,'star'],[2,'food'],[2,'pier']];
        add(...opening[row], row === 4 ? 1 : 0);
      } else if (row === route.rows - 1) {
        add(PIERS[id][stop], 'pier', count);
      } else if (row === 0 || row === 3 || (row === 5 && count === 2)) {
        add(lane, 'food', 0, row === 0 && id === 0 ? 0 : 1);
      } else if (id >= 3 && row === 1) {
        add(lane, 'ramp', 0, 1);
      } else if (row === 2 && stop === 2) {
        add(lane, 'heart', 0, 1);
      } else if ((id === 4 && row === 4) || (id >= 1 && row === 2)) {
        add(lane, 'star', 0, 2);
      } else {
        add(lane, row === 1 && stop % 2 === 1 ? 'bolt' : 'star', 0, 1);
      }
      at += gap + (row === route.rows - 1 ? 440 : 0);
    }
  }
  return gates;
}

export class Voyage {
  constructor(id, gear = 0) {
    if (!Number.isInteger(gear) || !GEAR[gear]) throw new RangeError('装备不存在');
    this.id = id;
    this.route = ROUTES[id];
    this.gates = makeCourse(id);
    this.gear = gear;
    this.duration = this.gates.at(-1).at + 820;
    this.inputs = [];
    this.time = 0;
    this.index = 0;
    this.lane = this.from = 1;
    this.changed = -MOVE_MS;
    this.boostEnd = this.airEnd = 0;
    this.energy = 35;
    this.lives = 3;
    this.shield = gear === 0;
    this.score = this.cargo = this.damage = this.delivered = this.visited = 0;
    this.combo = this.longest = this.boosts = 0;
    this.events = [];
    this.ended = false;
  }

  get active() { return this.time < this.boostEnd; }
  get jumping() { return this.time < this.airEnd; }
  get passed() { return this.ended && this.lives > 0 && this.delivered >= this.route.goal; }
  get stars() {
    if (!this.passed) return 0;
    return 1 + Number(!this.damage) + Number(this.delivered === this.route.stops);
  }
  get nextPier() {
    return this.gates[this.visited * this.route.rows + this.route.rows - 1] || null;
  }
  get multiplier() { return 1 + Math.min(3, Math.floor(this.combo / 5)); }

  position(at = this.time) {
    const t = Math.max(0, Math.min(1, (at - this.changed) / MOVE_MS));
    return this.from + (this.lane - this.from) * t * t * (3 - 2 * t);
  }

  // 0,1,2 are absolute destination lanes. 3 spends a full energy bar.
  input(at, code) {
    if (this.ended || !Number.isInteger(at) || at < this.time || at >= this.duration ||
        !Number.isInteger(code) || code < 0 || code > 3 || this.inputs.length >= MAX_INPUTS) return false;
    this.advance(at);
    if (this.ended) return false;
    if (code === 3) {
      if (this.energy < 100 || this.active) return false;
      this.energy = 0;
      this.boosts++;
      this.boostEnd = at + BOOST_MS;
      this.emit('boost', this.lane, '超级冲浪！');
    } else {
      if (this.lane === code) return false;
      this.from = this.position(at);
      this.lane = code;
      this.changed = at;
    }
    this.inputs.push([at, code]);
    return true;
  }

  emit(kind, lane, text, points = 0) {
    this.score += points;
    this.events.push({ kind, lane, at: this.time, text, points });
    if (this.events.length > 16) this.events.shift();
  }

  charge(amount) {
    this.energy = Math.min(100, this.energy + Math.round(amount * (this.gear === 2 ? 1.6 : 1)));
  }

  hit(gate) {
    const lane = Math.round(this.position(gate.at));
    const same = gate.lane === lane;
    if (gate.kind === 'pier') {
      this.visited++;
      if ((same || this.active) && this.cargo >= gate.count) {
        this.cargo -= gate.count;
        this.delivered++;
        this.combo++;
        this.longest = Math.max(this.longest, this.combo);
        this.charge(20);
        this.emit('delivery',gate.lane,gate.count === 2 ? '双人餐送达！' : '送达！',gate.count * 400 + 50 * this.multiplier);
      } else {
        this.combo = 0;
        this.emit('miss',gate.lane, this.cargo < gate.count ? '汉堡不够' : '错过码头');
      }
      return;
    }

    const cell = gate.cells[lane];
    if (!this.active && !this.jumping && (cell === 'box' || cell === 'arm')) {
      this.combo = 0;
      if (this.shield) {
        this.shield = false;
        this.emit('block',lane,'救生圈挡住了！');
      } else {
        this.lives--;
        this.damage++;
        this.emit('hit',lane,cell === 'arm' ? '被触手拍到！' : '撞到浮箱！');
      }
      return;
    }
    for (const i of lanes) {
      const type = gate.cells[i];
      if (!this.active && i !== lane && !(this.gear === 1 && type === 'star' && Math.abs(i - lane) === 1)) continue;
      if (type === 'water' || type === 'box' || type === 'arm') continue;
      this.combo++;
      this.longest = Math.max(this.longest, this.combo);
      const mult = this.multiplier * (this.active ? 2 : 1);
      if (type === 'food') {
        const extra = this.cargo === CAPACITY;
        if (!extra) this.cargo++;
        this.charge(12);
        this.emit('food',i,extra ? '额外小费' : '汉堡装船', (extra ? 75 : 50) * mult);
      } else if (type === 'ramp') {
        this.airEnd = gate.at + 1350;
        this.emit('ramp',i,'飞跃！',90 * mult);
      } else if (type === 'heart') {
        this.lives = Math.min(3, this.lives + 1);
        this.emit('heart',i,'补给',60 * mult);
      } else if (type === 'bolt') {
        this.charge(42);
        this.emit('bolt',i,'充能！',40 * mult);
      } else {
        this.charge(16);
        this.emit('star',i,'',35 * mult);
      }
    }
  }

  advance(at) {
    if (this.ended || !Number.isFinite(at) || at < this.time) return;
    const end = Math.min(Math.floor(at), this.duration);
    while (this.index < this.gates.length && this.gates[this.index].at <= end) {
      const gate = this.gates[this.index++];
      this.time = gate.at;
      this.hit(gate);
      if (this.lives <= 0) { this.ended = true; return; }
    }
    this.time = end;
    if (end === this.duration) this.ended = true;
  }

  result() {
    return { score: this.score, stars: this.stars, delivered: this.delivered,
      damage: this.damage, longest: this.longest, boosts: this.boosts };
  }
}

/** The server rebuilds the course and handles collisions, including intermediate steering. */
export function replayVoyage(id, gear, inputs) {
  if (!validRoute(id) || !Number.isInteger(gear) || !GEAR[gear] ||
      !Array.isArray(inputs) || !inputs.length || inputs.length > MAX_INPUTS) return null;
  const game = new Voyage(id, gear);
  for (const input of inputs) {
    if (!Array.isArray(input) || input.length !== 2 || !game.input(input[0], input[1])) return null;
  }
  game.advance(game.duration);
  return game.passed ? game.result() : null;
}
