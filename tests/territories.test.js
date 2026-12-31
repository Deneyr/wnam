import test from 'node:test';
import assert from 'node:assert/strict';
import { createPoi, createWorld, editBiome, moveBiome, paintCells, placeBiome, recolorBiome, removePoi, retypePoi } from '../js/core/world.js';
import { assignTerritory, continentAt, listTerritories, territoryChain } from '../js/core/territories.js';
import { MAX_ICONS, createIcons, isIconSrc, putIcons, removeIcon } from '../js/core/custom-icons.js';
import { FOG, createCampaign, setAtlas, setFog, setKnown, setRevealed } from '../js/core/campaign.js';
import { applyViewPatch, diffViews, projectForPlayers } from '../js/core/projection.js';
import { buildContours } from '../js/core/contours.js';
import { parseDocument } from '../js/core/schema.js';
import { createStore } from '../js/core/store.js';
import { biomeCells } from '../js/core/biomes.js';
import { IS_LAND, TERRAINS, terrainIndex } from '../js/core/terrain.js';
import { createGodScene, createPlayerScene } from '../js/render/scene.js';
import { EXAMPLES } from '../js/core/examples/index.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const contoursOf = (scene) => buildContours(scene.chunks(), (key) => scene.chunk(key), scene.zoneOf);

/** Three interlocking biomes: Vael, Orm, then land that answers only to the continent. */
function setup() {
  const store = createStore(createWorld('w'));
  const edit = (ops) => store.transact('t', ops);
  const [land, vael, orm] = [['continent', 'NOM-ALDEMAR'], ['country', 'NOM-VAEL'], ['country', 'NOM-ORM']].map(([type, name], i) => ({ ...createPoi(i, 0, type), name }));
  vael.continent = orm.continent = land.id;
  for (const p of [land, vael, orm]) store.doc.pois[p.id] = p;
  for (const [q, r] of [[0, 0], [7, -3], [14, -6]]) edit(placeBiome(store.doc, q, r, 'p'));
  edit(assignTerritory(store.doc, ['0,0'], vael.id));
  edit(assignTerritory(store.doc, ['7,-3'], orm.id));
  edit(assignTerritory(store.doc, ['14,-6'], land.id));
  const group = createStore(createCampaign(store.doc, 'g'));
  const set = (ops) => group.transact('t', ops);
  set(setFog(group.doc, [...biomeCells(0, 0), ...biomeCells(7, -3), ...biomeCells(14, -6)], FOG.EXPLORED));
  const view = () => projectForPlayers(store.doc, group.doc);
  const where = (q, r) => { const p = createPlayerScene(view).placeAt(q, r); return p && (p.names.length ? p.names.map((n) => n.name) : p.where); };
  return { store, edit, land, vael, orm, group, set, view, where };
}

test('nouveaux terrains : l’archipel est de l’eau, l’aride et les pics sont de la terre, tous s’enregistrent', () => {
  assert.deepEqual(['i', 'a', 'x'].map((c) => IS_LAND[terrainIndex(c)]), [false, true, true]);
  assert.equal(new Set(TERRAINS.map((t) => t.code)).size, TERRAINS.length);
  const world = createWorld('w');
  world.biomes = { '0,0': { t: 'i' }, '7,-3': { t: 'a' }, '14,-6': { t: 'x' } };
  assert.deepEqual(parseDocument(JSON.stringify(world)), world);
  world.biomes = { '0,0': { t: 'i' } };
  assert.equal(contoursOf(createGodScene(() => world, () => null)).land.length, 0); // no coast, hence not a continent
  assert.deepEqual(projectForPlayers(world, createCampaign(world, 'g')).atlas, {});
});

test('un monde de version 2 s’ouvre tel quel ; une page plus ancienne refuserait le nouveau format', () => {
  const { icons, ...old } = { ...createWorld('w'), version: 2, biomes: { '0,0': { t: 'f', n: 'Bois' } } };
  const world = parseDocument(old);
  assert.deepEqual([world.version, world.biomes, world.icons], [3, old.biomes, {}]);
});

test('territoires : le pays entraîne son continent, et le biome garde le sien quoi qu’on en fasse', () => {
  const { store, edit, land, vael, orm } = setup();
  assert.deepEqual(territoryChain(store.doc.pois, vael.id).map((p) => p.id), [land.id, vael.id]);
  assert.deepEqual(territoryChain(store.doc.pois, land.id).map((p) => p.id), [land.id]);
  assert.deepEqual(territoryChain(store.doc.pois, undefined), []);
  assert.deepEqual(listTerritories(store.doc).map((t) => [t.poi.id, t.depth]), [[land.id, 0], [orm.id, 1], [vael.id, 1]]);
  edit(recolorBiome(store.doc, '0,0', 'f'));
  edit(editBiome(store.doc, '0,0', { n: 'Bois-Noir' }));
  edit(moveBiome(store.doc, '0,0', -3, 0));
  assert.deepEqual(store.doc.biomes['-3,0'], { t: 'f', n: 'Bois-Noir', z: vael.id });
  assert.deepEqual(parseDocument(JSON.stringify(store.doc)), store.doc);
  assert.equal(continentAt(store.doc, -3, 0), land.id);
});

