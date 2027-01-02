/**
 * Confidentiality boundary: computes what the party is allowed to know.
 * This is the ONLY object sent to the players. Anything not in it stays with the GM.
 *
 * chunks: per tile, { s: 37 characters, o?: 37 base-36 digits, a?: aliases };
 *         s: '.' unknown, lower case = terrain only, UPPER CASE = explored; o[i] = rank of the biome's alias in a, plus one.
 *         continents?, countries?: territories of the known cells whose name the party knows, stored as in the world.
 *         An unknown one is neither named nor hinted at: its cells look like those that have none.
 * biomes: { alias: { n } }, known name. The alias links the known cells of one biome, to draw its outline,
 *         without telling where its centre is or how many cells remain hidden.
 * pois:   chart: a place the GM put on the continent map; 'only' as long as its cell is not explored, then 'also'.
 *         notes: the party knows everything about it, and may attach notes to it.
 * annotations: a note attached to a token (on) only goes with a token that has `notes`, otherwise not even its existence is told.
 * icons:  { id: image } of the fully identified tokens only.
 * atlas, cuts: outlines of the continents whose map the party owns; see atlas.js. Of the others, not even their existence is told:
 *         at most, a cut says that the land goes on.
 * borders: on that map, those of the countries whose name the party knows, if the GM grants them (campaign.frontiers).
 *         Next to an unknown country, the line is the same as next to land that has none.
 * relief: on that map, the main terrain of each tile, explored or not, if the GM grants it (campaign.relief) and draws it (world.parchment).
 * meta.lands: the GM uses territories in this world; says neither which ones nor where.
 * meta.parchment: the continents are drawn as an old map.
 * meta.plan: the way last suggested for the party token, by anyone, while it waits for the GM: { n, id, by, toward, trail }. n changes with each.
 *         Where the GM means to stop the party on that way is never in there.
 * meta.overview: zoom of the switch to the continents, if the GM chose one. Set by hand: it does not follow what is hidden.
 */
import { buildAtlas } from './atlas.js';
import { CHUNK_CELLS, cellToChunk, chunkKey, parseKey } from './chunks.js';
import { indexBiomes, readChunk } from './biomes.js';
import { FOG, KNOWN, hasLand, inSight, knownLevel, placePoi } from './campaign.js';
import { poiType, unknownType } from './poi-types.js';
import { LAYERS, countrySpans, hasZones, readZones, writeZones, zoneAt } from './territories.js';

export const emptyView = () => ({ meta: { name: '' }, atlas: {}, cuts: {}, borders: {}, relief: {}, chunks: {}, biomes: {}, pois: {}, icons: {}, annotations: {} });
const COLLECTIONS = ['atlas', 'cuts', 'borders', 'relief', 'chunks', 'biomes', 'pois', 'icons', 'annotations'];

/**
 * outline (buildAtlas) and spans (countrySpans): already computed, so as not to go through the whole world on every change.
 * annotations: those to send, when the campaign given here still has the party where it set off from. While its token is on the way,
 * the players must not see who is waiting at the other end: the GM may yet stop it.
 * plan: see GmApp.
 */
