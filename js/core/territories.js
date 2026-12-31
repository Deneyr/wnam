/**
 * Territories: the continent and the country of each cell, in two independent layers of the world.
 *   continents  { "a,b": { ids: [poi id, …], cells: 37 characters } } — per tile (chunks.js)
 *   countries   same shape
 * cells[i] is the rank of the cell's territory in ids, plus one; '0' = none. A country may therefore span two continents,
 * or lie outside any. Open sea carries no territory; a lake does, otherwise it would leave a hole.
 */
import { chunksTouching, indexBiomes, nearIndex, readChunk, worldChunks } from './biomes.js';
import { CHUNK_CELLS, NEIGHBORS, cellToChunk, chunkCell, chunkKey, parseKey } from './chunks.js';
import { hexDisk, hexDistance } from './hex.js';
import { poiType } from './poi-types.js';
import { GROUND, IS_LAND, groundOf, terrainIndex } from './terrain.js';

export const LAYERS = ['continents', 'countries'];
export const isTerritory = (poi) => Boolean(poi && poiType(poi.type).atlas);
/** Layer a territory is painted in, or null if this token is not a territory. */
export const layerOf = (poi) => (!isTerritory(poi) ? null : poi.type === 'continent' ? 'continents' : 'countries');

const byName = (a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);
/** All the territories of a world: { continents: [poi, …], countries: [poi, …] } */
export const listTerritories = (world) => Object.fromEntries(LAYERS.map((layer) =>
  [layer, Object.values(world.pois).filter((p) => layerOf(p) === layer).sort(byName)]));

/** Colours of the Territory tool, assigned in list order so that two neighbours can be told apart. */
const TONES = ['#d8432f', '#2276b8', '#e0a81e', '#7c4bb0', '#1f8a70', '#c4579a', '#5a6fd0', '#a8641e', '#3aa0b8', '#7d8a1f'];
export function territoryTones(world) {
  const { continents, countries } = listTerritories(world);
  return new Map([...continents, ...countries].map((poi, i) => [poi.id, TONES[i % TONES.length]]));
}

// ——— Storage ———
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const NO_ZONES = Object.freeze(new Array(CHUNK_CELLS).fill(null));

/** A stored tile → 37 ids or null. */
export const readZones = (tile) => (tile ? Array.from(tile.cells, (c) => tile.ids[DIGITS.indexOf(c) - 1] ?? null) : NO_ZONES);
/** 37 ids or null → a stored tile, always written the same way; undefined if there is nothing in it. */
export function writeZones(zones) {
  const ids = [];
  const cells = Array.from(zones, (id) => {
    if (!id) return DIGITS[0];
    if (!ids.includes(id)) ids.push(id);
    return DIGITS[ids.indexOf(id) + 1];
  }).join('');
  return ids.length ? { ids, cells } : undefined;
}
const putZones = (layer, key, zones) => ({ path: [layer, key], value: writeZones(zones) });

/** Territory of a cell in a layer: an id, or null. */
export function zoneAt(world, layer, q, r) {
  const { a, b, i } = cellToChunk(q, r);
  return readZones(world[layer][chunkKey(a, b)])[i];
}
/** changes: [[q, r, id or null], …] */
export function setZones(world, layer, changes) {
  const tiles = new Map();
  for (const [q, r, id] of changes) {
    const { a, b, i } = cellToChunk(q, r);
    const key = chunkKey(a, b);
    if (!tiles.has(key)) tiles.set(key, [...readZones(world[layer][key])]);
    tiles.get(key)[i] = id;
  }
  return [...tiles].map(([key, zones]) => putZones(layer, key, zones));
}

// ——— Walking over the land ———
/** Reads tiles on demand: { key, a, b, ground, continents, countries }, the last three as arrays of 37 cells. */
function landMap(world, index) {
  const tiles = new Map();
  const at = (a, b) => {
    const key = chunkKey(a, b);
    let tile = tiles.get(key);
    if (!tile) {
      const [continents, countries] = LAYERS.map((layer) => [...readZones(world[layer][key])]);
      tiles.set(key, (tile = { key, a, b, ground: readChunk(world, index, a, b).code.map(groundOf), continents, countries, near: [] }));
    }
    return tile;
  };
  const next = (tile, i, d) => {
    const { da, db, j } = NEIGHBORS[i * 6 + d];
    return [!da && !db ? tile : (tile.near[da * 3 + db + 4] ??= at(tile.a + da, tile.b + db)), j];
  };
  return { at, next };
}

