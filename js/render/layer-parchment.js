/**
 * The continent level drawn as an old map: paper, inked coasts, relief. A setting of the world (world.parchment).
 * Everything comes from the cells and from fixed noise: the same map always gives the same drawing, on every screen.
 *
 * A party sees two maps in one: the outlines it was given, in pale ink, and over them what it has explored, drawn from the real cells.
 */
import { ATLAS_UNIT } from '../core/atlas.js';
import { CHUNK_CELLS, OFFSETS, cellToChunk, chunkCenter, chunkKey, parseKey } from '../core/chunks.js';
import { clipLoop, insideTest, visitVisible } from '../core/clip.js';
import { simplifyLine } from '../core/contours.js';
import { SQRT3, hexDisk, hexToWorld, worldToHex } from '../core/hex.js';
import { HAS_ISLES, IS_LAND, TERRAINS, terrainIndex } from '../core/terrain.js';
import { Camera } from './camera.js';
import { hash2, noise } from './noise.js';
import { drawGlyph } from './parchment-glyphs.js';

export const INK = '#3a2413';
/** Overflow of its canvas around the screen (px), also in css/map.css: moving around slides the drawing instead of redoing it. */
const MARGIN = 240;
const MAX_STRETCH = 1.7; // beyond, the drawing looks blurred even in motion
const START = 0.25;      // share of the margin used up before the next drawing begins, aside
const GLYPHS = 90;       // drawn in one step
const PACE = 160;        // ms between two drawings while the terrain or the fog is being painted
export const PARCHMENT_FONT = 'Caveat';
const SEA = '#d3a866', LAND = '#ecd6a4', LIT = '#fbeec9';
const PADDING = 0.35; // margin around the screen, so that panning reuses the lines
const AHEAD = 0.18;   // once less than this is left, the next lines are prepared while the map slides
const SLICE = 4;      // ms given to it on each frame: done in one go, the map would freeze for a moment
const OVERFLOW = 60;  // px: widest stroke, tallest drawing, and how far a line may be bent. Too little would show: strips are drawn side by side
const FADE = [[18, 0.22], [15, 0.25], [12, 0.3], [9, 0.4], [6, 0.6], [3.5, 1]]; // around a cut, in world units: see layer-atlas.js

const smooth = (t) => { const v = Math.min(1, Math.max(0, t)); return v * v * (3 - 2 * v); };

// ——— Lines ———
/**
 * One deformation of the whole plane, [wavelength, amplitude] in world units, rather than one per line:
 * the two banks of a river, a border and the coast it reaches bend together and never cross.
 */
const OCTAVES = [[9, 1.5], [3.9, 1], [2, 0.72], [1.05, 0.44], [0.55, 0.25], [0.28, 0.13]];
function bend(x, y, detail) {
  let dx = 0, dy = 0;
  for (const [length, size] of OCTAVES) {
    if (length < detail) break;
    dx += size * noise(x / length + 31.7, y / length - 12.3);
    dy += size * noise(x / length - 77.1, y / length + 45.9);
  }
  return [x + dx, y + dy];
}

function lineOf(points, closed) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    x0 = Math.min(x0, points[i]); x1 = Math.max(x1, points[i]);
    y0 = Math.min(y0, points[i + 1]); y1 = Math.max(y1, points[i + 1]);
  }
  return { points, closed, x0, y0, x1, y1 };
}

const softened = new WeakMap();
/** A line without its hexagon teeth: the middle of each edge, then a weighted mean of its neighbours. Local, so a retouch moves nothing further away. */
function soften(line) {
  if (softened.has(line)) return softened.get(line);
  const { points: p, closed } = line, n = p.length / 2, mid = [];
  if (!closed) mid.push(p[0], p[1]);
  for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n; mid.push((p[2 * i] + p[2 * j]) / 2, (p[2 * i + 1] + p[2 * j + 1]) / 2); }
  if (!closed) mid.push(p[2 * n - 2], p[2 * n - 1]);
  const m = mid.length / 2, weights = [6, 4, 1], out = [];
  for (let i = 0; i < m; i++) {
    let x = 0, y = 0, w = 0;
    for (let k = -2; k <= 2; k++) {
      const at = closed ? (i + k + 2 * m) % m : i + k;
      if (at < 0 || at >= m || (!closed && (i === 0 || i === m - 1) && k)) continue; // the ends of an open line stay put
      const v = weights[Math.abs(k)];
      x += mid[2 * at] * v; y += mid[2 * at + 1] * v; w += v;
    }
    out.push(x / w, y / w);
  }
  const soft = lineOf(m < 6 ? mid : out, closed);
  softened.set(line, soft);
  return soft;
}

/** Corners cut off, for the coarse lines a party receives. */
function rounded(points, closed) {
  let p = points.map((v) => v / ATLAS_UNIT);
  for (let t = 0; t < 3; t++) {
    const out = closed ? [] : [p[0], p[1]], n = p.length / 2;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n, a = p[2 * i], b = p[2 * i + 1], c = p[2 * j], d = p[2 * j + 1];
      out.push(a * 0.75 + c * 0.25, b * 0.75 + d * 0.25, a * 0.25 + c * 0.75, b * 0.25 + d * 0.75);
    }
    if (!closed) out.push(p[2 * n - 2], p[2 * n - 1]);
    p = out;
  }
  return lineOf(p, closed);
}

