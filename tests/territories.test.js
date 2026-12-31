import test from 'node:test';
import assert from 'node:assert/strict';
import { createPoi, createWorld, editBiome, moveBiome, paintCells, placeBiome, recolorBiome, removePoi, retypePoi } from '../js/core/world.js';
import { fillTerritory, followTerrain, listTerritories, paintTerritory, readZones, strayLand, writeZones, zoneAt } from '../js/core/territories.js';
import { MAX_ICONS, createIcons, isIconSrc, putIcons, removeIcon } from '../js/core/custom-icons.js';
import { FOG, createCampaign, setAtlas, setFog, setKnown, setRevealed } from '../js/core/campaign.js';
import { applyViewPatch, diffViews, projectForPlayers } from '../js/core/projection.js';
import { buildContours } from '../js/core/contours.js';
import { parseDocument } from '../js/core/schema.js';
import { createStore } from '../js/core/store.js';
import { biomeCells } from '../js/core/biomes.js';
import { hexDisk } from '../js/core/hex.js';
import { IS_LAND, TERRAINS, terrainIndex } from '../js/core/terrain.js';
import { createGodScene, createPlayerScene } from '../js/render/scene.js';
import { EXAMPLES } from '../js/core/examples/index.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const contoursOf = (scene) => buildContours(scene.chunks(), (key) => scene.chunk(key));

/** Three interlocking biomes: Vael, Orm, then land that answers only to the continent. */
function setup() {
  const store = createStore(createWorld('w'));
  const edit = (ops) => store.transact('t', [...ops, ...followTerrain(store.doc, ops)]);
  const [land, vael, orm] = [['continent', 'NOM-ALDEMAR'], ['country', 'NOM-VAEL'], ['country', 'NOM-ORM']].map(([type, name], i) => ({ ...createPoi(i, 0, type), name }));
  for (const p of [land, vael, orm]) store.doc.pois[p.id] = p;
  for (const [q, r] of [[0, 0], [7, -3], [14, -6]]) edit(placeBiome(store.doc, q, r, 'p'));
  edit(fillTerritory(store.doc, 'continents', 0, 0, land.id));
  edit(paintTerritory(store.doc, 'countries', biomeCells(0, 0), vael.id));
  edit(paintTerritory(store.doc, 'countries', biomeCells(7, -3), orm.id));
  const group = createStore(createCampaign(store.doc, 'g'));
  const set = (ops) => group.transact('t', ops);
  set(setFog(group.doc, [...biomeCells(0, 0), ...biomeCells(7, -3), ...biomeCells(14, -6)], FOG.EXPLORED));
  const view = () => projectForPlayers(store.doc, group.doc);
  const where = (q, r) => { const p = createPlayerScene(view).placeAt(q, r); return p && (p.names.length ? p.names.map((n) => n.name) : p.where); };
  const zones = (q, r) => ['continents', 'countries'].map((layer) => zoneAt(store.doc, layer, q, r));
  return { store, edit, land, vael, orm, group, set, view, where, zones };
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
  assert.deepEqual([world.version, world.biomes, world.icons], [4, old.biomes, {}]);
});

test('monde de version 3 : chaque case garde le pays et le continent de son biome, côte retouchée comprise', () => {
  const [land, vael, alone] = [['continent', 'Aldémar'], ['country', 'Vael'], ['country', 'Orm']].map(([type, name]) => ({ ...createPoi(0, 0, type), name }));
  vael.continent = land.id;
  const base = createWorld('w');
  const { continents, countries, ...old } = {
    ...base, version: 3, pois: { [land.id]: land, [vael.id]: vael, [alone.id]: alone },
    biomes: { '0,0': { t: 'f', n: 'Bois', z: vael.id }, '7,-3': { t: 'p', z: land.id }, '14,-6': { t: 'p', z: alone.id }, '40,0': { t: 'p' }, '50,0': { t: 'p', z: 'constructor' } },
  };
  Object.assign(old.cells, Object.fromEntries(paintCells(base, [[-4, 0], [-6, 0], [-8, 0]], 'p').map(({ path, value }) => [path[1], value])));
  const world = parseDocument(JSON.stringify(old));
  const at = (q, r) => ['continents', 'countries'].map((layer) => zoneAt(world, layer, q, r));
  for (const c of biomeCells(0, 0)) assert.deepEqual(at(...c), [land.id, vael.id]);
  assert.deepEqual([at(7, -3), at(14, -6), at(40, 0), at(50, 0)], [[land.id, null], [null, alone.id], [null, null], [null, null]]);
  assert.deepEqual([at(-4, 0), at(-6, 0), at(-8, 0), at(-5, 0)], [[land.id, vael.id], [land.id, vael.id], [null, null], [null, null]]); // three cells away at most, never the sea
  assert.doesNotMatch(JSON.stringify(world), /"z"|"continent":|zonesInBiomes/);
  assert.deepEqual(parseDocument(JSON.stringify(world)), world);
});

