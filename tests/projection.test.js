import test from 'node:test';
import assert from 'node:assert/strict';
import { applyViewPatch, diffViews, emptyView, keepKnowledge, projectForPlayers } from '../js/core/projection.js';
import { createWorld, createPoi } from '../js/core/world.js';
import { FOG, createCampaign, homeOf, setAtlas, setFog, setKnown, setMoved, setRevealed } from '../js/core/campaign.js';
import { createGodScene, createPlayerScene } from '../js/render/scene.js';
import { currentLevel, levelScales, levelWeights } from '../js/render/lod.js';
import { isId } from '../js/core/annotations.js';
import { parseDocument } from '../js/core/schema.js';
import { createStore } from '../js/core/store.js';
import { createAldemar } from '../js/core/examples/aldemar.js';

function setup() {
  const world = createWorld('SECRET-MONDE');
  world.biomes['0,0'] = { t: 'f', n: 'SECRET-BIOME', note: 'SECRET-NOTE-BIOME' };
  const city = { ...createPoi(0, 0, 'city'), name: 'Bourg', desc: 'public', note: 'SECRET-NOTE-POI' };
  const lair = { ...createPoi(1, 0, 'legend'), name: 'SECRET-REPAIRE', secret: true };
  world.pois = { [city.id]: city, [lair.id]: lair };
  world.annotations.aaaa = { id: 'aaaa', q: 0, r: 0, kind: 'note', text: 'SECRET-MJ', color: '#d8432f', author: '' };
  const store = createStore(createCampaign(world, 'Groupe'));
  Object.assign(store.doc.known, { [city.id]: 2, [lair.id]: 2 });
  store.doc.annotations.bbbb = { id: 'bbbb', q: 0, r: 0, kind: 'note', text: 'SECRET-CAMPAGNE', gmOnly: true, color: '#d8432f', author: '' };
  const view = () => projectForPlayers(world, store.doc);
  return { world, store, city, lair, view, set: (ops) => store.transact('t', ops) };
}

test('groupe en route : son pion est envoyé, pas le personnage qui l’attend à l’arrivée', () => {
  const { world, store, set } = setup(), npc = { ...createPoi(9, 0, 'npc'), name: 'SECRET-EMBUSCADE' };
  world.pois[npc.id] = npc;
  set(setFog(store.doc, [[0, 0], [9, 0]], FOG.EXPLORED));
  const from = { id: 'pion', q: 0, r: 0, kind: 'token', text: 'G', color: '#d8432f', author: '', sight: 2 }, to = { ...from, q: 9 };
  const { annotations } = Object.assign(store.doc, { annotations: { ...store.doc.annotations, pion: to } });
  const going = projectForPlayers(world, { ...store.doc, annotations: { ...annotations, pion: from } }, { annotations });
  assert.deepEqual([going.annotations.pion, going.pois[npc.id], 'bbbb' in going.annotations], [to, undefined, false]);
  assert.ok(projectForPlayers(world, store.doc).pois[npc.id]); // once it is there
});

test('trajet proposé : envoyé à tous, sans l’arrêt prévu par le MJ', () => {
  const { world, store } = setup(), pawn = { id: 'pion', q: 0, r: 0, kind: 'token', text: 'G', sight: 2 }, trail = { q: 0, r: 0, way: '000' };
  store.doc.annotations.pion = pawn;
  const plan = { n: 4, id: 'pion', by: 'Ana', stop: 2, explore: [[9, 9]], cells: [], before: pawn, after: { ...pawn, q: 3, trail } };
  const { meta } = projectForPlayers(world, store.doc, { plan });
  assert.deepEqual(meta.plan, { n: 4, id: 'pion', by: 'Ana', toward: undefined, trail });
  assert.equal('plan' in projectForPlayers(world, store.doc).meta, false);
  store.doc.annotations.pion = { ...pawn, gmOnly: true };
  assert.equal('plan' in projectForPlayers(world, store.doc, { plan }).meta, false);
});

test('sans exploration, les joueurs ne reçoivent rien', () => {
  const { view } = setup();
  assert.doesNotMatch(JSON.stringify(view()), /SECRET|Bourg/);
  assert.deepEqual([view().biomes, view().chunks], [{}, {}]);
});

