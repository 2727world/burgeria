/**
 * 入口：装配 WebGL 舞台 / 游戏逻辑 / 界面流程 / 联机
 */
import { ShaderStage } from './gl.js';
import { Game, VIEW } from './game.js';
import { Sfx } from './audio.js';
import { api, DuelClient } from './net.js';
import { makeOrderSeries, LAYERS, UNLOCK_ORDER, CUSTOMER_TYPES } from './shared/recipes.js';
import { titleOf, xpNeed } from './shared/progress.js';
import { currentSeason, seasonLabel, seasonDaysLeft } from './shared/season.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const stageEl = $('#stage');
const glCanvas = $('#gl');
const sceneCanvas = $('#scene');
const sceneCtx = sceneCanvas.getContext('2d', { alpha: true });
const mouseUv = { x: 0.5, y: 0.5 };

const audio = new Sfx();
const game = new Game({
  audio,
  onDayEnd: handleDayEnd,
  onServe: (info) => {
    if (currentMode === 'duel' && duel) duel.progress(info);
  },
  onFinish: handleFinish,
  onQuit: handleQuit,
  onToast: (msg) => toast(msg),
});
const duel = new DuelClient();

const UPGRADES = [
  { id: 'fastGrill', name: '速烤铁板', desc: '肉饼熟得更快 +45%', price: 48, icon: '🔥' },
  { id: 'warmLamp', name: '保温射灯', desc: '顾客耐心 +35%', price: 56, icon: '💡' },
  { id: 'secretSauce', name: '秘制酱料', desc: '小费收入 +50%', price: 64, icon: '🧂' },
];

const store = {
  get name() {
    return localStorage.getItem('burgeria.name') || '';
  },
  set name(v) {
    localStorage.setItem('burgeria.name', v);
  },
  get best() {
    return Number(localStorage.getItem('burgeria.best') || 0);
  },
  set best(v) {
    localStorage.setItem('burgeria.best', String(v));
  },
  /** 未完成的营业存档：{ day, money, rep, upgrades } */
  get save() {
    try {
      const raw = localStorage.getItem('burgeria.save');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  set save(v) {
    if (!v) localStorage.removeItem('burgeria.save');
    else localStorage.setItem('burgeria.save', JSON.stringify(v));
  },
};

let stage;
let lastFrame = performance.now();
/** 3D 帧率监测：设备实在跑不动就自动退回手绘 */
const perf = { ema: 60, warmup: 6, forced: new URLSearchParams(location.search).has('gpu') };
let downgraded = false;
let currentMode = 'solo';
let botTimer = null;
let matchOrders = null;

/** 排行榜筛选状态 */
const boardState = { mode: 'solo', season: 'current' };
/** 观战状态 */
const specState = { room: '', players: [], target: 3 };

const EMOTES = ['🔥', '👏', '😭', '🙌', '😤', '🍔'];

/* ------------------------------------------------------------------ 初始化 */

async function boot() {
  try {
    stage = new ShaderStage(glCanvas);
  } catch (err) {
    // 环境不支持 WebGL2（老浏览器 / 无 GPU 的服务器）时降级：
    // 着色器背景不画，但 2D 画面和整套玩法照常，别让整站打不开
    stage = null;
    document.body.classList.add('no-gl');
    console.warn('WebGL2 不可用，已降级为无着色器渲染：', err.message);
  }

  // 画布也要用到 Baloo 2，先主动触发字体加载
  if (document.fonts?.load) {
    document.fonts.load('700 16px "Baloo 2"');
    document.fonts.load('800 16px "Baloo 2"');
  }

  $('#player-name').value = store.name || randomName();
  game.quality = localStorage.getItem('burgeria.quality') === 'low' ? 0.5 : 1;
  if (stage) stage.quality = game.quality;
  bindUI();
  resize();
  window.addEventListener('resize', resize);
  audio.setEnabled(localStorage.getItem('burgeria.sound') !== 'off');
  $('#btn-audio').textContent = `音效：${audio.enabled ? '开' : '关'}`;

  requestAnimationFrame(frame);
  setTimeout(() => $('#boot').classList.add('is-hidden'), 320);

  refreshMenuData();
  syncMenuButtons();
  setInterval(refreshMenuData, 30000);
}

function randomName() {
  const pool = ['铁板小王', '洋葱骑士', '芝士狂热', '双层堡主', '番茄诗人', '烤肉师傅'];
  return pool[Math.floor(Math.random() * pool.length)];
}

function resize() {
  const s = Math.min(window.innerWidth / VIEW.W, window.innerHeight / VIEW.H);
  stageEl.style.setProperty('--stage-scale', String(s));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.max(2, Math.round(VIEW.W * s * dpr));
  const ch = Math.max(2, Math.round(VIEW.H * s * dpr));
  if (stage) stage.resize(cw, ch);
  sceneCanvas.width = cw;
  sceneCanvas.height = ch;
  sceneCtx.setTransform(cw / VIEW.W, 0, 0, ch / VIEW.H, 0, 0);
}

/* ------------------------------------------------------------------ 主循环 */

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  watchPerf(dt);

  game.update(dt);
  if (stage && stage.quality !== game.quality) {
    stage.quality = game.quality;
    localStorage.setItem('burgeria.quality', game.quality > 0.5 ? 'high' : 'low');
  }
  sceneCtx.clearRect(0, 0, VIEW.W, VIEW.H);
  if (game.running) game.render(sceneCtx);

  const pl = { x: 346, y: 108, w: 540, h: 214 };
  if (!stage) {
    requestAnimationFrame(frame);
    return;
  }
  stage.render(sceneCanvas, {
    time: game.time,
    heat: game.fx.heat,
    mouse: [mouseUv.x, mouseUv.y],
    heatRect: [pl.x / VIEW.W, 1 - (pl.y + pl.h) / VIEW.H, pl.w / VIEW.W, pl.h / VIEW.H],
    chroma: game.fx.chroma,
    shake: game.fx.shake,
    flash: game.fx.flash,
    flashColor: game.fx.flashColor,
    mood: game.rep / 100,
    bloom: 0.9,
    grain: 0.02,
    vignette: 0.5,
  });

  requestAnimationFrame(frame);
}

/** 3D 场景吃显卡：连续掉帧就自动切回 Canvas2D（可用 ?gpu=1 强制保留） */
function watchPerf(dt) {
  if (downgraded || perf.forced || !game.running || game.paused) return;
  if (!game.use3d || !game.scene3d || dt <= 0) return;
  const fps = 1 / dt;
  perf.ema = perf.ema * 0.92 + fps * 0.08;
  perf.warmup -= dt;
  if (perf.warmup > 0) return;
  if (perf.ema < 20) {
    downgraded = true;
    game.use3d = false;
    localStorage.setItem('burgeria.3d', 'off');
    toast('这台设备跑 3D 有点吃力，已切回手绘模式（右上角可再切回来）');
  }
}

/* ------------------------------------------------------------------ 输入 */

function toLogical(ev) {
  const r = glCanvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - r.left) / r.width) * VIEW.W,
    y: ((ev.clientY - r.top) / r.height) * VIEW.H,
  };
}

