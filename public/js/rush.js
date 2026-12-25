import { Rush, CATCH, PERFECT, DROP_MS, SERVE_MS, ROUND_MS, rushStars } from './shared/rush.js';
import { drawIcon, drawLayer, drawPlate } from './plating.js';
import { LAYERS } from './shared/recipes.js';
import { api } from './net.js';

const $ = (selector) => document.querySelector(selector);
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const height = type => type === 'bun_top' ? .336 : type === 'patty' ? .144 : .114;
const bestKey = 'burgeria.rush.best';

function drawTicket(orders, index) {
  const el = $('#rush-recipe');
  const c = el.getContext('2d');
  c.clearRect(0, 0, el.width, el.height);
  el.setAttribute('aria-label', orders.map(type => LAYERS[type].name).join('、'));
  const step = Math.min(82, el.width / orders.length);
  orders.forEach((type, i) => {
    const x = (i - (orders.length - 1) / 2) * step + el.width / 2;
    c.save();
    c.beginPath(); c.roundRect(x - 35, 9, 70, 72, 15);
    c.fillStyle = i < index ? '#a2e6be' : i === index ? '#ffda72' : '#f9e6be'; c.fill();
    c.lineWidth = 4; c.strokeStyle = i === index ? '#bc4524' : '#6c372236'; c.stroke();
    drawIcon(c, type, x, 46, 53);
    if (i < index) {
      c.lineWidth = 7; c.strokeStyle = '#106855'; c.lineCap = c.lineJoin = 'round';
      c.beginPath(); c.moveTo(x+10,65); c.lineTo(x+20,76); c.lineTo(x+36,53); c.stroke();
    }
    c.restore();
  });
}

function drawGuide(c, center, y, bottom, w, near) {
  const gap = bottom - y;
  if (gap < 1) return;
  const glow = c.createLinearGradient(0, y, 0, bottom);
  glow.addColorStop(0,'#fff9c730'); glow.addColorStop(1, near ? '#fff9b8cf' : '#fff4d97a');
  c.fillStyle = glow;
  c.fillRect(center - w*PERFECT, y, w*PERFECT*2, gap);
  c.save();
  c.setLineDash([6,7]);
  for (const side of [-1, 1]) {
    c.lineWidth = 2;
    c.strokeStyle = '#7949289e';
    const x = center + side*CATCH*w;
    c.beginPath(); c.moveTo(x,y); c.lineTo(x,bottom); c.stroke();
  }
  c.restore();
  c.beginPath();
  c.ellipse(center,bottom, w*.52,w*.067,0,0,2*Math.PI);
  c.fillStyle = near ? '#2ae9ad88' : '#ffcf3754'; c.fill();
  c.strokeStyle = near ? '#018576' : '#b45323'; c.lineWidth = 2.5; c.stroke();
}

function paintText(c, str, x, y, size, fill = '#fff9da', edge = '#633122') {
  c.font = '900 ' + Math.round(size) + 'px "Baloo 2","Microsoft YaHei",sans-serif';
  c.lineJoin = 'round';
  c.lineWidth = size * .19;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.strokeStyle = edge; c.strokeText(str, x, y);
  c.fillStyle = fill; c.fillText(str, x, y);
}

function confetti(c, x, base, size, t) {
  c.save();
  c.globalAlpha = 1-t;
  const colors = ['#ffd134','#f54b35','#fffebc','#0cbd95'];
  for (let n=0; n<22; n++) {
    const vx = Math.cos(n * 2.4) * (1 + (n % 5) * .15);
    const vy = Math.abs(Math.sin(n * 2.4)) * 1.9;
    c.save();
    c.translate(x + vx * t * size, base + size * (1.6*t*t - vy*t));
    c.rotate(n + t*12);
    c.fillStyle = colors[n%4]; c.fillRect(0,0,size * .03,size * .06);
    c.restore();
  }
  c.restore();
}

