/** Annotations: notes and tokens. Same shape in the world file and in campaign files. */
const ANNOTATION_KINDS = ['note', 'token'];
export const ANNOTATION_COLORS = ['#d8432f', '#e08a1e', '#2f8f5b', '#2276b8', '#7c4bb0', '#14233a'];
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

/** Returns a clean annotation, or null. Apply it to anything coming from a file or the network. */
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
export { isCoord };
