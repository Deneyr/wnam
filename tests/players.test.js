import test from 'node:test';
import assert from 'node:assert/strict';
import { ANNOTATION_COLORS, GM_COLOR, PLACE, PLAYER_COLORS } from '../js/core/annotations.js';
import { createCampaign } from '../js/core/campaign.js';
import { heldColors, seatPlayer, takeColor } from '../js/core/players.js';
import { projectForPlayers } from '../js/core/projection.js';
import { parseDocument } from '../js/core/schema.js';
import { createStore } from '../js/core/store.js';
import { createWorld } from '../js/core/world.js';

function table() {
  const store = createStore(createCampaign(createWorld('w'), 'g')), present = new Set();
  let now = 0;
  const arrive = (name, id = null) => {
    const seat = seatPlayer(store.doc.players, present, { id, name }, ++now);
    store.transact('', seat.ops);
    if (seat.key) present.add(seat.key); else present.add(`invite${now}`);
    return seat;
  };
  return { store, present, arrive, leave: (key) => present.delete(key), players: () => store.doc.players };
}

test('couleurs : douze différentes, sans le rouge du MJ', () => {
  assert.equal(new Set(PLAYER_COLORS).size, 12);
  assert.ok(!PLAYER_COLORS.includes(GM_COLOR));
  for (const old of ['#d8432f', '#e08a1e', '#2f8f5b', '#2276b8', '#7c4bb0', '#14233a']) assert.ok(ANNOTATION_COLORS.includes(old)); // those of existing files
});

test('un joueur retrouve sa couleur : même navigateur, autre nom, autre navigateur', () => {
  const t = table();
  const ana = t.arrive('Ana', 'navana'); t.leave('navana');
  assert.notEqual(t.arrive('Bo', 'navbo').color, ana.color);
  assert.equal(t.arrive('Anaïs', 'navana').color, ana.color); t.leave('navana');
  const moved = t.arrive('anaïs', 'autre1');
  assert.deepEqual([moved.color, moved.key, 'navana' in t.players()], [ana.color, 'autre1', false]);
});

test('deux personnes sur un même navigateur, ou deux homonymes : chacun sa couleur', () => {
  const t = table();
  const ana = t.arrive('Ana', 'navana'), bo = t.arrive('Bo', 'navana');
  assert.notEqual(ana.color, bo.color);
  assert.equal(t.arrive('Ana', 'navana').color, ana.color); // her lost connection has not been noticed yet
  const other = t.arrive('Ana', 'navtwo');
  assert.notEqual(other.color, ana.color);
  t.leave('navana'); t.leave(bo.key);
  assert.equal(t.arrive('Bo', 'navana').color, bo.color); // even when he comes back first
});

test('douze couleurs tenues : la place du plus ancien absent se libère, jamais celle d’un présent', () => {
  const t = table();
  const seats = PLAYER_COLORS.map((_, i) => t.arrive(`J${i}`, `nav${i}0`));
  assert.equal(new Set(heldColors(t.players())).size, 12);
  assert.equal(t.arrive('Treize', 'nav130').key, null); // all there: a colour is shared, nobody loses theirs
  assert.equal(Object.keys(t.players()).length, 12);
  t.leave('nav50'); t.leave('nav30');
  assert.equal(t.arrive('Quatorze', 'nav140').color, seats[3].color);
  assert.equal(t.players().nav50.color, seats[5].color);
});

test('choisir une couleur : ni prise, ni réservée à un absent, ni celle du MJ', () => {
  const t = table();
  t.arrive('Ana', 'navana'); const bo = t.arrive('Bo', 'navbo'); t.leave('navbo');
  for (const color of [bo.color, GM_COLOR, '#000000', undefined]) assert.equal(takeColor(t.players(), 'navana', color), null);
  assert.equal(takeColor(t.players(), null, PLAYER_COLORS[7]), null);
  t.store.transact('', takeColor(t.players(), 'navana', PLAYER_COLORS[7]));
  assert.equal(t.players().navana.color, PLAYER_COLORS[7]);
});

test('joueurs : gardés dans le fichier, nettoyés à la lecture, jamais envoyés', () => {
  const t = table();
  t.arrive('Ana', 'navana');
  const { doc } = t.store;
  assert.deepEqual(parseDocument(JSON.stringify(doc)), doc);
  const [a, b] = PLAYER_COLORS;
  const dirty = { ...doc, players: { navana: { name: 'Ana', color: a, seen: 'x', extra: 1 }, navbo: { name: 'Bo', color: a, seen: 1 }, navcy: { name: '', color: b }, navdan: { name: 'Dan', color: GM_COLOR }, constructor: { name: 'X', color: b } } };
  assert.deepEqual(parseDocument(JSON.stringify(dirty)).players, { navana: { name: 'Ana', color: a, seen: 0 } });
  const { players, ...old } = doc;
  assert.deepEqual(parseDocument(JSON.stringify(old)).players, {});
  assert.doesNotMatch(JSON.stringify(projectForPlayers(createWorld('w'), doc)), /navana|Ana/);
});

test('Ctrl+Z du MJ : n’emporte pas ce qu’un joueur a changé entre-temps', () => {
  const store = createStore(createCampaign(createWorld('w'), 'g'));
  const path = ['annotations', 'pion'], pawn = () => store.doc.annotations.pion;
  const gm = (patch) => store.transact('MJ', [{ path, value: { ...pawn(), ...patch } }]);
  const player = (patch) => store.follow('J', path, { ...pawn(), ...patch }, PLACE);
  store.transact('MJ', [{ path, value: { id: 'pion', q: 0, color: 'a' } }]);
  gm({ color: 'b' }); player({ q: 5 });
  store.undo();
  assert.deepEqual(pawn(), { id: 'pion', q: 5, color: 'a' }); // the colour only
  store.redo();
  assert.deepEqual(pawn(), { id: 'pion', q: 5, color: 'b' });
  // The GM's own move, after which a player moved again: undoing it does bring the token back where it was before.
  gm({ q: 1 }); player({ q: 9, toward: 2 });
  store.undo();
  assert.deepEqual(pawn(), { id: 'pion', q: 5, color: 'b' }); // and not half-way to somewhere
  store.redo();
  assert.deepEqual([pawn().q, pawn().toward], [9, 2]);
  store.undo(); player({ q: 7 }); // while there is a step to redo
  store.undo();
  assert.deepEqual([pawn().q, pawn().color], [7, 'a']);
  store.redo(); store.redo(); store.undo();
  assert.deepEqual([pawn().q, pawn().color], [7, 'b']);
  store.undo(); store.undo();
  assert.equal(pawn(), undefined); // the GM placed it: undoing that removes it
  assert.equal(store.canUndo, false);
});
