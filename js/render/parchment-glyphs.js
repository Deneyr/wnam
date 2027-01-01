/** Pen drawings of the relief, prepared once as small images. Drawn on a 100-wide base, foot at y = 0, light from the left. */
const INK = '#3a2413', PAPER = '#efdcae';
const SIZE = 132, SCALE = 1.5; // the drawing overflows its base a little
const VARIANTS = 10;

function random(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const line = (ctx, pts) => { pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...p)); };
/** Jagged line from a to b. */
function jag(a, b, rough, rnd, depth = 3) {
  if (!depth) return [a, b];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = (rnd() - 0.5) * rough * l;
  const m = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / l) * k, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / l) * k];
  return [...jag(a, m, rough, rnd, depth - 1), ...jag(m, b, rough, rnd, depth - 1).slice(1)];
}
const pick = (pts, t) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), k = f - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; };

function summit(ctx, rnd, { x = 0, width = 88, height = 78, snow = false, crater = false }) {
  const top = [x + (rnd() - 0.5) * 12, -height], l = [x - width / 2, 0], r = [x + width / 2, 0];
  const rim = crater ? 9 : 0;
  const left = jag(l, [top[0] - rim, top[1]], 0.26, rnd), right = jag([top[0] + rim, top[1] + (crater ? 3 : 0)], r, 0.26, rnd);
  const ridge = jag([top[0] + rim * 0.4, top[1] + 2], [x + width * (0.05 + rnd() * 0.12), -3], 0.42, rnd);
  ctx.beginPath(); line(ctx, [...left, ...right]); ctx.closePath(); ctx.fillStyle = PAPER; ctx.fill();
  const shade = ctx.createLinearGradient(0, -height, 0, 0);
  shade.addColorStop(0, 'rgba(74,40,14,.62)'); shade.addColorStop(0.7, 'rgba(92,52,20,.36)'); shade.addColorStop(1, 'rgba(92,52,20,.06)');
  ctx.beginPath(); line(ctx, [...ridge.slice().reverse(), ...right]); ctx.closePath(); ctx.fillStyle = shade; ctx.fill();
  if (snow) {
    ctx.beginPath(); line(ctx, [pick(left, 0.62), pick(left, 0.8), pick(left, 1), pick(right, 0.16), pick(right, 0.34), pick(ridge, 0.24), pick(ridge, 0.44), [pick(left, 0.7)[0] + 9, pick(left, 0.62)[1] - 5]]);
    ctx.closePath(); ctx.fillStyle = 'rgba(255,250,232,.85)'; ctx.fill();
  }
  // Hatching follows the slope on the dark side, a few touches on the other.
  ctx.beginPath();
  for (let i = 1; i < 9; i++) {
    const t = i / 9.5 + (rnd() - 0.5) * 0.05, a = pick(ridge, t), b = pick(right, Math.min(0.97, t * 0.86 + 0.13));
    const e = 0.55 + rnd() * 0.4;
    ctx.moveTo(...a); ctx.lineTo(a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e + 5);
  }
  ctx.lineWidth = 2; ctx.globalAlpha = 0.72; ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 4; i++) { const a = pick(left, 0.2 + i * 0.17 + rnd() * 0.06); ctx.moveTo(a[0] + 6, a[1] + 4); ctx.lineTo(a[0] + 9 + rnd() * 5, a[1] + 15 + rnd() * 8); }
  ctx.lineWidth = 1.7; ctx.globalAlpha = 0.5; ctx.stroke(); ctx.globalAlpha = 1;
  ctx.beginPath(); line(ctx, ridge); ctx.lineWidth = 2.2; ctx.stroke();
  ctx.beginPath(); line(ctx, left); ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); line(ctx, right); ctx.lineWidth = 4.2; ctx.stroke();
  if (crater) { ctx.beginPath(); ctx.ellipse(top[0], top[1] + 1, rim + 1, 4, 0, 0, 7); ctx.fillStyle = '#5a1f12'; ctx.fill(); ctx.lineWidth = 2; ctx.stroke(); }
  return top;
}
/** The foot of a mountain melts into the sheet. */
function melt(ctx, height) {
  const g = ctx.createLinearGradient(0, -height, 0, 2);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.95)');
  ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = g; ctx.fillRect(-70, -height, 140, height + 6); ctx.restore();
}
function crown(ctx, x, y, r, rnd) {
  const n = 7, pts = Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 6.283) * r * (0.9 + rnd() * 0.2), y + Math.sin((i / n) * 6.283) * r * 0.86]);
  ctx.beginPath();
  pts.forEach((p, i) => { const q = pts[(i + 1) % n], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; if (!i) ctx.moveTo(...p); ctx.quadraticCurveTo(mx + (mx - x) * 0.55, my + (my - y) * 0.55, ...q); });
  ctx.closePath(); ctx.fillStyle = '#d9c48c'; ctx.fill(); ctx.lineWidth = 5; ctx.stroke();
  ctx.save(); ctx.clip(); ctx.beginPath(); ctx.arc(x - r * 0.5, y - r * 0.45, r * 1.25, 0, 7); ctx.rect(x + 3 * r, y - 3 * r, -6 * r, 6 * r); ctx.fillStyle = 'rgba(74,44,14,.5)'; ctx.fill('evenodd'); ctx.restore();
}