test('passage aux continents : le réglage du monde est transmis, et rien si le MJ n’a rien choisi', () => {
  const { world, view } = setup();
  const before = view();
  assert.deepEqual(before.meta, { name: 'Groupe' });
  world.overview = 4.2;
  const patch = diffViews(before, view());
  assert.deepEqual(patch, { set: {}, del: {}, meta: { name: 'Groupe', overview: 4.2 } });
  applyViewPatch(before, structuredClone(patch));
  assert.equal(createPlayerScene(() => before).overview(), 4.2);
  for (const wrong of ['4', NaN, 0, -3, 60, null]) assert.equal(createPlayerScene(() => ({ ...before, meta: { overview: wrong } })).overview(), undefined);
});

test('passage aux continents : relu du fichier, une valeur illisible rend le réglage habituel', () => {
  const read = (overview) => parseDocument(JSON.stringify({ ...createWorld('M'), overview }));
  assert.equal(read(4.2).overview, 4.2);
  for (const wrong of [undefined, null, '4', 0, 60, {}]) assert.equal('overview' in read(wrong), false);
});

test('passage aux continents : chaque bouton mène à son niveau, quel que soit le réglage', () => {
  assert.deepEqual(levelScales(), [26, 6, 1.5]);
  assert.deepEqual([currentLevel(2.75), currentLevel(2.74)], [1, 2]);
  for (const overview of [undefined, 2.3, 3, 4.2, 6]) {
    const scales = levelScales(overview);
    assert.deepEqual(scales.map((s) => currentLevel(s, overview)), [0, 1, 2]);
    const pure = scales.map((s) => levelWeights(s, overview)).map(({ cells, biomes, continents }) => [cells, biomes, continents]);
    assert.deepEqual(pure, [[1, 1, 0], [0, 1, 0], [0, 0, 1]]); // no level in the middle of a fade
  }
});

test('case aperçue : terrain seul, sans lieu ni nom de biome', () => {
  const { view, set, store } = setup();
  set(setFog(store.doc, [[0, 0]], FOG.GLIMPSED));
  assert.equal(view().chunks['0,0'].s.replaceAll('.', ''), 'f');
  assert.doesNotMatch(JSON.stringify(view()), /SECRET|Bourg/);
});

test('case explorée : lieux publics seulement, jamais les notes du MJ', () => {
  const { view, set, store, city, lair } = setup();
  set(setFog(store.doc, [[0, 0], [1, 0]], FOG.EXPLORED));
  assert.deepEqual(Object.keys(view().pois), [city.id]);
  assert.doesNotMatch(JSON.stringify(view()), /SECRET-(NOTE|MJ|CAMPAGNE|REPAIRE|MONDE)/);
  set(setRevealed(lair.id, true));
  assert.ok(view().pois[lair.id]);
});

test('le nombre de cases connues est le seul terrain transmis', () => {
  const { view, set, store } = setup();
  set(setFog(store.doc, [[0, 0], [0, 1]], FOG.EXPLORED));
  const text = Object.values(view().chunks).map((b) => b.s).join('');
  assert.equal(text.replaceAll('.', '').length, 2);
});

test('les différences reconstruisent exactement la vue', () => {
  const { world, campaigns } = createAldemar();
  const a = projectForPlayers(world, campaigns[0]);
  const b = projectForPlayers(world, campaigns[1]);
  const copy = structuredClone(a);
  applyViewPatch(copy, structuredClone(diffViews(a, b)));
  assert.deepEqual(copy, b);
  assert.equal(diffViews(a, structuredClone(a)), null);
  applyViewPatch(copy, diffViews(b, emptyView()));
  assert.deepEqual(copy, emptyView());
});

test('carte des continents : une silhouette sans terrain, que le MJ peut retirer', () => {
  const { view, set, store, world } = setup();
  assert.equal(Object.keys(view().atlas).length, 1);
  assert.ok(Object.values(view().atlas)[0].every(Number.isInteger));
  assert.deepEqual([view().biomes, view().chunks], [{}, {}]);
  world.cells['5,5'] = `p${'.'.repeat(36)}`; // islet: too small, it remains to be discovered
  assert.equal(Object.keys(view().atlas).length, 1);
  set(setAtlas([]));
  assert.deepEqual(view().atlas, {});
});