test('supprimer un territoire, ou en changer la nature, ne laisse aucune référence, et s’annule d’un coup', () => {
  const { store, edit, land, vael } = setup();
  const before = JSON.parse(JSON.stringify(store.doc));
  const back = () => { store.undo(); assert.deepEqual(JSON.parse(JSON.stringify(store.doc)), before); };
  edit(removePoi(store.doc, land.id));
  assert.doesNotMatch(JSON.stringify(store.doc), new RegExp(land.id));
  back();
  edit(retypePoi(store.doc, store.doc.pois[vael.id], 'region'));
  assert.deepEqual([store.doc.biomes['0,0'].z, store.doc.pois[vael.id].continent], [undefined, undefined]);
  back();
  edit(retypePoi(store.doc, store.doc.pois[land.id], 'country')); // still a territory: its biomes keep it
  assert.deepEqual([store.doc.biomes['14,-6'].z, store.doc.pois[vael.id].continent], [land.id, undefined]);
  back();
});

test('fichier : un territoire ou un continent inexistant est oublié', () => {
  const { store, vael } = setup();
  const dirty = JSON.parse(JSON.stringify(store.doc));
  dirty.biomes['0,0'].z = 'constructor';
  dirty.biomes['7,-3'].z = 'inconnu1';
  dirty.pois[vael.id].continent = vael.id;
  const clean = parseDocument(dirty);
  assert.deepEqual([clean.biomes['0,0'].z, clean.biomes['7,-3'].z, clean.pois[vael.id].continent], [undefined, undefined, undefined]);
});

test('encart du groupe : continent et pays connus ; sinon « inconnu », sans jamais dire qu’il y a un nom', () => {
  const { land, vael, orm, group, set, view, where } = setup();
  assert.deepEqual([where(0, 0), where(7, -3), where(14, -6)], [['NOM-ALDEMAR', 'NOM-VAEL'], ['NOM-ALDEMAR', 'NOM-ORM'], ['NOM-ALDEMAR']]);
  assert.equal(where(60, 0), 'unknown');
  set(setFog(group.doc, [[60, 0]], FOG.GLIMPSED));
  assert.equal(where(60, 0), 'sea');

  // Hidden country: the view is the same as if the biome answered only to the continent.
  set(setRevealed(vael.id, false));
  assert.deepEqual(where(0, 0), ['NOM-ALDEMAR']);
  assert.doesNotMatch(JSON.stringify(view()), new RegExp(`NOM-VAEL|${vael.id}`));
  // Hidden continent: the known country does not reveal that it has one.
  set(setRevealed(land.id, false));
  assert.deepEqual([where(7, -3), where(14, -6), where(0, 0)], [['NOM-ORM'], 'unknown', 'unknown']);
  assert.doesNotMatch(JSON.stringify(view()), new RegExp(land.id));
  // Castaways: neither map nor names.
  set([...setRevealed(land.id, undefined), ...setRevealed(vael.id, undefined), ...setAtlas(false)]);
  assert.equal(where(0, 0), 'unknown');
  assert.doesNotMatch(JSON.stringify(view()), new RegExp(`NOM-|"z"|${land.id}|${vael.id}|${orm.id}`));
  // A name given by the GM is enough, without the map.
  set(setRevealed(orm.id, true));
  assert.deepEqual(where(7, -3), ['NOM-ORM']);
});

test('encart : rien à dire dans un monde sans territoires, ni au MJ là où il n’a rien rattaché', () => {
  const world = createWorld('w');
  world.biomes['0,0'] = { t: 'p' };
  const campaign = createCampaign(world, 'g');
  assert.equal(createPlayerScene(() => projectForPlayers(world, campaign)).placeAt(0, 0), null);
  assert.equal(createGodScene(() => world, () => null).placeAt(0, 0), null);
});

test('frontières : entre deux territoires, une seule fois, jamais sur la mer ni vers l’inconnu', () => {
  const { store, edit, vael, group, set, view } = setup();
  const segments = (scene) => contoursOf(scene).borders.reduce((n, l) => n + l.points.length / 2 - (l.closed ? 0 : 1), 0);
  const god = () => createGodScene(() => store.doc, () => null);
  const both = segments(god());
  assert.equal(contoursOf(god()).borders.length, 2); // Vael | Orm | free lands
  assert.equal(segments(createPlayerScene(view)), both);
  // Neighbouring biome still in the fog: there is no telling that the country ends there.
  set(setFog(group.doc, biomeCells(7, -3), FOG.UNKNOWN));
  assert.equal(segments(createPlayerScene(view)), 0);
  set(setFog(group.doc, biomeCells(7, -3), FOG.GLIMPSED));
  assert.equal(segments(createPlayerScene(view)), both);
  // Unknown country: it blends in with the rest of the continent.
  set(setRevealed(vael.id, false));
  assert.ok(segments(createPlayerScene(view)) > 0);
  // A sea between the two.
  edit(paintCells(store.doc, biomeCells(7, -3), 'o'));
  assert.equal(segments(god()), 0);
});

