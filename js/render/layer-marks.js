/** Places, annotations and names, above the fog. Keeps the position of each mark for clicks. */
import { cellToChunk, chunkKey } from '../core/chunks.js';
import { itemPoint } from '../core/campaign.js';
import { hexToWorld } from '../core/hex.js';
import { poiRank, poiType } from '../core/poi-types.js';
import { iconPath } from './icon-path.js';
import { PARCHMENT_FONT } from './layer-parchment.js';

const INK = '#14233a';
const TITLE = '"Grenze Gotisch", serif';
const BODY = '"Alegreya Sans", sans-serif';
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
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

/** focus: { id, names } — the selected name, and all the large names when the current tool asks for them. */
export function drawMarks(ctx, { scene, camera, biomes, level, weights, dragging, parchment = false, focus = {}, imageOf = () => null }) {
  const { s } = camera, styles = parchment ? HAND : LABELS, titleFont = parchment ? PARCHMENT_FONT : TITLE;
  const hits = [];
  const taken = [];
  const free = (box) => {
    if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return false;
    taken.push(box);
    return true;
  };
  const onScreen = (x, y, m = 80) => x > -m && y > -m && x < camera.width + m && y < camera.height + m;
  const label = (text, x, y, font, size, { color = INK, force = false, halo = 'rgba(250,252,253,.92)' } = {}) => {
    ctx.font = `${font.replace('$', `${size}px`)}`;
    const w = ctx.measureText(text).width;
    if (!free([x - w / 2 - 3, y - size * 0.6, x + w / 2 + 3, y + size * 0.6]) && !force) return;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.strokeStyle = halo; ctx.lineWidth = Math.max(3, size * 0.13);
    if (parchment) { // light left around the writing, without a hard rim
      ctx.save(); ctx.globalAlpha *= 0.42; ctx.lineWidth = size * 0.2; ctx.strokeStyle = ctx.shadowColor = '#efdcae'; ctx.shadowBlur = size * 0.42;
      ctx.strokeText(text, x, y); ctx.strokeText(text, x, y); ctx.restore();
    } else ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  };

  // Marks grouped by cell, to spread them out when there are several.
  const cells = new Map();
  const place = (item, kind) => {
    const drag = dragging?.id === item.id ? dragging : null;
    const [x, y] = drag ? camera.toScreen(drag.x, drag.y) : camera.toScreen(...itemPoint(item));
    if (!onScreen(x, y)) return;
    const key = drag ? 'drag' : item.toward === undefined ? `${item.q},${item.r}` : item.id; // on a border, it shares no cell
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ item, kind, x, y });
  };
  const regions = [];
  for (const poi of scene.pois()) {
    const type = poiType(poi.type);
    if (type.label) { regions.push(poi); continue; }
    if (poiRank(poi) > 3 - level) continue;
    place(poi, 'poi');
    if (poi.home) drawHome(ctx, poi, { camera, s, drag: dragging?.id === poi.id ? dragging : null, linked: focus.id === poi.id });
  }
  for (const ann of scene.annotations()) {
    // The party token shows at every zoom; the others fade out at the continent level.
    if (level === 0 || ann.sight || (ann.kind === 'token' && level === 1) || (level === 1 && s > 5)) place(ann, 'annotation');
  }

  regions.sort((a, b) => styles[b.type].size(s) - styles[a.type].size(s));
  for (const poi of regions) {
    const drag = dragging?.id === poi.id ? dragging : null;
    const [x, y] = drag ? camera.toScreen(drag.x, drag.y) : camera.toScreen(...hexToWorld(poi.q, poi.r));
    if (!onScreen(x, y, 200)) continue;
    const style = styles[poi.type];
    // While editing the world, every name stays visible so it can be moved, except at the Hexes zoom:
    // a country does not fit on screen there, the banner names it (ui/place-banner.js).
    const wanted = drag || (!scene.hasFog() && (level > 0 || focus.names || focus.id === poi.id));
    if (!wanted && !style.levels.includes(level)) continue;
    if (poi.type === 'country' && level === 1 && scene.atlas()) {
      const { a, b, i } = cellToChunk(poi.q, poi.r);
      if (!scene.chunk(chunkKey(a, b)).fog[i]) continue;
    }
    const size = level === 0 ? 20 : style.size(s);
    ctx.globalAlpha = poi.hidden ? 0.55 : 1;
    ctx.letterSpacing = style.spacing;
    label(poi.name || poiType(poi.type).name, x, y, `${style.weight} $ ${titleFont}`, size, { force: true, color: style.color });
    if (parchment && poi.type === 'continent') underline(ctx, x, y + size * 0.42, ctx.measureText(poi.name || poiType(poi.type).name).width / 2 + 4, style.color);
    hits.push({ x, y, r: Math.min(110, Math.max(size, ctx.measureText(poi.name).width / 2)), id: poi.id, kind: 'poi', item: poi });
    ctx.letterSpacing = '0px';
  }

  const labels = [];
  const list = [...cells.values()].flatMap((group) => {
    if (group.length === 1 || level > 0) return group;
    return group.map((m, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / group.length;
      return { ...m, x: m.x + Math.cos(angle) * s * 0.5, y: m.y + Math.sin(angle) * s * 0.42, small: true };
    });
  });
  list.sort((a, b) => Number(Boolean(a.item.sight)) - Number(Boolean(b.item.sight))); // the party token on top of everything
  const names = [...taken]; // at this point: only the names of continents, countries and regions
  for (const m of list) {
    const r = m.item.sight ? clamp(s * 0.6, 15, 26) : clamp(s * (m.small ? 0.34 : 0.5), level === 0 ? 9 : 8, 22);
    if (level === 2 && m.kind === 'poi' && !m.item.rank && names.some((t) => m.x + r > t[0] && m.x - r < t[2] && m.y + r > t[1] && m.y - r < t[3])) continue;
    ctx.globalAlpha = m.item.hidden ? 0.72 : 1;
    if (m.kind === 'poi') (parchment ? drawCrest : drawPoi)(ctx, m, r, m.item.icon ? imageOf(m.item.icon) : null); else drawAnnotation(ctx, m, r);
    ctx.globalAlpha = 1;
    taken.push([m.x - r, m.y - r, m.x + r, m.y + r]);
    hits.push({ x: m.x, y: m.y, r: r + 3, id: m.item.id, kind: m.kind, item: m.item });
    const text = m.kind === 'poi' ? m.item.name : m.item.text;
    const wanted = m.item.sight || (level === 0 ? s > 15 : level === 1 ? m.kind === 'poi' || m.item.kind === 'token' : m.kind === 'poi');
    if (text && wanted) labels.push({ text: text.length > 34 ? `${text.slice(0, 33)}…` : text, x: m.x, y: m.y + r * (m.item.sight ? 1.25 : 1) + 10, kind: m.kind, pawn: Boolean(m.item.sight), hidden: m.item.hidden });
  }
  labels.sort((a, b) => Number(b.pawn) - Number(a.pawn));
  for (const l of labels) {
    ctx.globalAlpha = l.hidden ? 0.8 : 1;
    if (parchment) label(l.text.replace(/\s+/g, ' '), l.x, l.y + 9, `700 $ ${PARCHMENT_FONT}`, l.pawn ? 23 : 21, { force: l.pawn, color: '#2c1a0d' });
    else label(l.text.replace(/\s+/g, ' '), l.x, l.y, l.pawn ? `800 $ ${BODY}` : l.kind === 'poi' ? `700 $ ${BODY}` : `italic 500 $ ${BODY}`, l.pawn ? 16 : 14, { force: l.pawn });
  }
  ctx.globalAlpha = 1;

  if (weights.biomes > 0.5 && s > 4.2 && s < 34) {
    for (const { x: wx, y: wy, name } of biomes()) {
      if (!name) continue;
      const [x, y] = camera.toScreen(wx, wy);
      label(name, x, y, `600 $ ${TITLE}`, clamp(s * 2.1, 15, 34));
    }
  }
  return hits;
}

