/**
 * 家具与装饰：目录、价格、效果、程序化绘制
 * 每件家具占一个"槽位"（墙上 / 地上 / 台面 / 桌布），买了就替换掉同类旧装饰。
 */
import { roundRect, text } from './art.js';

export const DECOR = [
  {
    id: 'plaid',
    name: '格纹桌布',
    price: 40,
    slot: 'tablecloth',
    desc: '给每张桌子铺上红白格纹，客人心情更好',
    effects: { tip: 0.06 },
    tip: '小费 +6%',
  },
  {
    id: 'plant',
    name: '绿植盆栽',
    price: 55,
    slot: 'floorA',
    desc: '角落里的龟背竹，店里立刻有点生气',
    effects: { rep: 0.3 },
    tip: '声望 +0.3/单',
  },
  {
    id: 'poster',
    name: '汉堡海报',
    price: 60,
    slot: 'wallA',
    desc: '手绘风格的海报，路过的人也会多看一眼',
    effects: { rep: 0.2, tip: 0.03 },
    tip: '声望 +0.2/单 · 小费 +3%',
  },
  {
    id: 'rug',
    name: '复古地毯',
    price: 70,
    slot: 'floorB',
    desc: '脚下的绒毛让人愿意多坐一会儿',
    effects: { patience: 0.1 },
    tip: '耐心 +10%',
  },
  {
    id: 'register',
    name: '黄铜收银机',
    price: 88,
    slot: 'counter',
    desc: '结账更快，客人给小费也更爽快',
    effects: { tip: 0.08 },
    tip: '小费 +8%',
  },
  {
    id: 'lamp',
    name: '暖光吊灯',
    price: 110,
    slot: 'ceiling',
    desc: '把肉饼照得金黄，食欲 +100',
    effects: { tip: 0.1, patience: 0.04 },
    tip: '小费 +10% · 耐心 +4%',
  },
  {
    id: 'jukebox',
    name: '复古点唱机',
    price: 150,
    slot: 'floorC',
    desc: '放点老爵士，等待也不那么难熬',
    effects: { patience: 0.16 },
    tip: '耐心 +16%',
  },
  {
    id: 'neon',
    name: '霓虹招牌',
    price: 180,
    slot: 'wallB',
    desc: '门口的 BURGER 三个字，晚上特别显眼',
    effects: { tip: 0.15, rep: 0.1 },
    tip: '小费 +15% · 声望 +0.1/单',
  },
  {
    id: 'window',
    name: '落地窗',
    price: 220,
    slot: 'wallC',
    desc: '街景一览无余，店里亮堂了一倍',
    effects: { rep: 0.5 },
    tip: '声望 +0.5/单',
  },
  {
    id: 'booth',
    name: '卡座沙发',
    price: 260,
    slot: 'floorD',
    desc: '再多一组座位，同时能接更多单',
    effects: { queue: 1, patience: 0.05 },
    tip: '同时接单 +1 · 耐心 +5%',
  },
];

export const DECOR_BY_ID = Object.fromEntries(DECOR.map((d) => [d.id, d]));

/** 汇总已购装饰的效果 */
export function decorEffects(owned = {}) {
  const sum = { tip: 0, patience: 0, rep: 0, queue: 0 };
  for (const id of Object.keys(owned)) {
    if (!owned[id]) continue;
    const item = DECOR_BY_ID[id];
    if (!item) continue;
    for (const k of Object.keys(sum)) sum[k] += item.effects?.[k] || 0;
  }
  return sum;
}

/* ------------------------------------------------------------------ 绘制 */