/** points: flat list. Returns [[x, y], …], bent, with a point every pixel or so. Pauses now and then, see SLICE. */
function* roughen(points, closed, detail) {
  const out = [], n = points.length / 2, step = detail * 0.36;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n, x = points[2 * i], y = points[2 * i + 1], dx = points[2 * j] - x, dy = points[2 * j + 1] - y;
    const k = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step));
    for (let t = 0; t < k; t++) out.push(bend(x + (dx * t) / k, y + (dy * t) / k, detail));
    if (i % 64 === 63) yield;
  }
  if (!closed) out.push(bend(points[2 * n - 2], points[2 * n - 1], detail));
  return out;
}
function addTo(path, pts, closed) {
  pts.forEach(([x, y], i) => { if (i) path.lineTo(x, y); else path.moveTo(x, y); });
  if (closed) path.closePath();
}
/** Broken line off a coast. The land lies on the right of its direction (see contours.js), hence the side. keep: share drawn, between -1 and 1. */
function addOffshore(path, pts, gap, keep) {
  const last = pts.length - 1;
  let pen = false, px = 0, py = 0;
  for (let i = 0; i <= last; i++) {
    const [x0, y0] = pts[Math.max(0, i - 4)], [x1, y1] = pts[Math.min(last, i + 4)], [x, y] = pts[i];
    const l = Math.hypot(x1 - x0, y1 - y0) || 1, d = gap * (1 + 0.28 * noise(x / gap / 2.2, y / gap / 2.2));
    const nx = x + ((y1 - y0) / l) * d, ny = y - ((x1 - x0) / l) * d;
    const back = i > 0 && (nx - px) * (x1 - x0) + (ny - py) * (y1 - y0) <= 0; // inside a sharp bend, the line would fold over itself
    if (back || noise(x / gap / 1.5 + 9, y / gap / 1.5) > keep) pen = false;
    else { if (pen) path.lineTo(nx, ny); else path.moveTo(nx, ny); pen = true; }
    px = nx; py = ny;
  }
}

