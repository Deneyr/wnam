/**
 * "Campaign" file: fog of war and annotations of ONE party.
 * It refers to a world by worldId and copies nothing from it.
 *   fog         { "a,b": 37 digits } — 0 unknown, 1 glimpsed (terrain only), 2 explored
 *   revealed    { poiId: true | false | 'map' } — true: shown even in the fog; false: hidden even in sight; absent: automatic
 *               'map' (places): on the continent map at once, and everywhere once its cell is explored
 *   atlas       continents whose map the party owns (outline and names): 'all', land without a continent included, or a list of ids
 *   frontiers   true: that map also shows the borders of the countries the party knows; false by default
 *   relief      true: on a parchment map (world.parchment), relief also shows where the party has not been; false by default
 *   known       { poiId: 0 | 1 | 2 } — what the party knows about a token: nothing ("?"), its type, everything
 *   moved       { poiId: { q, r } } — a character's position for this party; without an entry, the world's. None for a shared one (see world.js)
 *   players     who has sat at this table, and their colour: see players.js. For the GM only
 *   annotations { id: annotation } — shared with the party, unless gmOnly
 */
import { CHUNK_CELLS, chunkKey, cellToChunk } from './chunks.js';
import { DIRS, hexDisk, hexDistance, hexToWorld, worldToHex } from './hex.js';
import { poiType } from './poi-types.js';
import { randomId } from './ids.js';
import { reachAlong } from './trail.js';
import { listTerritories, readZones } from './territories.js';

export const CAMPAIGN_FORMAT = 'hexmonde/campaign';
export const CAMPAIGN_VERSION = 4;
export const KNOWN = { NOTHING: 0, TYPE: 1, ALL: 2 };
export const FOG = { UNKNOWN: 0, GLIMPSED: 1, EXPLORED: 2 };
export const EMPTY_FOG = '0'.repeat(CHUNK_CELLS);

export const createCampaign = (world, name) => ({
  format: CAMPAIGN_FORMAT, version: CAMPAIGN_VERSION, id: randomId(), name,
  worldId: world.id, worldName: world.name,
  atlas: 'all', frontiers: false, relief: false, fog: {}, revealed: {}, known: {}, moved: {}, players: {}, annotations: {},
});

export function fogAt(campaign, q, r) {
  const { a, b, i } = cellToChunk(q, r);
  return Number(campaign.fog[chunkKey(a, b)]?.[i] ?? 0);
}

export const setFog = (campaign, cells, state) => setFogAreas(campaign, [[cells, state]]);

/** Several areas in a single edit: [[cells, state], …]. Where they overlap, the last one wins. */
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

/**
 * The two ranges of a party token, without overlap: { explore, glimpse }, glimpse being the ring where only the terrain is made out.
 * way: cells it goes through, to know what it sees all along.
 */
export function pawnReach({ q, r, sight, glimpse = 0 }, way = null) {
  if (way?.length > 1) {
    const explore = reachAlong(way, sight), seen = new Set(glimpse ? explore.map(String) : []);
    return { explore, glimpse: glimpse ? reachAlong(way, sight + glimpse).filter((c) => !seen.has(String(c))) : [] };
  }
  return {
    explore: hexDisk(q, r, sight),
    glimpse: glimpse ? hexDisk(q, r, sight + glimpse).filter(([cq, cr]) => hexDistance(cq - q, cr - r) > sight) : [],
  };
}

/** Distance from the centre of a cell (its radius being 1, its edge at 0.87) beyond which a token stops on the border. */
const BORDER_ZONE = 0.58;
/**
 * Where a party token dropped at a point of the map ends up: { q, r, toward }. On a border, (q, r) is the nearer of its two cells to the
 * one it sets off from, and the party is there in every respect: toward only tells on which edge it is drawn. Undefined in the middle of a cell.
 * midway: whether it may stop on a border.
 */
export function pawnSpot(pawn, x, y, midway) {
  const [q, r] = worldToHex(x, y);
  if (!midway) return { q, r, toward: undefined };
  const [cx, cy] = hexToWorld(q, r);
  const reach = DIRS.map((dir) => { const [nx, ny] = hexToWorld(...dir); return ((x - cx) * nx + (y - cy) * ny) / Math.hypot(nx, ny); });
  const d = reach.indexOf(Math.max(...reach));
  if (reach[d] < BORDER_ZONE) return { q, r, toward: undefined };
  const [q2, r2] = [q + DIRS[d][0], r + DIRS[d][1]];
  // As many cells away: the nearer as the crow flies. Still equal: the side it is dropped on.
  const off = (a, b) => hexDistance(a - pawn.q, b - pawn.r) + Math.hypot(...hexToWorld(a - pawn.q, b - pawn.r)) / 1e6;
  return off(q2, r2) < off(q, r) - 1e-9 ? { q: q2, r: r2, toward: (d + 3) % 6 } : { q, r, toward: d };
}
/** Point of the map, in world units, where an item is drawn: the centre of its cell, or the middle of the border it has stopped on. */
export function itemPoint({ q, r, toward }) {
  const [x, y] = hexToWorld(q, r);
  if (toward === undefined) return [x, y];
  const [dx, dy] = hexToWorld(...DIRS[toward]);
  return [x + dx / 2, y + dy / 2];
}

