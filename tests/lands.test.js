import test from 'node:test';
import assert from 'node:assert/strict';
import { createPoi, createWorld, paintCells, placeBiome, removePoi } from '../js/core/world.js';
import { paintTerritory } from '../js/core/territories.js';
import { FOG, createCampaign, giveLand, hasLand, setAtlas, setFog, setFrontiers, setRelief, setRevealed, unmappedLands } from '../js/core/campaign.js';
import { applyViewPatch, borderedCountries, diffViews, isPoiVisible, projectForPlayers, spansFor } from '../js/core/projection.js';
import { ATLAS_UNIT, buildAtlas } from '../js/core/atlas.js';
import { parseDocument } from '../js/core/schema.js';
import { createStore } from '../js/core/store.js';
import { biomeCells } from '../js/core/biomes.js';
import { chunkCenter, parseKey } from '../js/core/chunks.js';
import { hexDistance, hexToWorld } from '../js/core/hex.js';

/** Two continents joined by land, West (two biomes) and East (two biomes), an island further off, and a nameless land. Vael lies on both. */
function setup() {
  const store = createStore(createWorld('w'));
  const edit = (ops) => store.transact('t', ops);
  const make = (type, name, q, r) => { const p = { ...createPoi(q, r, type), name }; store.doc.pois[p.id] = p; return p; };
  const west = make('continent', 'NOM-OUEST', 0, 0), east = make('continent', 'NOM-EST', 21, -9), isle = make('continent', 'NOM-ILE', 60, 0);
  const vael = make('country', 'NOM-VAEL', 14, -6), orm = make('country', 'NOM-ORM', 21, -9);
  for (const c of [[0, 0], [7, -3], [14, -6], [21, -9], [60, 0], [0, 40]]) edit(placeBiome(store.doc, ...c, 'p'));
  const give = (layer, id, ...centres) => { for (const c of centres) edit(paintTerritory(store.doc, layer, biomeCells(...c), id)); };
  give('continents', west.id, [0, 0], [7, -3]); give('continents', east.id, [14, -6], [21, -9]); give('continents', isle.id, [60, 0]);
  give('countries', vael.id, [7, -3], [14, -6]); give('countries', orm.id, [21, -9]);
  const group = createStore(createCampaign(store.doc, 'g'));
  const set = (ops) => group.transact('t', ops);
  const view = () => projectForPlayers(store.doc, group.doc);
  const names = () => Object.values(view().pois).map((p) => p.name).sort();
  /** Horizontal extent of the outlines, in world units. */
  const extent = () => { const xs = Object.values(view().atlas).flatMap((p) => p.filter((_, i) => i % 2 === 0)); return [Math.min(...xs) / ATLAS_UNIT, Math.max(...xs) / ATLAS_UNIT]; };
  return { store, edit, group, set, view, names, extent, west, east, isle, vael, orm };
}

test('un seul continent donné : rien ne trahit les autres, ni silhouette, ni nom, ni identifiant', () => {
  const { group, set, view, names, extent, west, east, isle, orm } = setup();
  assert.equal(Object.keys(view().atlas).length, 3);
  assert.deepEqual(view().cuts, {});
  set(setAtlas([west.id]));
  assert.equal(Object.keys(view().atlas).length, 1);
  assert.ok(extent()[1] < hexToWorld(12, 0)[0]); // stops at the border
  assert.deepEqual(names(), ['NOM-OUEST', 'NOM-VAEL']);
  const leak = new RegExp(`NOM-EST|NOM-ILE|NOM-ORM|${east.id}|${isle.id}|${orm.id}`);
  assert.doesNotMatch(JSON.stringify(view()), leak);
  // Exploring there shows the ground, still not whose land it is.
  set(setFog(group.doc, [...biomeCells(21, -9), ...biomeCells(60, 0)], FOG.EXPLORED));
  assert.doesNotMatch(JSON.stringify(view()), leak);
  assert.equal(Object.keys(view().atlas).length, 1);
});

