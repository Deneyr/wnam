/**
 * Where tokens and names go so as not to cover one another. Pure geometry, in pixels.
 * Everything remembers the previous frame: without it, names would hop around during a zoom.
 */

const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/** What lies near a box, without going through everything: a crowded screen holds hundreds of tokens and names. */
export class Grid {
  #cells = new Map(); #step; #turn = 0;
  constructor(step = 64) { this.#step = step; }
  #visit([x0, y0, x1, y1], fn) {
    const k = this.#step;
    for (let i = Math.floor(x0 / k); i <= Math.floor(x1 / k); i++) for (let j = Math.floor(y0 / k); j <= Math.floor(y1 / k); j++) fn(i * 100003 + j);
  }
  add(box, value = box) {
    const entry = { box, value, turn: 0 };
    this.#visit(box, (id) => { const list = this.#cells.get(id); if (list) list.push(entry); else this.#cells.set(id, [entry]); });
  }
  /** Values whose box may touch this one, in the order they were found. */
  near(box) {
    const out = [], turn = ++this.#turn;
    this.#visit(box, (id) => { for (const e of this.#cells.get(id) ?? []) if (e.turn !== turn) { e.turn = turn; out.push(e.value); } });
    return out;
  }
}

const SHOW = 0.04, KEEP = 0.12; // share of a name that may be covered: to appear, then to stay
const CROWDED = 0.06;           // a name leaves its previous spot once more than this share of it is covered there
const ROOM = 3;                 // px: free margin a better spot needs before a name goes back to it, so that it does not hesitate at the limit
const FAR = 0.004;              // what each step down the list of spots is worth, as a share covered

/** Gives each name the first free spot around its point. Call in order of importance. */
export class Placer {
  #taken = new Grid(); #before; spots = new Map();
  /** before: `spots` of the previous frame. */
  constructor(before = new Map()) { this.#before = before; }

  /** box: [x0, y0, x1, y1], to be avoided by whatever comes next. */
  block(box) { this.#taken.add(box); }

  /** spots: [dx, dy] around (x, y), best first, always in the same order. must: written even where it covers something. Returns [x, y], or null. */
  settle(id, x, y, w, h, spots, must = false) {
    const boxAt = ([dx, dy]) => [x + dx - w / 2 - 3, y + dy - h / 2, x + dx + w / 2 + 3, y + dy + h / 2];
    const coveredAt = (box) => this.#taken.near(box).reduce((sum, t) => sum + overlap(box, t), 0) / ((w + 6) * h);
    const take = (i, box) => { this.block(box); this.spots.set(id, i); return [x + spots[i][0], y + spots[i][1]]; };
    const last = this.#before.get(id);
    /** Well clear of everything but the token it names, which it always stands close to. */
    const isRoomy = (box) => {
      const wide = [box[0] - ROOM, box[1] - ROOM, box[2] + ROOM, box[3] + ROOM], own = (t) => t[0] <= x && t[2] >= x && t[1] <= y && t[3] >= y;
      return coveredAt(box) <= SHOW && this.#taken.near(wide).every((t) => own(t) || !overlap(wide, t));
    };
    if (last < spots.length) {
      for (let i = 0; i < last; i++) { const box = boxAt(spots[i]); if (isRoomy(box)) return take(i, box); }
      const box = boxAt(spots[last]);
      if (coveredAt(box) <= CROWDED) return take(last, box);
    }
    const limit = must ? Infinity : last === undefined ? SHOW : KEEP;
    let best = null;
    for (let i = 0; i < spots.length && !(best && best.cost <= i * FAR); i++) { // further down, they can only be worse
      const box = boxAt(spots[i]), covered = coveredAt(box), cost = covered + i * FAR;
      if (covered <= limit && !(best && best.cost <= cost)) best = { cost, i, box };
    }
    return best && take(best.i, best.box);
  }
}

const CLOSE = 0.6, APART = 0.8; // distance between two tokens, as a share of their radii: to pile up, then to part again
export const boxOf = ({ x, y, r }) => [x - r, y - r, x + r, y + r];

/** Groups the tokens that hide one another: the most important one shows, the others go into its `pile`. marks: { x, y, r, item }, most important first. before: token → head, from the previous frame. */
export function pileUp(marks, before = new Map()) {
  const heads = [], piles = new Map(), grid = new Grid();
  for (const m of marks) {
    const last = before.get(m.item.id), joins = (h) => Math.hypot(h.x - m.x, h.y - m.y) < (h.r + m.r) * (last === h.item.id ? APART : CLOSE);
    const head = grid.near(boxOf(m)).filter(joins).sort((a, b) => a.rank - b.rank)[0];
    if (!head) { m.rank = heads.length; heads.push(m); grid.add(boxOf(m), m); continue; }
    (head.pile ??= []).push(m);
    piles.set(m.item.id, head.item.id);
  }
  return { heads, piles };
}

const MOST = 5, GUESTS = 3; // tokens shown side by side in one cell, and in a cell a place fills

/** Spreads the tokens of one cell, most important first. s: size of the cell. A place that fills it stays in the middle, the others line up at its foot. */
export function spread(group, s) {
  const host = group.find((m) => m.full);
  let guests = group.filter((m) => m !== host);
  const most = host ? GUESTS : MOST;
  if (guests.length > most) {
    guests[most - 2].pile = guests.slice(most - 1);
    guests = guests.slice(0, most - 1);
  }
  if (host) {
    host.shared = guests.length > 0;
    for (const m of guests) m.r = Math.min(m.r, Math.max(8, s * (m.item.sight ? 0.34 : 0.25)));
    const wide = (m) => m.r * (m.item.sight ? 2.5 : 2.1);
    let x = -guests.reduce((sum, m) => sum + wide(m), 0) / 2;
    for (const m of guests) { m.x += x + wide(m) / 2; m.y += s * 0.34; x += wide(m); }
  } else if (guests.length > 1) {
    guests.forEach((m, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / guests.length;
      if (!m.item.sight) m.r = Math.max(8, m.r * 0.68);
      m.x += Math.cos(angle) * s * 0.5; m.y += Math.sin(angle) * s * 0.42;
    });
  }
  return host ? [host, ...guests] : guests;
}