/** What a token would reveal where it stands, or all along its way: { explore, glimpse }. Never offers to hide what is known. */
export function cellsToReveal(campaign, pawn, way = null) {
  if (!pawn?.sight) return { explore: [], glimpse: [] };
  const { explore, glimpse } = pawnReach(pawn, way);
  return {
    explore: explore.filter(([q, r]) => fogAt(campaign, q, r) !== FOG.EXPLORED),
    glimpse: glimpse.filter(([q, r]) => fogAt(campaign, q, r) === FOG.UNKNOWN),
  };
}

/** Is the cell within exploration range of the party token? With no token on the map there is no range: always yes. */
export function inSight(campaign, q, r) {
  const pawns = Object.values(campaign.annotations).filter((a) => a.sight);
  return !pawns.length || pawns.some((p) => hexDistance(q - p.q, r - p.r) <= p.sight);
}

/** Has the party stopped on this cell, in its middle or on one of its edges? With no token on the map, nobody can tell: always yes. */
export function standsOn(campaign, q, r) {
  const pawns = Object.values(campaign.annotations).filter((a) => a.sight);
  return !pawns.length || pawns.some((p) => p.q === q && p.r === r);
}

/** The place or character where this party finds it. */
export function placePoi(poi, campaign) {
  const at = campaign.moved[poi.id];
  return at && !poi.shared && poiType(poi.type).mobile ? { ...poi, q: at.q, r: at.r } : poi;
}
/** Where the world puts this character, if this party finds it elsewhere; null otherwise. For the GM only. */
export function homeOf(source, campaign) {
  const { q, r } = placePoi(source, campaign);
  return q === source.q && r === source.r ? null : { q: source.q, r: source.r };
}
/**
 * Characters from before the shared position: those a party has moved keep one position per party, so that nothing jumps; the others become shared.
 * A shared one keeps no trace of its former positions. Returns the operations: { world: […], campaigns: [[campaign, […]], …] }.
 */
export function settlePositions(world, campaigns) {
  const characters = Object.values(world.pois).filter((p) => poiType(p.type).mobile);
  const settled = characters.map((p) => (typeof p.shared === 'boolean' ? p : { ...p, shared: !campaigns.some((c) => homeOf(p, c)) }));
  return {
    world: settled.filter((p, i) => p !== characters[i]).map((p) => ({ path: ['pois', p.id], value: p })),
    campaigns: campaigns.map((c) => [c, settled.filter((p) => p.shared && c.moved[p.id]).flatMap((p) => setMoved(p.id, undefined))]).filter(([, ops]) => ops.length),
  };
}
/** at = undefined: back to the position in the world */
export const setMoved = (poiId, at) => [{ path: ['moved', poiId], value: at }];

/** Once given, knowledge is kept: a token met again later is recognised. */
export function knownLevel(poi, campaign) {
  if (poiType(poi.type).label) return KNOWN.ALL;
  return campaign.known[poi.id] ?? (poi.obvious ? KNOWN.ALL : KNOWN.NOTHING);
}
export const setKnown = (poiId, level) => [{ path: ['known', poiId], value: level }];

/** value: 'all' or a list of continents; an empty one takes everything back */
export const setAtlas = (value) => [{ path: ['atlas'], value }];
export const setFrontiers = (on) => [{ path: ['frontiers'], value: on }];
export const setRelief = (on) => [{ path: ['relief'], value: on }];
export const hasLand = ({ atlas }, continentId) => atlas === 'all' || atlas.includes(continentId);
/** Gives or takes back the map of one continent. Coming from 'all', the party keeps the others. */
export function giveLand(world, campaign, continentId, on) {
  const { atlas } = campaign;
  const others = (atlas === 'all' ? listTerritories(world).continents.map((p) => p.id) : atlas).filter((id) => id !== continentId);
  return setAtlas(on ? [...others, continentId] : others);
}
/** Continents the party has explored without owning their map. */
export function unmappedLands(world, campaign) {
  const found = new Set();
  if (campaign.atlas === 'all') return found;
  for (const [key, fog] of Object.entries(campaign.fog)) {
    const tile = world.continents[key];
    if (!tile || tile.ids.every((id) => hasLand(campaign, id))) continue;
    readZones(tile).forEach((id, i) => { if (id && Number(fog[i]) === FOG.EXPLORED && !hasLand(campaign, id)) found.add(id); });
  }
  return found;
}
/** state: true (shown), false (hidden), 'map' (places only: on the continent map) or undefined (automatic) */
export const setRevealed = (poiId, state) => [{ path: ['revealed', poiId], value: state }];
