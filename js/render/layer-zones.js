/**
 * Territory tool: the two colours of each cell, its continent's and its country's.
 * Up close, each cell shows both: a rim for the continent, a core for the country. From afar, the layer being painted is a flat tint
 * and the other one an outline. Drawn off screen and kept while nothing moves: hovering then costs one image copy.
 */
import { CHUNK_CELLS, CHUNK_CORNERS, NEIGHBORS, OFFSETS, chunkKey } from '../core/chunks.js';
import { CORNERS, hexToWorld } from '../core/hex.js';
import { HAS_ISLES, IS_LAND } from '../core/terrain.js';

const CELL_XY = OFFSETS.map(([q, r]) => hexToWorld(q, r));
const AROUND = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
const CLOSE = 12;
const CORE = 0.62;
const STRENGTH = 0.78;

/** One fill per hexagon: far cheaper than a single path with thousands of them. */
const fillShape = (ctx, corners, x, y, k) => {
  ctx.beginPath();
  ctx.moveTo(x + corners[0][0] * k, y + corners[0][1] * k);
  for (let i = 1; i < 6; i++) ctx.lineTo(x + corners[i][0] * k, y + corners[i][1] * k);
  ctx.fill();
};

/** What a tile seen from afar comes down to: null without land, an id, '' if nobody claims its land, false if it is shared. */
function summary(chunk, zones) {
  let found = null;
  for (let i = 0; i < CHUNK_CELLS; i++) {
    if (HAS_ISLES[chunk.t[i]] || (!zones[i] && !IS_LAND[chunk.t[i]])) continue;
    const id = zones[i] ?? '';
    if (found === null) found = id; else if (found !== id) return false;
  }
  return found;
}
const uniform = (zones) => (zones[0] && zones.every((id) => id === zones[0]) ? zones[0] : null);

export class ZoneLayer {
  #canvas = document.createElement('canvas'); #tones = null; #state = '';
  /** What each tile comes down to, per layer being painted. A modified tile is a new object: nothing to invalidate. */
  #sums = { continents: new WeakMap(), countries: new WeakMap() }; #uniforms = { continents: new WeakMap(), countries: new WeakMap() };

  /** tones: Map territory → colour · active: 'continents' or 'countries' · visible(), contours(): called only to redraw */
  draw(ctx, { scene, camera, visible, contours, tones, active, ratio }) {
    const { x, y, s, width, height } = camera;
    const state = [scene.version, x, y, s, width, height, ratio, active].join();
    if (tones !== this.#tones || state !== this.#state) {
      this.#tones = tones; this.#state = state;
      this.#paint(scene, camera, visible(), contours, active, ratio);
    }
    ctx.drawImage(this.#canvas, 0, 0, width, height);
  }

  #paint(scene, camera, visible, contours, active, ratio) {
    const canvas = this.#canvas, { s } = camera;
    canvas.width = Math.round(camera.width * ratio); canvas.height = Math.round(camera.height * ratio); // also clears it
    const ctx = canvas.getContext('2d');
    const [ox, oy] = camera.toScreen(0, 0);
    const k = s * ratio;
    ctx.setTransform(k, 0, 0, k, ox * ratio, oy * ratio);
    const chunks = visible.map(({ key, x, y }) => ({ chunk: scene.chunk(key), x, y })).filter(({ chunk }) => chunk.zones);
    let outlines = new Map();
    if (s >= CLOSE) {
      this.#cells(ctx, chunks, (c) => c.continents, 1);
      this.#cells(ctx, chunks, (c) => c.countries, CORE);
    } else {
      this.#flat(ctx, scene, chunks, active === 'continents' ? (c) => c.continents : (c) => c.zones ?? c.continents, contours(), this.#sums[active]);
      outlines = this.#outline(scene, chunks, active === 'continents' ? 'countries' : 'continents');
    }
    // One transparency for everything: overlapping shapes would show otherwise.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = `rgba(0,0,0,${STRENGTH})`; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.lineCap = 'round';
    for (const [id, path] of outlines) {
      if (!this.#tones.has(id)) continue;
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 6 / s; ctx.stroke(path);
      ctx.strokeStyle = this.#tones.get(id); ctx.lineWidth = 3.4 / s; ctx.stroke(path);
    }
  }

  #cells(ctx, chunks, zonesOf, size, wanted = () => true) {
    let last = null;
    for (const { chunk, x, y } of chunks) {
      const zones = zonesOf(chunk);
      for (let i = 0; i < CHUNK_CELLS; i++) {
        const tone = zones[i] && this.#tones.get(zones[i]);
        if (!tone || !wanted(chunk, i)) continue;
        if (tone !== last) ctx.fillStyle = last = tone;
        fillShape(ctx, CORNERS, x + CELL_XY[i][0], y + CELL_XY[i][1], size);
      }
    }
  }