test('une tuile de territoires s’écrit toujours de la même façon et se relit sans perte', () => {
  const zones = Array.from({ length: 37 }, (_, i) => (i % 5 ? `territoire${i}` : null));
  assert.deepEqual(readZones(writeZones(zones)), zones);
  assert.equal(writeZones(new Array(37).fill(null)), undefined);
  assert.deepEqual(writeZones(readZones({ ids: ['inutile', 'vael'], cells: '2'.repeat(37) })), { ids: ['vael'], cells: '1'.repeat(37) });
});

test('remplir : arrêté par la mer, les hauts-fonds, l’archipel et les pics ; les lacs laissent passer', () => {
  const { store, edit, land } = setup();
  const other = { ...createPoi(0, 0, 'continent'), name: 'Autre' };
  const cross = (terrain) => { // a wall across the whole middle biome
    edit([{ path: ['pois', other.id], value: other }]);
    edit(paintCells(store.doc, biomeCells(7, -3), terrain));
    edit(fillTerritory(store.doc, 'continents', 0, 0, other.id));
    const reached = zoneAt(store.doc, 'continents', 14, -6) === other.id;
    store.undo(); store.undo(); store.undo();
    return reached;
  };
  assert.deepEqual(['o', 'h', 'i', 'x', 'l', 't'].map(cross), [false, false, false, false, true, true]);
  assert.equal(fillTerritory(store.doc, 'continents', 60, 0, land.id), null); // at sea
  assert.deepEqual(fillTerritory(store.doc, 'continents', 0, 0, land.id), []); // already done
});

test('remplir : un massif entouré du même territoire le rejoint, un massif qui sépare deux terres reste à attribuer', () => {
  const { store, edit, land } = setup();
  edit(fillTerritory(store.doc, 'continents', 0, 0, null));
  edit(paintCells(store.doc, [[0, 0], [1, 0]], 'x'));
  edit(paintCells(store.doc, biomeCells(7, -3), 'x'));
  edit(fillTerritory(store.doc, 'continents', 2, 0, land.id));
  const at = (q, r) => zoneAt(store.doc, 'continents', q, r);
  assert.deepEqual([at(0, 0), at(1, 0), at(7, -3), at(14, -6)], [land.id, land.id, null, null]);
  assert.equal(strayLand(store.doc).count, 74);
  edit(fillTerritory(store.doc, 'continents', 14, -6, land.id)); // the other side: nothing else touches the range any more
  assert.equal(at(7, -3), land.id);
  assert.deepEqual(strayLand(store.doc), { count: 0, at: null });
});

test('un pays : frontière tracée au pinceau puis remplie, à cheval sur deux continents s’il le faut, et indépendant d’eux', () => {
  const { store, edit, land, vael, orm, zones } = setup();
  edit(fillTerritory(store.doc, 'countries', 0, 0, null));
  edit(fillTerritory(store.doc, 'countries', 7, -3, null));
  const ring = hexDisk(0, 0, 2).filter(([q, r]) => !hexDisk(0, 0, 1).some(([x, y]) => x === q && y === r));
  edit(paintTerritory(store.doc, 'countries', ring, vael.id));
  edit(fillTerritory(store.doc, 'countries', 0, 0, vael.id));
  assert.deepEqual([zones(0, 0), zones(3, 0)], [[land.id, vael.id], [land.id, null]]);
  const other = { ...createPoi(0, 0, 'continent'), name: 'Autre' };
  edit([{ path: ['pois', other.id], value: other }, ...paintTerritory(store.doc, 'continents', biomeCells(14, -6), other.id)]);
  edit(fillTerritory(store.doc, 'countries', 7, -3, orm.id)); // a fill stays within one continent…
  assert.deepEqual([zones(7, -3), zones(14, -6)], [[land.id, orm.id], [other.id, null]]);
  edit(paintTerritory(store.doc, 'countries', [[14, -6]], orm.id)); // … the brush does not
  assert.deepEqual(zones(14, -6), [other.id, orm.id]);
  assert.deepEqual(paintTerritory(store.doc, 'countries', [[60, 0]], orm.id), []); // the sea belongs to nobody
});

test('terrain modifié : la mer efface, une terre rejoint son seul voisin, entre deux continents elle attend ; tout s’annule d’un coup', () => {
  const { store, edit, land, vael, orm, zones } = setup();
  edit(paintCells(store.doc, [[0, 0]], 'o'));
  assert.deepEqual(zones(0, 0), [null, null]);
  store.undo();
  assert.deepEqual(zones(0, 0), [land.id, vael.id]);
  edit(paintCells(store.doc, [[-4, 0], [-5, 0]], 'p'));
  assert.deepEqual([zones(-4, 0), zones(-5, 0)], [[land.id, vael.id], [land.id, vael.id]]);
  edit(paintCells(store.doc, [[-6, 0]], 'i'));
  assert.deepEqual(zones(-6, 0), [null, null]); // an archipelago never joins by itself
  edit(paintCells(store.doc, [[0, 0]], 'x'));
  assert.deepEqual(zones(0, 0), [land.id, vael.id]); // changing one land for another changes nothing
  // A new biome against Vael and Orm: same continent, but no way to tell which country.
  const between = hexDisk(3, 1, 6).find((c) => { const ops = placeBiome(store.doc, ...c, 'p'); if (!ops.length) return false;
    const near = new Set(biomeCells(...c).flatMap((x) => hexDisk(...x, 1)).map((x) => zones(...x)[1]).filter(Boolean)); return near.size === 2; });
  edit(placeBiome(store.doc, ...between, 'p'));
  assert.deepEqual(zones(...between), [land.id, null]);
  store.undo();
  const other = { ...createPoi(0, 0, 'continent'), name: 'Autre' };
  edit([{ path: ['pois', other.id], value: other }, ...paintTerritory(store.doc, 'continents', biomeCells(7, -3), other.id)]);
  edit(placeBiome(store.doc, ...between, 'p'));
  assert.deepEqual(zones(...between), [null, null]);
  assert.equal(strayLand(store.doc).count, 37);
  assert.ok(orm.id);
});

