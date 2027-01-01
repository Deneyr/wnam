import { VERSION } from '../js/version.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRS, hexDisk, hexDistance, hexLine, hexToWorld, worldToHex } from '../js/core/hex.js';
import { CHUNK_CELLS, NEIGHBORS, OFFSETS, chunkCell, chunkCenter, cellToChunk, worldToLattice } from '../js/core/chunks.js';
import { createStore } from '../js/core/store.js';
import { NO_TOUCH, createPoi, createWorld, editBiome, moveBiome, paintCells, placeBiome, recolorBiome, removeBiome, terrainAt } from '../js/core/world.js';
import { biomeCells, findBiome, findSpot, fits, indexBiomes, readChunk, worldChunks } from '../js/core/biomes.js';
import { readFileSync } from 'node:fs';
import { buildContours, simplifyLine } from '../js/core/contours.js';
import { clipLoop, visitVisible } from '../js/core/clip.js';
import { FOG, createCampaign, cellsToReveal, fogAt, pawnReach, setFog, setFogAreas } from '../js/core/campaign.js';
import { FileError, parseDocument } from '../js/core/schema.js';
import { EXAMPLES } from '../js/core/examples/index.js';
import { createAldemar } from '../js/core/examples/aldemar.js';
import { projectForPlayers } from '../js/core/projection.js';
import { createGodScene, createPlayerScene } from '../js/render/scene.js';

const run = (store, ops) => store.transact('test', ops);

test('conversion case → monde → case', () => {
  for (const [q, r] of hexDisk(5, -9, 12)) assert.deepEqual(worldToHex(...hexToWorld(q, r)), [q, r]);
});

test('les tuiles pavent le plan sans trou ni chevauchement', () => {
  const seen = new Set();
  for (const [a, b] of hexDisk(0, 0, 3)) {
    for (let i = 0; i < CHUNK_CELLS; i++) {
      const [q, r] = chunkCell(a, b, i);
      assert.ok(!seen.has(`${q},${r}`), 'chevauchement');
      seen.add(`${q},${r}`);
      assert.deepEqual(cellToChunk(q, r), { a, b, i });
    }
  }
  for (const [q, r] of hexDisk(0, 0, 14)) assert.ok(seen.has(`${q},${r}`), 'trou');
});

test('deux tuiles voisines ont des centres à 7 cases', () => {
  for (const [a, b] of DIRS) assert.equal(hexDistance(...chunkCenter(a, b)), 7);
});

test('la table des voisins est exacte', () => {
  OFFSETS.forEach(([q, r], i) => DIRS.forEach(([dq, dr], d) => {
    const { da, db, j } = NEIGHBORS[i * 6 + d];
    assert.deepEqual(chunkCell(da, db, j), [q + dq, r + dr]);
  }));
});

test('coordonnées de réseau', () => {
  const [a, b] = worldToLattice(...hexToWorld(...chunkCenter(4, -6)));
  assert.ok(Math.abs(a - 4) < 1e-9 && Math.abs(b + 6) < 1e-9);
});

test('une ligne de cases est continue', () => {
  const line = hexLine(-3, 8, 9, -4);
  for (let i = 1; i < line.length; i++) {
    assert.equal(hexDistance(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]), 1);
  }
});

test('une case hérite du biome, se retouche, puis revient au biome', () => {
  const store = createStore(createWorld('w'));
  run(store, placeBiome(store.doc, 0, 0, 'f'));
  assert.equal(terrainAt(store.doc, 1, 1), 'f');
  run(store, paintCells(store.doc, [[1, 1]], 'l'));
  assert.equal(terrainAt(store.doc, 1, 1), 'l');
  assert.equal(terrainAt(store.doc, 0, 1), 'f');
  run(store, paintCells(store.doc, [[1, 1]], null));
  assert.equal(terrainAt(store.doc, 1, 1), 'f');
});