/** Trace of a moved character at its position in the world, for the GM. Only a trace: it can be neither clicked nor dragged. */
function drawHome(ctx, poi, { camera, s, drag, linked }) {
  const [x, y] = camera.toScreen(...hexToWorld(poi.home.q, poi.home.r));
  const r = clamp(s * 0.4, 7, 17), type = poiType(poi.type);
  ctx.save();
  if (linked || drag) {
    const [tx, ty] = drag ? camera.toScreen(drag.x, drag.y) : camera.toScreen(...hexToWorld(poi.q, poi.r));
    const length = Math.hypot(tx - x, ty - y) || 1;
    ctx.beginPath(); ctx.moveTo(x + ((tx - x) * r) / length, y + ((ty - y) * r) / length); ctx.lineTo(tx, ty);
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgba(251,252,253,.85)', 5], [INK, 2]]) {
      ctx.setLineDash([7, 7]); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
    }
  }
  ctx.globalAlpha = linked || drag ? 0.9 : 0.6;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = 'rgba(251,252,253,.7)'; ctx.fill();
  ctx.setLineDash([3, 4]); ctx.lineWidth = 1.8; ctx.strokeStyle = type.tone; ctx.stroke(); ctx.setLineDash([]);
  const k = (r * 1.2) / 24;
  ctx.translate(x - 12 * k, y - 12 * k); ctx.scale(k, k);
  ctx.lineWidth = 2; ctx.lineCap = ctx.lineJoin = 'round'; ctx.stroke(iconPath(type.icon));
  ctx.restore();
}

