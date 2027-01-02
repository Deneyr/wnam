/**
 * Safe file reading: version, migration, then field-by-field cleaning.
 *
 * To evolve a format: increment its VERSION, add a step to MIGRATIONS,
 * and add a test with an old file. Existing maps stay readable.
 */
import { CHUNK_CELLS, cellToChunk, chunkCenter, chunkKey, parseKey } from './chunks.js';
import { BIOME_SPACING, biomeKey } from './biomes.js';
import { hexDisk, hexDistance } from './hex.js';
import { PLAYER_COLORS, cleanText, isCoord, isId, sanitizeAnnotation } from './annotations.js';
import { CAMPAIGN_FORMAT, CAMPAIGN_VERSION, EMPTY_FOG } from './campaign.js';
import { isPoiType, poiType } from './poi-types.js';
import { isTerrain } from './terrain.js';
import { layerOf, readZones, writeZones, zonesFromBiomes } from './territories.js';
import { MAX_ICONS, isIconSrc } from './custom-icons.js';
import { NO_TOUCH, WORLD_FORMAT, WORLD_VERSION, cleanOverview, tidyBiome } from './world.js';
import { tr } from './i18n.js';

/** MIGRATIONS[format][n] turns a version n file into version n + 1. */
const MIGRATIONS = {
  [WORLD_FORMAT]: {
    1: freeBiomes,
    // Version 3: new terrains, territories and icons. Nothing to convert, but an older page must refuse
    // the file: it would silently erase what it does not know.
    2: (raw) => ({ ...raw, version: 3 }),
    // Version 4: territories belong to cells, no longer to biomes. Converting them takes clean biomes: settled by cleanWorld().
    3: (raw) => ({ ...raw, version: 4, zonesInBiomes: true }),
  },
  [CAMPAIGN_FORMAT]: {
    // Version 2: discovered tokens start as "?". What a party could already see must stay identified,
    // but that takes the world to work out: flagged here, settled on opening by keepKnowledge().
    1: (raw) => ({ ...raw, version: 2, legacy: true }),
    // Version 3: the continent map can be given continent by continent.
    2: (raw) => ({ ...raw, version: 3, atlas: raw.atlas === false ? [] : 'all' }),
    // Version 4: notes attached to a token, places given on the map. Nothing to convert, but an older page must refuse
    // the file: it would take an attached note for an ordinary one, and show it to everyone.
    3: (raw) => ({ ...raw, version: 4 }),
  },
};
const CURRENT = { [WORLD_FORMAT]: WORLD_VERSION, [CAMPAIGN_FORMAT]: CAMPAIGN_VERSION };

export class FileError extends Error {}

const KEY = /^-?\d{1,6},-?\d{1,6}$/;
const entries = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []);
const collect = (value, fn) => {
  const out = {};
  for (const [key, raw] of entries(value)) {
    if (key === '__proto__') continue;
    const clean = fn(raw, key);
    if (clean !== null && clean !== undefined) out[key] = clean;
  }
  return out;
};

export function parseDocument(input) {
  let raw = input;
  if (typeof input === 'string') {
    try { raw = JSON.parse(input); } catch { throw new FileError(tr('Ce fichier est illisible : ce n’est pas du JSON.')); }
  }
  if (!raw || !(raw.format in CURRENT)) throw new FileError(tr('Ce fichier n’est ni un monde ni une campagne WNAM.'));
  if (!Number.isInteger(raw.version) || raw.version < 1) throw new FileError(tr('Version de fichier inconnue.'));
  if (raw.version > CURRENT[raw.format]) {
    throw new FileError(tr('Ce fichier vient d’une version plus récente. Recharge la page pour mettre le site à jour.'));
  }
  for (let v = raw.version; v < CURRENT[raw.format]; v++) raw = MIGRATIONS[raw.format][v](raw);
  return raw.format === WORLD_FORMAT ? cleanWorld(raw) : cleanCampaign(raw);
}

export const isWorld = (doc) => doc.format === WORLD_FORMAT;

