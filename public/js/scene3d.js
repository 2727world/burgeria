/**
 * three.js 3D 场景
 * ---------------------------------------------------------------
 * 两套子场景：
 *   1) lobby —— 整间店面的 3D 实体（地板 / 墙面 / 吧台 / 桌椅 / 外带窗口 / 家具 / 顾客）
 *   2) grill —— 厨房烤盘，真实的金属盘 + 加热丝 + 可翻面的肉饼网格
 *
 * 坐标系刻意和 2D 美术对齐：所有尺寸都按「屏幕像素」书写，
 * x 方向 1:1，纵深除以 cos(倾角)、高度除以 sin(倾角)，
 * 于是站在 (x, y) 的三维物体投影回来仍落在 (x, y)，2D 的气泡、耐心条、
 * 点击热区可以原样复用，不需要再维护一套坐标。
 */
import * as THREE from '../vendor/three.module.js';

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

const TABLES = [
  { x: 300, y: 352, r: 46, zone: 'window' },
  { x: 452, y: 330, r: 42, zone: 'window' },
  { x: 330, y: 540, r: 48, zone: 'hall' },
  { x: 140, y: 640, r: 46, zone: 'hall' },
  { x: 300, y: 704, r: 42, zone: 'hall' },
];

function slotX(i) {
  const pad = 18;
  const usable = PLATE.w - pad * 2;
  return PLATE.x + pad + usable * ((i + 0.5) / GRILL_SLOTS);
}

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
    base.addColorStop(0, '#6a4632');
    base.addColorStop(1, '#4a3025');
    c.fillStyle = base;
    c.fillRect(0, 0, s, s);
    // 横向木板 + 错缝
    const plank = s / 4;
    for (let i = 0; i < 4; i += 1) {
      const y = i * plank;
      c.fillStyle = `rgba(${30 + i * 6}, ${18 + i * 4}, ${12 + i * 3}, 0.28)`;
      c.fillRect(0, y, s, plank - 1);
      c.strokeStyle = 'rgba(18,10,8,0.55)';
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
    g.addColorStop(0, '#3a2520');
    g.addColorStop(0.55, '#542f26');
    g.addColorStop(1, '#2b1b17');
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
    c.fillStyle = '#8a5a3a';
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

function rugTexture() {
  return makeTexture(256, (c, s) => {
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

/** 格纹桌布：奶白底 + 砖红粗格 + 赭黄细线 */
function clothTexture() {
  return makeTexture(128, (c, s) => {
    c.fillStyle = '#e8d5b0';
    c.fillRect(0, 0, s, s);
    const cell = s / 4;
    c.fillStyle = 'rgba(166,62,48,0.5)';
    for (let i = 0; i < 4; i += 2) {
      c.fillRect(i * cell, 0, cell, s);
      c.fillRect(0, i * cell, s, cell);
    }
    c.strokeStyle = 'rgba(198,146,70,0.55)';
    c.lineWidth = 3;
    for (let i = 0; i < 4; i += 1) {
      const p = i * cell + cell / 2;
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, s); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(s, p); c.stroke();
    }
    // 织纹
    for (let i = 0; i < 420; i += 1) {
      c.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      c.fillRect(Math.random() * s, Math.random() * s, 1, 1);
    }
  }, 2, 2);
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
  darkWood: () => new THREE.MeshStandardMaterial({ color: 0x3a241c, roughness: 0.7 }),
  steel: () => new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.42, metalness: 0.6 }),
  blackSteel: () => new THREE.MeshStandardMaterial({ color: 0x3a322e, roughness: 0.5, metalness: 0.45 }),
  cream: () => new THREE.MeshStandardMaterial({ color: 0xc9ab84, roughness: 0.82 }),
  glass: () => new THREE.MeshStandardMaterial({
    color: 0x9fd8ff, roughness: 0.12, metalness: 0.1,
    emissive: 0x7fc4ff, emissiveIntensity: 0.22, transparent: true, opacity: 0.7,
  }),
};

const boxCache = new Map();
const cylCache = new Map();

/** 直接按「屏幕像素」造几何体：宽 w、高 h、进深 d 都按屏幕观感给 */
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

/** 平面（贴地 / 贴墙），w、d 为屏幕像素 */
function planeMesh(w, d, mat) {
  const geo = new THREE.PlaneGeometry(w, wd(d));
  const mesh = new THREE.Mesh(geo, mat);
  return mesh;
}

/* ------------------------------------------------------------------ 顾客网格 */

function buildCustomer() {
  const g = new THREE.Group();
  const shirt = new THREE.MeshStandardMaterial({ color: new THREE.Color('#4a86c9'), roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color('#e8b48d'), roughness: 0.85 });
  const hair = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3b2a22'), roughness: 0.9 });
  const pants = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3b4a63'), roughness: 0.85 });

  const legs = new THREE.Group();
  for (const s of [-1, 1]) {
    const leg = boxMesh(9, 20, 9, pants);
    leg.position.set(s * 5, wy(10), 0);
    legs.add(leg);
  }
  g.add(legs);

  const body = cylMesh(13, 30, shirt, 16);
  body.position.y = wy(35);
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(10, 20, 16), skin);
  head.position.y = wy(58);
  head.castShadow = true;
  g.add(head);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(10.4, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
  cap.position.y = wy(59);
  g.add(cap);

  // 长发/丸子头：默认隐藏，按 hairstyle 打开，让 3D 里也认得出是谁
  const tail = new THREE.Mesh(new THREE.SphereGeometry(6.4, 14, 12), hair);
  tail.position.set(0, wy(53), 7.2);
  tail.scale.set(1, 1.5, 0.8);
  tail.visible = false;
  g.add(tail);

  const shadow = blobShadow(40, 26, 0.75);
  g.add(shadow);

  const armL = boxMesh(6, 22, 6, shirt);
  armL.position.set(-15, wy(38), 0);
  const armR = armL.clone();
  armR.position.x = 15;
  g.add(armL, armR);

  g.userData = {
    legs, body, head, cap, tail, armL, armR,
    matShirt: shirt, matSkin: skin, matHair: hair,
  };
  return g;
}

/* ------------------------------------------------------------------ 主类 */

export class Scene3d {
  constructor(game) {
    this.game = game;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(PIXEL_RATIO);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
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

    this.customerPool = [];
    this.clock = 0;
    this.shadowOk = true;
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
      this.renderer.setSize(r.w, r.h, false);
    }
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

  buildLobby() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#1a1113');
    scene.environment = this.env;
    scene.environmentIntensity = 0.55;

    // 灯光：整体压暗，只留几处暖光，贴住 2D 手绘的「暗房里暖光」气质
    const hemi = new THREE.HemisphereLight(0xffdcb8, 0x4a2e22, 0.78);
    scene.add(hemi);

    // 面向镜头的补光：让柜体、墙面的正面不至于死黑
    const fill = new THREE.DirectionalLight(0xffe4c4, 0.34);
    fill.position.set(wx(560), wy(520), wz(1500));
    fill.target.position.set(wx(500), wy(40), wz(420));
    scene.add(fill, fill.target);

    const key = new THREE.DirectionalLight(0xffd9a8, 0.72);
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

    // 地板
    const floorMat = M.floor();
    const floor = planeMesh(940, 490, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(wx(488), 0, wz(505));
    floor.receiveShadow = true;
    floor.name = 'floor';
    scene.add(floor);

    // 后墙
    const wall = boxMesh(948, 190, 10, M.wall());
    wall.position.set(wx(488), wy(95), wz(262));
    wall.name = 'wall';
    scene.add(wall);

    // 墙裙
    const skirt = boxMesh(948, 34, 14, new THREE.MeshStandardMaterial({ color: 0x241614, roughness: 0.8 }));
    skirt.position.set(wx(488), wy(17), wz(258));
    scene.add(skirt);

    // 墙上的手写菜单板：一块深色板就能把「店」的感觉拉起来
    const board = boxMesh(300, 118, 4, new THREE.MeshStandardMaterial({ color: 0x1d2a22, roughness: 0.95 }));
    board.position.set(wx(690), wy(146), wallZ(262));
    scene.add(board);
    const boardFrame = boxMesh(312, 128, 3, M.darkWood());
    boardFrame.position.set(wx(690), wy(146), wallZ(262) - 3);
    scene.add(boardFrame);
    const boardTxt = new THREE.Mesh(
      new THREE.PlaneGeometry(272, 100),
      new THREE.MeshBasicMaterial({
        map: signTexture([
          { text: '今 日 菜 单', size: 40 },
          { text: '招牌牛肉堡  ¥38', size: 34 },
          { text: '双层芝士   ¥52', size: 34 },
          { text: '现炸薯条   ¥12', size: 34 },
        ], { fg: '#f2e7cf', bg: 'rgba(0,0,0,0)' }),
        transparent: true,
      })
    );
    boardTxt.position.set(wx(690), wy(146), wallZ(262) + 9);
    scene.add(boardTxt);

    // 吊灯：三盏暖光罩，把桌子罩在灯光里（之前整间店是平的）
    this.lampLights = [];
    for (const pos of [{ x: 300, y: 352 }, { x: 452, y: 330 }, { x: 140, y: 640 }]) {
      const g = new THREE.Group();
      const cord = cylMesh(1.4, 66, M.darkWood(), 6);
      cord.position.y = wy(157);
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(27, 26, 22, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0x2a1a14, roughness: 0.55, metalness: 0.3, side: THREE.DoubleSide,
        })
      );
      shade.rotation.x = Math.PI;
      shade.position.y = wy(122);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(7.5, 14, 10),
        new THREE.MeshBasicMaterial({ color: 0xffe6b8 })
      );
      bulb.position.y = wy(111);
      g.add(cord, shade, bulb);

      const lamp = new THREE.PointLight(0xffb469, 9000, 700, 2);
      lamp.position.y = wy(106);
      g.add(lamp);
      this.lampLights.push(lamp);

      g.position.set(wx(pos.x), 0, wz(pos.y));
      scene.add(g);
    }

    // 两扇窗（发光玻璃 + 木框）
    const smallWindows = new THREE.Group();
    scene.add(smallWindows);
    this.smallWindows = smallWindows;
    for (const cx of [232, 396]) {
      const frame = boxMesh(136, 104, 8, new THREE.MeshStandardMaterial({ color: 0x2f1d18, roughness: 0.75 }));
      frame.position.set(wx(cx), wy(136), wallZ(260));
      smallWindows.add(frame);
      const glass = boxMesh(120, 88, 4, M.glass());
      glass.position.set(wx(cx), wy(136), wallZ(260) + 4);
      smallWindows.add(glass);
      // 十字窗棂
      const barV = boxMesh(4, 88, 3, M.darkWood());
      barV.position.set(wx(cx), wy(136), wallZ(260) + 6);
      const barH = boxMesh(122, 4, 3, M.darkWood());
      barH.position.set(wx(cx), wy(136), wallZ(260) + 6);
      smallWindows.add(barV, barH);
    }

    // 挂钟
    const clockBody = cylMesh(22, 6, new THREE.MeshStandardMaterial({ color: 0xf4e6cc, roughness: 0.6 }));
    clockBody.rotation.x = Math.PI / 2;
    clockBody.position.set(wx(470), wy(158), wallZ(258));
    scene.add(clockBody);
    const handMat = new THREE.MeshStandardMaterial({ color: 0x1d1412, roughness: 0.6 });
    const handH = boxMesh(3, 13, 2, handMat);
    handH.position.set(0, wy(6), wy(2));
    const handM = boxMesh(2.4, 18, 2, handMat);
    handM.position.set(0, wy(8), wy(2));
    const handPivot = new THREE.Group();
    handPivot.position.set(wx(470), wy(158), wallZ(258) + 8);
    handPivot.add(handH, handM);
    scene.add(handPivot);
    this.hands = { h: handH, m: handM };

    // 外带窗口（墙上的洞 + 暖光 + 灯牌）
    const hole = boxMesh(112, 96, 8, new THREE.MeshStandardMaterial({
      color: 0xb57a44, emissive: 0xff9a3c, emissiveIntensity: 0.42, roughness: 0.55,
    }));
    hole.position.set(wx(86), wy(120), wz(252));
    hole.name = 'takeoutHole';
    scene.add(hole);
    const holeFrame = boxMesh(126, 110, 5, M.darkWood());
    holeFrame.position.set(wx(86), wy(118), wallZ(258) + 4);
    scene.add(holeFrame);
    const takeoutSign = new THREE.Mesh(
      new THREE.PlaneGeometry(96, 34),
      new THREE.MeshBasicMaterial({ map: signTexture([{ text: '外 带 · TAKE OUT', size: 46 }]), transparent: true })
    );
    takeoutSign.position.set(wx(86), wy(176), wallZ(258) + 8);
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
    const counterTopMat = M.wood();
    counterTopMat.color = new THREE.Color(0x9c7048);
    const counterTop = boxMesh(398, 7, 104, counterTopMat);
    counterTop.position.set(wx(741), wy(47), wz(500));
    scene.add(counterTop);

    // 台面细节：正面分格木板 + 金属边条 + 底部踢脚，别再看成一块纯色方块
    for (let i = 0; i < 5; i += 1) {
      const panel = boxMesh(64, 38, 3, new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.72 }));
      panel.position.set(wx(741 - 148 + i * 74), wy(23), wz(500) + wd(48) + 1);
      scene.add(panel);
    }
    // 台面前沿的金属压条：只做窄窄一条，别铺成一张灰板子把整个台面盖住
    const counterEdge = boxMesh(398, 2.4, 5, M.steel());
    counterEdge.position.set(wx(741), wy(48), wz(500) + wd(50));
    scene.add(counterEdge);
    const counterKick = boxMesh(372, 9, 90, new THREE.MeshStandardMaterial({ color: 0x1a100d, roughness: 0.9 }));
    counterKick.position.set(wx(741), wy(3.5), wz(500));
    scene.add(counterKick);
    const orderSign = new THREE.Mesh(
      new THREE.PlaneGeometry(150, 46),
      new THREE.MeshBasicMaterial({
        map: signTexture([{ text: '点单台', size: 72 }, { text: 'ORDER HERE', size: 40 }], { fg: '#ffcf8a' }),
        transparent: true,
      })
    );
    orderSign.position.set(wx(741), wy(30), wz(500) + wd(52) + 1);
    scene.add(orderSign);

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
    const tableTopMat = new THREE.MeshStandardMaterial({ color: 0xa87848, roughness: 0.62 });
    const tableLegMat = M.darkWood();
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x7a5136, roughness: 0.7 });
    for (const t of TABLES) {
      const g = new THREE.Group();
      const top = cylMesh(t.r, 9, tableTopMat, 28);
      top.position.y = wy(30);
      const stem = cylMesh(5, 26, tableLegMat, 12);
      stem.position.y = wy(13);
      const foot = cylMesh(15, 5, tableLegMat, 16);
      foot.position.y = wy(2.5);
      g.add(top, stem, foot);
      // 桌布（买了格纹桌布才显示）
      const cloth = cylMesh(t.r + 3, 3, new THREE.MeshStandardMaterial({
        map: clothTexture(), color: 0xe4d6bb, roughness: 0.95,
      }), 28);
      cloth.position.y = wy(35);
      cloth.visible = false;
      g.add(cloth);
      g.userData.cloth = cloth;

      // 两把椅子
      for (const s of [-1, 1]) {
        const chair = new THREE.Group();
        const seat = boxMesh(26, 5, 26, chairMat);
        seat.position.y = wy(20);
        const back = boxMesh(26, 22, 4, chairMat);
        back.position.set(0, wy(33), wd(-11));
        chair.add(seat, back);
        for (const lx of [-8, 8]) {
          for (const lz of [-9, 9]) {
            const leg = boxMesh(3.4, 19, 3.4, tableLegMat);
            leg.position.set(lx, wy(9.5), wd(lz));
            chair.add(leg);
          }
        }
        chair.position.set(s * (t.r + 22), 0, 0);
        g.add(chair);
      }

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
    const boothMat = new THREE.MeshStandardMaterial({ color: 0x6e3236, roughness: 0.9 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0x9c4a44, roughness: 0.95 });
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
    this.booth.position.set(wx(646), 0, wz(300));
    this.booth.visible = false;
    scene.add(this.booth);

    // 霓虹招牌 / 汉堡海报（贴墙）
    this.neon = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 96),
      new THREE.MeshBasicMaterial({
        map: signTexture([{ text: 'BURGERIA', size: 82 }], { fg: '#ff6fa5' }),
        transparent: true, opacity: 0.95,
      })
    );
    this.neon.position.set(wx(640), wy(150), wallZ(258) + 6);
    this.neon.visible = false;
    scene.add(this.neon);

    this.poster = new THREE.Mesh(
      new THREE.PlaneGeometry(96, 120),
      new THREE.MeshBasicMaterial({
        map: signTexture([{ text: '🍔', size: 96 }, { text: 'BEST', size: 40 }], { fg: '#ffd9a0' }),
        transparent: true,
      })
    );
    this.poster.position.set(wx(818), wy(152), wallZ(258) + 6);
    this.poster.visible = false;
    scene.add(this.poster);

    // 落地窗（墙面大玻璃）
    this.bigWindow = new THREE.Group();
    const bwFrame = boxMesh(196, 138, 8, M.darkWood());
    const bwGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 124),
      new THREE.MeshStandardMaterial({
        color: 0x7fa8c8, emissive: 0x6fb6ff, emissiveIntensity: 0.28,
        transparent: true, opacity: 0.55, roughness: 0.1, side: THREE.DoubleSide,
      })
    );
    const bwBarV = boxMesh(4, 124, 3, M.darkWood());
    const bwBarH = boxMesh(180, 4, 3, M.darkWood());
    bwGlass.position.z = wd(4);
    bwBarV.position.z = wd(6);
    bwBarH.position.z = wd(6);
    this.bigWindow.add(bwFrame, bwGlass, bwBarV, bwBarH);
    this.bigWindow.position.set(wx(314), wy(146), wallZ(258));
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
    this.chef.position.set(wx(742), 0, wz(432));
    this.chef.scale.setScalar(1.34);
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
      const mesh = buildCustomer();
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
      const hs = c.hairstyle ?? 0;
      u.cap.scale.set(1 + (hs === 2 ? 0.06 : 0), hs === 3 ? 1.16 : 1, hs === 0 ? 1.1 : 1);
      u.tail.visible = hs === 2 || hs === 3;
      u.tail.scale.set(hs === 2 ? 0.9 : 1.05, hs === 2 ? 1.8 : 1.35, 0.8);
      mesh.position.set(wx(w.x), 0, wz(w.y));

      const walking = w.stage === 'enter' || w.stage === 'toSeat' || w.stage === 'leave'
        || Math.hypot((w.tx ?? w.x) - w.x, (w.ty ?? w.y) - w.y) > 4;
      const sit = w.stage === 'eat';
      const bob = walking ? Math.abs(Math.sin(w.t * 9)) * 5 : 0;
      mesh.position.y = wy(bob);
      // 朝向：dir 为 1 面向右
      mesh.rotation.y = (w.dir || 1) > 0 ? 0.25 : -0.25;
      if (walking) {
        mesh.rotation.y = (w.dir || 1) > 0 ? 0.5 : -0.5;
      }

      const legSwing = walking ? Math.sin(w.t * 9) * 0.5 : 0;
      mesh.userData.legs.children.forEach((leg, k) => {
        leg.rotation.x = k === 0 ? legSwing : -legSwing;
      });
      mesh.userData.armL.rotation.x = -legSwing * 0.7;
      mesh.userData.armR.rotation.x = legSwing * 0.7;
      mesh.scale.y = sit ? 0.86 : 1;
    });

    // 霓虹呼吸
    if (this.neon.visible) {
      const pulse = 0.75 + Math.sin((restaurant.time || 0) * 2.4) * 0.18;
      this.neon.material.opacity = pulse;
    }
  }

  /* ---------------------------------------------------------- 厨房烤盘 */

  buildGrill() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#1b1214');
    scene.environment = this.env;
    scene.environmentIntensity = 0.7;

    scene.add(new THREE.HemisphereLight(0xffd0a0, 0x241014, 0.95));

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
      slot.meat.material.emissive = new THREE.Color('#ff5a1e');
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
    ctx.drawImage(this.canvas, rect.x, rect.y, rect.w, rect.h);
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

