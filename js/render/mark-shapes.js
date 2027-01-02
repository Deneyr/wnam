/** How each token looks: places, characters, notes, party token. Where they go is decided in layer-marks.js. */
import { hexToWorld } from '../core/hex.js';
import { poiType } from '../core/poi-types.js';
import { iconPath } from './icon-path.js';

export const INK = '#14233a';
export const BODY = '"Alegreya Sans", sans-serif';
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Trace of a moved character at its position in the world, for the GM. Only a trace: it can be neither clicked nor dragged. */
export function drawHome(ctx, poi, { camera, s, drag, linked }) {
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

/** Badges. Those at the top right are the GM's, never shown to players. Crossed-out eye: token held back. Orange "?": seen but unknown; white: type only. */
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

/** Same hexagon as the cells, flat side up: the party token's stands on its point. */
function hexagon(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) ctx.lineTo(x + Math.cos((i * Math.PI) / 3) * r, y + Math.sin((i * Math.PI) / 3) * r);
  ctx.closePath();
}
const disc = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); };

/** A place is a hexagon, a character a solid disc. full: the place fills its cell; shared: others stand at its foot. image: imported icon; the rim keeps the type's colour, to stay readable. */
export function drawPoi(ctx, { item, x, y, full, shared }, r, image) {
  const type = poiType(item.type), shape = type.mobile ? disc : hexagon, solid = type.mobile && !image, ink = solid ? '#fff' : type.tone;
  shape(ctx, x, y + (full ? 0 : 1.5), r); ctx.fillStyle = 'rgba(12,32,46,.28)'; ctx.fill();
  shape(ctx, x, y, r); ctx.fillStyle = solid ? type.tone : '#fbfcfd'; ctx.fill();
  if (image) {
    ctx.save(); ctx.clip();
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, x - r, y - r, 2 * r, 2 * r); ctx.restore();
    shape(ctx, x, y, r);
  }
  ctx.setLineDash(item.hidden ? [3, 3] : []); ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.5, r * (full ? 0.09 : 0.13)); ctx.strokeStyle = ink; ctx.stroke(); ctx.setLineDash([]);
  if (full && !image) { ctx.save(); hexagon(ctx, x, y, r * 0.86); ctx.lineWidth = 1; ctx.globalAlpha *= 0.45; ctx.stroke(); ctx.restore(); }
  if (!image) {
    const k = (r * (full ? (shared ? 0.66 : 1.05) : 1.22)) / 24;
    ctx.save(); ctx.translate(x - 12 * k, y - (shared ? r * 0.38 : 0) - 12 * k); ctx.scale(k, k);
    ctx.lineWidth = 2.3; ctx.lineCap = 'round'; ctx.stroke(iconPath(type.icon)); ctx.restore();
  }
  drawBadges(ctx, { item, x, y }, full ? r * 0.8 : r);
}

/** Tokens hidden under this one: their edges stick out. */
export function drawPileEdges(ctx, { x, y, r, pile }) {
  for (const k of [2, 1]) {
    if (k > pile.length) continue;
    disc(ctx, x + k * 3.5, y + k * 2.5, r); ctx.fillStyle = '#dfe6ea'; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = INK; ctx.stroke();
  }
}
export const COUNT_R = 8.5;
export function drawCount(ctx, x, y, n) {
  disc(ctx, x, y, COUNT_R); ctx.fillStyle = INK; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = `800 ${n > 9 ? 9 : 11}px ${BODY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(`+${n}`, x, y + 0.5);
}
function drawBadges(ctx, { item, x, y }, r) {
  const badge = [x + r * 0.8, y - r * 0.8, Math.max(6.5, r * 0.5)];
  if (item.withheld) drawBadge(ctx, ...badge, 'eye-off', '#c8372d', '#fff');
  else if (item.known === 0) drawBadge(ctx, ...badge, 'question', '#ffb84d', INK);
  else if (item.known === 1) drawBadge(ctx, ...badge, 'question', '#fff', '#a56a00');
  if (item.noted) drawBadge(ctx, x - r * 0.8, y - r * 0.8, badge[2], 'sticky-note', '#7c4bb0', '#fff'); // for everyone: there is something to read
}

/** On the parchment map: a coat of arms. An imported image is inked onto the paper. */
export function drawCrest(ctx, { item, x, y }, radius, image) {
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
export function underline(ctx, x, y, half, color) {
  ctx.lineCap = 'round'; ctx.strokeStyle = color;
  for (const [dy, k, width] of [[0, 1, 2.2], [4, 0.82, 1]]) {
    ctx.beginPath(); ctx.moveTo(x - half * k, y + dy + 0.8); ctx.quadraticCurveTo(x, y + dy - 1.6, x + half * k, y + dy); ctx.lineWidth = width; ctx.stroke();
  }
}

/** Party token: a hexagonal medallion ringed with gold and a pennant, unlike anything else on the map. */
/** pose: lift (pixels above the map), tilt, squash, alpha — in hand, walking, landing. */
function drawGroupPawn(ctx, { item, x, y, pose, raised }, r) {
  if (pose) {
    const { lift = 0, tilt = 0, squash = 0, alpha = 1 } = pose;
    ctx.save(); ctx.globalAlpha *= alpha;
    if (lift) { ctx.beginPath(); ctx.ellipse(x, y + r * 0.5, r * 0.85, r * 0.4, 0, 0, 7); ctx.fillStyle = 'rgba(20,12,6,.3)'; ctx.fill(); }
    ctx.translate(x, y - lift + r); ctx.rotate(tilt); ctx.scale(1 + squash, 1 - squash);
    drawGroupPawn(ctx, { item, x: 0, y: -r, raised: lift > 0 }, r);
    ctx.restore();
    return;
  }
  const hex = (k, dy = 0) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) ctx.lineTo(x + Math.sin((i * Math.PI) / 3) * r * k, y + dy - Math.cos((i * Math.PI) / 3) * r * k);
    ctx.closePath();
  };
  const glow = ctx.createRadialGradient(x, y, r, x, y, r * 2.3);
  glow.addColorStop(0, 'rgba(255,196,84,.75)'); glow.addColorStop(1, 'rgba(255,196,84,0)');
  if (!raised) { ctx.beginPath(); ctx.arc(x, y, r * 2.3, 0, 7); ctx.fillStyle = glow; ctx.fill(); } // in the air, it would tint the trail below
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

export function drawAnnotation(ctx, { item, x, y, pose }, r) {
  if (item.sight) { drawGroupPawn(ctx, { item, x, y, pose }, r); return; }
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