test('annuler et rétablir, y compris un geste fusionné', () => {
  const store = createStore(createWorld('w'));
  const before = JSON.stringify(store.doc);
  for (let a = 0; a < 5; a++) store.transact('peindre', placeBiome(store.doc, 7 * a, 0, 'p'), { merge: 'geste' });
  const after = JSON.stringify(store.doc);
  store.undo();
  assert.equal(JSON.stringify(store.doc), before);
  store.redo();
  assert.equal(JSON.stringify(store.doc), after);
  assert.equal(store.canRedo, false);
});

test('une modification sans effet ne crée pas d’étape', () => {
  const store = createStore(createWorld('w'));
  run(store, placeBiome(store.doc, 0, 0, 'f'));
  assert.equal(run(store, recolorBiome(store.doc, '0,0', 'f')), false);
});

test('brouillard : trois états, et rien de stocké quand tout est caché', () => {
  const store = createStore(createCampaign(createWorld('w'), 'g'));
  run(store, setFog(store.doc, hexDisk(0, 0, 4), FOG.EXPLORED));
  assert.equal(fogAt(store.doc, 0, 4), 2);
  assert.equal(fogAt(store.doc, 0, 5), 0);
  run(store, setFog(store.doc, hexDisk(0, 0, 4), FOG.UNKNOWN));
  assert.deepEqual(store.doc.fog, {});
});

test('portée d’un pion : seules les cases non explorées sont proposées', () => {
  const store = createStore(createCampaign(createWorld('w'), 'g'));
  const pawn = { q: 2, r: -1, sight: 2 };
  assert.equal(cellsToReveal(store.doc, pawn).explore.length, 19);
  run(store, setFog(store.doc, hexDisk(2, -1, 2), FOG.GLIMPSED));
  assert.equal(cellsToReveal(store.doc, pawn).explore.length, 19); // glimpsed is not explored
  run(store, setFog(store.doc, hexDisk(2, -1, 1), FOG.EXPLORED));
  assert.equal(cellsToReveal(store.doc, pawn).explore.length, 12);
  assert.equal(cellsToReveal(store.doc, { q: 2, r: -1 }).explore.length, 0);
});

test('portée de terrain : une couronne en terrain seul, sans jamais dégrader ce qui est exploré', () => {
  const store = createStore(createCampaign(createWorld('w'), 'g'));
  assert.equal(cellsToReveal(store.doc, { q: 0, r: 0, sight: 2 }).glimpse.length, 0);
  run(store, setFog(store.doc, [[4, 0]], FOG.EXPLORED));
  const { explore, glimpse } = cellsToReveal(store.doc, { q: 0, r: 0, sight: 2, glimpse: 2 });
  assert.equal(explore.length, 19);
  assert.equal(glimpse.length, 61 - 19 - 1);
  run(store, setFogAreas(store.doc, [[glimpse, FOG.GLIMPSED], [explore, FOG.EXPLORED]]));
  assert.deepEqual([[0, 0], [2, 0], [3, 0], [4, 0], [0, 4], [5, 0]].map(([q, r]) => fogAt(store.doc, q, r)), [2, 2, 1, 2, 1, 0]);
});

test('portées du pion : exploration et terrain ne se recouvrent pas', () => {
  const { explore, glimpse } = pawnReach({ q: 3, r: -2, sight: 2, glimpse: 1 });
  assert.deepEqual([explore.length, glimpse.length], [19, 18]);
  assert.equal(new Set([...explore, ...glimpse].map(String)).size, 37);
  assert.deepEqual(pawnReach({ q: 0, r: 0, sight: 1 }).glimpse, []);
});

test('contours : un biome isolé donne une côte fermée ; un lac en ajoute une', () => {
  const world = createWorld('w');
  world.biomes['0,0'] = { t: 'p' };
  const scene = () => createGodScene(() => world, () => null);
  let c = contoursOf(scene());
  assert.equal(c.land.length, 1);
  assert.equal(c.land[0].closed, true);
  assert.equal(c.land[0].points.length / 2, 6 * (2 * 3 + 1)); // perimeter of a hexagon of radius 3
  world.cells['0,0'] = NO_TOUCH.split('').map((c, i) => (i === cellToChunk(0, 0).i ? 'l' : c)).join('');
  c = contoursOf(scene());
  assert.deepEqual(c.land.map((l) => l.points.length / 2).sort((a, b) => a - b), [6, 42]);
});