test('noms de continents et de pays : donnés avec la carte, sauf ceux tenus secrets', () => {
  const { view, set, world, store } = setup();
  const land = { ...createPoi(0, 0, 'continent'), name: 'Aldémar', note: 'SECRET-NOTE' };
  const lost = { ...createPoi(2, 0, 'country'), name: 'SECRET-ROYAUME', secret: true };
  const region = { ...createPoi(1, 1, 'region'), name: 'SECRET-REGION' };
  Object.assign(world.pois, { [land.id]: land, [lost.id]: lost, [region.id]: region });
  assert.deepEqual(Object.keys(view().pois), [land.id]);
  assert.doesNotMatch(JSON.stringify(view()), /SECRET/);
  set(setRevealed(lost.id, true));
  assert.ok(view().pois[lost.id]);
  set(setAtlas([]));
  assert.equal(view().pois[land.id], undefined);
  assert.deepEqual(store.doc.atlas, []);
});

test('visibilité au zoom : transmise au groupe, sans jamais révéler un lieu inconnu', () => {
  const { view, set, store, city, world } = setup();
  world.pois[city.id] = { ...city, rank: 1 };
  assert.equal(view().pois[city.id], undefined);
  set(setFog(store.doc, [[0, 0]], FOG.EXPLORED));
  assert.equal(view().pois[city.id].rank, 1);
  assert.equal(parseDocument(JSON.stringify(world)).pois[city.id].rank, 1);
  world.pois[city.id].rank = 9;
  assert.equal('rank' in parseDocument(JSON.stringify(world)).pois[city.id], false);
});

test('un lieu ordinaire peut être caché à un groupe malgré l’exploration, puis montré', () => {
  const { view, set, store, city } = setup();
  set(setFog(store.doc, [[0, 0]], FOG.EXPLORED));
  assert.ok(view().pois[city.id]);
  set(setRevealed(city.id, false));
  assert.doesNotMatch(JSON.stringify(view()), /Bourg/);
  assert.equal(parseDocument(JSON.stringify(store.doc)).revealed[city.id], false);
  set(setRevealed(city.id, undefined));
  assert.ok(view().pois[city.id]);
});

test('personnage déplacé : pour ce groupe seulement, et soumis à la brume de sa nouvelle case', () => {
  const { view, set, store, world, city } = setup();
  const npc = { ...createPoi(0, 0, 'npc'), name: 'Maëlle', shared: false };
  world.pois[npc.id] = npc;
  set(setFog(store.doc, [[0, 0], [2, 0]], FOG.EXPLORED));
  set(setMoved(npc.id, { q: 2, r: 0 }));
  assert.equal(view().pois[npc.id].q, 2);
  assert.equal(world.pois[npc.id].q, 0);
  assert.equal(projectForPlayers(world, { ...createCampaign(world, 'Autre'), fog: store.doc.fog }).pois[npc.id].q, 0);
  assert.deepEqual(parseDocument(JSON.stringify(store.doc)).moved, { [npc.id]: { q: 2, r: 0 } });
  set(setMoved(npc.id, { q: 9, r: 9 })); // gone into the fog: the party loses sight of it
  assert.doesNotMatch(JSON.stringify(view()), /Maëlle/);
  set(setMoved(city.id, { q: 2, r: 0 })); // a place does not move in a campaign
  assert.equal(view().pois[city.id].q, 0);
});

test('personnage déplacé : le MJ garde la trace de sa position du monde, le groupe n’en reçoit rien', () => {
  const { view, set, store, world, city } = setup();
  const npc = { ...createPoi(-7, 0, 'npc'), name: 'Maëlle', shared: false };
  world.pois[npc.id] = npc;
  const seen = (id) => createGodScene(() => world, () => store.doc).pois().find((p) => p.id === id);
  set(setFog(store.doc, [[2, 0]], FOG.EXPLORED));
  assert.equal('home' in seen(npc.id), false);
  set([...setMoved(npc.id, { q: 2, r: 0 }), ...setMoved(city.id, { q: 2, r: 0 })]);
  assert.deepEqual([seen(npc.id).q, seen(npc.id).home], [2, { q: -7, r: 0 }]);
  assert.equal('home' in seen(city.id), false); // a place has only one position
  assert.doesNotMatch(JSON.stringify(view()), /home|-7/);
  world.pois[npc.id] = { ...npc, q: 2 }; // the world catches up with the party: nothing left to show
  assert.equal(homeOf(world.pois[npc.id], store.doc), null);
});