/** The food follows a short accelerating fall. Its horizontal coordinate is fixed at release. */
export function drawRush(c, game, ms, width, h, reducedMotion) {
  c.clearRect(0,0,width,h);
  const w = Math.min(width / 2.94, h / 2.02);
  const middle = width / 2;
  const plate = h - .21*w;
  const top = .38*w + (h - 2.02*w)*.23;
  const last = game.last;
  const age = last ? ms-last.ms : Infinity;
  const falling = age < DROP_MS;
  const serving = !falling && last?.complete && age < DROP_MS+SERVE_MS;
  const stack = falling ? last.before : serving ? last.stack : game.stack;
  const x = game.offset(ms);
  const near = Math.abs(x - game.target) <= PERFECT;
  const moveOut = serving && !reducedMotion ? Math.pow(clamp((age - DROP_MS - 280)/260,0,1),2) : 0;
  const bounce = !reducedMotion && last && !last.miss && age >= DROP_MS && age < DROP_MS+180
    ? .065*Math.sin(Math.PI*(age-DROP_MS)/180) : 0;
  c.save();
  c.translate(middle + moveOut*width, plate);
  c.scale(1 + bounce * .45, 1 - bounce);
  drawPlate(c,0,0,1.58*w);
  drawLayer(c,'bun_bottom',0,-.04*w,w,.136*w);
  let y = -.164*w;
  for (const layer of stack) {
    const dh = height(layer.type) * w;
    drawLayer(c,layer.type,layer.x*w,y,w,dh);
    y -= dh * .94;
  }
  c.restore();
  const landing = plate+y;
  if (!falling && !serving) {
    drawGuide(c, middle + game.target*w, top, landing, w, near);
    drawLayer(c,game.moving,middle+x*w,top,w,height(game.moving)*w);
    const mx = middle+x*w;
    c.fillStyle = near ? '#007f62' : '#b74626';
    c.strokeStyle = '#fff7c9'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(mx-10,top+9); c.lineTo(mx+10,top+9);
    c.lineTo(mx,top+22); c.closePath(); c.fill(); c.stroke();
  }
  if (falling) {
    const p = clamp(age / DROP_MS,0,1);
    const offset = last.miss ? last.x : last.x + (last.landed - last.x)*p*p;
    const end = last.miss ? h+.35*w : landing;
    c.save();
    c.translate(middle+offset*w, top+(end-top)*p*p);
    if (last.miss && !reducedMotion) c.rotate(p*Math.sign(last.x)*.98);
    drawLayer(c,last.type,0,0,w,height(last.type)*w);
    c.restore();
  }
  if (last && !falling && age < DROP_MS+525) {
    const p = (age-DROP_MS)/525;
    const line = last.miss ? '偏了！再来' : (last.complete ? '出餐！' : last.perfect ? '完美！' : '接住了') + ' +' + last.points;
    if (last.complete && !reducedMotion) confetti(c,middle,landing,w,p);
    c.save();
    c.globalAlpha = Math.min(1,(1-p)*4);
    const size = Math.max(15, Math.min(w*.165,h*.1));
    paintText(c,line,middle,top+(landing-top)*.48 - (reducedMotion ? 0 : p*size),
      size, last.miss ? '#fff' : last.perfect ? '#fff88d' : '#fff7df', last.miss ? '#b6372c' : '#793122');
    c.restore();
  } else if (!last && ms > 0) {
    paintText(c,'对准中线，点击落下',middle,top+(landing-top)*.44,Math.max(14,w*.115));
  }
}