export function projectForPlayers(world, campaign, { outline = null, spans = null, annotations = campaign.annotations, plan = null } = {}) {
  const view = emptyView();
  view.meta.name = campaign.name;
  spans ??= spansFor(world, campaign);
  Object.assign(view, outline ?? buildAtlas(world, campaign.atlas, borderedCountries(world, campaign, spans), showsRelief(world, campaign)));

  if (hasZones(world)) view.meta.lands = true;
  if (plan && !annotations[plan.id]?.gmOnly) { // field by field: the plan also holds what the GM has in store
    const { n, id, by, after: { toward, trail: { q, r, way } } } = plan;
    view.meta.plan = { n, id, by, toward, trail: { q, r, way } };
  }
  if (world.parchment) view.meta.parchment = true;
  if (world.overview) view.meta.overview = world.overview;
  const named = new Map();
  const isNamed = (id) => {
    if (!named.has(id)) named.set(id, Boolean(world.pois[id]) && isPoiVisible(world.pois[id], campaign, world, spans));
    return named.get(id);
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
      const { n: name } = world.biomes[own[i]];
      if (name && state === FOG.EXPLORED) view.biomes[alias] = { n: name };
    }
    const seen = view.chunks[key] = aliases.length ? { s: cells, o: owners, a: aliases } : { s: cells };
    for (const layer of LAYERS) {
      const tile = world[layer][key];
      const zones = tile && writeZones(readZones(tile).map((id, i) => (id && Number(fog[i]) !== FOG.UNKNOWN && isNamed(id) ? id : null)));
      if (zones) seen[layer] = zones;
    }
  }

  for (const source of Object.values(world.pois)) {
    const poi = seenAt(source, campaign, world, spans);
    if (!poi) continue;
    const seen = view.pois[poi.id] = describe(poi, knownLevel(poi, campaign));
    if (seen.icon) view.icons[seen.icon] = world.icons[seen.icon].src;
  }

  for (const ann of Object.values(annotations)) {
    if (ann.gmOnly) continue;
    if (!ann.on) { view.annotations[ann.id] = ann; continue; }
    const poi = Object.hasOwn(view.pois, ann.on) && view.pois[ann.on];
    if (poi?.notes) view.annotations[ann.id] = { ...ann, q: poi.q, r: poi.r }; // not where it was when the note was written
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
function describe({ id, q, r, type, name, desc, rank, icon, full, chart }, level) {
  const seen = { id, q, r, type: level === KNOWN.NOTHING ? unknownType(type) : type, name: '', desc: '', ...(rank && { rank }), ...(chart && { chart }) };
  return level === KNOWN.ALL ? { ...seen, name, desc, ...(!poiType(type).label && { notes: true }), ...(icon && { icon }), ...(typeof full === 'boolean' && { full }) } : seen;
}

/** A campaign from before the "?" tokens: what the party had discovered stays identified. Modifies the campaign. */
export function keepKnowledge(world, campaign) {
  for (const poi of Object.values(world.pois)) {
    if (isPoiVisible(poi, { ...campaign, annotations: {} }, world)) campaign.known[poi.id] ??= KNOWN.ALL; // no token: out-of-range ones included
  }
  delete campaign.legacy;
}

/** Only a party that has part of the map needs to know where the countries lie. */
export const spansFor = (world, { atlas }) => (atlas === 'all' || !atlas.length ? new Map() : countrySpans(world));

/** Countries whose borders this party's map shows: a list of ids, or null if it shows none. */
export const borderedCountries = (world, campaign, spans) => (!campaign.frontiers || !campaign.atlas.length ? null
  : Object.values(world.pois).filter((poi) => poi.type === 'country' && isPoiVisible(poi, campaign, world, spans)).map((poi) => poi.id));

/** Does this party's map show the relief of places it has not explored? */
export const showsRelief = (world, campaign) => Boolean(world.parchment && campaign.relief);

export const isPoiVisible = (poi, campaign, world, spans) => Boolean(seenAt(poi, campaign, world, spans));
/** For the GM's view: 'only', 'also' or undefined, see `chart` above. */
export const chartOf = (poi, campaign) => (onChart(poi, campaign) ? (isExplored(poi, campaign) ? 'also' : 'only') : undefined);
const onChart = (poi, campaign) => { const type = poiType(poi.type); return campaign.revealed[poi.id] === 'map' && !type.mobile && !type.label; };
const isExplored = ({ q, r }, campaign) => { const { a, b, i } = cellToChunk(q, r); return Number(campaign.fog[chunkKey(a, b)]?.[i] ?? 0) === FOG.EXPLORED; };

/** The token where the party sees it, or null if it does not. spans: see spansFor(). */
function seenAt(source, campaign, world, spans) {
  const poi = placePoi(source, campaign), type = poiType(poi.type);
  const mapped = () => (poi.type === 'continent' ? hasLand(campaign, poi.id) && poi : countryOnMap(poi, campaign, world, spans)) || null;
  if (onChart(poi, campaign)) return { ...poi, chart: chartOf(poi, campaign) };
  const choice = campaign.revealed[poi.id]; // the GM's decision for this party overrides everything
  if (typeof choice === 'boolean') return choice ? (type.atlas && mapped()) || poi : null;
  if (poi.secret) return null;
  if (type.atlas) return mapped(); // without the map, exploring is not enough to learn the continent's name
  if (!isExplored(poi, campaign)) return null;
  // A discovered place stays known; a character is only visible while the party has it in sight.
  return !type.mobile || inSight(campaign, poi.q, poi.r) ? poi : null;
}

/**
 * A country is known through the continents it lies on. Its name must not point at one the party ignores:
 * if that is where the GM wrote it, it is sent in the middle of the part on the map.
 */
function countryOnMap(poi, campaign, world, spans = spansFor(world, campaign)) {
  if (campaign.atlas === 'all') return poi;
  const parts = spans.get(poi.id);
  const known = [...(parts ?? [])].filter(([id]) => id && hasLand(campaign, id)).map(([, part]) => part);
  if (parts && !known.length) return null;
  const under = zoneAt(world, 'continents', poi.q, poi.r);
  if (under && hasLand(campaign, under)) return poi;
  if (!known.length) return null;
  const [q, r] = known.reduce((best, part) => (part.count > best.count ? part : best)).at;
  return { ...poi, q, r };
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
  return [...Object.keys(patch.set?.chunks ?? {}), ...(patch.del?.chunks ?? [])];
}