// ——— Paper ———
const TILE = 512;
let sheet = null;
/** Seamless sheet: fibres, grain and stains, as a brown veil of uneven strength. */
function paperTile() {
  if (sheet) return sheet;
  sheet = Object.assign(document.createElement('canvas'), { width: TILE, height: TILE });
  const ctx = sheet.getContext('2d'), img = ctx.createImageData(TILE, TILE);
  const sum = (layers, u, v) => layers.reduce((n, [f, w]) => n + w * noise(u * f + 0.37, v * f + 0.71, f), 0);
  // The broad shades are worked out on a coarser grid, then blended: four times faster, and it does not show.
  const N = 128, broad = Float32Array.from({ length: N * N }, (_, i) => {
    const u = (i % N) / N, v = Math.floor(i / N) / N;
    return sum([[4, 0.34], [9, 0.24], [21, 0.17]], u, v) * 0.3 + Math.max(0, noise(u * 6 + 0.2, v * 6 + 0.6, 6) - 0.42) * 0.5;
  });
  const shade = (x, y) => {
    const fx = (x / TILE) * N, fy = (y / TILE) * N, x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, v = fy - y0, x1 = (x0 + 1) % N, y1 = (y0 + 1) % N;
    return (broad[y0 * N + x0] * (1 - u) + broad[y0 * N + x1] * u) * (1 - v) + (broad[y1 * N + x0] * (1 - u) + broad[y1 * N + x1] * u) * v;
  };
  for (let y = 0, i = 0; y < TILE; y++) for (let x = 0; x < TILE; x++, i += 4) {
    const v = shade(x, y) + 0.3 * sum([[52, 0.13], [128, 0.12]], x / TILE, y / TILE);
    img.data[i] = 92; img.data[i + 1] = 52; img.data[i + 2] = 16;
    img.data[i + 3] = 255 * Math.min(1, Math.max(0, 0.13 + v + (hash2(x, y) - 0.5) * 0.09));
  }
  ctx.putImageData(img, 0, 0);
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 150; i++) {
    const x = hash2(i, 1) * TILE, y = hash2(i, 2) * TILE, a = hash2(i, 3) * 6.28, l = 5 + hash2(i, 4) * 13;
    ctx.strokeStyle = hash2(i, 5) > 0.5 ? 'rgba(70,38,12,.16)' : 'rgba(255,238,200,.2)';
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a + 0.7) * l * 1.6, y + Math.sin(a + 0.7) * l * 1.6); ctx.stroke();
  }
  return sheet;
}
/** The sheet is fixed to the world and grows with it; a finer one takes over before it looks blown up. Same idea as the clouds of the fog. */
function drawPaper(ctx, camera, strength = 1) {
  const level = Math.log2(camera.s / 1.5), step = Math.floor(level), blend = smooth(level - step);
  const [ox, oy] = camera.toScreen(0, 0);
  for (const [n, alpha] of [[step, 1 - blend], [step + 1, blend]]) {
    if (alpha < 0.01) continue;
    const pattern = ctx.createPattern(paperTile(), 'repeat');
    pattern.setTransform(new DOMMatrix().translate(ox, oy).scale(0.85 * 2 ** (level - n)));
    ctx.globalAlpha = alpha * strength; ctx.fillStyle = pattern; ctx.fillRect(0, 0, camera.width, camera.height);
  }
  ctx.globalAlpha = 1;
}
/** What is fixed to the screen: the worn edges of the sheet, and a compass rose. */
export function drawFrame(ctx, camera, alpha) {
  ctx.save(); ctx.globalAlpha = alpha;
  drawEdges(ctx, camera);
  if (camera.width > 700) drawRose(ctx, camera.width - 78, camera.height - 92, 50, alpha); // on a phone, the zoom bar takes up that corner
  ctx.restore();
}
function drawEdges(ctx, { width: w, height: h }) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.hypot(w, h) * 0.56);
  g.addColorStop(0, 'rgba(84,42,10,0)'); g.addColorStop(0.55, 'rgba(84,42,10,.13)'); g.addColorStop(1, 'rgba(58,26,6,.55)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

// ——— Relief ———
/** Per terrain: drawing, spacing (px), size (px), share of the spots used. A plain stays bare. */
const RELIEF = {
  t: ['mountain', 25, 30, 1], x: ['peak', 25, 36, 1], v: ['volcano', 25, 29, 0.8], c: ['hill', 19, 17, 0.62], f: ['tree', 13, 13, 0.86], j: ['jungle', 13, 14, 0.92],
  m: ['marsh', 19, 13, 0.6], d: ['dune', 25, 19, 0.42], a: ['mesa', 25, 20, 0.6], n: ['pine', 19, 13, 0.36], r: ['dead', 19, 14, 0.5],
};
const BY_INDEX = TERRAINS.map((t) => RELIEF[t.code] ?? null);
const HIGH = TERRAINS.map((t) => 'txva'.includes(t.code));
const SPACINGS = [...new Set(Object.values(RELIEF).map((r) => r[1]))].sort((a, b) => a - b);
const ORDER = [0, 0.5, 0.75, 0.25]; // 2 × 2 ordered dither: an evenly thinned grid

const MAX_GRID = 2e6; // cells
/** Reads the terrain under a point: an index, or -1. After each call, `pale` tells whether the party has not been there.
 * Thousands of points are read for one drawing, several per cell: what each cell holds is worked out once, in a grid that covers the view. */
function terrainReader(scene, camera) {
  const distant = scene.relief(), fog = scene.hasFog(), { x0, y0, x1, y1 } = camera.bounds(8 + OVERFLOW / camera.s);
  const q0 = Math.floor(x0 / 1.5), r0 = Math.floor(y0 / SQRT3 - x1 / 3) - 1, wide = Math.ceil(x1 / 1.5) - q0 + 1, high = Math.ceil(y1 / SQRT3 - x0 / 3) + 1 - r0;
  const grid = wide * high < MAX_GRID ? new Int16Array(wide * high) : null; // 0: not read yet
  const tiles = new Map(); // by number: making a text key for each cell took most of the time
  let last = null, tile = null;
  /** Terrain + 2, negative where it is pale: never 0. */
  const look = (q, r) => {
    const { a, b, i } = cellToChunk(q, r), id = a * 1048576 + b;
    if (id !== last) {
      last = id; tile = tiles.get(id);
      if (!tile) { const key = chunkKey(a, b); tiles.set(id, (tile = { chunk: scene.chunk(key), far: Object.hasOwn(distant, key) ? terrainIndex(distant[key]) : -1 })); }
    }
    const { chunk } = tile, t = (chunk.st[i] ? chunk.t[i] : tile.far) + 2;
    return fog && !chunk.fog[i] ? -t : t;
  };
  const read = (x, y) => {
    const [q, r] = worldToHex(x, y), i = q - q0, j = r - r0;
    let v;
    if (grid && i >= 0 && i < wide && j >= 0 && j < high) v = grid[i * high + j] ||= look(q, r); else v = look(q, r);
    read.pale = v < 0;
    return (v < 0 ? -v : v) - 2;
  };
  return read;
}

const BLOCK = 4; // world units
/** Which spacings of RELIEF may be needed around a point: a coarse mask, so as not to look for trees out at sea. */
function reliefMask(scene, visible, camera) {
  const { s } = camera, { x0, y0, x1, y1 } = camera.bounds(OVERFLOW / s), reach = 7 + (SPACINGS.at(-1) * 0.4) / s; // a tile, and how far a spot may lie from its place in the grid
  const wide = Math.ceil((x1 - x0) / BLOCK) + 1, high = Math.ceil((y1 - y0) / BLOCK) + 1, mask = new Uint8Array(wide * high);
  const stamp = (key, terrains) => {
    let bits = 0;
    for (const t of terrains) if (t >= 0 && BY_INDEX[t]) bits |= 1 << SPACINGS.indexOf(BY_INDEX[t][1]);
    if (!bits) return;
    const [x, y] = hexToWorld(...chunkCenter(...parseKey(key))), at = (v, from, n) => Math.min(n - 1, Math.max(0, Math.floor((v - from) / BLOCK)));
    if (x < x0 - reach || x > x1 + reach || y < y0 - reach || y > y1 + reach) return;
    for (let i = at(x - reach, x0, wide); i <= at(x + reach, x0, wide); i++) for (let j = at(y - reach, y0, high); j <= at(y + reach, y0, high); j++) mask[i * high + j] |= bits;
  };
  for (const { key } of visible) { const { st, t } = scene.chunk(key); stamp(key, new Set(t.filter((_, i) => st[i]))); }
  for (const [key, code] of Object.entries(scene.relief())) stamp(key, [terrainIndex(code)]);
  return (x, y, spacing) => {
    const i = Math.min(wide - 1, Math.max(0, Math.floor((x - x0) / BLOCK))), j = Math.min(high - 1, Math.max(0, Math.floor((y - y0) / BLOCK)));
    return mask[i * high + j] >> SPACINGS.indexOf(spacing) & 1;
  };
}

/** Glyphs keep their size on screen. As the zoom grows, new ones appear between the others, which do not move. onLand: for places known from the outline only. mayHold: see reliefMask(). */
function* collectRelief(camera, read, onLand, mayHold) {
  const { s } = camera, box = camera.bounds(OVERFLOW / s), out = [];
  const dry = (x, y) => { const t = read(x, y); return t < 0 || IS_LAND[t]; };
  for (const spacing of SPACINGS) {
    const w = 2 ** Math.floor(Math.log2(spacing / s)), h = w * 0.5; // on screen, between half the spacing and the whole of it
    const density = ((w * s) / spacing) ** 2;
    for (let j = Math.floor(box.y0 / h); j * h < box.y1; j++) for (let i = Math.floor(box.x0 / w); i * w < box.x1; i++) {
      if (density <= ORDER[(i & 1) + 2 * (j & 1)]) continue; // not grown yet, whatever follows
      if (!mayHold(i * w, j * h, spacing)) continue;
      const hx = i * w * 64, hy = j * w * 64; // a spot keeps its identity from one grid to the next
      const pick = hash2(hx, hy), grown = smooth((density - ORDER[(i & 1) + 2 * (j & 1)] - pick * 0.25) * 5);
      if (grown <= 0.05) continue;
      const x = i * w + ((hash2(hx + 7, hy) - 0.5) * spacing * 0.75) / s, y = j * h + ((hash2(hx, hy + 7) - 0.5) * spacing * 0.36) / s;
      const t = read(x, y), pale = read.pale, relief = t < 0 ? null : BY_INDEX[t];
      if (!relief || relief[1] !== spacing || hash2(hx + 3, hy + 5) > relief[3]) continue;
      let size = relief[2] * (0.8 + 0.2 * grown) * (0.82 + 0.36 * hash2(hx + 11, hy));
      const reach = (size * 0.42) / s;
      if (!dry(x - reach, y) || !dry(x + reach, y) || !dry(x, y + 2 / s)) continue; // no foot in the water
      if (pale && !(onLand(x - reach, y) && onLand(x + reach, y))) continue;
      if (HIGH[t]) { // higher at the heart of a range
        let mass = 0;
        for (const [dx, dy] of [[5, 0], [-5, 0], [3, 3], [-3, 3], [3, -3], [-3, -3]]) if (HIGH[read(x + dx, y + dy)]) mass++;
        size *= 0.72 + 0.075 * mass;
      }
      out.push({ x, y, size, kind: relief[0], variant: Math.floor(pick * 997), alpha: grown * (pale ? 0.4 : 1) });
    }
    yield;
  }
  return out.sort((a, b) => a.y - b.y);
}

const NEAR_ISLES = 46; // px: width from which hills and woods can be made out
/** Archipelagos: one drawing per biome, or per tile for the cells that belong to none. Every cell counts, on screen or not: otherwise the drawing would slide along with the view. */
function collectIsles(scene, visible, s) {
  const groups = new Map();
  for (const { key } of visible) {
    const c = scene.chunk(key);
    if (!c.isles) continue;
    for (let i = 0; i < CHUNK_CELLS; i++) if (c.st[i] && HAS_ISLES[c.t[i]]) groups.set(c.own[i] ?? key, [c.a, c.b, c.own[i]]);
  }
  const list = [...groups].map(([id, [a, b, own]]) => {
    let n = 0, x = 0, y = 0;
    for (const [da, db] of own ? AROUND : [[0, 0]]) {
      const c = scene.chunk(chunkKey(a + da, b + db));
      if (!c.isles) continue;
      const [cx, cy] = hexToWorld(...chunkCenter(c.a, c.b));
      for (let i = 0; i < CHUNK_CELLS; i++) {
        if (!c.st[i] || !HAS_ISLES[c.t[i]] || (c.own[i] ?? null) !== (own ?? null)) continue;
        const [ox, oy] = hexToWorld(...OFFSETS[i]);
        n++; x += cx + ox; y += cy + oy;
      }
    }
    x /= n; y /= n;
    const wide = Math.sqrt(n / CHUNK_CELLS);
    const size = Math.max(17, 13 * s * (n < 9 ? 0.75 : wide));
    return { id, x, y, kind: n < 9 ? 'rocks' : size < NEAR_ISLES ? 'isles' : 'isle', size, pick: hash2(Math.round(x * 2), Math.round(y * 2)) };
  });
  // Seen from afar they would pile up: of two neighbours, always the same one stays.
  return list.filter((g) => !list.some((o) => o !== g && (o.pick > g.pick || (o.pick === g.pick && o.id > g.id)) && Math.hypot(o.x - g.x, o.y - g.y) * s < 0.62 * Math.max(g.size, o.size)))
    .sort((a, b) => a.y - b.y);
}
const AROUND = hexDisk(0, 0, 2); // a biome may lie across tiles that do not touch

/** Pen waves, also where nothing is known: leaving a blank there would point at the land hidden from the party. */
function drawWaves(ctx, camera, isLand) {
  const { s } = camera, box = camera.bounds(OVERFLOW / s), w = 2 ** Math.round(Math.log2(74 / s)), r = 26 / s;
  ctx.beginPath();
  for (let j = Math.floor(box.y0 / w); j * w < box.y1; j++) for (let i = Math.floor(box.x0 / w); i * w < box.x1; i++) {
    const h = hash2(i * w * 16 + 3, j * w * 16);
    if (h > 0.5) continue;
    const x = (i + hash2(i, j * 3 + 1) * 0.8) * w, y = (j + hash2(i * 3 + 1, j) * 0.8) * w;
    if ([[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dy]) => isLand(x + dx, y + dy))) continue;
    const [px, py] = camera.toScreen(x, y), k = (4.2 + 2 * h) * 1.6;
    for (const [ox, oy, n] of [[0, 0, 3], [7, 5, 2]]) {
      ctx.moveTo(px + ox, py + oy);
      for (let q = 0; q < n; q++) ctx.quadraticCurveTo(px + ox + (q + 0.5) * k, py + oy - k / 2, px + ox + (q + 1) * k, py + oy);
    }
  }
  ctx.globalAlpha = 0.34; ctx.strokeStyle = INK; ctx.lineWidth = 0.9; ctx.lineCap = 'round'; ctx.stroke(); ctx.globalAlpha = 1;
}

