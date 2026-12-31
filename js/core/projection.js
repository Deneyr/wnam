/**
 * Confidentiality boundary: computes what the party is allowed to know.
 * This is the ONLY object sent to the players. Anything not in it stays with the GM.
 *
 * chunks: per tile, { s: 37 characters, o?: 37 base-36 digits, a?: aliases };
 *         s: '.' unknown, lower case = terrain only, UPPER CASE = explored; o[i] = rank of the biome's alias in a, plus one.
 * biomes: { alias: { n?, z? } }, known name and territory. The alias links the known cells of one biome, to draw its outline,
 *         without telling where its centre is or how many cells remain hidden.
 *         z: the smallest territory whose name the party knows. An unknown country is neither named nor hinted at.
 * icons:  { id: image } of the fully identified tokens only.
 * meta.lands: the GM uses territories in this world; says neither which ones nor where.
 */
import { buildAtlas } from './atlas.js';
import { CHUNK_CELLS, cellToChunk, chunkKey, parseKey } from './chunks.js';
import { indexBiomes, readChunk } from './biomes.js';
import { FOG, KNOWN, inSight, knownLevel, placePoi } from './campaign.js';
import { poiType, unknownType } from './poi-types.js';
import { territoryChain } from './territories.js';

export const emptyView = () => ({ meta: { name: '' }, atlas: {}, chunks: {}, biomes: {}, pois: {}, icons: {}, annotations: {} });
const COLLECTIONS = ['atlas', 'chunks', 'biomes', 'pois', 'icons', 'annotations'];

/** @param atlas outline already computed, so as not to rebuild it on every change */
export function projectForPlayers(world, campaign, atlas = null) {
  const view = emptyView();
  view.meta.name = campaign.name;
  if (campaign.atlas) view.atlas = atlas ?? buildAtlas(world);

  if (Object.values(world.biomes).some((b) => b.z)) view.meta.lands = true;
  const knows = (poi) => isPoiVisible(poi, campaign);
  const zones = new Map();
  const knownZone = (z) => {
    if (!zones.has(z)) zones.set(z, territoryChain(world.pois, z).filter(knows).at(-1)?.id ?? null);
    return zones.get(z);
  };

  const index = indexBiomes(world.biomes);
  for (const [key, fog] of Object.entries(campaign.fog)) {
    const { code, own } = readChunk(world, index, ...parseKey(key));
    const aliases = [];
    let cells = '', owners = '';
    for (let i = 0; i < CHUNK_CELLS; i++) {
      const state = Number(fog[i]);
      cells += state === FOG.EXPLORED ? code[i].toUpperCase() : state === FOG.GLIMPSED ? code[i] : '.';
      if (state === FOG.UNKNOWN || !own[i]) { owners += '0'; continue; }
      const alias = aliasOf(world.id, own[i]);
      if (!aliases.includes(alias)) aliases.push(alias);
      owners += aliases.indexOf(alias) + 1;
      const { n: name, z } = world.biomes[own[i]];
      const zone = z ? knownZone(z) : null;
      if (zone) view.biomes[alias] ??= { z: zone };
      if (name && state === FOG.EXPLORED) (view.biomes[alias] ??= {}).n = name;
    }
    view.chunks[key] = aliases.length ? { s: cells, o: owners, a: aliases } : { s: cells };
  }

  for (const source of Object.values(world.pois)) {
    const poi = placePoi(source, campaign);
    if (!isPoiVisible(poi, campaign)) continue;
    const seen = view.pois[poi.id] = describe(poi, knownLevel(poi, campaign));
    const parent = world.pois[poi.continent];
    if (parent && knows(parent)) seen.continent = parent.id;
    if (seen.icon) view.icons[seen.icon] = world.icons[seen.icon].src;
  }

  for (const ann of Object.values(campaign.annotations)) {
    if (!ann.gmOnly) view.annotations[ann.id] = ann;
  }
  return view;
}

/** Assumed name of a biome, stable but impossible to trace back: world.id is never sent. */
function aliasOf(worldId, key) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (const ch of `${worldId}|${key}`) {
    const c = ch.charCodeAt(0);
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `b${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/** What the party knows about a token it sees. No `note`, no `secret`, nothing that would betray a "?": a portrait says as much as a name. */
function describe({ id, q, r, type, name, desc, rank, icon }, level) {
  const seen = { id, q, r, type: level === KNOWN.NOTHING ? unknownType(type) : type, name: '', desc: '', ...(rank && { rank }) };
  return level === KNOWN.ALL ? { ...seen, name, desc, ...(icon && { icon }) } : seen;
}

/** A campaign from before the "?" tokens: what the party had discovered stays identified. Modifies the campaign. */
export function keepKnowledge(world, campaign) {
  for (const poi of Object.values(world.pois)) {
    if (isPoiVisible(poi, { ...campaign, annotations: {} })) campaign.known[poi.id] ??= KNOWN.ALL; // no token: out-of-range ones included
  }
  delete campaign.legacy;
}

export function isPoiVisible(poi, campaign) {
  const choice = campaign.revealed[poi.id]; // the GM's decision for this party overrides everything
  if (choice !== undefined) return choice;
  if (poi.secret) return false;
  if (poiType(poi.type).atlas) return campaign.atlas; // without the map, exploring is not enough to learn the continent's name
  const { q, r } = placePoi(poi, campaign);
  const { a, b, i } = cellToChunk(q, r);
  if (Number(campaign.fog[chunkKey(a, b)]?.[i] ?? 0) !== FOG.EXPLORED) return false;
  // A discovered place stays known; a character is only visible while the party has it in sight.
  return !poiType(poi.type).mobile || inSight(campaign, q, r);
}

/** Minimal difference between two views, or null if nothing changed. */
export function diffViews(before, after) {
  const patch = { set: {}, del: {} };
  let changed = false;
  for (const name of COLLECTIONS) {
    const set = {};
    const del = [];
    for (const [id, value] of Object.entries(after[name])) {
      if (before[name][id] !== value && JSON.stringify(before[name][id]) !== JSON.stringify(value)) set[id] = value;
    }
    for (const id of Object.keys(before[name])) if (!(id in after[name])) del.push(id);
    if (Object.keys(set).length) { patch.set[name] = set; changed = true; }
    if (del.length) { patch.del[name] = del; changed = true; }
  }
  if (JSON.stringify(before.meta) !== JSON.stringify(after.meta)) { patch.meta = after.meta; changed = true; }
  return changed ? patch : null;
}

/** Applies a patch. A modified collection is replaced by a copy. Returns the keys of the tiles to redraw. */
export function applyViewPatch(view, patch) {
  for (const name of COLLECTIONS) {
    if (!patch.set?.[name] && !patch.del?.[name]) continue;
    view[name] = { ...view[name], ...patch.set?.[name] };
    for (const id of patch.del?.[name] ?? []) delete view[name][id];
  }
  if (patch.meta) view.meta = patch.meta;
  const keys = new Set([...Object.keys(patch.set?.chunks ?? {}), ...(patch.del?.chunks ?? [])]);
  // A biome that changes territory moves a border without touching its cells.
  const biomes = new Set([...Object.keys(patch.set?.biomes ?? {}), ...(patch.del?.biomes ?? [])]);
  if (biomes.size) for (const [key, { a }] of Object.entries(view.chunks)) if (a?.some((alias) => biomes.has(alias))) keys.add(key);
  return [...keys];
}