test('relief partout : seulement sur une carte parchemin, avec l’accord du MJ, et sur les continents donnés', () => {
  const { store, edit, set, view, west, isle } = setup();
  for (const [q, r] of [[0, 0], [14, -6], [60, 0], [0, 40]]) edit(paintCells(store.doc, biomeCells(q, r), 't'));
  const middles = () => Object.keys(view().relief).map((key) => hexToWorld(...chunkCenter(...parseKey(key)))[0]);
  assert.deepEqual([view().relief, view().meta.parchment], [{}, undefined]);
  set(setRelief(true)); assert.deepEqual(view().relief, {}); // the usual map never shows any
  edit([{ path: ['parchment'], value: true }]);
  assert.equal(view().meta.parchment, true);
  assert.ok(middles().some((x) => x > hexToWorld(55, 0)[0]));
  assert.ok(Object.values(view().relief).every((code) => code === 't')); // nothing about the plains
  set(setAtlas([west.id]));
  assert.ok(middles().length > 0 && middles().every((x) => x < hexToWorld(11, 0)[0])); // no mountain of the East, nor of the nameless land
  set(setAtlas([isle.id])); assert.ok(middles().every((x) => x > hexToWorld(55, 0)[0]));
  set(setAtlas([])); assert.deepEqual(view().relief, {});
  set([...setAtlas('all'), ...setRelief(false)]); assert.deepEqual(view().relief, {});
});

test('relief partout : ni un îlot ni un lac absents de la carte ne sont trahis', () => {
  const { store, edit, set, view } = setup();
  edit([{ path: ['parchment'], value: true }]); set(setRelief(true));
  edit(paintCells(store.doc, biomeCells(0, 0), 't'));
  const before = view();
  edit(paintCells(store.doc, [[0, 20], [1, 20], [0, 21], [1, 21]], 't')); // an islet left out of the outline
  assert.deepEqual([Object.keys(view().atlas).length, view().relief], [Object.keys(before.atlas).length, before.relief]);
  edit(paintCells(store.doc, [[0, 0], [1, 0]], 'l'));
  assert.deepEqual(view().relief, before.relief);
});

test('carte parchemin : relue du fichier, transmise par différence', () => {
  const { store, group, set, edit, view } = setup();
  const world = (parchment) => parseDocument(JSON.stringify({ ...store.doc, parchment })), party = (relief) => parseDocument(JSON.stringify({ ...group.doc, relief }));
  assert.equal(world(true).parchment, true);
  for (const wrong of [undefined, false, 'oui', 1]) assert.equal('parchment' in world(wrong), false);
  assert.deepEqual([party(true).relief, party(undefined).relief, party('oui').relief], [true, false, false]);
  edit(paintCells(store.doc, biomeCells(0, 0), 't'));
  const before = view(), copy = structuredClone(before);
  edit([{ path: ['parchment'], value: true }]); set(setRelief(true));
  applyViewPatch(copy, structuredClone(diffViews(before, view())));
  assert.deepEqual(copy, view());
});

test('terres jointes : la coupure est transmise, le long de la frontière seulement ; entre terres connues il n’y en a pas', () => {
  const { set, view, west, east, isle } = setup();
  set(setAtlas([west.id]));
  const cuts = Object.values(view().cuts);
  assert.equal(cuts.length, 1);
  const xs = cuts[0].filter((_, i) => i % 2 === 0).map((x) => x / ATLAS_UNIT);
  assert.ok(Math.min(...xs) > hexToWorld(8, 0)[0] && Math.max(...xs) < hexToWorld(13, 0)[0]);
  set(setAtlas([west.id, east.id]));
  assert.deepEqual(view().cuts, {});
  set(setAtlas([isle.id])); // the sea all around
  assert.deepEqual([Object.keys(view().atlas).length, view().cuts], [1, {}]);
});

test('un isthme d’une seule case reste une coupure, pas un rivage', () => {
  const alone = createStore(createWorld('x'));
  const a = { ...createPoi(0, 0, 'continent'), name: 'A' }, b = { ...createPoi(0, 0, 'continent'), name: 'B' };
  Object.assign(alone.doc.pois, { [a.id]: a, [b.id]: b });
  alone.transact('t', placeBiome(alone.doc, 0, 0, 'p'));
  alone.transact('t', paintTerritory(alone.doc, 'continents', biomeCells(0, 0), a.id));
  alone.transact('t', paintTerritory(alone.doc, 'continents', [[3, 0]], b.id));
  assert.equal(Object.keys(buildAtlas(alone.doc, [a.id]).cuts).length, 1);
});

