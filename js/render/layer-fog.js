/** Fog: a sheet of clouds with holes where the party has been. */
import { CHUNK_CELLS, OFFSETS } from '../core/chunks.js';
import { CORNERS, hexToWorld } from '../core/hex.js';

const CELL_XY = OFFSETS.map(([q, r]) => hexToWorld(q, r));
const GLIMPSED_HOLE = 0.6;
const REVEAL_MS = 750;
export const FOG_CELL_SCALE = 12;
const TILE = 256;
const CLOUD_SIZE = 1.15; // enlargement of the texture, from this value to its double depending on the zoom
const CLOUD_SCALE = 22;  // zoom (px per cell) at which a single sheet is visible

export class FogLayer {
  #tile = makeMistTile();
  #moving = new Map();

  /** Animates the change from one state to another, as a wave from the centre of the affected cells. */
  animate(changes, now) {
    if (!changes.length || changes.length > 1500) return;
    const cx = changes.reduce((n, c) => n + c.x, 0) / changes.length;
    const cy = changes.reduce((n, c) => n + c.y, 0) / changes.length;
    for (const c of changes) {
      this.#moving.set(`${c.x.toFixed(1)},${c.y.toFixed(1)}`, { ...c, t0: now + Math.hypot(c.x - cx, c.y - cy) * 35 });
    }
  }
  get busy() { return this.#moving.size > 0; }
  reset() { this.#moving.clear(); }

  draw(ctx, { camera, scene, visible, contours, now, ratio, offset, drift }) {
    const { canvas } = ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'copy';
    const [ox, oy] = camera.toScreen(0, 0);
    // The clouds are fixed to the world and grow with it: at a constant size, they would slide over the map on every zoom.
    // By the time they have doubled, a sheet twice as fine has faded in to replace them.
    const level = Math.log2(camera.s / CLOUD_SCALE), step = Math.floor(level), blend = level - step;
    const sheet = (n) => {
      const pattern = ctx.createPattern(this.#tile, 'repeat');
      pattern.setTransform(new DOMMatrix().translate((ox + offset) * ratio, (oy + offset) * ratio).rotate(27)
        .scale(CLOUD_SIZE * 2 ** (level - n)).translate(drift % TILE, (drift * 0.4) % TILE)); // the drift follows the scale too
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };
    sheet(step);
    if (blend > 0.01) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = blend * blend * (3 - 2 * blend);
      sheet(step + 1);
      ctx.globalAlpha = 1;
    }

    ctx.globalCompositeOperation = 'destination-out';
    const k = camera.s * ratio;
    ctx.setTransform(k, 0, 0, k, (ox + offset) * ratio, (oy + offset) * ratio);
    ctx.fillStyle = ctx.strokeStyle = '#000';
    if (camera.s < FOG_CELL_SCALE) {
      ctx.fill(contours().knownPath, 'evenodd');
      this.reset(); // too far to see the wave: without this, it would keep the page redrawing until the next zoom
      return;
    }
    const explored = new Path2D(), glimpsed = new Path2D();
    const hex = (path, x, y, size) => {
      CORNERS.forEach(([cx, cy], i) => path[i ? 'lineTo' : 'moveTo'](x + cx * size, y + cy * size));
      path.closePath();
    };
    for (const { key, x: bx, y: by } of visible) {
      const { fog } = scene.chunk(key);
      for (let i = 0; i < CHUNK_CELLS; i++) {
        if (!fog[i]) continue;
        const x = bx + CELL_XY[i][0], y = by + CELL_XY[i][1];
        if (this.#moving.size && this.#moving.has(`${x.toFixed(1)},${y.toFixed(1)}`)) continue;
        hex(fog[i] === 2 ? explored : glimpsed, x, y, 1.01);
      }
    }
    ctx.fill(explored);
    ctx.globalAlpha = GLIMPSED_HOLE; ctx.fill(glimpsed);
    const depth = [0, GLIMPSED_HOLE, 1];
    for (const [id, m] of this.#moving) {
      const t = Math.min(1, Math.max(0, (now - m.t0) / REVEAL_MS));
      const e = 1 - (1 - t) ** 3;
      ctx.globalAlpha = depth[m.from] + (depth[m.to] - depth[m.from]) * e;
      const path = new Path2D();
      hex(path, m.x, m.y, m.from ? 1.01 : 0.5 + 0.51 * e);
      ctx.fill(path);
      if (t === 1) this.#moving.delete(id);
    }
    ctx.globalAlpha = 1;
  }
}

/** Repeatable fog texture, computed once. */
function makeMistTile(size = TILE) {
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const grid = (n) => Array.from({ length: n * n }, (_, i) => { const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); });
  const octaves = [[4, 0.55], [8, 0.28], [16, 0.17]].map(([n, w]) => ({ n, w, g: grid(n) }));
  const ease = (t) => t ** 3 * (t * (t * 6 - 15) + 10);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    for (const { n, w, g } of octaves) {
      const fx = (x / size) * n, fy = (y / size) * n, ix = fx | 0, iy = fy | 0, u = ease(fx - ix), t = ease(fy - iy);
      const at = (i, j) => g[(j % n) * n + (i % n)];
      v += w * ((at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - t) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * t);
    }
    const i = (y * size + x) * 4;
    img.data[i] = 176 + v * 72; img.data[i + 1] = 194 + v * 56; img.data[i + 2] = 208 + v * 44; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
