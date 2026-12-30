/** Découpe des contours par un rectangle { x0, y0, x1, y1 }. */
const outside = (l, b) => l.x1 < b.x0 || l.x0 > b.x1 || l.y1 < b.y0 || l.y0 > b.y1;
const inside = (l, b) => l.x0 >= b.x0 && l.x1 <= b.x1 && l.y0 >= b.y0 && l.y1 <= b.y1;

/** Polygone fermé ∩ rectangle (Sutherland-Hodgman). Renvoie une liste plate de coordonnées. */
export function clipLoop(loop, box) {
  if (outside(loop, box)) return [];
  if (inside(loop, box)) return loop.points;
  let pts = loop.points;
  for (const [axis, limit, sign] of [[0, box.x0, 1], [0, box.x1, -1], [1, box.y0, 1], [1, box.y1, -1]]) {
    const out = [];
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const dj = (pts[j + axis] - limit) * sign, di = (pts[i + axis] - limit) * sign;
      if ((dj < 0) !== (di < 0)) {
        const t = dj / (dj - di);
        out.push(pts[j] + (pts[i] - pts[j]) * t, pts[j + 1] + (pts[i + 1] - pts[j + 1]) * t);
      }
      if (di >= 0) out.push(pts[i], pts[i + 1]);
    }
    pts = out;
  }
  return pts;
}

/** Parcourt les segments qui touchent le rectangle. emit(x, y, début) */
export function visitVisible(line, box, emit) {
  if (outside(line, box)) return;
  const p = line.points, n = p.length;
  let drawing = false;
  const segments = line.closed ? n / 2 : n / 2 - 1;
  for (let k = 0; k < segments; k++) {
    const i = 2 * k, j = (i + 2) % n;
    const seen = Math.max(p[i], p[j]) >= box.x0 && Math.min(p[i], p[j]) <= box.x1
      && Math.max(p[i + 1], p[j + 1]) >= box.y0 && Math.min(p[i + 1], p[j + 1]) <= box.y1;
    if (!seen) { drawing = false; continue; }
    if (!drawing) emit(p[i], p[i + 1], true);
    emit(p[j], p[j + 1], false);
    drawing = true;
  }
}
