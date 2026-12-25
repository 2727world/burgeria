/** Shared primitives for the fixed set of SVG path literals in our illustrations. */
const paths = new Map();
export const ink = '#602922';

export function paint(c, path, fill, edge = ink, thickness = 3) {
  if (!paths.has(path)) paths.set(path, new Path2D(path));
  const shape = paths.get(path);
  if (fill) { c.fillStyle = fill; c.fill(shape); }
  if (edge) { c.strokeStyle = edge; c.lineWidth = thickness; c.stroke(shape); }
}

export function oval(c, x, y, w, h, color, edge, thickness = 2, angle = 0) {
  c.beginPath();
  c.ellipse(x, y, w, h, angle, 0, 2 * Math.PI);
  c.fillStyle = color;
  c.fill();
  if (edge) {
    c.strokeStyle = edge;
    c.lineWidth = thickness;
    c.stroke();
  }
}

export function gloss(c, y, height, ...stops) {
  const g = c.createLinearGradient(0, y, 0, y + height);
  stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
  return g;
}