/** The GM's badges, never shown to players. Crossed-out eye: token held back. Orange "?": seen but unknown; white: type only. */
function drawBadge(ctx, x, y, r, icon, fill, ink) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = ink; ctx.stroke();
  const k = (r * 1.35) / 24;
  ctx.translate(x - 12 * k, y - 12 * k); ctx.scale(k, k);
  ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = icon === 'question' ? 3.4 : 2.6; ctx.stroke(iconPath(icon));
  ctx.restore();
}

/** image: imported icon; the circle keeps the type's colour, to stay readable. */
function drawPoi(ctx, { item, x, y }, r, image) {
  const type = poiType(item.type);
  ctx.beginPath(); ctx.arc(x, y + 1.5, r, 0, 7); ctx.fillStyle = 'rgba(12,32,46,.28)'; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = type.mobile && !image ? type.tone : '#fbfcfd'; ctx.fill(); // character: solid token
  if (image) {
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, x - r, y - r, 2 * r, 2 * r); ctx.restore();
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
  }
  ctx.setLineDash(item.hidden ? [3, 3] : []);
  ctx.lineWidth = Math.max(1.5, r * 0.13); ctx.strokeStyle = type.mobile && !image ? '#fff' : type.tone; ctx.stroke(); ctx.setLineDash([]);
  if (!image) {
    const k = (r * 1.25) / 24;
    ctx.save(); ctx.translate(x - 12 * k, y - 12 * k); ctx.scale(k, k);
    ctx.lineWidth = 2.3; ctx.lineCap = ctx.lineJoin = 'round'; ctx.stroke(iconPath(type.icon)); ctx.restore();
  }
  drawBadges(ctx, { item, x, y }, r);
}
function drawBadges(ctx, { item, x, y }, r) {
  const badge = [x + r * 0.8, y - r * 0.8, Math.max(6.5, r * 0.5)];
  if (item.withheld) drawBadge(ctx, ...badge, 'eye-off', '#c8372d', '#fff');
  else if (item.known === 0) drawBadge(ctx, ...badge, 'question', '#ffb84d', INK);
  else if (item.known === 1) drawBadge(ctx, ...badge, 'question', '#fff', '#a56a00');
}

