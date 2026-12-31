/**
 * Fichier « campagne » : brouillard de guerre et annotations d'UN groupe.
 * Il référence un monde par worldId et n'en recopie rien.
 *   fog         { "a,b": 37 chiffres } — 0 inconnue, 1 aperçue (terrain seul), 2 explorée
 *   revealed    { poiId: true | false } — true : montré même dans la brume ; false : caché même en vue ; absent : automatique
 *   atlas       true si le groupe possède la carte des continents (contours et noms)
 *   known       { poiId: 0 | 1 | 2 } — ce que le groupe sait d'un pion : rien (« ? »), son type, tout
 *   moved       { poiId: { q, r } } — position d'un personnage pour ce groupe ; sans entrée, celle du monde
 *   annotations { id: annotation } — partagées avec le groupe, sauf si gmOnly
 */
import { CHUNK_CELLS, chunkKey, cellToChunk } from './chunks.js';
import { hexDisk, hexDistance } from './hex.js';
import { poiType } from './poi-types.js';
import { randomId } from './ids.js';

export const CAMPAIGN_FORMAT = 'hexmonde/campaign';
export const CAMPAIGN_VERSION = 2;
export const KNOWN = { NOTHING: 0, TYPE: 1, ALL: 2 };
export const FOG = { UNKNOWN: 0, GLIMPSED: 1, EXPLORED: 2 };
export const EMPTY_FOG = '0'.repeat(CHUNK_CELLS);

export const createCampaign = (world, name) => ({
  format: CAMPAIGN_FORMAT, version: CAMPAIGN_VERSION, id: randomId(), name,
  worldId: world.id, worldName: world.name,
  atlas: true, fog: {}, revealed: {}, known: {}, moved: {}, annotations: {},
});

export function fogAt(campaign, q, r) {
  const { a, b, i } = cellToChunk(q, r);
  return Number(campaign.fog[chunkKey(a, b)]?.[i] ?? 0);
}

export const setFog = (campaign, cells, state) => setFogAreas(campaign, [[cells, state]]);

/** Plusieurs zones en une seule modification : [[cases, état], …]. En cas de recouvrement, la dernière l'emporte. */
export function setFogAreas(campaign, areas) {
  const touched = new Map();
  for (const [cells, state] of areas) for (const [q, r] of cells) {
    const { a, b, i } = cellToChunk(q, r);
    const key = chunkKey(a, b);
    if (!touched.has(key)) touched.set(key, [...(campaign.fog[key] ?? EMPTY_FOG)]);
    touched.get(key)[i] = String(state);
  }
  return [...touched].map(([key, digits]) => {
    const value = digits.join('');
    return { path: ['fog', key], value: value === EMPTY_FOG ? undefined : value };
  });
}

/** Les deux portées d'un pion du groupe, sans recouvrement : { explore, glimpse }, glimpse étant la couronne où il ne distingue que le terrain. */
export function pawnReach({ q, r, sight, glimpse = 0 }) {
  return {
    explore: hexDisk(q, r, sight),
    glimpse: glimpse ? hexDisk(q, r, sight + glimpse).filter(([cq, cr]) => hexDistance(cq - q, cr - r) > sight) : [],
  };
}

/** Ce qu'un pion ferait découvrir là où il est : { explore, glimpse }. Ne propose jamais de cacher ce qui est connu. */
export function cellsToReveal(campaign, pawn) {
  if (!pawn?.sight) return { explore: [], glimpse: [] };
  const { explore, glimpse } = pawnReach(pawn);
  return {
    explore: explore.filter(([q, r]) => fogAt(campaign, q, r) !== FOG.EXPLORED),
    glimpse: glimpse.filter(([q, r]) => fogAt(campaign, q, r) === FOG.UNKNOWN),
  };
}

/** La case est-elle à portée d'exploration du pion du groupe ? Sans pion sur la carte, il n'y a pas de portée : toujours oui. */
export function inSight(campaign, q, r) {
  const pawns = Object.values(campaign.annotations).filter((a) => a.sight);
  return !pawns.length || pawns.some((p) => hexDistance(q - p.q, r - p.r) <= p.sight);
}

/** Le lieu ou personnage là où ce groupe le trouve. */
export function placePoi(poi, campaign) {
  const at = campaign.moved[poi.id];
  return at && poiType(poi.type).mobile ? { ...poi, q: at.q, r: at.r } : poi;
}
/** at = undefined : retour à la position du monde */
export const setMoved = (poiId, at) => [{ path: ['moved', poiId], value: at }];

/** Une fois donné, le savoir reste acquis : un pion retrouvé plus tard est reconnu. */
export function knownLevel(poi, campaign) {
  if (poiType(poi.type).label) return KNOWN.ALL;
  return campaign.known[poi.id] ?? (poi.obvious ? KNOWN.ALL : KNOWN.NOTHING);
}
export const setKnown = (poiId, level) => [{ path: ['known', poiId], value: level }];

export const setAtlas = (on) => [{ path: ['atlas'], value: on }];
/** state : true (montré), false (caché) ou undefined (automatique) */
export const setRevealed = (poiId, state) => [{ path: ['revealed', poiId], value: state }];