function drawRose(ctx, x, y, r, alpha) {
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = 0.72 * alpha; ctx.strokeStyle = INK; ctx.lineJoin = 'round';
  for (const [k, w] of [[0.62, 1.1], [0.57, 0.6], [0.2, 0.8]]) { ctx.beginPath(); ctx.arc(0, 0, r * k, 0, 7); ctx.lineWidth = w; ctx.stroke(); }
  ctx.beginPath();
  for (let i = 0; i < 48; i++) { const c = Math.cos((i * Math.PI) / 24) * r, d = Math.sin((i * Math.PI) / 24) * r; ctx.moveTo(c * 0.57, d * 0.57); ctx.lineTo(c * 0.62, d * 0.62); }
  ctx.lineWidth = 0.7; ctx.stroke();
  for (const [turn, long, wide] of [[Math.PI / 4, r * 0.5, r * 0.12], [0, r * 0.86, r * 0.15]]) for (let i = 0; i < 4; i++) for (const side of [-1, 1]) {
    const a = turn + (i * Math.PI) / 2, b = a + (side * Math.PI) / 4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * long, Math.sin(a) * long); ctx.lineTo(Math.cos(b) * wide, Math.sin(b) * wide); ctx.closePath();
    ctx.fillStyle = side > 0 ? INK : LAND; ctx.fill(); ctx.lineWidth = 0.8; ctx.stroke();
  }
  ctx.fillStyle = INK; ctx.font = `700 ${r * 0.34}px ${PARCHMENT_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('N', 0, -r * 1.05);
  ctx.restore();
}

// ——— The layer ———
const tierOf = ({ s }) => Math.round(Math.log2(s) * 2) / 2;
/** Tiles to read beyond a view, in world units: an archipelago that sticks out into it, and the neighbour that may hide it (collectIsles). */
const around = ({ s }) => 10 + 40 / s;
const holds = (box, view) => view.x0 >= box.x0 && view.x1 <= box.x1 && view.y0 >= box.y0 && view.y1 <= box.y1;
export class ParchmentLayer {
  #source = []; #coarse = null; #window = null; #next = null; #thinned = null; #view = new Camera(); #version = -1; #ratio = 0; #at = 0; #lastScale = 0;
  #spare = document.createElement('canvas').getContext('2d');
  #sides = [0, 1].map(() => document.createElement('canvas').getContext('2d')); #coming = null; #steps = 20; #last = { x: 0, y: 0 }; #speed = [0, 0];

  /** Has anything it draws changed, besides the terrain and the fog? Those objects are replaced, never modified. */
  stale(scene) {
    const source = [scene, scene.atlas(), scene.cuts(), scene.frontiers(), scene.relief()];
    return source.some((v, i) => v !== this.#source[i]);
  }

  /** Lines ready to draw around the screen, for the current zoom. raw: outlines of the scene (contours.js). */
  #lines(scene, camera, raw) {
    if (this.stale(scene)) {
      this.#source = [scene, scene.atlas(), scene.cuts(), scene.frontiers(), scene.relief()];
      const read = (lines, closed) => Object.values(lines ?? {}).map((p) => rounded(p, closed));
      this.#coarse = scene.atlas() ? { land: read(scene.atlas(), true), cuts: read(scene.cuts(), false), borders: read(scene.frontiers(), false) } : null;
      this.#window = this.#next = this.#thinned = null;
    }
    const tier = tierOf(camera), view = camera.bounds(OVERFLOW / camera.s), fits = (w) => w && w.raw === raw && w.tier === tier && holds(w.box, view);
    if (fits(this.#window)) return this.#window;
    const next = fits(this.#next) ? this.#next : this.#start(scene, view, raw, tier);
    while (!this.#advance(next));
    return this.#window;
  }

  /** While the map slides: gets the lines further on ready, a little on each frame. */
  #prepare(scene, camera, raw) { // camera: that of a drawing, margins included
    const w = this.#window, tier = tierOf(camera);
    if (!w || w.raw !== raw || w.tier !== tier) return;
    const view = camera.bounds(OVERFLOW / camera.s), { box } = w;
    const room = Math.min(Math.min(view.x0 - box.x0, box.x1 - view.x1) / (view.x1 - view.x0), Math.min(view.y0 - box.y0, box.y1 - view.y1) / (view.y1 - view.y0));
    if (room > AHEAD) return;
    const n = this.#next, until = performance.now() + SLICE;
    const next = n && n.raw === raw && n.tier === tier && holds(n.box, view) ? n : this.#start(scene, view, raw, tier);
    while (!this.#advance(next) && performance.now() < until);
  }
  #start(scene, view, raw, tier) {
    const mx = (view.x1 - view.x0) * PADDING, my = (view.y1 - view.y0) * PADDING;
    const box = { x0: view.x0 - mx, x1: view.x1 + mx, y0: view.y0 - my, y1: view.y1 + my };
    return (this.#next = { raw, tier, box, work: this.#trace(scene, raw, tier, box) });
  }
  /** One more step. Returns true when the lines are ready, and in use. */
  #advance(next) {
    const { done, value } = next.work.next();
    if (done) { this.#window = { raw: next.raw, tier: next.tier, box: next.box, ...value }; this.#next = null; }
    return done;
  }

  /** Lines without what is too small to show at this tier. They cover the whole world: kept until it changes. */
  #thin(name, lines, tier) {
    const key = `${name} ${tier}`, px = 2 ** -tier;
    if (!this.#thinned.has(key)) this.#thinned.set(key, lines().map((l) => (Math.max(l.x1 - l.x0, l.y1 - l.y0) < 1.5 * px ? null : simplifyLine(l, 0.3 * px))).filter(Boolean));
    return this.#thinned.get(key);
  }

  *#trace(scene, raw, tier, box) {
    if (this.#thinned?.raw !== raw) this.#thinned = Object.assign(new Map(), { raw });
    const px = 2 ** -tier, detail = 2.8 * px; // size of a screen pixel at this tier
    const real = (name) => this.#thin(name, () => raw[name].map(soften), tier), coarse = this.#coarse, given = (name) => this.#thin(`given ${name}`, () => coarse[name], tier);
    const loops = function* (lines, fine = detail) {
      const list = [];
      for (const l of lines) { const p = clipLoop(l, box); if (p.length >= 6) { list.push(yield* roughen(p, true, fine)); yield; } }
      return list;
    };
    const pathOf = function* (list) { const path = new Path2D(); for (const pts of list) { addTo(path, pts, true); yield; } return path; };
    const area = function* (lines, fine) { return yield* pathOf(yield* loops(lines, fine)); };
    const runs = (line) => {
      const list = [];
      visitVisible(line, box, (x, y, start) => { if (start) list.push([x, y]); else list.at(-1).push(x, y); });
      return list;
    };
    const strokes = function* (lines, fine) { const path = new Path2D(); for (const l of lines) for (const p of runs(l)) { addTo(path, yield* roughen(p, false, fine), false); yield; } return path; };
    const shore = function* (lines) {
      const coast = new Path2D(), sketch = new Path2D(), near = new Path2D(), far = new Path2D();
      for (const l of lines) for (const p of runs(l)) {
        const pts = yield* roughen(p, false, detail), calm = yield* roughen(p, false, detail * 3);
        addTo(coast, pts, false);
        yield;
        // A second stroke of the pen, never quite over the first one.
        addTo(sketch, pts.map(([x, y]) => [x + px * noise(x / px / 6, y / px / 6), y + px * noise(x / px / 6 + 50, y / px / 6)]), false);
        yield;
        addOffshore(near, calm, 5.4 * px, 0.3);
        yield;
        addOffshore(far, calm, 9.4 * px, 0);
        yield;
      }
      return { coast, sketch, near, far };
    };
    const out = { real: { land: yield* area(real('land')), ...yield* shore(real('coast')), borders: yield* strokes(real('borders'), detail * 2) },
      known: yield* area(scene.hasFog() ? real('known') : [], detail * 2) };
    if (!coarse) return { ...out, given: null };
    const outline = yield* loops(given('land'));
    return { ...out, given: { land: yield* pathOf(outline), holds: insideTest(outline), ...yield* shore(given('land')), borders: yield* strokes(given('borders'), detail * 2), cuts: yield* strokes(coarse.cuts, detail * 2) } };
  }

  /** Brings the canvas up to date. visible(margin, camera): known tiles around a view, margin in world units.
   * Returns true if what shows is only the last drawing, stretched or out of date: call again shortly. A zoom or a brush stroke would otherwise redo it on every frame. */
  show(ctx, { scene, camera, raw, visible, ratio }) {
    const view = this.#view, { canvas } = ctx, width = camera.width + 2 * MARGIN, height = camera.height + 2 * MARGIN;
    const zoom = camera.s / view.s, zooming = camera.s !== this.#lastScale;
    const shift = (v) => [v.x - camera.x, v.y - camera.y].map((d) => Math.round(d * camera.s * ratio) / ratio);
    const covers = ([dx, dy]) => Math.abs(dx) <= ((camera.width + 2 * MARGIN) * zoom - camera.width) / 2 && Math.abs(dy) <= ((camera.height + 2 * MARGIN) * zoom - camera.height) / 2;
    const place = ([dx, dy]) => { canvas.style.transform = `translate(${dx}px, ${dy}px) scale(${zoom})`; };
    this.#speed = zooming ? [0, 0] : ['x', 'y'].map((k, i) => 0.6 * this.#speed[i] + 0.4 * (camera[k] - this.#last[k]) * camera.s);
    this.#last = { x: camera.x, y: camera.y }; this.#lastScale = camera.s;
    const current = this.#version === scene.version && !this.stale(scene), exact = zoom === 1;
    if (view.width === width && view.height === height && this.#ratio === ratio && !this.stale(scene)) {
      if (exact && current) this.#continue(ctx, { scene, camera, raw, visible, ratio, shift, covers });
      else this.#coming = null;
      const at = shift(view);
      if (covers(at) && (exact || (zooming && zoom < MAX_STRETCH)) && (current || performance.now() - this.#at < PACE)) {
        place(at);
        return !exact || !current;
      }
    }
    this.#coming = null;
    Object.assign(view, { x: camera.x, y: camera.y, s: camera.s, width, height });
    this.#version = scene.version; this.#ratio = ratio; this.#at = performance.now();
    this.#size(ctx, view, ratio);
    canvas.style.transform = '';
    for (const _ of this.#paint(ctx, { scene, camera: view, raw, visible: visible(around(view), view), ratio }));
    return false;
  }
  #size({ canvas }, view, ratio) {
    const w = Math.round(view.width * ratio), h = Math.round(view.height * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  /** While the map slides: only the strips about to come into view are drawn, aside and ahead of the movement, one step or more per frame.
   * Everything drawn is tied to the world and the sheet moves by whole pixels: the strips join up with the rest. */
  #continue(ctx, { scene, camera, raw, visible, ratio, shift, covers }) {
    const view = this.#view, used = Math.max(...shift(view).map(Math.abs)), pace = Math.max(...this.#speed.map(Math.abs));
    if (this.#coming && !covers(shift(this.#coming.view))) this.#coming = null;
    if (!this.#coming && used > START * MARGIN) this.#coming = this.#strips({ scene, camera, raw, visible, ratio });
    const c = this.#coming;
    this.#prepare(scene, c?.view ?? view, raw);
    if (!c) return;
    const frames = Math.max(1, Math.floor((MARGIN - used) / Math.max(1, pace)) - 1), late = used + pace >= MARGIN;
    for (let n = late ? Infinity : Math.max(1, Math.ceil((this.#steps - c.done) / frames)); n > 0; n--) {
      if (!c.work.next().done) { c.done++; continue; }
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy'; ctx.drawImage(ctx.canvas, -c.dx, -c.dy);
      ctx.globalCompositeOperation = 'source-over';
      for (const { side, x, y } of c.parts) ctx.drawImage(side.canvas, x, y);
      ctx.restore();
      Object.assign(view, { x: c.view.x, y: c.view.y });
      this.#steps = c.done; this.#coming = null; this.#at = performance.now();
      return;
    }
  }
  /** The next place of the sheet, and what it lacks there: a strip on one side, or on two. Null if so little is left that all of it must be redone. */
  #strips({ scene, camera, raw, visible, ratio }) {
    const view = this.#view, k = view.s * ratio, next = Object.assign(new Camera(), { s: view.s, width: view.width, height: view.height });
    const [dx, dy] = ['x', 'y'].map((axis, i) => { // in pixels of the canvas
      const ahead = Math.min(0.7 * MARGIN, Math.max(-0.7 * MARGIN, this.#speed[i] * this.#steps));
      const d = Math.round(((camera[axis] - view[axis]) * view.s + ahead) * ratio);
      next[axis] = view[axis] + d / k;
      return d;
    });
    const w = Math.round(view.width * ratio), h = Math.round(view.height * ratio), ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax > w / 2 || ay > h / 2) return null;
    const parts = [[dx > 0 ? w - ax : 0, 0, ax, h], [dx > 0 ? 0 : ax, dy > 0 ? h - ay : 0, w - ax, ay]].filter(([, , pw, ph]) => pw && ph).map(([x, y, pw, ph], i) => {
      const part = Object.assign(new Camera(), { s: view.s, width: pw / ratio, height: ph / ratio, x: next.x + (x + pw / 2 - view.width * ratio / 2) / k, y: next.y + (y + ph / 2 - view.height * ratio / 2) / k });
      const side = this.#sides[i];
      side.canvas.width = pw; side.canvas.height = ph; // also forgets the state left by an unfinished drawing
      return { side, x, y, camera: part };
    });
    const paint = (p) => this.#paint(p.side, { scene, camera: p.camera, whole: next, raw, visible: visible(around(p.camera), p.camera), ratio });
    return { view: next, dx, dy, parts, done: 0, work: (function* () { for (const p of parts) { yield* paint(p); yield; } })() };
  }

  /** Each pause ends a step, light enough for one frame. whole: the sheet this is a strip of, for lines that serve all of its strips. */
  *#paint(ctx, { scene, camera, whole = camera, raw, visible, ratio }) {
    const { real, given, known } = this.#lines(scene, whole, raw);
    const { s, width, height } = camera, px = 1 / s, fog = scene.hasFog();
    const [ox, oy] = camera.toScreen(0, 0);
    const world = (c) => c.setTransform(s * ratio, 0, 0, s * ratio, ox * ratio, oy * ratio);
    const screen = (c) => c.setTransform(ratio, 0, 0, ratio, 0, 0);
    /** Draws aside, for what must be partly erased before reaching the sheet. */
    const aside = function* (c, paint) {
      const { canvas } = c;
      canvas.width = ctx.canvas.width; canvas.height = ctx.canvas.height; // empties it, and forgets the state left by an unfinished drawing
      c.save(); yield* paint(c); c.restore();
      yield;
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(canvas, 0, 0); ctx.restore();
    };
    const blank = (c) => { screen(c); c.fillStyle = SEA; c.fillRect(0, 0, width, height); drawPaper(c, camera); };

    /** Sea shading, land and inked coast. ink: strength of the pen. lit: part to brighten, true for all of it. */
    const drawSheet = function* (c, shape, ink, lit = null) {
      world(c); c.lineJoin = c.lineCap = 'round';
      for (const [w, a] of [[34, 0.045], [24, 0.05], [15, 0.07], [8, 0.1]]) { c.strokeStyle = `rgba(82,42,10,${a})`; c.lineWidth = w * px; c.stroke(shape.coast); yield; }
      c.strokeStyle = INK;
      c.globalAlpha = 0.62; c.lineWidth = 0.95 * px; c.stroke(shape.near);
      c.globalAlpha = 0.3; c.lineWidth = 0.8 * px; c.stroke(shape.far);
      yield;
      // Thicker on the side away from the light: the land stands out from the sheet.
      c.globalAlpha = 0.6 + 0.25 * ink; c.fillStyle = '#4a2d15';
      c.save(); c.translate(1.1 * px, 1.7 * px); c.fill(shape.land, 'evenodd'); c.restore();
      c.globalAlpha = 1; c.fillStyle = LAND; c.fill(shape.land, 'evenodd');
      yield;
      c.save(); c.clip(shape.land, 'evenodd');
      screen(c); drawPaper(c, camera, 0.55); world(c);
      yield;
      if (lit) {
        c.fillStyle = c.strokeStyle = LIT; c.globalAlpha = 0.36;
        if (lit === true) c.fill(shape.land, 'evenodd');
        else { c.fill(lit, 'evenodd'); c.globalAlpha = 0.09; for (const w of [6, 12, 19, 27]) { c.lineWidth = w * px; c.stroke(lit); } }
        c.globalAlpha = 1;
        yield;
      }
      for (const [w, a] of [[26, 0.05], [15, 0.06], [7, 0.1]]) { c.strokeStyle = `rgba(116,66,20,${a})`; c.lineWidth = w * px; c.stroke(shape.coast); yield; }
      c.restore();
      const pen = (strength) => {
        c.strokeStyle = INK; c.globalAlpha = strength; c.lineWidth = 1.35 * px; c.stroke(shape.coast);
        c.globalAlpha = strength * 0.5; c.lineWidth = 0.75 * px; c.stroke(shape.sketch); c.globalAlpha = 1;
      };
      pen(ink);
      yield;
      if (lit && lit !== true) { c.save(); c.clip(lit, 'evenodd'); pen(1); c.restore(); }
    };
    const drawBorders = (c, shape) => {
      world(c); c.save(); c.clip(shape.land, 'evenodd'); c.lineJoin = 'round'; c.lineCap = 'butt';
      c.strokeStyle = 'rgba(150,50,24,.15)'; c.lineWidth = 7 * px; c.stroke(shape.borders);
      c.strokeStyle = '#8a2f1c'; c.lineWidth = 1.7 * px; c.setLineDash([7 * px, 3.5 * px, 1.6 * px, 3.5 * px]); c.stroke(shape.borders); c.setLineDash([]);
      c.restore();
    };
    /** Where a known continent runs into one the party ignores, the drawing is lost in the paper: a shore would be a lie. */
    const loseCuts = (c) => {
      world(c); c.globalCompositeOperation = 'destination-out'; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#000';
      for (const [w, strength] of FADE) { c.globalAlpha = strength; c.lineWidth = w; c.stroke(given.cuts); }
      c.globalAlpha = 1;
    };
    /** Keeps the explored part only, with a rim that melts into the rest. */
    const keepKnown = (c) => {
      world(c); c.globalCompositeOperation = 'destination-in'; c.fillStyle = '#000'; c.fill(known, 'evenodd');
      c.globalCompositeOperation = 'destination-out'; c.strokeStyle = '#000'; c.lineJoin = 'round';
      for (const [w, strength] of [[16, 0.2], [11, 0.25], [7, 0.35], [3, 0.6]]) { c.globalAlpha = strength; c.lineWidth = w * px; c.stroke(known); }
    };

    ctx.save(); ctx.globalAlpha = 1;
    blank(ctx);
    yield;
    const spare = this.#spare;
    if (given) {
      yield* aside(spare, function* (c) { yield* drawSheet(c, given, 0.6); loseCuts(c); });
      yield;
      yield* aside(spare, function* (c) { blank(c); yield* drawSheet(c, real, 1, true); keepKnown(c); });
    } else yield* drawSheet(ctx, real, fog ? 0.6 : 1, fog ? known : null);
    yield;

    screen(ctx); ctx.globalAlpha = 1;
    for (const g of collectIsles(scene, visible, s)) { const [x, y] = camera.toScreen(g.x, g.y); drawGlyph(ctx, g.kind, Math.floor(g.pick * 997), x, y + 0.2 * g.size, g.size); }
    yield;
    const read = terrainReader(scene, camera);
    const onLand = (x, y) => !given || given.holds(x, y);
    const mask = reliefMask(scene, visible, camera);
    yield;
    const glyphs = yield* collectRelief(camera, read, onLand, mask);
    for (const [i, g] of glyphs.entries()) { ctx.globalAlpha = g.alpha; drawGlyph(ctx, g.kind, g.variant, ...camera.toScreen(g.x, g.y), g.size); if (i % GLYPHS === GLYPHS - 1) yield; }
    ctx.globalAlpha = 1;

    if (given) {
      yield* aside(spare, function* (c) { drawBorders(c, given); loseCuts(c); c.fillStyle = '#000'; c.fill(known, 'evenodd'); });
      ctx.save(); world(ctx); ctx.clip(known, 'evenodd'); drawBorders(ctx, real); ctx.restore();
    } else drawBorders(ctx, real);

    yield;
    screen(ctx);
    drawWaves(ctx, camera, (x, y) => { const t = read(x, y); return (t >= 0 && IS_LAND[t]) || (given && onLand(x, y)); });
    ctx.restore();
  }
}
