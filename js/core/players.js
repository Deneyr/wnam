/**
 * Who has sat at this party's table, and with which colour: campaign.players = { key: { name, color, seen } }.
 * key: the identifier kept in the player's browser, or one drawn here when several people share that browser.
 * For the GM only: whoever knows a key can take its colour.
 * A colour belongs to one player. It stays theirs while they are away, until all twelve are held and a newcomer needs one.
 */
import { PLAYER_COLORS } from './annotations.js';
import { randomId } from './ids.js';

const put = (key, value) => ({ path: ['players', key], value });

/**
 * Finds a player who arrives, or gives them a place.
 * present: keys of the players connected. Returns { key, color, ops }; key is null beyond twelve players at once, who then share colours.
 */
export function seatPlayer(players, present, { id, name }, now) {
  const own = Boolean(id) && Object.hasOwn(players, id);
  const alike = (key) => players[key].name.toLowerCase() === name.toLowerCase();
  // Same browser and same name: also a player who reconnects before their lost connection is noticed.
  let key = own && alike(id) ? id : Object.keys(players).find((k) => !present.has(k) && alike(k));
  if (!key && own && !present.has(id)) key = id; // has changed name
  if (key) {
    const { color } = players[key], entry = { name, color, seen: now };
    if (!id || own) return { key, color, ops: [put(key, entry)] };
    return { key: id, color, ops: [put(key, undefined), put(id, entry)] }; // has changed browser
  }
  const fresh = id && !own ? id : randomId();
  const held = new Set(Object.values(players).map((p) => p.color));
  const free = PLAYER_COLORS.find((c) => !held.has(c));
  if (free) return { key: fresh, color: free, ops: [put(fresh, { name, color: free, seen: now })] };
  const [oldest] = Object.keys(players).filter((k) => !present.has(k)).sort((a, b) => players[a].seen - players[b].seen);
  if (!oldest) return { key: null, color: PLAYER_COLORS[present.size % PLAYER_COLORS.length], ops: [] };
  const { color } = players[oldest];
  return { key: fresh, color, ops: [put(oldest, undefined), put(fresh, { name, color, seen: now })] };
}

/** The operations giving this colour to a player, or null if it is not theirs to take. */
export function takeColor(players, key, color) {
  if (!key || !players[key] || !PLAYER_COLORS.includes(color) || Object.values(players).some((p) => p.color === color)) return null;
  return [put(key, { ...players[key], color })];
}

export const heldColors = (players) => Object.values(players).map((p) => p.color);