/** On the parchment map: a coat of arms. An imported image is inked onto the paper. */
function drawCrest(ctx, { item, x, y }, radius, image) {
  const r = radius * 1.25, ink = '#24140a';
  const shield = (k) => {
    ctx.beginPath(); ctx.moveTo(x - r * k, y - r * k); ctx.lineTo(x + r * k, y - r * k); ctx.lineTo(x + r * k, y + r * 0.2 * k);
    ctx.quadraticCurveTo(x + r * 0.92 * k, y + r * 0.88 * k, x, y + r * 1.28 * k); ctx.quadraticCurveTo(x - r * 0.92 * k, y + r * 0.88 * k, x - r * k, y + r * 0.2 * k); ctx.closePath();
  };
  ctx.save(); ctx.translate(1.3, 2); shield(1); ctx.fillStyle = 'rgba(58,32,10,.38)'; ctx.fill(); ctx.restore();
  shield(1); ctx.fillStyle = '#f3e4bd'; ctx.fill();
  if (image) {
    ctx.save(); shield(0.93); ctx.clip(); ctx.globalCompositeOperation = 'multiply'; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, x - r, y - r * 0.95, 2 * r, 2 * r); ctx.restore();
  }
  ctx.lineJoin = 'round'; ctx.strokeStyle = ink;
  shield(1); ctx.setLineDash(item.hidden ? [3, 3] : []); ctx.lineWidth = 1.9; ctx.stroke(); ctx.setLineDash([]);
  if (!image) {
    shield(0.84); ctx.lineWidth = 0.7; ctx.stroke();
    const k = (r * 1.18) / 24;
    ctx.save(); ctx.translate(x - 12 * k, y - 11.4 * k); ctx.scale(k, k); ctx.lineWidth = 2.3; ctx.lineCap = 'round'; ctx.stroke(iconPath(poiType(item.type).icon)); ctx.restore();
  }
  drawBadges(ctx, { item, x, y }, r);
}
/** Two strokes of the pen under a name. */
function underline(ctx, x, y, half, color) {
  ctx.lineCap = 'round'; ctx.strokeStyle = color;
  for (const [dy, k, width] of [[0, 1, 2.2], [4, 0.82, 1]]) {
    ctx.beginPath(); ctx.moveTo(x - half * k, y + dy + 0.8); ctx.quadraticCurveTo(x, y + dy - 1.6, x + half * k, y + dy); ctx.lineWidth = width; ctx.stroke();
  }
}

/** Party token: a hexagonal medallion ringed with gold and a pennant, unlike anything else on the map. */
function drawGroupPawn(ctx, { item, x, y }, r) {
  const hex = (k, dy = 0) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) ctx.lineTo(x + Math.sin((i * Math.PI) / 3) * r * k, y + dy - Math.cos((i * Math.PI) / 3) * r * k);
    ctx.closePath();
  };
  const glow = ctx.createRadialGradient(x, y, r, x, y, r * 2.3);
  glow.addColorStop(0, 'rgba(255,196,84,.75)'); glow.addColorStop(1, 'rgba(255,196,84,0)');
  ctx.beginPath(); ctx.arc(x, y, r * 2.3, 0, 7); ctx.fillStyle = glow; ctx.fill();
  // Pennant
  const px = x + r * 0.62, top = y - r * 2.05;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(px, y - r * 0.5); ctx.lineTo(px, top); ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2, r * 0.14); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(px, top); ctx.lineTo(px + r * 1.15, top + r * 0.38); ctx.lineTo(px, top + r * 0.78); ctx.closePath();
  ctx.fillStyle = item.color; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
  // Medallion
  hex(1.24, 2.5); ctx.fillStyle = 'rgba(12,32,46,.4)'; ctx.fill();
  hex(1.24); ctx.fillStyle = INK; ctx.fill();
  hex(1.14); ctx.fillStyle = '#ffc454'; ctx.fill();
  hex(0.92); ctx.fillStyle = item.color; ctx.fill();
  const k = (r * 1.05) / 24;
  ctx.save(); ctx.translate(x - 12 * k, y - 12 * k); ctx.scale(k, k);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.6; ctx.stroke(iconPath('users')); ctx.restore();
}

function drawAnnotation(ctx, { item, x, y }, r) {
  if (item.sight) { drawGroupPawn(ctx, { item, x, y }, r); return; }
  if (item.kind === 'token') {
    ctx.beginPath(); ctx.arc(x, y + 2, r, 0, 7); ctx.fillStyle = 'rgba(12,32,46,.35)'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = item.color; ctx.fill();
    ctx.lineWidth = Math.max(2, r * 0.16); ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(r * 1.1)}px ${BODY}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((item.text.trim()[0] ?? '?').toUpperCase(), x, y + r * 0.06);
    return;
  }
  const w = r * 0.85;
  ctx.beginPath(); ctx.moveTo(x - w, y - w); ctx.lineTo(x + w, y - w); ctx.lineTo(x + w, y + w * 0.35);
  ctx.lineTo(x + w * 0.35, y + w); ctx.lineTo(x - w, y + w); ctx.closePath();
  ctx.fillStyle = item.color; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath();
  for (const [dy, end] of [[-0.45, 0.55], [-0.05, 0.55], [0.35, 0]]) { ctx.moveTo(x - w * 0.55, y + w * dy); ctx.lineTo(x + w * end, y + w * dy); }
  ctx.lineWidth = Math.max(1, r * 0.11); ctx.stroke();
}