glCanvas.addEventListener('pointermove', (ev) => {
  const p = toLogical(ev);
  game.pointerMove(p.x, p.y);
  mouseUv.x = p.x / VIEW.W;
  mouseUv.y = 1 - p.y / VIEW.H;
});

window.addEventListener('pointermove', (ev) => {
  if (ev.target === glCanvas) return;
  const r = glCanvas.getBoundingClientRect();
  mouseUv.x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
  mouseUv.y = 1 - Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
});

glCanvas.addEventListener('pointerdown', (ev) => {
  audio.unlock();
  const p = toLogical(ev);
  game.pointerMove(p.x, p.y);
  game.pointerDown(p.x, p.y);
});

window.addEventListener('keydown', (ev) => {
  audio.unlock();
  if (ev.target instanceof HTMLInputElement) return;
  if (game.key(ev.code, ev.key)) ev.preventDefault();
});

// 切到后台自动暂停，回来不会因为客人生气而掉声望
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.running && !game.paused) {
    game.paused = true;
    game.audio.setSizzle(0);
  }
});

/* ------------------------------------------------------------------ 界面 */

function showScreen(id) {
  $$('.screen').forEach((el) => el.classList.toggle('is-active', el.id === id));
  if (id === 'screen-menu') syncMenuButtons();
}

function openModal(id) {
  $('#' + id).classList.add('is-active');
}

function closeModals() {
  $$('.modal').forEach((el) => el.classList.remove('is-active'));
}

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2200);
}

