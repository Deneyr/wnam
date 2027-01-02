import test from 'node:test';
import assert from 'node:assert/strict';
import { FOG, cellsToReveal, createCampaign, pawnReach, setFog } from '../js/core/campaign.js';
import { createWorld } from '../js/core/world.js';
import { PLACE, sanitizeAnnotation } from '../js/core/annotations.js';
import { createStore } from '../js/core/store.js';
import { hexDisk, hexDistance, hexLine } from '../js/core/hex.js';
import { MAX_STEPS, cleanTrail, followTo, haltAfter, journeyBetween, paceOf, progressOf, putDown, reachAlong, straighten, trailCells, travelTo, voyageCells, MAX_PAST } from '../js/core/trail.js';

const pawn = { id: 'pion', q: 0, r: 0, kind: 'token', text: 'G', color: '#d8432f', author: '', sight: 2 };
const draw = (...stops) => stops.slice(1).reduce((cells, to) => followTo(cells, to), [stops[0]]);
const linked = (cells) => cells.every((c, i) => !i || hexDistance(c[0] - cells[i - 1][0], c[1] - cells[i - 1][1]) === 1);

test('trajet dessiné : deux détours d’affilée sont supprimés ensemble', () => {
  assert.deepEqual(draw([0, 0], [-1, 1], [-2, 1], [-1, 0]), [[0, 0], [-1, 0]]);
});

test('trajet : suit la main, oublie les retours, les boucles et les détours d’une case', () => {
  assert.deepEqual(draw([0, 0], [3, 0]), [[0, 0], [1, 0], [2, 0], [3, 0]]);
  assert.deepEqual(draw([0, 0], [3, 0], [1, 0]), [[0, 0], [1, 0]]); // going back erases
  assert.deepEqual(draw([0, 0], [3, 0], [0, 0]), [[0, 0]]);
  assert.deepEqual(draw([0, 0], [1, 0], [1, 1], [2, 0]), draw([0, 0], [2, 0])); // a single cell out of line
  const loop = draw([0, 0], [4, 0], [4, 4], [2, 4], [2, 0], [2, -3]);
  assert.deepEqual([linked(loop), new Set(loop.map(String)).size], [true, loop.length]);
  assert.equal(draw([0, 0], [4, 0], [4, 4]).length, 9); // a real detour counts in full
});

test('trajet vu de loin : les tremblements disparaissent, les vrais détours restent', () => {
  const shaky = draw([0, 0], [10, 2], [20, -3], [30, 1], [40, 0]), calm = straighten(shaky, 6);
  assert.deepEqual(calm, hexLine(0, 0, 40, 0));
  const bend = draw([0, 0], [30, 0], [30, 30]);
  assert.deepEqual(straighten(bend, 6), bend);
  assert.deepEqual([straighten([[2, 3]], 6), linked(calm)], [[[2, 3]], true]);
});

test('trajet : compte chaque case, et rien pour qui reste dans la sienne', () => {
  const way = draw([0, 0], [4, 0], [4, 4]), there = { ...pawn, walked: 10, ...travelTo({ ...pawn, walked: 10 }, { q: 4, r: 4, toward: 2 }, way) };
  assert.deepEqual([there.q, there.r, there.toward, there.walked, trailCells(there.trail)], [4, 4, 2, 18, way]);
  assert.deepEqual(travelTo(there, { q: 4, r: 4, toward: undefined }, [[4, 4]]), { q: 4, r: 4, toward: undefined }); // nor is its trail lost
  // A way that does not link the two ends is not believed: straight on.
  for (const bad of [undefined, [], [[1, 0], [2, 0], [3, 0]], way]) assert.equal(travelTo(pawn, { q: 3, r: 0 }, bad).walked, 3);
  assert.equal(travelTo(pawn, { q: 3, r: 0 }, [[0, 0], [9, 9], [3, 0]]).trail, undefined); // a leap is no trail
  const far = travelTo(pawn, { q: MAX_STEPS + 1, r: 0 });
  assert.deepEqual([far.trail, far.walked], [undefined, MAX_STEPS + 1]);
});

test('trajet lu dans un fichier : relié au pion ou effacé, comme un total impossible', () => {
  const read = (patch) => sanitizeAnnotation({ ...pawn, q: 2, ...patch }), good = { q: 0, r: 0, way: '00' };
  assert.deepEqual([read({ trail: { ...good, plus: 1 } }).trail, read({ walked: 7 }).walked], [good, 7]);
  for (const trail of [null, 'x', { ...good, way: '0' }, { ...good, way: '' }, { ...good, way: '06' }, { ...good, way: 0 }, { ...good, q: 0.5 }, { ...good, way: '03'.repeat(MAX_STEPS) + '00' }]) assert.equal('trail' in read({ trail }), false);
  for (const walked of [0, -3, 1.5, '4', NaN, 1e12]) assert.equal('walked' in read({ walked }), false);
  assert.equal('trail' in read({ sight: undefined, trail: good }), false); // the party token only
  assert.equal(cleanTrail(good, 2, 1), undefined);
});