test('naufragés : sans carte des continents, explorer n’apprend ni le continent ni le pays', () => {
  const { view, set, store, world } = setup();
  for (const type of ['continent', 'country']) { const p = { ...createPoi(0, 0, type), name: `NOM-${type}` }; world.pois[p.id] = p; }
  set(setAtlas([]));
  set(setFog(store.doc, [[0, 0]], FOG.EXPLORED));
  assert.doesNotMatch(JSON.stringify(view()), /NOM-/);
  assert.deepEqual(view().atlas, {});
  assert.deepEqual(parseDocument(JSON.stringify(store.doc)).atlas, []);
});

test('identifiants : un nom hérité d’Object est refusé', () => {
  assert.equal(isId('constructor'), false);
  assert.equal(isId('abcd1234'), true);
});

test('personnage : perdu de vue hors de portée du pion ; un lieu, lui, reste connu', () => {
  const { view, set, store, world, city } = setup();
  const npc = { ...createPoi(1, 0, 'npc'), shared: false, name: 'Maëlle' };
  world.pois[npc.id] = npc;
  const pawnAt = (q, sight = 2) => set([{ path: ['annotations', 'pion'], value: { id: 'pion', q, r: 0, kind: 'token', text: '', color: '#d8432f', author: '', sight } }]);
  const sees = (id) => id in view().pois;
  pawnAt(0);
  assert.equal(sees(npc.id), false); // within range, but the fog has not been lifted
  set(setFog(store.doc, [[0, 0], [1, 0], [2, 0]], FOG.EXPLORED));
  assert.equal(sees(npc.id), true);
  pawnAt(3); assert.equal(sees(npc.id), true); // edge of the range
  pawnAt(4); assert.equal(sees(npc.id), false); // the party moves away
  assert.doesNotMatch(JSON.stringify(view()), /Maëlle/);
  assert.equal(sees(city.id), true);
  pawnAt(4, 3); assert.equal(sees(npc.id), true); // range extended
  pawnAt(0); set(setMoved(npc.id, { q: 2, r: 0 })); assert.equal(sees(npc.id), true);
  set(setFog(store.doc, [[5, 0]], FOG.EXPLORED));
  set(setMoved(npc.id, { q: 5, r: 0 })); assert.equal(sees(npc.id), false); // this time the character moves away, onto a cell that is explored nonetheless
  set(setRevealed(npc.id, true)); assert.equal(sees(npc.id), true); // the GM's decision
});

test('pion découvert : « ? » sans rien trahir, puis type, puis tout', () => {
  const { view, set, store, city, world } = setup();
  const npc = { ...createPoi(1, 0, 'enemy'), name: 'NOM', desc: 'DESC' };
  world.pois[npc.id] = npc;
  set(setKnown(city.id, undefined));
  set(setFog(store.doc, [[0, 0], [1, 0]], FOG.EXPLORED));
  assert.deepEqual(view().pois[npc.id], { id: npc.id, q: 1, r: 0, type: 'unknown-character', name: '', desc: '' });
  assert.equal(view().pois[city.id].type, 'unknown-place');
  assert.doesNotMatch(JSON.stringify(view()), /NOM|DESC|enemy|city|Bourg/);
  set(setKnown(npc.id, 1));
  assert.deepEqual([view().pois[npc.id].type, view().pois[npc.id].name], ['enemy', '']);
  assert.doesNotMatch(JSON.stringify(view()), /NOM|DESC/);
  set(setKnown(npc.id, 2));
  assert.deepEqual([view().pois[npc.id].name, view().pois[npc.id].desc], ['NOM', 'DESC']);
});

