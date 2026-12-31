/**
 * Biomes: identical hexagons of 37 cells, placed anywhere to the nearest cell, without overlapping.
 * In the world file, a biome's key is its centre cell "q,r".
 * Not to be confused with the technical tiles of chunks.js, which divide the plane for storage and drawing.
 */
import { DIRS, hexDisk, hexDistance, hexToWorld } from './hex.js';
import { CHUNK_CELLS, OFFSETS, cellToChunk, chunkCenter, chunkKey, parseKey } from './chunks.js';

export const BIOME_RADIUS = 3;
/** Two biomes do not overlap if their centres are at least this far apart. */
export const BIOME_SPACING = 2 * BIOME_RADIUS + 1;

const SHAPE = hexDisk(0, 0, BIOME_RADIUS);
const TOO_CLOSE = hexDisk(0, 0, BIOME_SPACING - 1);
const AROUND = hexDisk(0, 0, 1);

export const biomeKey = (q, r) => `${q},${r}`;
export const biomeCells = (q, r) => SHAPE.map(([dq, dr]) => [q + dq, r + dr]);

/** Plain hexagon standing for a biome seen from afar: same area as its 37 cells. */
export const BIOME_CORNERS = Array.from({ length: 6 }, (_, i) =>
  [Math.sqrt(37) * Math.sin((i * Math.PI) / 3), -Math.sqrt(37) * Math.cos((i * Math.PI) / 3)]);

/** The biome that contains this cell: { key, q, r, biome }, or null. */
export function findBiome(biomes, q, r) {
  for (const [dq, dr] of SHAPE) {
    const key = biomeKey(q + dq, r + dr);
    if (biomes[key]) return { key, q: q + dq, r: r + dr, biome: biomes[key] };
  }
  return null;
}

export const fits = (biomes, q, r, ignore = null) => TOO_CLOSE.every(([dq, dr]) => {
  const key = biomeKey(q + dq, r + dr);
  return key === ignore || !biomes[key];
});

/** Number of cell edges two biomes share, given the offset between their centres: measures how well they interlock. */
const CONTACT = (() => {
  const shape = new Set(SHAPE.map(([q, r]) => biomeKey(q, r)));
  const out = new Map();
  for (const [dq, dr] of hexDisk(0, 0, BIOME_SPACING)) {
    if (hexDistance(dq, dr) !== BIOME_SPACING) continue;
    let n = 0;
    for (const [q, r] of SHAPE) for (const [x, y] of DIRS) if (shape.has(biomeKey(q + dq + x, r + dr + y))) n++;
    out.set(biomeKey(dq, dr), n);
  }
  return out;
})();

/**
 * Best free spot near a cell, or null if everything is taken.
 * magnet: prefers, within a short distance, the spot that interlocks best with the neighbours.
 */
export function findSpot(biomes, q, r, { magnet = false, ignore = null } = {}) {
  const near = hexDisk(q, r, 2 * BIOME_SPACING).filter(([x, y]) => { const k = biomeKey(x, y); return k !== ignore && biomes[k]; });
  const spots = [];
  for (const [x, y] of hexDisk(q, r, BIOME_SPACING)) {
    let contact = 0;
    const free = near.every(([nq, nr]) => {
      const d = hexDistance(x - nq, y - nr);
      if (d === BIOME_SPACING) contact += CONTACT.get(biomeKey(x - nq, y - nr));
      return d >= BIOME_SPACING;
    });
    if (free) { const [wx, wy] = hexToWorld(x - q, y - r); spots.push({ at: [x, y], away: Math.hypot(wx, wy), contact }); }
  }
  if (!spots.length) return null;
  const closest = Math.min(...spots.map((s) => s.away));
  const cost = (s) => s.away - (magnet && s.away <= closest + 3.5 ? 0.6 * s.contact : 0);
  return spots.reduce((best, s) => (cost(s) < cost(best) ? s : best)).at;
}

/** Technical tiles touched by a biome. */
export function chunksTouching(q, r) {
  const { a, b } = cellToChunk(q, r);
  return AROUND.map(([da, db]) => [a + da, b + db])
    .filter(([x, y]) => { const [cq, cr] = chunkCenter(x, y); return hexDistance(q - cq, r - cr) <= BIOME_RADIUS * 2; })
    .map(([x, y]) => chunkKey(x, y));
}

/** Biomes grouped by the tile of their centre: avoids scanning the world to read one tile. */
export function indexBiomes(biomes) {
  const index = new Map();
  for (const key of Object.keys(biomes)) {
    const [q, r] = parseKey(key);
    const { a, b } = cellToChunk(q, r);
    const home = chunkKey(a, b);
    if (!index.has(home)) index.set(home, []);
    index.get(home).push({ key, q, r, biome: biomes[key] });
  }
  return index;
}

/** Same thing, but looks only where asked: cheaper than indexBiomes() to read a few tiles. */
export function nearIndex(biomes) {
  const known = new Map();
  return {
    get(home) {
      if (!known.has(home)) {
        const [cq, cr] = chunkCenter(...parseKey(home));
        known.set(home, OFFSETS.map(([dq, dr]) => [cq + dq, cr + dr]).filter(([q, r]) => biomes[biomeKey(q, r)])
          .map(([q, r]) => ({ key: biomeKey(q, r), q, r, biome: biomes[biomeKey(q, r)] })));
      }
      return known.get(home);
    },
  };
}

/** Contents of a tile: terrain code and biome key (or null) of each of its cells. */
export function readChunk(world, index, a, b) {
  const code = new Array(CHUNK_CELLS).fill('o');
  const own = new Array(CHUNK_CELLS).fill(null);
  const [cq, cr] = chunkCenter(a, b);
  for (const [da, db] of AROUND) {
    for (const { key, q, r, biome } of index.get(chunkKey(a + da, b + db)) ?? []) {
      const dq = cq - q, dr = cr - r;
      if (hexDistance(dq, dr) > BIOME_RADIUS * 2) continue;
      for (let i = 0; i < CHUNK_CELLS; i++) {
        if (hexDistance(dq + OFFSETS[i][0], dr + OFFSETS[i][1]) <= BIOME_RADIUS) { code[i] = biome.t; own[i] = key; }
      }
    }
  }
  const touched = world.cells[chunkKey(a, b)];
  if (touched) for (let i = 0; i < CHUNK_CELLS; i++) if (touched[i] !== '.') code[i] = touched[i];
  return { code, own };
}

/** Every tile that contains something. */
export function worldChunks(world) {
  const keys = new Set(Object.keys(world.cells));
  for (const key of Object.keys(world.biomes)) for (const c of chunksTouching(...parseKey(key))) keys.add(c);
  return keys;
}
