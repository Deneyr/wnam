/** Annotations : notes et pions. Même forme dans le fichier monde et dans les fichiers de campagne. */
const ANNOTATION_KINDS = ['note', 'token'];
export const ANNOTATION_COLORS = ['#d8432f', '#e08a1e', '#2f8f5b', '#2276b8', '#7c4bb0', '#14233a'];
export const MAX_TEXT = 500;
export const MAX_SIGHT = 10;
const MAX_COORD = 100000;

const isCoord = (n) => Number.isInteger(n) && Math.abs(n) <= MAX_COORD;
/** Les noms hérités d'Object (« constructor »…) sont refusés : les identifiants servent de clés d'objets. */
export const isId = (id) => typeof id === 'string' && /^[0-9a-z]{4,32}$/.test(id) && !(id in {});
export const cleanText = (value, max = MAX_TEXT) =>
  String(value ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').slice(0, max);

/** Renvoie une annotation propre, ou null. À appliquer à tout ce qui vient d'un fichier ou du réseau. */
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
  // Pion du groupe : `sight` = portée d'exploration en cases, `glimpse` = cases de plus où il ne distingue que le terrain, `autoReveal` = lever la brume sans demander.
  if (out.kind === 'token' && Number.isInteger(raw.sight) && raw.sight >= 1 && raw.sight <= MAX_SIGHT) {
    out.sight = raw.sight;
    if (Number.isInteger(raw.glimpse) && raw.glimpse >= 1 && raw.glimpse <= MAX_SIGHT) out.glimpse = raw.glimpse;
    if (raw.autoReveal === true) out.autoReveal = true;
  }
  return out;
}
export { isCoord };
