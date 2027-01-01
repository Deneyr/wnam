/**
 * Messages exchanged in a room (JSON).
 *  player → GM : hello { v, name, id } · ann:put { ann, n } · ann:del { id, n } · undo · redo · color { color } · ping { q, r } · alive
 *  GM → player : welcome { v, view, you, n } · patch { patch, n } · peers { list, taken } · you { you } · history { undo, redo, done }
 *                ping { q, r, by, color } · look { q, r, s, color } · alive · refused { reason } · bye
 * n: number of the latest patch. A player gives back the one they have received: the GM knows what they had not seen yet.
 */
export const PROTOCOL_VERSION = 10;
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
