/** Places, annotations and names, above the fog. Keeps the position of each mark for clicks. */
import { cellToChunk, chunkKey } from '../core/chunks.js';
import { itemPoint } from '../core/campaign.js';
import { hexToWorld } from '../core/hex.js';
import { fillsCell, poiRank, poiType } from '../core/poi-types.js';
import { Grid, Placer, boxOf, pileUp, spread } from './arrange.js';
import { PARCHMENT_FONT } from './layer-parchment.js';
import { BODY, COUNT_R, INK, clamp, drawAnnotation, drawCount, drawCrest, drawHome, drawPileEdges, drawPoi, underline } from './mark-shapes.js';

const TITLE = '"Grenze Gotisch", serif';
/** Names written on the map. levels: 0 cells, 1 biomes, 2 continents. */
const LABELS = {
  continent: { levels: [2], size: (s) => clamp(24 + s * 8, 28, 46), weight: 700, spacing: '2px', color: INK },
  country: { levels: [1, 2], size: (s) => clamp(14 + s * 3.5, 17, 30), weight: 500, spacing: '0.5px', color: '#7a2a22' },
  region: { levels: [0, 1], size: (s) => clamp(10 + s * 3, 16, 26), weight: 500, spacing: '0px', color: '#2f4a5c' },
};
/** The same on the parchment map, written by hand. */
const HAND = {
  continent: { ...LABELS.continent, size: (s) => clamp(29 + s * 8, 34, 62), spacing: '1px', color: '#2c1a0d' },
  country: { ...LABELS.country, size: (s) => clamp(18 + s * 4, 21, 36), weight: 600, color: '#8a2f1c' },
  region: { ...LABELS.region, size: () => 22, color: '#4a2d15' },
};

/** What steps aside for what, always in this order: party, places that fill their cell, then by how far each type is seen from, then notes. The selection shows even in a pile. */
function weight({ item, kind }, selected) {
  if (item.sight) return 100;
  if (item.id === selected) return 80;
  if (kind === 'annotation') return item.kind === 'token' ? 12 : 5;
  const { rank, mobile } = poiType(item.type);
  return fillsCell(item) ? 60 : 40 - 8 * (item.chart ? 1 : rank) + (mobile ? 2 : 0);
}
const MAJOR = 60, MINOR = 20; // names always written; names that come after those of the biomes

/** Spots of a large name, in shares of its width and height, nearest first. */
const AROUND = [0, -0.8, 0.8, -1.5, 1.5, -2.2, 2.2].flatMap((y) => [0, -0.25, 0.25, -0.5, 0.5].map((x) => [x, y])).sort((a, b) => Math.hypot(a[0] * 5, a[1]) - Math.hypot(b[0] * 5, b[1]));
const BIOME_SPOTS = [0, -1.6, 1.6, -3, 3];

/** From further away, a cell is too small for a note to be shown, or put in the right place. */
export const showsNotes = (level, s) => level === 0 || (level === 1 && s > 5);

export const emptyLayout = () => ({ spots: new Map(), piles: new Map() });

/**
 * focus: { id, names } — the selected item, and all the large names when the current tool asks for them. The renderer also reads vast: the selection is a continent or a country.
 * keepClear: points of the map no name is written over, such as the start of the party's trail.
 * layout: see emptyLayout(); what this frame passes on to the next.
 * Returns the hits, topmost last: { x, y, r, id, kind, item, pile? } — pile: the items underneath. kind 'pile': the counter itself.
 */
