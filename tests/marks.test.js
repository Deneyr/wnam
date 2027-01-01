import test from 'node:test';
import assert from 'node:assert/strict';
import { Placer, pileUp, spread } from '../js/render/arrange.js';
import { insideTest } from '../js/core/clip.js';
import { POI_TYPES, fillsCell, unknownType } from '../js/core/poi-types.js';
import { createPoi, createWorld } from '../js/core/world.js';
import { KNOWN, createCampaign, setFog, setKnown, FOG } from '../js/core/campaign.js';
import { createStore } from '../js/core/store.js';
import { parseDocument } from '../js/core/schema.js';
import { projectForPlayers } from '../js/core/projection.js';

const SPOTS = [[0, 20], [0, -20], [60, 0], [-60, 0]];
const token = (id, x, y, more = {}) => ({ item: { id, ...more }, x, y, r: 10 });

test('un nom prend la première place libre ; sans place, il disparaît, sauf s’il est indispensable', () => {
  const placer = new Placer();
  assert.deepEqual(placer.settle('a', 0, 0, 50, 14, SPOTS), [0, 20]);
  assert.deepEqual(placer.settle('b', 0, 0, 50, 14, SPOTS), [0, -20]); // the first spot now holds a
  placer.block([-500, -500, 500, 500]);
  assert.equal(placer.settle('c', 0, 0, 50, 14, SPOTS), null);
  assert.ok(placer.settle('d', 0, 0, 50, 14, SPOTS, true));
});

test('un nom garde sa place tant qu’elle reste lisible, et reprend la meilleure une fois franchement libre', () => {
  const first = new Placer();
  first.block([-25, 10, 25, 30]);
  assert.deepEqual(first.settle('a', 0, 0, 50, 14, SPOTS), [0, -20]);
  const back = new Placer(first.spots); // the obstacle is gone; its own token, close by, does not count
  back.block([-10, -10, 10, 10]);
  assert.deepEqual(back.settle('a', 0, 0, 50, 14, SPOTS), [0, 20]);
  const second = new Placer(first.spots); // free, but only just: it would hesitate during a zoom
  second.block([-25, 28, 25, 50]);
  assert.deepEqual(second.settle('a', 0, 0, 50, 14, SPOTS), [0, -20]);
  const third = new Placer(second.spots);
  third.block([-25, -30, 25, -10]);
  assert.deepEqual(third.settle('a', 0, 0, 50, 14, SPOTS), [0, 20]);
  const fourth = new Placer(second.spots); // partly covered: enough to move a name that must show, too
  fourth.block([-25, -30, -10, -10]);
  assert.deepEqual(fourth.settle('a', 0, 0, 50, 14, SPOTS, true), [0, 20]);
});

test('les pions qui se recouvrent forment une pile, sans clignoter à la limite', () => {
  const marks = () => [token('a', 0, 0), token('b', 11, 0), token('c', 100, 0)];
  const near = pileUp(marks());
  assert.deepEqual(near.heads.map((h) => h.item.id), ['a', 'c']);
  assert.deepEqual(near.heads[0].pile.map((m) => m.item.id), ['b']);
  const apart = (x, before) => pileUp([token('a', 0, 0), token('b', x, 0)], before).heads.length;
  assert.equal(apart(14, new Map()), 2);    // would not join the pile…
  assert.equal(apart(14, near.piles), 1);   // …but does not leave it yet
  assert.equal(apart(17, near.piles), 2);
});

test('une case très occupée montre quelques pions et compte les autres, sans en perdre', () => {
  const many = Array.from({ length: 9 }, (_, i) => token(`p${i}`, 0, 0));
  for (const group of [many, [{ ...token('ville', 0, 0), full: true, r: 24 }, ...many]]) {
    const shown = spread(group.map((m) => ({ ...m })), 26);
    const all = shown.flatMap((m) => [m, ...(m.pile ?? [])]).map((m) => m.item.id);
    assert.ok(shown.length <= 5);
    assert.deepEqual(all.sort(), group.map((m) => m.item.id).sort());
  }
  const [host] = spread([{ ...token('ville', 0, 0), full: true, r: 24 }, token('p', 0, 0)], 26);
  assert.deepEqual([host.item.id, host.x, host.y, host.shared], ['ville', 0, 0, true]);
});

test('case entière : les capitales par défaut, un lieu au choix, jamais un personnage, un nom ou un « ? »', () => {
  assert.deepEqual(POI_TYPES.filter((t) => fillsCell({ type: t.id })).map((t) => t.id), ['capital']);
  assert.equal(fillsCell({ type: 'capital', full: false }), false);
  assert.equal(fillsCell({ type: 'village', full: true }), true);
  for (const type of ['npc', 'country', unknownType('capital'), unknownType('npc')]) assert.equal(fillsCell({ type, full: true }), false);
});

test('case entière : le réglage survit au fichier, et le groupe ne l’apprend qu’en sachant tout du lieu', () => {
  const world = createWorld('M'), hamlet = { ...createPoi(0, 0, 'village'), full: true }, odd = { ...createPoi(1, 0, 'village'), full: 'oui' };
  world.pois = { [hamlet.id]: hamlet, [odd.id]: odd };
  const clean = parseDocument(JSON.stringify(world));
  assert.deepEqual([clean.pois[hamlet.id].full, 'full' in clean.pois[odd.id]], [true, false]);
  const store = createStore(createCampaign(clean, 'G')), set = (ops) => store.transact('t', ops);
  set(setFog(store.doc, [[0, 0]], FOG.EXPLORED));
  const seen = (level) => { set(setKnown(hamlet.id, level)); return projectForPlayers(clean, store.doc).pois[hamlet.id]; };
  assert.equal('full' in seen(KNOWN.NOTHING), false);
  assert.equal('full' in seen(KNOWN.TYPE), false);
  assert.equal(seen(KNOWN.ALL).full, true);
});

test('points dans une terre : même réponse que la règle des tours pairs, trous et îles compris', () => {
  const ring = (cx, cy, r, n = 40) => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * 2 * Math.PI) * r * (1 + 0.3 * Math.sin(i * 1.7)), cy + Math.sin((i / n) * 2 * Math.PI) * r]);
  const loops = [ring(0, 0, 50), ring(5, 3, 20), ring(6, 2, 6), ring(120, -40, 15), [[200, 0], [210, 0], [210, 10], [200, 10]]];
  const inside = insideTest(loops, 64);
  const slow = (x, y) => loops.reduce((odd, loop) => loop.reduce((o, [bx, by], i) => {
    const [ax, ay] = loop.at(i - 1);
    return (ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !o : o;
  }, odd), false);
  let held = 0;
  for (let x = -70; x < 220; x += 3.3) for (let y = -70; y < 70; y += 2.9) { assert.equal(inside(x, y), slow(x, y), `${x}, ${y}`); if (inside(x, y)) held++; }
  assert.ok(held > 100);
  assert.deepEqual([inside(205, 5), inside(0, 1e6), inside(NaN, NaN), insideTest([])(0, 0)], [true, false, false, false]);
});