/** Connected cells accepted from a starting one: Map tile → Set of cells. onEdge: called with each neighbour that was refused. */
function flood(map, start, accept, onEdge = () => {}) {
  const found = new Map();
  const add = (tile, i) => { if (!found.has(tile)) found.set(tile, new Set()); found.get(tile).add(i); };
  const stack = [start];
  add(...start);
  while (stack.length) {
    const [tile, i] = stack.pop();
    for (let d = 0; d < 6; d++) {
      const [t, j] = map.next(tile, i, d);
      if (found.get(t)?.has(j)) continue;
      if (accept(t, j)) { add(t, j); stack.push([t, j]); } else onEdge(t, j);
    }
  }
  return found;
}

// ——— Editing ———
/** Paints cells in a layer. id = null: erases. The open sea is left out. */
export function paintTerritory(world, layer, cells, id) {
  const map = landMap(world, nearIndex(world.biomes));
  return setZones(world, layer, cells.filter(([q, r]) => {
    const { a, b, i } = cellToChunk(q, r);
    return map.at(a, b).ground[i] !== GROUND.SEA;
  }).map(([q, r]) => [q, r, id]));
}

/**
 * Fills, from a cell, everything connected that has the same territory as it. Stopped by the sea, the shallows, the archipelagos
 * and the impassable peaks; lakes and rivers let it through. A country also stops where the continent changes.
 * A range of peaks bordered by nothing but this territory joins it: otherwise it would leave a hole.
 * Returns null at sea, where there is nothing to fill.
 */
export function fillTerritory(world, layer, q, r, id) {
  const map = landMap(world, indexBiomes(world.biomes));
  const { a, b, i } = cellToChunk(q, r);
  const tile = map.at(a, b);
  const ground = tile.ground[i], from = tile[layer][i], continent = tile.continents[i];
  if (ground === GROUND.SEA) return null;
  if (from === id) return [];
  const peaks = [];
  const found = flood(map, [tile, i],
    (t, j) => t.ground[j] === ground && t[layer][j] === from && (layer === 'continents' || t.continents[j] === continent),
    (t, j) => { if (ground === GROUND.LAND && t.ground[j] === GROUND.PEAKS) peaks.push([t, j]); });

  const edits = new Map([...found].map(([t, cells]) => [t, new Set(cells)]));
  const checked = new Map();
  for (const [t, j] of peaks) {
    if (checked.get(t)?.has(j)) continue;
    let enclosed = true;
    const range = flood(map, [t, j], (u, k) => u.ground[k] === GROUND.PEAKS,
      (u, k) => { if (u.ground[k] === GROUND.LAND && !found.get(u)?.has(k) && u[layer][k] !== id) enclosed = false; });
    for (const [u, cells] of range) {
      if (!checked.has(u)) checked.set(u, new Set());
      for (const k of cells) {
        checked.get(u).add(k);
        if (!enclosed || (u[layer][k] && u[layer][k] !== from)) continue; // given to another territory on purpose
        if (!edits.has(u)) edits.set(u, new Set());
        edits.get(u).add(k);
      }
    }
  }
  return [...edits].map(([t, cells]) => putZones(layer, t.key, t[layer].map((zone, k) => (cells.has(k) ? id : zone))));
}

/**
 * What an edit of the terrain entails for the territories, as extra operations for the same transaction.
 * Cells that become sea lose theirs. Land that rises against a single continent joins it, and against a single country too;
 * between two, it stays to be assigned. An archipelago never joins by itself.
 */
export function followTerrain(world, ops) {
  const keys = new Set(ops.flatMap(({ path: [name, id] }) => (name === 'biomes' ? chunksTouching(...parseKey(id)) : name === 'cells' ? [id] : [])));
  if (!keys.size) return [];
  const after = { ...world };
  for (const { path: [name, id], value } of ops) {
    if (id === undefined) continue;
    if (after[name] === world[name]) after[name] = { ...world[name] };
    if (value === undefined) delete after[name][id]; else after[name][id] = value;
  }
  if (!hasZones(after)) return [];

  const old = landMap(world, nearIndex(world.biomes)), map = landMap(after, nearIndex(after.biomes));
  const changed = new Map(LAYERS.map((layer) => [layer, new Set()]));
  const put = (layer, tile, i, id) => { tile[layer][i] = id; changed.get(layer).add(tile); };
  const fresh = new Map();
  for (const key of keys) {
    const [a, b] = parseKey(key);
    const was = old.at(a, b).ground, tile = map.at(a, b);
    for (let i = 0; i < CHUNK_CELLS; i++) {
      const ground = tile.ground[i];
      if (ground === GROUND.SEA) { for (const layer of LAYERS) if (tile[layer][i]) put(layer, tile, i, null); continue; }
      if (was[i] !== GROUND.SEA || ground === GROUND.ISLES) continue;
      if (!fresh.has(tile)) fresh.set(tile, new Set());
      fresh.get(tile).add(i);
    }
  }
  const isFresh = (t, j) => Boolean(fresh.get(t)?.has(j));
  for (const layer of LAYERS) {
    const done = new Map();
    for (const [tile, cells] of fresh) for (const i of cells) {
      if (tile[layer][i] || done.get(tile)?.has(i)) continue;
      const ground = tile.ground[i], around = new Set();
      const group = flood(map, [tile, i], (t, j) => isFresh(t, j) && !t[layer][j] && t.ground[j] === ground, (t, j) => {
        // Peaks cut: what lies behind them says nothing about this land.
        const touches = t.ground[j] === GROUND.LAND || (ground === GROUND.PEAKS && t.ground[j] === GROUND.PEAKS);
        if (touches && (t[layer][j] || !isFresh(t, j))) around.add(t[layer][j]);
      });
      if (layer === 'continents') around.delete(null); // land not yet assigned does not count as a second continent
      const [id] = around;
      for (const [t, found] of group) {
        if (!done.has(t)) done.set(t, new Set());
        for (const j of found) { done.get(t).add(j); if (around.size === 1 && id) put(layer, t, j, id); }
      }
    }
  }
  return LAYERS.flatMap((layer) => [...changed.get(layer)].map((tile) => putZones(layer, tile.key, tile[layer])));
}
export const hasZones = (world) => LAYERS.some((layer) => { for (const _ in world[layer]) return true; return false; });