/** 在 (x, y) 处画一件家具；y 是"脚底/地面"位置 */
export function drawDecor(ctx, id, x, y, s = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  switch (id) {
    case 'plant': {
      // 花盆
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 26, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a8613f';
      ctx.beginPath();
      ctx.moveTo(-19, -34);
      ctx.lineTo(19, -34);
      ctx.lineTo(14, 0);
      ctx.lineTo(-14, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#c47a52';
      roundRect(ctx, -21, -40, 42, 9, 3);
      ctx.fill();
      // 叶子
      ctx.strokeStyle = '#3f7d3a';
      ctx.lineWidth = 3;
      for (let i = 0; i < 5; i += 1) {
        const a = -Math.PI / 2 + (i - 2) * 0.45;
        ctx.beginPath();
        ctx.moveTo(0, -40);
        ctx.quadraticCurveTo(Math.cos(a) * 26, -54 + Math.sin(a) * 22, Math.cos(a) * 34, -66 + Math.sin(a) * 34);
        ctx.stroke();
        ctx.fillStyle = i % 2 ? '#4e9c44' : '#66b654';
        ctx.beginPath();
        ctx.ellipse(Math.cos(a) * 32, -64 + Math.sin(a) * 32, 12, 8, a, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'poster': {
      ctx.fillStyle = '#f3e3c8';
      roundRect(ctx, -40, -96, 80, 74, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(90,60,40,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // 汉堡剪影
      ctx.fillStyle = '#d59a4f';
      ctx.beginPath();
      ctx.arc(0, -74, 20, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8b4a2f';
      roundRect(ctx, -20, -72, 40, 8, 4);
      ctx.fill();
      ctx.fillStyle = '#7cc85c';
      roundRect(ctx, -18, -63, 36, 5, 2.5);
      ctx.fill();
      ctx.fillStyle = '#ffcf4d';
      roundRect(ctx, -19, -57, 38, 5, 2.5);
      ctx.fill();
      ctx.fillStyle = '#d59a4f';
      roundRect(ctx, -21, -51, 42, 7, 4);
      ctx.fill();
      ctx.fillStyle = '#6b4a32';
      ctx.font = 'bold 13px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BEST', 0, -32);
      ctx.fillText('BURGER', 0, -20);
      break;
    }
    case 'rug': {
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 150, 62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7d3b46';
      ctx.beginPath();
      ctx.ellipse(0, -4, 146, 58, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,210,160,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, -4, 128, 48, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,210,160,0.2)';
      ctx.beginPath();
      ctx.ellipse(0, -4, 92, 32, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'lamp': {
      ctx.strokeStyle = '#3a2c24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -190);
      ctx.lineTo(0, -132);
      ctx.stroke();
      const g = ctx.createLinearGradient(0, -132, 0, -104);
      g.addColorStop(0, '#e8b268');
      g.addColorStop(1, '#b3763c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-30, -104);
      ctx.lineTo(30, -104);
      ctx.lineTo(19, -132);
      ctx.lineTo(-19, -132);
      ctx.closePath();
      ctx.fill();
      // 光锥
      const lg = ctx.createRadialGradient(0, -100, 4, 0, -60, 110);
      lg.addColorStop(0, 'rgba(255,214,140,0.28)');
      lg.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(-26, -102);
      ctx.lineTo(26, -102);
      ctx.lineTo(90, 40);
      ctx.lineTo(-90, 40);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe9b8';
      ctx.beginPath();
      ctx.ellipse(0, -102, 12, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'neon': {
      ctx.save();
      ctx.shadowColor = 'rgba(255,90,140,0.85)';
      ctx.shadowBlur = 26;
      ctx.strokeStyle = '#ff6b9d';
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-52, -80);
      ctx.lineTo(-52, -104);
      ctx.quadraticCurveTo(-52, -116, -40, -116);
      ctx.quadraticCurveTo(-28, -116, -28, -104);
      ctx.lineTo(-28, -92);
      ctx.quadraticCurveTo(-28, -80, -16, -80);
      ctx.quadraticCurveTo(-4, -80, -4, -92);
      ctx.lineTo(-4, -104);
      ctx.stroke();
      ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = 'rgba(255,190,120,0.95)';
      ctx.textAlign = 'left';
      ctx.fillText('BURGER', 4, -92);
      ctx.restore();
      break;
    }
    case 'jukebox': {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      const g = ctx.createLinearGradient(-30, -96, 30, 0);
      g.addColorStop(0, '#8c3f3f');
      g.addColorStop(0.5, '#c45a4a');
      g.addColorStop(1, '#6f2f2f');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-28, 0);
      ctx.lineTo(-26, -70);
      ctx.quadraticCurveTo(0, -104, 26, -70);
      ctx.lineTo(28, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(0, -66, 18, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(20,12,10,0.6)';
      ctx.beginPath();
      ctx.arc(0, -66, 13, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,220,150,0.5)';
      for (let i = 0; i < 3; i += 1) {
        roundRect(ctx, -18, -44 + i * 10, 36, 5, 2.5);
        ctx.fill();
      }
      break;
    }
    case 'booth': {
      // 卡座：靠背 + 坐垫 + 桌子
      ctx.fillStyle = '#7a3b45';
      roundRect(ctx, -58, -70, 116, 26, 8);
      ctx.fill();
      ctx.fillStyle = '#a4475a';
      roundRect(ctx, -52, -46, 104, 16, 6);
      ctx.fill();
      ctx.fillStyle = '#5e2b34';
      roundRect(ctx, -52, -30, 104, 8, 3);
      ctx.fill();
      ctx.fillStyle = '#8a5a3a';
      roundRect(ctx, -30, -18, 60, 10, 4);
      ctx.fill();
      break;
    }
    case 'register': {
      // 台面上的收银机（坐标是台面高度）
      ctx.fillStyle = '#c9a24a';
      roundRect(ctx, -26, -34, 52, 34, 6);
      ctx.fill();
      ctx.fillStyle = '#efd28a';
      roundRect(ctx, -22, -46, 44, 14, 4);
      ctx.fill();
      ctx.fillStyle = '#2b2018';
      roundRect(ctx, -14, -43, 28, 8, 2);
      ctx.fill();
      ctx.fillStyle = '#8c6b28';
      for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j < 2; j += 1) {
          ctx.beginPath();
          ctx.arc(-14 + i * 12, -22 + j * 9, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'window': {
      ctx.fillStyle = 'rgba(60,80,110,0.55)';
      roundRect(ctx, -92, -150, 184, 130, 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(28,36,54,0.75)';
      roundRect(ctx, -86, -144, 172, 118, 6);
      ctx.fill();
      // 街景剪影
      ctx.fillStyle = 'rgba(12,16,26,0.9)';
      for (let i = 0; i < 5; i += 1) {
        const bx = -80 + i * 36;
        const bh = 40 + ((i * 37) % 50);
        ctx.fillRect(bx, -26 - bh, 26, bh);
        ctx.fillStyle = 'rgba(255,200,120,0.55)';
        ctx.fillRect(bx + 6, -26 - bh + 10, 6, 8);
        ctx.fillStyle = 'rgba(12,16,26,0.9)';
      }
      ctx.strokeStyle = '#3a2c26';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, -144);
      ctx.lineTo(0, -26);
      ctx.stroke();
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/** 商店里的小图标 */
export function drawDecorIcon(ctx, id, cx, cy, size = 64) {
  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 150;
  ctx.scale(s, s);
  ctx.translate(0, 70);
  drawDecor(ctx, id, 0, 0, 1);
  ctx.restore();
}

/** 统计已购数量 */
export function countOwned(owned = {}) {
  return Object.values(owned).filter(Boolean).length;
}

/** 给商店用的标题文字（避免和 art 的 text 混用出错） */
export function decorLabel(ctx, str, x, y, opts) {
  text(ctx, str, x, y, opts);
}
