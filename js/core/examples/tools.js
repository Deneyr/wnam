/** Tools shared by the example worlds. Everything is computed, nothing is downloaded: an example weighs a few KB of code. */
import { DIRS, hexDisk, hexToWorld, worldToHex } from '../hex.js';
import { FOG, setFog } from '../campaign.js';
import { randomId } from '../ids.js';
import { createPoi, paintCells, terrainAt } from '../world.js';
import { IS_LAND, terrainIndex } from '../terrain.js';
import { tr } from '../i18n.js';

export const hash = (x, y, seed) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
};
const ease = (t) => t * t * (3 - 2 * t);
function noise(x, y, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y), u = ease(x - x0), v = ease(y - y0);
  const top = hash(x0, y0, seed) * (1 - u) + hash(x0 + 1, y0, seed) * u;
  const low = hash(x0, y0 + 1, seed) * (1 - u) + hash(x0 + 1, y0 + 1, seed) * u;
  return top * (1 - v) + low * v;
}
/** Natural noise, from 0 to 1. */
export const fbm = (x, y, seed) =>
  noise(x, y, seed) * 0.55 + noise(x * 2.1, y * 2.1, seed + 1) * 0.28 + noise(x * 4.3, y * 4.3, seed + 2) * 0.17;

/** Applies operations directly: these documents are not open yet, there is nothing to undo. */
export const run = (doc, ops) => { for (const { path: [a, b], value } of ops) { if (value === undefined) delete doc[a][b]; else doc[a][b] = value; } };
export const paint = (world, cells, terrain) => run(world, paintCells(world, cells, terrain));
export const isLand = (world, q, r) => IS_LAND[terrainIndex(terrainAt(world, q, r))];

/** Land cell nearest to a point (in world units): a place never falls into the water. */
export function landNear(world, x, y) {
  const [q, r] = worldToHex(x, y);
  const [ox, oy] = hexToWorld(q, r);
  const far = ([a, b]) => { const [wx, wy] = hexToWorld(a, b); return Math.hypot(wx - ox, wy - oy); };
  return hexDisk(q, r, 9).filter((c) => isLand(world, ...c)).sort((p, s) => far(p) - far(s))[0] ?? [q, r];
}

/**
 * Shares land out between seeds, each cell going to whoever reaches it at the least cost: borders settle by themselves on what is hard to cross.
 * seeds: [[q, r, owner, head start = 0], …] · cost(q, r): price of entering a cell, Infinity if impossible. Returns (q, r) => owner or undefined.
 */
export function spread(seeds, cost) {
  const STEP = 4; // cells wait in lists, one per quarter of a unit of cost: no need to sort them
  const waiting = [], owner = new Map(), prices = new Map();
  const keyOf = (q, r) => (q + 2048) * 4096 + r + 2048;
  const wait = (at, cell) => { (waiting[Math.round(at * STEP)] ??= []).push(cell); };
  for (const [q, r, id, start = 0] of seeds) wait(start, [q, r, id]);
  for (let at = 0; at < waiting.length; at++) for (const [q, r, id] of waiting[at] ?? []) {
    const key = keyOf(q, r);
    if (owner.has(key)) continue;
    owner.set(key, id);
    for (const [dq, dr] of DIRS) {
      const next = keyOf(q + dq, r + dr);
      if (owner.has(next)) continue;
      if (!prices.has(next)) prices.set(next, Math.max(1 / STEP, cost(q + dq, r + dr)));
      if (prices.get(next) < Infinity) wait(at / STEP + prices.get(next), [q + dq, r + dr, id]);
    }
  }
  return (q, r) => owner.get(keyOf(q, r));
}

/** The examples' tables are in French: their texts are translated here, on creation. */
export function addPoi(world, [q, r], type, name, extra = {}) {
  const poi = { ...createPoi(q, r, type), name: tr(name), ...extra };
  for (const key of ['desc', 'note']) if (poi[key]) poi[key] = tr(poi[key]);
  world.pois[poi.id] = poi;
  return poi;
}

export function explore(campaign, path, radius) {
  const lift = (size, state) => { for (const [q, r] of path) run(campaign, setFog(campaign, hexDisk(q, r, size), state)); };
  lift(radius + 2, FOG.GLIMPSED);
  lift(radius, FOG.EXPLORED);
}

export function annotate(doc, [q, r], kind, text, color, extra = {}) {
  const id = randomId();
  doc.annotations[id] = { id, q, r, kind, text: tr(text), color, ...extra, author: tr(extra.author ?? 'Groupe') };
}

/** What the party already knows: { token name: 1 (type) or 2 (everything) } */
export const know = (world, campaign, levels) => {
  const byName = new Map(Object.entries(levels).map(([name, level]) => [tr(name), level]));
  for (const poi of Object.values(world.pois)) if (byName.has(poi.name)) campaign.known[poi.id] = byName.get(poi.name);
};