test('un personnage identifié, perdu de vue puis retrouvé, est reconnu', () => {
  const { view, set, store, world } = setup();
  const npc = { ...createPoi(1, 0, 'npc'), name: 'Maëlle' };
  world.pois[npc.id] = npc;
  const pawnAt = (q) => set([{ path: ['annotations', 'pion'], value: { id: 'pion', q, r: 0, kind: 'token', text: '', color: '#d8432f', author: '', sight: 2 } }]);
  set(setFog(store.doc, [[1, 0]], FOG.EXPLORED));
  pawnAt(0); assert.equal(view().pois[npc.id].name, '');
  set(setKnown(npc.id, 2));
  pawnAt(9); assert.equal(view().pois[npc.id], undefined);
  pawnAt(0); assert.equal(view().pois[npc.id].name, 'Maëlle');
});

test('indice dans la brume : « ? » par défaut ; reconnu au premier regard : identifié d’office, sauf avis contraire', () => {
  const { view, set, city, world } = setup();
  set(setKnown(city.id, undefined));
  set(setRevealed(city.id, true));
  assert.equal(view().pois[city.id].type, 'unknown-place');
  world.pois[city.id] = { ...city, obvious: true };
  assert.equal(view().pois[city.id].name, 'Bourg');
  assert.equal(parseDocument(JSON.stringify(world)).pois[city.id].obvious, true);
  set(setKnown(city.id, 0));
  assert.equal(view().pois[city.id].type, 'unknown-place');
});

test('campagne de version 1 : ce qui était découvert reste identifié, le reste sera « ? »', () => {
  const { world, store, city, lair } = setup();
  const npc = { ...createPoi(2, 0, 'npc'), name: 'Loin' };
  const far = { ...createPoi(9, 9, 'city'), name: 'Inconnue' };
  Object.assign(world.pois, { [npc.id]: npc, [far.id]: far });
  store.transact('t', setFog(store.doc, [[0, 0], [1, 0], [2, 0]], FOG.EXPLORED));
  const { known, ...old } = structuredClone(store.doc);
  old.version = 1;
  old.annotations.pion = { id: 'pion', q: 30, r: 0, kind: 'token', text: '', color: '#d8432f', author: '', sight: 2 };
  const campaign = parseDocument(JSON.stringify(old));
  assert.equal(parseDocument(JSON.stringify(campaign)).legacy, true); // kept until the world is opened
  keepKnowledge(world, campaign);
  assert.deepEqual(campaign.known, { [city.id]: 2, [npc.id]: 2 });
  assert.equal('legacy' in campaign, false);
  assert.equal(lair.id in campaign.known, false);
});

test('les types « inconnus » ne sont pas acceptés dans un fichier', () => {
  const { world, city } = setup();
  world.pois[city.id].type = 'unknown-place';
  assert.equal(city.id in parseDocument(JSON.stringify(world)).pois, false);
});

test('biomes : la limite est donnée entre cases connues, sans trahir le centre ni l’étendue', () => {
  const { view, set, store, world } = setup();
  world.biomes['7,-3'] = { t: 'f', n: 'VOISIN' };
  set(setFog(store.doc, [[3, 0]], FOG.EXPLORED));
  set(setFog(store.doc, [[4, 0]], FOG.GLIMPSED));
  const text = JSON.stringify({ chunks: view().chunks, biomes: view().biomes });
  assert.doesNotMatch(text, /VOISIN|7,-3/); // terrain only: no name
  assert.match(text, /SECRET-BIOME/);       // explored cell: the name is given
  const aliases = new Set(Object.values(view().chunks).flatMap((c) => c.a ?? []));
  assert.equal(aliases.size, 2);
  const marked = Object.values(view().chunks).map((c) => c.o ?? '').join('').replaceAll('0', '');
  assert.equal(marked.length, 2); // nothing about the 72 other cells
});

