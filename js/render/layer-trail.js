/**
 * The way of the party token, in red brush strokes, like the routes of old adventure films: a ring where it set off, a cross where it stands.
 * A dot in each cell, so that they can be told and counted; the corners are softened, without ever leaving the cells. Everything is drawn from the cells: same strokes on every screen.
 */
import { hexToWorld } from '../core/hex.js';
import { itemPoint } from '../core/campaign.js';
import { plural } from '../core/i18n.js';
import { BODY, clamp } from './mark-shapes.js';

const RED = '#d2281b', DEEP = '#8a140c', CREAM = '#fff4dc', SHADE = 'rgba(40,14,6,.3)';
const COUNT_FONT = '"Grenze Gotisch", serif';
const STEPS = [5, 10, 25, 50, 100, 250, 500]; // cells between two milestones, whichever leaves them enough room
const CELL_SCALE = 12; // pixels per cell radius from which each cell is marked
export const REST = 0.55; // opacity of a way already walked

/** Always the same chance: a stroke does not tremble from one frame to the next. */
const chance = (i, k = 0) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const mix = (a, b, t) => a + (b - a) * t;
const half = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
/**
 * The line through these points, with its corners softened: gives the point after so many steps, whole or not. It always goes through the
 * middle of each step, so cutting the end of a way short does not change what comes before. Turning back stays sharp: it would fall short of its cell.
 */
function softWay(points) {
  const last = points.length - 1;
  return (steps) => {
    const t = clamp(steps, 0, last), i = Math.round(t), p = points[i];
    if (!last) return p;
    if (i > 0 && i < last) {
      const a = half(points[i - 1], p), b = half(p, points[i + 1]), u = t - i + 0.5, v = 1 - u;
      if (Math.hypot(a[0] + b[0] - 2 * p[0], a[1] + b[1] - 2 * p[1]) < 1.8 * Math.hypot(a[0] - p[0], a[1] - p[1])) return [0, 1].map((k) => v * v * a[k] + 2 * u * v * p[k] + u * u * b[k]);
    }
    const j = Math.min(Math.floor(t), last - 1);
    return [mix(points[j][0], points[j + 1][0], t - j), mix(points[j][1], points[j + 1][1], t - j)];
  };
}
const markSize = (s) => clamp(s * 0.5, 10, 14);

/**
 * ways: lists of cells, drawn as one: where two overlap, the ink is no thicker. count: cells walked before them, for the milestones.
 * inked: steps already walked, the rest being only planned. fresh: the ink is still wet, close behind the token.
 * ring: how visible the one where each way starts. cross: how large to draw the one on the last cell; 0, none.
 */
export function drawTrail(ctx, { camera, ways, count = 0, inked = Infinity, fresh = false, alpha = 1, ring = 1, cross = 0 }) {
  const { s } = camera, near = s >= CELL_SCALE, pitch = s * Math.sqrt(3), size = markSize(s), each = STEPS.find((k) => k * pitch >= 74) ?? 1000;
  const seen = ([x, y], m = 40) => x > -m && y > -m && x < camera.width + m && y < camera.height + m;
  const dash = clamp(s * 0.5, 9.5, 15), gap = dash * 0.6, width = clamp(s * 0.22, 4, 6.4);
  const done = [], ahead = [], dots = [[], []], milestones = [];
  const lines = ways.map((cells) => cells.map((c) => camera.toScreen(...hexToWorld(...c))));
  let before = count;
  lines.forEach((points, w) => {
    const last = points.length - 1;
    const soft = softWay(points), at = (d) => soft(d / pitch);
    const put = (a, b, seed) => { if (seen(at((a + b) / 2))) ((a + b) / 2 <= inked * pitch ? done : ahead).push([at, a, b, seed]); };
    points.forEach((p, i) => {
      if (!last || !seen(p)) return;
      const n = before + i, left = last - i;
      if (i > 0 && i <= inked && n % each === 0 && (left >= each * 0.25 || w < lines.length - 1)) milestones.push([soft(i), n, i]);
      else if (near && i > 0 && left > 0) dots[i <= inked ? 0 : 1].push(soft(i));
    });
    // Close by, whole strokes between two centres; from afar a cell is shorter than a stroke, which then runs along several.
    if (near) {
      const n = Math.max(1, Math.round((pitch - 16 + gap) / (dash + gap)));
      for (let i = 0; i < last; i++) {
        if (!seen(points[i], 80)) continue;
        const from = i * pitch + (i || !ring ? 8 : size + 4), part = ((i + 1) * pitch - 8 - from + gap) / n; // a stroke and the gap after it
        for (let k = 0; k < n; k++) put(from + k * part, from + (k + 1) * part - gap, i * 5 + k);
      }
    } else if (last) for (let a = ring ? size + 5 : 0, i = 0; a < last * pitch - 2; a += dash + gap, i++) put(a, Math.min(last * pitch, a + dash * (0.84 + 0.3 * chance(i, 3))), i);
    before += last;
  });

  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  const strokes = (list, scale) => { ctx.beginPath(); for (const [at, a, b, seed] of list) brush(ctx, at, a, b, width * scale * (fresh ? 1 + 0.75 * clamp(1 - (inked * pitch - a) / 70, 0, 1) : 1), seed); };
  if (ahead.length) {
    strokes(ahead, 0.72); ctx.globalAlpha = alpha * 0.55;
    ctx.strokeStyle = CREAM; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = RED; ctx.fill();
  }
  if (done.length) { strokes(done, 1); ctx.globalAlpha = alpha; paint(ctx, 3.4); }
  dots.forEach((list, k) => { // one in each cell
    if (!list.length) return;
    const r = k ? 3.8 : 5;
    ctx.beginPath(); for (const [x, y] of list) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 7); }
    ctx.globalAlpha = alpha * (k ? 0.55 : 1);
    ctx.strokeStyle = CREAM; ctx.lineWidth = 3; ctx.stroke(); ctx.fillStyle = RED; ctx.fill();
  });
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.globalAlpha = alpha;
  const placed = [];
  for (const [p, n, i] of milestones.reverse()) { // the latest first: on the way back, they would pile up on the first ones
    if (placed.some((o) => Math.hypot(o[0] - p[0], o[1] - p[1]) < 30)) continue;
    placed.push(p);
    const [x, y] = p, z = fresh ? 1.5 - 0.5 * clamp(((inked - i) * pitch) / 40, 0, 1) : 1;
    ctx.beginPath(); ctx.arc(x, y, (n > 999 ? 16 : n > 99 ? 13 : 10.5) * z, 0, 7); ctx.fillStyle = CREAM; ctx.fill(); ctx.strokeStyle = RED; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = DEEP; ctx.font = `800 ${12.5 * z}px ${BODY}`; ctx.fillText(n, x, y + 0.8);
  }
  ctx.restore();
  if (ring) for (const points of lines) if (points.length > 1 && seen(points[0])) drawRing(ctx, points[0], size, alpha * ring);
  if (cross) drawCross(ctx, lines.at(-1).at(-1), size * 1.28 * cross);
}

