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
const drop = (x, y, midway = true) => pawnSpot(pawn, x, y, midway);

test('arrêt entre deux cases : près d’un bord seulement, et seulement avec l’option', () => {
  DIRS.forEach((dir, d) => {
    assert.deepEqual(drop(...between([0, 0], dir, 0.45)), { q: 0, r: 0, toward: d });
    assert.deepEqual(drop(...between([0, 0], dir, 0.25)), { q: 0, r: 0, toward: undefined });
    assert.deepEqual(drop(...between([0, 0], dir, 0.45), false), { q: 0, r: 0, toward: undefined });
  });
});

test('arrêt entre deux cases : la case la plus proche du départ, puis à vol d’oiseau, puis celle où on lâche', () => {
  const cellOf = (from, a, b, k) => { const { q, r } = pawnSpot(from, ...between(a, b, k), true); return [q, r]; };
  DIRS.forEach((dir, d) => {
    const [near, far] = [2, 3].map((n) => dir.map((v) => v * n));
    for (const k of [0.45, 0.55]) {
      assert.deepEqual(drop(...between([0, 0], dir, k)), { q: 0, r: 0, toward: d }); // a border of its own cell: it stays there
      assert.deepEqual(cellOf(pawn, near, far, k), near);
    }
    // Two neighbours of its own cell: nothing tells them apart but the side it is dropped on.
    const next = DIRS[(d + 1) % 6];
    assert.deepEqual([cellOf(pawn, dir, next, 0.45), cellOf(pawn, dir, next, 0.55)], [dir, next]);
  });
  for (const k of [0.45, 0.55]) {
    assert.deepEqual(cellOf(pawn, [2, 0], [1, 1], k), [1, 1]); // both two cells away: the nearer as the crow flies
    const onBorder = { ...pawn, q: 8, toward: 0 }; // from border to border: it sets off from the cell it was in
    assert.deepEqual([cellOf(onBorder, [8, 0], [7, 0], k), cellOf(onBorder, [4, 0], [5, 0], k)], [[8, 0], [5, 0]]);
  }
});

test('arrêt entre deux cases : révèle et voit comme au milieu de la case', () => {
  const campaign = setFog(createCampaign(createWorld('w'), 'g'), [[0, 0], [9, 0]], FOG.EXPLORED);
  const store = createStore(createCampaign(createWorld('w'), 'g'));
  store.transact('t', campaign);
  const at = (place) => { store.transact('t', [{ path: ['annotations', 'pion'], value: { ...pawn, ...place } }]); return [cellsToReveal(store.doc, store.doc.annotations.pion), [0, 6, 8, 10, 11].map((q) => inSight(store.doc, q, 0)), standsOn(store.doc, 8, 0), standsOn(store.doc, 9, 0)]; };
  const edge = drop(...between([8, 0], [9, 0], 0.45));
  assert.deepEqual(edge, { q: 8, r: 0, toward: 0 });
  const onEdge = at(edge);
  assert.deepEqual(onEdge, at({ q: 8, r: 0 }));
  assert.equal(onEdge[0].explore.length, 18); // (9, 0) was known already
  assert.deepEqual(onEdge.slice(1), [[false, true, true, true, false], true, false]);
});

test('arrêt entre deux cases : dessiné au milieu de la frontière', () => {
  DIRS.forEach((dir, toward) => {
    const [x, y] = itemPoint({ q: 0, r: 0, toward }), [u, v] = between([0, 0], dir);
    assert.ok(Math.hypot(x - u, y - v) < 1e-9);
  });
  assert.deepEqual(itemPoint({ q: 4, r: -1 }), hexToWorld(4, -1));
});

test('arrêt entre deux cases : une direction invalide ou sur un autre pion est effacée', () => {
  const read = (patch) => { return sanitizeAnnotation({ ...pawn, ...patch }).toward; };
  assert.deepEqual([read({ toward: 5 }), read({ toward: 6 }), read({ toward: '1' }), read({ toward: 0 })], [5, undefined, undefined, 0]);
  assert.equal(read({ sight: undefined, toward: 2 }), undefined);
  // Until 1.18.1, a token also kept the last cell it had stood on.
  assert.deepEqual(sanitizeAnnotation({ ...pawn, toward: 2, rest: { q: 4, r: 1 } }), sanitizeAnnotation({ ...pawn, toward: 2 }));
});

test('arrivée sur une case : au milieu ou sur un bord, pas à portée de vue', () => {
  const at = (pawn) => ({ annotations: { groupe: { id: 'groupe', kind: 'token', sight: 2, q: 0, r: 0, ...pawn }, autre: { id: 'autre', kind: 'token', q: 5, r: 5 } } });
  assert.equal(standsOn(at({}), 0, 0), true);
  assert.equal(standsOn(at({}), 1, 0), false); // in sight, but not reached
  assert.deepEqual([standsOn(at({ toward: 0 }), 0, 0), standsOn(at({ toward: 0 }), 1, 0)], [true, false]);
  assert.equal(standsOn({ annotations: {} }, 7, 7), true); // no token: nothing to wait for
});

test('sélection : entre deux cases, seule la case où est le groupe est entourée', () => {
  const tokens = [{ ...pawn, toward: 0 }, { ...pawn, id: 'loin', q: 4, toward: 2 }, { ...pawn, id: 'pose', q: 3 }];
  const app = new BaseApp({ focus: {}, scene: { annotations: () => tokens, pois: () => [] }, invalidate() {} });
  const marked = (id) => { app.select({ kind: 'annotation', id }); return app.renderer.selection; };
  assert.deepEqual([marked('pion'), marked('loin'), marked('pose')], [[[0, 0]], [[4, 0]], [[3, 0]]]);
});
