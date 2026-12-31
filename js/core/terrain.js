/**
 * Terrains. `code` is written in the files: never change or reuse it.
 * To add a terrain: one line here (and, if needed, a motif in render/motifs.js).
 * `water`: never counted as land, neither on coasts nor on continents. `wall`: cannot be crossed.
 * `about`: extra detail shown to the user.
 */
import { tr } from './i18n.js';

export const TERRAINS = [
  { code: 'o', name: tr('Mer'), color: '#1b7f9c', water: true },
  { code: 'h', name: tr('Hauts-fonds'), color: '#3fa3b5', water: true },
  { code: 'l', name: tr('Lac'), color: '#4fb3d9', water: true },
  { code: 'i', name: tr('Archipel'), color: '#46a9ae', water: true, isles: true, about: tr('Un îlot par case, entouré d’eau : on n’y va pas à pied.') },
  { code: 'p', name: tr('Plaine'), color: '#8cc152' },
  { code: 'f', name: tr('Forêt'), color: '#3a8f5c' },
  { code: 'j', name: tr('Jungle'), color: '#1f7a4d' },
  { code: 'm', name: tr('Marais'), color: '#6f8f72' },
  { code: 'c', name: tr('Collines'), color: '#b3b757' },
  { code: 't', name: tr('Montagne'), color: '#8e8a94' },
  { code: 'x', name: tr('Pics infranchissables'), color: '#5b6478', wall: true, about: tr('Trop haut et trop raide : on ne passe pas.') },
  { code: 'n', name: tr('Neige'), color: '#e6ecf1' },
  { code: 'd', name: tr('Désert'), color: '#ecc873' },
  { code: 'a', name: tr('Aride'), color: '#cf8f5f', about: tr('Canyons et terre rocheuse.') },
  { code: 'v', name: tr('Volcanique'), color: '#a8322d' },
  { code: 'r', name: tr('Terres mortes'), color: '#6a5468' },
];

export const SEA = 'o';
export const SEA_INDEX = 0;
const INDEX = new Map(TERRAINS.map((t, i) => [t.code, i]));
export const terrainIndex = (code) => INDEX.get(code) ?? SEA_INDEX;
export const isTerrain = (code) => INDEX.has(code);
export const terrainByCode = (code) => TERRAINS[terrainIndex(code)];
export const IS_LAND = TERRAINS.map((t) => !t.water);
export const HAS_ISLES = TERRAINS.map((t) => Boolean(t.isles));
/** What a territory meets: it spreads over LAND (lakes included), never over SEA (shallows included). */
export const GROUND = { SEA: 0, LAND: 1, ISLES: 2, PEAKS: 3 };
const GROUNDS = TERRAINS.map((t, i) => (t.isles ? GROUND.ISLES : t.wall ? GROUND.PEAKS : isOpenSea(i) ? GROUND.SEA : GROUND.LAND));
export const groundOf = (code) => GROUNDS[terrainIndex(code)];

/** Open sea: whatever is neither land, nor lake, nor archipelago. */
export function isOpenSea(index) { return TERRAINS[index].code === SEA || TERRAINS[index].code === 'h'; }