/** Ink with its shadow, a light rim so that it reads on any terrain, and a darker edge. */
function paint(ctx, rim) {
  const alpha = ctx.globalAlpha;
  ctx.save(); ctx.translate(1, 2.2); ctx.fillStyle = SHADE; ctx.fill(); ctx.restore();
  ctx.strokeStyle = CREAM; ctx.lineWidth = rim; ctx.stroke(); ctx.fillStyle = RED; ctx.fill();
  ctx.globalAlpha = alpha * 0.6; ctx.strokeStyle = DEEP; ctx.lineWidth = 0.8; ctx.stroke(); ctx.globalAlpha = alpha;
}

/** One stroke from a to b along the way: round ends, and edges that are never quite straight. */
function brush(ctx, at, a, b, w, seed) {
  const n = 5, left = [], right = [], off = (chance(seed, 9) - 0.5) * w * 0.34;
  for (let i = 0; i <= n; i++) {
    const t = i / n, d = mix(a, b, t), [x, y] = at(d), [x0, y0] = at(d - 1), [x1, y1] = at(d + 1), l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
    const body = (w / 2) * Math.sin(Math.PI * clamp(t, 0.05, 0.95)) ** 0.35, u = body * (0.88 + 0.28 * chance(seed, i)) + off, v = body * (0.88 + 0.28 * chance(seed, i + 20)) - off;
    left.push([x + nx * u, y + ny * u]); right.unshift([x - nx * v, y - ny * v]);
  }
  const rim = [...left, ...right];
  ctx.moveTo(...half(rim.at(-1), rim[0]));
  rim.forEach((p, i) => ctx.quadraticCurveTo(...p, ...half(p, rim[(i + 1) % rim.length])));
  ctx.closePath();
}

/** Where it set off: a ring drawn by hand, whose ends do not quite meet. */
function drawRing(ctx, [x, y], r, alpha) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i <= 26; i++) {
    const a = -1.9 + (i / 24) * Math.PI * 2, k = r * (1 + 0.07 * Math.sin(a * 2 + 1) + 0.035 * Math.sin(a * 5 + 2)) + (i / 26) * 1.4;
    ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k * 0.96);
  }
  ctx.fillStyle = 'rgba(255,244,220,.5)'; ctx.fill();
  ctx.strokeStyle = CREAM; ctx.lineWidth = 6.4; ctx.stroke(); ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.34, 0, 7); ctx.fillStyle = RED; ctx.fill();
  ctx.restore();
}

/** The cell the party is in: two strokes of the brush. */
function drawCross(ctx, [x, y], r) {
  const stroke = (x0, y0, x1, y1, bend) => {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), w = r * 0.2;
    const at = (t, k) => { const o = k * w + bend * Math.sin(Math.PI * t); return [x + x0 + dx * t - (dy / l) * o, y + y0 + dy * t + (dx / l) * o]; };
    ctx.moveTo(...at(0, 0.5)); ctx.quadraticCurveTo(...at(0.45, 1.45), ...at(1, 0.35)); ctx.lineTo(...at(1.03, -0.15)); ctx.quadraticCurveTo(...at(0.5, -1.25), ...at(0.02, -0.75)); ctx.closePath();
  };
  ctx.save(); ctx.lineJoin = 'round'; ctx.beginPath();
  stroke(-r * 0.82, -r * 0.86, r * 0.84, r * 0.8, r * 0.07); stroke(r * 0.86, -r * 0.78, -r * 0.8, r * 0.88, -r * 0.06);
  paint(ctx, 4.6);
  ctx.restore();
}

