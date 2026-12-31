/**
 * Continent map handed to the parties: the outline of the land, without any terrain.
 * Deliberately coarse: coves, small lakes and islets are left out, so as to give nothing away.
 *   atlas: { "x,y": [x0, y0, x1, y1, …] } — closed loops, in tenths of a world unit
 *   cuts:  same shape, open lines — where the land goes on into a continent the party knows nothing about: no shore there
 *   relief: { "a,b": terrain } — main terrain of a tile, only if the party was given it. One per tile and never on land left out of the outline
 *   borders: same shape, open lines (an enclave's repeats its first point) — between countries, only if the party was given them
 */
import { CHUNK_CELLS, chunkCenter, parseKey } from './chunks.js';
import { hexToWorld } from './hex.js';
import { indexBiomes, readChunk, worldChunks } from './biomes.js';
import { buildContours, simplifyLine } from './contours.js';
import { GROUND, IS_LAND, SEA_INDEX, TERRAINS, groundOf, terrainIndex } from './terrain.js';
import { readZones } from './territories.js';

const TOLERANCE = 1.6;
const MIN_SIZE = 9;
export const ATLAS_UNIT = 10;
const ALL = new Uint8Array(CHUNK_CELLS).fill(1);
const SEA_CHUNK = { t: new Uint8Array(CHUNK_CELLS).fill(SEA_INDEX), st: ALL, fog: ALL, known: CHUNK_CELLS };

const PLAIN = terrainIndex('p');
const LAKE = TERRAINS.map((t) => Boolean(t.water) && groundOf(t.code) === GROUND.LAND);

const keyOf = (points, at = 0) => `${points[at]},${points[at + 1]}`;
const toUnits = (points) => points.map((v) => Math.round(v * ATLAS_UNIT));

/** given: 'all', or the list of the only continents to draw. countries: ids of those whose borders are drawn, or null for no border at all. */
export function buildAtlas(world, given = 'all', countries = null, withRelief = false) {
  if (given !== 'all' && !given.length) return { atlas: {}, cuts: {}, borders: {}, relief: {} };
  const index = indexBiomes(world.biomes);
  const chunks = new Map([...worldChunks(world)].map((key) => {
    const [a, b] = parseKey(key);
    const t = Uint8Array.from(readChunk(world, index, a, b).code, terrainIndex);
    if (given === 'all') return [key, { a, b, t, st: ALL, fog: ALL, known: CHUNK_CELLS }];
    const zones = readZones(world.continents[key]).map((id, i) => (!IS_LAND[t[i]] ? null : given.includes(id) ? 'given' : 'kept'));
    return [key, { a, b, t, st: Uint8Array.from(zones, (z) => Number(z !== 'kept')), fog: ALL, known: CHUNK_CELLS, zones }];
  }));
  const atlas = {}, cuts = {}, drawn = [];
  for (const line of buildContours(chunks.values(), (key) => chunks.get(key) ?? SEA_CHUNK).land) {
    if (Math.max(line.x1 - line.x0, line.y1 - line.y0) < MIN_SIZE) continue;
    const points = toUnits(simplifyLine(line, TOLERANCE)?.points ?? []);
    if (points.length < 6) continue;
    // A key that is stable as long as the coast does not move: its leftmost point.
    let at = 0;
    for (let i = 2; i < points.length; i += 2) if (points[i] < points[at] || (points[i] === points[at] && points[i + 1] < points[at + 1])) at = i;
    atlas[keyOf(points, at)] = points;
    drawn.push(line);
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
  return { atlas, cuts, borders: countries?.length ? buildBorders(world, chunks, given, new Set(countries), drawn) : {}, relief: withRelief ? buildRelief(chunks, atlas) : {} };
}

/** A tile says one thing: enough for a mountain range, too little for the shape of a biome. Lakes are not mentioned, plains neither: nothing tells them apart. */
function buildRelief(chunks, atlas) {
  const outlines = Object.values(atlas).map((p) => {
    const points = p.map((v) => v / ATLAS_UNIT), xs = points.filter((_, i) => i % 2 === 0), ys = points.filter((_, i) => i % 2);
    return { points, x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  const relief = {};
  for (const [key, { a, b, t, zones }] of chunks) {
    const votes = new Map();
    for (let i = 0; i < CHUNK_CELLS; i++) if (IS_LAND[t[i]] && (!zones || zones[i] === 'given')) votes.set(t[i], (votes.get(t[i]) ?? 0) + 1);
    const [main] = [...votes].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0] ?? [PLAIN];
    if (main !== PLAIN && isInside(...hexToWorld(...chunkCenter(a, b)), outlines)) relief[key] = TERRAINS[main].code;
  }
  return relief;
}

/** drawn: raw outlines kept in the atlas. A border on an islet left out of it would give the islet away. */
function buildBorders(world, chunks, given, countries, drawn) {
  const ready = new Map();
  /** The same tile, its cells belonging to known countries only. Lakes count as land: a gap in the line would point at one left out of the atlas. */
  const read = (key) => {
    const c = chunks.get(key);
    if (!c) return SEA_CHUNK;
    if (!ready.has(key)) {
      const continents = given === 'all' ? null : readZones(world.continents[key]);
      ready.set(key, {
        ...c, t: c.t.map((t) => (LAKE[t] ? PLAIN : t)),
        st: continents ? Uint8Array.from(continents, (id) => Number(given.includes(id))) : ALL,
        zones: readZones(world.countries[key]).map((id) => (countries.has(id) ? id : null)),
      });
    }
    return ready.get(key);
  };
  const tiles = Object.entries(world.countries).filter(([key, { ids }]) => chunks.has(key) && ids.some((id) => countries.has(id))).map(([key]) => read(key));
  const borders = {};
  for (const line of buildContours(tiles, read).borders) {
    if (!crosses(line, drawn)) continue;
    const simple = simplifyLine(line, TOLERANCE) ?? (line.closed ? null : line);
    if (!simple) continue;
    const points = toUnits(simple.points);
    if (line.closed) points.push(points[0], points[1]);
    borders[points.slice(0, 4).join()] = points; // where three countries meet, several lines start from the same point
  }
  return borders;
}

/** Does the line run over the land drawn? The middle of an edge is never on a coast, unlike its ends. */
function crosses({ points: p }, outlines) {
  for (let i = 0; i + 3 < p.length; i += 2) if (isInside((p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2, outlines)) return true;
  return false;
}
function isInside(x, y, outlines) {
  let inside = false;
  for (const { points: p, x1, y0, y1 } of outlines) {
    if (x > x1 || y < y0 || y > y1) continue;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      if ((p[i + 1] > y) !== (p[j + 1] > y) && x < p[i] + ((y - p[i + 1]) * (p[j] - p[i])) / (p[j + 1] - p[i + 1])) inside = !inside;
    }
  }
  return inside;
}