export class RushScreen {
  constructor({ audio, leave }) {
    this.audio = audio;
    this.leave = leave;
    this.state = 'closed';
    this.root = $('#screen-rush');
    this.overlay = $('#rush-overlay');
    this.canvas = $('#rush-table');
    this.c = this.canvas.getContext('2d');
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.tick = this.tick.bind(this);

    $('#rush-start').addEventListener('click', () => this.start());
    $('#rush-back').addEventListener('click', () => this.close());
    $('#rush-pause').addEventListener('click', () => this.pause());
    $('#rush-home').addEventListener('click', () => this.pause(true));
    // Food reacts on press, not on release. A keyboard-activated button has detail 0.
    this.root.addEventListener('pointerdown', ev => {
      if (!ev.isPrimary || ev.button !== 0 || ev.target.closest('.rush-hud,.rush-overlay')) return;
      if (this.state === 'playing') { ev.preventDefault(); this.drop(); }
    });
    $('#rush-drop').addEventListener('click', ev => { if (!ev.detail) this.drop(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    window.addEventListener('resize', () => { if (this.state !== 'closed') this.resize(); });
  }

  resize() {
    const { clientWidth:w, clientHeight:h } = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = w; this.height = h;
    this.canvas.width = Math.round(w*dpr);
    this.canvas.height = Math.round(h*dpr);
    this.c.setTransform(dpr,0,0,dpr,0,0);
    if (this.state !== 'playing') this.render(this.elapsed || 0);
  }

  open(player) {
    this.player = player;
    this.state = 'ready';
    this.game = new Rush();
    this.elapsed = 0;
    this.resize();
    this.updateTicket();
    this.dialog('限时叠堡', '食材对准中线时点一下，或按空格落下。连续居中 4 次得双倍分，8 次得三倍分。', [
      ['60 秒','倒计时'],['+100','居中一层'],['+200','完成一单'],
    ], '今日最高 ' + this.best() + ' 分 · 每天换菜单', '开始挑战');
  }

  best() {
    try {
      const saved = JSON.parse(localStorage.getItem(bestKey));
      if (saved?.day === this.game.day && Number.isFinite(saved.score)) return saved.score;
    } catch { /* 本地纪录不可用时，游戏仍可运行。 */ }
    return 0;
  }

  dialog(title, sub, stats, note, button) {
    this.overlay.hidden = false;
    this.root.querySelectorAll('.rush-hud, #rush-drop').forEach(el => { el.inert = true; });
    $('#rush-title').textContent = title;
    $('#rush-sub').textContent = sub;
    $('#rush-note').textContent = note;
    $('#rush-start').textContent = button;
    $('#rush-metrics').innerHTML = stats.map(([n,label]) => '<div><b>'+n+'</b>'+label+'</div>').join('');
    $('#rush-start').focus({ preventScroll: true });
  }

  start() {
    const resume = this.state === 'paused';
    if (this.state === 'playing' || this.state === 'closed') return;
    if (!resume) {
      this.game = new Rush();
      this.elapsed = 0;
      this.updateTicket();
    }
    this.state = 'playing';
    this.overlay.hidden = true;
    this.root.querySelectorAll('.rush-hud, #rush-drop').forEach(el => { el.inert = false; });
    this.audio.unlock();
    this.audio.start();
    this.startAt = performance.now() - this.elapsed;
    this.tick(this.startAt + this.elapsed);
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.state = 'closed';
    this.leave();
  }

  pause(exiting = false) {
    if (this.state !== 'playing') return;
    const g = this.game;
    this.elapsed = Math.max(this.elapsed, performance.now() - this.startAt);
    if (this.elapsed >= ROUND_MS) return this.finish();
    this.state = 'paused';
    cancelAnimationFrame(this.raf);
    this.dialog(exiting ? '要结束这局吗？' : '挑战暂停', '退出后这局不计入日榜。', [
      [g.score,'得分'],[g.served,'完成'],[Math.ceil((ROUND_MS-this.elapsed)/1000)+' 秒','剩余'],
    ], '计时已暂停', '继续挑战');
  }

  key(ev) {
    if (this.state === 'closed') return false;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (!ev.repeat) {
        if (this.state === 'playing') this.pause();
        else if (this.state === 'paused') this.start();
        else this.close();
      }
    } else if (ev.code === 'Space' && (this.state === 'playing' || ev.repeat)) {
      ev.preventDefault();
      if (!ev.repeat) this.drop();
    }
    return true;
  }

  drop() {
    if (this.state !== 'playing') return;
    const hit = this.game.drop(Math.floor(performance.now() - this.startAt));
    if (!hit) return;
    if (hit.miss) this.audio.error();
    else if (hit.complete) this.audio.money();
    else if (hit.perfect) this.audio.perfect();
    else this.audio.pick();
    this.updateTicket();
  }

  updateTicket() {
    const g = this.game;
    $('#rush-order').textContent = g.name;
    drawTicket(g.layers,g.stack.length);
    $('#rush-drop').textContent = '落下' + (g.moving === 'bun_top' ? '顶层面包' : LAYERS[g.moving].name);
    $('#rush-score').textContent = g.score;
    $('#rush-count').textContent = g.served;
    $('#rush-streak').textContent = g.streak > 0
      ? g.streak + ' 连击' + (g.multiplier > 1 ? ' ×' + g.multiplier : '') : '瞄准中线！';
  }

  tick(now) {
    if (this.state !== 'playing') return;
    this.elapsed = Math.max(0,now-this.startAt);
    if (this.elapsed >= ROUND_MS) return this.finish();
    this.render(this.elapsed);
    this.raf = requestAnimationFrame(this.tick);
  }

  render(ms) {
    const left = Math.max(0,ROUND_MS-ms);
    const clock = $('#rush-time');
    const n = Math.ceil(left / 1000);
    if (clock.textContent !== String(n)) {
      clock.textContent = n;
      clock.parentElement.classList.toggle('urgent', n<=10);
      if (n>0 && n<=5 && this.state==='playing') this.audio.click();
    }
    $('.rush-clock i').style.transform = 'scaleX('+left/ROUND_MS+')';
    drawRush(this.c,this.game,ms,this.width,this.height,this.reducedMotion);
  }

  async finish() {
    if (this.state !== 'playing') return;
    cancelAnimationFrame(this.raf);
    this.state = 'done';
    const g = this.game;
    this.render(ROUND_MS);
    this.audio.win();
    const best = this.best();
    const stars = rushStars(g.score);
    if (g.score > best) {
      try { localStorage.setItem(bestKey, JSON.stringify({day:g.day, score:g.score})); } catch { /* optional */ }
    }
    this.dialog(g.score + ' 分', ['再试一次，下一单会更稳！','★ 叠堡新秀','★★ 叠堡高手','★★★ 海湾堡王'][stars] +
      (g.score > best ? ' · 本机今日新高' : ''), [
      [g.served,'完成汉堡'],[g.perfects,'完美落点'],[g.bestStreak,'最高连击'],
    ], g.score ? '正在核算日榜成绩…' : '对准面包上的亮色区域，再点一下。', '再来一局');
    if (!g.score) return;
    let message;
    try {
      const result = await api.submitRush({player:this.player, day:g.day, drops:g.drops});
      message = '日榜第 ' + result.rank + ' 名 · 今日最高 ' + result.best + ' 分';
    } catch {
      message = '本机最高 ' + Math.max(best,g.score) + ' 分 · 日榜暂未同步';
    }
    if (this.game === g && this.state === 'done') $('#rush-note').textContent = message;
  }
}