/** Date of the last save: decides between two copies of one document. */
const stamp = (raw) => (Number.isFinite(raw.savedAt) ? { savedAt: raw.savedAt } : {});

/**
 * Version 1 → 2: biomes are no longer stored on a grid but placed freely.
 * Each one keeps its exact position. Unnamed sea and shallows become plain retouches,
 * so as not to take up a spot where a biome could go.
 */
function freeBiomes(raw) {
  const biomes = {}, cells = {};
  for (const [key, b] of entries(raw.biomes)) {
    if (!KEY.test(key) || !isTerrain(b?.t)) continue;
    const loose = (b.t === 'o' || b.t === 'h') && !b.n && !b.note;
    const codes = Array.from({ length: CHUNK_CELLS }, (_, i) => {
      const own = isTerrain(b.c?.[i]) ? b.c[i] : null;
      const code = loose ? own ?? b.t : own;
      return !code || (loose && code === 'o') ? '.' : code;
    }).join('');
    if (codes !== NO_TOUCH) cells[key] = codes;
    if (!loose) biomes[biomeKey(...chunkCenter(...parseKey(key)))] = { t: b.t, n: b.n, note: b.note };
  }
  return { ...raw, version: 2, biomes, cells };
}

/** Valid biomes, without overlap: first come, first served. */
function cleanBiomes(raw) {
  const out = {}, taken = new Map();
  for (const [key, b] of entries(raw)) {
    if (!KEY.test(key) || !isTerrain(b?.t)) continue;
    const [q, r] = parseKey(key);
    if (!isCoord(q) || !isCoord(r)) continue;
    const { a, b: c } = cellToChunk(q, r);
    const near = hexDisk(a, c, 2).flatMap(([x, y]) => taken.get(chunkKey(x, y)) ?? []);
    if (near.some(([x, y]) => hexDistance(q - x, r - y) < BIOME_SPACING)) continue;
    const home = chunkKey(a, c);
    taken.set(home, [...(taken.get(home) ?? []), [q, r]]);
    out[biomeKey(q, r)] = tidyBiome({ t: b.t, n: cleanText(b.n, 80), note: cleanText(b.note, 2000) });
  }
  return out;
}

function cleanIcons(raw) {
  const icons = collect(raw, (icon, id) => (icon?.id === id && isId(id) && isIconSrc(icon.src) ? { id, name: cleanText(icon.name, 40), src: icon.src } : null));
  return Object.fromEntries(Object.entries(icons).slice(0, MAX_ICONS));
}

function cleanPois(raw, icons) {
  return collect(raw, (p, id) => (p?.id === id && isId(id) && isCoord(p.q) && isCoord(p.r) && isPoiType(p.type) ? {
    id, q: p.q, r: p.r, type: p.type, name: cleanText(p.name, 80),
    desc: cleanText(p.desc, 2000), note: cleanText(p.note, 2000), secret: p.secret === true,
    ...([1, 2, 3].includes(p.rank) && { rank: p.rank }),
    ...(p.obvious === true && { obvious: true }),
    ...(typeof p.full === 'boolean' && { full: p.full }),
    ...(isId(p.icon) && icons[p.icon] && { icon: p.icon }),
    ...(poiType(p.type).mobile && typeof p.shared === 'boolean' && { shared: p.shared }), // absent: settled on opening by settlePositions()
  } : null));
}

/** A layer of territories: only ids of names that exist and belong to this layer. */
function cleanZones(raw, pois, layer) {
  const valid = (id) => isId(id) && Object.hasOwn(pois, id) && layerOf(pois[id]) === layer;
  return collect(raw, (tile, key) => (KEY.test(key) && Array.isArray(tile?.ids) && /^[0-9a-zA-Z]{37}$/.test(tile.cells)
    ? writeZones(readZones(tile).map((id) => (valid(id) ? id : null))) : null));
}

