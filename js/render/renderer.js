/**
 * Conductor of the rendering: four stacked canvases (terrain, fog, parchment, marks),
 * redrawn only when necessary.
 */
import { CHUNK_CELLS, chunkCell, chunkCenter } from '../core/chunks.js';
import { BIOME_CORNERS, biomeCells } from '../core/biomes.js';
import { itemPoint } from '../core/campaign.js';
import { CORNERS, DIRS, hexDisk, hexDistance, hexToWorld } from '../core/hex.js';
import { Camera } from './camera.js';
import { ContourCache } from './contour-cache.js';
import { atlasBounds, atlasPoints, drawAtlas } from './layer-atlas.js';
import { FOG_CELL_SCALE, FogLayer } from './layer-fog.js';
import { iconImage } from './icon-image.js';
import { drawBiomes, drawBorders, drawCells, drawCoast, drawLand } from './layer-map.js';
import { drawMarks, emptyLayout } from './layer-marks.js';
import { PARCHMENT_FONT, ParchmentLayer, drawFrame } from './layer-parchment.js';
import { REST, drawAlert, drawSplash, drawTally, drawTrail, pointOnWay } from './layer-trail.js';
import { ZoneLayer } from './layer-zones.js';
import { clamp } from './mark-shapes.js';
import { progressOf, voyageCells } from '../core/trail.js';
import { currentLevel, levelScales, levelWeights } from './lod.js';
import { visibleChunks } from './visible.js';
import { tr } from '../core/i18n.js';

const FOG_RATIO = 0.5;
const FOG_MARGIN = 16; // the fog overflows: its CSS blur must not lighten the edges
const AMBIENT_MS = 60;
const STAMP_MS = 170, SPLASH_MS = 750, AFTER_MS = 2400, ALERT_MS = 3600; // the cross lands; the token does; its label fades out; the bubble too

const rims = new Map();
/** Outline of every cell within n of the origin, in world units. */
function rimOf(n) {
  if (rims.has(n)) return rims.get(n);
  const path = new Path2D();
  for (const [q, r] of hexDisk(0, 0, n)) {
    if (hexDistance(q, r) < n) continue;
    const [x, y] = hexToWorld(q, r);
    DIRS.forEach(([dq, dr], d) => {
      if (hexDistance(q + dq, r + dr) <= n) return;
      const a = CORNERS[d], b = CORNERS[(d + 1) % 6];
      path.moveTo(x + a[0], y + a[1]); path.lineTo(x + b[0], y + b[1]);
    });
  }
  rims.set(n, path);
  return path;
}

export class Renderer {
  camera = new Camera();
  /** Set by the application. */
  brush = null; selection = null; selectedBiome = null; proposal = null; dragging = null; showGrid = true;
  /** The party token on its way, see core/trail.js: { id, cells, t0, pace, from, alert }. Forgotten once it has arrived and the ink has dried. */
  journey = null;
  /** A way drawn for it that waits for the GM: { id, cells, stop?, waiting? }. stop is on the GM's screen only. */
  plan = null;
  /** Territory tool: { tones: Map territory → colour, active: layer being painted }; null otherwise. focus: see drawMarks. */
  zones = null; focus = {};
  biomeNames = true;
  stats = { level: 0, count: 0, unit: 'cases', ms: 0 };
  onFrame = () => {};

  #map; #fog; #old; #marks; #scene = null; #fogLayer = new FogLayer(); #contours = new ContourCache(); #zoneLayer = new ZoneLayer(); #parchment = new ParchmentLayer();
  #dirty = { map: true, fog: true, marks: true };
  #effects = []; #hits = []; #layout = emptyLayout(); #frame = 0; #timer = 0; #dpr = 1; #look = ''; #font = null; #settling = 0; #target = { cell: '', at: 0, stamp: 0 }; #stamping = false;
  #still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(root) {
    const layer = (name) => {
      const canvas = document.createElement('canvas');
      canvas.className = `layer layer-${name}`;
      root.append(canvas);
      return canvas.getContext('2d');
    };
    this.root = root;
    this.#map = layer('map'); this.#fog = layer('fog'); this.#old = layer('parchment'); this.#marks = layer('marks');
    new ResizeObserver(() => this.#resize()).observe(root);
    this.#resize();
    document.fonts?.ready.then(() => this.invalidate('marks'));
  }

