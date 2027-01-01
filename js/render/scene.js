/**
 * Scene: what the renderer knows how to read. The renderer does not know where the data comes from
 * (the GM's file or the view a player received), so both are drawn identically.
 *
 * A "chunk" = a tile: { a, b, key, t: terrain[37], st: fog[37], own: biome[37], continents[37], countries[37], zones[37], land, known… }
 */
import { CHUNK_CELLS, OFFSETS, cellToChunk, chunkCenter, chunkKey, parseKey } from '../core/chunks.js';
import { indexBiomes, readChunk, worldChunks } from '../core/biomes.js';
import { hexToWorld } from '../core/hex.js';
import { EMPTY_FOG, homeOf, knownLevel, placePoi } from '../core/campaign.js';
import { chartOf, isPoiVisible, spansFor } from '../core/projection.js';
import { HAS_ISLES, IS_LAND, isOpenSea, terrainIndex } from '../core/terrain.js';
import { readZones } from '../core/territories.js';
import { cleanOverview } from '../core/world.js';

const NONE = {};
const ALL_KNOWN = new Uint8Array(CHUNK_CELLS).fill(2);

/** own[i]: id of the cell's biome, or null. isles: number of archipelago cells. loose: dominant terrain of the land outside any biome, or -1.
 * zones[i]: the smallest territory of the cell, which the borders follow. source: whatever holds the two layers of territories. */
function makeChunk(key, t, st, own, source) {
  const [a, b] = parseKey(key);
  const votes = new Map();
  let land = 0, known = 0, isles = 0;
  for (let i = 0; i < CHUNK_CELLS; i++) {
    if (!st[i]) continue;
    known++;
    if (!IS_LAND[t[i]]) { if (HAS_ISLES[t[i]]) isles++; continue; }
    land++;
    if (!own[i]) votes.set(t[i], (votes.get(t[i]) ?? 0) + 1);
  }
  const continents = readZones(source?.continents), countries = readZones(source?.countries);
  const zones = source?.continents || source?.countries ? countries.map((id, i) => id ?? continents[i]) : null;
  return { a, b, key, t, st, own, continents, countries, zones, loose: dominant(votes), land, known, isles };
}
const dominant = (votes) => {
  let main = -1, best = 0;
  for (const [terrain, n] of votes) if (n > best) { best = n; main = terrain; }
  return main;
};

/**
 * places(): the tokens by id · poi(id): token or name, undecorated · iconSrc(id): image of an imported icon
 * nowhere(where): what to say where no territory is known ('sea' | 'unknown'); null to say nothing
 */
function createScene({ keys, read, pois, annotations, hasFog, biomes, biomeName, places, iconSrc, nowhere, reset = () => {}, atlas = () => null, cuts = () => NONE, frontiers = () => NONE, relief = () => NONE, overview, parchment }) {
  let cache = new Map();
  const chunk = (key) => {
    let c = cache.get(key);
    if (!c) cache.set(key, (c = read(key)));
    return c;
  };
  return {
    version: 0,
    hasFog,
    chunk,
    /** Version in memory, without reading the source again. */
    peek: (key) => cache.get(key),
    *chunks() { for (const key of keys()) yield chunk(key); },
    keys,
    biomes: (visible) => biomes(visible, chunk),
    biomeName, iconSrc,
    /** Where we are: { names: [continent, country], where? }, or null if there is nothing to say about it. */
    placeAt(q, r) {
      const { a, b, i } = cellToChunk(q, r);
      const c = chunk(chunkKey(a, b));
      if (!c.st[i]) return nowhere('unknown');
      const names = [c.continents[i], c.countries[i]].map((id) => places()[id]).filter(Boolean);
      return names.length ? { names } : nowhere(isOpenSea(c.t[i]) ? 'sea' : 'unknown');
    },
    /** noted: number of notes attached to it. */
    pois() {
      const noted = new Map();
      for (const { on } of annotations()) if (on) noted.set(on, (noted.get(on) ?? 0) + 1);
      return noted.size ? pois().map((p) => (noted.has(p.id) ? { ...p, noted: noted.get(p.id) } : p)) : pois();
    },
    /** Those of the map; the ones attached to a token are read with it. */
    annotations: () => annotations().filter((a) => !a.on),
    notesOn: (id) => annotations().filter((a) => a.on === id),
    /** Outline of the continents, in a party's view, where it is lost in the fog, and the borders it shows. */
    atlas, cuts, frontiers,
    /** Main terrain of the tiles, where the party has not been; empty unless the GM gives it. */
    relief,
    /** Are the continents drawn as an old map? */
    parchment,
    /** Zoom of the switch to the continents chosen by the GM, or undefined. */
    overview,
    /** Without an argument: everything is read again. fogOnly: neither biomes nor terrain have changed. */
    invalidate(changed, fogOnly = false) {
      reset(fogOnly);
      if (changed) for (const key of changed) cache.delete(key);
      else cache = new Map();
      this.version++;
    },
  };
}

