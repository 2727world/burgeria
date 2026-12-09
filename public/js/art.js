/**
 * 全部画面都是代码画的，没有一张图片资源。
 * 这里提供汉堡配料、肉饼、顾客、图标等程序化绘制函数。
 */
import { LAYERS } from './shared/recipes.js';

export const PALETTE = {
  bg: '#1a1214',
  panel: 'rgba(24,17,19,0.74)',
  panelEdge: 'rgba(255,196,120,0.16)',
  text: '#f7ecdc',
  muted: '#ad9c8b',
  accent: '#ffb347',
  accent2: '#ff7a3d',
  good: '#6ee7a8',
  bad: '#ff6b6b',
  gold: '#ffd166',
};

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function panel(ctx, x, y, w, h, { r = 18, fill = PALETTE.panel, edge = PALETTE.panelEdge, glow = 0 } = {}) {
  ctx.save();
  if (glow > 0) {
    ctx.shadowColor = `rgba(255,150,60,${0.25 * glow})`;
    ctx.shadowBlur = 24 * glow;
  }
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

export function text(ctx, str, x, y, { size = 16, color = PALETTE.text, weight = 500, align = 'left', baseline = 'middle', font = '' } = {}) {
  ctx.save();
  // Baloo 2 来自 Google Fonts（SIL OFL 1.1），只含拉丁字形，中文自动回落到系统字体
  ctx.font = `${weight} ${size}px ${font || '"Baloo 2","Microsoft YaHei","PingFang SC","Noto Sans SC",system-ui,sans-serif'}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(str, x, y);
  ctx.restore();
}

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (n & 255) + amount));
  return `rgb(${r},${g},${b})`;
}

/** 肉饼熟度 → 颜色 */
function pattyColor(cook) {
  const c = Math.max(0, Math.min(1.5, cook));
  if (c < 0.35) return { a: '#b4635a', b: '#8c4339' };
  if (c < 0.9) {
    const t = (c - 0.35) / 0.55;
    return { a: `rgb(${Math.round(180 - 60 * t)},${Math.round(99 - 33 * t)},${Math.round(90 - 42 * t)})`, b: '#5f2f20' };
  }
  const t = Math.min(1, (c - 0.9) / 0.5);
  return { a: `rgb(${Math.round(120 - 70 * t)},${Math.round(66 - 42 * t)},${Math.round(48 - 30 * t)})`, b: '#241209' };
}

/** 单层配料：底线在 y 处，向上生长 h */
export function drawLayer(ctx, type, cx, baseY, w, h, opts = {}) {
  const x = cx - w / 2;
  ctx.save();
  switch (type) {
    case 'bun_bottom': {
      const g = ctx.createLinearGradient(0, baseY - h, 0, baseY + 6);
      g.addColorStop(0, '#f2c184');
      g.addColorStop(0.45, '#e0a865');
      g.addColorStop(1, '#b97b3c');
      ctx.fillStyle = g;
      roundRect(ctx, x, baseY - h, w, h + 8, 9);
      ctx.fill();
      // 烤面：上沿一圈焦糖色，和肉饼接触的地方最上色
      ctx.fillStyle = 'rgba(150,88,36,0.34)';
      roundRect(ctx, x + 2, baseY - h + 1, w - 4, 4, 2);
      ctx.fill();
      // 面包瓤气孔：让它看着是「面包」不是一块黄板
      ctx.fillStyle = 'rgba(255,228,180,0.32)';
      for (let i = 0; i < 7; i += 1) {
        const px = x + 13 + (i * (w - 26)) / 6;
        ctx.beginPath();
        ctx.ellipse(px, baseY - h * 0.46 + (i % 2) * 3, 3.4, 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(90,50,20,0.26)';
      roundRect(ctx, x + 5, baseY + 2, w - 10, 6, 3);
      ctx.fill();
      break;
    }
    case 'bun_top': {
      const g = ctx.createLinearGradient(0, baseY - h * 1.7, 0, baseY);
      g.addColorStop(0, '#ffe3ad');
      g.addColorStop(0.42, '#f0c078');
      g.addColorStop(1, '#c8863f');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + w * 0.03, baseY - h * 1.44, cx, baseY - h * 1.4);
      ctx.quadraticCurveTo(x + w * 0.97, baseY - h * 1.44, x + w, baseY);
      ctx.closePath();
      ctx.fill();
      // 圆顶柔光：这一笔是「有食欲」的关键，别删
      ctx.save();
      ctx.globalAlpha = 0.55;
      const hl = ctx.createRadialGradient(cx - w * 0.17, baseY - h * 0.98, 1, cx - w * 0.17, baseY - h * 0.98, w * 0.36);
      hl.addColorStop(0, 'rgba(255,251,232,0.95)');
      hl.addColorStop(1, 'rgba(255,251,232,0)');
      ctx.fillStyle = hl;
      ctx.beginPath();
      ctx.ellipse(cx - w * 0.17, baseY - h * 0.94, w * 0.3, h * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // 底边一圈焦色
      ctx.fillStyle = 'rgba(150,88,36,0.3)';
      roundRect(ctx, x + 4, baseY - 3, w - 8, 4, 2);
      ctx.fill();
      // 芝麻
      const rngList = opts.seeds || [
        [-0.3, 0.55], [-0.12, 0.75], [0.08, 0.82], [0.28, 0.6], [0.42, 0.4], [-0.44, 0.35], [0.18, 0.5], [-0.02, 0.35],
      ];
      for (const [dx, dy] of rngList) {
        const sx = cx + dx * w * 1.46;
        const sy = baseY - h * 0.52 - dy * h * 0.92;
        ctx.fillStyle = 'rgba(120,70,30,0.25)';
        ctx.beginPath();
        ctx.ellipse(sx + 0.8, sy + 1.2, 4, 2.4, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,246,220,0.96)';
        ctx.beginPath();
        ctx.ellipse(sx, sy, 4, 2.4, 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'patty': {
      const cook = opts.cook ?? 0.85;
      const { a, b } = pattyColor(cook);
      const g = ctx.createLinearGradient(0, baseY - h, 0, baseY);
      g.addColorStop(0, shade(a, 18));
      g.addColorStop(0.35, a);
      g.addColorStop(1, b);
      ctx.fillStyle = g;
      roundRect(ctx, x, baseY - h, w, h, h / 2);
      ctx.fill();
      // 焦痕
      ctx.strokeStyle = 'rgba(30,15,8,0.45)';
      ctx.lineWidth = 2.5;
      for (let i = 1; i <= 3; i += 1) {
        const yy = baseY - (h * i) / 4;
        ctx.beginPath();
        ctx.moveTo(x + 12, yy);
        ctx.lineTo(x + w - 12, yy);
        ctx.stroke();
      }
      // 油光：肉饼上方一道反光，才像现烤的
      ctx.fillStyle = 'rgba(255,235,210,0.16)';
      roundRect(ctx, x + 10, baseY - h + 3, w - 20, 4, 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      roundRect(ctx, x + 18, baseY - h * 0.62, w * 0.28, 2.6, 1.3);
      ctx.fill();
      // 底部焦边
      ctx.fillStyle = 'rgba(20,10,6,0.35)';
      roundRect(ctx, x + 6, baseY - 3, w - 12, 3.4, 1.7);
      ctx.fill();
      break;
    }
    case 'cheese': {
      const g = ctx.createLinearGradient(0, baseY - h, 0, baseY);
      g.addColorStop(0, '#ffdb63');
      g.addColorStop(1, '#f0ab2e');
      ctx.fillStyle = g;
      roundRect(ctx, x + 4, baseY - h - 2, w - 8, h + 4, 5);
      ctx.fill();
      // 融化下垂
      ctx.beginPath();
      ctx.moveTo(x + 8, baseY - 2);
      ctx.quadraticCurveTo(x + 2, baseY + 10, x + 16, baseY + 9);
      ctx.quadraticCurveTo(x + 24, baseY + 8, x + 26, baseY - 2);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + w - 26, baseY - 2);
      ctx.quadraticCurveTo(x + w - 18, baseY + 11, x + w - 8, baseY + 8);
      ctx.quadraticCurveTo(x + w - 2, baseY + 7, x + w - 8, baseY - 2);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'lettuce': {
      ctx.fillStyle = '#6fbb4f';
      ctx.beginPath();
      const n = 7;
      ctx.moveTo(x - 4, baseY);
      for (let i = 0; i <= n; i += 1) {
        const px = x - 6 + ((w + 12) * i) / n;
        const py = baseY - h * (0.55 + 0.45 * Math.sin(i * 1.7));
        ctx.quadraticCurveTo(px - 8, py + 4, px, py);
      }
      ctx.lineTo(x + w + 6, baseY);
      ctx.closePath();
      ctx.fillStyle = '#5aa83f';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, baseY - 2);
      for (let i = 0; i <= n; i += 1) {
        const px = x + 2 + ((w - 4) * i) / n;
        const py = baseY - h * (0.42 + 0.4 * Math.sin(i * 1.9 + 1));
        ctx.quadraticCurveTo(px - 6, py + 3, px, py);
      }
      ctx.lineTo(x + w, baseY);
      ctx.closePath();
      ctx.fillStyle = '#7cc85c';
      ctx.fill();
      break;
    }
    case 'tomato': {
      const g = ctx.createLinearGradient(0, baseY - h, 0, baseY);
      g.addColorStop(0, '#f0685a');
      g.addColorStop(1, '#c33b2f');
      ctx.fillStyle = g;
      roundRect(ctx, x + 10, baseY - h, w - 20, h, h / 2.2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,170,150,0.55)';
      roundRect(ctx, x + 20, baseY - h + 3, w - 40, h * 0.28, 3);
      ctx.fill();
      break;
    }
    case 'onion': {
      ctx.strokeStyle = '#d9b8e8';
      ctx.lineWidth = 4;
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        // 小尺寸（小票上的迷你汉堡）下也要保证半径为正
        const rx = Math.max(1, w * 0.36 * (1 - i * 0.22));
        const ry = Math.max(0.8, h * 0.55 * (1 - i * 0.2));
        ctx.ellipse(cx, baseY - h * 0.45, rx, ry, 0, 0.15, Math.PI - 0.15);
        ctx.stroke();
      }
      break;
    }
    case 'pickle': {
      ctx.fillStyle = '#8dbb46';
      for (let i = 0; i < 4; i += 1) {
        const px = x + 12 + i * ((w - 24) / 3.4);
        ctx.beginPath();
        ctx.ellipse(px, baseY - h * 0.45, 16, h * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(210,240,160,0.5)';
      for (let i = 0; i < 4; i += 1) {
        const px = x + 12 + i * ((w - 24) / 3.4);
        ctx.beginPath();
        ctx.ellipse(px - 3, baseY - h * 0.55, 4, 2.5, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'bacon': {
      ctx.fillStyle = '#c2553a';
      ctx.beginPath();
      ctx.moveTo(x + 6, baseY);
      for (let i = 0; i <= 8; i += 1) {
        const px = x + 6 + ((w - 12) * i) / 8;
        ctx.quadraticCurveTo(px - 8, baseY - h - 4, px, baseY - h * 0.7);
      }
      ctx.lineTo(x + w - 6, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,215,190,0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + 10, baseY - h * 0.4);
      for (let i = 0; i <= 7; i += 1) {
        const px = x + 10 + ((w - 20) * i) / 7;
        ctx.quadraticCurveTo(px - 6, baseY - h * 0.85, px, baseY - h * 0.55);
      }
      ctx.stroke();
      break;
    }
    case 'sauce': {
      // 挤出来的酱：长度按 coverage 走，挤多少画多少
      const cov = Math.max(0.1, Math.min(1, opts.coverage ?? 0.86));
      const x0 = cx - (w / 2 - 14) * cov;
      const x1 = cx + (w / 2 - 14) * cov;
      ctx.strokeStyle = '#f0873a';
      ctx.lineWidth = Math.max(4, h * 0.7);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, baseY - h * 0.4);
      const n = 6;
      for (let i = 1; i <= n; i += 1) {
        const px = x0 + ((x1 - x0) * i) / n;
        const py = baseY - h * 0.4 + (i % 2 === 0 ? -3 : 3);
        ctx.quadraticCurveTo(px - (x1 - x0) / n / 2, py, px, py);
      }
      ctx.stroke();
      break;
    }
    case 'mushroom': {
      // 煎蘑菇片：厚实伞盖 + 浅色切面
      for (let i = 0; i < 4; i += 1) {
        const px = x + 16 + i * ((w - 32) / 3);
        ctx.fillStyle = i % 2 ? '#b08a63' : '#c9ab86';
        ctx.beginPath();
        ctx.ellipse(px, baseY - h * 0.38, 15, h * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(240,224,200,0.75)';
        ctx.beginPath();
        ctx.ellipse(px, baseY - h * 0.48, 7, h * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'jalapeno': {
      for (let i = 0; i < 5; i += 1) {
        const px = x + 12 + i * ((w - 24) / 4);
        ctx.strokeStyle = i % 2 ? '#4fa83f' : '#3f8f33';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.ellipse(px, baseY - h * 0.42, 13, h * 0.4, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(230,70,50,0.85)';
      for (let i = 0; i < 4; i += 1) {
        ctx.beginPath();
        ctx.arc(x + 22 + i * ((w - 40) / 3), baseY - h * 0.5, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'pineapple': {
      for (let i = 0; i < 3; i += 1) {
        const px = x + w * (0.24 + i * 0.26);
        const g = ctx.createLinearGradient(0, baseY - h, 0, baseY);
        g.addColorStop(0, '#ffe36b');
        g.addColorStop(1, '#e5b52c');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(px, baseY - h * 0.4, w * 0.13, h * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(190,140,20,0.55)';
        ctx.beginPath();
        ctx.ellipse(px, baseY - h * 0.4, w * 0.045, h * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'egg': {
      ctx.fillStyle = '#fbf6e6';
      ctx.beginPath();
      ctx.ellipse(cx, baseY - h * 0.4, w * 0.42, h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f6b93b';
      ctx.beginPath();
      ctx.ellipse(cx + w * 0.06, baseY - h * 0.44, w * 0.15, h * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.ellipse(cx + w * 0.02, baseY - h * 0.56, w * 0.05, h * 0.08, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'truffle': {
      const cov = Math.max(0.1, Math.min(1, opts.coverage ?? 0.86));
      const tx0 = cx - (w / 2 - 16) * cov;
      const tx1 = cx + (w / 2 - 16) * cov;
      ctx.strokeStyle = '#4a3d2f';
      ctx.lineWidth = Math.max(5, h * 0.72);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx0, baseY - h * 0.45);
      for (let i = 1; i <= 5; i += 1) {
        const px = tx0 + ((tx1 - tx0) * i) / 5;
        ctx.quadraticCurveTo(px - (tx1 - tx0) / 10, baseY - h * (i % 2 ? 0.7 : 0.2), px, baseY - h * 0.45);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(232,214,180,0.75)';
      for (let i = 0; i < 5; i += 1) {
        ctx.beginPath();
        ctx.arc(tx0 + ((tx1 - tx0) * (i + 0.3)) / 5, baseY - h * (0.35 + (i % 2) * 0.2), 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/** 迷你汉堡：给订单小票用。recipe 从底到顶 */
export function drawMiniBurger(ctx, recipe, cx, baseY, w, layerH = 11) {
  let y = baseY;
  for (const type of recipe) {
    const h = type === 'bun_top' ? layerH * 1.5 : type === 'bun_bottom' ? layerH : layerH * 0.95;
    if (type === 'bun_top') {
      drawLayer(ctx, 'bun_top', cx, y, w, layerH * 0.8, { seeds: [] });
      y -= h;
    } else {
      drawLayer(ctx, type, cx, y, w, h, { cook: 0.85 });
      y -= h - (type === 'bun_bottom' ? 0 : 1);
    }
  }
  // 宽度参考线，帮助对齐
  ctx.save();
  ctx.globalAlpha = 0.25;
  ctx.strokeStyle = PALETTE.accent;
  ctx.setLineDash([3, 5]);
  ctx.beginPath();
  ctx.moveTo(cx - w / 2 - 14, baseY + 4);
  ctx.lineTo(cx - w / 2 - 14, y + 4);
  ctx.stroke();
  ctx.restore();
}

/** 货架小图标 */
export function drawIcon(ctx, type, cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy);
  switch (type) {
    case 'cheese':
      ctx.fillStyle = '#ffcf4d';
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, s * 0.3);
      ctx.lineTo(s * 0.5, s * 0.3);
      ctx.lineTo(-s * 0.05, -s * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(210,140,20,0.55)';
      ctx.beginPath();
      ctx.arc(-s * 0.16, s * 0.09, s * 0.075, 0, 7);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(s * 0.18, s * 0.16, s * 0.055, 0, 7);
      ctx.fill();
      break;
    case 'lettuce':
      ctx.fillStyle = '#78c455';
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.05 + i * s * 0.16, s * 0.45 - i * s * 0.05, s * 0.13, i * 0.2 - 0.2, 0, 7);
        ctx.fill();
      }
      break;
    case 'tomato':
      ctx.fillStyle = '#e0503f';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.36, 0, 7);
      ctx.fill();
      ctx.fillStyle = '#f8836f';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.24, 0, 7);
      ctx.fill();
      ctx.fillStyle = '#7ec35a';
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.3, s * 0.14, s * 0.07, 0, 0, 7);
      ctx.fill();
      break;
    case 'onion':
      ctx.strokeStyle = '#d9b8e8';
      ctx.lineWidth = s * 0.13;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.32, 0, 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.16, 0, 7);
      ctx.stroke();
      break;
    case 'pickle':
      ctx.fillStyle = '#9cc65a';
      roundRect(ctx, -s * 0.36, -s * 0.14, s * 0.72, s * 0.28, s * 0.14);
      ctx.fill();
      ctx.fillStyle = 'rgba(60,90,20,0.4)';
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.arc(-s * 0.16 + i * s * 0.16, 0, s * 0.04, 0, 7);
        ctx.fill();
      }
      break;
    case 'bacon':
      ctx.strokeStyle = '#c9603f';
      ctx.lineWidth = s * 0.2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.4, s * 0.1);
      ctx.quadraticCurveTo(-s * 0.1, -s * 0.28, s * 0.1, s * 0.08);
      ctx.quadraticCurveTo(s * 0.28, s * 0.34, s * 0.42, -s * 0.05);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,200,0.7)';
      ctx.lineWidth = s * 0.05;
      ctx.stroke();
      break;
    case 'sauce':
      ctx.fillStyle = '#f0873a';
      roundRect(ctx, -s * 0.15, -s * 0.45, s * 0.3, s * 0.34, s * 0.08);
      ctx.fill();
      ctx.fillStyle = '#ffb066';
      roundRect(ctx, -s * 0.19, s * 0.02, s * 0.38, s * 0.34, s * 0.1);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      roundRect(ctx, -s * 0.1, s * 0.08, s * 0.08, s * 0.2, s * 0.04);
      ctx.fill();
      break;
    case 'patty':
      ctx.fillStyle = '#8b4a2f';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.42, s * 0.28, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.ellipse(-s * 0.06, -s * 0.08, s * 0.3, s * 0.12, 0, 0, 7);
      ctx.fill();
      break;
    case 'bun_bottom':
    case 'bun_top':
      ctx.fillStyle = '#e0a75f';
      roundRect(ctx, -s * 0.42, -s * 0.2, s * 0.84, s * 0.4, s * 0.16);
      ctx.fill();
      break;
    case 'mushroom':
      ctx.fillStyle = '#c9ab86';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.42, s * 0.3, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = 'rgba(245,232,212,0.85)';
      ctx.beginPath();
      ctx.ellipse(-s * 0.04, -s * 0.06, s * 0.2, s * 0.12, 0, 0, 7);
      ctx.fill();
      break;
    case 'jalapeno':
      ctx.strokeStyle = '#4fa83f';
      ctx.lineWidth = s * 0.16;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.36, s * 0.3, 0, 0, 7);
      ctx.stroke();
      ctx.fillStyle = '#e64632';
      ctx.beginPath();
      ctx.arc(s * 0.12, -s * 0.16, s * 0.06, 0, 7);
      ctx.fill();
      break;
    case 'pineapple':
      ctx.fillStyle = '#f2d14a';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.4, s * 0.32, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = 'rgba(180,130,20,0.6)';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.13, s * 0.1, 0, 0, 7);
      ctx.fill();
      break;
    case 'egg':
      ctx.fillStyle = '#fbf6e6';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.44, s * 0.34, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = '#f6b93b';
      ctx.beginPath();
      ctx.arc(s * 0.04, -s * 0.02, s * 0.16, 0, 7);
      ctx.fill();
      break;
    case 'truffle':
      ctx.fillStyle = '#3f3529';
      roundRect(ctx, -s * 0.26, -s * 0.38, s * 0.52, s * 0.5, s * 0.12);
      ctx.fill();
      ctx.fillStyle = '#c9b183';
      roundRect(ctx, -s * 0.16, -s * 0.44, s * 0.32, s * 0.12, s * 0.05);
      ctx.fill();
      break;
    default:
      break;
  }
  ctx.restore();
}

/** 烤盘上的生/熟肉饼 */
export function drawPatty(ctx, cx, cy, r, { cook = 0, side = 0, flipped = false, quality = null } = {}) {
  const { a, b } = pattyColor(cook);
  ctx.save();
  // 阴影
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.28, r * 0.95, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  const g = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.15, cx, cy, r);
  g.addColorStop(0, shade(a, 26));
  g.addColorStop(0.7, a);
  g.addColorStop(1, b);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy, r, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  // 焦纹
  ctx.strokeStyle = 'rgba(25,12,6,0.5)';
  ctx.lineWidth = 3;
  for (let i = -1; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.6, cy + i * r * 0.16);
    ctx.lineTo(cx + r * 0.6, cy + i * r * 0.16 + r * 0.03);
    ctx.stroke();
  }
  // 翻面标记
  if (flipped) {
    ctx.strokeStyle = 'rgba(255,220,170,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.55, r * 0.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 熟度指示环
  if (quality !== null) {
    const col = quality > 0.85 ? PALETTE.good : quality > 0.6 ? PALETTE.gold : PALETTE.bad;
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, quality)));
    ctx.stroke();
  }
  ctx.restore();
}

/** 顾客头像（程序化小脸） */
export function drawCustomer(ctx, c, cx, cy, r, mood = 0.8) {
  ctx.save();
  // 衣服
  ctx.fillStyle = c.shirt;
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 1.15, r * 1.05, r * 0.72, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // 头发底
  ctx.fillStyle = c.hair;
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.08, r * 0.96, Math.PI * 1.02, Math.PI * 1.98);
  ctx.fill();

  // 脸
  ctx.fillStyle = c.skin;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
  ctx.fill();

  // 刘海
  ctx.fillStyle = c.hair;
  ctx.beginPath();
  if (c.hairstyle === 0) {
    ctx.moveTo(cx - r * 0.86, cy - r * 0.1);
    ctx.quadraticCurveTo(cx - r * 0.5, cy - r * 1.05, cx + r * 0.2, cy - r * 0.72);
    ctx.quadraticCurveTo(cx + r * 0.7, cy - r * 0.5, cx + r * 0.86, cy - r * 0.05);
    ctx.quadraticCurveTo(cx + r * 0.3, cy - r * 0.45, cx - r * 0.86, cy - r * 0.1);
  } else if (c.hairstyle === 1) {
    ctx.ellipse(cx, cy - r * 0.78, r * 0.9, r * 0.5, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + r * 0.72, cy - r * 0.42, r * 0.24, 0, 7);
    ctx.fill();
  } else if (c.hairstyle === 2) {
    ctx.moveTo(cx - r * 0.9, cy - r * 0.2);
    ctx.quadraticCurveTo(cx, cy - r * 1.35, cx + r * 0.9, cy - r * 0.2);
    ctx.quadraticCurveTo(cx, cy - r * 0.55, cx - r * 0.9, cy - r * 0.2);
  } else {
    ctx.ellipse(cx, cy - r * 0.55, r * 0.92, r * 0.62, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.52, cy - r * 0.15, r * 0.2, r * 0.5, 0.2, 0, 7);
    ctx.fill();
  }
  ctx.fill();

  // 眼睛
  const eyeY = cy - r * 0.02;
  const blink = mood < 0.25;
  ctx.fillStyle = '#2a1d18';
  for (const dx of [-r * 0.32, r * 0.32]) {
    if (blink) {
      ctx.fillRect(cx + dx - r * 0.12, eyeY, r * 0.24, r * 0.05);
    } else {
      ctx.beginPath();
      ctx.ellipse(cx + dx, eyeY, r * 0.085, r * 0.11, 0, 0, 7);
      ctx.fill();
    }
  }
  // 嘴
  ctx.strokeStyle = '#8a4a3a';
  ctx.lineWidth = Math.max(1.8, r * 0.055);
  ctx.beginPath();
  if (mood > 0.6) {
    ctx.arc(cx, cy + r * 0.3, r * 0.2, 0.2, Math.PI - 0.2);
  } else if (mood > 0.3) {
    ctx.moveTo(cx - r * 0.16, cy + r * 0.34);
    ctx.lineTo(cx + r * 0.16, cy + r * 0.34);
  } else {
    ctx.arc(cx, cy + r * 0.5, r * 0.2, Math.PI + 0.3, Math.PI * 2 - 0.3);
  }
  ctx.stroke();
  // 腮红
  ctx.fillStyle = 'rgba(230,110,90,0.22)';
  for (const dx of [-r * 0.5, r * 0.5]) {
    ctx.beginPath();
    ctx.ellipse(cx + dx, cy + r * 0.2, r * 0.16, r * 0.1, 0, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

/** 食物名称（用于提示） */
/**
 * 店里走动的小人（俯视 3/4 视角）
 * (x, y) 是脚底中心；dir=1 面朝右，-1 面朝左
 */
export function drawWalker(ctx, c, x, y, {
  t = 0, dir = 1, scale = 1, mood = 1, walking = false, sitting = false, carrying = false,
} = {}) {
  const swing = walking && !sitting ? Math.sin(t * 11) : 0;
  const bob = walking && !sitting ? Math.abs(Math.sin(t * 11)) * 1.6 : 0;

  ctx.save();
  ctx.translate(x, y - bob);

  // 影子
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(0, bob + 1, 19 * scale, 6 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(scale * (dir < 0 ? -1 : 1), scale);

  // 腿
  ctx.fillStyle = '#3b2f2a';
  roundRect(ctx, -9 + swing * 3, -26, 7.5, sitting ? 20 : 27, 3.5);
  ctx.fill();
  roundRect(ctx, 2 - swing * 3, -26, 7.5, sitting ? 20 : 27, 3.5);
  ctx.fill();

  // 鞋
  ctx.fillStyle = '#241b18';
  ctx.beginPath();
  ctx.ellipse(-5 + swing * 3, -1, 5.4, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(6 - swing * 3, -1, 5.4, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // 身子
  const g = ctx.createLinearGradient(0, -58, 0, -22);
  g.addColorStop(0, shade(c.shirt, 16));
  g.addColorStop(1, c.shirt);
  ctx.fillStyle = g;
  roundRect(ctx, -13, -58, 26, 34, 9);
  ctx.fill();

  // 围裙/衣领细节
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  roundRect(ctx, -3, -56, 6, 26, 3);
  ctx.fill();

  // 手臂
  ctx.fillStyle = shade(c.shirt, -14);
  ctx.beginPath();
  ctx.ellipse(-13, -42 + swing * 2, 4.6, 9, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(13, -42 - swing * 2, 4.6, 9, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // 手
  ctx.fillStyle = c.skin;
  ctx.beginPath();
  ctx.arc(-13, -33 + swing * 2, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(13, -33 - swing * 2, 4, 0, Math.PI * 2);
  ctx.fill();

  // 脖子
  ctx.fillStyle = shade(c.skin, -12);
  roundRect(ctx, -4, -63, 8, 7, 3);
  ctx.fill();

  // 头
  ctx.fillStyle = c.skin;
  ctx.beginPath();
  ctx.arc(0, -72, 12.5, 0, Math.PI * 2);
  ctx.fill();

  // 头发（俯视：遮住上半与后脑）
  ctx.fillStyle = c.hair;
  ctx.beginPath();
  if (c.hairstyle === 0) {
    ctx.arc(0, -74, 12.8, Math.PI * 0.98, Math.PI * 2.02);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-6, -68, 6, 5, -0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (c.hairstyle === 1) {
    ctx.ellipse(0, -80, 12, 8.5, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shade(c.hair, 18);
    ctx.beginPath();
    ctx.arc(-11, -70, 4.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (c.hairstyle === 2) {
    ctx.ellipse(0, -76, 13, 10, 0, Math.PI * 0.9, Math.PI * 2.1);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, -88, 5, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.arc(0, -72, 12.8, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-10, -64, 5, 7, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 五官（侧面只露一只眼）
  ctx.fillStyle = '#241a17';
  ctx.beginPath();
  ctx.arc(5.4, -71, 1.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(36,26,23,0.75)';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (mood < 0.45) {
    // 不耐烦：皱眉 + 撇嘴
    ctx.moveTo(3.4, -76);
    ctx.lineTo(7.2, -74.6);
    ctx.moveTo(3.6, -64.4);
    ctx.quadraticCurveTo(6.4, -66.4, 9, -64.6);
  } else if (mood > 0.75) {
    ctx.moveTo(3.6, -66.4);
    ctx.quadraticCurveTo(6.6, -63.4, 9.4, -66.4);
  } else {
    ctx.moveTo(3.8, -65.4);
    ctx.lineTo(9, -65.4);
  }
  ctx.stroke();

  // 手里的托盘
  if (carrying) {
    ctx.fillStyle = 'rgba(240,232,214,0.95)';
    ctx.beginPath();
    ctx.ellipse(16, -44, 12, 4.4, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8b268';
    ctx.beginPath();
    ctx.ellipse(16, -49, 8, 3.4, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8b4a2f';
    ctx.beginPath();
    ctx.ellipse(16, -52, 7.4, 2.6, 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/** 情绪气泡（不参与翻转，单独画） */
export function drawMoodBubble(ctx, x, y, mood, label = '') {
  const w = label ? 34 + label.length * 9 : 34;
  const h = 26;
  ctx.save();
  ctx.fillStyle = 'rgba(18,12,14,0.86)';
  roundRect(ctx, x - w / 2, y - h, w, h, 9);
  ctx.fill();
  ctx.strokeStyle = mood < 0.45 ? 'rgba(255,107,107,0.75)' : 'rgba(255,196,120,0.4)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 5, y - 1);
  ctx.lineTo(x, y + 6);
  ctx.lineTo(x + 5, y - 1);
  ctx.closePath();
  ctx.fillStyle = 'rgba(18,12,14,0.86)';
  ctx.fill();

  const face = mood > 0.72 ? '😊' : mood > 0.4 ? '😐' : '😠';
  text(ctx, `${face}${label ? ' ' + label : ''}`, x, y - h / 2 + 1, {
    size: 13, align: 'center', color: PALETTE.text,
  });
  ctx.restore();
}

export const layerName = (type) => LAYERS[type]?.name || type;

/**
 * 食材小卡：一块圆角底 + 放大的特征图标。
 * 小票和装配台上的迷你汉堡层高只有 8~19px，生菜/酸黄瓜/墨西哥椒全是绿的、芝士/菠萝/煎蛋都是黄白的，
 * 那么小的剖面根本分不出来，所以凡是「要告诉玩家放什么」的地方一律改用这张卡（图标 + 名字 + 数量）。
 *
 * @param {number} s   边长（正方形）
 * @param {object} opts  state: 'current' | 'done' | 'wrong' | undefined；badge: 数量角标
 */
export function drawIngredientChip(ctx, type, cx, cy, s, opts = {}) {
  const meta = LAYERS[type] || {};
  const x = cx - s / 2;
  const y = cy - s / 2;
  const state = opts.state;

  ctx.save();
  roundRect(ctx, x, y, s, s, Math.max(4, s * 0.26));
  ctx.fillStyle = 'rgba(255,255,255,0.055)';
  ctx.fill();
  if (meta.color) {
    // 用食材本色铺一层极淡的底，让人不读字也能靠色系先分组
    ctx.save();
    ctx.globalAlpha = state === 'done' ? 0.1 : 0.18;
    ctx.fillStyle = meta.color;
    ctx.fill();
    ctx.restore();
  }
  ctx.strokeStyle = state === 'current' ? 'rgba(255,196,110,0.95)'
    : state === 'done' ? 'rgba(110,231,168,0.6)'
      : state === 'wrong' ? 'rgba(255,107,107,0.85)'
        : 'rgba(255,255,255,0.13)';
  ctx.lineWidth = state ? 2 : 1;
  ctx.stroke();
  ctx.lineWidth = 1;

  drawIcon(ctx, type, cx, cy - (opts.badge != null ? s * 0.04 : 0), s * 0.66);

  if (opts.badge != null) {
    const r = Math.max(6, s * 0.22);
    const bx = x + s - r * 0.72;
    const by = y + r * 0.72;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = opts.badgeColor || '#2b1a12';
    ctx.fill();
    ctx.strokeStyle = opts.badgeEdge || 'rgba(255,196,120,0.85)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.lineWidth = 1;
    text(ctx, String(opts.badge), bx, by + 0.5, {
      size: Math.max(9, s * 0.26), weight: 800, color: opts.badgeText || '#ffd9a0', align: 'center',
    });
  }
  ctx.restore();
}