function bindUI() {
  const beginSolo = () => {
    audio.unlock();
    const sv = store.save;
    if (sv && sv.day > 1 && !window.confirm(`重新开业会让第 ${sv.day} 天的进度清零，确定吗？`)) return;
    if (localStorage.getItem('burgeria.tutorial') === 'done') {
      startSoloRun();
    } else {
      openModal('modal-tutorial');
    }
  };
  $('#btn-solo').addEventListener('click', beginSolo);
  $('#btn-continue').addEventListener('click', () => {
    audio.unlock();
    continueRun();
  });
  $('#btn-tutorial-ok').addEventListener('click', () => {
    localStorage.setItem('burgeria.tutorial', 'done');
    closeModals();
    startSoloRun();
  });
  $$('[data-tutorial-close]').forEach((btn) =>
    btn.addEventListener('click', () => localStorage.setItem('burgeria.tutorial', 'done'))
  );
  $('#btn-duel').addEventListener('click', startDuelMatch);
  $('#btn-board').addEventListener('click', () => {
    openModal('modal-board');
    loadBoard();
  });
  $('#btn-watch').addEventListener('click', () => {
    openModal('modal-watch');
    loadWatch();
  });
  $('#btn-watch-refresh').addEventListener('click', loadWatch);
  $('#btn-help').addEventListener('click', () => openModal('modal-help'));
  $('#btn-audio').addEventListener('click', () => {
    audio.unlock();
    audio.setEnabled(!audio.enabled);
    localStorage.setItem('burgeria.sound', audio.enabled ? 'on' : 'off');
    $('#btn-audio').textContent = `音效：${audio.enabled ? '开' : '关'}`;
  });

  $$('[data-close]').forEach((btn) => btn.addEventListener('click', closeModals));
  $$('.modal').forEach((m) => m.addEventListener('click', (ev) => {
    if (ev.target === m) closeModals();
  }));

  $('#board-tabs').addEventListener('click', (ev) => {
    const tab = ev.target.closest('.tab');
    if (!tab) return;
    $$('#board-tabs .tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    boardState.mode = tab.dataset.mode;
    loadBoard();
  });

  $('#season-tabs').addEventListener('click', (ev) => {
    const tab = ev.target.closest('.tab');
    if (!tab) return;
    $$('#season-tabs .tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    boardState.season = tab.dataset.season;
    loadBoard();
  });

  $('#btn-cancel-queue').addEventListener('click', () => {
    duel.cancel();
    showScreen('screen-menu');
  });

  $('#btn-bot').addEventListener('click', () => startBotDuel());

  $('#btn-stop-spectate').addEventListener('click', stopSpectate);

  buildEmotePanel();
  $('#btn-emote').addEventListener('click', () => {
    const panel = $('#emote-panel');
    panel.hidden = !panel.hidden;
  });

  $('#btn-next-day').addEventListener('click', nextDay);
  $('#btn-back-menu').addEventListener('click', () => {
    showScreen('screen-menu');
    refreshMenuData();
  });

  $('#btn-again').addEventListener('click', () => {
    showScreen(null);
    if (currentMode === 'bot') startBotDuel();
    else startDuelMatch();
  });
  $('#btn-result-menu').addEventListener('click', () => {
    showScreen('screen-menu');
    refreshMenuData();
  });

  duel.on('online', (m) => {
    $('#lobby-online').textContent = m.n ?? 0;
  });
  duel.on('rooms', (m) => renderWatchList(m.rows || []));
  duel.on('spectate_ok', (m) => {
    specState.room = m.room;
    specState.target = m.target || 3;
    specState.players = m.players || [];
    specState.spectators = m.spectators ?? 0;
    renderSpectate();
    showScreen('screen-spectate');
    setEmoteDock(false);
  });
  duel.on('spec', (m) => {
    if (currentMode !== 'spectate') return;
    specState.players = m.players || specState.players;
    if (typeof m.spectators === 'number') specState.spectators = m.spectators;
    renderSpectate();
  });
  duel.on('spec_count', (m) => {
    game.spectators = m.n || 0;
    const el = $('#spec-count');
    if (el) el.textContent = `${m.n || 0} 人围观`;
  });
  duel.on('spec_end', (m) => {
    if (currentMode !== 'spectate') return;
    currentMode = 'bot';
    setEmoteDock(false);
    showScreen('screen-menu');
    refreshMenuData();
    toast(m.reason === 'ended' || m.reason === 'room_closed' ? '这场对战已经结束了' : '已退出观战');
  });
  duel.on('emote', (m) => pushEmote(m.from || '对手', m.e));
  duel.on('queued', (m) => {
    $('#lobby-online').textContent = m.online ?? 0;
    syncLobbyNet('live', '匹配中…');
    setTimeout(() => {
      if (duel.status === 'queued') $('#btn-bot').hidden = false;
    }, 6000);
  });
  duel.on('matched', (msg) => {
    $('#btn-bot').hidden = true;
    matchOrders = msg.orders;
    currentMode = 'duel';
    showScreen(null);
    audio.start();
    setEmoteDock(true);
    game.room = msg.room || '';
    game.startDuel({ orders: msg.orders, target: msg.target, opponent: msg.opponent });
    toast(`对手：${msg.opponent?.name || '厨师'} · 先出餐 ${msg.target} 单者胜`);
  });
  duel.on('opp', (m) => {
    if (!game.duel) return;
    game.duel.opponent.served = m.served;
    game.duel.opponent.score = m.score;
    if (m.lastScore) game.duel.opponentLastScore = m.lastScore;
  });
  // 服务端每秒一份权威快照：漏掉 opp 也能在一个 tick 内对齐
  duel.on('tick', (m) => {
    game.latency = duel.latency;
    if (!game.duel || m.you == null) return;
    const opp = m.players?.[m.you === 0 ? 1 : 0];
    if (!opp) return;
    game.duel.opponent.served = opp.served ?? game.duel.opponent.served;
    game.duel.opponent.score = opp.score ?? game.duel.opponent.score;
    game.duel.opponent.away = !!opp.away;
    game.duel.elapsedMs = m.elapsedMs || 0;
  });
  duel.on('latency', (ms) => {
    game.latency = ms;
    const el = $('#lobby-ping');
    if (el) el.textContent = `${ms} ms`;
    syncLobbyNet('live', '已连接');
  });
  duel.on('resumed', (m) => {
    $('#lobby-tip').textContent = m.room ? `已重连 · 接着打第 ${(m.you?.served || 0) + 1} 单` : '已重新连接';
    if (!m.room) return;
    if (currentMode === 'duel' && game.running) {
      // 断线期间本地可能又出了几单，取双方较大的那个，别把进度倒回去
      const served = Math.max(game.served, m.you?.served || 0);
      game.served = served;
      game.duel.you.served = served;
      game.duel.you.score = Math.max(game.duel.you.score, m.you?.score || 0);
      return;
    }
    const orders = m.orders || [];
    if (!orders.length) return;
    const idx = m.youIdx ?? 0;
    const rival = m.players?.[idx === 0 ? 1 : 0];
    currentMode = 'duel';
    matchOrders = orders;
    showScreen(null);
    audio.start();
    setEmoteDock(true);
    game.room = m.room;
    game.startDuel({ orders, target: m.target, opponent: rival || { name: '对手' } });
    const done = Math.min(orders.length - 1, m.you?.served || 0);
    game.served = done;
    game.duel.you.served = done;
    game.duel.you.score = m.you?.score || 0;
    game.pending = orders.slice(done).map((o) => ({ ...o, patience: Math.max(30000, o.patience) }));
    toast('断线重连成功，接着打');
  });
  duel.on('reconnecting', (m) => {
    syncLobbyNet('wait', `重连中 ${m.attempt}/5`);
    if (currentMode === 'duel' && m.attempt === 1) {
      toast(`连接不稳，${Math.round(m.delay / 100) / 10}s 后重连…`);
    }
  });
  duel.on('reconnected', () => {
    syncLobbyNet('live', '已连接');
    if (currentMode !== 'duel') return;
    toast('连接已恢复');
  });
  duel.on('offline', () => {
    syncLobbyNet('bad', '连接失败');
    if (currentMode === 'duel') toast('多次重连失败，本局已断开');
  });
  duel.on('opp_away', (m) => {
    if (!game.duel) return;
    game.duel.opponent.away = true;
    toast(`${m.name || '对手'} 掉线了，等待重连…`);
  });
  duel.on('opp_back', (m) => {
    if (!game.duel) return;
    game.duel.opponent.away = false;
    toast(`${m.name || '对手'} 回来了`);
  });
  duel.on('result', onDuelResult);
  duel.on('opp_left', () => {
    if (!game.running) return;
    game.running = false;
    setEmoteDock(false);
    onDuelResult({
      youWon: true,
      reason: '对手离开',
      you: { served: game.served, score: game.duel?.you.score || 0 },
      opponent: game.duel?.opponent || { name: '对手', served: 0, score: 0 },
    });
  });
  duel.on('error', (m) => toast(m.msg || '联机出错'));
  duel.on('closed', (m) => {
    setEmoteDock(false);
    if (m?.manual) return;
    if (currentMode === 'duel') {
      toast('与服务器断开连接');
      syncLobbyNet('wait', '连接断开');
    }
  });
}

/* ------------------------------------------------------------------ 单机流程 */

function startSoloRun() {
  audio.unlock();
  audio.start();
  const name = ($('#player-name').value || '').trim() || randomName();
  store.name = name;
  currentMode = 'solo';
  matchOrders = null;
  setEmoteDock(false);
  // 「重新开业」只清店铺，等级和经验属于玩家档案，继续保留
  const prev = store.save || {};
  const level = prev.level || 1;
  const xp = prev.xp ?? 0;
  store.save = { day: 1, money: 120, rep: 72, upgrades: {}, decor: {}, level, xp };
  showScreen(null);
  game.startSolo({ day: 1, money: 120, rep: 72, upgrades: {}, decor: {}, level, xp });
  toast(`第 1 天开始营业${level > 1 ? ` · 沿用 Lv.${level} 的招牌` : ' · 客人马上进店'}`);
}

/** 从本地存档接着做：没存档就从头开始 */
function continueRun() {
  const sv = store.save;
  if (!sv || !sv.day) return startSoloRun();
  audio.unlock();
  audio.start();
  store.name = ($('#player-name').value || '').trim() || store.name || randomName();
  currentMode = 'solo';
  matchOrders = null;
  setEmoteDock(false);
  showScreen(null);
  game.startSolo({
    day: sv.day,
    money: sv.money ?? 120,
    rep: sv.rep ?? 72,
    upgrades: sv.upgrades || {},
    decor: sv.decor || {},
    level: sv.level || 1,
    xp: sv.xp ?? 0,
  });
  toast(`继续第 ${game.day} 天 · Lv.${game.level} ${game.title}`);
}

/** 把下一家店的状态写进本地存档（关掉浏览器也还在） */
function persistSnapshot(day, state = game) {
  store.save = {
    day,
    money: state.money,
    rep: state.rep,
    upgrades: state.upgrades,
    decor: state.decor,
    level: state.level,
    xp: state.xp,
  };
}

/** 菜单按钮跟随存档状态：有存档就把"开始营业"换成"继续第 N 天" */
function syncMenuButtons() {
  const sv = store.save;
  const cont = $('#btn-continue');
  const solo = $('#btn-solo');
  if (!cont || !solo) return;
  // 封面主按钮内部是「大字 + 小提示」两行，改文案不能直接抹 textContent，
  // 否则 span 会被整体冲掉，按钮就变成一块没有字的橙色
  const setHeroLabel = (text, hint) => {
    const label = solo.querySelector('.btn--hero__label');
    const hintEl = solo.querySelector('.btn--hero__hint');
    if (label) {
      label.textContent = text;
      if (hintEl && hint) hintEl.textContent = hint;
    } else {
      solo.textContent = text;
    }
  };

  if (sv && sv.day > 1) {
    cont.hidden = false;
    cont.textContent = `继续第 ${sv.day} 天`;
    setHeroLabel('重新开业', '从第 1 天重头再来');
    solo.classList.add('is-muted');
  } else {
    cont.hidden = true;
    setHeroLabel('开始营业', '点单 → 烤 → 炸 → 叠 → 上菜');
    solo.classList.remove('is-muted');
  }

  // 等级条（跨局保留）
  const lvEl = $('#menu-level');
  if (lvEl) {
    const level = sv?.level || 1;
    const xp = sv?.xp ?? 0;
    if (level <= 1 && xp === 0) {
      lvEl.hidden = true;
    } else {
      lvEl.hidden = false;
      const need = xpNeed(level);
      const pct = Math.round(Math.min(1, xp / need) * 100);
      lvEl.innerHTML = `
        <b>Lv.${level}</b><span>${titleOf(level)}</span>
        <span class="xp-track"><i style="width:${pct}%"></i></span>
        <em>${xp}/${need} XP</em>`;
    }
  }
}

function handleDayEnd(summary) {
  showScreen('screen-dayend');
  $('#dayend-title').textContent = `第 ${summary.day} 天 · 打烊`;

  const b = summary.breakdown || {};
  const items = [
    ['营业收入', `¥${summary.money}`],
    ['出餐', `${summary.served} 单`],
    ['平均分', `${Math.round((summary.accuracy || 0) * 100)}`],
    ['薯条', `${b.fries ?? 0}`],
    ['速度', `${b.speed ?? 0}`],
    ['翻台', `${summary.turnovers || 0} 次`],
  ];
  $('#dayend-stats').innerHTML = items
    .map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`)
    .join('');

  // 经验与等级
  const xpEl = $('#dayend-xp');
  if (xpEl) {
    const pct = Math.round((summary.xp / Math.max(1, summary.xpTarget)) * 100);
    xpEl.innerHTML = `
      <span>本局 +${summary.xpGain} XP</span>
      <span class="xp-track"><i style="width:${pct}%"></i></span>
      <span><b>Lv.${summary.level}</b> ${summary.title} · ${summary.xp}/${summary.xpTarget}</span>
      ${summary.leveledToday ? '<span class="lv-up">升级！</span>' : ''}`;
  }

  renderUpgrades();

  // 明天会解锁什么
  const nd = summary.day + 1;
  const newFood = UNLOCK_ORDER.filter((t) => LAYERS[t]?.unlockDay === nd).map((t) => LAYERS[t].name);
  const newGuest = CUSTOMER_TYPES.filter((c) => c.fromDay === nd).map((c) => `${c.tag} ${c.name}`);
  const unlockEl = $('#dayend-unlock');
  if (unlockEl) {
    const parts = [...newFood, ...newGuest];
    unlockEl.textContent = parts.length ? `明天解锁：${parts.join(' · ')}` : '';
    unlockEl.hidden = !parts.length;
  }

  // 打烊即存档：下次打开浏览器可以从下一天接着经营
  persistSnapshot(summary.day + 1);

  const rankEl = $('#dayend-rank');
  rankEl.textContent = '正在同步战绩…';
  api.submitRun({
    player: store.name || '匿名厨师',
    mode: 'solo',
    score: summary.score,
    money: summary.money,
    orders: summary.served,
    day: summary.day,
    bestCombo: summary.bestCombo,
    accuracy: summary.accuracy,
    durationMs: summary.durationMs,
    upgrades: summary.upgrades,
    level: summary.level,
    xp: summary.xp,
    title: summary.title,
  })
    .then((res) => {
      if (!res || !res.rank) { rankEl.textContent = '战绩已保存'; return; }
      rankEl.innerHTML = `本局得分 <b>${summary.score}</b> · 全服第 <b>${res.rank}</b> 名`;
      refreshMenuData();
    })
    .catch(() => {
      rankEl.textContent = '战绩未同步到服务器（离线游玩）';
      toast('战绩未同步到服务器');
    });

  if (summary.score > store.best) {
    store.best = summary.score;
  }
  audio.win();
}

function renderUpgrades() {
  $('#upgrade-list').innerHTML = UPGRADES.map((u) => {
    const owned = !!game.upgrades[u.id];
    const poor = game.money < u.price;
    return `<button class="upgrade ${owned ? 'is-owned' : poor ? 'is-poor' : ''}" data-up="${u.id}">
      <b>${u.icon} ${u.name}</b>
      <small>${u.desc}</small>
      <em>${owned ? '已拥有' : `¥${u.price}`}</em>
    </button>`;
  }).join('');

  $$('#upgrade-list .upgrade').forEach((btn) => {
    btn.addEventListener('click', () => {
      const u = UPGRADES.find((x) => x.id === btn.dataset.up);
      if (!u || game.upgrades[u.id]) return;
      if (game.money < u.price) {
        toast('钱不够，明天多接几单');
        audio.error();
        return;
      }
      game.money -= u.price;
      game.upgrades[u.id] = true;
      audio.money();
      renderUpgrades();
      toast(`${u.name} 已购入`);
    });
  });
}

function nextDay() {
  game.startSolo({
    day: game.day + 1,
    money: game.money,
    rep: game.rep,
    upgrades: game.upgrades,
    decor: game.decor,
    level: game.level,
    xp: game.xp,
  });
  persistSnapshot(game.day);
  showScreen(null);
  audio.start();
  const newFood = game.shelf.length > 7 ? ' · 新配料已上架' : '';
  toast(`第 ${game.day} 天 · 客人更多了${newFood}`);
}

/* ------------------------------------------------------------------ 联机流程 */

/** 大厅底部的连接状态：live 绿 / wait 黄 / bad 红 */
function syncLobbyNet(state, text) {
  const net = $('.lobby__net');
  if (!net) return;
  net.classList.toggle('is-live', state === 'live');
  net.classList.toggle('is-bad', state === 'bad');
  const link = $('#lobby-link');
  if (link && text) link.textContent = text;
}

async function startDuelMatch() {
  audio.unlock();
  const name = ($('#player-name').value || '').trim() || randomName();
  store.name = name;
  $('#btn-bot').hidden = true;
  const ping = $('#lobby-ping');
  if (ping) ping.textContent = '-- ms';
  syncLobbyNet('wait', '连接中…');
  showScreen('screen-lobby');
  $('#lobby-tip').textContent = '同一份订单，谁先上菜谁赢。';
  try {
    await duel.connect(name);
    duel.queue(name);
  } catch (err) {
    $('#lobby-tip').textContent = `连不上对战服务器：${err.message}`;
    $('#btn-bot').hidden = false;
  }
}

function startBotDuel() {
  if (duel.ws) duel.close();
  const orders = makeOrderSeries((Math.random() * 1e9) | 0, 3, { day: 2 });
  currentMode = 'bot';
  showScreen(null);
  audio.start();
  setEmoteDock(false);
  game.startDuel({ orders, target: 3, opponent: { name: '练习对手·阿铁' } });
  toast('练习赛：先出餐 3 单者胜');

  clearInterval(botTimer);
  let botServed = 0;
  let botScore = 0;
  const tick = () => {
    if (!game.running) return;
    botServed += 1;
    botScore += 62 + Math.round(Math.random() * 34);
    if (game.duel) {
      game.duel.opponent.served = botServed;
      game.duel.opponent.score = botScore;
    }
    if (botServed >= 3) {
      clearInterval(botTimer);
      game.running = false;
      onDuelResult({
        youWon: false,
        reason: '对手先完成 3 单',
        you: { served: game.served, score: game.duel?.you.score || 0 },
        opponent: { name: '练习对手·阿铁', served: botServed, score: botScore },
      });
    }
  };
  botTimer = setInterval(tick, 6200);
}

function handleQuit(summary) {
  clearInterval(botTimer);
  if (currentMode === 'duel') {
    duel.surrender();
    return;
  }
  if (currentMode === 'solo' && summary.served > 0) {
    api.submitRun({
      player: store.name || '匿名厨师',
      mode: 'solo',
      score: summary.score,
      money: summary.money,
      orders: summary.served,
      day: summary.day,
      bestCombo: summary.bestCombo,
      accuracy: summary.accuracy,
      durationMs: summary.durationMs,
      upgrades: summary.upgrades,
      level: summary.level,
      xp: summary.xp,
      title: summary.title,
    }).catch(() => {});
  }
  currentMode = 'solo';
  persistSnapshot(game.day);
  showScreen('screen-menu');
  refreshMenuData();
  syncMenuButtons();
  toast('已收工，明天再来');
}

function handleFinish(info) {
  if (currentMode !== 'bot') return; // 联机结果由服务器裁决
  if (info?.quit) return;
  clearInterval(botTimer);
  onDuelResult({
    youWon: true,
    reason: '你先完成了 3 单',
    you: { served: info.served, score: info.score },
    opponent: game.duel?.opponent || { name: '练习对手·阿铁', served: 0, score: 0 },
  });
}

function onDuelResult(msg) {
  setEmoteDock(false);

  // 观战者的结果播报：不参与胜负，只播放结局
  if (msg.spectated) {
    clearInterval(botTimer);
    currentMode = 'bot';
    showScreen('screen-result');
    const [a, b] = msg.players || [];
    $('#result-title').textContent = `🏆 ${msg.winner || '—'} 获胜`;
    $('#result-title').className = 'win';
    $('#result-sub').textContent = msg.reason === 'surrender' ? '对手认输，比赛提前结束' : '观战结束，这就是本场的最终比分';
    $('#result-versus').innerHTML = `
      <div class="side ${a?.name === msg.winner ? 'me' : ''}">
        <b>${escapeHtml(a?.name || '厨师')}</b>
        <em>${a?.score ?? 0}</em>
        <span>出餐 ${a?.served ?? 0} 单</span>
      </div>
      <div class="vs">VS</div>
      <div class="side ${b?.name === msg.winner ? 'me' : ''}">
        <b>${escapeHtml(b?.name || '厨师')}</b>
        <em>${b?.score ?? 0}</em>
        <span>出餐 ${b?.served ?? 0} 单</span>
      </div>`;
    $('#btn-again').hidden = true;
    $('#btn-result-menu').textContent = '回到菜单';
    audio.win();
    return;
  }

  clearInterval(botTimer);
  game.running = false;
  showScreen('screen-result');
  $('#btn-again').hidden = false;
  $('#btn-result-menu').textContent = '返回菜单';

  const you = msg.you || { served: 0, score: 0 };
  const opp = msg.opponent || { served: 0, score: 0 };
  const win = !!msg.youWon;

  $('#result-title').textContent = win ? '胜 利' : '惜 败';
  $('#result-title').className = win ? 'win' : 'lose';
  $('#result-sub').textContent = msg.reason === 'race'
    ? '你先完成了全部订单'
    : msg.reason === 'both_done'
      ? '双方都完成了，按总分判定'
      : msg.reason || '';

  $('#result-versus').innerHTML = `
    <div class="side me">
      <b>你</b>
      <em>${you.score}</em>
      <span>出餐 ${you.served} 单</span>
    </div>
    <div class="vs">VS</div>
    <div class="side">
      <b>${opp.name || '对手'}</b>
      <em>${opp.score}</em>
      <span>出餐 ${opp.served} 单</span>
    </div>`;

  win ? audio.win() : audio.lose();

  api.submitRun({
    player: store.name || '匿名厨师',
    mode: 'duel',
    score: you.score,
    money: game.money,
    orders: you.served,
    day: 1,
    bestCombo: game.bestCombo,
    accuracy: you.served ? you.score / you.served / 100 : 0,
    durationMs: Math.round(game.elapsed * 1000),
    upgrades: Object.entries(game.upgrades).filter(([, v]) => v).map(([k]) => k),
  }).catch(() => {});
}

/* ------------------------------------------------------------------ 排行榜 */

async function loadBoard() {
  const list = $('#board-list');
  const line = $('#season-line');
  list.innerHTML = '<li class="empty">加载中…</li>';

  const season = boardState.season;
  if (line) {
    line.innerHTML = season === 'all'
      ? '历史总榜：<b>所有赛季</b>的战绩合并排名'
      : `本赛季 <b>${seasonLabel(currentSeason())}</b> · 还剩 <b>${seasonDaysLeft()}</b> 天结算`;
  }

  try {
    const { rows } = await api.leaderboard(boardState.mode, 8, season);
    list.innerHTML = rows.length
      ? rows
        .map((r, i) => `
        <li class="${r.player === store.name ? 'me' : ''}">
          <span class="rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
          <span class="name">${escapeHtml(r.player)}<small>${
            r.season && season === 'all' ? `${seasonLabel(r.season)} · ` : ''
          }第 ${r.day} 天 · ${r.orders} 单${r.level ? ` · Lv.${r.level}` : ''}</small></span>
          <span class="score">${r.score}</span>
        </li>`)
        .join('')
      : `<li class="empty">${season === 'all' ? '还没有历史战绩' : '本赛季还没有战绩，去做第一个汉堡吧'}</li>`;
  } catch {
    list.innerHTML = '<li class="empty">排行榜加载失败（后端未启动？）</li>';
  }
}

/* ------------------------------------------------------------------ 观战 */

async function loadWatch() {
  const list = $('#watch-list');
  const line = $('#watch-line');
  list.innerHTML = '<li class="empty">正在查找…</li>';
  try {
    const data = await api.rooms();
    if (line) {
      line.innerHTML = data.rows?.length
        ? `正在进行 <b>${data.rows.length}</b> 场对战 · 点「观战」围观，不影响双方比赛`
        : '现在没有进行中的对战，先自己开一局练习赛试试';
    }
    renderWatchList(data.rows || []);
  } catch {
    if (line) line.textContent = '观战列表加载失败（后端未启动？）';
    list.innerHTML = '<li class="empty">连接不上服务器</li>';
  }
}

function renderWatchList(rows) {
  const list = $('#watch-list');
  if (!list) return;
  if (!rows.length) {
    list.innerHTML = '<li class="empty">现在没有人在对战，等等再来看看</li>';
    return;
  }
  list.innerHTML = rows
    .map((r) => {
      const [a, b] = r.players || [];
      const mm = Math.floor((r.elapsedMs || 0) / 60000);
      const ss = String(Math.floor(((r.elapsedMs || 0) % 60000) / 1000)).padStart(2, '0');
      return `<li>
        <span class="vs-line"><b>${escapeHtml(a?.name || '厨师')}</b> vs <b>${escapeHtml(
        b?.name || '厨师'
      )}</b><i>${mm}:${ss} · 目标 ${r.target} 单</i></span>
        <span class="mini-score">${a?.served ?? 0} : ${b?.served ?? 0}</span>
        <span class="eye">👁 ${r.spectators ?? 0}</span>
        <button class="btn btn--ghost" data-room="${escapeHtml(r.id)}" data-name="${escapeHtml(
        a?.name || ''
      )}">观战</button>
      </li>`;
    })
    .join('');

  $$('#watch-list [data-room]').forEach((btn) => {
    btn.addEventListener('click', () => startSpectate(btn.dataset.room));
  });
}

async function startSpectate(roomId) {
  if (!roomId) return;
  closeModals();
  try {
    await duel.connect(($('#player-name').value || '').trim() || store.name || randomName());
  } catch (err) {
    toast(`连不上对战服务器：${err.message}`);
    return;
  }
  currentMode = 'spectate';
  specState.room = roomId;
  specState.players = [];
  showScreen('screen-spectate');
  duel.spectate(roomId);
}

function stopSpectate() {
  if (duel.ws) duel.unspectate();
  currentMode = 'bot';
  setEmoteDock(false);
  showScreen('screen-menu');
  refreshMenuData();
}

function renderSpectate() {
  const roomEl = $('#spec-room');
  if (roomEl) roomEl.textContent = specState.room ? `· ${specState.room}` : '';
  const countEl = $('#spec-count');
  if (countEl) countEl.textContent = `${specState.spectators ?? 0} 人围观`;
  const arena = $('#spec-arena');
  if (!arena) return;
  const players = specState.players.length ? specState.players : [{ name: '厨师', served: 0, score: 0 }, { name: '厨师', served: 0, score: 0 }];
  const [a, b] = players;
  const lead = (a.score || 0) === (b.score || 0) ? -1 : (a.score || 0) > (b.score || 0) ? 0 : 1;
  const target = specState.target || 3;

  const side = (p, idx) => {
    const pips = Array.from({ length: target }, (_, i) =>
      `<i class="${i < (p.served || 0) ? 'on' : ''}"></i>`).join('');
    return `<div class="spec-side ${lead === idx ? 'lead' : ''}">
      <div class="who"><b>${escapeHtml(p.name || '厨师')}</b>${lead === idx ? '<em>领先</em>' : ''}</div>
      <div class="big">${p.score || 0}</div>
      <div class="pips">${pips}</div>
      <div class="sub"><span>出餐 ${p.served || 0}/${target}</span><span>${
        (p.served || 0) >= target ? '已完成' : '进行中'
      }</span></div>
    </div>`;
  };

  arena.innerHTML = `${side(a, 0)}<div class="spec-vs">VS</div>${side(b, 1)}`;
}

/* ------------------------------------------------------------------ 表情 */

function buildEmotePanel() {
  const panel = $('#emote-panel');
  const row = $('#spec-emotes');
  const buttons = EMOTES.map((e) => `<button data-e="${e}">${e}</button>`).join('');
  if (panel) panel.innerHTML = buttons;
  if (row) row.innerHTML = buttons;

  $$('#emote-panel [data-e], #spec-emotes [data-e]').forEach((btn) => {
    btn.addEventListener('click', () => {
      duel.emote(btn.dataset.e);
      pushEmote('你', btn.dataset.e);
      if (btn.closest('#emote-panel')) $('#emote-panel').hidden = true;
    });
  });
}

function setEmoteDock(on) {
  const dock = $('#emote-dock');
  if (!dock) return;
  dock.hidden = !on;
  if (!on) $('#emote-panel').hidden = true;
}

function pushEmote(from, emoji) {
  const feed = $('#emote-feed');
  if (!feed || !emoji) return;
  const el = document.createElement('div');
  el.className = 'emote-bubble';
  el.innerHTML = `<span>${emoji}</span><b>${escapeHtml(from)}</b>`;
  feed.appendChild(el);
  setTimeout(() => el.remove(), 2700);
  while (feed.children.length > 6) feed.firstElementChild.remove();
}

/* ------------------------------------------------------------------ 菜单数据 */

async function refreshMenuData() {
  try {
    const [{ rows }, statsData] = await Promise.all([api.leaderboard('solo', 5), api.stats()]);
    $('#board-preview').innerHTML = rows.length
      ? rows.map((r, i) => `
        <li class="${r.player === store.name ? 'me' : ''}">
          <span class="rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
          <span class="name">${escapeHtml(r.player)}<small>${r.orders} 单</small></span>
          <span class="score">${r.score}</span>
        </li>`).join('')
      : '<li class="empty">暂无记录</li>';

    $('#server-stats').innerHTML = `
      <div><b>${statsData.runs ?? 0}</b><span>总局数</span></div>
      <div><b>${statsData.players ?? 0}</b><span>玩家</span></div>
      <div><b>${statsData.burgers ?? 0}</b><span>汉堡</span></div>`;
  } catch {
    $('#board-preview').innerHTML = '<li class="empty">后端未连接</li>';
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

boot();

// 调试 / 自动化测试钩子
window.__burgeria = { game, duel, api, stage: () => stage };
