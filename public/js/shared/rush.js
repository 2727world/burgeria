/**
 * 海湾叠堡赛。横坐标用一份面包的宽度作单位，时间用毫秒。
 * 判定只依赖当天的种子和落下时间，浏览器和服务器可以重放同一局。
 */
import { hashSeed, mulberry32 } from './recipes.js';

export const ROUND_MS = 60_000;
export const DROP_MS = 225;
export const SERVE_MS = 540;
export const PERFECT = 0.105;
export const CATCH = 0.415;
export const MAX_DROPS = 1 + Math.floor(ROUND_MS / DROP_MS);
const SPECIALS = [
  { name: '招牌芝士堡', layers: ['patty', 'cheese', 'lettuce'] },
  { name: '夏日番茄堡', layers: ['patty', 'tomato', 'lettuce'] },
  { name: '香脆培根堡', layers: ['patty', 'cheese', 'bacon', 'lettuce'] },
  { name: '海岛菠萝堡', layers: ['lettuce', 'patty', 'pineapple', 'cheese'] },
  { name: '双层满分堡', layers: ['patty', 'cheese', 'patty', 'cheese', 'tomato'] },
  { name: '日出煎蛋堡', layers: ['lettuce', 'patty', 'bacon', 'tomato', 'egg'] },
];

// A common midnight for players in different time zones.
export const rushDay = (ms = Date.now()) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
export const rushStars = (points) => [1000, 3000, 6000].filter(n => points >= n).length;

export class Rush {
  constructor(day = rushDay()) {
    this.day = day;
    this.random = mulberry32(hashSeed('bay-1-' + day));
    this.score = 0;
    this.served = 0;
    this.perfects = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.misses = 0;
    this.drops = [];
    this.last = null;
    this.nextAt = 0;
    this.nextOrder();
  }

  nextOrder() {
    const group = Math.min(2, Math.floor(this.served / 2));
    const pick = group * 2 + (this.random() < .5 ? 0 : 1);
    const selected = SPECIALS[this.special === pick ? pick ^ 1 : pick];
    this.special = SPECIALS.indexOf(selected);
    this.name = selected.name;
    this.layers = [...selected.layers, 'bun_top'];
    this.stack = [];
    this.direction = this.random() < .5 ? -1 : 1;
  }

  get speed() { return Math.min(2.45, 1.03 + this.served * .12 + this.stack.length * .045); }
  get moving() { return this.layers[this.stack.length]; }
  get target() { return this.stack.at(-1)?.x || 0; }
  get multiplier() { return this.streak >= 8 ? 3 : this.streak >= 4 ? 2 : 1; }

  // A triangle wave gives players a constant, predictable velocity through the target.
  offset(ms) {
    const phase = Math.max(0, ms - this.nextAt) * this.speed / 1000;
    const amplitude = .82;
    return this.direction * (Math.abs(phase % (4 * amplitude) - 2 * amplitude) - amplitude);
  }

  drop(ms) {
    if (!Number.isInteger(ms) || ms < this.nextAt || ms >= ROUND_MS) return null;
    const x = this.offset(ms);
    const distance = Math.abs(x - this.target);
    const perfect = distance <= PERFECT;
    const miss = distance > CATCH;
    const type = this.moving;
    const landed = perfect ? this.target * .66 : x;
    const before = this.stack;
    const complete = !miss && type === 'bun_top';
    const order = this.name;
    this.drops.push(ms);
    this.streak = perfect ? this.streak + 1 : 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    if (perfect) this.perfects++;
    if (miss) this.misses++;
    else this.stack = [...before, { type, x: landed }];
    const points = (miss ? 0 : perfect ? 100 * this.multiplier : 40) + (complete ? 200 : 0);
    this.score += points;
    this.nextAt = ms + DROP_MS + (complete ? SERVE_MS : 0);
    this.direction = -this.direction;
    this.last = { ms, x, landed, before, type, complete, perfect, miss, points, order, stack: this.stack };
    if (complete) {
      this.served++;
      this.nextOrder();
    }
    return this.last;
  }
}

/** Reject impossible input sequences. Never accept the client's score as the result. */
export function replayRush(day, drops) {
  if (!Array.isArray(drops) || !drops.length || drops.length > MAX_DROPS) return null;
  const match = new Rush(day);
  for (const ms of drops) if (!match.drop(ms)) return null;
  return { score: match.score, served: match.served, perfects: match.perfects, bestStreak: match.bestStreak };
}
