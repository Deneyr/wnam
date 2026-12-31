/**
 * Outlines ready to draw: simplified according to the zoom, then clipped to the visible area.
 * Drawing a huge continent therefore costs only what shows on screen.
 */
import { buildContours, simplifyLine } from '../core/contours.js';
import { clipLoop, visitVisible } from '../core/clip.js';

const PADDING = 0.35; // margin around the screen, to reuse the paths while panning

export class ContourCache {
  #scene = null; #version = -1; #raw = null; #tiers = new Map(); #soft = new Map(); #window = null;

  /** Exact outlines of the last scene read by get(). */
  get raw() { return this.#raw; }

  get(scene, camera) {
    if (scene !== this.#scene || scene.version !== this.#version) {
      this.#raw = buildContours(scene.chunks(), (key) => scene.chunk(key));
      this.#tiers.clear(); this.#soft.clear(); this.#window = null;
      this.#scene = scene; this.#version = scene.version;
    }
    // Tolerance of 1 to 2 px, rounded to a power of 2 so the paths can be reused.
    const tier = camera.s > 4 ? -Infinity : Math.floor(Math.log2(2.1 / camera.s));
    if (!this.#tiers.has(tier)) {
      const tolerance = tier === -Infinity ? 0 : 2 ** tier;
      const simplify = (lines) => lines.map((l) => simplifyLine(l, tolerance)).filter(Boolean);
      // The coastal halos are wide and blurry: a coarse path (3 to 6 px) is enough and costs far less.
      this.#tiers.set(tier, { land: simplify(this.#raw.land), coast: simplify(this.#raw.coast), known: simplify(this.#raw.known), borders: simplify(this.#raw.borders) });
    }
    const softTier = Math.floor(Math.log2(6 / camera.s));
    if (!this.#soft.has(softTier)) this.#soft.set(softTier, this.#raw.coast.map((l) => simplifyLine(l, 2 ** softTier)).filter(Boolean));
    const view = camera.bounds(24 / camera.s);
    const w = this.#window;
    const fits = w && w.tier === tier && w.softTier === softTier && view.x0 >= w.box.x0 && view.x1 <= w.box.x1 && view.y0 >= w.box.y0 && view.y1 <= w.box.y1
      && w.box.x1 - w.box.x0 < 3 * (view.x1 - view.x0);
    if (!fits) this.#window = this.#cut({ ...this.#tiers.get(tier), soft: this.#soft.get(softTier) }, view, tier, softTier);
    return this.#window;
  }

  #cut(lines, view, tier, softTier) {
    const px = (view.x1 - view.x0) * PADDING, py = (view.y1 - view.y0) * PADDING;
    const box = { x0: view.x0 - px, y0: view.y0 - py, x1: view.x1 + px, y1: view.y1 + py };
    const coastPath = new Path2D();
    let points = 0;
    for (const line of lines.coast) {
      visitVisible(line, box, (x, y, start) => { points++; if (start) coastPath.moveTo(x, y); else coastPath.lineTo(x, y); });
    }
    const pathOf = (list) => {
      const path = new Path2D();
      for (const line of list) visitVisible(line, box, (x, y, start) => { if (start) path.moveTo(x, y); else path.lineTo(x, y); });
      return path;
    };
    return { tier, softTier, box, points, coastPath, softPath: pathOf(lines.soft), borderPath: pathOf(lines.borders), landPath: areaPath(lines.land, box), knownPath: areaPath(lines.known, box) };
  }
}

function areaPath(loops, box) {
  const path = new Path2D();
  for (const loop of loops) {
    const p = clipLoop(loop, box);
    if (p.length < 6) continue;
    path.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
    path.closePath();
  }
  return path;
}
