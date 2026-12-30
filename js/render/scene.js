/**
 * Scène : ce que le rendu sait lire. Le rendu ignore d'où viennent les données
 * (fichier du MJ ou vue reçue par un joueur), donc les deux sont dessinées à l'identique.
 *
 * Un « chunk » = un biome : { a, b, key, t: terrain[37], st: brouillard[37], main, land, known, name }
 */
import { CHUNK_CELLS, OFFSETS, chunkCenter, parseKey } from '../core/chunks.js';
import { indexBiomes, readChunk, worldChunks } from '../core/biomes.js';
import { hexToWorld } from '../core/hex.js';
import { EMPTY_FOG, knownLevel, placePoi } from '../core/campaign.js';
import { isPoiVisible } from '../core/projection.js';
import { IS_LAND, terrainIndex } from '../core/terrain.js';

const ALL_KNOWN = new Uint8Array(CHUNK_CELLS).fill(2);

/** own[i] : identifiant du biome de la case, ou null. loose : terrain dominant des terres hors biome, ou -1. */
function makeChunk(key, t, st, own) {
  const [a, b] = parseKey(key);
  const votes = new Map();
  let land = 0, known = 0;
  for (let i = 0; i < CHUNK_CELLS; i++) {
    if (!st[i]) continue;
    known++;
    if (!IS_LAND[t[i]]) continue;
    land++;
    if (!own[i]) votes.set(t[i], (votes.get(t[i]) ?? 0) + 1);
  }
  return { a, b, key, t, st, own, loose: dominant(votes), land, known };
}
const dominant = (votes) => {
  let main = -1, best = 0;
  for (const [terrain, n] of votes) if (n > best) { best = n; main = terrain; }
  return main;
};

function createScene({ keys, read, pois, annotations, hasFog, biomes, biomeName, reset = () => {}, atlas = () => null }) {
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
    biomeName,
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
      return { x, y, t: terrainIndex(biome.t), name: biome.n, whole: true };
    }),
    biomeName: (id) => getWorld().biomes[id]?.n,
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
