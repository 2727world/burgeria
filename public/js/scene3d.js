/**
 * three.js 3D 场景
 * ---------------------------------------------------------------
 * 三套子场景：
 *   1) lobby —— 整间店面的 3D 实体（地板 / 墙面 / 吧台 / 桌椅 / 外带窗口 / 家具 / 顾客）
 *   2) grill —— 厨房烤盘，真实的金属盘 + 加热丝 + 可翻面的肉饼网格
 *   3) preps —— 装配台：取景框裁到后厨传菜口，砧板上现叠的立体汉堡
 *
 * 坐标系刻意和 2D 美术对齐：所有尺寸都按「屏幕像素」书写，
 * x 方向 1:1，纵深除以 cos(倾角)、高度除以 sin(倾角)，
 * 于是站在 (x, y) 的三维物体投影回来仍落在 (x, y)，2D 的气泡、耐心条、
 * 点击热区可以原样复用，不需要再维护一套坐标。
 */
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { fitMiso, poseMiso } from './miso3d.js';
import { LAYERS } from './shared/recipes.js';
import { TABLES } from './restaurant.js';

const TILT = THREE.MathUtils.degToRad(55); // 从正上方往下压的角度
const SIN = Math.sin(TILT);
const COS = Math.cos(TILT);

const ORIGIN_X = 640;
const ORIGIN_Y = 380;

/** 屏幕 x → 世界 x */
const wx = (x) => x - ORIGIN_X;
/** 屏幕 y（脚底）→ 世界 z 坐标 */
const wz = (y) => (y - ORIGIN_Y) / COS;
/** 屏幕高度 → 世界 y 坐标（也是高度的换算） */
const wy = (h) => h / SIN;
/** 屏幕进深 → 世界 z 尺寸（注意：这是「长度」，不能带原点偏移） */
const wd = (d) => d / COS;

const PIXEL_RATIO = 1;

/* ------------------------------------------------------------------ 布局常量（与 game.js / restaurant.js 对齐） */

const PLATE = { x: 346, y: 108, w: 540, h: 214 };
const GRILL_SLOTS = 4;
const SLOT_CY = 220;

/** 挂在墙上的东西：从墙面往镜头方向挪一点，免得被墙自己挡住 */
const wallZ = (y2d) => wz(y2d) + 18;
/** 墙 box 厚 10，半厚 10/cos55° ≈ 8.7 —— 挂墙上的东西必须超过这个 z，否则会陷进墙里 */
const WALL_FACE = wallZ(262) + 9;

function slotX(i) {
  const pad = 18;
  const usable = PLATE.w - pad * 2;
  return PLATE.x + pad + usable * ((i + 0.5) / GRILL_SLOTS);
}

/* --------------------------------------------------- 装配台（后厨传菜口）取景 */

/**
 * 装配台窗口不是另画一套 3D，而是把相机取景框**裁到后厨传菜口那一段**：
 * 后厨是 kitchen.glb，按屏幕像素建的，所以取景框 (x,y,w,h) 直接就是
 * 「从画面上哪一块看进去」。汉堡摆在那摞出餐盘的顶面上，和 2D 版 1:1 同尺。
 */
const PREP_VIEW = { x: 440, y: 60, w: 306, h: 242 };
const PREP_BASE = { x: 600, y: 276, h: 21 };   // 传菜口上那块砧板的顶面
const PREP_R = 44;                             // 汉堡半径（屏幕像素）

/** 每层在屏幕上占多高（像素），叠层高度和 2D 的小票预览共用这一张表 */
const PREP_LAYER_H = {
  bun_bottom: 14, bun_top: 26, patty: 13, cheese: 4, lettuce: 6,
  tomato: 7, onion: 5, pickle: 5, bacon: 5, sauce: 6, truffle: 6,
  mushroom: 6, jalapeno: 5.5, pineapple: 6, egg: 5,
};

const clampNum = (v, a, b) => Math.max(a, Math.min(b, v));
const clamp01 = (v) => clampNum(v, 0, 1);

/* ------------------------------------------------------------------ 程序化贴图 */

function makeTexture(size, paint, repeatX = 1, repeatY = 1) {
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  paint(cv.getContext('2d'), size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  return t;
}

function woodFloorTexture() {
  return makeTexture(256, (c, s) => {
    const base = c.createLinearGradient(0, 0, 0, s);
    base.addColorStop(0, '#ffbe76');
    base.addColorStop(1, '#d28757');
    c.fillStyle = base;
    c.fillRect(0, 0, s, s);
    // 横向木板 + 错缝
    const plank = s / 4;
    for (let i = 0; i < 4; i += 1) {
      const y = i * plank;
      c.fillStyle = `rgba(${140 + i * 6}, ${66 + i * 4}, ${44 + i * 3}, 0.12)`;
      c.fillRect(0, y, s, plank - 1);
      c.strokeStyle = 'rgba(96,38,14,0.43)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, y + plank - 1);
      c.lineTo(s, y + plank - 1);
      c.stroke();
      // 木纹
      for (let k = 0; k < 7; k += 1) {
        c.strokeStyle = `rgba(28,16,12,${0.06 + Math.random() * 0.1})`;
        c.lineWidth = 1;
        c.beginPath();
        const yy = y + 6 + Math.random() * (plank - 12);
        c.moveTo(0, yy);
        c.bezierCurveTo(s * 0.3, yy + 3, s * 0.6, yy - 3, s, yy + 1);
        c.stroke();
      }
      // 竖向错缝
      const seam = ((i * 91) % s + s) % s;
      c.strokeStyle = 'rgba(18,10,8,0.4)';
      c.beginPath();
      c.moveTo(seam, y);
      c.lineTo(seam, y + plank);
      c.stroke();
    }
  }, 4, 2.2);
}

function wallTexture() {
  return makeTexture(256, (c, s) => {
    const g = c.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#ffe4a9');
    g.addColorStop(0.55, '#e7a865');
    g.addColorStop(1, '#b85d3b');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i += 1) {
      c.fillStyle = `rgba(255,220,180,${Math.random() * 0.035})`;
      c.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
  }, 3, 1);
}

function counterTexture() {
  return makeTexture(256, (c, s) => {
    c.fillStyle = '#c7824d';
    c.fillRect(0, 0, s, s);
    for (let i = 0; i < 5; i += 1) {
      c.strokeStyle = `rgba(40,22,14,${0.25 + Math.random() * 0.2})`;
      c.lineWidth = 2 + Math.random() * 3;
      c.beginPath();
      const x = (i + 0.5) * (s / 5);
      c.moveTo(x, 0);
      c.bezierCurveTo(x + 8, s * 0.35, x - 8, s * 0.7, x + 4, s);
      c.stroke();
    }
    c.fillStyle = 'rgba(255,220,170,0.10)';
    c.fillRect(0, 0, s, s * 0.2);
  }, 2, 1);
}

/**
 * 桌面木纹：整块胡桃木，年轮偏同心圆（圆桌就该是同心纹），
 * 再加一点斜向的细纹当木纤维。之前桌面是纯色 0xa87848，
 * 灯光一压就成一块「发亮的纸板」，没有木头该有的层次。
 */
function tableTexture() {
  return makeTexture(256, (c, s) => {
    const base = c.createLinearGradient(0, 0, s, s);
    base.addColorStop(0, '#96663f');
    base.addColorStop(0.5, '#825232');
    base.addColorStop(1, '#663d20');
    c.fillStyle = base;
    c.fillRect(0, 0, s, s);

    // 年轮：一组同心圆，圆心略偏，让纹理不对称
    const cx = s * 0.42;
    const cy = s * 0.46;
    for (let i = 0; i < 9; i += 1) {
      const r = 26 + i * 15 + ((i * 37) % 6);
      c.beginPath();
      c.strokeStyle = i % 3 === 0 ? 'rgba(40,22,12,0.14)' : 'rgba(52,30,18,0.07)';
      c.lineWidth = i % 3 === 0 ? 1.6 : 0.9;
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.stroke();
    }
    // 木纤维：几百条极淡的短斜线
    let seed = 11;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let i = 0; i < 260; i += 1) {
      const x = rnd() * s;
      const y = rnd() * s;
      c.strokeStyle = `rgba(${rnd() > 0.5 ? '30,16,8' : '190,150,110'},${0.05 + rnd() * 0.08})`;
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 6 + rnd() * 12, y + (rnd() - 0.5) * 4);
      c.stroke();
    }
    // 一道来自窗户的冷反光，桌面才像上过漆
    const sheen = c.createLinearGradient(0, 0, s * 0.7, s);
    sheen.addColorStop(0, 'rgba(226,238,255,0.08)');
    sheen.addColorStop(0.42, 'rgba(226,238,255,0.015)');
    sheen.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sheen;
    c.fillRect(0, 0, s, s);
  });
}

/**
 * 柜台台面：直纹胡桃木。
 * 圆桌用同心年轮是对的，但同一张砖到长方形柜台上，环纹会被拉成一个个椭圆，
 * 远看就像台面上有几圈擦不掉的茶渍 —— 所以柜台单独一套直纹。
 */
function counterTopTexture() {
  return makeTexture(512, (c, s) => {
    const base = c.createLinearGradient(0, 0, 0, s);
    base.addColorStop(0, '#9a6b45');
    base.addColorStop(0.55, '#845533');
    base.addColorStop(1, '#6b4226');
    c.fillStyle = base;
    c.fillRect(0, 0, s, s);

    // 直纹：沿长边走的几条主纹 + 大量细纹
    let seed = 5;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let i = 0; i < 26; i += 1) {
      const y = (i / 26) * s + (rnd() - 0.5) * 6;
      c.beginPath();
      c.moveTo(-10, y);
      c.bezierCurveTo(s * 0.3, y + (rnd() - 0.5) * 26, s * 0.7, y + (rnd() - 0.5) * 26, s + 10, y + (rnd() - 0.5) * 12);
      c.strokeStyle = `rgba(48,26,14,${0.05 + rnd() * 0.12})`;
      c.lineWidth = 0.8 + rnd() * 1.8;
      c.stroke();
    }
    // 两处木节，别太多
    for (const [kx, ky] of [[s * 0.26, s * 0.42], [s * 0.7, s * 0.66]]) {
      for (let r = 3; r < 20; r += 4) {
        c.beginPath();
        c.ellipse(kx, ky, r * 1.9, r * 0.7, 0, 0, Math.PI * 2);
        c.strokeStyle = 'rgba(44,24,12,0.14)';
        c.lineWidth = 1;
        c.stroke();
      }
    }
    // 上过清漆的一层薄光
    const sheen = c.createLinearGradient(0, 0, 0, s);
    sheen.addColorStop(0, 'rgba(255,236,206,0.10)');
    sheen.addColorStop(0.5, 'rgba(255,236,206,0.02)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.06)');
    c.fillStyle = sheen;
    c.fillRect(0, 0, s, s);
  }, 1.6, 1);
}

function rugTexture() {  return makeTexture(256, (c, s) => {
    c.fillStyle = '#6b3324';
    c.fillRect(0, 0, s, s);
    c.strokeStyle = '#8f5133';
    c.lineWidth = 14;
    c.strokeRect(14, 14, s - 28, s - 28);
    c.strokeStyle = '#4a2218';
    c.lineWidth = 6;
    c.strokeRect(34, 34, s - 68, s - 68);
    // 菱形纹样
    c.strokeStyle = 'rgba(214,150,96,0.55)';
    c.lineWidth = 3;
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        const cx = 48 + i * 54;
        const cy = 48 + j * 54;
        c.beginPath();
        c.moveTo(cx, cy - 14);
        c.lineTo(cx + 14, cy);
        c.lineTo(cx, cy + 14);
        c.lineTo(cx - 14, cy);
        c.closePath();
        c.stroke();
      }
    }
  });
}

/**
 * 格纹桌布：奶白底 + 砖红细格 + 赭黄细线。
 * 格子必须小、红必须淡 —— 早先 4×4 的粗格配高饱和砖红，远看整张圆桌就是一张披萨。
 */
function clothTexture() {
  return makeTexture(128, (c, s) => {
    c.fillStyle = '#e6d7ba';
    c.fillRect(0, 0, s, s);
    const n = 8;
    const cell = s / n;
    c.fillStyle = 'rgba(158,74,58,0.28)';
    for (let i = 0; i < n; i += 2) {
      c.fillRect(i * cell, 0, cell, s);
      c.fillRect(0, i * cell, s, cell);
    }
    c.strokeStyle = 'rgba(196,156,98,0.4)';
    c.lineWidth = 1.4;
    for (let i = 0; i < n; i += 1) {
      const p = i * cell + cell / 2;
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, s); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(s, p); c.stroke();
    }
    // 织纹
    for (let i = 0; i < 520; i += 1) {
      c.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      c.fillRect(Math.random() * s, Math.random() * s, 1, 1);
    }
  }, 3, 3);
}