/** Forgets a territory that disappears. to: layer where its cells go if it changes nature, wherever that layer is still empty. */
export function unlinkTerritory(world, id, to = null) {
  return LAYERS.flatMap((layer) => Object.entries(world[layer]).filter(([, tile]) => tile.ids.includes(id)).flatMap(([key, tile]) => {
    const zones = readZones(tile);
    const out = [putZones(layer, key, zones.map((zone) => (zone === id ? null : zone)))];
    if (to && to !== layer) out.push(putZones(to, key, readZones(world[to][key]).map((zone, i) => zone ?? (zones[i] === id ? id : null))));
    return out;
  }));
}

/** Land that no continent claims: { count, at }, at being one of its cells. Lakes are not counted. */
export function strayLand(world) {
  const index = indexBiomes(world.biomes);
  let count = 0, at = null;
  for (const key of worldChunks(world)) {
    const [a, b] = parseKey(key);
    const zones = readZones(world.continents[key]);
    if (!zones.includes(null)) continue;
    readChunk(world, index, a, b).code.forEach((code, i) => {
      if (zones[i] || !IS_LAND[terrainIndex(code)]) return;
      count++;
      at ??= chunkCell(a, b, i);
    });
  }
  return { count, at };
}

/** Where each country lies: Map country → Map continent (or null) → { count, at }, at being the cell nearest to the middle. */
export function countrySpans(world) {
  const spans = new Map();
  for (const [key, tile] of Object.entries(world.countries)) {
    const [a, b] = parseKey(key), continents = readZones(world.continents[key]);
    readZones(tile).forEach((id, i) => {
      if (!id) return;
      if (!spans.has(id)) spans.set(id, new Map());
      const parts = spans.get(id);
      if (!parts.has(continents[i])) parts.set(continents[i], []);
      parts.get(continents[i]).push(chunkCell(a, b, i));
    });
  }
  for (const parts of spans.values()) for (const [continent, cells] of parts) {
    const mean = [0, 1].map((k) => cells.reduce((sum, c) => sum + c[k], 0) / cells.length);
    const off = ([q, r]) => hexDistance(q - mean[0], r - mean[1]);
    parts.set(continent, { count: cells.length, at: cells.reduce((best, c) => (off(c) < off(best) ? c : best)) });
  }
  return spans;
}

/** Gives every cell that can carry one its territories. pick(q, r, biome key or null) => [continent id or null, country id or null] */
export function assignLand(world, pick) {
  const out = { continents: {}, countries: {} };
  const index = indexBiomes(world.biomes);
  for (const key of worldChunks(world)) {
    const [a, b] = parseKey(key);
    const { code, own } = readChunk(world, index, a, b);
    const zones = code.map((c, i) => (groundOf(c) === GROUND.SEA ? [null, null] : pick(...chunkCell(a, b, i), own[i])));
    LAYERS.forEach((layer, n) => { const tile = writeZones(zones.map((z) => z[n])); if (tile) out[layer][key] = tile; });
  }
  return out;
}

const NEARBY = hexDisk(0, 0, 6).sort((a, b) => hexDistance(...a) - hexDistance(...b));
/** Up to version 3, territories belonged to biomes. Land outside any biome followed the nearest one, three cells away at most. */
export const zonesFromBiomes = (world, zonesOf) => assignLand(world, (q, r, own) => {
  const key = own ?? NEARBY.map(([dq, dr]) => `${q + dq},${r + dr}`).find((k) => world.biomes[k]);
  return key ? zonesOf(key) : [null, null];
});