test('contours : pas de côte dessinée entre la terre connue et l’inconnu', () => {
  const world = createWorld('w');
  world.biomes['0,0'] = { t: 'p' };
  const store = createStore(createCampaign(world, 'g'));
  run(store, setFog(store.doc, [[0, 0]], FOG.EXPLORED));
  const view = projectForPlayers(world, store.doc);
  const c = contoursOf(createPlayerScene(() => view));
  assert.equal(c.coast.length, 0);
  assert.equal(c.known.length, 1);
});

test('simplification : moins de points, jamais de ligne cassée', () => {
  const { world } = createAldemar();
  const { land } = contoursOf(createGodScene(() => world, () => null));
  const big = land.reduce((m, l) => (l.points.length > m.points.length ? l : m));
  const small = simplifyLine(big, 4);
  assert.ok(small.points.length < big.points.length / 3);
  assert.ok(small.points.length >= 6);
});

test('fichiers : aller-retour fidèle', () => {
  const { world, campaigns } = createAldemar();
  assert.deepEqual(parseDocument(JSON.stringify(world)), world);
  assert.deepEqual(parseDocument(JSON.stringify(campaigns[0])), campaigns[0]);
});

test('fichiers : entrées invalides refusées ou nettoyées', () => {
  assert.throws(() => parseDocument('{'), FileError);
  assert.throws(() => parseDocument('{"format":"autre"}'), FileError);
  assert.throws(() => parseDocument({ ...createWorld('w'), version: 99 }), /plus récente/);
  const dirty = { ...createWorld('w'),
    biomes: { '0,0': { t: '?' }, x: { t: 'p' }, '1,1': { t: 'p' }, '3,1': { t: 'f' }, '8,1': { t: 'f' } },
    cells: { '0,0': 'court', '1,1': NO_TOUCH, '2,2': `${'?'.repeat(37)}`, '3,3': `f${NO_TOUCH.slice(1)}` },
    pois: { abcd: { id: 'abcd', q: 'NaN', r: 0, type: 'city' } } };
  const clean = parseDocument(dirty);
  assert.deepEqual(clean.biomes, { '1,1': { t: 'p' }, '8,1': { t: 'f' } }); // "3,1" overlapped "1,1"
  assert.deepEqual(clean.cells, { '3,3': `f${NO_TOUCH.slice(1)}` });
  assert.deepEqual(clean.pois, {});
});

test('découpe : l’aire visible d’un contour est conservée, le reste disparaît', () => {
  const square = { points: [0, 0, 10, 0, 10, 10, 0, 10], closed: true, x0: 0, y0: 0, x1: 10, y1: 10 };
  const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a / 2); };
  assert.equal(area(clipLoop(square, { x0: 5, y0: 5, x1: 20, y1: 8 })), 15);
  assert.equal(area(clipLoop(square, { x0: 2, y0: 2, x1: 4, y1: 4 })), 4); // screen entirely inland
  assert.equal(clipLoop(square, { x0: 20, y0: 0, x1: 30, y1: 9 }).length, 0);
  const seen = [];
  visitVisible(square, { x0: -1, y0: 4, x1: 1, y1: 6 }, (x, y) => seen.push([x, y]));
  assert.deepEqual(seen, [[0, 10], [0, 0]]);
});

const contoursOf = (scene) => buildContours(scene.chunks(), (key) => scene.chunk(key));

test('la version affichée est celle de package.json', async () => {
  const { default: pkg } = await import('../package.json', { with: { type: 'json' } });
  assert.equal(pkg.version, VERSION);
});

/** The GM's map: 11 biomes on the same cell grid, without forming a tiling. */
const REAL_MAP = [[0, 0], [-11, 10], [-4, 7], [-15, 17], [-8, 14], [-12, 21], [-4, 17], [0, 20], [-9, 25], [-4, 27], [-13, 32]];