/** 烤盘钢板：冷灰底 + 纵向拉丝 + 边缘油渍 */
function grateTexture() {
  return makeTexture(256, (c, s) => {
    const g = c.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#4b4f57');
    g.addColorStop(0.45, '#3f434a');
    g.addColorStop(1, '#343840');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    // 拉丝
    for (let i = 0; i < 320; i += 1) {
      const x = Math.random() * s;
      const light = Math.random() > 0.45;
      c.strokeStyle = light ? 'rgba(255,255,255,0.045)' : 'rgba(20,24,30,0.05)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + (Math.random() - 0.5) * 3, s);
      c.stroke();
    }
    // 油亮的高光带
    const sheen = c.createLinearGradient(0, 0, s, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.35, 'rgba(255,255,255,0.07)');
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.02)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sheen;
    c.fillRect(0, 0, s, s);
  }, 2, 1);
}

/** 贴地的柔和团影（代替实时阴影） */
function shadowTexture() {
  return makeTexture(128, (c, s2) => {
    const g = c.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

const SHADOW_TEX = { tex: null };

function blobShadow(w, d, strength = 1) {
  if (!SHADOW_TEX.tex) SHADOW_TEX.tex = shadowTexture();
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, wd(d)),
    new THREE.MeshBasicMaterial({
      map: SHADOW_TEX.tex, transparent: true, opacity: 0.85 * strength,
      depthWrite: false, color: 0x000000,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.6;
  mesh.renderOrder = 1;
  return mesh;
}

/** 用一张等距柱状渐变当作环境反射，金属才不会全黑 */
function makeEnvTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#c9b9a6');
  g.addColorStop(0.42, '#6b5a4e');
  g.addColorStop(0.7, '#3a2c26');
  g.addColorStop(1, '#1a1414');
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 128);
  // 几块暖色高光，模拟灯与窗
  for (let i = 0; i < 5; i += 1) {
    const x = 20 + i * 48;
    const rg = c.createRadialGradient(x, 26, 2, x, 26, 26);
    rg.addColorStop(0, 'rgba(255,214,150,0.85)');
    rg.addColorStop(1, 'rgba(255,214,150,0)');
    c.fillStyle = rg;
    c.fillRect(x - 26, 0, 52, 60);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/** 文字招牌贴图（灯牌 / 门牌） */
function signTexture(lines, { bg = 'rgba(0,0,0,0)', fg = '#ffd9a0', size = 64, bold = 700 } = {}) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = bg;
  c.fillRect(0, 0, 512, 256);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = fg;
  lines.forEach((ln, i) => {
    c.font = `${bold} ${ln.size || size}px "Baloo 2", "Microsoft YaHei", sans-serif`;
    c.fillText(ln.text, 256, 128 + (i - (lines.length - 1) / 2) * (ln.size || size) * 1.15);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ 材质 */

const M = {
  floor: () => new THREE.MeshStandardMaterial({ map: woodFloorTexture(), roughness: 0.86, metalness: 0.02 }),
  wall: () => new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.92, metalness: 0.0 }),
  wood: () => new THREE.MeshStandardMaterial({ map: counterTexture(), roughness: 0.62, metalness: 0.06 }),
  // 桌面单独一套：木纹 + 低粗糙度（上过漆），envMapIntensity 拉高一点才有釉面反光
  table: () => new THREE.MeshStandardMaterial({
    map: tableTexture(), roughness: 0.36, metalness: 0.04, envMapIntensity: 1.25,
  }),
  // 柜台台面：直纹（不能跟圆桌共用同心年轮，否则柜台上会出现一圈圈「茶渍」）
  counterTop: () => new THREE.MeshStandardMaterial({
    map: counterTopTexture(), roughness: 0.34, metalness: 0.05, envMapIntensity: 1.3,
  }),
  // 桌沿的深色收边：有了这道边，桌面才有厚度，不是一张纸
  lacquer: () => new THREE.MeshStandardMaterial({ color: 0x38201a, roughness: 0.34, metalness: 0.12, envMapIntensity: 1.1 }),
  darkWood: () => new THREE.MeshStandardMaterial({ color: 0x754029, roughness: 0.7 }),
  steel: () => new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.42, metalness: 0.6 }),
  blackSteel: () => new THREE.MeshStandardMaterial({ color: 0x3a322e, roughness: 0.5, metalness: 0.45 }),
  cream: () => new THREE.MeshStandardMaterial({ color: 0xffd29d, roughness: 0.82 }),
  glass: () => new THREE.MeshStandardMaterial({
    color: 0x9fd8ff, roughness: 0.12, metalness: 0.1,
    emissive: 0x7fc4ff, emissiveIntensity: 0.22, transparent: true, opacity: 0.7,
  }),
};

const boxCache = new Map();
const cylCache = new Map();

function harborTexture() {
  const tex = makeTexture(512,(c,s)=>{
    c.fillStyle='#91dfe1';
    c.fillRect(0,0,s,s);
  });
  const art = new Image();
  art.onload = () => {
    tex.image.getContext('2d').drawImage(art,0,88,1600,562,0,0,512,512);
    tex.needsUpdate=true;
  };
  art.src='/art/bay.svg';
  return tex;
}

function walkLook(w) {
  return w.stage==='order_chat' ? -0.34 + Math.sin(w.t*4)*0.09 : Math.sin(w.t*1.8)*.08;
}

/** 按屏幕像素构造几何体。 */
function boxMesh(w, h, d, mat) {
  const key = `${w}|${h}|${d}`;
  let geo = boxCache.get(key);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, wy(h), wd(d));
    boxCache.set(key, geo);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A single lightweight prototype. The ten place settings share the same meshes. */
function makeTableMeal() {
  const tray=new THREE.Group();
  const mat=color=>new THREE.MeshStandardMaterial({color,roughness:.66,emissive:color,emissiveIntensity:.12});
  const bun=mat(0xf19332);
  for(const [y,h,r,m] of [
    [1.4,2.8,10,bun], [4.2,3,10.6,mat(0x76371f)], [6.1,1.2,11.2,mat(0xffbf00)],
    [7.5,1.65,10.4,mat(0xe44121)], [8.8,1.7,11.4,mat(0x83bf25)],
  ]) {
    const layer=cylMesh(r,h,m,16);
    layer.position.y=wy(y); tray.add(layer);
  }
  const crown=new THREE.Mesh(new THREE.SphereGeometry(10.5,18,10),bun);
  crown.scale.y=.68; crown.position.y=wy(10.4);
  tray.add(crown);
  return tray;
}

function cylMesh(r, h, mat, seg = 20) {
  const key = `c|${r}|${h}|${seg}`;
  let geo = cylCache.get(key);
  if (!geo) {
    geo = new THREE.CylinderGeometry(r, r, wy(h), seg);
    cylCache.set(key, geo);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** 灯索的竖向渐变贴图：底部实、顶端全透明 —— 线往上就化进暗部，不会在半空里「断掉」 */
function cordFadeTexture() {
  return makeTexture(8, (c, s) => {
    const g = c.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, 'rgba(0,0,0,0)');      // 纵向 0 对着圆柱底部
    g.addColorStop(0.55, 'rgba(0,0,0,0.9)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  }, 1, 1);
}

/**
 * 一把吧凳。曾经试过「方块椅 + 弧形靠背」，在这个 55° 俯视切角下，
 * 靠背永远只是一条薄边：亮点全在椅面上，看上去就是两块浮着的木板。
 * 换成圆凳 —— 圆坐垫 + 黄铜立柱 + 落地圆盘，俯视时轮廓是完整的圆，
 * 一眼就能读出「这里能坐人」，也正好是这个机位最友好的家具形状。
 */
function makeStool(woodMat, cushionMat, brassMat) {
  const stool = new THREE.Group();

  const seatWood = cylMesh(13.5, 3, woodMat, 20);
  seatWood.position.y = wy(17);
  const cushion = cylMesh(13, 5, cushionMat, 20);
  cushion.position.y = wy(20);
  const column = cylMesh(2.2, 14, brassMat, 12);
  column.position.y = wy(9);
  const foot = cylMesh(9, 2, brassMat, 18);
  foot.position.y = wy(1);

  stool.add(seatWood, cushion, column, foot);
  return stool;
}

/** 平面（贴地 / 贴墙），w、d 为屏幕像素 */
function planeMesh(w, d, mat) {
  const geo = new THREE.PlaneGeometry(w, wd(d));
  const mesh = new THREE.Mesh(geo, mat);
  return mesh;
}

/* ------------------------------------------------------------------ 顾客网格 */

const CUSTOMER_SCALE = 1.4;

function buildCustomer() {
  const g = new THREE.Group();
  const shirt = new THREE.MeshStandardMaterial({ color: new THREE.Color('#4a86c9'), roughness: 0.82 });
  const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color('#e8b48d'), roughness: 0.76 });
  const hair = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3b2a22'), roughness: 0.9 });
  const pants = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3b4a63'), roughness: 0.9 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#2b2320'), roughness: 0.75 });

  // ---- 腿 + 鞋：绕髋部摆动，脚底踩在 y=0
  const legs = new THREE.Group();
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    const thigh = cylMesh(5.2, 19, pants, 10);
    thigh.position.y = wy(10);
    const boot = boxMesh(10, 6, 15, shoeMat);
    boot.position.set(0, wy(3), wd(1.6));
    leg.add(thigh, boot);
    leg.position.set(s * 5.4, 0, 0);
    legs.add(leg);
  }
  g.add(legs);

  // ---- 躯干：胯 + 腹 + 胸三段，别再是一根直筒
  const torso = new THREE.Group();
  const hips = cylMesh(11.8, 12, pants, 16);
  hips.position.y = wy(23);
  const belly = cylMesh(13.2, 15, shirt, 18);
  belly.position.y = wy(35);
  const chest = cylMesh(12.6, 12, shirt, 18);
  chest.position.y = wy(47);
  torso.add(hips, belly, chest);
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(6.4, 14, 10), shirt);
    sh.position.set(s * 12.2, wy(51), 0);
    torso.add(sh);
  }
  g.add(torso);

  // ---- 手臂：绕肩摆动，末端带手
  const arms = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    const upper = cylMesh(4.3, 17, shirt, 10);
    upper.position.y = wy(-8);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(4.5, 12, 10), skin);
    hand.position.y = wy(-17.5);
    arm.add(upper, hand);
    arm.position.set(s * 13.5, wy(50), 0);
    arm.rotation.z = s * 0.1;
    g.add(arm);
    arms.push(arm);
  }

  // ---- 脖子 + 头
  const neck = cylMesh(4.8, 5, skin, 10);
  neck.position.y = wy(58);
  const head = new THREE.Mesh(new THREE.SphereGeometry(10.4, 22, 18), skin);
  head.position.y = wy(67.5);
  head.scale.set(1, 1.06, 0.95);
  head.castShadow = true;
  g.add(neck, head);

  // ---- 五官：正面朝镜头时才看得见（排队时略侧身，能瞥到半张脸）
  const face = new THREE.Group();
  const dark = new THREE.MeshBasicMaterial({ color: 0x2a1c16 });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(1.5, 10, 8), dark);
    eye.position.set(s * 3.9, wy(68.6), wd(9.2));
    eye.scale.z = 0.6;
    const brow = boxMesh(4.2, 1.1, 1, hair);
    brow.position.set(s * 4.1, wy(72.4), wd(8.9));
    face.add(eye, brow);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 6), skin);
  nose.position.set(0, wy(65.6), wd(9.9));
  const mouth = boxMesh(4.2, 1.2, 1, new THREE.MeshBasicMaterial({ color: 0x9a5148 }));
  mouth.position.set(0, wy(62.6), wd(9.3));
  face.add(nose, mouth);
  g.add(face);

  // ---- 头发：短发 / 中分 / 长发 / 丸子头，按 hairstyle 切换
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(10.9, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), hair
  );
  cap.position.y = wy(68.6);
  cap.scale.set(1.02, 1.05, 1.02);
  g.add(cap);

  // 鬓角：让短发也有轮廓，不是一顶光帽
  for (const s of [-1, 1]) {
    const side = boxMesh(2.2, 7, 9, hair);
    side.position.set(s * 9.6, wy(66.5), wd(-0.5));
    g.add(side);
  }

  // 长发 / 马尾：垂在脑后
  const tail = new THREE.Mesh(new THREE.SphereGeometry(6.2, 14, 12), hair);
  tail.position.set(0, wy(61), wd(-7.2));
  tail.scale.set(1, 1.7, 0.8);
  tail.visible = false;
  g.add(tail);

  // 丸子头：顶上那一坨
  const bun = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 12), hair);
  bun.position.set(0, wy(78), wd(-1.5));
  bun.visible = false;
  g.add(bun);

  const shadow = blobShadow(40, 26, 0.72);
  g.add(shadow);
  g.userData = {
    legs, torso, head, cap, tail, bun, face, arms,
    armL: arms[0], armR: arms[1],
    matShirt: shirt, matSkin: skin, matHair: hair,
  };
  return g;
}

