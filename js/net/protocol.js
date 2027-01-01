/**
 * Messages exchanged in a room (JSON).
 *  player → GM : hello { v, name } · ann:put { ann } · ann:del { id } · ping { q, r } · alive
 *  GM → player : welcome { v, view, you } · patch { patch } · peers { list } · ping { q, r, by, color } · look { q, r, s, color } · alive
 *                refused { reason } · bye
 */
export const PROTOCOL_VERSION = 8;
export const HEARTBEAT_MS = 10000;
export const SILENCE_MS = 70000;
export const MAX_MESSAGE = 20000; // largest size accepted from a player, in characters

export function decode(text, limit = Infinity) {
  if (typeof text !== 'string' || text.length > limit) return null;
  try {
    const msg = JSON.parse(text);
    return msg && typeof msg === 'object' && typeof msg.t === 'string' ? msg : null;
  } catch { return null; }
}
