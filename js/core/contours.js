/**
 * Contours terre / mer (et connu / inconnu, et frontières), tracés case par case puis simplifiés selon le zoom.
 * À un coin de case se rejoignent 3 cases : une frontière y entre et en sort au plus une fois,
 * ce qui permet de suivre les arêtes sans ambiguïté.
 */
import { CORNERS_INT, SQRT3 } from './hex.js';
import { CHUNK_CELLS, NEIGHBORS, chunkCell, chunkKey } from './chunks.js';
import { IS_LAND } from './terrain.js';

const SHIFT = 2 ** 20;
const SPAN = 2 ** 21;
const vertexKey = (X, Y) => (X + SHIFT) * SPAN + (Y + SHIFT);

/**
 * @param chunks  itérable de { a, b, t, st, fog }. `st` dit ce que contiennent les données,
 *                `fog` ce que sait le groupe (les deux ne diffèrent que dans la vue du MJ).
 * @param getChunk (key) => chunk
 * @param zoneOf   (biome) => territoire ou null ; sans lui, pas de frontières
 */
export function buildContours(chunks, getChunk, zoneOf = null) {
  const land = new Map();
  const coast = new Map();
  const known = new Map();
  const borders = new Map(); // un tracé par territoire : à un coin où trois se touchent, un tracé commun serait ambigu
  const isKnownLand = (c, i) => c.st[i] > 0 && IS_LAND[c.t[i]];

  for (const chunk of chunks) {
    if (!chunk.known) continue;
    const around = new Map();
    const at = (da, db) => {
      if (!da && !db) return chunk;
      const key = chunkKey(chunk.a + da, chunk.b + db);
      let c = around.get(key);
      if (!c) around.set(key, (c = getChunk(key)));
      return c;
    };
    for (let i = 0; i < CHUNK_CELLS; i++) {
      if (!chunk.st[i]) continue;
      const self = IS_LAND[chunk.t[i]];
      const seen = chunk.fog[i] > 0;
      let cell = null;
      for (let d = 0; d < 6; d++) {
        const { da, db, j } = NEIGHBORS[i * 6 + d];
        const other = at(da, db);
        const landEdge = self && !isKnownLand(other, j);
        const knownEdge = seen && !other.fog[j];
        let zone = null;
        // Les terres retouchées hors de tout biome bordent les côtes : elles ne font pas une frontière.
        if (zoneOf && self && !landEdge && other.own[j] && chunk.own[i] !== other.own[j]) {
          const mine = zoneOf(chunk.own[i]), theirs = zoneOf(other.own[j]);
          if (mine && mine !== theirs && !(theirs && theirs < mine)) zone = mine; // une seule fois par frontière
        }
        if (!landEdge && !knownEdge && !zone) continue;
        cell ??= chunkCell(chunk.a, chunk.b, i);
        const X = 3 * cell[0], Y = 2 * cell[1] + cell[0];
        const c0 = CORNERS_INT[d], c1 = CORNERS_INT[(d + 1) % 6];
        const from = vertexKey(X + c0[0], Y + c0[1]);
        const to = vertexKey(X + c1[0], Y + c1[1]);
        if (landEdge) {
          land.set(from, to);
          if (other.st[j]) coast.set(from, to);
        }
        if (knownEdge) known.set(from, to);
        if (zone) {
          if (!borders.has(zone)) borders.set(zone, new Map());
          borders.get(zone).set(from, to);
        }
      }
    }
  }
  return { land: trace(land), coast: trace(coast), known: trace(known), borders: [...borders.values()].flatMap(trace) };
}

function trace(edges) {
  const lines = [];
  const hasIncoming = new Set(edges.values());
  const follow = (start) => {
    const pts = [];
    let v = start;
    while (v !== undefined) {
      const X = Math.floor(v / SPAN) - SHIFT;
      const Y = (v % SPAN) - SHIFT;
      pts.push(X / 2, (Y * SQRT3) / 2);
      const next = edges.get(v);
      edges.delete(v);
      v = next;
      if (v === start) break;
    }
    lines.push(makeLine(pts, v === start));
  };
  for (const start of [...edges.keys()]) if (!hasIncoming.has(start)) follow(start);
  for (const start of edges.keys()) if (edges.has(start)) follow(start);
  return lines;
}

function makeLine(points, closed) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    x0 = Math.min(x0, points[i]); x1 = Math.max(x1, points[i]);
    y0 = Math.min(y0, points[i + 1]); y1 = Math.max(y1, points[i + 1]);
  }
  return { points, closed, x0, y0, x1, y1 };
}

/** Douglas-Peucker. Une ligne plus petite que la tolérance disparaît. */
export function simplifyLine(line, tolerance) {
  if (tolerance <= 0) return line;
  if (Math.max(line.x1 - line.x0, line.y1 - line.y0) < tolerance * 2) return null;
  const src = line.closed ? [...line.points, line.points[0], line.points[1]] : line.points;
  const n = src.length / 2;
  if (n < 4) return line;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [];
  if (line.closed) {
    let far = 0, best = -1;
    for (let i = 1; i < n - 1; i++) {
      const d = (src[2 * i] - src[0]) ** 2 + (src[2 * i + 1] - src[1]) ** 2;
      if (d > best) { best = d; far = i; }
    }
    keep[far] = 1;
    stack.push([0, far], [far, n - 1]);
  } else stack.push([0, n - 1]);
  const limit = tolerance * tolerance;
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const ax = src[2 * i0], ay = src[2 * i0 + 1];
    const dx = src[2 * i1] - ax, dy = src[2 * i1 + 1] - ay;
    const len = dx * dx + dy * dy;
    let best = limit, at = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const px = src[2 * i] - ax, py = src[2 * i + 1] - ay;
      const u = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0;
      const d = (px - u * dx) ** 2 + (py - u * dy) ** 2;
      if (d > best) { best = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; stack.push([i0, at], [at, i1]); }
  }
  const out = [];
  for (let i = 0; i < (line.closed ? n - 1 : n); i++) if (keep[i]) out.push(src[2 * i], src[2 * i + 1]);
  return { ...line, points: out };
}