test('biomes libres : la carte réelle du MJ se pose à l’identique', () => {
  const store = createStore(createWorld('w'));
  for (const [q, r] of REAL_MAP) assert.equal(run(store, placeBiome(store.doc, q, r, 'f')), true, `${q},${r}`);
  assert.equal(Object.keys(store.doc.biomes).length, 11);
  assert.deepEqual(parseDocument(JSON.stringify(store.doc)), store.doc);
  // Reading by tiles and reading cell by cell give the same world.
  const index = indexBiomes(store.doc.biomes);
  let land = 0;
  for (const key of worldChunks(store.doc)) {
    const [a, b] = key.split(',').map(Number);
    readChunk(store.doc, index, a, b).code.forEach((code, i) => {
      assert.equal(code, terrainAt(store.doc, ...chunkCell(a, b, i)));
      if (code === 'f') land++;
    });
  }
  assert.equal(land, 11 * 37);
});

test('chevauchement interdit ; la place proposée est toujours libre et la plus proche', () => {
  const store = createStore(createWorld('w'));
  run(store, placeBiome(store.doc, 0, 0, 'f'));
  assert.deepEqual(placeBiome(store.doc, 6, 0, 'p'), []);
  for (const [q, r] of hexDisk(0, 0, 12)) {
    const free = findSpot(store.doc.biomes, q, r);
    const snapped = findSpot(store.doc.biomes, q, r, { magnet: true });
    assert.ok(fits(store.doc.biomes, ...free) && fits(store.doc.biomes, ...snapped));
    if (fits(store.doc.biomes, q, r)) assert.deepEqual(free, [q, r]); // exactly under the cursor
  }
});

test('aimant (Maj) : à deux cases près, le biome s’emboîte avec son voisin', () => {
  const store = createStore(createWorld('w'));
  run(store, placeBiome(store.doc, 0, 0, 'f'));
  assert.deepEqual(findSpot(store.doc.biomes, 8, -3, { magnet: true }), [7, -3]);
  assert.deepEqual(findSpot(store.doc.biomes, 30, 0, { magnet: true }), [30, 0]); // nothing around: no magnet
});

test('déplacer un biome emporte ses lieux et ses retouches, en une seule étape d’annulation', () => {
  const store = createStore(createWorld('w'));
  run(store, placeBiome(store.doc, 0, 0, 'f'));
  run(store, editBiome(store.doc, '0,0', { n: 'Bois-Noir' }));
  run(store, paintCells(store.doc, [[1, 1]], 'l'));
  const inside = createPoi(2, 0, 'city'), outside = createPoi(9, 0, 'city');
  Object.assign(store.doc.pois, { [inside.id]: inside, [outside.id]: outside });
  const before = JSON.stringify(store.doc);
  run(store, moveBiome(store.doc, '0,0', 2, -1)); // the new spot partly covers the old one
  assert.deepEqual(store.doc.biomes, { '2,-1': { t: 'f', n: 'Bois-Noir' } });
  assert.equal(terrainAt(store.doc, 3, 0), 'l');
  assert.equal(terrainAt(store.doc, 1, 1), 'f');
  assert.equal(biomeCells(2, -1).filter(([q, r]) => terrainAt(store.doc, q, r) === 'f').length, 36);
  assert.deepEqual([store.doc.pois[inside.id].q, store.doc.pois[inside.id].r], [4, -1]);
  assert.equal(store.doc.pois[outside.id].q, 9);
  store.undo();
  assert.deepEqual(JSON.parse(JSON.stringify(store.doc)).biomes, JSON.parse(before).biomes);
  assert.equal(terrainAt(store.doc, 1, 1), 'l');
  run(store, placeBiome(store.doc, 7, 0, 'p'));
  assert.deepEqual(moveBiome(store.doc, '0,0', 2, -1), []); // taken
});

test('recolorer garde les retouches ; effacer un biome les emporte', () => {
  const store = createStore(createWorld('w'));
  run(store, placeBiome(store.doc, 0, 0, 'f'));
  run(store, paintCells(store.doc, [[1, 1]], 'l'));
  run(store, recolorBiome(store.doc, '0,0', 'p'));
  assert.deepEqual([terrainAt(store.doc, 1, 1), terrainAt(store.doc, 0, 0)], ['l', 'p']);
  assert.equal(findBiome(store.doc.biomes, 3, -3).key, '0,0');
  run(store, removeBiome(store.doc, '0,0'));
  assert.deepEqual([store.doc.biomes, store.doc.cells], [{}, {}]);
});

