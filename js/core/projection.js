/**
 * Frontière de confidentialité : calcule ce que le groupe a le droit de savoir.
 * C'est le SEUL objet envoyé aux joueurs. Tout ce qui n'y figure pas reste chez le MJ.
 *
 * chunks : par tuile, { s: 37 caractères, o?: 37 chiffres en base 36, a?: alias } ;
 *          s : '.' inconnue, minuscule = terrain seul, MAJUSCULE = explorée ; o[i] = rang de l'alias du biome dans a, plus un.
 * biomes : { alias: { n } }, les noms connus. L'alias relie les cases connues d'un même biome, pour tracer sa limite,
 *          sans dire où est son centre ni combien de cases restent cachées.
 */
import { buildAtlas } from './atlas.js';
import { CHUNK_CELLS, cellToChunk, chunkKey, parseKey } from './chunks.js';
import { indexBiomes, readChunk } from './biomes.js';
import { FOG, KNOWN, inSight, knownLevel, placePoi } from './campaign.js';
import { poiType, unknownType } from './poi-types.js';

export const emptyView = () => ({ meta: { name: '' }, atlas: {}, chunks: {}, biomes: {}, pois: {}, annotations: {} });
const COLLECTIONS = ['atlas', 'chunks', 'biomes', 'pois', 'annotations'];

/** @param atlas silhouette déjà calculée, pour ne pas la refaire à chaque changement */
export function projectForPlayers(world, campaign, atlas = null) {
  const view = emptyView();
  view.meta.name = campaign.name;
  if (campaign.atlas) view.atlas = atlas ?? buildAtlas(world);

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
      const name = world.biomes[own[i]].n;
      if (name && state === FOG.EXPLORED) view.biomes[alias] = { n: name };
    }
    view.chunks[key] = aliases.length ? { s: cells, o: owners, a: aliases } : { s: cells };
  }

  for (const source of Object.values(world.pois)) {
    const poi = placePoi(source, campaign);
    if (!isPoiVisible(poi, campaign)) continue;
    view.pois[poi.id] = describe(poi, knownLevel(poi, campaign));
  }

  for (const ann of Object.values(campaign.annotations)) {
    if (!ann.gmOnly) view.annotations[ann.id] = ann;
  }
  return view;
}

/** Nom d'emprunt d'un biome, stable mais impossible à remonter : world.id n'est jamais envoyé. */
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

/** Ce que le groupe sait d'un pion qu'il voit. Ni `note`, ni `secret`, ni rien qui trahisse un « ? ». */
function describe({ id, q, r, type, name, desc, rank }, level) {
  const seen = { id, q, r, type: level === KNOWN.NOTHING ? unknownType(type) : type, name: '', desc: '', ...(rank && { rank }) };
  return level === KNOWN.ALL ? { ...seen, name, desc } : seen;
}

/** Campagne d'avant les « ? » : ce que le groupe avait découvert reste identifié. Modifie la campagne. */
export function keepKnowledge(world, campaign) {
  for (const poi of Object.values(world.pois)) {
    if (isPoiVisible(poi, { ...campaign, annotations: {} })) campaign.known[poi.id] ??= KNOWN.ALL; // sans pion : hors de portée compris
  }
  delete campaign.legacy;
}

export function isPoiVisible(poi, campaign) {
  const choice = campaign.revealed[poi.id]; // la décision du MJ pour ce groupe l'emporte sur tout
  if (choice !== undefined) return choice;
  if (poi.secret) return false;
  if (poiType(poi.type).atlas) return campaign.atlas; // sans la carte, explorer ne suffit pas à connaître le nom du continent
  const { q, r } = placePoi(poi, campaign);
  const { a, b, i } = cellToChunk(q, r);
  if (Number(campaign.fog[chunkKey(a, b)]?.[i] ?? 0) !== FOG.EXPLORED) return false;
  // Un lieu découvert reste connu ; un personnage ne se voit que tant que le groupe l'a sous les yeux.
  return !poiType(poi.type).mobile || inSight(campaign, q, r);
}

/** Différence minimale entre deux vues, ou null si rien n'a changé. */
export function diffViews(before, after) {
  const patch = { set: {}, del: {} };
  let changed = false;
  for (const name of COLLECTIONS) {
    const set = {};
    const del = [];
    for (const [id, value] of Object.entries(after[name])) {
      if (JSON.stringify(before[name][id]) !== JSON.stringify(value)) set[id] = value;
    }
    for (const id of Object.keys(before[name])) if (!(id in after[name])) del.push(id);
    if (Object.keys(set).length) { patch.set[name] = set; changed = true; }
    if (del.length) { patch.del[name] = del; changed = true; }
  }
  if (before.meta.name !== after.meta.name) { patch.meta = after.meta; changed = true; }
  return changed ? patch : null;
}

/** Applique un patch. Une collection modifiée est remplacée par une copie. Renvoie les clés de tuiles touchées. */
export function applyViewPatch(view, patch) {
  for (const name of COLLECTIONS) {
    if (!patch.set?.[name] && !patch.del?.[name]) continue;
    view[name] = { ...view[name], ...patch.set?.[name] };
    for (const id of patch.del?.[name] ?? []) delete view[name][id];
  }
  if (patch.meta) view.meta = patch.meta;
  return [...Object.keys(patch.set?.chunks ?? {}), ...(patch.del?.chunks ?? [])];
}
