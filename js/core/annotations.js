/** Annotations: notes and tokens. Same shape in the world file and in campaign files. */
const ANNOTATION_KINDS = ['note', 'token'];
/** The GM's own: no player can have it. */
export const GM_COLOR = '#d8432f';
/** One per player, in the order they are given out: neighbours in this list are easy to tell apart. */
export const PLAYER_COLORS = ['#2276b8', '#e08a1e', '#2f8f5b', '#7c4bb0', '#d6579c', '#16a8a2', '#85522b', '#4f9fe0', '#9c9410', '#7a1f3d', '#878c96', '#14233a'];
export const ANNOTATION_COLORS = [GM_COLOR, ...PLAYER_COLORS];
export const MAX_TEXT = 500;
export const MAX_SIGHT = 10;
const MAX_COORD = 100000;

const isCoord = (n) => Number.isInteger(n) && Math.abs(n) <= MAX_COORD;
/** Names inherited from Object ("constructor"…) are refused: ids are used as object keys. */
export const isId = (id) => typeof id === 'string' && /^[0-9a-z]{4,32}$/.test(id) && !(id in {});
export const cleanText = (value, max = MAX_TEXT) =>
  String(value ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').slice(0, max);

/** Rank of a neighbour in DIRS (hex.js). */
export const isDirection = (d) => Number.isInteger(d) && d >= 0 && d < 6;

/** How the GM signs, in every language of the site. No player can bear this name: see HostSession. */
const GM_NAMES = ['mj', 'gm'];
export const isGmName = (name) => GM_NAMES.includes(String(name).trim().toLowerCase());
/** Written by the GM: players cannot delete it, nor change what it says. */
export const isByGm = (ann) => isGmName(ann.author);
/** What a player may do to an annotation they see: 'all', 'move' or 'none'. The party token is everyone's. A note moved out of the way is as good as deleted.
 * A note attached to a token speaks for whoever signed it: only they may touch it. */
export function playerRights(ann, name) {
  if (ann.on) return !isByGm(ann) && ann.author === name ? 'all' : 'none';
  return ann.sight || !isByGm(ann) ? 'all' : ann.kind === 'token' ? 'move' : 'none';
}

/**
 * Returns a clean annotation, or null. Apply it to anything coming from a file or the network.
 * `on`: id of the place or character a note is attached to. It is read there, not on the map; q and r no longer matter.
 */
export function sanitizeAnnotation(raw) {
  if (!raw || typeof raw !== 'object' || !isId(raw.id) || !isCoord(raw.q) || !isCoord(raw.r)) return null;
  const out = {
    id: raw.id, q: raw.q, r: raw.r,
    kind: ANNOTATION_KINDS.includes(raw.kind) ? raw.kind : 'note',
    text: cleanText(raw.text),
    color: ANNOTATION_COLORS.includes(raw.color) ? raw.color : ANNOTATION_COLORS[0],
    author: cleanText(raw.author, 40),
  };
  if (raw.gmOnly === true) out.gmOnly = true;
  if (isId(raw.on)) return { ...out, kind: 'note', on: raw.on };
  // Party token: `sight` = exploration range in cells, `glimpse` = extra cells where only the terrain is made out, `autoReveal` = lift the fog without asking.
  // `toward` = stopped on the border between two cells, on its way from (q, r) to that neighbour; `rest` = { q, r }, the last cell it stood fully on.
  if (out.kind === 'token' && Number.isInteger(raw.sight) && raw.sight >= 1 && raw.sight <= MAX_SIGHT) {
    out.sight = raw.sight;
    if (Number.isInteger(raw.glimpse) && raw.glimpse >= 1 && raw.glimpse <= MAX_SIGHT) out.glimpse = raw.glimpse;
    if (raw.autoReveal === true) out.autoReveal = true;
    if (isDirection(raw.toward)) {
      out.toward = raw.toward;
      out.rest = isCoord(raw.rest?.q) && isCoord(raw.rest?.r) ? { q: raw.rest.q, r: raw.rest.r } : { q: raw.q, r: raw.r };
    }
  }
  return out;
}
/** Where an annotation is: these fields only make sense together. */
export const PLACE = ['q', 'r', 'toward', 'rest'];
/** Names of the fields that differ between two versions of an annotation; ['id'] if only one of the two exists. */
export function changedFields(a, b) {
  if (!a || !b) return a || b ? ['id'] : [];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]));
}
export { isCoord };