/** Jagged shore around (x, y). */
function shore(x, y, a, b, rnd, n) {
  const turn = [rnd() * 6.3, rnd() * 6.3];
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * 6.283, d = 1 + 0.18 * Math.sin(2 * t + turn[0]) + 0.13 * Math.sin(3 * t + turn[1]) + (rnd() - 0.5) * 0.16;
    return [x + Math.cos(t) * a * d, y + Math.sin(t) * b * d];
  });
}
/** An islet: shading of the sea, a broken line off the shore, and a shore thicker away from the light, like the continents. */
function islet(ctx, x, y, a, b, rnd) {
  const pts = shore(x, y, a, b, rnd, a > 14 ? 17 : 9);
  const ring = (list) => { ctx.beginPath(); line(ctx, list); ctx.closePath(); };
  ctx.save();
  ring(pts); ctx.strokeStyle = 'rgba(82,42,10,.13)'; ctx.lineWidth = 18; ctx.stroke(); ctx.lineWidth = 9; ctx.stroke();
  ring(pts.map(([px, py]) => { const l = Math.hypot(px - x, py - y) || 1; return [px + ((px - x) / l) * 8, py + ((py - y) / l) * 8]; }));
  ctx.strokeStyle = INK; ctx.setLineDash([11, 9]); ctx.lineDashOffset = rnd() * 20; ctx.lineWidth = 1.7; ctx.globalAlpha = 0.42; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.save(); ctx.translate(1.6, 2.8); ring(pts); ctx.fillStyle = '#4a2d15'; ctx.fill(); ctx.restore();
  ring(pts); ctx.fillStyle = '#ecd6a4'; ctx.fill(); ctx.lineWidth = 3.2; ctx.stroke();
  ctx.restore();
}
/** Rocks scattered around the middle, from the back to the front. */
const scatter = (rnd, n) => { const from = rnd() * 6.283; return Array.from({ length: n }, (_, i) => { const t = from + (i / n) * 6.283 + rnd() * 0.7; return [Math.cos(t) * (41 + rnd() * 6), -21 + Math.sin(t) * (22 + rnd() * 5)]; }).sort((a, b) => a[1] - b[1]); };
/** A bare rock: one bold outline, the far side in shadow. */
function crag(ctx, x, y, h, rnd) {
  const top = [x - 2 + rnd() * 4, y - h], left = jag([x - h * 0.42, y], top, 0.3, rnd, 2), right = jag(top, [x + h * 0.46, y + 1], 0.3, rnd, 2);
  ctx.beginPath(); line(ctx, [...left, ...right]); ctx.closePath(); ctx.fillStyle = PAPER; ctx.fill();
  ctx.beginPath(); line(ctx, [...right, [x + h * 0.06, y], [x + 1, y - h * 0.45]]); ctx.closePath(); ctx.fillStyle = 'rgba(74,40,14,.5)'; ctx.fill();
  ctx.beginPath(); line(ctx, [...left, ...right]); ctx.lineWidth = 3.6; ctx.stroke();
}

