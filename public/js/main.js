/**
 * 入口：装配 WebGL 舞台 / 游戏逻辑 / 界面流程 / 联机
 */
import { LESSONS } from './guidance.js';
import { drawMiniBurger } from './art.js';
import { VoyageScreen } from './voyage.js';
import { RushScreen } from './rush.js';
import { ShaderStage } from './gl.js';
import { Game, VIEW } from './game.js';
import { Sfx } from './audio.js';
import { api, DuelClient, track } from './net.js';
import { makeOrderSeries, LAYERS, UNLOCK_ORDER, CUSTOMER_TYPES, mulberry32 } from './shared/recipes.js';
import {
  INGREDIENTS, DRINKS, DRINK_IDS, UPGRADES, ROLES, PLATFORMS, makeCandidate, dailyWages,
  cartTotal, rentOf, inventoryValue, stockOf, freshnessOf, starterStock,
} from './shared/business.js';
import { titleOf, xpNeed } from './shared/progress.js';
import { saveShift, restoreShift } from './shift.js';
import { portraitLayout } from './portrait.js';
import { currentSeason, seasonLabel, seasonDaysLeft } from './shared/season.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const stageEl = $('#stage');
const glCanvas = $('#gl');
const sceneCanvas = $('#scene');
const sceneCtx = sceneCanvas.getContext('2d', { alpha: true });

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
  onManage: () => openManage('stock'),
  onBankrupt: handleBankrupt,
});
const duel = new DuelClient();
const voyage = new VoyageScreen({
  audio,
  leave: () => {
    currentMode = 'solo';
    showScreen('screen-menu');
    $('#btn-voyage').focus({ preventScroll: true });
  },
});
const rush = new RushScreen({
  audio,
  leave: () => {
    currentMode = 'solo';
    showScreen('screen-menu');
    $('#btn-rush').focus({ preventScroll: true });
  },
});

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
let botSchedule = [];
let nextSaveAt = 12;
let matchOrders = null;

/** 排行榜筛选状态 */
const boardState = { mode: 'solo', season: 'current' };
/** 观战状态 */
const specState = { room: '', players: [], target: 3 };

const EMOTES = ['🔥', '👏', '😭', '🙌', '😤', '🍔'];

/* ------------------------------------------------------------------ 初始化 */

function initStage() {
  if (stage !== undefined) return;
  try {
    stage = new ShaderStage(glCanvas);
  } catch (err) {
    // 环境不支持 WebGL2（老浏览器 / 无 GPU 的服务器）时降级：
    // 着色器背景不画，但 2D 画面和整套玩法照常，别让整站打不开
    stage = null;
    document.body.classList.add('no-gl');
    console.warn('WebGL2 不可用，已降级为无着色器渲染：', err.message);
  }

  if (!stage) {
    // Leave the input canvas in place and put the rendered scene directly behind it.
    glCanvas.before(sceneCanvas);
    sceneCanvas.className = 'fallback-scene';
  }
  resize();
}

function syncSound() {
  const btn = $('#btn-audio');
  btn.setAttribute('aria-pressed', String(audio.enabled));
  btn.title = audio.enabled ? '关闭音效' : '开启音效';
  btn.querySelector('use').setAttribute('href', audio.enabled ? '/art/icons.svg#sound' : '/art/icons.svg#mute');
  localStorage.setItem('burgeria.sound', audio.enabled ? 'on' : 'off');
}

function boot() {
  // 画布也要用到 Baloo 2，先主动触发字体加载
  if (document.fonts?.load) {
    document.fonts.load('700 16px "Baloo 2"');
    document.fonts.load('800 16px "Baloo 2"');
  }

  $('#player-name').value = store.name || randomName();
  game.quality = localStorage.getItem('burgeria.quality') === 'low' ? 0.5 : 1;
  bindUI();
  resize();
  window.addEventListener('resize', resize);
  audio.setEnabled(localStorage.getItem('burgeria.sound') !== 'off');
  syncSound();

  requestAnimationFrame(frame);
  setTimeout(() => $('#boot').classList.add('is-hidden'), 320);

  track('boot', store.name || '匿名厨师');
  refreshMenuData();
  syncMenuButtons();
  $('#player-name').addEventListener('change', (ev) => {
    store.name = ev.target.value.trim().slice(0, 12);
  });
}

function randomName() {
  const pool = ['铁板小王', '洋葱骑士', '芝士狂热', '双层堡主', '番茄诗人', '烤肉师傅'];
  return pool[Math.floor(Math.random() * pool.length)];
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const phone = portraitLayout(w,h);
  if (!!game.phone !== !!phone) {
    $('#toast')?.classList.remove('is-on');
    game.pointerCancel();
    game.hits = [];
  }
  game.phone = phone;
  const {W,H} = phone || VIEW;
  const s = Math.min(w/W, h/H);
  stageEl.style.setProperty('--stage-scale', String(s));
  stageEl.style.setProperty('--play-w', W*s+'px');
  stageEl.style.setProperty('--play-h', H*s+'px');
  document.body.classList.toggle('is-portrait', !!phone);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.max(2, Math.round(W*s*dpr));
  const ch = Math.max(2, Math.round(H*s*dpr));
  if (stage) stage.resize(cw, ch);
  sceneCanvas.width = cw;
  sceneCanvas.height = ch;
  sceneCtx.setTransform(cw / W, 0, 0, ch / H, 0, 0);
}

/* ------------------------------------------------------------------ 主循环 */

function frame(now) {
  const elapsed = Math.max(0, (now - lastFrame) / 1000);
  lastFrame = now;
  // The cover is animated in CSS. Avoid uploading an empty scene or running the GPU post-processing passes.
  if (!game.running) {
    requestAnimationFrame(frame);
    return;
  }
  initStage();
  const dt = Math.min(0.1, elapsed);
  watchPerf(elapsed);

  game.update(dt);
  if (currentMode==='solo' && game.running && game.elapsed >= nextSaveAt) persistSnapshot(game.day);
  if (currentMode==='bot' && game.running && !game.paused) updateBot();
  if (stage && stage.quality !== game.quality) {
    stage.quality = game.quality;
    localStorage.setItem('burgeria.quality', game.quality > 0.5 ? 'high' : 'low');
  }
  if (!game.running) {
    requestAnimationFrame(frame);
    return;
  }
  game.render(sceneCtx);

  const pl = { x: 346, y: 108, w: 540, h: 214 };
  if (!stage) {
    requestAnimationFrame(frame);
    return;
  }
  stage.render(sceneCanvas, {
    time: game.time,
    heat: !game.phone && game.view === 'kitchen' && !game.paused ? Math.max(0, game.fx.heat - 0.25) : 0,
    heatRect: [pl.x / VIEW.W, 1 - (pl.y + pl.h) / VIEW.H, pl.w / VIEW.W, pl.h / VIEW.H],
    fever: game.paused ? 0 : Math.min(1,game.flame.left*2),
    chroma: game.fx.chroma,
    shake: game.fx.shake,
    flash: game.fx.flash,
    flashColor: game.fx.flashColor,
    bloom: game.quality > 0.5 ? 0.065 : 0,
    grain: 0.002,
    vignette: 0.06,
  });

  requestAnimationFrame(frame);
}

