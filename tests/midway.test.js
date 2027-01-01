import test from 'node:test';
import assert from 'node:assert/strict';
import { FOG, cellsToReveal, createCampaign, inSight, itemPoint, pawnSpot, setFog, standsOn } from '../js/core/campaign.js';
import { createWorld } from '../js/core/world.js';
import { createStore } from '../js/core/store.js';
import { sanitizeAnnotation } from '../js/core/annotations.js';
import { DIRS, hexToWorld } from '../js/core/hex.js';
import { BaseApp } from '../js/app/base-app.js';

const pawn = { id: 'pion', q: 0, r: 0, kind: 'token', text: 'G', color: '#d8432f', author: '', sight: 2 };
const between = (a, b, k = 0.5) => { const [p, q] = [hexToWorld(...a), hexToWorld(...b)]; return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; };
const drop = (pawnAt, x, y, midway = true) => { const { q, r, toward } = pawnSpot(pawnAt, x, y, midway); return { q, r, toward }; };

test('arrêt entre deux cases : près d’un bord seulement, et seulement avec l’option', () => {
  DIRS.forEach((dir, d) => {
    assert.deepEqual(drop(pawn, ...between([0, 0], dir, 0.45)), { q: 0, r: 0, toward: d });
    assert.deepEqual(drop(pawn, ...between([0, 0], dir, 0.25)), { q: 0, r: 0, toward: undefined });
    assert.deepEqual(drop(pawn, ...between([0, 0], dir, 0.45), false), { q: 0, r: 0, toward: undefined });
  });
});

test('arrêt entre deux cases : le groupe reste rattaché à la case d’où il vient, de quelque côté qu’on le pose', () => {
  DIRS.forEach((dir, d) => {
    for (const k of [0.45, 0.55]) assert.deepEqual(drop(pawn, ...between([0, 0], dir, k)), { q: 0, r: 0, toward: d });
    // From further away: the nearer of the two cells.
    const [far, near] = [dir.map((n) => n * 3), dir.map((n) => n * 2)];
    for (const k of [0.45, 0.55]) assert.deepEqual(drop(pawn, ...between(near, far, k)), { q: near[0], r: near[1], toward: d });
  });
});

test('arrêt entre deux cases : rien n’est révélé avant d’être entièrement sur une case, même en venant de loin', () => {
  const store = createStore(createCampaign(createWorld('w'), 'g'));
  const put = (value) => { store.transact('t', [{ path: ['annotations', 'pion'], value }]); return value; };
  const look = () => { const { explore, glimpse } = cellsToReveal(store.doc, store.doc.annotations.pion); return explore.length + glimpse.length; };
  put(pawn);
  store.transact('t', setFog(store.doc, [[0, 0], [9, 0]], FOG.EXPLORED));
  assert.ok(look() > 0);
  const far = put({ ...pawn, ...pawnSpot(pawn, ...between([8, 0], [9, 0]), true) });
  assert.deepEqual([far.q, far.rest, look()], [8, { q: 0, r: 0 }, 0]);
  assert.deepEqual([inSight(store.doc, 0, 0), inSight(store.doc, 9, 0)], [true, false]); // it still sees from its last cell
  const further = put({ ...far, ...pawnSpot(far, ...between([9, 0], [10, 0]), true) }); // from border to border: still nothing
  assert.deepEqual([further.rest, look(), inSight(store.doc, 9, 0)], [{ q: 0, r: 0 }, 0, false]);
  const there = put({ ...further, ...pawnSpot(further, ...hexToWorld(9, 0), true) });
  assert.deepEqual([there.toward, there.rest, inSight(store.doc, 9, 0)], [undefined, undefined, true]);
  assert.ok(look() > 0);
});

test('arrêt entre deux cases : dessiné au milieu de la frontière', () => {
  DIRS.forEach((dir, toward) => {
    const [x, y] = itemPoint({ q: 0, r: 0, toward }), [u, v] = between([0, 0], dir);
    assert.ok(Math.hypot(x - u, y - v) < 1e-9);
  });
  assert.deepEqual(itemPoint({ q: 4, r: -1 }), hexToWorld(4, -1));
});

test('arrêt entre deux cases : une direction invalide ou sur un autre pion est effacée', () => {
  const read = (patch) => { const { toward, rest } = sanitizeAnnotation({ ...pawn, ...patch }); return [toward, rest?.q]; };
  assert.deepEqual([read({ toward: 5 }), read({ toward: 6 }), read({ toward: '1' }), read({ toward: 0 })], [[5, 0], [undefined, undefined], [undefined, undefined], [0, 0]]);
  assert.deepEqual([read({ toward: 2, rest: { q: 4, r: 1 } }), read({ toward: 2, rest: { q: 'x' } }), read({ sight: undefined, toward: 2 })], [[2, 4], [2, 0], [undefined, undefined]]);
});

test('arrivée sur une case : seulement une fois le pion entièrement dessus', () => {
  const at = (pawn) => ({ annotations: { groupe: { id: 'groupe', kind: 'token', sight: 2, q: 0, r: 0, ...pawn }, autre: { id: 'autre', kind: 'token', q: 5, r: 5 } } });
  assert.equal(standsOn(at({}), 0, 0), true);
  assert.equal(standsOn(at({}), 1, 0), false); // in sight, but not reached
  assert.equal(standsOn(at({ toward: 0, rest: { q: 0, r: 0 } }), 0, 0), false);
  assert.equal(standsOn({ annotations: {} }, 7, 7), true); // no token: nothing to wait for
});

test('sélection : entre deux cases, seule la case de départ est entourée, même loin d’elle', () => {
  const tokens = [{ ...pawn, toward: 0, rest: { q: 0, r: 0 } }, { ...pawn, id: 'loin', q: 4, toward: 2, rest: { q: 1, r: -1 } }, { ...pawn, id: 'pose', q: 3 }];
  const app = new BaseApp({ focus: {}, scene: { annotations: () => tokens, pois: () => [] }, invalidate() {} });
  const marked = (id) => { app.select({ kind: 'annotation', id }); return app.renderer.selection; };
  assert.deepEqual([marked('pion'), marked('loin'), marked('pose')], [[[0, 0]], [[1, -1]], [[3, 0]]]);
});
