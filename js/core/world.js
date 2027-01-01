/**
 * "World" file: the source, as the GM sees it. Common to all parties.
 *   biomes      { "q,r": { t: terrain, n?: name, note?: GM note } } — the key is the centre cell
 *   cells       { "a,b": 37 characters } — cell-by-cell retouches, per tile (chunks.js); '.' = no retouch
 *   pois        { id: { id, q, r, type, name, desc, note, secret, rank?, obvious?, full?, icon?, shared? } } — rank overrides the type's visibility;
 *               obvious: recognised at first sight by every party; icon: see custom-icons.js
 *               full (places): fills its whole cell or not; absent, as its type does
 *               shared (characters): true, one position for every party; false, each party may have its own (campaign.moved)
 *   continents, countries: territory of each cell, per tile; see territories.js
 *   icons       { id: { id, name, src } } — imported icons
 *   annotations { id: annotation }  — for the GM only, never sent
 *   overview    optional: size of a cell (px) from which the map switches to the continents, chosen by the GM; absent, the usual one
 *   parchment   optional, true: the continents are drawn as an old map, for the players too
 * A cell's terrain: its retouch, otherwise its biome, otherwise the sea.
 * The functions below are pure: they return operations for store.transact().
 */
import { CHUNK_CELLS, cellToChunk, chunkKey, parseKey } from './chunks.js';
import { biomeCells, biomeKey, findBiome, fits } from './biomes.js';
import { randomId } from './ids.js';
import { poiType } from './poi-types.js';
import { SEA } from './terrain.js';
import { LAYERS, layerOf, setZones, unlinkTerritory, zoneAt } from './territories.js';

export const WORLD_FORMAT = 'hexmonde/world';
export const WORLD_VERSION = 4;
export const NO_TOUCH = '.'.repeat(CHUNK_CELLS);
/** Bounds of world.overview, in px per cell. Below: already continents by default. Above: no room left for the biomes before the cells. */
export const OVERVIEW_RANGE = [2.3, 6];
/** The value if it is usable, otherwise undefined: the usual setting. Comes from a file or from the network. */
export const cleanOverview = (value) => (Number.isFinite(value) && value >= OVERVIEW_RANGE[0] && value <= OVERVIEW_RANGE[1] ? value : undefined);

export const createWorld = (name) => ({
  format: WORLD_FORMAT, version: WORLD_VERSION, id: randomId(), name,
  biomes: {}, cells: {}, continents: {}, countries: {}, pois: {}, icons: {}, annotations: {},
});

const touchAt = (world, q, r) => {
  const { a, b, i } = cellToChunk(q, r);
  return world.cells[chunkKey(a, b)]?.[i] ?? '.';
};
export function terrainAt(world, q, r) {
  const touch = touchAt(world, q, r);
  return touch !== '.' ? touch : findBiome(world.biomes, q, r)?.biome.t ?? SEA;
}

/** changes: [[q, r, code or '.'], …] */
function touchCells(world, changes) {
  const chunks = new Map();
  for (const [q, r, code] of changes) {
    const { a, b, i } = cellToChunk(q, r);
    const key = chunkKey(a, b);
    if (!chunks.has(key)) chunks.set(key, [...(world.cells[key] ?? NO_TOUCH)]);
    chunks.get(key)[i] = code;
  }
  return [...chunks].map(([key, codes]) => {
    const value = codes.join('');
    return { path: ['cells', key], value: value === NO_TOUCH ? undefined : value };
  });
}
const untouch = (world, cells) => touchCells(world, cells.map(([q, r]) => [q, r, '.']));
const setBiome = (key, value) => ({ path: ['biomes', key], value });

/** Places a biome centred on (q, r). The retouches it covers disappear. No effect if there is not enough room. */
export function placeBiome(world, q, r, terrain) {
  if (!fits(world.biomes, q, r)) return [];
  return [setBiome(biomeKey(q, r), { t: terrain }), ...untouch(world, biomeCells(q, r))];
}
/** Changes a biome's terrain; its name, its note and its retouches (coast, lakes) stay. */
export const recolorBiome = (world, key, terrain) => [setBiome(key, { ...world.biomes[key], t: terrain })];
export const removeBiome = (world, key) => [setBiome(key, undefined), ...untouch(world, biomeCells(...parseKey(key)))];

/** Moves a biome with everything in it: retouches, territories, places and world annotations. */
export function moveBiome(world, key, q, r) {
  const [q0, r0] = parseKey(key);
  const dq = q - q0, dr = r - r0;
  if ((!dq && !dr) || !fits(world.biomes, q, r, key)) return [];
  const cells = biomeCells(q0, r0);
  const inside = new Set(cells.map(([x, y]) => biomeKey(x, y)));
  const carry = (name) => Object.values(world[name]).filter((x) => inside.has(biomeKey(x.q, x.r)))
    .map((x) => ({ path: [name, x.id], value: { ...x, q: x.q + dq, r: x.r + dr } }));
  // First empty the old spot, then fill the new one: the two may overlap.
  const touches = [...cells.map(([x, y]) => [x, y, '.']), ...cells.map(([x, y]) => [x + dq, y + dr, touchAt(world, x, y)])];
  const zones = LAYERS.flatMap((layer) => {
    const own = cells.map(([x, y]) => [x + dq, y + dr, zoneAt(world, layer, x, y)]).filter(([, , id]) => id);
    return own.length ? setZones(world, layer, [...cells.map(([x, y]) => [x, y, null]), ...own]) : [];
  });
  return [setBiome(key, undefined), setBiome(biomeKey(q, r), world.biomes[key]), ...touchCells(world, touches), ...zones, ...carry('pois'), ...carry('annotations')];
}

export const editBiome = (world, key, patch) => [setBiome(key, tidyBiome({ ...world.biomes[key], ...patch }))];
export const tidyBiome = ({ t, n, note }) => ({ t, ...(n && { n }), ...(note && { note }) });

/** Paints cells. terrain = null gives each cell back the terrain of its biome. */
export const paintCells = (world, cells, terrain) => touchCells(world, cells.map(([q, r]) => {
  const base = findBiome(world.biomes, q, r)?.biome.t ?? SEA;
  return [q, r, terrain === null || terrain === base ? '.' : terrain];
}));

export const putPoi = (poi) => [{ path: ['pois', poi.id], value: poi }];
export const removePoi = (world, id) => [...(layerOf(world.pois[id]) ? unlinkTerritory(world, id) : []), { path: ['pois', id], value: undefined }];
/** Changes a token's type. A country that becomes a continent, or the reverse, takes its cells along; a name that is no longer a territory loses them. */
export function retypePoi(world, poi, type) {
  const next = { ...poi, type };
  const moved = layerOf(poi) && layerOf(next) !== layerOf(poi) ? unlinkTerritory(world, poi.id, layerOf(next)) : [];
  return [...moved, ...putPoi(next)];
}
export const createPoi = (q, r, type) => ({ id: randomId(), q, r, type, name: '', desc: '', note: '', secret: false, ...(poiType(type).mobile && { shared: true }) });
export const putAnnotation = (ann) => [{ path: ['annotations', ann.id], value: ann }];
export const removeAnnotation = (id) => [{ path: ['annotations', id], value: undefined }];
