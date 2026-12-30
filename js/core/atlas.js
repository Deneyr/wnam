/**
 * Carte des continents remise aux groupes : la silhouette des terres, sans aucun terrain.
 * Volontairement grossière : criques, petits lacs et îlots n'y figurent pas, pour ne rien trahir.
 *   { "x,y": [x0, y0, x1, y1, …] } — boucles fermées, en dixièmes d'unité monde
 */
import { CHUNK_CELLS, parseKey } from './chunks.js';
import { indexBiomes, readChunk, worldChunks } from './biomes.js';
import { buildContours, simplifyLine } from './contours.js';
import { SEA_INDEX, terrainIndex } from './terrain.js';

const TOLERANCE = 1.6;
const MIN_SIZE = 9;
export const ATLAS_UNIT = 10;
const ALL = new Uint8Array(CHUNK_CELLS).fill(1);
const SEA_CHUNK = { t: new Uint8Array(CHUNK_CELLS).fill(SEA_INDEX), st: ALL, fog: ALL, known: CHUNK_CELLS };

export function buildAtlas(world) {
  const index = indexBiomes(world.biomes);
  const chunks = new Map([...worldChunks(world)].map((key) => {
    const [a, b] = parseKey(key);
    return [key, { a, b, t: Uint8Array.from(readChunk(world, index, a, b).code, terrainIndex), st: ALL, fog: ALL, known: CHUNK_CELLS }];
  }));
  const atlas = {};
  for (const line of buildContours(chunks.values(), (key) => chunks.get(key) ?? SEA_CHUNK).land) {
    if (Math.max(line.x1 - line.x0, line.y1 - line.y0) < MIN_SIZE) continue;
    const points = simplifyLine(line, TOLERANCE)?.points.map((v) => Math.round(v * ATLAS_UNIT));
    if (!points || points.length < 6) continue;
    // Clé stable tant que la côte ne bouge pas : son point le plus à gauche.
    let at = 0;
    for (let i = 2; i < points.length; i += 2) if (points[i] < points[at] || (points[i] === points[at] && points[i + 1] < points[at + 1])) at = i;
    atlas[`${points[at]},${points[at + 1]}`] = points;
  }
  return atlas;
}