test('un pays à cheval : nommé sur la partie connue, jamais à l’endroit d’un continent ignoré', () => {
  const { store, set, view, west, east, vael, orm } = setup();
  const at = (id) => { const p = view().pois[id]; return p && [p.q, p.r]; };
  assert.deepEqual(at(vael.id), [14, -6]); // written on the East
  set(setAtlas([west.id]));
  assert.deepEqual(at(vael.id), [7, -3]);
  set(setAtlas([east.id]));
  assert.deepEqual(at(vael.id), [14, -6]);
  // Shown on purpose: still on the known part if there is one, otherwise where the GM wrote it.
  set([...setAtlas([west.id]), ...setRevealed(vael.id, true), ...setRevealed(orm.id, true)]);
  assert.deepEqual([at(vael.id), at(orm.id)], [[7, -3], [21, -9]]);
  set(setRevealed(vael.id, false));
  assert.equal(at(vael.id), undefined);
  // A country written over a continent it does not lie on.
  store.doc.pois[orm.id] = { ...store.doc.pois[orm.id], q: 0, r: 0 };
  set(setRevealed(orm.id, undefined));
  assert.equal(at(orm.id), undefined);
});

test('un pays sans cases suit le continent sous son nom', () => {
  const { store, set, names, west, east } = setup();
  const bare = { ...createPoi(1, 0, 'country'), name: 'NOM-NU' };
  store.doc.pois[bare.id] = bare;
  set(setAtlas([west.id])); assert.ok(names().includes('NOM-NU'));
  set(setAtlas([east.id])); assert.ok(!names().includes('NOM-NU'));
});

test('« toutes les terres » comprend celles sans continent et celles à venir ; une liste, non', () => {
  const { store, group, set, view, names, west, east, isle } = setup();
  set(giveLand(store.doc, group.doc, isle.id, false)); // from "all": the others stay
  assert.deepEqual([...group.doc.atlas].sort(), [west.id, east.id].sort());
  assert.equal(hasLand(group.doc, isle.id), false);
  set(giveLand(store.doc, group.doc, isle.id, true));
  assert.equal(Object.keys(view().atlas).length, 2); // West and East in one piece, the island; not the nameless land
  store.doc.pois.nouveau1 = { ...createPoi(0, 40, 'continent'), id: 'nouveau1', name: 'NOM-NEUF' };
  assert.ok(!names().includes('NOM-NEUF'));
  set(giveLand(store.doc, group.doc, isle.id, true)); // twice: no duplicate
  assert.equal(group.doc.atlas.length, 3);
  set(setAtlas('all'));
  assert.ok(names().includes('NOM-NEUF'));
  assert.equal(Object.keys(view().atlas).length, 3);
});

test('explorer un continent sans sa carte est signalé ; l’apercevoir de loin, non', () => {
  const { store, group, set, west, east } = setup();
  const found = () => [...unmappedLands(store.doc, group.doc)];
  set(setFog(group.doc, [[0, 0], [21, -9]], FOG.EXPLORED));
  assert.deepEqual(found(), []); // it has every map
  set(setAtlas([west.id]));
  assert.deepEqual(found(), [east.id]);
  set(setFog(group.doc, [[21, -9]], FOG.GLIMPSED));
  assert.deepEqual(found(), []);
  set(setAtlas([]));
  assert.deepEqual(found(), [west.id]);
});

test('campagne de version 2 : la carte devient « toutes » ou « aucune » ; une valeur illisible ne donne rien', () => {
  const { group, west, store, edit, set, view } = setup();
  const read = (patch) => parseDocument(JSON.stringify({ ...group.doc, ...patch })).atlas;
  assert.deepEqual([read({ version: 2, atlas: true }), read({ version: 2, atlas: undefined }), read({ version: 2, atlas: false })], ['all', 'all', []]);
  assert.equal(read({ version: 1, atlas: true }), 'all');
  assert.deepEqual([read({ atlas: 'all' }), read({ atlas: [west.id, west.id, 'constructor', 3] }), read({ atlas: true }), read({ atlas: { x: 1 } })], ['all', [west.id], [], []]);
  set(setAtlas([west.id]));
  edit(removePoi(store.doc, west.id)); // a dead reference has no effect
  assert.deepEqual([view().atlas, view().cuts], [{}, {}]);
});

test('retirer puis rendre un continent : le joueur retrouve exactement la vue', () => {
  const { set, view, west } = setup();
  const before = view(), copy = structuredClone(before);
  set(setAtlas([west.id]));
  const partial = view();
  applyViewPatch(copy, structuredClone(diffViews(before, partial)));
  assert.deepEqual(copy, partial);
  set(setAtlas('all'));
  applyViewPatch(copy, structuredClone(diffViews(partial, view())));
  assert.deepEqual(copy, before);
});

