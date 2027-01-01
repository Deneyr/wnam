/**
 * Points of interest. `rank`: 1 = visible from very far, 2 = visible at the biome level, 3 = cells only.
 * `label`: a plain name written on the map.
 * `atlas`: known to every party that has the continent map, unless the GM keeps it secret.
 * `full`: fills its whole cell, unless the place says otherwise (`poi.full`).
 * `icon` refers to a key of render/icons.js.
 */
import { tr } from './i18n.js';

export const POI_TYPES = [
  { id: 'capital', name: tr('Capitale'), icon: 'crown', rank: 1, tone: '#c8372d', full: true },
  { id: 'city', name: tr('Ville'), icon: 'castle', rank: 2, tone: '#7a4a21' },
  { id: 'village', name: tr('Village'), icon: 'house', rank: 3, tone: '#7a4a21' },
  { id: 'port', name: tr('Port'), icon: 'anchor', rank: 2, tone: '#14607a' },
  { id: 'dungeon', name: tr('Donjon'), icon: 'skull', rank: 2, tone: '#3a2c4d' },
  { id: 'temple', name: tr('Temple'), icon: 'landmark', rank: 3, tone: '#8a6a12' },
  { id: 'ruin', name: tr('Ruine'), icon: 'pickaxe', rank: 3, tone: '#5d5a58' },
  { id: 'camp', name: tr('Campement'), icon: 'tent', rank: 3, tone: '#4c6b2f' },
  { id: 'water', name: tr('Lac, source'), icon: 'waves', rank: 3, tone: '#14607a' },
  { id: 'river', name: tr('Rivière'), icon: 'river', rank: 3, tone: '#14607a' },
  { id: 'cave', name: tr('Caverne'), icon: 'cave', rank: 3, tone: '#3a2c4d' },
  { id: 'chasm', name: tr('Gouffre, sommet'), icon: 'mountain', rank: 3, tone: '#5d5a58' },
  { id: 'crossing', name: tr('Passage'), icon: 'waypoints', rank: 3, tone: '#14607a' },
  { id: 'magic', name: tr('Zone magique'), icon: 'sparkles', rank: 3, tone: '#6c3fa0' },
  { id: 'npc', name: tr('PNJ'), icon: 'user', rank: 3, tone: '#2d6a4f', mobile: true },
  { id: 'enemy', name: tr('Ennemi'), icon: 'swords', rank: 3, tone: '#a3221b', mobile: true },
  { id: 'legend', name: tr('Légendaire'), icon: 'gem', rank: 3, tone: '#b0480f', mobile: true },
  { id: 'continent', name: tr('Continent'), icon: 'globe', rank: 1, tone: '#14233a', label: true, atlas: true },
  { id: 'country', name: tr('Pays'), icon: 'crown', rank: 1, tone: '#14233a', label: true, atlas: true },
  { id: 'region', name: tr('Région'), icon: 'type', rank: 1, tone: '#14233a', label: true },
];
/** What a party that has not identified a token receives. They exist only in its view, never in a file. */
const UNKNOWN_PLACE = { id: 'unknown-place', name: tr('Lieu inconnu'), icon: 'question', rank: 2, tone: '#5d5a58' };
const UNKNOWN_CHARACTER = { id: 'unknown-character', name: tr('Personnage inconnu'), icon: 'question', rank: 2, tone: '#46566b', mobile: true };
export const unknownType = (type) => (poiType(type).mobile ? UNKNOWN_CHARACTER : UNKNOWN_PLACE).id;
export const isUnknown = (id) => id === UNKNOWN_PLACE.id || id === UNKNOWN_CHARACTER.id;

const FILE_TYPES = new Set(POI_TYPES.map((t) => t.id));
const BY_ID = new Map([...POI_TYPES, UNKNOWN_PLACE, UNKNOWN_CHARACTER].map((t) => [t.id, t]));
export const isPoiType = (id) => FILE_TYPES.has(id);
export const poiType = (id) => BY_ID.get(id) ?? BY_ID.get('village');
/** A place's visibility: its own setting, otherwise that of its type. */
export const poiRank = (poi) => poi.rank ?? poiType(poi.type).rank;
/** Only places can. Never a "?": its size would hint at what it is. */
export const fillsCell = (poi) => { const type = poiType(poi.type); return !type.mobile && !type.label && !isUnknown(poi.type) && (poi.full ?? type.full ?? false); };

export const PLACES = POI_TYPES.filter((t) => !t.label && !t.mobile);
export const CHARACTERS = POI_TYPES.filter((t) => t.mobile);
export const LABELS = POI_TYPES.filter((t) => t.label);
