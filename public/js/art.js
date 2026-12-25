/** Canvas drawing utilities and characters shared by the dining room and kitchen. */
import { drawLayer, drawIcon } from './plating.js';
export { drawLayer, drawIcon, drawPatty } from './plating.js';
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

export { drawCustomer, drawWalker } from './guests.js';

/** 迷你汉堡：给订单小票用。recipe 从底到顶 */
export function drawMiniBurger(ctx, recipe, cx, baseY, w, layerH = 11) {
  let y = baseY;
  for (const type of recipe) {
    const h = type === 'bun_top' ? layerH * 1.5 : type === 'bun_bottom' ? layerH : layerH * 0.95;
    if (type === 'bun_top') {
      drawLayer(ctx, 'bun_top', cx, y, w, layerH * 1.6);
      y -= h;
    } else {
      drawLayer(ctx, type, cx, y, w, h, { cook: 0.85 });
      y -= h - (type === 'bun_bottom' ? 0 : 1);
    }
  }
}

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