export function drawMarks(ctx, { scene, camera, biomes, level, weights, dragging, parchment = false, focus = {}, layout = emptyLayout(), keepClear = [], imageOf = () => null }) {
  const { s } = camera, styles = parchment ? HAND : LABELS, titleFont = parchment ? PARCHMENT_FONT : TITLE;
  const hits = [], placer = new Placer(layout.spots);
  const onScreen = (x, y, m = 80) => x > -m && y > -m && x < camera.width + m && y < camera.height + m;
  const dragOf = (item) => (dragging?.id === item.id ? dragging : null);

  // ——— Tokens: where they stand ———
  const marks = [], regions = [];
  let held = null; // the one being dragged: nothing moves out of its way
  const add = (item, kind) => {
    const drag = dragOf(item), [x, y] = drag ? camera.toScreen(drag.x, drag.y) : camera.toScreen(...itemPoint(item));
    if (!onScreen(x, y)) return;
    const full = kind === 'poi' && fillsCell(item), m = { item, kind, x, y };
    if (level === 0 && full && !drag) Object.assign(m, { full, r: s * 0.94 });
    else m.r = item.sight ? clamp(s * 0.6, 15, 26) : clamp(s * 0.5, full ? 12.5 : 9, 22);
    if (drag) held = m; else marks.push(m);
  };
  for (const poi of scene.pois()) {
    if (poiType(poi.type).label) { regions.push(poi); continue; }
    if (poi.chart === 'only' ? level < 2 : poiRank(poi) > 3 - level && !(poi.chart && level === 2)) continue;
    add(poi, 'poi');
    if (poi.home) drawHome(ctx, poi, { camera, s, drag: dragOf(poi), linked: focus.id === poi.id });
  }
  for (const ann of scene.annotations()) {
    // The party token shows at every zoom; the others fade out at the continent level.
    if (level === 0 || ann.sight || (ann.kind === 'token' && level === 1) || showsNotes(level, s)) add(ann, 'annotation');
  }
  for (const m of marks) m.w = weight(m, focus.id);
  marks.sort((a, b) => b.w - a.w);
  let heads;
  if (level > 0) ({ heads, piles: layout.piles } = pileUp(marks, layout.piles));
  else {
    const cells = new Map();
    for (const m of marks) {
      const key = m.item.toward === undefined ? `${m.item.q},${m.item.r}` : m.item.id; // on a border, it shares no cell
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(m);
    }
    heads = [...cells.values()].flatMap((group) => spread(group, s)).sort((a, b) => b.w - a.w);
    layout.piles = new Map();
  }
  const around = new Grid();
  for (const m of heads) around.add(boxOf(m), m);
  for (const { x, y, r, item, full } of heads) {
    const k = item.sight ? r * 1.25 : r, tall = full ? r * 0.87 : k; // a hexagon is less tall than wide: its name goes right below
    placer.block([x - k, y - tall, x + k, y + tall]);
    if (item.sight) placer.block([x + r * 0.5, y - r * 2.1, x + r * 1.8, y - k]); // its pennant
  }
  for (const at of keepClear) { const [x, y] = camera.toScreen(...at); placer.block([x - 15, y - 15, x + 15, y + 15]); }
  for (const m of heads) {
    if (!m.pile) continue;
    // The corner where the counter covers no other token.
    const corners = [[1.05, 0.75], [1.05, -0.85], [-1.05, 0.75], [-1.05, -0.85]].map(([a, b]) => [m.x + a * m.r + Math.sign(a) * 4, m.y + b * m.r + Math.sign(b) * 3]);
    const [x, y] = m.counter = corners.find(([a, b]) => around.near([a - COUNT_R, b - COUNT_R, a + COUNT_R, b + COUNT_R]).every((h) => h === m || Math.hypot(h.x - a, h.y - b) > h.r + COUNT_R)) ?? corners[0];
    placer.block([x - COUNT_R, y - COUNT_R, x + COUNT_R, y + COUNT_R]);
  }

  // ——— Names of continents, countries and regions: they step aside for the tokens ———
  const write = (text, x, y, size, color) => {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    if (parchment) { // light left around the writing, without a hard rim
      ctx.save(); ctx.globalAlpha *= 0.42; ctx.lineWidth = size * 0.2; ctx.strokeStyle = ctx.shadowColor = '#efdcae'; ctx.shadowBlur = size * 0.42;
      ctx.strokeText(text, x, y); ctx.strokeText(text, x, y); ctx.restore();
    } else { ctx.strokeStyle = 'rgba(250,252,253,.92)'; ctx.lineWidth = Math.max(3, size * 0.13); ctx.strokeText(text, x, y); }
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  };
  regions.sort((a, b) => styles[b.type].size(s) - styles[a.type].size(s));
  for (const poi of regions) {
    const drag = dragOf(poi), [x, y] = drag ? camera.toScreen(drag.x, drag.y) : camera.toScreen(...hexToWorld(poi.q, poi.r));
    if (!onScreen(x, y, 200)) continue;
    const style = styles[poi.type];
    // While editing the world, every name stays visible so it can be moved, except at the Hexes zoom:
    // a country does not fit on screen there, the banner names it (ui/place-banner.js).
    const wanted = drag || (!scene.hasFog() && (level > 0 || focus.names));
    if (!wanted && !style.levels.includes(level)) continue;
    if (poi.type === 'country' && level === 1 && scene.atlas()) {
      const { a, b, i } = cellToChunk(poi.q, poi.r);
      if (!scene.chunk(chunkKey(a, b)).fog[i]) continue;
    }
    const size = level === 0 ? 20 : style.size(s), text = poi.name || poiType(poi.type).name;
    ctx.globalAlpha = poi.hidden ? 0.55 : 1;
    ctx.letterSpacing = style.spacing; ctx.font = `${style.weight} ${size}px ${titleFont}`;
    const w = ctx.measureText(text).width;
    // While names are being placed, each one shows exactly where it was put.
    const [lx, ly] = drag ? [x, y] : placer.settle(poi.id, x, y, w, size * 0.95, focus.names ? [[0, 0]] : AROUND.map(([dx, dy]) => [dx * w, dy * size]), true);
    write(text, lx, ly, size, style.color);
    if (parchment && poi.type === 'continent') underline(ctx, lx, ly + size * 0.42, w / 2 + 4, style.color);
    hits.push({ x: lx, y: ly, r: Math.min(110, Math.max(size, w / 2)), id: poi.id, kind: 'poi', item: poi });
    ctx.letterSpacing = '0px';
  }

  // ——— Tokens, the most important on top of everything; a place that fills its cell, under those standing there ———
  const drawToken = (m) => {
    ctx.globalAlpha = m.item.hidden ? 0.72 : 1;
    if (m.pile) drawPileEdges(ctx, m);
    if (m.kind === 'poi') (parchment ? drawCrest : drawPoi)(ctx, m, m.r, m.item.icon ? imageOf(m.item.icon) : null); else drawAnnotation(ctx, m === held ? { ...m, pose: dragging.pose } : m, m.r);
    ctx.globalAlpha = 1;
    if (m === held && dragging.locked) return; // on its way
    hits.push({ x: m.x, y: m.y, r: m.full ? m.r * 0.9 : m.r + 3, id: m.item.id, kind: m.kind, item: m.item, ...(m.pile && { pile: m.pile.map((p) => p.item) }) });
  };
  for (const m of heads) if (m.full) drawToken(m);
  for (const m of [...heads].reverse()) if (!m.full) drawToken(m);
  for (const m of heads) {
    if (!m.pile) continue;
    const [x, y] = m.counter;
    drawCount(ctx, x, y, m.pile.length);
    hits.push({ x, y, r: COUNT_R + 2, id: m.item.id, kind: 'pile', item: m.item, pile: m.pile.map((p) => p.item) });
  }

  // ——— Their names, the important ones first ———
  const nameOf = (m) => {
    const { item, kind, r } = m, pawn = Boolean(item.sight), raw = (kind === 'poi' ? item.name : item.text)?.replace(/\s+/g, ' ');
    if (!raw || !(pawn || (level === 0 ? s > 15 : kind === 'poi' || item.kind === 'token'))) return;
    if (pawn && level === 2) return; // from afar, the token is enough: its name would hide those of the lands
    const text = raw.length > 34 ? `${raw.slice(0, 33)}…` : raw, strong = pawn || (kind === 'poi' && fillsCell(item));
    const size = parchment ? (pawn ? 23 : 21) : strong ? 16 : 14;
    ctx.font = parchment ? `700 ${size}px ${PARCHMENT_FONT}` : `${strong ? 800 : kind === 'poi' ? 700 : 'italic 500'} ${size}px ${BODY}`;
    const w = ctx.measureText(text).width, edge = r * (pawn ? 1.25 : m.full ? 0.87 : 1);
    const below = edge + size * 0.62 + (parchment ? 9 : 2), side = edge + w / 2 + 6, above = -below - (pawn ? r : 0); // the pennant is in the way
    const spots = [[0, below], [0, above], [side, 0], [-side, 0], [side * 0.8, below * 0.8], [-side * 0.8, below * 0.8], [side * 0.8, above * 0.8], [-side * 0.8, above * 0.8]];
    const at = m === held ? [m.x, m.y + below] : placer.settle(item.id, m.x, m.y, w, size * 1.1, spots, m.w >= MAJOR);
    if (!at) return;
    ctx.globalAlpha = item.hidden ? 0.8 : 1;
    write(text, ...at, size, parchment ? '#2c1a0d' : INK);
    ctx.globalAlpha = 1;
  };
  for (const m of heads) if (m.w >= MINOR) nameOf(m);
  if (weights.biomes > 0.5 && s > 4.2 && s < 34) {
    for (const { x: wx, y: wy, name } of biomes()) {
      if (!name) continue;
      const [x, y] = camera.toScreen(wx, wy), size = clamp(s * 1.7, 14, 26);
      if (!onScreen(x, y)) continue;
      ctx.font = `500 ${size}px ${TITLE}`;
      const at = placer.settle(`${wx},${wy}`, x, y, ctx.measureText(name).width, size, BIOME_SPOTS.map((dy) => [0, dy * s]));
      if (at) write(name, ...at, size, '#2b4a3c');
    }
  }
  for (const m of heads) if (m.w < MINOR) nameOf(m);
  if (held) { drawToken(held); nameOf(held); }
  layout.spots = placer.spots;
  return hits;
}
