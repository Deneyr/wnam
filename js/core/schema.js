/**
 * Lecture sûre des fichiers : version, migration, puis nettoyage champ par champ.
 *
 * Faire évoluer un format : incrémenter la VERSION, ajouter une étape dans MIGRATIONS,
 * et ajouter un test avec un ancien fichier. Les cartes existantes restent lisibles.
 */
import { CHUNK_CELLS, cellToChunk, chunkCenter, chunkKey, parseKey } from './chunks.js';
import { BIOME_SPACING, biomeKey } from './biomes.js';
import { hexDisk, hexDistance } from './hex.js';
import { cleanText, isCoord, isId, sanitizeAnnotation } from './annotations.js';
import { CAMPAIGN_FORMAT, CAMPAIGN_VERSION, EMPTY_FOG } from './campaign.js';
import { isPoiType } from './poi-types.js';
import { isTerrain } from './terrain.js';
import { isContinent, isTerritory } from './territories.js';
import { MAX_ICONS, isIconSrc } from './custom-icons.js';
import { NO_TOUCH, WORLD_FORMAT, WORLD_VERSION, tidyBiome } from './world.js';

/** MIGRATIONS[format][n] transforme un fichier de la version n vers la version n + 1. */
const MIGRATIONS = {
  [WORLD_FORMAT]: {
    1: freeBiomes,
    // Version 3 : nouveaux terrains, territoires et icônes. Rien à convertir, mais une ancienne page doit refuser
    // le fichier : elle effacerait en silence ce qu'elle ne connaît pas.
    2: (raw) => ({ ...raw, version: 3 }),
  },
  [CAMPAIGN_FORMAT]: {
    // Version 2 : les pions découverts sont d'abord des « ? ». Ce qu'un groupe voyait déjà doit rester identifié,
    // mais il faut le monde pour le savoir : marqué ici, réglé à l'ouverture par keepKnowledge().
    1: (raw) => ({ ...raw, version: 2, legacy: true }),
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
    try { raw = JSON.parse(input); } catch { throw new FileError('Ce fichier est illisible : ce n’est pas du JSON.'); }
  }
  if (!raw || !(raw.format in CURRENT)) throw new FileError('Ce fichier n’est ni un monde ni une campagne WNAM.');
  if (!Number.isInteger(raw.version) || raw.version < 1) throw new FileError('Version de fichier inconnue.');
  if (raw.version > CURRENT[raw.format]) {
    throw new FileError('Ce fichier vient d’une version plus récente. Recharge la page pour mettre le site à jour.');
  }
  for (let v = raw.version; v < CURRENT[raw.format]; v++) raw = MIGRATIONS[raw.format][v](raw);
  return raw.format === WORLD_FORMAT ? cleanWorld(raw) : cleanCampaign(raw);
}

export const isWorld = (doc) => doc.format === WORLD_FORMAT;

/** Date du dernier enregistrement : départage deux copies d'un même document. */
const stamp = (raw) => (Number.isFinite(raw.savedAt) ? { savedAt: raw.savedAt } : {});

/**
 * Version 1 → 2 : les biomes ne sont plus rangés sur une grille mais posés librement.
 * Chacun garde exactement sa place. Mer et hauts-fonds sans nom deviennent de simples retouches,
 * pour ne pas occuper une place où poser un biome.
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

/** Biomes valides, sans chevauchement : le premier arrivé garde sa place. */
function cleanBiomes(raw, pois) {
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
    out[biomeKey(q, r)] = tidyBiome({ t: b.t, n: cleanText(b.n, 80), note: cleanText(b.note, 2000), z: isId(b.z) && isTerritory(pois[b.z]) ? b.z : undefined });
  }
  return out;
}

function cleanIcons(raw) {
  const icons = collect(raw, (icon, id) => (icon?.id === id && isId(id) && isIconSrc(icon.src) ? { id, name: cleanText(icon.name, 40), src: icon.src } : null));
  return Object.fromEntries(Object.entries(icons).slice(0, MAX_ICONS));
}

function cleanPois(raw, icons) {
  const pois = collect(raw, (p, id) => (p?.id === id && isId(id) && isCoord(p.q) && isCoord(p.r) && isPoiType(p.type) ? {
    id, q: p.q, r: p.r, type: p.type, name: cleanText(p.name, 80),
    desc: cleanText(p.desc, 2000), note: cleanText(p.note, 2000), secret: p.secret === true,
    ...([1, 2, 3].includes(p.rank) && { rank: p.rank }),
    ...(p.obvious === true && { obvious: true }),
    ...(isId(p.icon) && icons[p.icon] && { icon: p.icon }),
    ...(p.type === 'country' && isId(p.continent) && { continent: p.continent }),
  } : null));
  for (const poi of Object.values(pois)) if (poi.continent && !isContinent(pois[poi.continent])) delete poi.continent;
  return pois;
}

function cleanWorld(raw) {
  if (!isId(raw.id)) throw new FileError('Ce monde n’a pas d’identifiant valide.');
  const icons = cleanIcons(raw.icons);
  const pois = cleanPois(raw.pois, icons);
  return {
    format: WORLD_FORMAT, version: WORLD_VERSION, ...stamp(raw), id: raw.id, name: cleanText(raw.name, 80) || 'Monde sans nom',
    biomes: cleanBiomes(raw.biomes, pois),
    cells: collect(raw.cells, (s, key) => (KEY.test(key) && typeof s === 'string' && s.length === CHUNK_CELLS && s !== NO_TOUCH
      && [...s].every((c) => c === '.' || isTerrain(c)) ? s : null)),
    pois, icons,
    annotations: collect(raw.annotations, (a, id) => (a?.id === id ? sanitizeAnnotation(a) : null)),
  };
}

function cleanCampaign(raw) {
  if (!isId(raw.id) || !isId(raw.worldId)) throw new FileError('Cette campagne n’a pas d’identifiant valide.');
  return {
    format: CAMPAIGN_FORMAT, version: CAMPAIGN_VERSION, ...stamp(raw), id: raw.id, name: cleanText(raw.name, 80) || 'Groupe sans nom',
    worldId: raw.worldId, worldName: cleanText(raw.worldName, 80),
    atlas: raw.atlas !== false,
    fog: collect(raw.fog, (s, key) => (KEY.test(key) && /^[012]{37}$/.test(s) && s !== EMPTY_FOG ? s : null)),
    revealed: collect(raw.revealed, (on, id) => (typeof on === 'boolean' && isId(id) ? on : null)),
    known: collect(raw.known, (level, id) => ([0, 1, 2].includes(level) && isId(id) ? level : null)),
    ...(raw.legacy === true && { legacy: true }),
    moved: collect(raw.moved, (at, id) => (isId(id) && isCoord(at?.q) && isCoord(at?.r) ? { q: at.q, r: at.r } : null)),
    annotations: collect(raw.annotations, (a, id) => (a?.id === id ? sanitizeAnnotation(a) : null)),
  };
}