/* ------------------------------------------------------------------ 主类 */

export class Scene3d {
  constructor(game) {
    this.game = game;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this._dpr = game.quality > 0.5 ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.renderer.setPixelRatio(this._dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.19;
    // 真阴影：之前全靠贴在地面的假影子，桌椅和柜台看着像浮在地板上
    this.shadows = (game.quality ?? 1) > 0.5;
    this.renderer.shadowMap.enabled = this.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.style.display = 'none';

    // 正交相机：沿视线方向退到屋子外面，视锥正好框住 1280×760 的逻辑画面
    const BACK = 1500;
    this.camera = new THREE.OrthographicCamera(-640, 640, 380, -380, 1, BACK * 2);
    this.camera.position.set(0, BACK * COS, BACK * SIN);
    this.camera.rotation.x = -Math.PI / 2 + TILT;

    this.frameRect = null;

    this.env = makeEnvTexture();
    this.lobby = this.buildLobby();
    this.grill = this.buildGrill();
    this.preps = this.buildPreps();
    this.kitchen = null;
    this.loadKitchen();

    this.customerPool = [];
    this.clock = 0;
    this.shadowOk = true;

    // 人物：Blender 建的 chef.glb / customer.glb（tools/blender/build_people.py）。
    // 载入前先用程序化的旧模型顶上，载入成功后整体换掉 —— 不给首帧留空白。
    this.chefModel = null;
    this.customerTemplate = null;
    this.loadPeople();
  }

  /* ---------------------------------------------------------- 人物模型 */

  loadPeople() {
    const loader = new GLTFLoader();

    loader.load('models/chef.glb', (gltf) => {
      const root = gltf.scene;
      root.name = 'chefModel';
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = this.shadows;
        o.receiveShadow = false;
        for (const m of [].concat(o.material)) {
          if (m) m.envMapIntensity = 0.55;
        }
      });
      root.position.copy(this.chef.position);
      root.scale.copy(this.chef.scale);
      root.rotation.copy(this.chef.rotation);
      this.lobby.remove(this.chef);
      this.lobby.add(root);
      this.chef = root;
      this.chefModel = root;
      this.miso = fitMiso(root,this.shadows);
      this.chefHead = this.miso?.head || root.getObjectByName('Head');
      this.chefArms = ['ArmL', 'ArmR'].map((name) => root.getObjectByName(name)).filter(Boolean);
    }, undefined, (err) => {
      console.warn('[scene3d] 厨师模型没加载上，先用程序化模型', err);
    });