test('monde de version 1 : chaque case garde son terrain, chaque biome son nom', () => {
  const old = JSON.parse(readFileSync(new URL('fixtures/monde-v1.json', import.meta.url)));
  const world = parseDocument(structuredClone(old));
  assert.equal(world.version, 4);
  let cells = 0;
  for (const [key, biome] of Object.entries(old.biomes)) {
    const [a, b] = key.split(',').map(Number);
    for (let i = 0; i < CHUNK_CELLS; i++, cells++) {
      const [q, r] = chunkCell(a, b, i);
      assert.equal(terrainAt(world, q, r), biome.c?.[i] ?? biome.t, `case ${q},${r}`);
    }
    if (biome.n || biome.note) assert.deepEqual([findBiome(world.biomes, ...chunkCenter(a, b)).biome.n, findBiome(world.biomes, ...chunkCenter(a, b)).biome.note], [biome.n, biome.note]);
  }
  assert.ok(cells > 5000);
  assert.deepEqual(world.pois, old.pois);
});

for (const { name, create } of EXAMPLES) {
  test(`exemple « ${name} » : fichier valide, pions sur des cases différentes, groupes prêts à jouer`, () => {
    const { world, campaigns } = create();
    assert.deepEqual(parseDocument(JSON.stringify(world)), world); // no biome overlaps another, otherwise it would be dropped
    const marks = Object.values(world.pois);
    assert.equal(new Set(marks.map((p) => `${p.q},${p.r}`)).size, marks.length);
    for (const c of campaigns) {
      assert.deepEqual(parseDocument(JSON.stringify(c)), c);
      const pawn = Object.values(c.annotations).find((a) => a.sight);
      assert.equal(fogAt(c, pawn.q, pawn.r), FOG.EXPLORED, `${c.name} part d’une case explorée`);
      assert.notEqual(terrainAt(world, pawn.q, pawn.r), 'o');
    }
  });
}

test('exemple « Les Éclats » : ses biomes ne tiennent pas sur le pavage régulier', () => {
  const { world } = EXAMPLES.find((e) => e.id === 'eclats').create();
  const home = Object.keys(world.biomes)[0].split(',').map(Number);
  const aligned = Object.keys(world.biomes).filter((k) => { const [q, r] = k.split(',').map(Number); const { a, b } = cellToChunk(q - home[0], r - home[1]); const [x, y] = chunkCenter(a, b); return x === q - home[0] && y === r - home[1]; });
  assert.ok(aligned.length < 6, `${aligned.length} alignés`);
});

test('poser puis retirer, lever la brume puis la remettre : rien ne s’accumule, ni dans les fichiers ni dans les contours', () => {
  const { world, campaigns: [campaign] } = createAldemar(), map = createStore(world), group = createStore(campaign);
  const scene = createGodScene(() => map.doc, () => group.doc);
  const state = () => { scene.invalidate(); return structuredClone([map.doc, group.doc, contoursOf(scene)]); };
  const before = state(), spots = hexDisk(0, 0, 1).map(([a, b]) => chunkCenter(a + 40, b + 40)), cells = spots.flatMap(([q, r]) => hexDisk(q, r, 3));
  for (let n = 0; n < 5; n++) {
    for (const [q, r] of spots) run(map, placeBiome(map.doc, q, r, 'p'));
    run(group, setFog(group.doc, cells, FOG.EXPLORED));
    if (!n) assert.notDeepEqual(state(), before);
    run(group, setFog(group.doc, cells, FOG.UNKNOWN));
    for (const [q, r] of spots) run(map, removeBiome(map.doc, `${q},${r}`));
    run(map, paintCells(map.doc, cells, 'p')); run(map, paintCells(map.doc, cells, 'o'));
  }
  assert.deepEqual(state(), before);
});