/** 3D 场景吃显卡：连续掉帧就自动切回 Canvas2D（可用 ?gpu=1 强制保留） */
function watchPerf(dt) {
  if (downgraded || perf.forced || !game.running || game.paused) return;
  if (game.phone || !game.use3d || !game.scene3d || dt <= 0) return;
  const fps = 1 / dt;
  perf.ema = perf.ema * 0.92 + fps * 0.08;
  perf.warmup -= dt;
  if (perf.warmup > 0) return;
  if (perf.ema < 24 && game.scene3d.hd) {
    game.scene3d.lite = true;
    perf.ema = 40;
    perf.warmup = 4;
    toast('已降低三维分辨率并关闭实时阴影');
  } else if (perf.ema < 17) {
    downgraded = true;
    game.use3d = false;
    localStorage.setItem('burgeria.3d', 'off');
    toast('这台设备跑 3D 有点吃力，已切回手绘模式（右上角可再切回来）');
  }
}

/* ------------------------------------------------------------------ 输入 */

function toLogical(ev) {
  const r = glCanvas.getBoundingClientRect();
  const {W,H} = game.phone || VIEW;
  return {
    x: ((ev.clientX - r.left) / r.width) * W,
    y: ((ev.clientY - r.top) / r.height) * H,
  };
}

glCanvas.addEventListener('pointermove', (ev) => {
  if (!ev.isPrimary) return;
  const p = toLogical(ev);
  game.pointerMove(p.x, p.y);
});

// Game controls act on pointerdown. Suppress the compatibility click after a
// touch so it cannot activate a newly opened dialog or the menu underneath it.
glCanvas.addEventListener('touchstart',ev=>ev.preventDefault(),{passive:false});
glCanvas.addEventListener('pointerdown', (ev) => {
  if (!ev.isPrimary || ev.button!==0) return;
  ev.preventDefault();
  glCanvas.setPointerCapture(ev.pointerId);
  audio.unlock();
  const p = toLogical(ev);
  game.pointerMove(p.x, p.y);
  game.pointerDown(p.x, p.y);
});

// 拖拽配料要能「松手落位」：抬起事件挂在 window 上，
// 鼠标拖到画布外再松手也不会卡住一只「拿在手里」的配料
const endPointer = (ev) => {
  if (!ev.isPrimary || (!game.drag && !game.press && !game.turning)) return;
  const {W,H} = game.phone || VIEW;
  const p = toLogical(ev);
  game.pointerUp(
    Math.max(0, Math.min(W, p.x)),
    Math.max(0, Math.min(H, p.y))
  );
};
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', () => {
  game.pointerCancel();
});
glCanvas.addEventListener('pointerleave', (ev) => {
  // 离开画布时如果还按着，不算取消：鼠标可能在画布外松手
  if (ev.buttons === 0 && (game.drag || game.turning || game.press?.source === 'pointer')) game.pointerCancel();
});

window.addEventListener('keyup', ev => game.endPress(ev.code));
window.addEventListener('blur', () => game.pointerCancel());

window.addEventListener('keydown', (ev) => {
  if (voyage.key(ev) || rush.key(ev)) return;
  if (game.running && ev.repeat) return;
  // 模态层开着时 Esc 只关模态：不然会把底下的游戏悄悄解冻（经营面板是暂停态的）
  const modalOpen = $$('.modal.is-active').length > 0;
  if (ev.key === 'Escape' && modalOpen) {
    closeModals();
    ev.preventDefault();
    return;
  }
  if (ev.target instanceof Element && ev.target.closest('input, textarea, select, [contenteditable="true"]')) return;
  const manageOpen = $('#modal-manage')?.classList.contains('is-active');
  if (modalOpen && !(manageOpen && (ev.key === 'm' || ev.key === 'M'))) return;

  audio.unlock();
  if (game.key(ev.code, ev.key)) ev.preventDefault();
  else if ((ev.key === 'm' || ev.key === 'M') && game.running) {
    // M 开/关经营面板；面板已开着时也能用它收起，和其它模态层不打架
    const manageOpen = $('#modal-manage').classList.contains('is-active');
    if (manageOpen || (!game.paused && !$$('.modal.is-active').length)) {
      game.toggleManage();
      ev.preventDefault();
    }
  }
});

function saveCurrentShift() {
  if (currentMode!=='solo' || game.mode!=='solo' || game.bankrupt) return;
  if (game.running) persistSnapshot(game.day);
  else if (game.dayOver && $('#screen-dayend').classList.contains('is-active')) persistSnapshot(game.day+1);
}

window.addEventListener('pagehide',saveCurrentShift);
// 切到后台自动暂停，回来不会因为客人生气而掉声望
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveCurrentShift();
  if (document.hidden && game.running && !game.paused) {
    game.pointerCancel();
    game.paused = true;
    game.audio.setSizzle(0);
  }
});

/* ------------------------------------------------------------------ 界面 */

function showScreen(id) {
  $('#toast').classList.remove('is-on');
  $$('.screen').forEach((el) => el.classList.toggle('is-active', el.id === id));
  document.body.classList.toggle('cover', ['screen-menu','screen-rush','screen-practiced','screen-voyage','screen-lobby'].includes(id));
  if (id === 'screen-menu') {
    syncMenuButtons();
    syncSound();
  }
  if (id) audio.setSizzle(0);
}

function openModal(id) {
  $('#toast').classList.remove('is-on');
  $('#' + id).classList.add('is-active');
}