test('territoires : un biome déplacé les emporte, recoloré ou renommé il les garde', () => {
  const { store, edit, land, vael, orm, zones } = setup();
  assert.deepEqual(Object.values(listTerritories(store.doc)).map((l) => l.map((p) => p.id)), [[land.id], [orm.id, vael.id]]);
  edit(recolorBiome(store.doc, '0,0', 'f'));
  edit(editBiome(store.doc, '0,0', { n: 'Bois-Noir' }));
  edit(moveBiome(store.doc, '0,0', -3, 0));
  assert.deepEqual(store.doc.biomes['-3,0'], { t: 'f', n: 'Bois-Noir' });
  for (const c of biomeCells(-3, 0)) assert.deepEqual(zones(...c), [land.id, vael.id]);
  assert.deepEqual(zones(3, 0), [null, null]); // the sea it left behind
  assert.deepEqual(parseDocument(JSON.stringify(store.doc)), store.doc);
});

test('supprimer un territoire, ou en changer la nature, ne laisse aucune référence, et s’annule d’un coup', () => {
  const { store, edit, land, vael, zones } = setup();
  const before = JSON.parse(JSON.stringify(store.doc));
  const back = () => { store.undo(); assert.deepEqual(JSON.parse(JSON.stringify(store.doc)), before); };
  edit(removePoi(store.doc, land.id));
  assert.doesNotMatch(JSON.stringify(store.doc), new RegExp(land.id));
  assert.deepEqual(zones(0, 0), [null, vael.id]);
  back();
  edit(retypePoi(store.doc, store.doc.pois[vael.id], 'region'));
  assert.deepEqual(zones(0, 0), [land.id, null]);
  back();
  edit(retypePoi(store.doc, store.doc.pois[land.id], 'country')); // still a territory: takes its cells along, where no country was
  assert.deepEqual([zones(14, -6), zones(0, 0)], [[null, land.id], [null, vael.id]]);
  back();
});

test('fichier : un territoire inexistant, ou rangé dans la mauvaise couche, est oublié', () => {
  const { store, land, vael } = setup();
  const dirty = JSON.parse(JSON.stringify(store.doc));
  const tile = (id) => ({ ids: [id], cells: '1'.repeat(37) });
  dirty.countries = { '0,0': tile('constructor'), '1,0': tile('inconnu1'), '2,0': tile(land.id), '3,0': { ids: [vael.id], cells: '1' }, '4,0': 'x', truc: tile(vael.id), '5,0': tile(vael.id) };
  dirty.continents = null;
  const clean = parseDocument(dirty);
  assert.deepEqual([clean.countries, clean.continents], [{ '5,0': tile(vael.id) }, {}]);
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
  set([...setRevealed(land.id, undefined), ...setRevealed(vael.id, undefined), ...setAtlas([])]);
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

test('rien d’inconnu ne part : ni territoire sous la brume, ni indice d’un territoire ignoré', () => {
  const { land, vael, orm, group, set, view } = setup();
  set(setFog(group.doc, biomeCells(7, -3), FOG.UNKNOWN));
  assert.doesNotMatch(JSON.stringify(view().chunks), new RegExp(orm.id)); // its name is known through the map, its cells are not
  const known = Object.values(view().chunks).flatMap((c) => [...(c.countries?.cells ?? '')].filter((x) => x !== '0')).length;
  assert.equal(known, 37);
  // An unknown country leaves exactly what a land without a country would.
  set(setRevealed(vael.id, false));
  assert.ok(Object.values(view().chunks).every((c) => !('countries' in c)));
  assert.match(JSON.stringify(view().chunks), new RegExp(land.id));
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
  test(`exemple « ${name} » : aucune terre sans continent, chaque territoire a des cases`, () => {
    const { world } = create();
    assert.equal(strayLand(world).count, 0);
    const used = new Set([world.continents, world.countries].flatMap((layer) => Object.values(layer).flatMap((tile) => tile.ids)));
    for (const poi of Object.values(listTerritories(world)).flat()) assert.ok(used.has(poi.id), poi.name);
    assert.deepEqual(parseDocument(JSON.stringify(world)), world);
  });
}