    loader.load('models/customer.glb', (gltf) => {
      this.customerTemplate = gltf.scene;
      // 旧的程序化顾客直接清空，下一帧 syncLobby 会按新模板重建
      for (const m of this.customerPool) this.customerRoot.remove(m);
      this.customerPool = [];
    }, undefined, (err) => {
      console.warn('[scene3d] 顾客模型没加载上，先用程序化顾客', err);
    });
  }

  /** 造一个顾客：有 Blender 模板就克隆它，否则退回程序化 */
  makeCustomer() {
    const tpl = this.customerTemplate;
    if (!tpl) return buildCustomer();

    const g = tpl.clone(true);
    // 同一份材质在 glTF 里是共享的，克隆时必须按「原材质」去重再 clone，
    // 否则给 A 换衣服颜色会把 B、C、D 一起染了。
    const swap = new Map();
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = this.shadows;
      o.receiveShadow = false;
      const mats = [].concat(o.material);
      const out = mats.map((m) => {
        if (!swap.has(m)) {
          const c = m.clone();
          c.envMapIntensity = 0.55;
          swap.set(m, c);
        }
        return swap.get(m);
      });
      o.material = Array.isArray(o.material) ? out : out[0];
    });

    const byName = {};
    for (const m of swap.values()) byName[m.name] = m;
    const find = (n) => g.getObjectByName(n);

    // Child accessories use the local coordinates of the imported Head bone.
    const head = find('Head');
    const lock = new THREE.SphereGeometry(1,16,10);
    const fringe = new THREE.Mesh(lock,byName.Hair);
    fringe.scale.set(7.2,2.7,3.2);
    fringe.position.set(-3.4,5,7.7);
    fringe.rotation.z=.27;
    const visor = new THREE.Mesh(lock,byName.Shirt.clone());
    visor.scale.set(11,1.4,6);
    visor.position.set(.2,5.7,8.7);
    const glasses = new THREE.Group();
    const rim = new THREE.TorusGeometry(3.3,.42,6,20);
    const acetate = new THREE.MeshStandardMaterial({color:0x412728,roughness:.42});
    for(const direction of [-1,1]) {
      const lens = new THREE.Mesh(rim,acetate);
      lens.position.set(direction*3.9,1,10.4);
      lens.rotation.y=direction*.20;
      glasses.add(lens);
    }
    const bridge = boxMesh(2.1,.6,.65,acetate);
    bridge.position.set(0,1.5,11.1);
    glasses.add(bridge);
    head.add(fringe,visor,glasses);
    const shadow = blobShadow(40, 26, 0.72);
    g.add(shadow);

    g.userData = {
      glb: true, fringe, visor, glasses,
      legs: [find('LegL'), find('LegR')].filter(Boolean),
      armL: find('ArmL'),
      armR: find('ArmR'),
      head: find('Head'),
      cap: find('Cap'),
      tail: find('Tail'),
      bun: find('Bun'),
      matShirt: byName.Shirt,
      matSkin: byName.Skin,
      matHair: byName.Hair,
      yaw: 0,
    };
    return g;
  }

  /* ---------------------------------------------------------- 相机 / 画布 */

  frame(rect) {
    const r = rect || { x: 0, y: 0, w: 1280, h: 760 };
    const same = this.frameRect
      && this.frameRect.x === r.x && this.frameRect.y === r.y
      && this.frameRect.w === r.w && this.frameRect.h === r.h;
    this.frameRect = { ...r };
    if (!same) {
      this.camera.left = r.x - ORIGIN_X;
      this.camera.right = r.x + r.w - ORIGIN_X;
      this.camera.top = ORIGIN_Y - r.y;
      this.camera.bottom = ORIGIN_Y - (r.y + r.h);
      this.camera.updateProjectionMatrix();
      // The grill and the preparation board share one backing buffer.
      // Changing the drawing buffer size twice every frame stalls the GPU.
      const w = r.w > 540 ? r.w : 540;
      const h = r.h > PREP_VIEW.h ? r.h : PREP_VIEW.h;
      if (this.bufferW !== w || this.bufferH !== h) {
        this.renderer.setSize(w,h,false);
        this.bufferW=w;
        this.bufferH=h;
      }
      this.renderer.setViewport(0,0,r.w,r.h);
    }
  }

  copyStation(ctx,rect) {
    const w=Math.floor(rect.w*this._dpr);
    const h=Math.floor(rect.h*this._dpr);
    ctx.drawImage(this.canvas,0,this.canvas.height-h,w,h,rect.x,rect.y,rect.w,rect.h);
  }

  /** 世界点 → 当前取景框内的像素坐标（直接用相机投影，避免手算漂移） */
  project(x2d, y2d, h = 0) {
    const v = new THREE.Vector3(wx(x2d), wy(h), wz(y2d)).project(this.camera);
    const r = this.frameRect || { x: 0, y: 0, w: 1280, h: 760 };
    return {
      x: ((v.x + 1) / 2) * r.w,
      y: ((1 - v.y) / 2) * r.h,
    };
  }

  /* ---------------------------------------------------------- 前厅场景 */

  /**
   * 后厨：Blender 建的 kitchen.glb（tools/blender/build_kitchen.py）。
   * 它按游戏的世界坐标建，所以直接加进 lobby 就对齐，不需要补偿位移。
   * 加载失败只是少一间后厨，前厅照常跑 —— 不做任何阻塞。
   */
  loadKitchen() {
    new GLTFLoader().load('models/kitchen.glb', (gltf) => {
      const root = gltf.scene;
      root.name = 'kitchenModel';
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = this.shadows;
        o.receiveShadow = true;
        // Blender 的 Principled 导过来是 MeshStandardMaterial：
        // 不锈钢全靠 envMapIntensity 撑反光，默认 1 会亮得像镜子
        for (const m of [].concat(o.material)) {
          if (!m) continue;
          m.envMapIntensity = 0.85;
          if (m.emissive && m.emissiveIntensity !== undefined && m.emissive.getHex() !== 0) {
            m.emissiveIntensity = 1.6;
          }
        }
      });
      this.lobby.add(root);
      this.kitchen = root;

      // 装配台的窗口也是这间后厨：克隆一份放进 preps（几何/材质共享，
      // 不额外占显存），取景框裁到传菜口，汉堡就摆在自己的出餐盘上。
      this.prepKitchen = root.clone(true);
      this.prepKitchen.name = 'prepKitchen';
      this.preps.add(this.prepKitchen);
    }, undefined, (err) => {
      // 后墙右半段已经拆掉换成后厨，模型要是加载不上，那里就是个洞。
      // 兜底一块深色挡板 + 一段矮台沿：画面退化成「一面深色的后墙」，
      // 而不是「店后面有个缺口」。
      console.warn('[scene3d] 后厨模型没加载上，退回深色挡板', err);
      const backer = boxMesh(468, 214, 8, new THREE.MeshStandardMaterial({ color: 0x2a1a15, roughness: 0.94 }));
      backer.position.set(wx(731), wy(107), wz(150));
      backer.name = 'kitchenFallback';
      const ledge = boxMesh(468, 14, 12, M.darkWood());
      ledge.position.set(wx(731), wy(7), wz(276));
      this.lobby.add(backer, ledge);
      this.kitchen = null;

      // 装配台也得有个落点：一块瓷砖墙 + 一段不锈钢台面，
      // 至少让「你在后厨做菜」这件事在画面上立得住。
      const tile = boxMesh(306, 240, 8, new THREE.MeshStandardMaterial({ color: 0x5c5348, roughness: 0.9 }));
      tile.position.set(wx(590), wy(120), wz(70));
      const bench = boxMesh(306, 16, 60, M.steel());
      bench.position.set(wx(590), wy(8), wz(276));
      this.preps.add(tile, bench);
    });
  }

  buildLobby() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#231717');
    scene.environment = this.env;
    scene.environmentIntensity = 0.78;

    // 灯光：整体压暗，只留几处暖光，贴住 2D 手绘的「暗房里暖光」气质
    // 环境光给太多会把所有明暗差抹平（画面就「糊成一片」），
    // 这里故意降到 0.62，把反差交给主光和桌面上方的吊灯
    const hemi = new THREE.HemisphereLight(0xfff9ee, 0xffd8ae, 1.62);
    scene.add(hemi);

    // 空气感：远处的东西略微沉进暖褐色里，画面才有纵深，而不是一张平铺的贴图
    scene.fog = new THREE.FogExp2(0x1c100c, 0.00021);

    // 面向镜头的补光：让柜体、墙面的正面不至于死黑
    const fill = new THREE.DirectionalLight(0xd8f0ff, 0.84);
    fill.position.set(wx(560), wy(520), wz(1500));
    fill.target.position.set(wx(500), wy(40), wz(420));
    scene.add(fill, fill.target);

    const key = new THREE.DirectionalLight(0xffe9cb, 1.67);
    key.position.set(wx(420), wy(760), wz(120));
    key.target.position.set(wx(420), 0, wz(480));
    if (this.shadows) {
      key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048);
      const sc = key.shadow.camera;
      sc.left = -560; sc.right = 560; sc.top = 560; sc.bottom = -560;
      sc.near = 1; sc.far = 3200;
      key.shadow.bias = -0.0008;
      key.shadow.normalBias = 1.2;
    }
    scene.add(key, key.target);

    // 点单台头顶的暖光：柜台前是玩家视线停留最久的地方，不能让它在暗里
    const counterLamp = new THREE.PointLight(0xffb066, 5200, 620, 2);
    counterLamp.position.set(wx(742), wy(150), wz(520));
    scene.add(counterLamp);
    const counterLamp2 = new THREE.PointLight(0xffc98a, 2600, 460, 2);
    counterLamp2.position.set(wx(742), wy(96), wz(620));
    scene.add(counterLamp2);

    // 地板
    const floorMat = M.floor();
    const floor = planeMesh(940, 490, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(wx(488), 0, wz(505));
    floor.receiveShadow = true;
    floor.name = 'floor';
    scene.add(floor);

    // 后墙：只保留左半段。右边原来是「一堵挂着菜单板的装饰墙」，
    // 现在整段拿掉，换成 Blender 建的后厨 —— 55° 俯视下，矮吧台正好让
    // 灶台、油烟罩、备餐台露在画面上半，热度有了，纵深也出来了。
    const wall = boxMesh(496, 190, 10, M.wall());
    wall.position.set(wx(262), wy(95), wz(262));
    wall.name = 'wall';
    scene.add(wall);

    // 墙裙：深色护墙板 + 上沿一道木压线
    const skirt = boxMesh(496, 34, 14, new THREE.MeshStandardMaterial({ color: 0x33201b, roughness: 0.8 }));
    skirt.position.set(wx(262), wy(17), WALL_FACE + 2);
    scene.add(skirt);
    const skirtCap = boxMesh(500, 5, 20, new THREE.MeshStandardMaterial({ color: 0x5a3a26, roughness: 0.6 }));
    skirtCap.position.set(wx(262), wy(35), WALL_FACE + 3);
    scene.add(skirtCap);
    // 护墙板分格：竖向细缝，一眼能看出是拼板
    for (let i = 0; i < 8; i += 1) {
      const seam = boxMesh(2, 30, 3, new THREE.MeshStandardMaterial({ color: 0x1c110e, roughness: 0.9 }));
      seam.position.set(wx(40 + i * 60), wy(17), WALL_FACE + 8);
      scene.add(seam);
    }

    // 今日菜单：原来贴在后墙上，后墙右半拆掉之后它没了落点，
    // 于是挂到后厨那面瓷砖墙的高处 —— 正好在油烟罩上方，从传菜口一眼看得见，
    // 比贴在客人背后的墙上更像个真店。
    const board = boxMesh(186, 62, 4, new THREE.MeshStandardMaterial({ color: 0x1d2a22, roughness: 0.95 }));
    // 高度 105 是算出来的：备餐台的搁板有 30 单位进深，55° 下它的后沿
    // 会投影到 screen y≈107，菜单板再低就会被自家搁板吃掉下半截
    board.position.set(wx(812), wy(98), wz(150) + 24);
    scene.add(board);
    const boardFrame = boxMesh(196, 70, 3, M.darkWood());
    boardFrame.position.set(wx(812), wy(98), wz(150) + 21);
    scene.add(boardFrame);
    const boardTxt = new THREE.Mesh(
      new THREE.PlaneGeometry(164, 52),
      new THREE.MeshBasicMaterial({
        map: signTexture([
          { text: '招 牌 牛 肉 堡  ¥38', size: 40 },
          { text: '双 层 芝 士  ¥52', size: 36 },
          { text: '现 炸 薯 条  ¥12', size: 36 },
        ], { fg: '#f2e7cf', bg: 'rgba(0,0,0,0)' }),
        transparent: true,
      })
    );
    // 注意这里是 +31 不是 +27：板体厚 4px，进深换算成世界单位要除以 cos55°，
    // 等于 7 个单位 —— 前表面就在 +24+3.5 的地方，字贴 +27 会被板自己挡掉，
    // 整块菜单板看上去就是一块黑板，一个字都没有
    boardTxt.position.set(wx(812), wy(98), wz(150) + 31);
    scene.add(boardTxt);

    // 吊灯：每张桌子头顶一盏。灯罩外壳深色、内壁发光，
    // 桌面上就落下一圈实心的暖光池 —— 明暗对比一出来，画面才不是一块平铺的贴图
    this.lampLights = [];
    for (const t of TABLES) {
      const g = new THREE.Group();
      // 灯索：底部实、往上渐隐。这个 55° 切角视角里做不出真天花板（一块顶板会挡住半间店），
      // 所以让线「化」进上方暗部 —— 比在半空里截一刀、或者硬塞一个吸顶盘都自然。
      const cord = new THREE.Mesh(
        new THREE.CylinderGeometry(1.7, 1.7, wy(78), 6),
        new THREE.MeshBasicMaterial({
          map: cordFadeTexture(), transparent: true, depthWrite: false, color: 0x2a1b14,
        })
      );
      cord.position.y = wy(161);
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(27, 26, 22, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0x241612, roughness: 0.42, metalness: 0.42, side: THREE.DoubleSide,
          envMapIntensity: 1.2,
        })
      );
      shade.rotation.x = Math.PI;
      shade.position.y = wy(122);
      // 内壁：一圈暖色的发光面，灯罩里面是「亮」的，外面才显得是背光的金属
      const inner = new THREE.Mesh(
        new THREE.ConeGeometry(25, 22, 22, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xffc078, side: THREE.BackSide, transparent: true, opacity: 0.85,
        })
      );
      inner.rotation.x = Math.PI;
      inner.position.y = wy(119);
      // 灯泡本身给一点泛光：叠两层半透明球，边缘自然虚掉
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(7.5, 14, 10),
        new THREE.MeshBasicMaterial({ color: 0xffe6b8 })
      );
      bulb.position.y = wy(111);
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(16, 12, 10),
        new THREE.MeshBasicMaterial({
          color: 0xffab5e, transparent: true, opacity: 0.16,
          blending: THREE.AdditiveBlending, depthWrite: false,
        })
      );
      halo.position.y = wy(110);
      g.add(cord, shade, inner, bulb, halo);

      const lamp = new THREE.PointLight(0xffb469, 6200, 660, 2);
      lamp.position.y = wy(106);
      g.add(lamp);
      this.lampLights.push(lamp);

      g.position.set(wx(t.x), 0, wz(t.y));
      scene.add(g);
    }

    // 两扇窗（发光玻璃 + 木框）
    const smallWindows = new THREE.Group();
    scene.add(smallWindows);
    this.smallWindows = smallWindows;
    const winWood = new THREE.MeshStandardMaterial({ color: 0x95432a, roughness: 0.72 });
    const bayTex = harborTexture();
    for (const cx of [232, 396]) {
      const fx = wx(cx);
      const fy = wy(136);
      // 两扇窗使用同一幅海湾全景的相邻区域。
      const view = new THREE.Mesh(
        new THREE.PlaneGeometry(126, 94),
        new THREE.MeshBasicMaterial({ map: bayTex, toneMapped:false })
      );
      const uv = view.geometry.getAttribute('uv');
      for (let i=0; i<uv.count; i++) uv.setX(i, uv.getX(i)/2 + (cx===232 ? 0 : .5));
      view.position.set(fx, fy, WALL_FACE + 0.5);
      smallWindows.add(view);

      // 四边框：中间是空的，这样才像「窗」而不是一块挂在墙上的板
      const top = boxMesh(146, 11, 12, winWood);
      top.position.set(fx, fy + 52, WALL_FACE + 4);
      const bot = boxMesh(146, 11, 12, winWood);
      bot.position.set(fx, fy - 52, WALL_FACE + 4);
      const lf = boxMesh(11, 104, 12, winWood);
      lf.position.set(fx - 67, fy, WALL_FACE + 4);
      const rf = boxMesh(11, 104, 12, winWood);
      rf.position.set(fx + 67, fy, WALL_FACE + 4);
      // 窗台
      const sill = boxMesh(156, 8, 22, M.wood());
      sill.position.set(fx, fy - 60, WALL_FACE + 9);
      smallWindows.add(top, bot, lf, rf, sill);

      // 玻璃：很淡的一层，只负责反光
      const glass = boxMesh(128, 96, 2, new THREE.MeshStandardMaterial({
        color: 0xcfe8ff, roughness: 0.06, metalness: 0.35,
        transparent: true, opacity: 0.16, emissive: 0x28455e, emissiveIntensity: 0.2,
      }));
      glass.position.set(fx, fy, WALL_FACE + 10);
      // 十字窗棂
      const barV = boxMesh(4, 96, 5, winWood);
      barV.position.set(fx, fy, WALL_FACE + 11);
      const barH = boxMesh(128, 4, 5, winWood);
      barH.position.set(fx, fy, WALL_FACE + 11);
      smallWindows.add(glass, barV, barH);
    }

    // 后墙的相框：只剩左边这一块墙了，一块就够，多了反而乱
    for (const [ix, iy, iw, ih, lines] of [
      [122, 150, 66, 48, [{ text: 'SINCE', size: 26 }, { text: '1987', size: 40 }]],
    ]) {
      const fr = boxMesh(iw + 8, ih + 8, 4, M.darkWood());
      fr.position.set(wx(ix), wy(iy), WALL_FACE + 2);
      const paper = new THREE.Mesh(
        new THREE.PlaneGeometry(iw, ih),
        new THREE.MeshBasicMaterial({
          map: signTexture(lines, { bg: '#e6d3ab', fg: '#6b3f22', size: 40 }),
        })
      );
      paper.position.set(wx(ix), wy(iy), WALL_FACE + 5);
      scene.add(fr, paper);
    }

    // 挂钟
    const clockBody = cylMesh(22, 6, new THREE.MeshStandardMaterial({ color: 0xf4e6cc, roughness: 0.6 }));
    clockBody.rotation.x = Math.PI / 2;
    clockBody.position.set(wx(484), wy(158), WALL_FACE + 12);
    scene.add(clockBody);
    const handMat = new THREE.MeshStandardMaterial({ color: 0x1d1412, roughness: 0.6 });
    const handH = boxMesh(3, 13, 2, handMat);
    handH.position.set(0, wy(6), wy(2));
    const handM = boxMesh(2.4, 18, 2, handMat);
    handM.position.set(0, wy(8), wy(2));
    const handPivot = new THREE.Group();
    handPivot.position.set(wx(484), wy(158), WALL_FACE + 16);
    handPivot.add(handH, handM);
    scene.add(handPivot);
    this.hands = { h: handH, m: handM };

    // 外带窗口（墙上的洞 + 暖光 + 灯牌）
    // 窗口内腔：暗色，别发亮 —— 发亮就成了贴在墙上的黄板子
    const hole = boxMesh(108, 92, 6, new THREE.MeshStandardMaterial({
      color: 0x5c3b26, roughness: 0.95, emissive: 0x40200c, emissiveIntensity: 0.5,
    }));
    hole.position.set(wx(86), wy(120), WALL_FACE + 1);
    hole.name = 'takeoutHole';
    scene.add(hole);
    // 腔里的一团暖光：径向渐变 + 叠加混合，看起来像里面亮着一盏灯
    const glowTex = makeTexture(128, (ctx, size) => {
      const g = ctx.createRadialGradient(size * 0.5, size * 0.56, 2, size * 0.5, size * 0.56, size * 0.5);
      g.addColorStop(0, 'rgba(255, 222, 168, 0.95)');
      g.addColorStop(0.42, 'rgba(255, 158, 82, 0.55)');
      g.addColorStop(1, 'rgba(255, 120, 50, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    });
    const holeGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(104, 88),
      new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false })
    );
    holeGlow.position.set(wx(86), wy(128), WALL_FACE + 7);
    scene.add(holeGlow);
    // 窗口里的一条金属取餐台，别让里面完全空
    const innerShelf = boxMesh(92, 5, 16, M.steel());
    innerShelf.position.set(wx(86), wy(92), WALL_FACE + 6);
    scene.add(innerShelf);
    // 木框四条边（中间留空，像个窗口）
    const hTop = boxMesh(126, 10, 14, M.darkWood());
    hTop.position.set(wx(86), wy(166), WALL_FACE + 5);
    const hBot = boxMesh(126, 10, 14, M.darkWood());
    hBot.position.set(wx(86), wy(74), WALL_FACE + 5);
    const hL = boxMesh(10, 96, 14, M.darkWood());
    hL.position.set(wx(28), wy(120), WALL_FACE + 5);
    const hR = boxMesh(10, 96, 14, M.darkWood());
    hR.position.set(wx(144), wy(120), WALL_FACE + 5);
    scene.add(hTop, hBot, hL, hR);
    const takeoutSign = new THREE.Mesh(
      new THREE.PlaneGeometry(96, 34),
      new THREE.MeshBasicMaterial({ map: signTexture([{ text: '外 带 · TAKE OUT', size: 46 }]), transparent: true })
    );
    takeoutSign.position.set(wx(86), wy(176), WALL_FACE + 8);
    scene.add(takeoutSign);

    // 取餐台
    const ledge = boxMesh(120, 26, 34, M.wood());
    ledge.position.set(wx(84), wy(13), wz(315));
    scene.add(ledge);
    const ledgeTop = boxMesh(126, 6, 40, M.wood());
    ledgeTop.position.set(wx(84), wy(29), wz(315));
    scene.add(ledgeTop);

    // 三个纸袋
    for (let i = 0; i < 3; i += 1) {
      const bag = boxMesh(20, 26, 14, new THREE.MeshStandardMaterial({ color: 0xd9a45f, roughness: 0.9 }));
      bag.position.set(wx(60 + i * 24), wy(13 + 26), wz(314));
      scene.add(bag);
    }

    // 点单台：柜体 + 台面 + 招牌
    const counterShadow = blobShadow(430, 120, 0.85);
    counterShadow.position.set(wx(741), 0.6, wz(506));
    scene.add(counterShadow);
    const counterBase = boxMesh(386, 44, 96, M.wood());
    counterBase.position.set(wx(741), wy(22), wz(500));
    counterBase.name = 'counter';
    scene.add(counterBase);
    const counterTopMat = M.counterTop();
    const counterTop = boxMesh(398, 7, 104, counterTopMat);
    counterTop.position.set(wx(741), wy(47), wz(500));
    counterTop.castShadow = true;
    counterTop.receiveShadow = true;
    scene.add(counterTop);

    // 台沿一道黄铜包边：木配黄铜是最省事也最显档次的一对，
    // 顺带给台面一条干净的高光边，柜台不再是一块悬空的木板
    const brass = new THREE.MeshStandardMaterial({
      color: 0xb08a4e, roughness: 0.26, metalness: 0.86, envMapIntensity: 1.45,
    });
    const counterBrass = boxMesh(400, 2.8, 3.6, brass);
    counterBrass.position.set(wx(741), wy(48), wz(500) + wd(52));
    scene.add(counterBrass);

    // 台面细节：正面分格木板 + 金属边条 + 底部踢脚，别再看成一块纯色方块
    const panelMat = new THREE.MeshStandardMaterial({ color: 0x278f81, roughness: 0.8 });
    const panelTrim = new THREE.MeshStandardMaterial({ color: 0xb03a2e, roughness: 0.62 });
    for (let i = 0; i < 5; i += 1) {
      const px = 741 - 148 + i * 74;
      const panel = boxMesh(64, 38, 3, panelMat);
      panel.position.set(wx(px), wy(23), wz(500) + wd(48) + 1);
      const inner = boxMesh(52, 26, 1.6, new THREE.MeshStandardMaterial({ color: 0x34b6a3, roughness: 0.84 }));
      inner.position.set(wx(px), wy(23), wz(500) + wd(48) + 2.6);
      scene.add(panel, inner);
    }
    // 台面下沿一条红腰线，把柜台和地板分开
    const counterStripe = boxMesh(398, 5, 3, panelTrim);
    counterStripe.position.set(wx(741), wy(41), wz(500) + wd(48) + 3);
    scene.add(counterStripe);
    // 台面前沿的金属压条：只做窄窄一条，别铺成一张灰板子把整个台面盖住
    const counterEdge = boxMesh(398, 2.4, 5, M.steel());
    counterEdge.position.set(wx(741), wy(48), wz(500) + wd(50));
    scene.add(counterEdge);
    const counterKick = boxMesh(372, 9, 90, new THREE.MeshStandardMaterial({ color: 0x1a100d, roughness: 0.9 }));
    counterKick.position.set(wx(741), wy(3.5), wz(500));
    scene.add(counterKick);
    // 点单台灯箱：深色底衬 + 暖色字。之前浅金字直接压在奶油色柜板上，几乎看不见
    const signBack = boxMesh(164, 54, 5, new THREE.MeshStandardMaterial({ color: 0x2a1a15, roughness: 0.72 }));
    signBack.position.set(wx(741), wy(27), wz(500) + wd(50) + 2);
    const orderSign = new THREE.Mesh(
      new THREE.PlaneGeometry(150, 46),
      new THREE.MeshBasicMaterial({
        map: signTexture([{ text: '点单台', size: 72 }, { text: 'ORDER HERE', size: 40 }], { fg: '#ffcf8a' }),
        transparent: true,
      })
    );
    orderSign.position.set(wx(741), wy(27), wz(500) + wd(50) + 7.5);
    scene.add(signBack, orderSign);

    // 后厨的灯。原来这里是后墙上的两盏壁灯，墙拆了之后它们没地方挂，
    // 但后厨更需要光：油烟罩下两盏暖光打在灶台上，后墙再补一道冷光，
    // 不锈钢才有「冷反射 + 暖高光」的对比，不然整间是均匀的灰。
    // 位置是关键：原来 z 取的 wz(214)，比灶台正面（wz(246)）还往里 30 个单位，
    // 光从设备背后打过来 —— 台面上反而亮、正面全黑，油烟罩糊成一块黑板。
    // 挪到传菜口正上方（wz(256)），光才从镜头这一侧落在设备正脸上，
    // 而且离传菜台很近，矮墙台面自然被照亮，不用再补第三盏。
    for (const kx of [612, 806]) {
      const glow = new THREE.PointLight(0xffb877, 1250, 300, 2);
      glow.position.set(wx(kx), wy(128), wz(256));
      scene.add(glow);
    }
    // 右端（水槽上方）补一盏很弱的暖光：没有它，瓷砖墙到右半段直接沉成黑，
    // 那一段就变成「一个洞」，而不是墙
    const kitchenFar = new THREE.PointLight(0xffc08a, 430, 260, 2);
    kitchenFar.position.set(wx(910), wy(132), wz(250));
    scene.add(kitchenFar);

    // 冷光只做「不锈钢的反射色」：压得很低，远了就没了，
    // 否则整间后厨会被打成青灰，跟暖木头的餐厅脱节
    const kitchenCool = new THREE.PointLight(0x9fb8ff, 520, 300, 2);
    kitchenCool.position.set(wx(700), wy(150), wz(300));
    scene.add(kitchenCool);

    // 台面物件：一摞盘子 + 调料架（有东西在台面上，柜台才像在用）
    for (let i = 0; i < 3; i += 1) {
      const stack = cylMesh(13, 3, M.cream(), 20);
      stack.position.set(wx(622), wy(50 + i * 4), wz(494));
      scene.add(stack);
    }
    const rack = boxMesh(46, 3, 22, M.darkWood());
    rack.position.set(wx(806), wy(50), wz(486));
    scene.add(rack);
    for (let i = 0; i < 3; i += 1) {
      const bottle = cylMesh(3.6, 14, new THREE.MeshStandardMaterial({
        color: [0xb8362c, 0xf0d9a8, 0x6b8f3a][i], roughness: 0.5,
      }), 10);
      bottle.position.set(wx(794 + i * 13), wy(59), wz(486));
      scene.add(bottle);
    }

    // 收银机
    this.registerGroup = new THREE.Group();
    const reg = boxMesh(34, 24, 26, new THREE.MeshStandardMaterial({ color: 0xc8a24a, roughness: 0.35, metalness: 0.6 }));
    reg.position.set(0, wy(12), 0);
    const regTop = boxMesh(28, 6, 20, M.darkWood());
    regTop.position.set(0, wy(27), 0);
    this.registerGroup.add(reg, regTop);
    this.registerGroup.position.set(wx(880), wy(52), wz(500));
    this.registerGroup.visible = false;
    scene.add(this.registerGroup);

    // 桌子 + 椅子
    this.tableGroups = [];
    const mealTemplate=makeTableMeal();
    const tableTopMat = M.table();
    const tableLegMat = M.darkWood();
    // 椅子：深胡桃木框 + 米色坐垫。原来通体一个棕色，落在同样偏棕的地板上
    // 就只剩个「方块」的轮廓；坐垫提亮之后，椅面与椅背才分得开
    const chairMat = new THREE.MeshStandardMaterial({
      color: 0x6d452c, roughness: 0.58, envMapIntensity: 1.0,
    });
    const chairSeatMat = new THREE.MeshStandardMaterial({
      color: 0xee5b3a, roughness: 0.78, envMapIntensity: 0.7,
    });
    const chairBrass = new THREE.MeshStandardMaterial({
      color: 0xb08a4e, roughness: 0.3, metalness: 0.82, envMapIntensity: 1.3,
    });
    for (const t of TABLES) {
      const g = new THREE.Group();
      // 桌面：木纹圆盘 + 桌沿收边，光从上方扫过去时边缘会有一条细高光
      const top = cylMesh(t.r, 9, tableTopMat, 32);
      top.position.y = wy(30);
      top.castShadow = true;
      top.receiveShadow = true;
      const edge = cylMesh(t.r + 1.8, 3.2, M.lacquer(), 32);
      edge.position.y = wy(26);
      const stem = cylMesh(5, 26, tableLegMat, 12);
      stem.position.y = wy(13);
      const foot = cylMesh(15, 5, tableLegMat, 16);
      foot.position.y = wy(2.5);
      g.add(top, edge, stem, foot);
      // 桌布（买了格纹桌布才显示）：平铺的一层 + 垂下来的一圈
      // 只有平层时，圆形桌布在俯视角度下就是一张圆饼，怎么调格子都像披萨；
      // 加一圈垂边，桌沿有了厚度落差，才一眼读成「桌上铺了布」。
      const clothMat = new THREE.MeshStandardMaterial({
        map: clothTexture(), color: 0xe4d6bb, roughness: 0.95, side: THREE.DoubleSide,
      });
      const cloth = cylMesh(t.r + 3, 3, clothMat, 28);
      cloth.position.y = wy(35);
      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(wy(t.r + 3), wy(t.r + 7), wy(13), 28, 1, true),
        clothMat,
      );
      skirt.position.y = wy(28);
      skirt.castShadow = true;
      const clothGroup = new THREE.Group();
      clothGroup.add(cloth, skirt);
      clothGroup.visible = false;
      g.add(clothGroup);
      g.userData.cloth = clothGroup;

      // 两把吧凳（俯视时圆轮廓才读得出「能坐人」）
      for (const s of [-1, 1]) {
        const stool = makeStool(chairMat, chairSeatMat, chairBrass);
        stool.position.set(s * (t.r + 26), 0, wd(s * 2));
        g.add(stool);
      }

      // 常驻餐具：盘子 / 杯子 / 番茄酱 / 纸巾盒 —— 桌面上有点东西才像营业中
      const ware = new THREE.Group();
      const p1 = cylMesh(12, 2, M.cream(), 18);
      p1.position.set(-13, wy(36), wd(-8));
      const p2 = p1.clone();
      p2.position.set(wd(13), wy(36), wd(9));
      const wareCup = cylMesh(4.2, 9, new THREE.MeshStandardMaterial({ color: 0xf3e7d2, roughness: 0.6 }), 12);
      wareCup.position.set(wd(14), wy(39), wd(-10));
      const ketchup = cylMesh(3.6, 14, new THREE.MeshStandardMaterial({ color: 0xb8362c, roughness: 0.5 }), 12);
      ketchup.position.set(wd(-2), wy(41), wd(13));
      const ketchupCap = cylMesh(2, 4, new THREE.MeshStandardMaterial({ color: 0xf0e6d4, roughness: 0.6 }), 10);
      ketchupCap.position.set(wd(-2), wy(50), wd(13));
      const napkin = boxMesh(16, 5, 12, new THREE.MeshStandardMaterial({ color: 0xe8dcc6, roughness: 0.95 }));
      napkin.position.set(wd(6), wy(37), wd(-14));
      const menuCard = boxMesh(14, 9, 1.6, new THREE.MeshStandardMaterial({ color: 0xf2e2c4, roughness: 0.9 }));
      menuCard.position.set(wd(-16), wy(40), wd(2));
      menuCard.rotation.z = 0.12;
      ware.add(p1, p2, wareCup, ketchup, ketchupCap, napkin, menuCard);
      g.add(ware);

      g.userData.meals=[p1,p2].map(p=>{
        const meal=mealTemplate.clone();
        meal.position.copy(p.position);
        meal.position.y+=wy(1.35);
        meal.visible=false;
        g.add(meal);
        return meal;
      });

      // 脏餐具
      const dishes = new THREE.Group();
      const plate = cylMesh(13, 2.5, M.cream(), 16);
      plate.position.set(-6, wy(36), wd(-4));
      const cup = cylMesh(5, 9, new THREE.MeshStandardMaterial({ color: 0xfff2dd, roughness: 0.7 }), 12);
      cup.position.set(10, wy(38), wd(6));
      dishes.add(plate, cup);
      dishes.visible = false;
      g.add(dishes);
      g.userData.dishes = dishes;

      g.position.set(wx(t.x), 0, wz(t.y));
      scene.add(g);
      const sh = blobShadow(t.r * 2 + 34, t.r * 2 + 30, 0.9);
      sh.position.set(wx(t.x), 0.6, wz(t.y));
      scene.add(sh);
      this.tableGroups.push(g);
    }

    // 家具（按已购显示）
    this.decorGroup = new THREE.Group();
    scene.add(this.decorGroup);

    // 地毯
    this.rug = planeMesh(240, 170, new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 0.98 }));
    this.rug.rotation.x = -Math.PI / 2;
    this.rug.position.set(wx(300), 1.2, wz(540));
    this.rug.visible = false;
    scene.add(this.rug);

    // 绿植
    this.plant = new THREE.Group();
    const pot = cylMesh(16, 22, new THREE.MeshStandardMaterial({ color: 0xb4653f, roughness: 0.9 }), 16);
    pot.position.y = wy(11);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x3f8f5b, roughness: 0.9 });
    for (let i = 0; i < 4; i += 1) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(15 + Math.random() * 6, 12, 10), bushMat);
      leaf.position.set((Math.random() - 0.5) * 22, wy(30 + Math.random() * 26), (Math.random() - 0.5) * 16);
      leaf.castShadow = true;
      this.plant.add(leaf);
    }
    this.plant.add(pot);
    const plantShadow = blobShadow(60, 46, 0.8);
    plantShadow.position.set(wx(884), 0.6, wz(332));
    this.plant.add(plantShadow);
    this.plant.position.set(wx(884), 0, wz(330));
    this.plant.visible = false;
    scene.add(this.plant);

    // 点唱机
    this.jukebox = new THREE.Group();
    const jbBody = boxMesh(46, 74, 34, new THREE.MeshStandardMaterial({ color: 0x7a2a3c, roughness: 0.5 }));
    jbBody.position.y = wy(37);
    const jbGlow = boxMesh(34, 40, 4, new THREE.MeshStandardMaterial({
      color: 0xffd08a, emissive: 0xffb347, emissiveIntensity: 0.45, roughness: 0.4,
    }));
    jbGlow.position.set(0, wy(46), wd(16));
    const jbTop = cylMesh(22, 16, new THREE.MeshStandardMaterial({ color: 0xff8fb1, emissive: 0xff5f8f, emissiveIntensity: 0.3 }), 20);
    jbTop.rotation.x = Math.PI / 2;
    jbTop.position.set(0, wy(78), wd(6));
    this.jukebox.add(jbBody, jbGlow, jbTop);
    const jbShadow = blobShadow(74, 52, 0.85);
    jbShadow.position.set(0, 0.6, 0);
    this.jukebox.add(jbShadow);
    this.jukebox.position.set(wx(505), 0, wz(320));
    this.jukebox.visible = false;
    scene.add(this.jukebox);

    // 卡座沙发：靠背 + 坐垫 + 深色木底座
    this.booth = new THREE.Group();
    const boothMat = new THREE.MeshStandardMaterial({ color: 0x54262a, roughness: 0.92 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xe45039, roughness: 0.95 });
    const boothBase = boxMesh(150, 14, 84, M.darkWood());
    boothBase.position.set(0, wy(7), wd(6));
    const back = boxMesh(150, 46, 12, boothMat);
    back.position.set(0, wy(26), wd(-32));
    const cushion = boxMesh(140, 12, 58, cushionMat);
    cushion.position.set(0, wy(20), wd(2));
    const armL = boxMesh(10, 26, 70, boothMat);
    armL.position.set(wd(-70), wy(20), wd(4));
    const armR = armL.clone();
    armR.position.x = wd(70);
    this.booth.add(boothBase, back, cushion, armL, armR);
    // 靠背上的分缝：从「一块红砖」变成能认出是卡座
    for (const dx of [-46, 0, 46]) {
      const seam = boxMesh(3, 40, 2, M.darkWood());
      seam.position.set(wd(dx), wy(26), wd(-38));
      this.booth.add(seam);
    }
    // 卡座前的小圆桌：有了桌子才像「座位区」，不然像一张床
    const btTop = cylMesh(30, 7, M.wood(), 24);
    btTop.position.set(0, wy(30), wd(46));
    const btStem = cylMesh(4, 24, M.darkWood(), 12);
    btStem.position.set(0, wy(12), wd(46));
    const btPlate = cylMesh(9, 2, M.cream(), 14);
    btPlate.position.set(wd(-8), wy(34), wd(44));
    const btCup = cylMesh(4, 8, M.cream(), 10);
    btCup.position.set(wd(9), wy(36), wd(50));
    this.booth.add(btTop, btStem, btPlate, btCup);
    const boothShadow = blobShadow(180, 110, 0.8);
    boothShadow.position.set(0, 0.6, wd(6));
    this.booth.add(boothShadow);
    this.booth.position.set(wx(646), 0, wz(310));
    this.booth.visible = false;
    scene.add(this.booth);

    // 霓虹招牌 / 汉堡海报（贴墙）
    this.neon = new THREE.Mesh(
      new THREE.PlaneGeometry(76, 38),
      new THREE.MeshBasicMaterial({
        map: signTexture([{ text: 'BURGERIA', size: 82 }], { fg: '#ff6fa5' }),
        // 这里不能用 transparent 混合：同一张贴图（透明底 + 单行字）
        // 走 alpha 混合这条路上屏后什么都不剩，改成 alphaTest 裁掉底色就正常。
        // 代价是不能再用 opacity 做呼吸，改成让 color 明暗起伏（见 render）
        transparent: false, alphaTest: 0.03, toneMapped: false,
      })
    );
    // 贴墙试了三处都不成：后厨瓷砖墙上半被油烟罩（40 单位进深）的背面剪影吃掉，
    // 餐厅后墙左端被酒架和窗吃掉。所以改成「立在点单台上的灯牌」——
    // 离镜头近、一定看得见，也是汉堡店柜台上最常见的那种小霓虹
    this.neon.position.set(wx(806), wy(70), wz(500) - wd(8));
    const neonBase = boxMesh(58, 4, 10, M.blackSteel());
    neonBase.position.set(wx(806), wy(50), wz(500) - wd(8));
    this.neon.visible = false;
    this.neonBase = neonBase;
    scene.add(neonBase, this.neon);

    this.poster = new THREE.Mesh(
      new THREE.PlaneGeometry(48, 60),
      new THREE.MeshBasicMaterial({
        map: signTexture([{ text: '🍔', size: 96 }, { text: 'BEST', size: 40 }], { fg: '#ffd9a0' }),
        transparent: true,
      })
    );
    this.poster.position.set(wx(932), wy(92), wz(150) + 26);
    this.poster.visible = false;
    scene.add(this.poster);

    // 落地窗（墙面大玻璃）
    this.bigWindow = new THREE.Group();
    const bwFrame = boxMesh(196, 138, 8, M.darkWood());
    const bwGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 124),
      new THREE.MeshStandardMaterial({
        map: bayTex, emissiveMap: bayTex, emissive: 0xffffff, emissiveIntensity: 0.48,
        roughness: 0.2, side: THREE.DoubleSide,
      })
    );
    const bwBarV = boxMesh(4, 124, 3, M.darkWood());
    const bwBarH = boxMesh(180, 4, 3, M.darkWood());
    bwGlass.position.z = wd(4);
    bwBarV.position.z = wd(6);
    bwBarH.position.z = wd(6);
    this.bigWindow.add(bwFrame, bwGlass, bwBarV, bwBarH);
    this.bigWindow.position.set(wx(314), wy(146), WALL_FACE + 4);
    this.bigWindow.visible = false;
    scene.add(this.bigWindow);

    // 吊灯
    this.lamp = new THREE.Group();
    const cord = boxMesh(2, 46, 2, M.blackSteel());
    cord.position.y = wy(-23);
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(24, 20, 20, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide })
    );
    shade.position.y = wy(-56);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(6, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffe0b0 }));
    bulb.position.y = wy(-64);
    const beam = boxMesh(120, 6, 8, new THREE.MeshStandardMaterial({ color: 0x2a1a16, roughness: 0.9 }));
    beam.position.y = wy(6);
    this.lamp.add(cord, shade, bulb, beam);
    this.lamp.position.set(wx(430), wy(206), wz(372));
    this.lamp.visible = false;
    const lampLight = new THREE.PointLight(0xffc078, 0, 700, 2);
    lampLight.position.set(0, wy(-70), 0);
    this.lamp.add(lampLight);
    this.lamp.userData.light = lampLight;
    scene.add(this.lamp);

    // 门口地垫
    const mat = planeMesh(96, 44, new THREE.MeshStandardMaterial({ color: 0x2c2320, roughness: 1 }));
    mat.rotation.x = -Math.PI / 2;
    mat.position.set(wx(470), 1.2, wz(716));
    scene.add(mat);

    // 厨师（吧台后）
    this.chef = this.buildChef();
    this.chef.position.set(wx(801), 0, wz(432));
    this.chef.scale.setScalar(1.49);
    scene.add(this.chef);

    // 顾客池
    this.customerRoot = new THREE.Group();
    scene.add(this.customerRoot);

    return scene;
  }

  buildChef() {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf6efe4, roughness: 0.85 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xe8b48d, roughness: 0.85 });

    const body = cylMesh(16, 40, white, 18);
    body.position.y = wy(32);
    const head = new THREE.Mesh(new THREE.SphereGeometry(12, 20, 16), skin);
    head.position.y = wy(62);
    head.castShadow = true;
    const hatBase = cylMesh(13, 8, white, 16);
    hatBase.position.y = wy(74);
    const hatPuff = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), white);
    hatPuff.position.y = wy(84);
    hatPuff.scale.y = 0.8;
    const apron = boxMesh(26, 26, 4, new THREE.MeshStandardMaterial({ color: 0xd9cbb5, roughness: 0.9 }));
    apron.position.set(0, wy(26), wd(13));
    g.add(body, head, hatBase, hatPuff, apron);
    return g;
  }

  /** 每次渲染前同步动态物体 */
  syncLobby(restaurant) {
    const decor = this.game.decor || {};

    this.registerGroup.visible = !!decor.register;
    this.plant.visible = !!decor.plant;
    this.jukebox.visible = !!decor.jukebox;
    this.booth.visible = !!decor.booth;
    this.rug.visible = !!decor.rug;
    this.neon.visible = !!decor.neon;
    this.neonBase.visible = this.neon.visible;
    this.poster.visible = !!decor.poster;
    this.bigWindow.visible = !!decor.window;
    if (this.smallWindows) this.smallWindows.visible = !decor.window;
    this.lamp.visible = !!decor.lamp;
    if (this.lamp.userData.light) {
      this.lamp.userData.light.intensity = decor.lamp ? 260 : 0;
    }

    // 桌布 / 脏餐具
    TABLES.forEach((t, i) => {
      const g = this.tableGroups[i];
      if (!g) return;
      g.userData.cloth.visible = !!decor.plaid;
      const dirty = restaurant.seats.some((s) => s.table === t && s.dirty > 0);
      g.userData.dishes.visible = dirty;
      for(const [k,meal] of g.userData.meals.entries()){
        const guest=restaurant.walkers.find(w=>w.stage==='eat' && w.seat?.table===t && w.seat.face===(k?-1:1));
        meal.visible=!!guest;
        if (guest) meal.scale.setScalar(guest.eating < 2.5 ? 0.58 : guest.eating < 5 ? 0.8 : 1);
      }
    });

    // 挂钟
    const t = restaurant.time || 0;
    if (this.hands) {
      this.hands.h.rotation.z = -(((t / 60) % 12) / 12) * Math.PI * 2;
      this.hands.m.rotation.z = -((t % 60) / 60) * Math.PI * 2;
    }

    // 顾客
    const walkers = restaurant.walkers;
    while (this.customerPool.length < walkers.length) {
      const mesh = this.makeCustomer();
      this.customerRoot.add(mesh);
      this.customerPool.push(mesh);
    }
    this.customerPool.forEach((mesh, i) => {
      const w = walkers[i];
      if (!w) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      // 外观必须和小票头像一致：肤色 / 发色 / 衣服 / 发型都取同一份 customer 数据
      const c = w.customer || {};
      const u = mesh.userData;
      u.matShirt.color.set(c.shirt || '#4a86c9');
      u.matSkin.color.set(c.skin || '#e8b48d');
      u.matHair.color.set(c.hair || '#3b2a22');
      // 发型：0 短发 / 1 中分 / 2 长发 / 3 丸子头
      const hs = c.hairstyle ?? 0;
      u.cap.visible = true;
      u.tail.visible = hs === 2;
      u.bun.visible = hs === 3;
      if (u.glb) {
        u.fringe.visible = hs===1 || hs===2;
        u.visor.visible = c.kind==='student';
        u.visor.material.color.copy(u.matShirt.color);
        u.glasses.visible = c.kind==='critic'||c.kind==='regular'||c.face===2;
        u.cap.scale.set(1.06,1.17,1.05);
      } else if (hs === 1) u.cap.scale.set(1.0, 1.14, 1.0);
      else if (hs === 2) u.cap.scale.set(1.05, 1.02, 1.09);
      else u.cap.scale.set(1.02, 1.05, 1.02);

      mesh.position.set(wx(w.x), 0, wz(w.y));

      const walking = w.stage === 'enter' || w.stage === 'toSeat' || w.stage === 'leave'
        || Math.hypot((w.tx ?? w.x) - w.x, (w.ty ?? w.y) - w.y) > 4;
      const sit = w.stage === 'eat';
      const bob = walking ? Math.abs(Math.sin(w.walkPhase)) * 4.1 : (sit ? 0 : Math.sin(w.t * 2.2) * 0.7);
      mesh.position.y = wy(bob);
      if (u.head) {
        u.head.rotation.x = sit ? Math.sin(w.t*3.2)*.10 : -.12;
        u.head.rotation.y = walkLook(w);
      }

      // 朝向：走路朝移动方向，站定朝柜台（背对镜头略侧身），坐下朝桌心
      let yawTarget;
      if (sit && w.seat) {
        yawTarget = (w.seat.face || 1) > 0 ? Math.PI * 0.52 : -Math.PI * 0.52;
      } else if (w.stage === 'ordering') {
        yawTarget = this.game.serving ? -.15 : Math.PI * .83;
      } else if (w.stage === 'queue' || w.stage === 'order_chat') {
        yawTarget = Math.PI * 0.87;
      } else if (w.stage === 'enter' || w.stage === 'leave') {
        yawTarget = w.stage === 'enter' ? Math.PI : 0;
      } else {
        const dx = (w.tx ?? w.x) - w.x;
        const dz = ((w.ty ?? w.y) - w.y) / COS;
        yawTarget = Math.hypot(dx, dz) > 3 ? Math.atan2(dx, dz) : Math.PI * 0.87;
      }
      // 平滑转身，避免一帧内甩头
      let diff = yawTarget - (u.yaw ?? yawTarget);
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      u.yaw = (u.yaw ?? yawTarget) + diff * 0.16;
      mesh.rotation.y = u.yaw;

      const legSwing = walking ? Math.sin(w.walkPhase) * 0.44 : 0;
      // 程序化模型给的是 Group（子节点是两条腿），Blender 模型直接给的两根枢轴
      const legs = u.legs.isGroup ? u.legs.children : u.legs;
      legs.forEach((leg, k) => {
        leg.rotation.x = k === 0 ? legSwing : -legSwing;
      });
      if (u.armL) u.armL.rotation.x = -legSwing * 0.8;
      if (u.armR) u.armR.rotation.x = sit ? -1.33-.55*Math.cos(w.t*3.2) : legSwing * 0.8;
      let variation = 0;
      for (const char of String(w.id ?? '')) variation = (variation * 31 + char.charCodeAt(0)) >>> 0;
      const scale = CUSTOMER_SCALE * (0.96 + (variation % 9) * 0.01);
      mesh.scale.set(scale, sit ? scale * 0.92 : scale, scale);
    });

    // 通过真实的营业时钟驱动动作。
    if(this.chefModel) this.chefModel.position.y=wy(Math.sin(t*1.6)*.5);
    if(this.miso) {
      poseMiso(this.miso, t, restaurant.walkers.some(w=>w.stage==='order_chat'),
        this.game.grill.some(Boolean), this.chefArms);
    }

    // 霓虹呼吸
    if (this.neon.visible) {
      const pulse = 0.75 + Math.sin((restaurant.time || 0) * 2.4) * 0.18;
      this.neon.material.color.setScalar(pulse / 0.9);
    }
  }

  /* ---------------------------------------------------------- 厨房烤盘 */

  buildGrill() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#1b1214');
    scene.environment = this.env;
    scene.environmentIntensity = 0.7;

    scene.add(new THREE.HemisphereLight(0xffedce, 0xf1c7b5, 1.38));

    const key = new THREE.DirectionalLight(0xffd9a8, 1.45);
    key.position.set(wx(500), wy(700), wz(60));
    key.target.position.set(wx(616), 0, wz(215));
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -420;
    key.shadow.camera.right = 420;
    key.shadow.camera.top = 420;
    key.shadow.camera.bottom = -420;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 2600;
    key.shadow.bias = -0.0015;
    scene.add(key, key.target);

    // 冷色补光：让钢板保持金属冷调，不被暖光染成木板
    const coolFill = new THREE.DirectionalLight(0x9fc4ff, 0.4);
    coolFill.position.set(wx(900), wy(600), wz(1500));
    coolFill.target.position.set(wx(616), wy(20), wz(215));
    scene.add(coolFill, coolFill.target);

    const rimLight = new THREE.PointLight(0xff7a24, 380, 1600, 2);
    rimLight.position.set(wx(616), wy(60), wz(300));
    scene.add(rimLight);
    this.grillLight = rimLight;

    // 台面
    const bench = boxMesh(600, 26, 250, new THREE.MeshStandardMaterial({ color: 0x2e1e1a, roughness: 0.82 }));
    bench.position.set(wx(616), wy(-6), wz(215));
    bench.receiveShadow = true;
    scene.add(bench);

    // 金属烤盘本体（钢板拉丝贴图，别让它变成一块米色木板）
    const slabMat = new THREE.MeshStandardMaterial({
      map: grateTexture(), color: 0xdfe6ef, roughness: 0.3, metalness: 0.6,
    });
    const slab = boxMesh(520, 16, 196, slabMat);
    slab.position.set(wx(616), wy(8), wz(215));
    slab.receiveShadow = true;
    slab.name = 'grillSlab';
    scene.add(slab);

    // 四周挡边
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x8e949b, roughness: 0.34, metalness: 0.66 });
    const rimH = 22;
    const rimY = wy(8 + rimH / 2);
    const rimT = 8;
    const rimFront = boxMesh(520 + rimT * 2, rimH, rimT, rimMat);
    rimFront.position.set(wx(616), rimY, wz(215 + 98));
    const rimBack = rimFront.clone();
    rimBack.position.z = wz(215 - 98);
    const rimLeft = boxMesh(rimT, rimH, 196, rimMat);
    rimLeft.position.set(wx(616 - 260), rimY, wz(215));
    const rimRight = rimLeft.clone();
    rimRight.position.x = wx(616 + 260);
    scene.add(rimFront, rimBack, rimLeft, rimRight);

    // 加热丝：烤位上下各两根，随热度发光
    this.coils = [];
    const coilMat = () => new THREE.MeshStandardMaterial({
      color: 0x532913, emissive: 0xff4d0a, emissiveIntensity: 0.18, roughness: 0.5, metalness: 0.5,
    });
    for (const cy of [140, 162, 278, 300]) {
      const coil = boxMesh(464, 2, 3, coilMat());
      coil.position.set(wx(616), wy(17), wz(cy));
      scene.add(coil);
      this.coils.push(coil);
    }

    // 4 个烤位：钢圈 + 内凹的暗槽
    this.slots = [];
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x8b9098, roughness: 0.4, metalness: 0.6 });
    const wellMat = new THREE.MeshStandardMaterial({ color: 0x1d1512, roughness: 0.85, metalness: 0.2 });
    for (let i = 0; i < GRILL_SLOTS; i += 1) {
      const x = slotX(i);
      const seat = cylMesh(50, 2.5, seatMat, 30);
      seat.position.set(wx(x), wy(16.4), wz(220));
      const well = cylMesh(45, 2, wellMat, 30);
      well.position.set(wx(x), wy(17.2), wz(220));
      scene.add(seat, well);
      this.slots.push(seat);
    }

    // 肉饼网格：圆饼 + 三道炙烤痕
    this.patties = [];
    const markMat = new THREE.MeshStandardMaterial({ color: 0x6b3520, roughness: 1 });
    for (let i = 0; i < GRILL_SLOTS; i += 1) {
      const g = new THREE.Group();
      const meat = cylMesh(32, 11, new THREE.MeshStandardMaterial({ color: 0xd18a7a, roughness: 0.85 }), 30);
      meat.castShadow = true;
      g.add(meat);
      for (const [k, len] of [[-13, 54], [0, 60], [13, 54]]) {
        const mark = boxMesh(len, 1.4, 4, markMat);
        mark.position.set(0, wy(5.6), wd(k));
        mark.rotation.y = 0.42;
        g.add(mark);
      }
      g.userData.meat = meat;
      g.position.set(wx(slotX(i)), wy(24), wz(220));
      g.visible = false;
      scene.add(g);
      this.patties.push({ group: g, meat, flip: 0, wasFlipped: false });
    }


    return scene;
  }

  syncGrill(game) {
    const heat = Math.max(0, Math.min(1.4, game.fx?.heat || 0));
    for (const coil of this.coils) {
      coil.material.emissiveIntensity = 0.3 + heat * 0.45 + Math.sin(this.clock * 4) * 0.04;
    }
    if (this.grillLight) this.grillLight.intensity = 180 + heat * 340;

    for (let i = 0; i < GRILL_SLOTS; i += 1) {
      const slot = this.patties[i];
      const patty = game.grill?.[i];
      if (!patty) {
        slot.group.visible = false;
        slot.wasFlipped = false;
        continue;
      }
      slot.group.visible = true;
      const cook = patty.flipped ? patty.b : patty.a;
      // 生 → 熟：粉红 → 焦褐
      const c = new THREE.Color();
      c.set('#e8a08e').lerp(new THREE.Color('#5a2f1c'), Math.min(1, cook / 1.05));
      if (cook > 1.15) c.lerp(new THREE.Color('#1d120c'), Math.min(1, (cook - 1.15) * 2));
      slot.meat.material.color.copy(c);
      slot.meat.material.emissive.set('#ff5a1e');
      slot.meat.material.emissiveIntensity = patty.flipped ? 0.06 : 0.16 * heat;

      // 翻面：转 180°
      const target = patty.flipped ? Math.PI : 0;
      if (Math.abs(slot.flip - target) > 0.01) {
        slot.flip += (target - slot.flip) * Math.min(1, 0.18);
      } else {
        slot.flip = target;
      }
      slot.group.rotation.x = slot.flip;
      // 翻面时抬高一点，像被铲起来
      slot.group.position.y = wy(24 + Math.sin(slot.flip) * 14);
    }
  }

  /* ---------------------------------------------------------- 装配台（后厨现场） */

  /**
   * 装配台不是另画一块 UI，而是**直接取景后厨模型**：
   * kitchen.glb 是按屏幕像素建的，所以只要把相机取景框裁到传菜口那一段，
   * 汉堡就真的摆在后厨的出餐盘上 —— 不缩放、不位移，和 2D 版 1:1 同源。
   */
  buildPreps() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#100b0d');
    scene.environment = this.env;
    scene.environmentIntensity = 0.6;

    scene.add(new THREE.HemisphereLight(0xfff5dd, 0xffd4b1, 1.72));

    // 主光从镜头右上前方压下来，让不锈钢台沿有高光、汉堡有立体感
    const key = new THREE.DirectionalLight(0xffe4bb, 1.9);
    key.position.set(wx(520), wy(520), wz(120));
    key.target.position.set(wx(PREP_BASE.x), wy(PREP_BASE.h), wz(PREP_BASE.y));
    if (this.shadows) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      const sc = key.shadow.camera;
      sc.left = -260; sc.right = 260; sc.top = 260; sc.bottom = -260;
      sc.near = 1; sc.far = 1600;
      key.shadow.bias = -0.0015;
      key.shadow.normalBias = 0.6;
    }
    scene.add(key, key.target);

    // 油烟罩下那盏暖光：酱色 / 肉色在冷补光下发灰，这里必须有暖光压住
    const warm = new THREE.PointLight(0xffb469, 620, 520, 2);
    warm.position.set(wx(PREP_BASE.x), wy(126), wz(232));
    scene.add(warm);
    // 正面极轻的补光，只为了让食材背面不至于死黑
    const fill = new THREE.DirectionalLight(0xd1eeff, 0.67);
    fill.position.set(wx(760), wy(300), wz(760));
    fill.target.position.set(wx(PREP_BASE.x), wy(PREP_BASE.h), wz(PREP_BASE.y));
    scene.add(fill, fill.target);

    // 传菜口上放一块木砧板：汉堡有个明确的落点，不然在暗场里像浮着
    const board = new THREE.Mesh(
      new THREE.CylinderGeometry(PREP_R * 1.32, PREP_R * 1.28, wy(5), 34),
      new THREE.MeshStandardMaterial({ map: counterTopTexture(), color: 0xb08a62, roughness: 0.62, metalness: 0.05 })
    );
    board.castShadow = this.shadows;
    board.receiveShadow = true;
    board.position.set(wx(PREP_BASE.x), wy(PREP_BASE.h - 2.6), wz(PREP_BASE.y));
    board.name = 'prepBoard';
    scene.add(board);
    const boardRim = new THREE.Mesh(
      new THREE.TorusGeometry(PREP_R * 1.3, 1.6, 8, 34),
      new THREE.MeshStandardMaterial({ color: 0x6b4a30, roughness: 0.7 })
    );
    boardRim.rotation.x = Math.PI / 2;
    boardRim.position.set(wx(PREP_BASE.x), wy(PREP_BASE.h - 1.2), wz(PREP_BASE.y));
    scene.add(boardRim);

    // 台面上的一圈暗影：汉堡下面没有这道影子会像贴纸浮着
    const ground = blobShadow(150, 90, 0.6);
    ground.position.set(wx(PREP_BASE.x), wy(PREP_BASE.h) + 0.4, wz(PREP_BASE.y));
    scene.add(ground);

    // 砧板上方补一盏很近的暖光：让面包的焦色和酱色在暗场里立住
    const closeWarm = new THREE.PointLight(0xffc07a, 240, 260, 2);
    closeWarm.position.set(wx(PREP_BASE.x + 40), wy(PREP_BASE.h + 70), wz(PREP_BASE.y + 30));
    scene.add(closeWarm);

    // 汉堡：每次栈变化才重建（见 syncAssembly）
    this.prepBurger = new THREE.Group();
    scene.add(this.prepBurger);
    this.prepTopH = PREP_BASE.h;

    return scene;
  }

  /** 单层配料的 3D 形状与厚度（厚度按「屏幕上几像素」写，和 2D 叠层同尺） */
  makePrepLayer(type, layer) {
    const g = new THREE.Group();
    const color = LAYERS[type]?.color || '#cccccc';
    const mat = (c = color, rough = 0.72, metal = 0.04) => new THREE.MeshStandardMaterial({
      color: new THREE.Color(c), roughness: rough, metalness: metal,
    });
    const add = (geo, m, y = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.y = wy(y);
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = false;
      g.add(mesh);
      return mesh;
    };

    switch (type) {
      case 'bun_bottom': {
        add(new THREE.CylinderGeometry(PREP_R, PREP_R * 0.96, wy(11.5), 28), mat('#e3aa6a', 0.78), 5.75);
        add(new THREE.TorusGeometry(PREP_R * 0.93, 1.9, 8, 28), mat('#c8863f', 0.82), 11);
        break;
      }
      case 'bun_top': {
        const dome = new THREE.SphereGeometry(PREP_R, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
        dome.scale(1, 0.6, 1);
        add(dome, mat('#efbd72', 0.72), 0);
        add(new THREE.TorusGeometry(PREP_R * 0.97, 1.9, 8, 28), mat('#d49a52', 0.8), 0.4);
        break;
      }
      case 'patty': {
        const cook = layer.cook ?? 0.9;
        const c = new THREE.Color('#e0a08e').lerp(new THREE.Color('#55301d'), clamp01(cook / 1.1));
        add(new THREE.CylinderGeometry(PREP_R * 0.92, PREP_R * 0.94, wy(11.5), 26), mat(c.getStyle(), 0.86), 5.75);
        break;
      }
      case 'cheese': {
        // 方片芝士：转 30°，四角从肉饼边上支出来才像「一片」
        const slice = add(new THREE.BoxGeometry(PREP_R * 1.62, wy(3.4), wd(PREP_R * 1.42)), mat('#f6b52e', 0.5), 1.7);
        slice.rotation.y = 0.5;
        break;
      }
      case 'lettuce': {
        add(new THREE.CylinderGeometry(PREP_R * 1.04, PREP_R * 0.98, wy(4), 30), mat('#5aa83f', 0.85), 2);
        // 边缘的荷叶边：压扁的小球，别做成一颗颗绿豆
        for (let i = 0; i < 12; i += 1) {
          const a = (i / 12) * Math.PI * 2;
          const ruff = new THREE.Mesh(new THREE.SphereGeometry(PREP_R * 0.15, 10, 8), mat('#79c85a', 0.85));
          ruff.position.set(Math.cos(a) * PREP_R * 1.0, wy(2.4), Math.sin(a) * wd(PREP_R * 1.0));
          ruff.scale.set(1.15, 0.42, 1.15);
          ruff.castShadow = this.shadows;
          g.add(ruff);
        }
        break;
      }
      case 'tomato': {
        add(new THREE.CylinderGeometry(PREP_R * 0.85, PREP_R * 0.87, wy(5.6), 26), mat('#d43f31', 0.62), 2.8);
        break;
      }
      case 'onion': {
        for (let i = 0; i < 2; i += 1) {
          const ring = add(new THREE.TorusGeometry(PREP_R * (0.62 - i * 0.16), 3.4, 8, 24), mat('#d9b8e8', 0.6), 2.6 + i * 0.6);
          ring.rotation.x = Math.PI / 2;
        }
        break;
      }
      case 'pickle': {
        for (const dx of [-0.52, 0, 0.52]) {
          const p = add(new THREE.CylinderGeometry(PREP_R * 0.25, PREP_R * 0.25, wy(4.4), 16), mat('#8dbb46', 0.68), 2.2);
          p.position.x = dx * PREP_R;
        }
        break;
      }
      case 'bacon': {
        for (const [dz, rot] of [[-0.3, 0.12], [0.3, -0.1]]) {
          const strip = add(new THREE.BoxGeometry(PREP_R * 1.9, wy(3.2), wd(PREP_R * 0.5)), mat('#b8503a', 0.7), 1.6);
          strip.position.z = wd(dz * PREP_R);
          strip.rotation.y = rot;
        }
        break;
      }
      case 'mushroom': {
        for (const dx of [-0.5, 0, 0.5]) {
          const m = add(new THREE.CylinderGeometry(PREP_R * 0.28, PREP_R * 0.24, wy(4.6), 14), mat('#b8936a', 0.8), 2.3);
          m.position.x = dx * PREP_R;
          const cap = new THREE.Mesh(new THREE.SphereGeometry(PREP_R * 0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat('#c9ab86', 0.8));
          cap.position.set(dx * PREP_R, wy(5.6), 0);
          cap.scale.setScalar(1);
          g.add(cap);
        }
        break;
      }
      case 'jalapeno': {
        for (const dx of [-0.45, -0.15, 0.15, 0.45]) {
          const r = add(new THREE.TorusGeometry(PREP_R * 0.16, 2.6, 8, 14), mat('#4fa83f', 0.62), 2.4);
          r.rotation.x = Math.PI / 2;
          r.position.x = dx * PREP_R;
        }
        break;
      }
      case 'pineapple': {
        add(new THREE.CylinderGeometry(PREP_R * 0.78, PREP_R * 0.78, wy(4.4), 24), mat('#f2d14a', 0.6), 2.2);
        break;
      }
      case 'egg': {
        add(new THREE.CylinderGeometry(PREP_R * 0.9, PREP_R * 0.86, wy(3.2), 26), mat('#fbf6e6', 0.66), 1.6);
        const yolk = add(new THREE.SphereGeometry(PREP_R * 0.3, 14, 10), mat('#f6b93b', 0.5), 3.2);
        yolk.scale.y = 0.6;
        yolk.position.x = PREP_R * 0.1;
        break;
      }
      case 'sauce':
      case 'truffle': {
        // 挤出来的酱是一条**弯弯曲曲的线**，覆盖度 = 这条线有多长
        const cov = clampNum(layer.coverage ?? 0.86, 0.08, 1);
        const span = PREP_R * 0.86 * cov;
        const pts = [];
        for (let i = 0; i <= 8; i += 1) {
          const t = i / 8;
          pts.push(new THREE.Vector3(
            -span + span * 2 * t,
            0,
            Math.sin(t * Math.PI * 3.1) * PREP_R * 0.36,
          ));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeG = new THREE.TubeGeometry(curve, 40, PREP_R * (type === 'sauce' ? 0.085 : 0.095), 7, false);
        add(tubeG, mat(color, 0.34), 3.2);
        break;
      }
      default: {
        add(new THREE.CylinderGeometry(PREP_R * 0.9, PREP_R * 0.9, wy(4), 24), mat(color, 0.7), 2);
      }
    }
    // 落点偏移：拖到偏左 / 偏右，整层就真的歪在那儿
    const off = clampNum(layer.offset ?? 0, -1, 1);
    g.position.x = wx(PREP_BASE.x + off * PREP_R * 0.34);
    g.position.z = wz(PREP_BASE.y) + wd(off * 3);
    return g;
  }

  // makePrepLayer owns these meshes. The kitchen behind the burger shares
  // its GLB assets with the lobby and must not be disposed here.
  trimAssembly(count) {
    const layers = this.prepBurger.children;
    while (layers.length > count) {
      const old = layers.at(-1);
      this.prepBurger.remove(old);
      old.traverse(o => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        o.material.dispose();
      });
    }
  }

  /** 保留未变化的底层，只重建从第一处变化到顶部的配料。 */
  syncAssembly(game) {
    const stack = game.stack || [];
    const live = game.drag?.mode === 'squeeze' ? game.drag : null;
    const layers = this.prepBurger.children;
    const length = 1 + stack.length + (live ? 1 : 0);
    let h = PREP_BASE.h;
    for (let i = 0; i < length; i++) {
      const preview = i > stack.length;
      const layer = i === 0 ? { type: 'bun_bottom' } : preview ? live : stack[i - 1];
      const key = preview
        ? 'preview:' + layer.type + ':' + Math.round(layer.coverage * 20)
        : [layer.type, layer.offset, layer.coverage, layer.cook].join(':');
      if (layers[i]?.userData.prepKey !== key) {
        this.trimAssembly(i);
        const group = this.makePrepLayer(layer.type, layer);
        group.userData.prepKey = key;
        group.position.y = wy(h);
        if (preview) group.traverse(o => {
          if (o.isMesh) {
            o.material.transparent = true;
            o.material.opacity = 0.8;
          }
        });
        this.prepBurger.add(group);
      }
      h += this.layerHeight(layer.type);
    }
    this.trimAssembly(length);
    this.prepTopH = h;
  }

  /** 装配台 3D 窗口（画进 board 左侧那块） */
  renderAssembly(ctx, game, rect) {
    this.clock += 1 / 60;
    this.frame(PREP_VIEW);
    this.syncAssembly(game);
    this.renderer.render(this.preps, this.camera);
    this.copyStation(ctx,rect);
  }

  /**
   * 汉堡底座的屏幕位置（**窗口内局部坐标**，调用方加上窗口原点即可）。
   * 2D 的落点判定、层号、挤酱轨迹都跟着这个点走，所以 2D / 3D 永远对得上。
   */
  assemblyAnchor() {
    const p = this.project(PREP_BASE.x, PREP_BASE.y, PREP_BASE.h);
    return { x: p.x, y: p.y, r: PREP_R, x2d: PREP_BASE.x };
  }

  /** 叠了这些层之后，汉堡顶端的屏幕 y（局部坐标）。下层堡也算一层，不然落点会贴在台面上 */
  stackTopY(layers) {
    const a = this.assemblyAnchor();
    let h = PREP_LAYER_H.bun_bottom;
    for (const l of layers) h += PREP_LAYER_H[l.type] ?? 6;
    return a.y - h;
  }

  /** 某层在屏幕上占多高（2D 的层号要贴着 3D 模型往上排，得有同一张表） */
  layerHeight(type) {
    return PREP_LAYER_H[type] ?? 6;
  }

  /** 装配台窗口在 board 里的位置（宽高和取景框一致，比例不会拉变形） */
  prepRect(board) {
    return { x: board.x + 2, y: board.y + 2, w: PREP_VIEW.w, h: PREP_VIEW.h };
  }

  /* ---------------------------------------------------------- 对外渲染 */

  renderLobby(ctx, restaurant) {
    this.clock += 1 / 60;
    this.frame({ x: 0, y: 0, w: 1280, h: 760 });
    this.syncLobby(restaurant);
    this.renderer.render(this.lobby, this.camera);
    ctx.drawImage(this.canvas, 0, 0, 1280, 760);
  }

  renderGrill(ctx, game, rect) {
    this.clock += 1 / 60;
    this.frame(rect);
    this.syncGrill(game);
    this.renderer.render(this.grill, this.camera);
    this.copyStation(ctx,rect);
  }

  /** 3D 烤位中心（屏幕坐标），让 2D 的熟度弧、点击热区跟着 3D 走 */
  grillSlotPos(i) {
    const p = this.project(slotX(i), SLOT_CY, 0);
    const rect = this.frameRect;
    return { x: rect.x + p.x, y: rect.y + p.y };
  }

  dispose() {
    this.renderer.dispose();
  }
}