function closeModals() {
  const hadManage = $('#modal-manage')?.classList.contains('is-active');
  $$('.modal').forEach((el) => el.classList.remove('is-active'));
  if (hadManage) resumeFromManage();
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
    if (sv?.day && !window.confirm(`重新开业会让第 ${sv.day} 天的进度清零，确定吗？`)) return;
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
  $('#btn-practice').addEventListener('click', selectLesson);
  $('#practice-home').addEventListener('click', () => showScreen('screen-menu'));
  $('#practice-again').addEventListener('click', () => startPractice(game.lesson));
  $('#practice-next').addEventListener('click', () => {
    if (game.lesson + 1 < LESSONS.length) startPractice(game.lesson + 1);
    else {
      showScreen('screen-menu');
      selectLesson();
    }
  });
  $('#btn-voyage').addEventListener('click', () => {
    audio.unlock();
    store.name = $('#player-name').value.trim() || randomName();
    currentMode = 'voyage';
    showScreen('screen-voyage');
    voyage.open(store.name);
  });
  $('#btn-rush').addEventListener('click', () => {
    audio.unlock();
    store.name = $('#player-name').value.trim() || randomName();
    currentMode = 'rush';
    showScreen('screen-rush');
    rush.open(store.name);
  });
  $('#btn-duel').addEventListener('click', () => startDuelMatch(false));
  $('#btn-friends').addEventListener('click', () => startDuelMatch(true));
  $('#btn-switch-lobby').addEventListener('click', () => {
    duel.cancel();
    startDuelMatch(!friendLobby);
  });
  $('#friend-code').addEventListener('input', e=>{
    e.target.value=e.target.value.replace(/[^0-9]/g,'').slice(0,6);
    $('#friend-msg').textContent='';
  });
  $('#friend-form').addEventListener('submit', e=>{
    e.preventDefault();
    sendInvite($('#friend-code').value);
  });
  $('#friend-host').addEventListener('click', ()=>sendInvite(''));
  $('#friend-reset').addEventListener('click', ()=>{
    duel.cancel();
    showFriendForm();
  });
  $('#btn-board').addEventListener('click', () => {
    refreshMenuData();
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
    syncSound();
  });

  $$('[data-close]').forEach((btn) => btn.addEventListener('click', closeModals));
  $$('.modal').forEach((m) => m.addEventListener('click', (ev) => {
    if (ev.target === m) closeModals();
  }));
  bindManageUI();
  $('#btn-dayend-manage')?.addEventListener('click', () => openManage('stock'));

  $('#board-tabs').addEventListener('click', (ev) => {
    const tab = ev.target.closest('.tab');
    if (!tab) return;
    $$('#board-tabs .tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    boardState.mode = tab.dataset.mode;
    $('#season-tabs').hidden = boardState.mode === 'rush';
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
    lobbyGeneration++;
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

  // 倒闭页：换一家重开（等级保留），或者回菜单冷静一下
  $('#btn-reborn').addEventListener('click', () => startSoloRun());
  $('#btn-bankrupt-menu').addEventListener('click', () => {
    showScreen('screen-menu');
    syncMenuButtons();
    refreshMenuData();
  });

  $('#btn-again').addEventListener('click', () => {
    showScreen(null);
    if (currentMode === 'bot') startBotDuel();
    else startDuelMatch(privateGame);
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
  duel.on('invite_ready', m=>{
    if(!friendLobby||!inLobby()) return;
    $('#friend-form').hidden=true;
    $('#friend-wait').hidden=false;
    $('#friend-number').textContent=m.code;
    $('#friend-msg').textContent='等待好友加入 · 房间码 '+Math.round(m.ttlMs/60000)+' 分钟内有效';
  });
  duel.on('invite_error', m=>showFriendForm(m.msg));
  duel.on('invite_expired', ()=>showFriendForm('房间码已过期，可以重新开房。'));
  duel.on('queued', (m) => {
    if(!inLobby() || friendLobby) return;
    $('#lobby-online').textContent = m.online ?? 0;
    syncLobbyNet('live', '匹配中…');
    setTimeout(() => {
      if (duel.status === 'queued') $('#btn-bot').hidden = false;
    }, 6000);
  });
  duel.on('matched', (msg) => {
    if(!inLobby()) { duel.send({t:'leave'}); return; }
    lobbyGeneration++;
    privateGame=!!msg.privateMatch;
    $('#btn-bot').hidden = true;
    matchOrders = msg.orders;
    currentMode = 'duel';
    showScreen(null);
    audio.start();
    setEmoteDock(true);
    game.startDuel({ orders: msg.orders, target: msg.target, opponent: msg.opponent });
    game.room = msg.room || '';
    track('start', store.name || '匿名厨师', { day: 1, value: 1 });
    toast(`对手：${msg.opponent?.name || '厨师'} · 先出餐 ${msg.target} 单者胜`);
  });
  duel.on('opp', (m) => {
    if (!game.duel || (m.room && game.room!==m.room)) return;
    game.duel.opponent.served = m.served;
    game.duel.opponent.score = m.score;
    if (m.lastScore) game.duel.opponentLastScore = m.lastScore;
  });
  // 服务端每秒一份权威快照：漏掉 opp 也能在一个 tick 内对齐
  duel.on('tick', (m) => {
    game.latency = duel.latency;
    if (!game.duel || game.room!==m.room || m.you == null) return;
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
    if (!m.room) return;
    privateGame=!!m.privateMatch;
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
    game.startDuel({ orders, target: m.target, opponent: rival || { name: '对手' } });
    game.room = m.room;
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
    if(inLobby() && friendLobby) showFriendForm('连接已恢复，请重新创建或加入房间。');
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
    if(inLobby()&&friendLobby) showFriendForm('连接已断开，正在重连…');
    if (currentMode === 'duel') {
      toast('与服务器断开连接');
      syncLobbyNet('wait', '连接断开');
    }
  });
}

/* ------------------------------------------------------------------ 单机流程 */

function selectLesson() {
  audio.unlock();
  const list = $('#lesson-list');
  list.replaceChildren();
  LESSONS.forEach((lesson, i) => {
    const best = Number(localStorage.getItem('burgeria.lesson.' + i)) || 0;
    const btn = document.createElement('button');
    btn.className = 'lesson-select';
    btn.dataset.lesson = i;
    btn.innerHTML = `<canvas width="190" height="164" aria-hidden="true"></canvas>
      <span><small>第 ${i+1} 课 · ${lesson.skill}</small><b>${lesson.title}</b><span>${lesson.detail}</span></span>
      <em>${best ? best + ' 分' : '开始'} ›</em>`;
    const ctx = btn.querySelector('canvas').getContext('2d');
    drawMiniBurger(ctx, ['bun_bottom', ...lesson.layers, 'bun_top'], 95, 146, 150, 17);
    btn.addEventListener('click', () => startPractice(i));
    list.append(btn);
  });
  openModal('modal-practice');
}

function startPractice(index) {
  closeModals();
  audio.unlock();
  audio.start();
  currentMode = 'practice';
  setEmoteDock(false);
  showScreen(null);
  game.startPractice(index);
}

function finishPractice(summary) {
  const i = game.lesson;
  const lesson = LESSONS[i];
  const stats = summary.breakdown;
  const key = 'burgeria.lesson.' + i;
  const previous = Number(localStorage.getItem(key)) || 0;
  const score = summary.score;
  localStorage.setItem(key, String(Math.max(score, previous)));
  currentMode = 'solo';
  showScreen('screen-practiced');
  $('#practice-score').textContent = score + ' 分' + (score > previous && previous ? ' · 新纪录' : '');
  $('#practice-title').textContent = lesson.title + ' · 练习完成';
  const parts = [
    ['叠料',stats.burger,'落在中间，酱汁从左抹到右。'],
    ['肉饼',stats.patty,'两面都要等到绿色区再点。'],
  ];
  if (lesson.fries) parts.push(['薯条',stats.fries,'在金黄提示亮起时点炸篮起锅。']);
  if (lesson.drink) parts.push(['饮料',stats.drink,'最后再接饮料，接好就出餐。']);
  $('#practice-stats').innerHTML = parts.map(([name,value]) =>
    `<div><b>${value}</b>${name}</div>`).join('');
  const worst = parts.sort((a,b)=>a[1]-b[1])[0];
  $('#practice-feedback').textContent = worst[1] < 96 ? '米酥提醒你，' + worst[2] : '火候和叠料都很稳！';
  $('#practice-next').textContent = i + 1 < LESSONS.length ? '下一课' : '选择其他练习';
  $('#practice-next').focus({preventScroll:true});
  audio.win();
}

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
  showScreen(null);
  game.startSolo({
    day: 1, money: 120, rep: 72, upgrades: {}, decor: {}, level, xp,
    inv: starterStock(1), staff: [], hype: 0,
  });
  persistSnapshot(1);
  track('start', store.name || '匿名厨师', { day: 1 });
  if (level > 1) toast(`重新营业 · 沿用 Lv.${level} 的招牌`);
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
    inv: sv.inv || null,
    staff: sv.staff || [],
    hype: sv.hype ?? 0,
  });
  const restored = restoreShift(game,sv.shift);
  nextSaveAt = game.elapsed+12;
  track('start', store.name || '匿名厨师', { day: game.day });
  if (restored) toast('已恢复第 '+game.day+' 天的订单和火候，轻点继续');
  else if (sv.staff?.length) toast(`继续第 ${game.day} 天 · ${sv.staff.length} 位员工在岗`);
  else toast(`继续第 ${game.day} 天 · Lv.${game.level} ${game.title}`);
}

/** 把下一家店的状态写进本地存档（关掉浏览器也还在） */
function persistSnapshot(day, state = game) {
  if (state.mode!=='solo' || state.bankrupt) return;
  nextSaveAt = state.elapsed+12;
  const snapshot = {
    day,
    money: state.money,
    rep: state.rep,
    upgrades: state.upgrades,
    decor: state.decor,
    level: state.level,
    xp: state.xp,
    // 经营层：库存按批次存，员工整份存，重开浏览器还能接着管
    inv: state.inv,
    staff: state.staff,
    hype: state.hype,
    shift: day===state.day ? saveShift(state) : undefined,
  };
  try {
    store.save = snapshot;
    return true;
  } catch {
    toast('浏览器无法保存进度，请检查可用存储空间');
    return false;
  }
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

  if (sv?.day) {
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
  // 埋点：活到第几天、这一天的净额 —— 有了这两条，才能算「第几天流失」
  track('day', store.name || '匿名厨师', { day: summary.day, value: Math.round(summary.net ?? 0) });
  showScreen('screen-dayend');
  $('#dayend-title').textContent = `第 ${summary.day} 天 · 打烊`;

  const b = summary.breakdown || {};
  const items = [
    ['出餐', summary.served+' 单'],
    ['平均分', Math.round(summary.accuracy*1000)/10],
    ['连击', '×'+summary.bestCombo],
    ['肉饼', b.patty ?? 0],
    ['薯条', b.fries ?? '—'],
    ['饮料', b.drink ?? '—'],
  ];
  const gold = summary.served && summary.freshCount===summary.served && !summary.lost;
  const stamp = $('#shift-stamp');
  stamp.textContent = gold ? '全单趁热' : summary.lost ? '流失 '+summary.lost+' 单' : '全部送达';
  stamp.classList.toggle('is-warm', !!gold);
  $('#dayend-skills').textContent = '趁热 '+summary.freshCount+' 单  +¥'+summary.freshMoney+
    '　·　金牌 '+summary.goldTickets+' 单  +¥'+summary.goldBonus+'　·　点火 '+summary.fireUps+' 次';
  const tip = summary.lost ? '客人等太久了。先做快到期的小票，第二个烤位可以同时开火。'
    : b.patty<91 ? '留意肉饼火候。第一面进绿区就松手，第二面熟了直接拖到汉堡。'
    : b.fries!=null && b.fries<95 ? '薯条下锅后再开始煎肉。看到炸篮变成金黄色，记得先捞起来。'
    : b.drink!=null && b.drink<98 ? '饮料装满后会溢出来。等肉饼翻面后再接，留出出餐时间。'
    : summary.freshCount<summary.served ? '肉饼还在煎时先把冷配料铺好。热食一起起锅，能拿到更多小费。'
    : summary.fireUps===0 ? '试试攒满火力后按 F，多张小票一起做，火力全开时热度和耐心都不掉。'
    : '下一天可以试着双线备餐。把肉饼拖给另一张小票，手头这份汉堡会留在原位。';
  $('#shift-advice').textContent = tip;
  $('#screen-dayend .dayend').scrollTop = 0;
  $('#dayend-stats').innerHTML = items
    .map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`)
    .join('');

  // ---- 今日目标：逐条打勾/打叉，而不是只给一句「完成 1/2」----
  renderGoalPanel($('#dayend-goals'), summary.goals, summary.goalPayout);

  // ---- 当日盈亏：营业收入 -（采购 + 人工 + 房租 + 加急 + 招聘费）----
  const fin = summary.finance || {};
  const finEl = $('#dayend-finance');
  if (finEl) {
    const rows = [
      ['营业收入', fin.revenue || 0, 'in'],
      ['目标奖金', fin.bonus || 0, 'in'],
      ['食材采购', -(fin.purchases || 0), 'out'],
      ['人工工资', -(fin.wages || 0), 'out'],
      ['房租', -(fin.rent || 0), 'out'],
      ['加急调货', -(fin.emergency || 0), 'out'],
      ['招聘服务费', -(fin.hiring || 0), 'out'],
      ['过期报废', -(fin.waste || 0), 'note'],
    ].filter(([, v]) => v !== 0);
    const net = fin.net || 0;
    const inf = (summary.influencer || [])[0];
    finEl.innerHTML = `
      <div class="finance__rows">
        ${rows.map(([k, v, kind]) => `<span class="finance__row finance__row--${kind}">
          <em>${k}</em><b>${v > 0 ? `+¥${v}` : `-¥${-v}`}</b></span>`).join('')}
      </div>
      <div class="finance__net ${net >= 0 ? 'is-good' : 'is-bad'}">
        <em>今日净额</em><b>${net >= 0 ? '+' : '-'}¥${Math.abs(net)}</b>
        <span>打烊时 ${cashText(summary.money)}</span>
      </div>
      ${inf ? `<p class="finance__inf ${inf.verdict === 'bad' || inf.verdict === 'walkout' ? 'is-bad' : 'is-good'}">
        📹 ${inf.text}</p>` : ''}`;
  }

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

/**
 * 今日目标面板：结算页与倒闭页共用同一份渲染。
 * 逐条打勾，不笼统地说「完成 1/2」——玩家要看到自己栽在哪一条上。
 */
function renderGoalPanel(el, goals = [], payout = null) {
  if (!el) return;
  if (!goals?.length) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;
  const hit = goals.filter((g) => g.done).length;
  const repText = payout ? (payout.rep >= 0 ? `声望 +${payout.rep}` : `声望 ${payout.rep}`) : '';
  // 左边已经写了「2/2」，右边只报奖励，不再重复一句「今日目标全达成」
  const rewardText = payout
    ? [payout.allDone ? '全达成' : '', payout.cash ? `+¥${payout.cash}` : '', repText]
      .filter(Boolean).join(' · ')
    : '';
  const tone = payout?.allDone ? 'is-good' : hit ? 'is-warn' : 'is-bad';
  el.classList.toggle('is-all', !!payout?.allDone);
  el.innerHTML = `
    <div class="goals__head">
      <span>今日目标 <b>${hit}/${goals.length}</b></span>
      <em class="${tone}">${rewardText}</em>
    </div>
    <ul class="goals__list">
      ${goals.map((g) => `
        <li class="goals__row ${g.done ? 'is-done' : 'is-miss'}">
          <i>${g.done ? '✓' : '✗'}</i>
          <span>${g.icon || ''} ${g.name}</span>
          <em>${g.text || ''}</em>
          <b>${g.done ? '达成' : '未达成'}</b>
        </li>`).join('')}
    </ul>`;
}

/** 金额文案：负数写成 -¥14 而不是 ¥-14 */
function cashText(v) {
  const n = Math.round((Number(v) || 0)*10)/10;
  return n < 0 ? `-¥${Math.abs(n)}` : `¥${n}`;
}

/** 收支表：结算页与倒闭页共用 */
function financeHtml(fin = {}) {
  const rows = [
    ['营业收入', fin.revenue || 0, 'in'],
    ['目标奖金', fin.bonus || 0, 'in'],
    ['食材采购', -(fin.purchases || 0), 'out'],
    ['人工工资', -(fin.wages || 0), 'out'],
    ['房租', -(fin.rent || 0), 'out'],
    ['加急调货', -(fin.emergency || 0), 'out'],
    ['招聘服务费', -(fin.hiring || 0), 'out'],
    ['过期报废', -(fin.waste || 0), 'note'],
  ].filter(([, v]) => v !== 0);
  const net = fin.net || 0;
  return `
    <div class="finance__rows">
      ${rows.map(([k, v, kind]) => `<span class="finance__row finance__row--${kind}">
        <em>${k}</em><b>${v > 0 ? `+¥${v}` : `-¥${-v}`}</b></span>`).join('')}
    </div>
    <div class="finance__net ${net >= 0 ? 'is-good' : 'is-bad'}">
      <em>今日净额</em><b>${net >= 0 ? '+' : '-'}¥${Math.abs(net)}</b>
    </div>`;
}

/**
 * 真倒闭：现金付不出房租工资，或者声望归零。
 * 和「打烊」是两件事——这里没有「继续营业」，只有重开一家。
 */
function handleBankrupt(summary) {
  // 埋点：倒闭是「没钱」还是「口碑塌」，这两种要分开统计
  track('bankrupt', store.name || '匿名厨师', { day: summary.day, value: Math.round(summary.money ?? 0) });
  game.running = false;
  showScreen('screen-bankrupt');
  audio.lose();

  const bk = summary.bankrupt || {};
  $('#bankrupt-title').textContent = bk.title || '经营结束';
  $('#bankrupt-detail').textContent = bk.detail || '';

  const items = [
    ['撑了', `${summary.day} 天`],
    ['出餐', `${summary.served} 单`],
    ['平均分', `${Math.round((summary.accuracy || 0) * 100)}`],
    ['最高连击', `x${summary.bestCombo}`],
    ['最终声望', `${summary.rep}`],
    ['账上', cashText(summary.money)],
  ];
  $('#bankrupt-stats').innerHTML = items
    .map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`)
    .join('');

  $('#bankrupt-finance').innerHTML = financeHtml(summary.finance);
  renderGoalPanel($('#bankrupt-goals'), summary.goals, summary.goalPayout);

  // 最远撑到第几天：店铺没了，这个记录留着
  const bestDay = Math.max(summary.day, Number(localStorage.getItem('burgeria.bestDay') || 0));
  localStorage.setItem('burgeria.bestDay', String(bestDay));

  // 店铺清盘，但人还在：等级与经验跟着你去下一家店
  store.save = null;
  store.save = { level: summary.level, xp: summary.xp };
  $('#bankrupt-note').textContent =
    `最远撑到第 ${bestDay} 天 · Lv.${summary.level} ${summary.title} 的手艺留下来了，下一家店还认你这个人。`;

  syncMenuButtons();
  refreshMenuData();
}

function renderUpgrades() {
  $('#upgrade-budget').textContent = '可用 ' + cashText(game.money);
  $('#upgrade-list').innerHTML = UPGRADES.map((u) => {
    const owned = !!game.upgrades[u.id];
    const poor = game.money < u.price;
    const price = owned ? '已购入' : '¥'+u.price;
    const balance = owned ? '生效中' : poor ? '还差 '+cashText(u.price-game.money) : '购买后 '+cashText(game.money-u.price);
    return `<button class="upgrade ${owned ? 'is-owned' : poor ? 'is-poor' : ''}"
      data-up="${u.id}" ${owned?'disabled':''}>
      <svg viewBox="0 0 80 80" aria-hidden="true"><use href="/art/tools.svg#${u.id}"/></svg>
      <span><b>${u.name}</b><small>${u.desc}</small></span>
      <span><em>${price}</em><small>${balance}</small></span>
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
      saveCurrentShift();
      audio.money();
      renderUpgrades();
      toast(`${u.name} 已购入`);
    });
  });
}

/* ------------------------------------------------------------------ 店铺经营 */

/**
 * 经营面板：食材采购（带保质期）/ 多平台招聘 / 今日账本。
 * 数据全部读写 game 上的 inv / staff / spent，关掉面板即恢复游戏。
 */
const manage = { tab: 'stock', cart: {}, candidate: null, platform: 'app', role: 'chef', pausedBy: false, lastTab: null };

function openManage(tab = null) {
  if (tab) manage.tab = tab;
  // 已经开着就只切页签，别把暂停状态再翻转一次（否则关掉后游戏仍停着）
  const already = $('#modal-manage').classList.contains('is-active');
  if (!already) {
    manage.pausedBy = game.running && !game.paused;
    if (game.running) {
      game.pointerCancel();
      game.paused = true;
      audio.setSizzle(0);
    }
  }
  openModal('modal-manage');
  $$('#manage-tabs .tab').forEach((t) => t.classList.toggle('is-active', t.dataset.tab === manage.tab));
  renderManage();
}

function resumeFromManage() {
  if (game.dayOver && $('#screen-dayend').classList.contains('is-active')) renderUpgrades();
  if (manage.pausedBy && game.running) game.paused = false;
  manage.pausedBy = false;
}

function money(n) {
  return cashText(n);
}

/** 单价这种小数字别四舍五入成 ¥1 */
function price(n) {
  const v = Math.round(n * 10) / 10;
  return `¥${Number.isInteger(v) ? v : v.toFixed(1)}`;
}

function renderManage() {
  if (!$('#modal-manage').classList.contains('is-active')) return;
  $('#manage-money').textContent = money(game.money);
  $('#manage-day').textContent = `第 ${game.day} 天`;
  const wage = dailyWages(game.staff);
  $('#manage-staffline').textContent = `员工 ${game.staff.length} 人 · 日薪 ${money(wage)}`;
  const body = $('#manage-body');
  // 整块重渲染会把 .manage__scroll 一起换掉，滚动位置跟着归零。
  // 采购表有 18 行，滑到中间点一下就被弹回顶部很难用 —— 记住位置再还回去。
  // 切页签例外：换了一页内容，停在上一页的偏移量没有意义，回到顶部。
  const prev = body.querySelector('.manage__scroll');
  const prevTop = prev ? prev.scrollTop : 0;
  const sameTab = manage.lastTab === manage.tab;
  if (manage.tab === 'stock') body.innerHTML = stockTabHtml();
  else if (manage.tab === 'staff') body.innerHTML = staffTabHtml();
  else body.innerHTML = financeTabHtml();
  const next = body.querySelector('.manage__scroll');
  if (next) next.scrollTop = sameTab ? prevTop : 0;
  manage.lastTab = manage.tab;
  $('#manage-note').textContent = manageNote();
}

/** 加购/减购只改这一行和底部合计，不重建表格（重建必然丢滚动位置） */
function syncStockRow(id) {
  const body = $('#manage-body');
  const row = body.querySelector(`tr[data-row="${id}"]`);
  if (!row) return;
  const it = INGREDIENTS[id];
  const cart = manage.cart[id] || 0;
  const qty = row.querySelector('[data-qty]');
  if (qty) qty.textContent = String(cart);
  const dec = row.querySelector('[data-dec]');
  if (dec) dec.disabled = cart <= 0;
  const sub = row.querySelector('[data-sub]');
  if (sub) sub.textContent = cart ? price(cart * it.price) : '—';

  const total = cartTotal(manage.cart);
  const sum = body.querySelector('.manage__cart b');
  if (sum) sum.textContent = money(total);
  const buy = body.querySelector('#btn-buy');
  if (buy) buy.disabled = total <= 0;
}

function manageNote() {
  if (manage.tab === 'stock') {
    return '保质期从进货当天算起，打烊后每批 -1 天，归零就报废。';
  }
  if (manage.tab === 'staff') {
    return '同岗位只取最强的那个生效；工资是按天叠加的，人多了要算清楚。';
  }
  return '采购当场付钱，房租和工资在打烊时结算。';
}

/** 采购行：按「包」加减，避免一次点几十下 */
function stockTabHtml() {
  const order = ['bun', 'patty', 'potato', 'cheese', 'lettuce', 'tomato', 'onion', 'pickle',
    'bacon', 'sauce', 'mushroom', 'jalapeno', 'pineapple', 'egg', 'truffle',
    ...DRINK_IDS];
  const rows = order.filter((id) => INGREDIENTS[id]).map((id) => {
    const it = INGREDIENTS[id];
    const have = stockOf(game.inv, id);
    const fresh = freshnessOf(game.inv, id);
    const cart = manage.cart[id] || 0;
    const freshTxt = fresh === null ? '—' : `${fresh} 天`;
    const freshCls = fresh === null ? '' : fresh <= 1 ? 'is-low' : fresh <= 3 ? 'is-warm' : '';
    return `<tr data-row="${id}">
      <td><b>${it.name}</b><small>${it.cat}</small></td>
      <td class="num ${have <= 0 ? 'is-low' : ''}">${have}</td>
      <td class="num ${freshCls}">${freshTxt}</td>
      <td class="num">${price(it.price)}</td>
      <td class="step">
        <button aria-label="减少${it.name}" data-dec="${id}" ${cart ? '' : 'disabled'}>−</button>
        <span data-qty>${cart}</span>
        <button aria-label="增加${it.name}" data-inc="${id}">＋</button>
      </td>
      <td class="num" data-sub>${cart ? price(cart * it.price) : '—'}</td>
    </tr>`;
  }).join('');
  const total = cartTotal(manage.cart);
  return `
    <div class="manage__scroll">
      <table class="manage__table">
        <thead><tr><th>食材</th><th>库存</th><th>最早到期</th><th>单价</th><th>本次订货</th><th>小计</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="manage__cart">
      <span>订货合计 <b>${money(total)}</b></span>
      <button class="btn btn--primary" id="btn-buy" ${total > 0 ? '' : 'disabled'}>下单采购</button>
    </div>`;
}

function staffTabHtml() {
  const crew = game.staff.length
    ? game.staff.map((e) => `
      <li class="hire">
        <span class="hire__tag">${ROLES[e.role]?.emoji || ''}</span>
        <div class="hire__main">
          <b>${e.name} <small>${e.tierName} ${ROLES[e.role]?.name || ''}</small></b>
          <span class="hire__stats">
            速度 ${e.stats?.speed ?? 0} · 手艺 ${e.stats?.craft ?? 0} · 态度 ${e.stats?.tidy ?? 0}
          </span>
          ${e.skillName ? `<span class="hire__skill">✨ ${e.skillName}：${e.skillDesc}</span>` : ''}
        </div>
        <span class="hire__wage">日薪 ${money(e.wage)}</span>
        <button class="hire__fire" data-fire="${e.id}">解雇</button>
      </li>`).join('')
    : '<li class="empty">还没有员工，所有活都得自己干。</li>';

  const roles = Object.entries(ROLES).map(([id, r]) => `
    <button class="pick ${manage.role === id ? 'is-active' : ''}" data-role="${id}">
      <b>${r.emoji} ${r.name}</b><small>${r.desc}</small>
    </button>`).join('');

  const platforms = PLATFORMS.map((p) => `
    <button class="pick ${manage.platform === p.id ? 'is-active' : ''}" data-platform="${p.id}">
      <b>${p.name}</b><small>${p.note}</small><em>${p.fee ? `服务费 ${money(p.fee)}` : '免费'}</em>
    </button>`).join('');

  const c = manage.candidate;
  const candHtml = c ? `
    <div class="cand">
      <div class="cand__head">
        <b>${c.name}</b>
        <span class="cand__tier">${c.tierName}</span>
        <span class="cand__wage">日薪 ${money(c.wage)}</span>
      </div>
      <div class="cand__stats">
        ${[['速度', c.stats.speed], ['手艺', c.stats.craft], ['态度', c.stats.tidy]].map(([k, v]) => `
          <span><i style="width:${v}%"></i><em>${k} ${v}</em></span>`).join('')}
      </div>
      ${c.skillName ? `<p class="cand__skill">✨ ${c.skillName}：${c.skillDesc}</p>` : '<p class="cand__skill cand__skill--none">无特殊技能</p>'}
      <button class="btn btn--primary" id="btn-hire">录用（服务费 ${money(PLATFORMS.find((p) => p.id === c.platform)?.fee || 0)}）</button>
    </div>` : '<p class="manage__hint">选岗位和渠道后点「找候选人」。</p>';

  return `
    <div class="manage__scroll">
      <h4 class="manage__h4">在岗员工</h4>
      <ul class="crew">${crew}</ul>
      <h4 class="manage__h4">招聘</h4>
      <div class="picks">${roles}</div>
      <div class="picks">${platforms}</div>
      <button class="btn btn--ghost" id="btn-find">找候选人</button>
      ${candHtml}
    </div>`;
}

function financeTabHtml() {
  const s = game.spent;
  const wages = dailyWages(game.staff);
  const rent = rentOf(game.day);
  const revenue = game.dayRevenue;
  const out = s.purchases + wages + rent + s.emergency + (s.hiring || 0);
  const net = revenue - out;
  // 今日目标进度 + 现金预警：玩家来「经营」多半就是为了看这两件事
  const goalSnap = game.goalSnapshot();
  const warn = game.cashWarn;
  const warnText = warn === 'danger'
    ? `现金快见底了 · 今天还要扣房租 ${money(rent)}${wages ? ` + 工资 ${money(wages)}` : ''}，扣完可能是负数，那就是倒闭`
    : `现金偏紧 · 明天房租 ${money(rentOf(game.day + 1))}，记得留出这笔钱`;
  const rows = [
    ['营业收入', revenue, 'in'],
    ['食材采购', -s.purchases, 'out'],
    ['人工工资', -wages, 'out'],
    ['房租', -rent, 'out'],
    ['加急调货', -s.emergency, 'out'],
    ['招聘服务费', -(s.hiring || 0), 'out'],
    ['过期报废', -s.waste, 'note'],
  ];
  return `
    <div class="manage__scroll">
      ${warn !== 'safe' ? `<p class="manage__warn is-${warn}">${warnText}</p>` : ''}
      <div class="ledger">
        <div class="ledger__row ledger__row--head">
          <span>今日目标</span><b>${goalSnap.filter((g) => g.done).length}/${goalSnap.length}</b>
        </div>
        ${goalSnap.map((g) => `
          <div class="ledger__row ledger__row--${g.done ? 'in' : 'note'}">
            <span>${g.icon} ${g.name}</span><b>${g.text}</b>
          </div>`).join('')}
      </div>
      <div class="ledger">
        ${rows.map(([k, v, kind]) => `
          <div class="ledger__row ledger__row--${kind}">
            <span>${k}</span><b>${v > 0 ? money(v) : v < 0 ? `-${money(-v)}` : '¥0'}</b>
          </div>`).join('')}
        <div class="ledger__row ledger__row--net">
          <span>今日净额</span><b class="${net >= 0 ? 'is-good' : 'is-bad'}">${net >= 0 ? '+' : '-'}${money(Math.abs(net))}</b>
        </div>
      </div>
      <p class="manage__hint">
        库存还压着 ${money(inventoryValue(game.inv))} 的货，每一样都在倒计时；
        员工日薪 ${money(wages)} 每天照付。人不在多，在于厨、服、洁各就位。
      </p>
    </div>`;
}

function bindManageUI() {
  $('#manage-tabs').addEventListener('click', (ev) => {
    const tab = ev.target.closest('.tab');
    if (!tab) return;
    manage.tab = tab.dataset.tab;
    $$('#manage-tabs .tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    renderManage();
  });

  $('#manage-body').addEventListener('click', (ev) => {
    const t = ev.target;
    const inc = t.closest('[data-inc]');
    const dec = t.closest('[data-dec]');
    if (inc) {
      const id = inc.dataset.inc;
      const pack = INGREDIENTS[id]?.pack || 1;
      manage.cart[id] = (manage.cart[id] || 0) + pack;
      syncStockRow(id);
      return;
    }
    if (dec) {
      const id = dec.dataset.dec;
      const pack = INGREDIENTS[id]?.pack || 1;
      manage.cart[id] = Math.max(0, (manage.cart[id] || 0) - pack);
      if (!manage.cart[id]) delete manage.cart[id];
      syncStockRow(id);
      return;
    }
    if (t.closest('#btn-buy')) {
      const total = cartTotal(manage.cart);
      if (total <= 0) return;
      if (game.money < total) {
        toast('现金不够，少订几箱');
        audio.error();
        return;
      }
      for (const [id, qty] of Object.entries(manage.cart)) game.buy(id, qty);
      manage.cart = {};
      saveCurrentShift();
      audio.money();
      toast('食材已入库，明天到货前先吃这批');
      renderManage();
      return;
    }
    const role = t.closest('[data-role]');
    if (role) {
      manage.role = role.dataset.role;
      manage.candidate = null;
      renderManage();
      return;
    }
    const plat = t.closest('[data-platform]');
    if (plat) {
      manage.platform = plat.dataset.platform;
      manage.candidate = null;
      renderManage();
      return;
    }
    const fire = t.closest('[data-fire]');
    if (fire) {
      game.fire(fire.dataset.fire);
      saveCurrentShift();
      audio.click();
      renderManage();
      return;
    }
    if (t.closest('#btn-find')) {
      const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
      manage.candidate = makeCandidate(mulberry32(seed), {
        role: manage.role,
        platformId: manage.platform,
        day: game.day,
      });
      audio.click();
      renderManage();
      return;
    }
    if (t.closest('#btn-hire')) {
      const c = manage.candidate;
      if (!c) return;
      const fee = PLATFORMS.find((p) => p.id === c.platform)?.fee || 0;
      if (game.money < fee) {
        toast(`现金不够付服务费 ${money(fee)}`);
        audio.error();
        return;
      }
      game.money -= fee;
      game.spent.hiring = (game.spent.hiring || 0) + fee;
      game.hire(c);
      saveCurrentShift();
      manage.candidate = null;
      audio.money();
      toast(`${c.name} 入职了 · 日薪 ${money(c.wage)}`);
      renderManage();
    }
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
    inv: game.inv,
    staff: game.staff,
    hype: game.hype,
  });
  persistSnapshot(game.day);
  showScreen(null);
  audio.start();
  const newFood = game.shelf.length > 7 ? ' · 新配料已上架' : '';
  const stockLow = game.shelf.length < unlockedShelfCount(game.day);
  toast(`第 ${game.day} 天 · 客人更多了${newFood}${stockLow ? ' · 有配料缺货已下线' : ''}`);
}

/** 当天理论上有多少种配料（用来提示「有东西因为缺货下线了」） */
function unlockedShelfCount(day) {
  return 7 + UNLOCK_ORDER.filter((t) => (LAYERS[t]?.unlockDay ?? 99) <= day).length;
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

let lobbyGeneration=0, friendLobby=false, privateGame=false;
const inLobby=()=>$('#screen-lobby').classList.contains('is-active');

function showFriendForm(message='') {
  if(!friendLobby||!inLobby()) return;
  $('#friend-form').hidden=false;
  $('#friend-wait').hidden=true;
  $('#friend-msg').textContent=message;
  $('#friend-host').disabled=$('#friend-join').disabled=!duel.connected;
}

function sendInvite(code) {
  if(!duel.connected || !friendLobby || !inLobby()) return;
  $('#friend-msg').textContent='正在连接房间…';
  $('#friend-host').disabled=$('#friend-join').disabled=true;
  duel.invite(code);
}

async function startDuelMatch(friends=false) {
  const generation=++lobbyGeneration;
  friendLobby=friends;
  audio.unlock();
  const name = ($('#player-name').value || '').trim() || randomName();
  store.name = name;
  duel.name = name;
  $('#btn-bot').hidden = true;
  $('#lobby-ping').textContent = '-- ms';
  $('#friend-area').hidden=!friends;
  $('.lobby-duo').toggleAttribute('hidden',!friends);
  $('#match-spin').hidden=friends;
  $('#friend-code').value='';
  $('#lobby-title').textContent=friends?'好友厨房':'正在匹配对手…';
  $('#btn-switch-lobby').textContent=friends?'随机匹配':'好友约战';
  $('#btn-cancel-queue').textContent=friends?'返回菜单':'取消匹配';
  syncLobbyNet('wait', '连接中…');
  showScreen('screen-lobby');
  $('#lobby-tip').textContent = friends?'两人同单，先送完三份汉堡获胜。':'同一份订单，谁先上菜谁赢。';
  showFriendForm();
  try {
    await duel.connect(name);
    if(generation!==lobbyGeneration || !inLobby()) return;
    syncLobbyNet('live','已连接');
    if(friends) showFriendForm();
    else duel.queue(name);
  } catch (err) {
    if(generation!==lobbyGeneration || !inLobby()) return;
    $('#lobby-tip').textContent = '连不上对战服务器，'+err.message;
    $('#btn-bot').hidden = false;
  }
}

function startBotDuel() {
  lobbyGeneration++;
  if (duel.ws) duel.close();
  const orders = makeOrderSeries((Math.random() * 1e9) | 0, 3, { day: 2 });
  currentMode = 'bot';
  showScreen(null);
  audio.start();
  setEmoteDock(false);
  game.startDuel({ orders, target: 3, opponent: { name: '练习对手·阿铁' } });
  toast('练习赛：先出餐 3 单者胜');

  // The practice rival works on the game clock, with a longer first ticket for the walk in.
  let due = 7;
  botSchedule = orders.map(o => {
    due += 15 + o.pattyCount*2 + (o.recipe.length-2)*.85 + (o.fries?3:0) + (o.drink?2.6:0);
    return {due, score: 73 + Math.round(Math.random()*22)};
  });
}

function updateBot() {
  const other = game.duel?.opponent;
  if (!other) return;
  const ticket=botSchedule[other.served];
  if (!ticket || game.elapsed<ticket.due) return;
  other.served++;
  other.score+=ticket.score;
  if (other.served === game.duel.target) {
    onDuelResult({
      youWon:false, reason:'对手先完成了全部订单',
      you:game.duel.you, opponent:other,
    });
  }
}

function handleQuit(summary) {
  if (currentMode === 'practice' || currentMode === 'bot') {
    currentMode = 'solo';
    showScreen('screen-menu');
    return;
  }
  if (currentMode === 'duel') {
    duel.surrender();
    return;
  }
  // A checkpoint is still in progress. Only finished days belong on the leaderboard.
  const saved = currentMode === 'solo' && persistSnapshot(game.day);
  currentMode = 'solo';
  showScreen('screen-menu');
  refreshMenuData();
  syncMenuButtons();
  if (saved) toast('营业进度已保存，下次可以接着做');
}

function handleFinish(info) {
  if (currentMode === 'practice') return finishPractice(info);
  if (currentMode !== 'bot') return; // 联机结果由服务器裁决
  if (info?.quit) return;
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
    ? (win ? '你先完成了全部订单' : '对手先完成了全部订单')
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
      <b>${escapeHtml(opp.name || '对手')}</b>
      <em>${opp.score}</em>
      <span>出餐 ${opp.served} 单</span>
    </div>`;

  win ? audio.win() : audio.lose();
  if (currentMode === 'bot') return;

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

let boardRequest = 0;
async function loadBoard() {
  const request = ++boardRequest;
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
    if (boardState.mode === 'rush') {
      line.textContent = '限时叠堡 · 每日零点更新（北京时间）';
      const { rows, day } = await api.rushBoard();
      if (request !== boardRequest) return;
      line.textContent = day + ' · 每个名字只保留当天最高分';
      list.innerHTML = rows.length ? rows.map((r, i) => `
        <li class="${r.player === store.name ? 'me' : ''}">
          <span class="rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
          <span class="name">${escapeHtml(r.player)}</span>
          <span class="score">${r.score} 分</span>
        </li>`).join('') : '<li class="empty">今天还没有成绩，来挑战第一个汉堡吧！</li>';
      return;
    }
    const { rows } = await api.leaderboard(boardState.mode, 8, season);
    if (request !== boardRequest) return;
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
    if (request === boardRequest) list.innerHTML = '<li class="empty">排行榜暂时无法连接，可以稍后重试。</li>';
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
    const statsData = await api.stats();
    // 今日开局来自埋点（/api/stats 的 today.started），比「总局数」更能说明今天有没有人在玩
    const todayStarts = statsData.today?.started ?? 0;
    $('#server-stats').innerHTML = `
      <div><b>${statsData.runs ?? 0}</b><span>总局数</span></div>
      <div><b>${statsData.players ?? 0}</b><span>玩家</span></div>
      <div><b>${statsData.burgers ?? 0}</b><span>汉堡</span></div>
      <div><b>${todayStarts}</b><span>今日开局</span></div>`;
  } catch {
    $('#server-stats').textContent = '统计暂时不可用';
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

boot();

// 调试 / 自动化测试钩子
window.__burgeria = { game, duel, rush, voyage, api, stage: () => stage };