test('les calculs gardés en mémoire par le MJ donnent la même vue que ceux refaits', () => {
  const { store, group, set, view, west, vael } = setup();
  set(setAtlas([west.id]));
  const spans = spansFor(store.doc, group.doc);
  assert.deepEqual(projectForPlayers(store.doc, group.doc, { outline: buildAtlas(store.doc, group.doc.atlas), spans }), view());
  assert.equal(isPoiVisible(vael, group.doc, store.doc, spans), true);
});

/** Middle of each border sent, in world units along x. */
const middles = (view) => Object.values(view.borders).map((p) => p.filter((_, i) => i % 2 === 0)).map((xs) => (Math.min(...xs) + Math.max(...xs)) / 2 / ATLAS_UNIT).sort((a, b) => a - b);

test('frontières sur la carte : jamais sans l’accord du MJ, et seulement sur les continents donnés', () => {
  const { group, set, view, west, east, isle } = setup();
  assert.deepEqual([group.doc.frontiers, view().borders], [false, {}]);
  set(setFrontiers(true));
  const [free, orm, ...others] = middles(view()); // free land | Vael | Orm
  assert.equal(others.length, 0);
  assert.ok(free < hexToWorld(7, -3)[0] && orm > hexToWorld(14, -6)[0]);
  set(setAtlas([west.id])); assert.deepEqual(middles(view()), [free]); // Vael goes on eastwards: the cut says so, no border does
  set(setAtlas([east.id])); assert.deepEqual(middles(view()), [orm]);
  set(setAtlas([isle.id])); assert.deepEqual(view().borders, {});
  set(setAtlas([])); assert.deepEqual(view().borders, {});
  set([...setAtlas('all'), ...setFrontiers(false)]); assert.deepEqual(view().borders, {});
});

test('frontières sur la carte : un pays que le groupe ignore ne se distingue pas d’une terre sans pays', () => {
  const { store, edit, set, view, vael, orm } = setup();
  set([...setFrontiers(true), ...setRevealed(orm.id, false)]);
  const hidden = view().borders;
  edit(removePoi(store.doc, orm.id));
  assert.deepEqual(hidden, view().borders);
  assert.equal(Object.keys(hidden).length, 2);
  set(setRevealed(vael.id, false));
  assert.deepEqual(view().borders, {});
});

test('frontières sur la carte : ni un îlot ni un petit lac absents de la carte ne sont trahis', () => {
  const { store, edit, set, view, vael, orm } = setup();
  set(setFrontiers(true));
  const before = view();
  const islet = [[0, 20], [1, 20], [0, 21], [1, 21], [2, 20]];
  edit(paintCells(store.doc, islet, 'p'));
  edit(paintTerritory(store.doc, 'countries', islet.slice(0, 3), vael.id)); edit(paintTerritory(store.doc, 'countries', islet.slice(3), orm.id));
  // Two cells of lake astride the border between Vael and Orm.
  const shared = biomeCells(14, -6).flatMap((a) => biomeCells(21, -9).filter((b) => hexDistance(a[0] - b[0], a[1] - b[1]) === 1).map((b) => [a, b]));
  edit(paintCells(store.doc, shared[Math.floor(shared.length / 2)], 'l'));
  assert.equal(Object.keys(view().atlas).length, Object.keys(before.atlas).length); // neither of them is on the map
  assert.deepEqual(view().borders, before.borders);
});

test('frontières sur la carte : relues du fichier, transmises par différence, identiques avec les calculs gardés', () => {
  const { store, group, set, view, west } = setup();
  const read = (frontiers) => parseDocument(JSON.stringify({ ...group.doc, frontiers })).frontiers;
  assert.deepEqual([read(true), read(false), read(undefined), read('oui')], [true, false, false, false]);
  const before = view(), copy = structuredClone(before);
  set([...setAtlas([west.id]), ...setFrontiers(true)]);
  applyViewPatch(copy, structuredClone(diffViews(before, view())));
  assert.deepEqual(copy, view());
  const spans = spansFor(store.doc, group.doc);
  const outline = buildAtlas(store.doc, group.doc.atlas, borderedCountries(store.doc, group.doc, spans));
  assert.deepEqual(projectForPlayers(store.doc, group.doc, { outline, spans }), view());
});
