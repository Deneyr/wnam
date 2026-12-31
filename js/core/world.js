/**
 * Fichier « monde » : la source, vue du MJ. Commun à tous les groupes.
 *   biomes      { "q,r": { t: terrain, n?: nom, note?: note MJ, z?: territoire } } — la clé est la case centrale
 *   cells       { "a,b": 37 caractères } — retouches case par case, par tuile (chunks.js) ; '.' = pas de retouche
 *   pois        { id: { id, q, r, type, name, desc, note, secret, rank?, obvious?, icon?, continent? } } — rank remplace la visibilité du type ;
 *               obvious : reconnu au premier regard par tous les groupes ; icon : voir custom-icons.js ; continent : voir territories.js
 *   icons       { id: { id, name, src } } — icônes importées
 *   annotations { id: annotation }  — réservées au MJ, jamais envoyées
 * Terrain d'une case : sa retouche, sinon son biome, sinon la mer.
 * Les fonctions ci-dessous sont pures : elles renvoient des opérations pour store.transact().
 */
import { CHUNK_CELLS, cellToChunk, chunkKey, parseKey } from './chunks.js';
import { biomeCells, biomeKey, findBiome, fits } from './biomes.js';
import { randomId } from './ids.js';
import { SEA } from './terrain.js';
import { isTerritory, unlinkTerritory } from './territories.js';

export const WORLD_FORMAT = 'hexmonde/world';
export const WORLD_VERSION = 3;
export const NO_TOUCH = '.'.repeat(CHUNK_CELLS);

export const createWorld = (name) => ({
  format: WORLD_FORMAT, version: WORLD_VERSION, id: randomId(), name,
  biomes: {}, cells: {}, pois: {}, icons: {}, annotations: {},
});

const touchAt = (world, q, r) => {
  const { a, b, i } = cellToChunk(q, r);
  return world.cells[chunkKey(a, b)]?.[i] ?? '.';
};
export function terrainAt(world, q, r) {
  const touch = touchAt(world, q, r);
  return touch !== '.' ? touch : findBiome(world.biomes, q, r)?.biome.t ?? SEA;
}

/** changes : [[q, r, code ou '.'], …] */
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

/** Pose un biome centré sur (q, r). Les retouches qu'il recouvre disparaissent. Sans effet s'il n'y a pas la place. */
export function placeBiome(world, q, r, terrain) {
  if (!fits(world.biomes, q, r)) return [];
  return [setBiome(biomeKey(q, r), { t: terrain }), ...untouch(world, biomeCells(q, r))];
}
/** Change le terrain d'un biome ; son nom, sa note et ses retouches (la côte, les lacs) restent. */
export const recolorBiome = (world, key, terrain) => [setBiome(key, { ...world.biomes[key], t: terrain })];
export const removeBiome = (world, key) => [setBiome(key, undefined), ...untouch(world, biomeCells(...parseKey(key)))];

/** Déplace un biome avec tout ce qu'il contient : retouches, lieux et annotations du monde. */
export function moveBiome(world, key, q, r) {
  const [q0, r0] = parseKey(key);
  const dq = q - q0, dr = r - r0;
  if ((!dq && !dr) || !fits(world.biomes, q, r, key)) return [];
  const cells = biomeCells(q0, r0);
  const inside = new Set(cells.map(([x, y]) => biomeKey(x, y)));
  const carry = (name) => Object.values(world[name]).filter((x) => inside.has(biomeKey(x.q, x.r)))
    .map((x) => ({ path: [name, x.id], value: { ...x, q: x.q + dq, r: x.r + dr } }));
  // D'abord on vide l'ancienne place, puis on remplit la nouvelle : les deux peuvent se recouvrir.
  const touches = [...cells.map(([x, y]) => [x, y, '.']), ...cells.map(([x, y]) => [x + dq, y + dr, touchAt(world, x, y)])];
  return [setBiome(key, undefined), setBiome(biomeKey(q, r), world.biomes[key]), ...touchCells(world, touches), ...carry('pois'), ...carry('annotations')];
}

export const editBiome = (world, key, patch) => [setBiome(key, tidyBiome({ ...world.biomes[key], ...patch }))];
export const tidyBiome = ({ t, n, note, z }) => ({ t, ...(n && { n }), ...(note && { note }), ...(z && { z }) });

/** Peint des cases. terrain = null rend à chaque case le terrain de son biome. */
export const paintCells = (world, cells, terrain) => touchCells(world, cells.map(([q, r]) => {
  const base = findBiome(world.biomes, q, r)?.biome.t ?? SEA;
  return [q, r, terrain === null || terrain === base ? '.' : terrain];
}));

export const putPoi = (poi) => [{ path: ['pois', poi.id], value: poi }];
export const removePoi = (world, id) => [...(isTerritory(world.pois[id]) ? unlinkTerritory(world, id) : []), { path: ['pois', id], value: undefined }];
/** Change le type d'un pion. Un territoire qui n'en est plus un, ou qui change de rang, est détaché de ce qui le désignait. */
export function retypePoi(world, poi, type) {
  const { continent, ...rest } = poi;
  const next = { ...rest, type };
  const links = isTerritory(poi) && type !== poi.type ? unlinkTerritory(world, poi.id, { biomes: !isTerritory(next) }) : [];
  return [...links, ...putPoi(type === 'country' && continent ? { ...next, continent } : next)];
}
export const createPoi = (q, r, type) => ({ id: randomId(), q, r, type, name: '', desc: '', note: '', secret: false });
export const putAnnotation = (ann) => [{ path: ['annotations', ann.id], value: ann }];
export const removeAnnotation = (id) => [{ path: ['annotations', id], value: undefined }];