  /** Reads a tile and its six neighbours, each one summed up only once. */
  #around(scene, known, read) {
    const at = (chunk) => { let sum = known.get(chunk); if (sum === undefined) known.set(chunk, (sum = read(chunk))); return sum; };
    return { at, every: ({ a, b }, test) => AROUND.every(([da, db]) => test(at(scene.chunk(chunkKey(a + da, b + db))))) };
  }

  /** From afar, a tile away from any border is a single hexagon, and the coast is cut out in one go: the cost follows the borders. */
  #flat(ctx, scene, chunks, zonesOf, { landPath }, sums) {
    const tiles = this.#around(scene, sums, (c) => summary(c, zonesOf(c))), shared = [];
    for (const item of chunks) {
      const id = tiles.at(item.chunk);
      // Slightly enlarged to cover the teeth of the true shape: only where the neighbours are not somebody else's.
      if (!id || !tiles.every(item.chunk, (other) => other === null || other === id)) { if (id !== null) shared.push(item); continue; }
      if (!this.#tones.has(id)) continue;
      ctx.fillStyle = this.#tones.get(id);
      fillShape(ctx, CHUNK_CORNERS, item.x, item.y, 1.15);
    }
    this.#cells(ctx, shared, zonesOf, 1.03);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = '#000'; ctx.fill(landPath, 'evenodd');
    ctx.globalCompositeOperation = 'source-over';
    this.#cells(ctx, chunks.filter(({ chunk }) => chunk.isles), zonesOf, 1.03, (chunk, i) => HAS_ISLES[chunk.t[i]]);
  }

  #outline(scene, chunks, layer) {
    const outlines = new Map(), tiles = this.#around(scene, this.#uniforms[layer], (c) => uniform(c[layer]));
    for (const { chunk, x, y } of chunks) {
      const zones = chunk[layer], id = tiles.at(chunk);
      if (id && tiles.every(chunk, (other) => other === id)) continue;
      const near = [];
      for (let i = 0; i < CHUNK_CELLS; i++) {
        if (!zones[i]) continue;
        for (let d = 0; d < 6; d++) {
          const { da, db, j } = NEIGHBORS[i * 6 + d];
          const other = !da && !db ? zones[j] : (near[da * 3 + db + 4] ??= scene.chunk(chunkKey(chunk.a + da, chunk.b + db))[layer])[j];
          if (other === zones[i]) continue;
          // Drawn inside its own cell: two neighbours each keep their line.
          const a = CORNERS[d], b = CORNERS[(d + 1) % 6], cx = x + CELL_XY[i][0], cy = y + CELL_XY[i][1];
          let path = outlines.get(zones[i]);
          if (!path) outlines.set(zones[i], (path = new Path2D()));
          path.moveTo(cx + a[0] * 0.8, cy + a[1] * 0.8); path.lineTo(cx + b[0] * 0.8, cy + b[1] * 0.8);
        }
      }
    }
    return outlines;
  }
}