test('voyage : seulement si le groupe a marché, et arrêté en route il n’a fait que son chemin', () => {
  const before = { ...pawn, walked: 5 }, after = { ...before, ...travelTo(before, { q: 6, r: 0 }) };
  assert.equal(journeyBetween(before, after).length, 7);
  assert.deepEqual([journeyBetween(after, before), journeyBetween(null, after), journeyBetween(after, after), journeyBetween(before, { ...before, q: 6 }), journeyBetween({ ...before, q: 1 }, after)], [null, null, null, null, null]);
  const halted = { ...after, ...haltAfter(after, 2) };
  assert.deepEqual([halted.q, halted.r, halted.walked, trailCells(halted.trail)], [2, 0, 7, [[0, 0], [1, 0], [2, 0]]]);
  assert.deepEqual([halted.trail.halted, sanitizeAnnotation(halted).trail], [true, halted.trail]);
  assert.equal('halted' in travelTo(halted, { q: 0, r: 0 }, trailCells(halted.trail).reverse()).trail, false); // the next move is a new one
  const j = { cells: trailCells(after.trail), t0: 1000, pace: 100 };
  assert.deepEqual([900, 1250, 9000].map((now) => progressOf(j, now)), [0, 2.5, 6]);
  assert.ok([2, 5, 30, 1500].every((n) => paceOf(n) * n >= 1000 && paceOf(n) * n <= 9000));
  // Below the chosen length, it is there at once.
  assert.deepEqual([paceOf(1), paceOf(4, { walkFrom: 5 }), progressOf({ ...j, pace: 0 }, 1000)], [0, 0, 6]);
  assert.deepEqual([5, 3, 2, 1, 0, 21, '5'].map((walkFrom) => sanitizeAnnotation({ ...pawn, walkFrom }).walkFrom), [5, 3, undefined, undefined, undefined, undefined, undefined]);
});

test('voyage entier : les trajets s’enchaînent, une téléportation en commence un autre', () => {
  let p = pawn;
  const go = (q, r) => { p = sanitizeAnnotation({ ...p, ...travelTo(p, { q, r }) }); return voyageCells(p.past, p.trail); };
  go(3, 0);
  assert.equal(p.past, undefined);
  go(3, 3);
  assert.deepEqual(go(0, 3), [[...hexLine(0, 0, 3, 0), ...hexLine(3, 0, 3, 3).slice(1), ...hexLine(3, 3, 0, 3).slice(1)]]); // the town it left is still there
  for (let i = 0; i < 2; i++) assert.deepEqual(voyageCells(p.past).map((way) => way.length), [7]); // without the last move
  assert.deepEqual(voyageCells(undefined, undefined), []);
  p = sanitizeAnnotation({ ...p, ...putDown(p, { q: 20, r: 0 }) });
  assert.deepEqual([p.q, p.trail, p.walked], [20, undefined, 9]);
  assert.deepEqual(go(22, 0).map((way) => way.length), [10, 3]); // nothing is drawn between the two
  // A very long voyage forgets its beginning, and stays in one piece.
  p = { ...pawn };
  for (let i = 1; i <= 7; i++) go(i * 1000, 0);
  assert.deepEqual([p.walked, p.past.length, p.past[0].way.length, trailCells(p.past[0]).at(-1)], [7000, 1, MAX_PAST, [6000, 0]]);
  go(8000, 0);
  assert.deepEqual([p.past[0].q, p.past[0].way.length, trailCells(p.past[0]).at(-1)], [1000, MAX_PAST, [7000, 0]]);
  for (const past of ['x', {}, [null], [{ q: 0, r: 0, way: '9' }], [{ q: 0.5, r: 0, way: '1' }]]) assert.equal('past' in sanitizeAnnotation({ ...pawn, past }), false);
});

test('brume le long du trajet : chaque case une fois, et jamais ce qui est déjà connu', () => {
  for (const way of [draw([0, 0], [5, 0], [5, 5]), draw([0, 0], [9, -4], [2, 6])]) for (const n of [0, 1, 3]) {
    const slow = new Set(way.flatMap(([q, r]) => hexDisk(q, r, n).map(String))), fast = reachAlong(way, n).map(String);
    assert.deepEqual([fast.length, new Set(fast)], [slow.size, slow]);
  }
  const way = hexLine(0, 0, 6, 0), { explore, glimpse } = pawnReach({ ...pawn, q: 6, sight: 1, glimpse: 1 }, way), seen = new Set(explore.map(String));
  assert.ok(seen.has('0,0') && seen.has('7,0') && glimpse.length && !glimpse.some((c) => seen.has(String(c))));
  const store = createStore(createCampaign(createWorld('w'), 'g'));
  store.transact('t', setFog(store.doc, [[3, 0]], FOG.EXPLORED));
  assert.equal(cellsToReveal(store.doc, { ...pawn, q: 6, sight: 1 }, way).explore.length, explore.length - 1);
});

test('historique : annuler un trajet rend aussi sa place, son tracé et son total', () => {
  const store = createStore(createCampaign(createWorld('w'), 'g')), path = ['annotations', 'pion'], put = (value, options) => store.transact('t', [{ path, value }], options);
  const at = () => store.doc.annotations.pion;
  put(pawn);
  const gone = { ...at(), ...travelTo(at(), { q: 6, r: 0 }) };
  put(gone, { merge: 'voyage' }); put({ ...at(), ...haltAfter(at(), 3) }, { merge: 'voyage' });
  assert.deepEqual([at().q, at().walked], [3, 3]);
  store.undo();
  assert.deepEqual(at(), pawn); // the move and its stop are one step
  // A player walks on after the GM has renamed the token: undoing the name does not move it.
  put({ ...at(), text: 'Loups' });
  store.follow('J', path, { ...at(), ...travelTo(at(), { q: 2, r: 0 }) }, PLACE);
  store.undo();
  assert.deepEqual([at().text, at().q, at().walked, at().trail.way], ['G', 2, 2, '00']);
});
