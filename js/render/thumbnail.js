/** Vignette d'un monde : le zoom Biomes, dessiné une fois dans un petit canvas. */
import { Camera } from './camera.js';
import { ContourCache } from './contour-cache.js';
import { drawBiomes, drawCoast, drawLand } from './layer-map.js';
import { createGodScene } from './scene.js';
import { visibleChunks } from './visible.js';
import { chunkCenter } from '../core/chunks.js';
import { hexToWorld } from '../core/hex.js';

export function worldThumbnail(world, width, height) {
  const ratio = 2;
  const canvas = Object.assign(document.createElement('canvas'), { width: width * ratio, height: height * ratio });
  const scene = createGodScene(() => world, () => null);
  const points = [...scene.chunks()].filter((c) => c.land || c.isles).map((c) => hexToWorld(...chunkCenter(c.a, c.b)));
  if (!points.length) return canvas;
  const span = (i) => { const v = points.map((p) => p[i]); return [Math.min(...v) - 5, Math.max(...v) + 5]; };
  const [x0, x1] = span(0), [y0, y1] = span(1);
  const camera = new Camera();
  Object.assign(camera, { width, height, x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: Math.min(width / (x1 - x0), height / (y1 - y0)) });
  const ctx = canvas.getContext('2d');
  const [ox, oy] = camera.toScreen(0, 0);
  ctx.setTransform(camera.s * ratio, 0, 0, camera.s * ratio, ox * ratio, oy * ratio);
  const contours = new ContourCache().get(scene, camera);
  const s = camera.s * 2.2; // traits plus fins qu'en plein écran
  drawBiomes(ctx, scene, visibleChunks(camera, scene, false, 6), contours, { s, alpha: 1 });
  drawLand(ctx, contours, { s });
  drawCoast(ctx, contours, { s, alpha: 1 });
  return canvas;
}