const DRAW = {
  isle(ctx, rnd) {
    const rocks = scatter(rnd, 2 + Math.floor(rnd() * 2)), rock = ([x, y]) => islet(ctx, x, y, 6.5 + rnd() * 3.5, 4.5 + rnd() * 1.5, rnd);
    rocks.filter(([, y]) => y < -21).forEach(rock);
    islet(ctx, 0, -20, 30 + rnd() * 6, 13 + rnd() * 3, rnd);
    const tree = (x, y, r) => { ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x, y - 6); ctx.lineWidth = 4; ctx.stroke(); crown(ctx, x, y - 11, r, rnd); };
    const look = rnd();
    if (look < 0.4) { crag(ctx, -7, -17, 34 + rnd() * 8, rnd); tree(16, -17, 9); }
    else if (look < 0.7) { tree(-9, -21, 11); tree(8, -17, 10); }
    else { crag(ctx, 8, -19, 27 + rnd() * 6, rnd); crag(ctx, -11, -16, 18 + rnd() * 5, rnd); }
    rocks.filter(([, y]) => y >= -21).forEach(rock);
  },
  rocks(ctx, rnd) { for (const [x, y] of [[-17, -27], [15, -24], [-3, -10]]) islet(ctx, x + (rnd() - 0.5) * 6, y, 9 + rnd() * 6, 6 + rnd() * 2, rnd); },
  mountain(ctx, rnd) {
    if (rnd() > 0.45) summit(ctx, rnd, { x: rnd() > 0.5 ? 26 : -26, width: 52, height: 40 + rnd() * 16 });
    summit(ctx, rnd, { width: 82 + rnd() * 12, height: 66 + rnd() * 18 }); melt(ctx, 15);
  },
  peak(ctx, rnd) {
    summit(ctx, rnd, { x: -27, width: 50, height: 52 + rnd() * 14 });
    summit(ctx, rnd, { width: 74 + rnd() * 10, height: 90 + rnd() * 10, snow: true }); melt(ctx, 15);
  },
  volcano(ctx, rnd) {
    const [x, y] = summit(ctx, rnd, { width: 96, height: 60 + rnd() * 10, crater: true }); melt(ctx, 14);
    ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.bezierCurveTo(x - 14, y - 14, x + 12, y - 20, x - 2, y - 32); ctx.lineWidth = 3; ctx.globalAlpha = 0.55; ctx.stroke(); ctx.globalAlpha = 1;
  },
  hill(ctx, rnd) {
    for (const [x, w, h] of [[-20, 60, 30 + rnd() * 10], [20, 66, 36 + rnd() * 12]]) {
      ctx.beginPath(); ctx.moveTo(x - w / 2, 0); ctx.bezierCurveTo(x - w * 0.3, -h * 1.25, x + w * 0.25, -h * 1.3, x + w / 2, 0);
      ctx.fillStyle = PAPER; ctx.fill(); ctx.lineWidth = 4.4; ctx.stroke();
      ctx.beginPath(); for (let i = 0; i < 4; i++) { const a = x + w * (0.1 + i * 0.085); ctx.moveTo(a, -h * (0.78 - i * 0.14)); ctx.lineTo(a + 5, -h * (0.34 - i * 0.07)); }
      ctx.lineWidth = 2.6; ctx.globalAlpha = 0.6; ctx.stroke(); ctx.globalAlpha = 1;
    }
  },
  tree(ctx, rnd) {
    const n = rnd() > 0.5 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 34 + (rnd() - 0.5) * 8, y = i % 2 ? 0 : -10 - rnd() * 6, r = 17 + rnd() * 5;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 20); ctx.lineWidth = 6; ctx.stroke(); crown(ctx, x, y - 32, r, rnd);
    }
  },
  jungle(ctx, rnd) {
    for (const [x, y] of [[-26, -12], [24, -14], [0, 0]]) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 18); ctx.lineWidth = 6; ctx.stroke(); crown(ctx, x, y - 30, 20 + rnd() * 5, rnd); }
  },
  pine(ctx, rnd) {
    const n = rnd() > 0.4 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 40, h = 56 + rnd() * 18, y = i ? 0 : -8;
      ctx.beginPath(); ctx.moveTo(x, y - h);
      for (let k = 1; k <= 3; k++) { ctx.lineTo(x + 6 + k * 5, y - h + (k * (h - 10)) / 3); ctx.lineTo(x + 2 + k * 3, y - h + (k * (h - 10)) / 3 - 3); }
      for (let k = 3; k >= 1; k--) { ctx.lineTo(x - 2 - k * 3, y - h + (k * (h - 10)) / 3 - 3); ctx.lineTo(x - 6 - k * 5, y - h + (k * (h - 10)) / 3); }
      ctx.closePath(); ctx.fillStyle = '#f3e6c4'; ctx.fill(); ctx.lineWidth = 4.4; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y - 10); ctx.lineTo(x, y); ctx.lineWidth = 5; ctx.stroke();
    }
  },
  marsh(ctx, rnd) {
    ctx.beginPath(); ctx.moveTo(-42, 0); ctx.lineTo(42, 0); ctx.moveTo(-20, 11); ctx.lineTo(24, 11);
    for (const x of [-16, -6, 4, 14]) { ctx.moveTo(x, -2); ctx.quadraticCurveTo(x, -18, x * 1.7 + (rnd() - 0.5) * 6, -30 - rnd() * 12); }
    ctx.lineWidth = 5; ctx.stroke();
  },
  dune(ctx, rnd) {
    ctx.beginPath(); ctx.moveTo(-46, 0); ctx.quadraticCurveTo(-14, -30 - rnd() * 8, 10, -6); ctx.quadraticCurveTo(26, -20, 46, -2); ctx.lineWidth = 3.6; ctx.stroke();
    ctx.beginPath(); for (let i = 0; i < 9; i++) { const x = -34 + rnd() * 76, y = 3 + rnd() * 14; ctx.moveTo(x + 2, y); ctx.arc(x, y, 1.9, 0, 7); } ctx.fillStyle = INK; ctx.globalAlpha = 0.6; ctx.fill(); ctx.globalAlpha = 1;
  },
  mesa(ctx, rnd) {
    const h = 38 + rnd() * 14, a = -30 + rnd() * 6, b = 24 + rnd() * 8;
    const left = jag([-44, 0], [a, -h], 0.2, rnd, 2), top = jag([a, -h], [b, -h + 3], 0.06, rnd, 2), right = jag([b, -h + 3], [44, 0], 0.2, rnd, 2);
    ctx.beginPath(); line(ctx, [...left, ...top, ...right]); ctx.closePath(); ctx.fillStyle = PAPER; ctx.fill();
    ctx.beginPath(); line(ctx, [[b - 16, -h + 2], ...right, [14, 0]]); ctx.closePath(); ctx.fillStyle = 'rgba(92,52,20,.42)'; ctx.fill();
    ctx.beginPath(); line(ctx, [...left, ...top, ...right]); ctx.lineWidth = 4; ctx.stroke();
    ctx.beginPath(); for (let i = 0; i < 5; i++) { const x = a + 8 + i * 11; ctx.moveTo(x, -h + 9); ctx.lineTo(x - 2 + rnd() * 4, -h + 20 + rnd() * 12); } ctx.lineWidth = 2.4; ctx.globalAlpha = 0.6; ctx.stroke(); ctx.globalAlpha = 1; melt(ctx, 9);
  },
  dead(ctx, rnd) {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(2, -30); ctx.lineTo(-4, -58); ctx.moveTo(1, -26); ctx.lineTo(20, -46 - rnd() * 8); ctx.moveTo(11, -37); ctx.lineTo(12, -54); ctx.moveTo(0, -36); ctx.lineTo(-18, -50 - rnd() * 6); ctx.moveTo(-10, 1); ctx.lineTo(14, 1);
    ctx.lineWidth = 4.6; ctx.stroke();
  },
};

const sprites = new Map();
function sprite(kind, variant) {
  const id = `${kind}${variant}`;
  if (!sprites.has(id)) {
    const canvas = Object.assign(document.createElement('canvas'), { width: SIZE * SCALE, height: SIZE * SCALE }), ctx = canvas.getContext('2d');
    ctx.setTransform(SCALE, 0, 0, SCALE, (SIZE / 2) * SCALE, (SIZE - 14) * SCALE);
    ctx.strokeStyle = INK; ctx.lineCap = ctx.lineJoin = 'round';
    DRAW[kind](ctx, random(variant * 131 + kind.length * 7919 + kind.charCodeAt(0)));
    sprites.set(id, canvas);
  }
  return sprites.get(id);
}
/** (x, y): foot of the drawing, in pixels. size: width of its base. */
export function drawGlyph(ctx, kind, variant, x, y, size) {
  const k = (size / 100) * SIZE;
  ctx.drawImage(sprite(kind, variant % VARIANTS), x - k / 2, y - k * ((SIZE - 14) / SIZE), k, k);
}
