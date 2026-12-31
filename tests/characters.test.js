import test from 'node:test';
import assert from 'node:assert/strict';
import { createPoi, createWorld, putPoi } from '../js/core/world.js';
import { FOG, createCampaign, homeOf, placePoi, setFog, setMoved, settlePositions } from '../js/core/campaign.js';
import { projectForPlayers } from '../js/core/projection.js';
import { parseDocument } from '../js/core/schema.js';
import { createStore } from '../js/core/store.js';

function setup(shared) {
  const world = createWorld('w');
  const npc = { ...createPoi(0, 0, 'npc'), name: 'Maëlle' };
  if (shared === undefined) delete npc.shared; else npc.shared = shared;
  world.pois[npc.id] = npc;
  const parties = ['A', 'B'].map((name) => createCampaign(world, name));
  return { world, npc, parties };
}

test('position commune : par défaut pour un nouveau personnage, sans objet pour un lieu, relue du fichier', () => {
  assert.equal(createPoi(0, 0, 'npc').shared, true);
  assert.equal('shared' in createPoi(0, 0, 'city'), false);
  const { world, npc } = setup();
  const read = (type, shared) => { world.pois[npc.id] = { ...npc, type, shared }; return parseDocument(JSON.stringify(world)).pois[npc.id].shared; };
  assert.deepEqual([read('npc', true), read('npc', false), read('npc', undefined), read('npc', 'oui'), read('city', true)], [true, false, undefined, undefined, undefined]);
});

test('position commune : la position d’un groupe n’est pas lue, et l’option n’est pas transmise aux joueurs', () => {
  const { world, npc, parties: [a] } = setup(true);
  const store = createStore(a);
  store.transact('t', [...setMoved(npc.id, { q: 2, r: 0 }), ...setFog(a, [[0, 0], [2, 0]], FOG.EXPLORED)]);
  assert.deepEqual([placePoi(npc, a).q, homeOf(npc, a)], [0, null]);
  assert.equal(projectForPlayers(world, a).pois[npc.id].q, 0);
  assert.doesNotMatch(JSON.stringify(projectForPlayers(world, a)), /shared/);
});

test('anciens mondes : un personnage déjà déplacé garde une position par groupe, les autres deviennent communs', () => {
  const { world, npc, parties } = setup();
  const still = createPoi(5, 0, 'enemy'); delete still.shared;
  const city = createPoi(1, 0, 'city');
  Object.assign(world.pois, { [still.id]: still, [city.id]: city });
  parties[1].moved = { [npc.id]: { q: 3, r: 0 }, [still.id]: { q: 5, r: 0 } }; // the second entry moves nothing
  const settle = () => {
    const ops = settlePositions(world, parties);
    createStore(world).transact('t', ops.world);
    for (const [c, list] of ops.campaigns) createStore(c).transact('t', list);
    return ops.world.length + ops.campaigns.length;
  };
  assert.ok(settle());
  assert.deepEqual([world.pois[npc.id].shared, world.pois[still.id].shared, 'shared' in world.pois[city.id]], [false, true, false]);
  assert.deepEqual(parties[1].moved, { [npc.id]: { q: 3, r: 0 } });
  assert.equal(settle(), 0); // once and for all
});

test('historique : une modification venue d’ailleurs survit à l’annulation des étapes voisines', () => {
  const { world, npc } = setup(true);
  const store = createStore(world), at = () => { const { name, q } = world.pois[npc.id]; return [name, q]; };
  store.transact('nom', putPoi({ ...npc, name: 'Maude' }));
  store.amend('déplacement', ['pois', npc.id], { q: 7 });
  assert.deepEqual(at(), ['Maude', 7]);
  store.undo(); assert.deepEqual(at(), ['Maëlle', 7]);
  store.redo(); assert.deepEqual(at(), ['Maude', 7]);
  assert.equal(npc.q, 0); // replaced, never modified in place
});

test('historique : une étape faite ailleurs s’annule et se rétablit à sa place', () => {
  const store = createStore({ n: 0 }), seen = [];
  store.transact('a', [{ path: ['n'], value: 1 }]);
  store.record('b', () => seen.push('annulé'), () => seen.push('rétabli'));
  assert.equal(store.undo(), 'b'); assert.equal(store.doc.n, 1);
  assert.equal(store.redo(), 'b');
  store.undo(); assert.equal(store.undo(), 'a');
  assert.deepEqual([store.doc.n, seen], [0, ['annulé', 'rétabli', 'annulé']]);
});
