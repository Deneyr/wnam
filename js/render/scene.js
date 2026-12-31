/**
 * Scène : ce que le rendu sait lire. Le rendu ignore d'où viennent les données
 * (fichier du MJ ou vue reçue par un joueur), donc les deux sont dessinées à l'identique.
 *
 * Un « chunk » = un biome : { a, b, key, t: terrain[37], st: brouillard[37], main, land, known, name }
 */
import { CHUNK_CELLS, OFFSETS, cellToChunk, chunkCenter, chunkKey, parseKey } from '../core/chunks.js';
import { indexBiomes, readChunk, worldChunks } from '../core/biomes.js';
import { hexDisk, hexDistance, hexToWorld } from '../core/hex.js';
import { EMPTY_FOG, knownLevel, placePoi } from '../core/campaign.js';
import { isPoiVisible } from '../core/projection.js';
import { HAS_ISLES, IS_LAND, isOpenSea, terrainIndex } from '../core/terrain.js';
import { territoryChain } from '../core/territories.js';

/** Cases voisines, de la plus proche à la plus lointaine. */
const NEARBY = hexDisk(0, 0, 3).sort((a, b) => hexDistance(...a) - hexDistance(...b));
const ALL_KNOWN = new Uint8Array(CHUNK_CELLS).fill(2);

/** own[i] : identifiant du biome de la case, ou null. isles : nombre de cases d'archipel. loose : terrain dominant des terres hors biome, ou -1. */
function makeChunk(key, t, st, own) {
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
  return { a, b, key, t, st, own, loose: dominant(votes), land, known, isles };
}
const dominant = (votes) => {
  let main = -1, best = 0;
  for (const [terrain, n] of votes) if (n > best) { best = n; main = terrain; }
  return main;
};

/**
 * zoneOf(biome) : territoire d'un biome, ou null · poi(id) : pion ou nom, sans décoration · iconSrc(id) : image d'une icône importée
 * nowhere(where) : que dire là où aucun territoire n'est connu ('sea' | 'unknown') ; null pour ne rien dire
 */
function createScene({ keys, read, pois, annotations, hasFog, biomes, biomeName, zoneOf, places, iconSrc, nowhere, reset = () => {}, atlas = () => null }) {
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
    /** Version en mémoire, sans relire la source. */
    peek: (key) => cache.get(key),
    *chunks() { for (const key of keys()) yield chunk(key); },
    keys,
    biomes: (visible) => biomes(visible, chunk),
    biomeName, zoneOf, iconSrc,
    /** Où l'on se trouve : { names: [continent, pays], where? }, ou null s'il n'y a rien à en dire. */
    placeAt(q, r) {
      const at = (x, y) => { const { a, b, i } = cellToChunk(x, y); const c = chunk(chunkKey(a, b)); return { known: c.st[i] > 0, own: c.own[i], t: c.t[i] }; };
      const here = at(q, r);
      if (!here.known) return nowhere('unknown');
      let zone = zoneOf(here.own);
      if (!here.own && IS_LAND[here.t]) { // côte retouchée hors de tout biome : elle suit le biome connu le plus proche
        const near = NEARBY.map(([dq, dr]) => at(q + dq, r + dr)).find((c) => c.known && c.own);
        zone = near ? zoneOf(near.own) : null;
      }
      const names = territoryChain(places(), zone);
      return names.length ? { names } : nowhere(!here.own && isOpenSea(here.t) ? 'sea' : 'unknown');
    },
    pois,
    annotations,
    /** Silhouette des continents, dans la vue d'un groupe. */
    atlas,
    /** Sans argument : tout est relu. fogOnly : ni les biomes ni les terrains n'ont changé. */
    invalidate(changed, fogOnly = false) {
      reset(fogOnly);
      if (changed) for (const key of changed) cache.delete(key);
      else cache = new Map();
      this.version++;
    },
  };
}

/** Vue « god ». Avec une campagne, le brouillard du groupe est connu et peut être superposé. */
export function createGodScene(getWorld, getCampaign) {
  let index = null, keys = null;
  const biomeIndex = () => (index ??= indexBiomes(getWorld().biomes));
  return createScene({
    hasFog: () => Boolean(getCampaign()),
    reset(fogOnly) { keys = null; if (!fogOnly) index = null; },
    keys: () => (keys ??= new Set([...worldChunks(getWorld()), ...Object.keys(getCampaign()?.fog ?? {})])),
    read(key) {
      const { code, own } = readChunk(getWorld(), biomeIndex(), ...parseKey(key));
      const chunk = makeChunk(key, Uint8Array.from(code, terrainIndex), ALL_KNOWN, own);
      const campaign = getCampaign();
      chunk.fog = campaign ? Uint8Array.from(campaign.fog[key] ?? EMPTY_FOG, Number) : ALL_KNOWN;
      return chunk;
    },
    biomes: (visible) => visible.flatMap(({ key }) => biomeIndex().get(key) ?? []).map(({ q, r, biome }) => {
      const [x, y] = hexToWorld(q, r);
      return { x, y, t: terrainIndex(biome.t), name: biome.n, zone: biome.z, whole: true };
    }),
    biomeName: (id) => getWorld().biomes[id]?.n,
    zoneOf: (id) => getWorld().biomes[id]?.z ?? null,
    places: () => getWorld().pois,
    iconSrc: (id) => getWorld().icons[id]?.src,
    nowhere: () => null, // le MJ sait où il n'a rien rattaché
    pois() {
      const campaign = getCampaign();
      return Object.values(getWorld().pois)
        .map((source) => {
          const poi = campaign ? placePoi(source, campaign) : source;
          // hidden : le groupe ne le voit pas. withheld : parce que le MJ le retient, pas à cause de la brume.
          if (!campaign) return poi.secret ? { ...poi, withheld: true } : poi;
          // known : ce que le groupe en sait, pour la pastille « ? » du MJ.
          if (isPoiVisible(poi, campaign)) return { ...poi, known: knownLevel(poi, campaign) };
          return { ...poi, hidden: true, withheld: poi.secret || campaign.revealed[poi.id] === false };
        });
    },
    annotations: () => [
      ...Object.values(getWorld().annotations).map((a) => ({ ...a, scope: 'world', hidden: true })),
      ...Object.values(getCampaign()?.annotations ?? {}).map((a) => ({ ...a, scope: 'campaign', hidden: a.gmOnly })),
    ],
  });
}

/** Vue du groupe, à partir de la projection (seule donnée dont dispose un joueur). */
export function createPlayerScene(getView) {
  let groups = null;
  /** Cases connues rassemblées par biome. Un biome n'est un hexagone entier que si toutes ses cases sont connues. */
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
      const chunk = makeChunk(key, t, st, own);
      chunk.fog = st;
      return chunk;
    },
    biomes(visible, chunk) {
      const box = bounds(visible);
      return known(chunk).filter((g) => g.x > box.x0 && g.x < box.x1 && g.y > box.y0 && g.y < box.y1)
        .map((g) => ({ ...g, name: getView().biomes[g.id]?.n }));
    },
    biomeName: (id) => getView().biomes[id]?.n,
    zoneOf: (id) => getView().biomes[id]?.z ?? null,
    places: () => getView().pois,
    iconSrc: (id) => getView().icons[id],
    // Même réponse qu'il n'y ait pas de pays ou que le groupe l'ignore : la différence serait un indice.
    nowhere: (where) => (getView().meta.lands ? { names: [], where } : null),
    atlas: () => getView().atlas,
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
