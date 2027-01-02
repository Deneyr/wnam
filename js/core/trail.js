/**
 * The way the party token went on its last move, cell by cell, and what it saw from there.
 * Kept in the token as { q, r, way }: where it set off, then one digit per step, the rank in DIRS of the cell it went to.
 * Written so, two cells in a row are always neighbours: there is nothing to check but the end.
 * halted: the party meant to go further, and something has stopped it.
 */
import { DIRS, hexDisk, hexDistance, hexLine, hexToWorld } from './hex.js';

export const MAX_STEPS = 1500; // beyond, the cells still count, but the way is not kept
export const MAX_PAST = 6000;  // steps remembered of a whole voyage: the oldest are forgotten first
const MAX_WALKED = 1e7;
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const near = (a, b) => hexDistance(a[0] - b[0], a[1] - b[1]);

/** Cells of a trail, both ends included; [] without one. */
export function trailCells(trail) {
  if (!trail) return [];
  let { q, r } = trail;
  return [[q, r], ...[...trail.way].map((d) => { q += DIRS[d][0]; r += DIRS[d][1]; return [q, r]; })];
}
function packTrail(cells) {
  const way = cells.slice(1).map(([q, r], i) => DIRS.findIndex(([dq, dr]) => cells[i][0] + dq === q && cells[i][1] + dr === r));
  return way.length && way.length <= MAX_STEPS && !way.includes(-1) ? { q: cells[0][0], r: cells[0][1], way: way.join('') } : undefined;
}
/** From a file or the network: a trail that does not lead to the token is not its own. */
export function cleanTrail(raw, q, r) {
  if (!Number.isInteger(raw?.q) || !Number.isInteger(raw.r) || typeof raw.way !== 'string' || raw.way.length > MAX_STEPS || !/^[0-5]+$/.test(raw.way)) return undefined;
  const trail = { q: raw.q, r: raw.r, way: raw.way, ...(raw.halted === true && { halted: true }) };
  return same(trailCells(trail).at(-1), [q, r]) ? trail : undefined;
}
/**
 * The voyage before the last move: [{ q, r, way }], oldest first. A move that starts where the one before ended goes on with the same way;
 * another one means that the GM has put the token elsewhere. Kept until the GM starts a new voyage.
 */
export function cleanPast(raw) {
  const past = [];
  let room = MAX_PAST;
  for (const leg of Array.isArray(raw) ? [...raw].reverse() : []) {
    if (!Number.isInteger(leg?.q) || !Number.isInteger(leg.r) || typeof leg.way !== 'string' || !/^[0-5]+$/.test(leg.way) || leg.way.length > room) break;
    past.unshift({ q: leg.q, r: leg.r, way: leg.way });
    room -= leg.way.length;
  }
  return past.length ? past : undefined;
}
/** The voyage, its last move included, before another one starts. */
function remember({ past = [], trail }) {
  if (!trail) return past.length ? past : undefined;
  const { q, r, way } = trail, last = past.at(-1);
  if (!last || !same(trailCells(last).at(-1), [q, r])) return cleanPast([...past, { q, r, way }]);
  const steps = last.way + way, extra = Math.max(0, steps.length - MAX_PAST), [fromQ, fromR] = trailCells(last)[extra]; // the first steps make room for the new ones
  return cleanPast([...past.slice(0, -1), { q: fromQ, r: fromR, way: steps.slice(extra) }]);
}
/** What changes in a token that is put somewhere without walking there: nothing to count, and its voyage goes on from there. */
export const putDown = (pawn, { q, r, toward }) => ({ q, r, toward, trail: undefined, past: remember(pawn) });
const chains = new WeakMap();
/** The cells of a whole voyage, as unbroken ways. Worked out once for each version of it. */
export function voyageCells(past, trail) {
  const key = past ?? trail;
  if (!key) return [];
  const known = chains.get(key);
  if (known && known.trail === trail) return known.list;
  const list = (trail ? remember({ past, trail }) ?? [] : past).map(trailCells);
  chains.set(key, { trail, list });
  return list;
}
export const cleanWalked = (n) => (Number.isInteger(n) && n > 0 && n <= MAX_WALKED ? n : undefined);

/**
 * Takes the way being drawn on to another cell. It follows the hand, forgiving its tremors:
 * going back over it erases it, a loop closes, and a corner cut by a single cell is straightened.
 */