  get scene() { return this.#scene; }
  setScene(scene) {
    this.#scene = scene;
    this.#layout = emptyLayout();
    this.#fogLayer.reset();
    this.root.dataset.fog = scene.hasFog() ? 'on' : 'off';
    this.invalidate();
  }

  /** Reports modified tiles; animates the fog where it has changed. */
  refresh(keys, fogOnly = false) {
    const scene = this.#scene;
    if (!scene) return;
    const before = keys && keys.length <= 60 && scene.hasFog() && !this.#still.matches
      ? keys.map((key) => [key, scene.peek(key)?.fog]) : [];
    scene.invalidate(keys, fogOnly);
    const changes = [];
    for (const [key, old] of before) {
      const chunk = scene.chunk(key);
      for (let i = 0; i < CHUNK_CELLS; i++) {
        const from = old?.[i] ?? 0, to = chunk.fog[i];
        if (from === to) continue;
        const [x, y] = hexToWorld(...chunkCell(chunk.a, chunk.b, i));
        changes.push({ x, y, from, to });
      }
    }
    this.#fogLayer.animate(changes, performance.now());
    this.invalidate();
  }

  invalidate(layer) {
    if (layer) this.#dirty[layer] = true;
    else this.#dirty = { map: true, fog: true, marks: true };
    this.#schedule();
  }

  /** Brief effect: 'biome' (placing), 'cell' (retouch) or 'ping' (signal). */
  effect(kind, x, y, color = '#ffffff') {
    if (this.#still.matches && kind !== 'ping') return;
    this.#effects.push({ kind, x, y, color, t0: performance.now(), life: kind === 'ping' ? 2600 : kind === 'biome' ? 620 : 380 });
    this.invalidate('marks');
  }

  /** Draws whatever was pending right now: a click must aim at what is displayed, not at the previous frame. */
  flush() {
    if (!this.#frame) return;
    cancelAnimationFrame(this.#frame);
    this.#draw();
  }

  hit(px, py) {
    for (let i = this.#hits.length - 1; i >= 0; i--) {
      const h = this.#hits[i];
      if ((h.x - px) ** 2 + (h.y - py) ** 2 <= h.r ** 2) return h;
    }
    return null;
  }

  /** Gets close enough to tell the tokens of a pile apart. */
  openPile({ item, pile }) {
    const points = [item, ...pile].map(itemPoint), mean = (k) => points.reduce((sum, p) => sum + p[k], 0) / points.length;
    this.camera.flyTo({ x: mean(0), y: mean(1), s: Math.max(this.camera.s, levelScales(this.#scene.overview())[0]) });
    this.invalidate();
  }

  /** Brings the camera closer if nothing known is on screen. */
  ensureKnownInSight() {
    const { width: w, height: h } = this.camera;
    const central = ({ x, y }) => { const [px, py] = this.camera.toScreen(x, y); return px > w * 0.15 && px < w * 0.85 && py > h * 0.15 && py < h * 0.85; };
    const sight = visibleChunks(this.camera, this.#scene, false).filter(central);
    if (!sight.some(({ key }) => this.#scene.chunk(key).fog.some(Boolean))) this.fit(true, false);
  }

  /** Party tokens on the map: those of every party in World mode. */
  pawns() { return this.#scene?.annotations().filter((a) => a.sight) ?? []; }
  /** The token of the open party. In World mode there is none: each has its own. */
  findPawn() { return this.pawns().find((a) => a.scope !== 'group') ?? null; }
  /** Centres the screen on a party token, without changing the zoom level. */
  goToPawn(pawn = this.findPawn()) {
    if (!pawn) return;
    const [x, y] = itemPoint(pawn);
    this.camera.flyTo({ x, y });
    this.invalidate();
  }

  /** Frames what is known, with or without the continent map. */
  fit(animated = true, withAtlas = true) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of this.#scene?.chunks() ?? []) {
      if (this.#scene.hasFog() ? !c.fog.some(Boolean) : !c.land && !c.isles) continue;
      const [x, y] = hexToWorld(...chunkCenter(c.a, c.b));
      x0 = Math.min(x0, x - 6); x1 = Math.max(x1, x + 6); y0 = Math.min(y0, y - 6); y1 = Math.max(y1, y + 6);
    }
    const atlas = withAtlas || x0 > x1 ? atlasBounds(this.#scene?.atlas()) : null;
    if (atlas) { x0 = Math.min(x0, atlas.x0); x1 = Math.max(x1, atlas.x1); y0 = Math.min(y0, atlas.y0); y1 = Math.max(y1, atlas.y1); }
    const { width, height } = this.camera;
    const target = x0 > x1 ? { x: 0, y: 0, s: 22 }
      : { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: Math.min((width * 0.8) / (x1 - x0), (height * 0.76) / (y1 - y0), 30) };
    if (animated) this.camera.flyTo(target); else this.camera.jumpTo(target);
    this.invalidate();
  }

  #resize() {
    const { clientWidth: w, clientHeight: h } = this.root;
    if (!w || !h) return;
    this.#dpr = Math.min(2, devicePixelRatio || 1);
    this.camera.width = w; this.camera.height = h;
    for (const ctx of [this.#map, this.#marks]) { ctx.canvas.width = Math.round(w * this.#dpr); ctx.canvas.height = Math.round(h * this.#dpr); }
    this.#fog.canvas.width = Math.ceil((w + 2 * FOG_MARGIN) * FOG_RATIO);
    this.#fog.canvas.height = Math.ceil((h + 2 * FOG_MARGIN) * FOG_RATIO);
    this.invalidate();
  }

  #schedule() { if (!this.#frame) this.#frame = requestAnimationFrame((t) => this.#draw(t)); }

  #draw() {
    this.#frame = 0;
    const now = performance.now();
    const scene = this.#scene;
    if (!scene) return;
    const { camera } = this;
    const flying = camera.step(now);
    if (flying || this.#dirty.camera) this.#dirty = { map: true, fog: true, marks: true };

    const { s } = camera, overview = scene.overview(), look = `${overview} ${scene.parchment()}`;
    if (look !== this.#look) { this.#look = look; this.#dirty = { map: true, fog: true, marks: true }; } // no tile has changed, yet everything looks different
    const weights = levelWeights(s, overview);
    const level = currentLevel(s, overview);
    const old = scene.parchment() && weights.continents > 0; // the continents are an old map, laid over the rest
    const covered = old && weights.continents === 1;
    const showGrid = this.showGrid && !this.root.dataset.sealed;
    const withFog = scene.hasFog();
    let visible = null;
    const seen = () => (visible ??= visibleChunks(camera, scene, showGrid && s > 10));
    let wide = null; // a biome whose centre is off screen may still stick out into view
    const around = () => (wide ??= visibleChunks(camera, scene, false, 6));
    const contours = () => this.#contours.get(scene, camera);

    if (this.#dirty.map || (old && this.#parchment.stale(scene))) this.#drawParchment({ scene, contours, old, alpha: weights.continents });
    if (this.#dirty.map && covered) {
      let count = contours().points;
      if (scene.atlas()) count += atlasPoints(scene.atlas()) + atlasPoints(scene.frontiers());
      this.stats = { level, count, unit: tr('points de côte'), ms: performance.now() - now };
    } else if (this.#dirty.map) {
      const ctx = this.#map;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      const [ox, oy] = camera.toScreen(0, 0);
      const k = s * this.#dpr;
      ctx.setTransform(k, 0, 0, k, ox * this.#dpr, oy * this.#dpr);
      let count = 0, unit = tr('cases');
      if (weights.cells < 1) {
        const c = contours();
        count = c.points; unit = tr('points de côte');
        if (weights.biomes > 0) { count = drawBiomes(ctx, scene, around(), c, { s, alpha: weights.biomes }); unit = tr('biomes'); }
        drawLand(ctx, c, { s });
        drawCoast(ctx, c, { s, alpha: 1 });
        drawBorders(ctx, c, { s, alpha: 1 - weights.cells });
      }
      if (weights.cells > 0) {
        const n = drawCells(ctx, scene, seen(), { s, alpha: weights.cells, showGrid });
        if (level === 0) { count = n; unit = tr('cases'); }
      }
      if (level === 2 && scene.atlas()) count += atlasPoints(scene.atlas()) + atlasPoints(scene.frontiers());
      this.stats = { level, count, unit, ms: performance.now() - now };
    }

    if (covered) this.#fogLayer.reset();
    else if (withFog && (this.#dirty.fog || this.#fogLayer.busy)) {
      this.#fogLayer.draw(this.#fog, {
        camera, scene, visible: s >= FOG_CELL_SCALE ? seen() : [], contours, now,
        ratio: FOG_RATIO, offset: FOG_MARGIN, drift: this.#still.matches ? 0 : now * 0.0025,
      });
    }

    this.#effects = this.#effects.filter((e) => now - e.t0 < e.life);
    if (this.journey && now > this.journey.t0 + (this.journey.cells.length - 1) * this.journey.pace + (this.journey.alert ? ALERT_MS : AFTER_MS)) { this.journey = null; this.#dirty.marks = true; }
    this.#stamping = false;
    if (this.#dirty.marks || this.#effects.length || this.journey) this.#drawMarks({ scene, around, contours, level, weights, old, now });

    this.#dirty = { map: false, fog: false, marks: false };
    if (flying) { this.#dirty.camera = true; this.#schedule(); }
    else if (this.#effects.length || this.#fogLayer.busy || this.journey || this.#stamping) {
      this.#dirty.marks = this.#effects.length > 0 || Boolean(this.journey) || this.#stamping;
      this.#schedule();
    } else if (withFog && !covered && !this.#still.matches && !this.#timer) {
      this.#timer = setTimeout(() => { this.#timer = 0; if (!document.hidden) this.invalidate('fog'); else this.#wait(); }, AMBIENT_MS);
    }
    this.onFrame(this);
  }

  #wait() { document.addEventListener('visibilitychange', () => this.invalidate('fog'), { once: true }); }

  #drawParchment({ scene, contours, old, alpha }) {
    const { canvas } = this.#old;
    canvas.style.display = old ? '' : 'none';
    if (!old) return;
    canvas.style.opacity = alpha;
    this.#font ??= document.fonts?.load(`700 20px ${PARCHMENT_FONT}`).then(() => this.invalidate('marks')); // only fetched for those who use it
    contours();
    clearTimeout(this.#settling);
    const waiting = this.#parchment.show(this.#old, { scene, camera: this.camera, raw: this.#contours.raw, visible: (margin, view) => visibleChunks(view, scene, false, margin), ratio: this.#dpr });
    if (waiting) this.#settling = setTimeout(() => this.invalidate('map'), 120);
  }

  #drawMarks({ scene, around, contours, level, weights, old, now }) {
    const ctx = this.#marks;
    const { camera } = this;
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.clearRect(0, 0, camera.width, camera.height);
    const atlas = scene.atlas();
    if (atlas && !old && weights.continents > 0) drawAtlas(ctx, { atlas, cuts: scene.cuts(), frontiers: scene.frontiers(), camera, contours: contours(), alpha: weights.continents, ratio: this.#dpr });
    if (old) drawFrame(ctx, camera, weights.continents);
    if (this.zones) this.#zoneLayer.draw(ctx, { ...this.zones, scene, camera, visible: around, contours, ratio: this.#dpr });
    if (this.selectedBiome && level < 2) this.#outlineBiome(ctx, this.selectedBiome);
    const unseen = this.focus.vast && level === 0 && !this.focus.names; // a continent or a country, whose name is not written from this close
    if (this.selection && level < 2 && !unseen) this.#outline(ctx, this.selection, '#ffffff', 3);
    // Same colours for what is offered, the token's preview and its ranges: one set of lines at a time.
    const preview = this.brush?.explore ? this.brush : null, resting = !preview && level < 2, traveller = this.#traveller(now);
    if ((preview ?? this.proposal) && !(old && level === 2 && this.dragging)) this.#drawReach(ctx, preview ?? this.proposal, !resting);
    if (resting && !traveller?.going) this.#drawRestingReach(ctx);
    this.#drawWay(ctx, traveller, now);
    if (this.brush && !this.brush.explore) this.#drawBrush(ctx);
    this.#hits = drawMarks(ctx, { scene, camera, parchment: old && level === 2, biomes: () => (this.biomeNames ? scene.biomes(around()) : []), level, weights, dragging: this.dragging ?? traveller, focus: this.focus, layout: this.#layout, keepClear: level < 2 ? this.#trailStart() : [],
      imageOf: (id) => iconImage(scene.iconSrc(id), () => this.invalidate('marks')) });
    this.#drawTally(ctx, traveller);
    for (const e of this.#effects) this.#drawEffect(ctx, e, (now - e.t0) / e.life);
  }

  /** Ranges of the party token, or cells the GM can reveal in one go: amber = exploration, white = terrain only. */
  #drawReach(ctx, { explore, glimpse }, outlined) {
    for (const [cells, tone, line] of [[glimpse, 'rgba(255,255,255,.34)', '#ffffff'], [explore, 'rgba(255,184,77,.42)', '#ffb84d']]) {
      if (!cells.length) continue;
      ctx.beginPath();
      for (const [q, r] of cells) this.#polygon(ctx, ...hexToWorld(q, r), CORNERS, 1, true);
      ctx.fillStyle = tone; ctx.fill();
      if (outlined) this.#outline(ctx, cells, line, 3);
    }
  }

  /** Where the token on its way is now, for drawMarks: { id, x, y, pose, steps, since }; since: ms spent at the end. Null if none is. */
  #traveller(now) {
    const j = this.journey, pawn = j && this.findPawn();
    if (pawn?.id !== j?.id || !pawn) return null;
    const last = j.cells.length - 1, still = this.#still.matches, steps = progressOf(j, now), since = Math.max(0, now - j.t0 - last * j.pace);
    const [x, y] = pointOnWay(j.cells, still ? Math.floor(steps) : steps, j.from, pawn), beat = steps * Math.PI;
    const pose = still ? {} : since && j.alert ? { tilt: Math.exp(-since / 170) * Math.sin(since / 34) * 0.3 } : since ? { squash: Math.exp(-since / 110) * Math.cos(since / 55) * 0.16 }
      : { lift: 2 + Math.abs(Math.sin(beat)) * 5, tilt: Math.sin(beat) * 0.1, alpha: clamp((now - j.t0) / 160, 0, 1) };
    return { id: j.id, x, y, pose, steps, since, going: !since, locked: !since && Boolean(this.root.dataset.sealed) }; // the GM can always take hold of it
  }

  #trailStart() { const pawn = this.findPawn(), from = this.dragging?.id === pawn?.id && this.dragging ? pawn : voyageCells(pawn?.past, pawn?.trail)[0]; return from ? [hexToWorld(...(from.q === undefined ? from[0] : [from.q, from.r]))] : []; }

  /** The way of the party token: the whole voyage, faded, then the move being dragged out, planned or walked. */
  #drawWay(ctx, traveller, now) {
    const pawn = this.findPawn(), { camera } = this;
    if (!pawn) return;
    const before = (ways) => { if (ways.length) drawTrail(ctx, { camera, ways, alpha: REST }); };
    const walked = (ways) => ways.reduce((sum, cells) => sum + cells.length - 1, 0);
    if (this.dragging?.id === pawn.id) {
      const { way, toward, at } = this.dragging;
      if (!way) { // put there, not walking
        before(voyageCells(pawn.past, pawn.trail));
        if (toward !== undefined) drawTrail(ctx, { camera, ways: [[at]], cross: 1 });
        return;
      }
      const target = way.at(-1).join();
      if (target !== this.#target.cell) this.#target = { cell: target, at: now };
      const stamp = this.#still.matches ? 0 : 1 - clamp((now - this.#target.at) / STAMP_MS, 0, 1);
      if (stamp) this.#stamping = true;
      this.#target.stamp = stamp;
      before(voyageCells(pawn.past, pawn.trail));
      if (way.length > 1 || toward !== undefined) drawTrail(ctx, { camera, ways: [way], cross: 1 + 0.45 * stamp });
      return;
    }
    const between = pawn.toward !== undefined ? 1 : 0, plan = this.plan?.id === pawn.id ? this.plan : null;
    if (plan && !traveller?.going) {
      before(voyageCells(pawn.past, pawn.trail));
      drawTrail(ctx, { camera, ways: [plan.cells], inked: plan.waiting ? 0 : plan.stop || undefined, cross: 1 });
      if (plan.stop) drawAlert(ctx, camera.toScreen(...hexToWorld(...plan.cells[plan.stop])), { scale: 0.8 });
      return;
    }
    if (!traveller) {
      before(voyageCells(pawn.past, pawn.trail));
      if (between) drawTrail(ctx, { camera, ways: [[[pawn.q, pawn.r]]], cross: 1 });
      return;
    }
    const { steps, since, going } = traveller;
    const past = voyageCells(pawn.past), goesOn = past.at(-1)?.at(-1).join() === this.journey.cells[0].join(), dry = clamp((since - 900) / 900, 0, 1); // its start needs no ring of its own once it is part of the voyage
    before(past);
    drawTrail(ctx, { camera, ways: [this.journey.cells], count: walked(past), inked: steps, fresh: going && !this.#still.matches, alpha: 1 - (1 - REST) * dry, ring: goesOn ? 1 - dry : 1, cross: going ? 1 : between });
    if (this.journey.stop && !this.root.dataset.sealed) drawAlert(ctx, camera.toScreen(...hexToWorld(...this.journey.cells[this.journey.stop])), { scale: 0.8 });
    if (!going && !this.journey.alert && since < SPLASH_MS && !this.#still.matches) drawSplash(ctx, camera.toScreen(traveller.x, traveller.y), since / SPLASH_MS);
  }
  /** Cells walked, above the token: while it is dragged, and along the way. */
  #drawTally(ctx, traveller) {
    const drag = this.dragging, { camera } = this;
    if (drag?.way?.length > 1) { const [x, y] = camera.toScreen(drag.x, drag.y); drawTally(ctx, camera, x, y - drag.pose.lift, drag.way.length - 1, { bump: this.#target.stamp }); }
    else if (traveller && !drag && this.journey.alert && !traveller.going) {
      const [x, y] = camera.toScreen(traveller.x, traveller.y);
      drawAlert(ctx, [x, y - clamp(camera.s * 0.6, 15, 26) * 2.2], { t: this.#still.matches ? undefined : traveller.since, alpha: 1 - clamp((traveller.since - ALERT_MS + 500) / 500, 0, 1) });
    } else if (traveller && !drag && this.journey.pace) drawTally(ctx, camera, ...camera.toScreen(traveller.x, traveller.y), Math.floor(traveller.steps + 1e-6), { alpha: 1 - clamp((traveller.since - 1800) / 500, 0, 1) });
  }

  /** The same ranges while the token is at rest: thin lines, no fill. Solid = exploration, dashed = terrain only. */
  #drawRestingReach(ctx) {
    const pawn = this.findPawn();
    if (!pawn || this.dragging?.id === pawn.id) return;
    const { s } = this.camera;
    ctx.save();
    ctx.translate(...this.camera.toScreen(...hexToWorld(pawn.q, pawn.r))); ctx.scale(s, s);
    const stroke = (path, color, width) => { ctx.strokeStyle = 'rgba(12,32,46,.3)'; ctx.lineWidth = (width + 1.8) / s; ctx.stroke(path); ctx.strokeStyle = color; ctx.lineWidth = width / s; ctx.stroke(path); };
    if (pawn.glimpse) {
      const dash = s < 14 ? 0.5 : 0.25; // a whole number of dashes per edge: the pattern runs on around the corners
      ctx.setLineDash([dash, dash]); ctx.lineDashOffset = dash / 2;
      stroke(rimOf(pawn.sight + pawn.glimpse), 'rgba(255,255,255,.85)', 1.4);
      ctx.setLineDash([]);
    }
    ctx.lineCap = 'round';
    stroke(rimOf(pawn.sight), 'rgba(255,184,77,.95)', 1.8);
    ctx.restore();
  }

  #drawBrush(ctx) {
    const { biome, cells, color } = this.brush;
    if (biome && this.camera.s < 12) {
      this.#polygon(ctx, ...hexToWorld(...biome), BIOME_CORNERS, 1);
      ctx.fillStyle = color; ctx.globalAlpha = 0.45; ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      return;
    }
    const list = biome ? biomeCells(...biome) : cells;
    ctx.beginPath();
    for (const [q, r] of list) this.#polygon(ctx, ...hexToWorld(q, r), CORNERS, 1, true);
    ctx.fillStyle = color; ctx.globalAlpha = 0.4; ctx.fill(); ctx.globalAlpha = 1;
    this.#outline(ctx, list, '#ffffff', 2);
  }

  /** Biome of the selected cell: same shape as the one drawn at this zoom. */
  #outlineBiome(ctx, center) {
    if (this.camera.s > 4) { this.#outline(ctx, biomeCells(...center), '#ffb84d', this.camera.s < 12 ? 3 : 4); return; }
    this.#polygon(ctx, ...hexToWorld(...center), BIOME_CORNERS, 1);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(12,32,46,.55)'; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = '#ffb84d'; ctx.lineWidth = 3.5; ctx.stroke();
  }

  /** Outer outline of a group of cells. */
  #outline(ctx, list, color, width) {
    const own = new Set(list.map(([q, r]) => `${q},${r}`));
    ctx.beginPath();
    for (const [q, r] of list) {
      const [x, y] = hexToWorld(q, r);
      DIRS.forEach(([dq, dr], d) => {
        if (own.has(`${q + dq},${r + dr}`)) return;
        const a = CORNERS[d], b = CORNERS[(d + 1) % 6];
        ctx.moveTo(...this.camera.toScreen(x + a[0], y + a[1]));
        ctx.lineTo(...this.camera.toScreen(x + b[0], y + b[1]));
      });
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(12,32,46,.55)'; ctx.lineWidth = width + 2.5; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  }

  #polygon(ctx, x, y, corners, size, append = false) {
    if (!append) ctx.beginPath();
    corners.forEach(([cx, cy], i) => ctx[i ? 'lineTo' : 'moveTo'](...this.camera.toScreen(x + cx * size, y + cy * size)));
    ctx.closePath();
  }

  #drawEffect(ctx, e, t) {
    const out = 1 - (1 - t) ** 3;
    if (e.kind === 'ping') {
      const [x, y] = this.camera.toScreen(e.x, e.y);
      for (let i = 0; i < 3; i++) {
        const k = t * 1.6 - i * 0.22;
        if (k <= 0 || k >= 1) continue;
        ctx.beginPath(); ctx.arc(x, y, 8 + k * 60, 0, 7);
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = e.color; ctx.lineWidth = 5 * (1 - k) + 1; ctx.stroke();
      }
      ctx.globalAlpha = Math.min(1, (1 - t) * 3);
      ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fillStyle = e.color; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    } else {
      this.#polygon(ctx, e.x, e.y, e.kind === 'biome' ? BIOME_CORNERS : CORNERS, 1.18 - 0.18 * out);
      ctx.globalAlpha = (1 - out) * 0.75; ctx.fillStyle = e.color; ctx.fill();
      ctx.globalAlpha = 1 - t; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}