/** Version 3 → 4: the country or continent of a biome (z), and the continent of a country, become those of each of their cells. */
function zonesOfOldWorld(raw, biomes, cells, pois) {
  const type = (id) => (isId(id) && Object.hasOwn(pois, id) ? pois[id].type : null);
  return zonesFromBiomes({ biomes, cells }, (key) => {
    const id = raw.biomes[key]?.z;
    if (type(id) === 'continent') return [id, null];
    if (type(id) !== 'country') return [null, null];
    const { continent } = raw.pois[id];
    return [type(continent) === 'continent' ? continent : null, id];
  });
}

function cleanWorld(raw) {
  if (!isId(raw.id)) throw new FileError(tr('Ce monde n’a pas d’identifiant valide.'));
  const icons = cleanIcons(raw.icons);
  const pois = cleanPois(raw.pois, icons);
  const biomes = cleanBiomes(raw.biomes);
  const cells = collect(raw.cells, (s, key) => (KEY.test(key) && typeof s === 'string' && s.length === CHUNK_CELLS && s !== NO_TOUCH
    && [...s].every((c) => c === '.' || isTerrain(c)) ? s : null));
  const zones = raw.zonesInBiomes === true ? zonesOfOldWorld(raw, biomes, cells, pois)
    : { continents: cleanZones(raw.continents, pois, 'continents'), countries: cleanZones(raw.countries, pois, 'countries') };
  return {
    format: WORLD_FORMAT, version: WORLD_VERSION, ...stamp(raw), id: raw.id, name: cleanText(raw.name, 80) || tr('Monde sans nom'),
    ...(cleanOverview(raw.overview) && { overview: raw.overview }),
    ...(raw.parchment === true && { parchment: true }),
    ...(cleanText(raw.credit, 1000) && { credit: cleanText(raw.credit, 1000) }), // legal notice that must travel with the file
    biomes, cells, ...zones, pois, icons,
    annotations: collect(raw.annotations, (a, id) => (a?.id === id ? sanitizeAnnotation({ ...a, on: undefined }) : null)), // attached ones belong to a party
  };
}

/** A colour belongs to one player: the first one wins. */
function cleanPlayers(raw) {
  const held = new Set();
  return collect(raw, (p, key) => {
    const name = cleanText(p?.name, 30).trim();
    if (!isId(key) || !name || !PLAYER_COLORS.includes(p.color) || held.has(p.color)) return null;
    held.add(p.color);
    return { name, color: p.color, seen: Number.isFinite(p.seen) ? p.seen : 0 };
  });
}

function cleanCampaign(raw) {
  if (!isId(raw.id) || !isId(raw.worldId)) throw new FileError(tr('Cette campagne n’a pas d’identifiant valide.'));
  return {
    format: CAMPAIGN_FORMAT, version: CAMPAIGN_VERSION, ...stamp(raw), id: raw.id, name: cleanText(raw.name, 80) || tr('Groupe sans nom'),
    worldId: raw.worldId, worldName: cleanText(raw.worldName, 80),
    // Anything unreadable counts as no map at all: better to give it again than to give a secret away.
    atlas: raw.atlas === 'all' ? 'all' : Array.isArray(raw.atlas) ? [...new Set(raw.atlas.filter(isId))] : [],
    frontiers: raw.frontiers === true,
    relief: raw.relief === true,
    fog: collect(raw.fog, (s, key) => (KEY.test(key) && /^[012]{37}$/.test(s) && s !== EMPTY_FOG ? s : null)),
    revealed: collect(raw.revealed, (on, id) => ((typeof on === 'boolean' || on === 'map') && isId(id) ? on : null)),
    known: collect(raw.known, (level, id) => ([0, 1, 2].includes(level) && isId(id) ? level : null)),
    ...(raw.legacy === true && { legacy: true }),
    moved: collect(raw.moved, (at, id) => (isId(id) && isCoord(at?.q) && isCoord(at?.r) ? { q: at.q, r: at.r } : null)),
    players: cleanPlayers(raw.players),
    annotations: collect(raw.annotations, (a, id) => (a?.id === id ? sanitizeAnnotation(a) : null)),
  };
}