/** "God" view. With a campaign, the party's fog is known and can be overlaid. getPawns: tokens of every party, for a view without a campaign. */
export function createGodScene(getWorld, getCampaign, getPawns = () => []) {
  let index = null, keys = null, spans = null;
  const biomeIndex = () => (index ??= indexBiomes(getWorld().biomes));
  return createScene({
    hasFog: () => Boolean(getCampaign()),
    reset(fogOnly) { keys = null; if (!fogOnly) index = spans = null; },
    keys: () => (keys ??= new Set([...worldChunks(getWorld()), ...Object.keys(getCampaign()?.fog ?? {})])),
    read(key) {
      const world = getWorld();
      const { code, own } = readChunk(world, biomeIndex(), ...parseKey(key));
      const chunk = makeChunk(key, Uint8Array.from(code, terrainIndex), ALL_KNOWN, own, { continents: world.continents[key], countries: world.countries[key] });
      const campaign = getCampaign();
      chunk.fog = campaign ? Uint8Array.from(campaign.fog[key] ?? EMPTY_FOG, Number) : ALL_KNOWN;
      return chunk;
    },
    biomes: (visible) => visible.flatMap(({ key }) => biomeIndex().get(key) ?? []).map(({ q, r, biome }) => {
      const [x, y] = hexToWorld(q, r);
      return { x, y, t: terrainIndex(biome.t), name: biome.n, whole: true };
    }),
    biomeName: (id) => getWorld().biomes[id]?.n,
    places: () => getWorld().pois,
    iconSrc: (id) => getWorld().icons[id]?.src,
    overview: () => getWorld().overview,
    parchment: () => Boolean(getWorld().parchment),
    nowhere: () => null, // the GM knows where nothing has been attached
    pois() {
      const campaign = getCampaign();
      if (campaign && spans?.atlas !== campaign.atlas) spans = { atlas: campaign.atlas, map: spansFor(getWorld(), campaign) };
      return Object.values(getWorld().pois)
        .map((source) => {
          const poi = campaign ? placePoi(source, campaign) : source;
          // hidden: the party does not see it. withheld: because the GM holds it back, not because of the fog.
          if (!campaign) return poi.secret ? { ...poi, withheld: true } : poi;
          // home: its position in the world, if the party finds it elsewhere.
          const home = homeOf(source, campaign), seen = home ? { ...poi, home } : poi;
          // known: what the party knows about it, for the GM's "?" badge.
          if (isPoiVisible(poi, campaign, getWorld(), spans.map)) {
            const chart = chartOf(poi, campaign); // the GM sees the place at every zoom; distant: the party, only on the map
            return { ...seen, known: knownLevel(poi, campaign), ...(chart && { chart: 'also', distant: chart === 'only' }) };
          }
          return { ...seen, hidden: true, withheld: poi.secret || campaign.revealed[poi.id] === false };
        });
    },
    annotations: () => [
      ...Object.values(getWorld().annotations).map((a) => ({ ...a, scope: 'world', hidden: true })),
      ...Object.values(getCampaign()?.annotations ?? {}).map((a) => ({ ...a, scope: 'campaign', hidden: a.gmOnly })),
      ...getPawns(),
    ],
  });
}