export function followTo(cells, to) {
  for (const cell of hexLine(...cells.at(-1), ...to).slice(1)) {
    const back = cells.findIndex((c) => same(c, cell));
    if (back >= 0) { cells.length = back + 1; continue; }
    while (cells.length > 1 && near(cells.at(-2), cell) === 1) cells.pop(); // one corner cut may reveal another
    cells.push(cell);
  }
  return cells;
}
/** From far away a pixel is worth several cells: keeps the shape of the way, within a tolerance in world units, and none of the zigzags. */
export function straighten(cells, tolerance) {
  const points = cells.map((c) => hexToWorld(...c)), kept = [0], stack = [[0, cells.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), [x, y] = points[a], dx = points[b][0] - x, dy = points[b][1] - y, length = Math.hypot(dx, dy);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const u = points[i][0] - x, v = points[i][1] - y, t = length ? Math.min(1, Math.max(0, (u * dx + v * dy) / length ** 2)) : 0;
      const d = Math.hypot(u - t * dx, v - t * dy);
      if (d > far) { far = d; at = i; }
    }
    if (far > tolerance) stack.push([at, b], [a, at]); else if (b) kept.push(b);
  }
  return kept.slice(1).reduce((out, i) => followTo(out, cells[i]), [cells[0]]);
}

/**
 * What changes in the token when it goes to a spot (see pawnSpot): its place, its trail and how many cells it has walked in all.
 * cells: the way it went. Straight on, if that way does not link the two.
 */
export function travelTo(pawn, { q, r, toward }, cells) {
  const fits = cells?.length && same(cells[0], [pawn.q, pawn.r]) && same(cells.at(-1), [q, r]);
  const way = fits ? cells : hexLine(pawn.q, pawn.r, q, r), steps = way.length - 1;
  return steps ? { q, r, toward, trail: packTrail(way), past: remember(pawn), walked: cleanWalked((pawn.walked ?? 0) + steps) } : { q, r, toward };
}

/** The cells of the way a token has just gone, if it has walked from one version to the other; null if it was put there, brought back, or has not moved. */
export function journeyBetween(before, after) {
  if (!before || !after?.trail || (after.walked ?? 0) <= (before.walked ?? 0) || !same([after.trail.q, after.trail.r], [before.q, before.r])) return null;
  return JSON.stringify(before.trail) === JSON.stringify(after.trail) ? null : trailCells(after.trail);
}
/** What changes in a token stopped on its way, after so many steps: the rest of the way has not been walked. */
export function haltAfter(pawn, steps) {
  const cells = trailCells(pawn.trail), [q, r] = cells[steps];
  return { q, r, toward: undefined, trail: { ...packTrail(cells.slice(0, steps + 1)), halted: true }, walked: cleanWalked((pawn.walked ?? 0) - (cells.length - 1 - steps)) };
}

// A journey: the token on its way, on screen. { id, cells, t0: when it set off, pace: ms per step, … }
/** From how many steps a token walks its way instead of just arriving, unless the GM has chosen otherwise (walkFrom). */
export const WALK_FROM = 2, MAX_WALK_FROM = 20; // never a single step
export const cleanWalkFrom = (n) => (Number.isInteger(n) && n > WALK_FROM && n <= MAX_WALK_FROM ? n : undefined);
/** Slow enough to be followed, without a long way taking forever. 0: too short to be worth it. */
export const paceOf = (steps, { walkFrom = WALK_FROM } = {}) => (steps < walkFrom ? 0 : Math.min(9000, 500 + 280 * steps) / steps);
/** Steps made so far, with the part of the one under way. */
export const progressOf = ({ cells, t0, pace }, now) => (pace ? Math.min(cells.length - 1, Math.max(0, (now - t0) / pace)) : cells.length - 1);

/** Every cell within reach of one of these, each once. Column by column: a long way with a long range would otherwise count the same cells hundreds of times. */
export function reachAlong(cells, radius) {
  if (cells.length === 1) return hexDisk(...cells[0], radius);
  const columns = new Map();
  for (const [q, r] of cells) for (let dq = -radius; dq <= radius; dq++) {
    if (!columns.has(q + dq)) columns.set(q + dq, []);
    columns.get(q + dq).push([r + Math.max(-radius, -dq - radius), r + Math.min(radius, -dq + radius)]);
  }
  const out = [];
  for (const [q, spans] of columns) {
    let next = -Infinity;
    for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
      for (let r = Math.max(from, next); r <= to; r++) out.push([q, r]);
      next = Math.max(next, to + 1);
    }
  }
  return out;
}
