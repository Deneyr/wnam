/**
 * Points d'intérêt. `rank` : 1 = visible de très loin, 2 = visible au niveau biome, 3 = cases seulement.
 *  `label` : simple nom écrit sur la carte.
 * `atlas` : connu de tous les groupes qui ont la carte des continents, sauf si le MJ le garde secret.
 * `icon` renvoie à une clé de render/icons.js.
 */
export const POI_TYPES = [
  { id: 'capital', name: 'Capitale', icon: 'crown', rank: 1, tone: '#c8372d' },
  { id: 'city', name: 'Ville', icon: 'castle', rank: 2, tone: '#7a4a21' },
  { id: 'village', name: 'Village', icon: 'house', rank: 3, tone: '#7a4a21' },
  { id: 'port', name: 'Port', icon: 'anchor', rank: 2, tone: '#14607a' },
  { id: 'dungeon', name: 'Donjon', icon: 'skull', rank: 2, tone: '#3a2c4d' },
  { id: 'temple', name: 'Temple', icon: 'landmark', rank: 3, tone: '#8a6a12' },
  { id: 'ruin', name: 'Ruine', icon: 'pickaxe', rank: 3, tone: '#5d5a58' },
  { id: 'camp', name: 'Campement', icon: 'tent', rank: 3, tone: '#4c6b2f' },
  { id: 'water', name: 'Lac, source', icon: 'waves', rank: 3, tone: '#14607a' },
  { id: 'chasm', name: 'Gouffre, sommet', icon: 'mountain', rank: 3, tone: '#5d5a58' },
  { id: 'crossing', name: 'Passage', icon: 'waypoints', rank: 3, tone: '#14607a' },
  { id: 'magic', name: 'Zone magique', icon: 'sparkles', rank: 3, tone: '#6c3fa0' },
  { id: 'npc', name: 'PNJ', icon: 'user', rank: 3, tone: '#2d6a4f', mobile: true },
  { id: 'enemy', name: 'Ennemi', icon: 'swords', rank: 3, tone: '#a3221b', mobile: true },
  { id: 'legend', name: 'Légendaire', icon: 'gem', rank: 3, tone: '#b0480f', mobile: true },
  { id: 'continent', name: 'Continent', icon: 'globe', rank: 1, tone: '#14233a', label: true, atlas: true },
  { id: 'country', name: 'Pays', icon: 'crown', rank: 1, tone: '#14233a', label: true, atlas: true },
  { id: 'region', name: 'Région', icon: 'type', rank: 1, tone: '#14233a', label: true },
];
/** Ce que reçoit un groupe qui n'a pas identifié un pion. N'existent que dans sa vue, jamais dans un fichier. */
const UNKNOWN_PLACE = { id: 'unknown-place', name: 'Lieu inconnu', icon: 'question', rank: 2, tone: '#5d5a58' };
const UNKNOWN_CHARACTER = { id: 'unknown-character', name: 'Personnage inconnu', icon: 'question', rank: 2, tone: '#46566b', mobile: true };
export const unknownType = (type) => (poiType(type).mobile ? UNKNOWN_CHARACTER : UNKNOWN_PLACE).id;
export const isUnknown = (id) => id === UNKNOWN_PLACE.id || id === UNKNOWN_CHARACTER.id;

const FILE_TYPES = new Set(POI_TYPES.map((t) => t.id));
const BY_ID = new Map([...POI_TYPES, UNKNOWN_PLACE, UNKNOWN_CHARACTER].map((t) => [t.id, t]));
export const isPoiType = (id) => FILE_TYPES.has(id);
export const poiType = (id) => BY_ID.get(id) ?? BY_ID.get('village');
/** Visibilité d'un lieu : son réglage propre, sinon celui de son type. */
export const poiRank = (poi) => poi.rank ?? poiType(poi.type).rank;

export const PLACES = POI_TYPES.filter((t) => !t.label && !t.mobile);
export const CHARACTERS = POI_TYPES.filter((t) => t.mobile);
export const LABELS = POI_TYPES.filter((t) => t.label);