/** The party's view, built from the projection (the only data a player has). */
export function createPlayerScene(getView) {
  let groups = null;
  /** Known cells gathered by biome. A biome is a whole hexagon only if all its cells are known. */
  const known = (chunk) => (groups ??= (() => {
    const byBiome = new Map();
    for (const key of Object.keys(getView().chunks)) {
      const c = chunk(key);
      const [cx, cy] = hexToWorld(...chunkCenter(c.a, c.b));
      for (let i = 0; i < CHUNK_CELLS; i++) {
        if (!c.own[i]) continue;
        if (!byBiome.has(c.own[i])) byBiome.set(c.own[i], { id: c.own[i], x: 0, y: 0, cells: [], votes: new Map() });
        const g = byBiome.get(c.own[i]);
        const [ox, oy] = hexToWorld(...OFFSETS[i]);
        g.x += cx + ox; g.y += cy + oy;
        g.cells.push([cx + ox, cy + oy, c.t[i]]);
        g.votes.set(c.t[i], (g.votes.get(c.t[i]) ?? 0) + 1);
      }
    }
    return [...byBiome.values()].map(({ id, x, y, cells, votes }) =>
      ({ id, x: x / cells.length, y: y / cells.length, t: dominant(votes), whole: cells.length === CHUNK_CELLS, cells }));
  })());
  return createScene({
    hasFog: () => true,
    reset() { groups = null; },
    keys: () => Object.keys(getView().chunks),
    read(key) {
      const data = getView().chunks[key];
      const t = new Uint8Array(CHUNK_CELLS);
      const st = new Uint8Array(CHUNK_CELLS);
      const own = new Array(CHUNK_CELLS).fill(null);
      if (data) {
        for (let i = 0; i < CHUNK_CELLS; i++) {
          const ch = data.s[i];
          if (!ch || ch === '.') continue;
          const code = ch.toLowerCase();
          t[i] = terrainIndex(code);
          st[i] = ch === code ? 1 : 2;
          own[i] = data.a?.[Number(data.o[i]) - 1] ?? null;
        }
      }
      const chunk = makeChunk(key, t, st, own, data);
      chunk.fog = st;
      return chunk;
    },
    biomes(visible, chunk) {
      const box = bounds(visible);
      return known(chunk).filter((g) => g.x > box.x0 && g.x < box.x1 && g.y > box.y0 && g.y < box.y1)
        .map((g) => ({ ...g, name: getView().biomes[g.id]?.n }));
    },
    biomeName: (id) => getView().biomes[id]?.n,
    places: () => getView().pois,
    iconSrc: (id) => getView().icons[id],
    overview: () => cleanOverview(getView().meta.overview),
    parchment: () => getView().meta.parchment === true,
    relief: () => getView().relief ?? NONE, // absent from a GM still on 1.12
    // Same answer whether there is no country or the party is unaware of it: the difference would be a clue.
    nowhere: (where) => (getView().meta.lands ? { names: [], where } : null),
    atlas: () => getView().atlas,
    cuts: () => getView().cuts,
    frontiers: () => getView().borders ?? NONE, // absent from a GM still on 1.7
    pois: () => Object.values(getView().pois),
    annotations: () => Object.values(getView().annotations).map((a) => ({ ...a, scope: 'campaign' })),
  });
}

function bounds(visible) {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const { x, y } of visible) {
    box.x0 = Math.min(box.x0, x - 7); box.x1 = Math.max(box.x1, x + 7);
    box.y0 = Math.min(box.y0, y - 7); box.y1 = Math.max(box.y1, y + 7);
  }
  return box;
}
