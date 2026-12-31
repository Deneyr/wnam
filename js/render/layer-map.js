/** Terrains : cases, biomes ou contours selon le zoom. */
import { CHUNK_CELLS, CHUNK_CORNERS, NEIGHBORS, OFFSETS, chunkKey } from '../core/chunks.js';
import { BIOME_CORNERS } from '../core/biomes.js';
import { CORNERS, SQRT3, hexToWorld } from '../core/hex.js';
import { HAS_ISLES, IS_LAND, TERRAINS } from '../core/terrain.js';
import { MOTIFS } from './motifs.js';

const CELL_XY = OFFSETS.map(([q, r]) => hexToWorld(q, r));
const COAST_INK = '#12384a';
const LAND_PLAIN = '#e4dcc2';
const VARIANTS = 3;
const MOTIF_LAYERS = TERRAINS.map((t) => [MOTIFS[t.code] ?? []].flat());
const ALWAYS = MOTIF_LAYERS.map((layers) => layers.some((l) => l.always));

const shade = (hex, amount) => {
  const n = parseInt(hex.slice(1), 16);
  const mix = (v) => Math.round(amount < 0 ? v * (1 + amount) : v + (255 - v) * amount);
  return `rgb(${mix(n >> 16)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
};
const FILLS = TERRAINS.flatMap((t) => [-0.045, 0, 0.05].map((k) => shade(t.color, k)));
/** Couleur de la limite d'un biome. */
const EDGES = TERRAINS.map((t) => shade(t.color, -0.36));
const cellHash = (x, y) => {
  let h = Math.imul(Math.round(x * 2), 73856093) ^ Math.imul(Math.round((y * 2) / SQRT3), 19349663);
  h ^= h >>> 13; h = Math.imul(h, 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};

const addHex = (path, x, y) => {
  path.moveTo(x + CORNERS[0][0], y + CORNERS[0][1]);
  for (let i = 1; i < 6; i++) path.lineTo(x + CORNERS[i][0], y + CORNERS[i][1]);
  path.closePath();
};
const addEdge = (path, x, y, d) => {
  const n = (d + 1) % 6;
  path.moveTo(x + CORNERS[d][0], y + CORNERS[d][1]);
  path.lineTo(x + CORNERS[n][0], y + CORNERS[n][1]);
};

/** Bandes claires le long des côtes, sous la terre. */
function strokeShallows(ctx, path, px) {
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const [width, alpha] of [[22, 0.1], [13, 0.14], [6, 0.24]]) {
    ctx.strokeStyle = `rgba(190,236,238,${alpha})`;
    ctx.lineWidth = width * px;
    ctx.stroke(path);
  }
}

/** Niveau 1. Renvoie le nombre de cases dessinées. */
export function drawCells(ctx, scene, visible, { s, alpha, showGrid }) {
  const px = 1 / s;
  const fills = new Map();
  const detail = s > 17;
  const motifCells = new Map();
  const grid = new Path2D(), borders = new Path2D(), coast = new Path2D();
  let count = 0;

  for (const { a, b, key, x: bx, y: by } of visible) {
    const chunk = scene.chunk(key);
    const near = new Map();
    const at = (da, db) => {
      if (!da && !db) return chunk;
      const k = chunkKey(a + da, b + db);
      if (!near.has(k)) near.set(k, scene.chunk(k));
      return near.get(k);
    };
    for (let i = 0; i < CHUNK_CELLS; i++) {
      const x = bx + CELL_XY[i][0], y = by + CELL_XY[i][1];
      const known = chunk.st[i] > 0;
      if (showGrid) for (let d = 0; d < 3; d++) addEdge(grid, x, y, d);
      if (!known) continue;
      count++;
      const t = chunk.t[i];
      const h = cellHash(x, y);
      if (t !== 0) {
        const f = t * VARIANTS + (h % VARIANTS);
        let path = fills.get(f);
        if (!path) fills.set(f, (path = new Path2D()));
        addHex(path, x, y);
      }
      if (detail || ALWAYS[t]) {
        let list = motifCells.get(t);
        if (!list) motifCells.set(t, (list = []));
        list.push(x, y, (h >>> 8) % 6);
      }
      for (let d = 0; d < 6; d++) {
        const { da, db, j } = NEIGHBORS[i * 6 + d];
        const other = at(da, db);
        if (!other.st[j]) continue;
        if (IS_LAND[t] && !IS_LAND[other.t[j]]) addEdge(coast, x, y, d);
        else if (d < 3 && chunk.own[i] !== other.own[j] && IS_LAND[t] && IS_LAND[other.t[j]]) addEdge(borders, x, y, d);
      }
    }
  }

  ctx.globalAlpha = alpha;
  strokeShallows(ctx, coast, px * Math.min(1.6, s / 16));
  for (const [f, path] of fills) { ctx.fillStyle = FILLS[f]; ctx.fill(path); }

  ctx.lineWidth = 0.06; ctx.lineCap = 'round';
  for (const [t, list] of motifCells) {
    for (const motif of MOTIF_LAYERS[t]) {
      if (!detail && !motif.always) continue;
      ctx.globalAlpha = motif.always ? alpha : alpha * Math.min(1, (s - 17) / 7);
      ctx.beginPath();
      for (let i = 0; i < list.length; i += 3) motif.draw(ctx, list[i], list[i + 1], list[i + 2]);
      if (motif.mode === 'fill') { ctx.fillStyle = motif.color; ctx.fill(); } else { ctx.strokeStyle = motif.color; ctx.stroke(); }
    }
  }
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(12,40,56,.2)'; ctx.lineWidth = Math.max(px * 0.8, 0.025); ctx.stroke(grid);
  ctx.strokeStyle = 'rgba(12,32,46,.5)'; ctx.lineWidth = Math.max(px * 1.4, 0.07); ctx.stroke(borders);
  ctx.strokeStyle = COAST_INK; ctx.lineWidth = Math.max(px * 1.6, 0.09); ctx.stroke(coast);
  ctx.globalAlpha = 1;
  return count;
}

/**
 * Niveau 2 : un hexagone simple par biome, puis un masque de côte appliqué une seule fois.
 * Choix de vitesse, mesurés dans le site (npm run perf) : dessiner les hexagones un par un coûte deux fois moins
 * qu'un grand tracé commun, et la limite d'un biome est un hexagone plus sombre dessous, pas un trait.
 * À appeler sur un canvas vide : drawLand() se glisse ensuite dessous.
 */
export function drawBiomes(ctx, scene, visible, contours, { s, alpha }) {
  const inner = 1 - 1.1 / (s * Math.sqrt(37));
  const polygon = (corners, x, y, k) => {
    ctx.beginPath();
    ctx.moveTo(x + corners[0][0] * k, y + corners[0][1] * k);
    for (let i = 1; i < 6; i++) ctx.lineTo(x + corners[i][0] * k, y + corners[i][1] * k);
    ctx.fill();
  };
  ctx.globalAlpha = alpha;
  let count = 0;
  // Terres retouchées hors de tout biome : la couleur dominante de leur tuile.
  for (const { key, x, y } of visible) {
    const { loose } = scene.chunk(key);
    if (loose < 0) continue;
    ctx.fillStyle = TERRAINS[loose].color;
    polygon(CHUNK_CORNERS, x, y, 1.015);
  }
  const whole = [];
  for (const b of scene.biomes(visible)) {
    if (b.whole) {
      if (b.t >= 0 && IS_LAND[b.t]) { whole.push(b); count++; }
      continue;
    }
    for (const [x, y, t] of b.cells) if (IS_LAND[t]) { ctx.fillStyle = TERRAINS[t].color; polygon(CORNERS, x, y, 1.03); }
    count++;
  }
  // À peine élargi : couvre les angles de la vraie forme. De loin, cette couche sert directement de limite.
  const close = s > 5;
  for (const { t, x, y } of whole) { ctx.fillStyle = close ? TERRAINS[t].color : EDGES[t]; polygon(BIOME_CORNERS, x, y, 1.045); }
  if (close) for (const { t, x, y } of whole) { ctx.fillStyle = EDGES[t]; polygon(BIOME_CORNERS, x, y, 1); }
  for (const { t, x, y } of whole) { ctx.fillStyle = TERRAINS[t].color; polygon(BIOME_CORNERS, x, y, inner); }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = '#000'; ctx.fill(contours.landPath, 'evenodd');
  ctx.globalCompositeOperation = 'source-over';
  drawIsles(ctx, scene, visible, { s, alpha });
  return count;
}

/** Îlots d'un archipel vus de loin : quelques-uns par tuile suffisent à le reconnaître. Rien au niveau des continents : ce n'est pas de la terre. */
const MANY_ISLES = 7;
function drawIsles(ctx, scene, visible, { s, alpha }) {
  const water = new Path2D(), sand = new Path2D();
  const dot = (path, x, y, r) => { path.moveTo(x + r, y); path.arc(x, y, r, 0, 7); };
  let any = false;
  for (const { key, x, y } of visible) {
    const chunk = scene.chunk(key);
    if (!chunk.isles) continue;
    any = true;
    for (let i = 0; i < CHUNK_CELLS; i++) {
      if (!chunk.st[i] || !HAS_ISLES[chunk.t[i]]) continue;
      const cx = x + CELL_XY[i][0], cy = y + CELL_XY[i][1];
      addHex(water, cx, cy);
      if (chunk.isles <= MANY_ISLES || s > 7 || i % 4 === 0) dot(sand, cx, cy, s > 7 ? 0.42 : 0.62);
    }
  }
  if (!any) return;
  ctx.globalAlpha = alpha * 0.5; ctx.fillStyle = '#7fd0cd'; ctx.fill(water);
  ctx.globalAlpha = alpha; ctx.strokeStyle = COAST_INK; ctx.lineWidth = 1.6 / s; ctx.stroke(sand);
  ctx.fillStyle = '#d9d59a'; ctx.fill(sand);
  ctx.globalAlpha = 1;
}

/** Frontières entre territoires, aux niveaux 2 et 3 seulement. */
export function drawBorders(ctx, contours, { s, alpha }) {
  ctx.globalAlpha = alpha;
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(255,248,232,.7)'; ctx.lineWidth = 4.6 / s; ctx.stroke(contours.borderPath);
  ctx.setLineDash([8 / s, 4 / s]);
  ctx.strokeStyle = '#7a2a22'; ctx.lineWidth = 2.2 / s; ctx.stroke(contours.borderPath);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

/** Niveau 3 : la terre et son trait de côte. Se dessine sous ce qui est déjà là, donc sous les biomes au niveau 2. */
export function drawLand(ctx, contours, { s }) {
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = LAND_PLAIN;
  ctx.fill(contours.landPath, 'evenodd');
  strokeShallows(ctx, contours.softPath, 1 / s);
  ctx.globalCompositeOperation = 'source-over';
}
export function drawCoast(ctx, contours, { s, alpha }) {
  ctx.globalAlpha = alpha;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COAST_INK; ctx.lineWidth = 1.7 / s; ctx.stroke(contours.coastPath);
  ctx.globalAlpha = 1;
}