test('côte retouchée hors biome : pas de frontière le long du rivage, et l’encart suit le biome voisin', () => {
  const { store, edit, group, set, where } = setup();
  const borders = () => contoursOf(createGodScene(() => store.doc, () => null)).borders;
  const before = borders();
  edit(paintCells(store.doc, [[-4, 0], [-4, 1]], 'p'));
  assert.deepEqual(borders(), before);
  assert.equal(where(-4, 0), 'unknown');
  set(setFog(group.doc, [[-4, 0]], FOG.GLIMPSED));
  assert.deepEqual(where(-4, 0), ['NOM-ALDEMAR', 'NOM-VAEL']);
  set(setFog(group.doc, biomeCells(0, 0), FOG.UNKNOWN)); // the neighbouring biome is no longer known: it no longer lends its name
  assert.equal(where(-4, 0), 'unknown');
});

test('un joueur redessine les tuiles dont le territoire change', () => {
  const { vael, set, view } = setup();
  const before = view();
  set(setRevealed(vael.id, false));
  const copy = structuredClone(before);
  const keys = applyViewPatch(copy, structuredClone(diffViews(before, view())));
  assert.deepEqual(copy, view());
  assert.ok(keys.includes('0,0'));
});

test('icônes : seules de petites images en points sont acceptées', () => {
  assert.ok(isIconSrc(PNG));
  for (const src of ['https://exemple.fr/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PHA+', `${PNG}" onerror="x`, `data:image/png;base64,${'A'.repeat(70000)}`, null]) assert.equal(isIconSrc(src), false);
  const world = createWorld('w');
  const icons = createIcons([{ name: 'Dragon', src: PNG }]);
  world.icons = { [icons[0].id]: icons[0], mauvaise: { id: 'mauvaise', name: 'x', src: 'javascript:alert(1)' } };
  const npc = { ...createPoi(0, 0, 'npc'), icon: icons[0].id }, lost = { ...createPoi(1, 0, 'npc'), icon: 'mauvaise' };
  world.pois = { [npc.id]: npc, [lost.id]: lost };
  const clean = parseDocument(JSON.stringify(world));
  assert.deepEqual(Object.keys(clean.icons), [icons[0].id]);
  assert.deepEqual([clean.pois[npc.id].icon, clean.pois[lost.id].icon], [icons[0].id, undefined]);
  const many = Object.fromEntries(createIcons(Array(MAX_ICONS + 5).fill({ name: '', src: PNG })).map((i) => [i.id, i]));
  assert.equal(Object.keys(parseDocument({ ...world, pois: {}, icons: many }).icons).length, MAX_ICONS);
});

test('icône d’un pion : envoyée au groupe seulement quand il sait tout, et sans son nom de fichier', () => {
  const { store, edit, group, set, view } = setup();
  const [icon, other] = createIcons([{ name: 'SECRET-traitre', src: PNG }, { name: 'SECRET-autre', src: PNG }]);
  const npc = { ...createPoi(0, 0, 'npc'), name: 'Maëlle', icon: icon.id };
  edit([...putIcons([icon, other]), { path: ['pois', npc.id], value: npc }]);
  for (const level of [0, 1]) {
    set(setKnown(npc.id, level));
    assert.equal(view().pois[npc.id].icon, undefined);
    assert.deepEqual(view().icons, {});
  }
  set(setKnown(npc.id, 2));
  assert.deepEqual(view().icons, { [icon.id]: PNG });
  assert.doesNotMatch(JSON.stringify(view()), /SECRET/);
  assert.equal(createPlayerScene(view).iconSrc(icon.id), PNG);
  edit(removeIcon(store.doc, icon.id));
  assert.deepEqual([store.doc.pois[npc.id].icon, view().icons], [undefined, {}]);
  store.undo();
  assert.equal(view().pois[npc.id].icon, icon.id);
  assert.ok(group.doc);
});

for (const { name, create } of EXAMPLES) {
  test(`exemple « ${name} » : chaque biome a son territoire, chaque pays son continent`, () => {
    const { world } = create();
    const used = new Set(Object.values(world.biomes).filter((b) => b.t !== 'i').map((b) => b.z));
    assert.equal(used.has(undefined), false);
    for (const { poi } of listTerritories(world)) assert.ok(used.has(poi.id) || Object.values(world.pois).some((p) => p.continent === poi.id), poi.name);
    assert.ok(Object.values(world.pois).filter((p) => p.type === 'country').every((p) => p.continent));
  });
}
