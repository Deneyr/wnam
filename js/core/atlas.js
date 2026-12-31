/**
 * Continent map handed to the parties: the outline of the land, without any terrain.
 * Deliberately coarse: coves, small lakes and islets are left out, so as to give nothing away.
 *   atlas: { "x,y": [x0, y0, x1, y1, …] } — closed loops, in tenths of a world unit
 *   cuts:  same shape, open lines — where the land goes on into a continent the party knows nothing about: no shore there
 */
import { CHUNK_CELLS, parseKey } from './chunks.js';
import { indexBiomes, readChunk, worldChunks } from './biomes.js';
import { buildContours, simplifyLine } from './contours.js';
import { IS_LAND, SEA_INDEX, terrainIndex } from './terrain.js';
import { readZones } from './territories.js';

const TOLERANCE = 1.6;
const MIN_SIZE = 9;
export const ATLAS_UNIT = 10;
const ALL = new Uint8Array(CHUNK_CELLS).fill(1);
const SEA_CHUNK = { t: new Uint8Array(CHUNK_CELLS).fill(SEA_INDEX), st: ALL, fog: ALL, known: CHUNK_CELLS };

const keyOf = (points, at = 0) => `${points[at]},${points[at + 1]}`;
const toUnits = (points) => points.map((v) => Math.round(v * ATLAS_UNIT));

/** given: 'all', or the list of the only continents to draw */
export function buildAtlas(world, given = 'all') {
  if (given !== 'all' && !given.length) return { atlas: {}, cuts: {} };
  const index = indexBiomes(world.biomes);
  const chunks = new Map([...worldChunks(world)].map((key) => {
    const [a, b] = parseKey(key);
    const t = Uint8Array.from(readChunk(world, index, a, b).code, terrainIndex);
    if (given === 'all') return [key, { a, b, t, st: ALL, fog: ALL, known: CHUNK_CELLS }];
    const zones = readZones(world.continents[key]).map((id, i) => (!IS_LAND[t[i]] ? null : given.includes(id) ? 'given' : 'kept'));
    return [key, { a, b, t, st: Uint8Array.from(zones, (z) => Number(z !== 'kept')), fog: ALL, known: CHUNK_CELLS, zones }];
  }));
  const atlas = {}, cuts = {};
  for (const line of buildContours(chunks.values(), (key) => chunks.get(key) ?? SEA_CHUNK).land) {
    if (Math.max(line.x1 - line.x0, line.y1 - line.y0) < MIN_SIZE) continue;
    const points = toUnits(simplifyLine(line, TOLERANCE)?.points ?? []);
    if (points.length < 6) continue;
    // A key that is stable as long as the coast does not move: its leftmost point.
    let at = 0;
    for (let i = 2; i < points.length; i += 2) if (points[i] < points[at] || (points[i] === points[at] && points[i + 1] < points[at + 1])) at = i;
    atlas[keyOf(points, at)] = points;
  }
  if (given !== 'all') {
    // Read again with all the land known: the borders between given and kept land are the cuts. A narrow neck must not be simplified away.
    const whole = new Map([...chunks].map(([key, c]) => [key, { ...c, st: ALL }]));
    const edges = [...whole.values()].filter((c) => c.zones.includes('given'));
    for (const line of buildContours(edges, (key) => whole.get(key) ?? SEA_CHUNK).borders) {
      const points = toUnits((simplifyLine(line, TOLERANCE) ?? line).points);
      if (line.closed) points.push(points[0], points[1]);
      cuts[keyOf(points)] = points;
    }
  }
  return { atlas, cuts };
}