/** The cells walked, on a label above the token. bump: 0 to 1, it has just changed. */
export function drawTally(ctx, camera, x, y, n, { alpha = 1, bump = 0 } = {}) {
  const size = clamp(camera.s * 0.6, 15, 26), number = String(n), [before, after] = plural(n, '{n} case', '{n} cases').split(number).map((t) => t.trim()), unit = after || before, h = 38;
  ctx.save(); ctx.globalAlpha = alpha; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
  ctx.font = `600 30px ${COUNT_FONT}`; const a = ctx.measureText(number).width;
  ctx.font = `700 15px ${BODY}`; const w = a + ctx.measureText(unit).width + 34, top = y - size * 3.35;
  ctx.translate(clamp(x, w / 2 + 8, camera.width - w / 2 - 8), top < 30 ? y + size * 3 : top);
  ctx.scale(1 + bump * 0.08, 1 + bump * 0.08); ctx.rotate(-0.025); ctx.translate(-w / 2, 0);
  const shape = (dx, dy) => { ctx.beginPath(); [[11, -h / 2], [w, -h / 2], [w, h / 2], [11, h / 2], [0, h / 2 - 11], [0, 11 - h / 2]].forEach(([u, v]) => ctx.lineTo(u + dx, v + dy)); ctx.closePath(); };
  shape(1.5, 3); ctx.fillStyle = SHADE; ctx.fill();
  shape(0, 0); ctx.fillStyle = CREAM; ctx.fill(); ctx.strokeStyle = RED; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(9.5, 0, 2.6, 0, 7); ctx.fillStyle = RED; ctx.fill();
  ctx.font = `600 30px ${COUNT_FONT}`; ctx.fillStyle = '#b3261b'; ctx.fillText(number, 19, 1);
  ctx.font = `700 15px ${BODY}`; ctx.fillStyle = '#5b2a1c'; ctx.fillText(unit, 25 + a, 3);
  ctx.restore();
}

/** Something stops the party: a speech bubble above its token, or above the cell where the GM has it in store. t: ms since it appeared. */
export function drawAlert(ctx, [x, y], { t = Infinity, alpha = 1, scale = 1 } = {}) {
  const grow = t > 2000 ? 1 : t < 90 ? 1.35 * (t / 90) : 1 + 0.35 * Math.exp(-(t - 90) / 90) * Math.cos((t - 90) / 50), w = 19, h = 42;
  if (!grow) return;
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.scale(grow * scale, grow * scale); ctx.rotate(0.05); ctx.lineJoin = 'round';
  const bubble = (dx, dy) => { ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(dx - 7, dy - 11); ctx.lineTo(dx - w, dy - 15); ctx.lineTo(dx - w + 2, dy - 11 - h); ctx.lineTo(dx + w - 1, dy - 13 - h); ctx.lineTo(dx + w, dy - 13); ctx.lineTo(dx + 5, dy - 11); ctx.closePath(); };
  bubble(1.5, 3); ctx.fillStyle = SHADE; ctx.fill();
  bubble(0, 0); ctx.fillStyle = CREAM; ctx.fill(); ctx.strokeStyle = RED; ctx.lineWidth = 2.6; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-5.5, -46); ctx.quadraticCurveTo(0, -50, 5.5, -47); ctx.lineTo(2.4, -27); ctx.quadraticCurveTo(0, -25, -2.4, -27); ctx.closePath();
  ctx.moveTo(4, -19.5); ctx.arc(0, -19.5, 4, 0, 7); ctx.fillStyle = RED; ctx.fill();
  ctx.restore();
}

/** The token has arrived: two rings and a few drops of ink. t: 0 to 1. */
export function drawSplash(ctx, [x, y], t) {
  const out = 1 - (1 - t) ** 3;
  ctx.save(); ctx.globalAlpha = 1 - t; ctx.strokeStyle = ctx.fillStyle = RED;
  for (const k of [1, 0.66]) { ctx.beginPath(); ctx.arc(x, y, 16 + 46 * out * k, 0, 7); ctx.lineWidth = 4 * (1 - t) + 0.6; ctx.stroke(); }
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + chance(i, 5), d = (20 + chance(i, 6) * 26) * (0.5 + out);
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, (1.3 + chance(i, 7) * 2.2) * (1 - t * 0.6), 0, 7); ctx.fill();
  }
  ctx.restore();
}

/** Point of the map where the token is after so many steps; the two ends may be on a border. */
export function pointOnWay(cells, steps, from, to) {
  const points = cells.map((c) => hexToWorld(...c));
  points[0] = itemPoint(from); points[points.length - 1] = itemPoint(to);
  return softWay(points)(steps);
}
