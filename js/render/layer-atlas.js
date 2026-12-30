/** Carte des continents d'un groupe : dessinée sur la brume, jamais sur ce qu'il a exploré. */
import { ATLAS_UNIT } from '../core/atlas.js';

const paths = new WeakMap();
function pathOf(atlas) {
  if (!paths.has(atlas)) {
    const path = new Path2D();
    for (const p of Object.values(atlas)) {
      path.moveTo(p[0] / ATLAS_UNIT, p[1] / ATLAS_UNIT);
      for (let i = 2; i < p.length; i += 2) path.lineTo(p[i] / ATLAS_UNIT, p[i + 1] / ATLAS_UNIT);
      path.closePath();
    }
    paths.set(atlas, path);
  }
  return paths.get(atlas);
}

/** ctx : canvas des marques, encore vide. */
export function drawAtlas(ctx, { atlas, camera, contours, alpha, ratio }) {
  const [ox, oy] = camera.toScreen(0, 0);
  const k = camera.s * ratio;
  const path = pathOf(atlas);
  ctx.save();
  ctx.setTransform(k, 0, 0, k, ox * ratio, oy * ratio);
  ctx.globalAlpha = alpha;
  ctx.lineJoin = 'round';
  for (const [width, tone] of [[16, 'rgba(74,128,150,.12)'], [8, 'rgba(74,128,150,.18)']]) {
    ctx.strokeStyle = tone; ctx.lineWidth = width / camera.s; ctx.stroke(path);
  }
  ctx.fillStyle = '#efe9d6'; ctx.fill(path, 'evenodd');
  ctx.strokeStyle = '#5d7482'; ctx.lineWidth = 1.6 / camera.s; ctx.stroke(path);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 1;
  ctx.fill(contours.knownPath, 'evenodd');
  ctx.restore();
}

export const atlasPoints = (atlas) => Object.values(atlas).reduce((n, p) => n + p.length / 2, 0);

/** Emprise { x0, y0, x1, y1 } en unités monde, ou null. */
export function atlasBounds(atlas) {
  const all = Object.values(atlas ?? {});
  if (!all.length) return null;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of all) for (let i = 0; i < p.length; i += 2) {
    const x = p[i] / ATLAS_UNIT, y = p[i + 1] / ATLAS_UNIT;
    box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
  }
  return box;
}
