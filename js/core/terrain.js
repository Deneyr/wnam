/**
 * Terrains. `code` est écrit dans les fichiers : ne jamais le modifier ni le réutiliser.
 * Pour ajouter un terrain : une ligne ici (et, si besoin, un motif dans render/motifs.js).
 * `water` : jamais compté comme terre, ni sur les côtes ni sur les continents. `about` : précision affichée.
 */
export const TERRAINS = [
  { code: 'o', name: 'Mer', color: '#1b7f9c', water: true },
  { code: 'h', name: 'Hauts-fonds', color: '#3fa3b5', water: true },
  { code: 'l', name: 'Lac', color: '#4fb3d9', water: true },
  { code: 'i', name: 'Archipel', color: '#46a9ae', water: true, isles: true, about: 'Un îlot par case, entouré d’eau : on n’y va pas à pied.' },
  { code: 'p', name: 'Plaine', color: '#8cc152' },
  { code: 'f', name: 'Forêt', color: '#3a8f5c' },
  { code: 'j', name: 'Jungle', color: '#1f7a4d' },
  { code: 'm', name: 'Marais', color: '#6f8f72' },
  { code: 'c', name: 'Collines', color: '#b3b757' },
  { code: 't', name: 'Montagne', color: '#8e8a94' },
  { code: 'x', name: 'Pics infranchissables', color: '#5b6478', about: 'Trop haut et trop raide : on ne passe pas.' },
  { code: 'n', name: 'Neige', color: '#e6ecf1' },
  { code: 'd', name: 'Désert', color: '#ecc873' },
  { code: 'a', name: 'Aride', color: '#cf8f5f', about: 'Canyons et terre rocheuse.' },
  { code: 'v', name: 'Volcanique', color: '#a8322d' },
  { code: 'r', name: 'Terres mortes', color: '#6a5468' },
];

export const SEA = 'o';
export const SEA_INDEX = 0;
const INDEX = new Map(TERRAINS.map((t, i) => [t.code, i]));
export const terrainIndex = (code) => INDEX.get(code) ?? SEA_INDEX;
export const isTerrain = (code) => INDEX.has(code);
export const terrainByCode = (code) => TERRAINS[terrainIndex(code)];
export const IS_LAND = TERRAINS.map((t) => !t.water);
export const HAS_ISLES = TERRAINS.map((t) => Boolean(t.isles));
/** Pleine mer : ce qui n'est ni terre, ni lac, ni archipel. */
export const isOpenSea = (index) => TERRAINS[index].code === SEA || TERRAINS[index].code === 'h';