test('« Sur la carte » : au zoom Continents seulement, puis partout une fois sa case explorée', () => {
  const { world, view, set, store, city, lair } = setup();
  lair.type = 'dungeon';
  set(setRevealed(lair.id, 'map')); // a secret place, too: the GM's decision comes first
  assert.deepEqual(Object.keys(view().pois), [lair.id]);
  assert.equal(view().pois[lair.id].chart, 'only');
  assert.deepEqual(view().chunks, {}); // nothing about the terrain around it
  set(setKnown(lair.id, 0));
  assert.deepEqual([view().pois[lair.id].type, view().pois[lair.id].name], ['unknown-place', '']);
  assert.doesNotMatch(JSON.stringify(view()), /SECRET|dungeon/);
  const gm = createGodScene(() => world, () => store.doc).pois().find((p) => p.id === lair.id);
  assert.deepEqual([gm.chart, gm.distant, gm.hidden], ['also', true, undefined]); // the GM keeps it at every zoom
  set(setFog(store.doc, [[1, 0]], FOG.GLIMPSED));
  assert.equal(view().pois[lair.id].chart, 'only');
  set(setFog(store.doc, [[1, 0]], FOG.EXPLORED));
  assert.equal(view().pois[lair.id].chart, 'also');
  assert.equal(parseDocument(JSON.stringify(store.doc)).revealed[lair.id], 'map');
  set(setRevealed(city.id, true));
  assert.equal('chart' in view().pois[city.id], false);
});

test('« Sur la carte » : sans effet sur un personnage ni sur un nom', () => {
  const { world, view, set } = setup();
  const npc = createPoi(2, 0, 'npc'), land = { ...createPoi(3, 0, 'continent'), name: 'SECRET-TERRE', secret: true };
  Object.assign(world.pois, { [npc.id]: npc, [land.id]: land });
  set([...setRevealed(npc.id, 'map'), ...setRevealed(land.id, 'map')]);
  assert.deepEqual(view().pois, {});
});

test('note attachée : envoyée seulement avec un pion visible dont le groupe sait tout', () => {
  const { view, set, store, city } = setup();
  const note = { id: 'notea', on: city.id, q: 9, r: 9, kind: 'note', text: 'SECRET-PRIX', color: '#2276b8', author: 'Ana' };
  const has = () => JSON.stringify(view()).includes('SECRET-PRIX');
  set([{ path: ['annotations', 'notea'], value: note }]);
  assert.equal(has(), false); // not visible
  assert.deepEqual(view().annotations, {});
  set(setFog(store.doc, [[0, 0]], FOG.EXPLORED));
  assert.deepEqual([view().annotations.notea.q, view().annotations.notea.r], [0, 0]); // where the token is now
  for (const level of [0, 1]) { set(setKnown(city.id, level)); assert.equal(has(), false); assert.equal('notes' in view().pois[city.id], false); }
  set(setKnown(city.id, 2)); assert.equal(has(), true);
  set(setRevealed(city.id, false)); assert.equal(has(), false);
  assert.ok(store.doc.annotations.notea); // kept: it comes back with the token
  set(setRevealed(city.id, 'map')); assert.equal(has(), true);
  set([{ path: ['annotations', 'notea'], value: { ...note, gmOnly: true } }]); assert.equal(has(), false);
  set([{ path: ['annotations', 'notea'], value: { ...note, on: 'disparu' } }]); assert.equal(has(), false); // the token was deleted
});

test('note attachée : sur la carte, elle se lit avec son pion ; elle survit au fichier de campagne', () => {
  const { world, view, set, store, city } = setup();
  const note = { id: 'notea', on: city.id, q: 0, r: 0, kind: 'note', text: 'Cher', color: '#2276b8', author: 'Ana' };
  set([...setFog(store.doc, [[0, 0]], FOG.EXPLORED), { path: ['annotations', 'notea'], value: note }]);
  for (const scene of [createPlayerScene(view), createGodScene(() => world, () => store.doc)]) {
    assert.equal(scene.annotations().some((a) => a.id === 'notea'), false);
    assert.deepEqual(scene.notesOn(city.id).map((a) => a.text), ['Cher']);
    assert.equal(scene.pois().find((p) => p.id === city.id).noted, 1);
  }
  const file = { ...store.doc, annotations: { notea: { ...note, kind: 'token', sight: 3 } } }; // cannot pass for the party token
  assert.deepEqual(parseDocument(JSON.stringify(file)).annotations.notea, note);
  const old = parseDocument(JSON.stringify({ ...store.doc, version: 3 }));
  assert.equal(old.version, 4);
  assert.throws(() => parseDocument(JSON.stringify({ ...store.doc, version: 5 }))); // what a 1.16 page does with version 4
});
