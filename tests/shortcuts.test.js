import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, assignKey, cleanKeys, defaultKeys } from '../js/app/shortcuts.js';

/** Pairs of actions that answer to the same key in the same mode. */
const clashes = (keys) => ACTIONS.flatMap((a, i) => ACTIONS.slice(i + 1).filter((b) => keys[a.id] && keys[a.id] === keys[b.id] && a.modes.some((m) => b.modes.includes(m))).map((b) => `${a.id} / ${b.id}`));

test('raccourcis habituels : aucun conflit, en ZQSD comme en WASD', () => {
  for (const layout of ['zqsd', 'wasd']) {
    const keys = defaultKeys(layout);
    assert.deepEqual(clashes(keys), []);
    assert.ok(Object.values(keys).filter(Boolean).length >= ACTIONS.length - 1); // only "move a biome" has no key
  }
});

test('donner une touche déjà prise échange les deux, sans toucher aux autres modes', () => {
  const before = defaultKeys('zqsd');
  const { keys, moved } = assignKey(before, 'ping', 'c'); // C: go to the token at the table, Hex in a world
  assert.deepEqual([keys.ping, keys.pawn, keys['tool:cell'], moved.map((a) => a.id)], ['c', 'e', 'c', ['pawn']]);
  assert.deepEqual(clashes(keys), []);
  // The key left behind is taken elsewhere in a mode of the other action: better none than two actions at once.
  const alone = assignKey({ ...before, 'tool:fog': 'x', 'tool:biome': 'f' }, 'tool:fog', 'a').keys;
  assert.equal(alone['tool:annotation'], 'x');
  const stuck = assignKey({ ...before, 'tool:fog': 'b' }, 'tool:fog', 'a').keys; // B: Biome, in a world, where Annotation is too
  assert.deepEqual([stuck['tool:annotation'], stuck['tool:biome']], ['', 'b']);
  assert.equal(before.ping, 'e');
});

test('raccourcis enregistrés : abîmés ou incomplets, ils restent utilisables', () => {
  const usual = defaultKeys('zqsd');
  for (const raw of [null, 'x', [], { ping: 'Enter', pawn: 4, up: ' ', inconnu: 'k' }]) assert.deepEqual(cleanKeys(raw, usual), usual);
  const mine = cleanKeys({ ping: 'K', show: '' }, usual);
  assert.deepEqual([mine.ping, mine.show, mine.pawn], ['k', '', 'c']);
  // An action that did not exist when they were saved does not steal a key in use.
  const old = cleanKeys({ ping: 'r' }, usual);
  assert.deepEqual([old.ping, old.show], ['r', '']);
  assert.deepEqual(clashes(cleanKeys({ ping: 'a', pawn: 'a', up: 'a' }, usual)), []);
});
