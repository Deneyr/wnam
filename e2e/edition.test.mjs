import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrived, cell, campaign, documents, drag, namesOnMap, newGroup, newPage, newWorld, noErrors, openDemo, settle, setup, spyNames, url, world } from './helpers.mjs';

setup();

test('peindre des biomes, annuler, rétablir', async () => {
  const p = await newPage();
  await newWorld(p);
  await p.keyboard.press('b');
  await drag(p, [700, 430], [300, 0]);
  const n = Object.keys((await world(p)).biomes).length;
  assert.ok(n >= 2);
  await p.keyboard.press('Control+z'); await settle(p);
  assert.equal(Object.keys((await world(p)).biomes).length, 0);
  await p.keyboard.press('Control+Shift+Z'); await settle(p);
  assert.equal(Object.keys((await world(p)).biomes).length, n);
  noErrors(p);
});

test('renommer un monde : ses groupes suivent, y compris en annulant', async () => {
  const p = await newPage();
  await newWorld(p, 'Ancien'); await newGroup(p, 'Les Loups');
  await p.selectOption('.group select', '+');
  await p.fill('#ask-text', 'Les Ours'); await p.click('dialog button:has-text("Créer")');
  await p.waitForSelector('.group select option:has-text("Les Ours")', { state: 'attached' });
  const names = async () => [(await world(p)).name, (await campaign(p, 'Les Loups')).worldName, (await campaign(p, 'Les Ours')).worldName, await p.textContent('.brand strong')];
  await p.click('.brand'); await p.click('[aria-label="Renommer le monde"]');
  await p.fill('#ask-text', 'Nouveau'); await p.click('dialog.small button[type=submit]'); await settle(p);
  assert.deepEqual(await names(), Array(4).fill('Nouveau'));
  await p.click('dialog.library [aria-label="Fermer"]');
  await p.click('.topbar >> text=Monde');
  await p.keyboard.press('Control+z'); await settle(p);
  assert.deepEqual(await names(), Array(4).fill('Ancien'));
  noErrors(p);
});

test('retoucher une case ; un lieu secret ; la visibilité au zoom', async () => {
  const p = await newPage();
  await newWorld(p);
  await p.keyboard.press('b'); await p.mouse.click(...await cell(p, 0, 0));
  await p.keyboard.press('c'); await p.click('.swatch:has-text("Lac")'); await p.mouse.click(...await cell(p, 1, 0));
  await p.keyboard.press('l'); await p.mouse.click(...await cell(p, -1, 0));
  await settle(p, 150); await p.keyboard.type('Crypte');
  await p.click('.toggle:has-text("Lieu secret")');
  await p.selectOption('.inspector .field:has-text("Visible") select', '1');
  await settle(p);
  const w = await world(p);
  const [poi] = Object.values(w.pois);
  assert.deepEqual([poi.name, poi.secret, poi.rank], ['Crypte', true, 1]);
  assert.equal(Object.keys(w.cells).length, 1);
  noErrors(p);
});

const SAME_PLACE = '.inspector .toggle:has-text("Même position pour tous les groupes")';

test('personnage à position commune : déplacé pour tous depuis une campagne, annulable là où on l’a fait', async () => {
  const p = await newPage();
  await newWorld(p);
  await p.keyboard.press('p'); await p.mouse.click(...await cell(p, 0, 0)); await p.waitForSelector('.inspector input:focus');
  await p.keyboard.type('Maëlle'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  await newGroup(p, 'Les Loups');
  await p.selectOption('.group select', '+'); await p.fill('#ask-text', 'Les Ours'); await p.click('dialog button:has-text("Créer")');
  await p.waitForSelector('.group select option:has-text("Les Ours")', { state: 'attached' }); await settle(p);
  const npc = async () => { await settle(p); const [{ name, q, r, shared }] = Object.values((await world(p)).pois); return [name, q, r, shared]; };
  const moved = async (name) => Object.values((await campaign(p, name)).moved).map(({ q, r }) => [q, r]);
  const go = async (from, to) => { const [x, y] = await cell(p, ...from), [u, v] = await cell(p, ...to); await drag(p, [x, y], [u - x, v - y]); await p.keyboard.press('Escape'); };
  await go([0, 0], [3, 0]);
  assert.deepEqual([await npc(), await moved('Les Ours')], [['Maëlle', 3, 0, true], []]);
  await p.keyboard.press('Control+z'); assert.deepEqual(await npc(), ['Maëlle', 0, 0, true]);
  await p.keyboard.press('Control+Shift+Z'); assert.deepEqual(await npc(), ['Maëlle', 3, 0, true]);
  // In the world, undoing the name does not undo the move.
  await p.click('.topbar >> text=Monde'); await p.keyboard.press('Control+z');
  assert.deepEqual(await npc(), ['', 3, 0, true]);
  await p.keyboard.press('Control+Shift+Z'); assert.deepEqual(await npc(), ['Maëlle', 3, 0, true]);
  // One position each, then a single one again: that of the party on screen. Undone in one step.
  await p.click('.topbar >> text=Campagne');
  await p.mouse.click(...await cell(p, 3, 0)); await p.click(SAME_PLACE); await p.keyboard.press('Escape');
  await go([3, 0], [-3, 0]);
  assert.deepEqual([await npc(), await moved('Les Ours'), await moved('Les Loups')], [['Maëlle', 3, 0, false], [[-3, 0]], []]);
  await p.selectOption('.group select', { label: 'Les Loups' }); await settle(p);
  await go([3, 0], [3, -3]);
  await p.mouse.click(...await cell(p, 3, -3)); await p.click(SAME_PLACE);
  assert.deepEqual([await npc(), await moved('Les Ours'), await moved('Les Loups')], [['Maëlle', 3, -3, true], [], []]);
  await p.keyboard.press('Escape'); await p.keyboard.press('Control+z');
  assert.deepEqual([await npc(), await moved('Les Ours'), await moved('Les Loups')], [['Maëlle', 3, 0, false], [[-3, 0]], [[3, -3]]]);
  noErrors(p);
});

test('lieux et personnages : types séparés ; en campagne, seul le personnage bouge, et pour ce groupe seulement', async () => {
  const p = await newPage();
  await newWorld(p);
  const types = () => p.locator('.inspector select').first().locator('option').allTextContents();
  await p.keyboard.press('l'); await p.mouse.click(...await cell(p, 2, -2)); await settle(p, 200);
  assert.ok((await types()).includes('Ville') && !(await types()).includes('PNJ'));
  await p.keyboard.press('Escape');
  await p.keyboard.press('p'); await p.mouse.click(...await cell(p, -2, 0)); await settle(p, 200);
  assert.deepEqual(await types(), ['PNJ', 'Ennemi', 'Légendaire']);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await settle(p);
  await newGroup(p);
  await p.mouse.click(...await cell(p, -2, 0)); await p.click(SAME_PLACE); await p.keyboard.press('Escape'); await settle(p);
  const before = (await world(p)).pois;
  await drag(p, await cell(p, 2, -2), [80, 60]); // a place: it is the map that slides
  assert.deepEqual((await campaign(p)).moved, {});
  const [x, y] = await cell(p, -2, 0), [u, v] = await cell(p, -4, 3);
  await p.keyboard.press('Escape');
  await drag(p, [x + 80, y + 60], [u - x, v - y]);
  assert.equal(Object.keys((await campaign(p)).moved).length, 1);
  assert.deepEqual((await world(p)).pois, before);
  // The gap between the two positions is explained in both modes, and to the GM alone.
  await p.mouse.click(u + 80, v + 60);
  await p.waitForSelector('.inspector:has-text("marque sa position du monde")');
  await p.click('.topbar >> text=Monde'); await p.keyboard.press('v');
  await p.mouse.click(x + 80, y + 60);
  await p.waitForSelector('.inspector .displaced:has-text("Les Loups")');
  await p.click('.topbar >> text=Campagne'); await p.mouse.click(u + 80, v + 60);
  await p.click('.inspector button:has-text("Remettre à sa position du monde")'); await settle(p);
  assert.deepEqual((await campaign(p)).moved, {});
  assert.equal(await p.locator('.inspector:has-text("marque sa position du monde")').count(), 0);
  noErrors(p);
});

test('un nom de continent ne se déplace qu’une fois sélectionné', async () => {
  const p = await newPage();
  await newWorld(p);
  await p.keyboard.press('n'); await p.mouse.click(...await cell(p, 0, 0)); await settle(p, 150);
  await p.keyboard.type('Aldémar');
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  await p.click('.steps button:nth-child(2)'); await settle(p, 900); // at the Hexes zoom, a continent's name is not written
  const at = async () => { const [{ q, r }] = Object.values((await world(p)).pois); return [q, r]; };
  const home = await at();
  await drag(p, await cell(p, 0, 0), [66, 0]);
  assert.deepEqual(await at(), home);
  const [x, y] = await cell(p, 0, 0);
  await p.mouse.click(x + 66, y);
  await drag(p, [x + 66, y], [66, 0]);
  assert.notDeepEqual(await at(), home);
  noErrors(p);
});

test('pion du groupe : unique, propose de lever la brume, chaque déplacement s’annule', async () => {
  const p = await newPage();
  await newWorld(p); await newGroup(p);
  const known = async () => Object.values((await campaign(p)).fog).join('').replace(/[01]/g, '').length;
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0));
  await p.waitForSelector('.reveal:not([hidden])');
  await p.keyboard.press('Enter'); await settle(p);
  assert.equal(await known(), 19);
  await p.locator('.pawn input[type=range]').nth(1).fill('2');
  assert.match(await p.textContent('.reveal'), /terrain seul de/);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  await p.keyboard.press('g');
  for (const q of [3, 6]) { await p.mouse.click(...await cell(p, q, -q / 2 | 0)); await settle(p); }
  const pawn = async () => Object.values((await campaign(p)).annotations);
  assert.equal((await pawn()).length, 1);
  assert.equal((await pawn())[0].q, 6);
  await p.keyboard.press('Control+z'); await settle(p);
  assert.equal((await pawn())[0].q, 3);
  noErrors(p);
});

test('glisser le pion du groupe : ses deux portées ont chacune leur couleur', async () => {
  const p = await newPage();
  await newWorld(p); await newGroup(p);
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0));
  await p.locator('.pawn input[type=range]').nth(1).fill('2');
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  /** Tint laid on a cell: red minus blue, strong for amber, zero for white; null if nothing is drawn. */
  const tint = async (q, r) => {
    const box = await p.locator('#map').boundingBox(), [x, y] = await cell(p, q, r);
    return p.evaluate(([px, py]) => {
      const [red, , blue, alpha] = document.querySelector('.layer-marks').getContext('2d').getImageData(px * devicePixelRatio, py * devicePixelRatio, 1, 1).data;
      return alpha ? red - blue : null;
    }, [x - box.x, y - box.y]);
  };
  await p.mouse.move(...await cell(p, 0, 0)); await p.mouse.down();
  await p.mouse.move(...await cell(p, 4, -2), { steps: 8 }); await settle(p, 200);
  const [explored, glimpsed, beyond] = [await tint(6, -2), await tint(8, -2), await tint(9, -2)];
  await p.mouse.up(); await arrived(p);
  assert.ok(explored > 100, `exploration : ${explored}`);
  assert.ok(glimpsed !== null && Math.abs(glimpsed) < 10, `terrain : ${glimpsed}`);
  assert.equal(beyond, null);
  // While the fog is offered, the ranges stay drawn, also where there is nothing to lift.
  await p.waitForSelector('.reveal:not([hidden])'); await p.keyboard.press('Enter'); await arrived(p); await settle(p);
  await drag(p, await cell(p, 4, -2), [33, 19]);
  await p.waitForSelector('.reveal:not([hidden])');
  const edge = await tint(2.5, -1); // between two explored cells, on the rim of the exploration range
  assert.ok(edge > 100, `tracé : ${edge}`);
noErrors(p);
});

test('pion du groupe arrêté entre deux cases : sur option, dans la case la plus proche du départ, et la brume se lève comme ailleurs', async () => {
  const p = await newPage();
  await newWorld(p); await newGroup(p);
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0)); await p.keyboard.press('Enter'); await settle(p);
  const pawn = async () => { const c = await campaign(p), { q, r, toward } = Object.values(c.annotations)[0]; return [q, r, toward]; };
  const fog = async () => JSON.stringify((await campaign(p)).fog), seen = await fog();
  const [x, y] = await cell(p, 0, 0), [u, v] = await cell(p, 1, 0), border = [(x + u) / 2, (y + v) / 2];
  await p.keyboard.press('v');
  await drag(p, [x, y], [border[0] - x - 2, border[1] - y - 1]);
  assert.deepEqual(await pawn(), [0, 0, undefined]); // without the option: in the cell under the cursor
  await p.mouse.click(x, y); await p.click('.toggle:has-text("Arrêt entre deux cases")');
  await drag(p, [x, y], [border[0] - x + 2, border[1] - y + 1]); // just past the border: still in its own cell
  assert.deepEqual([await pawn(), await fog(), await p.isHidden('.reveal')], [[0, 0, 0], seen, true]); // the same cell: nothing new to lift
  await p.waitForSelector('.inspector:has-text("À mi-chemin entre deux cases")');
  const [m, n] = await cell(p, 4, 0), [s, t] = await cell(p, 5, 0), far = [(m + s) / 2 - border[0] + 2, (n + t) / 2 - border[1] + 1];
  await drag(p, border, far); // picked up where it is drawn
  assert.deepEqual([await pawn(), await fog()], [[4, 0, 0], seen]);
  await p.waitForSelector('.reveal:has-text("Autour de")'); // offered as for any move
  await p.keyboard.press('Control+z'); await settle(p);
  assert.deepEqual([await pawn(), await p.isHidden('.reveal')], [[0, 0, 0], true]);
  await drag(p, border, far); await p.keyboard.press('Enter'); await arrived(p); await settle(p);
  assert.notEqual(await fog(), seen);
  await p.click('.toggle:has-text("Arrêt entre deux cases")'); await settle(p);
  assert.deepEqual(await pawn(), [4, 0, 0]); // turning it off moves nothing
  await drag(p, [(m + s) / 2, (n + t) / 2], [m - (m + s) / 2 - 14, n - (n + t) / 2 - 8]); // near the opposite edge
  assert.deepEqual(await pawn(), [4, 0, undefined]); // but the next move ends in a cell
  noErrors(p);
});

test('carte des continents : réglage gardé pour chaque groupe après rechargement', async () => {
  const p = await newPage();
  await openDemo(p);
  const box = '.toggle:has-text("Toutes les terres")', main = '.atlas .toggle:has-text("Aldémar") input';
  await p.click('.topbar >> text=Campagne'); await p.keyboard.press('f');
  const first = await p.inputValue('.group select');
  await p.click(box); await settle(p);
  await p.reload(); await p.waitForSelector('.rail .tool');
  await p.click('.topbar >> text=Campagne'); await p.keyboard.press('f');
  await p.selectOption('.group select', first); await settle(p, 300);
  assert.deepEqual([await p.isChecked(`${box} input`), await p.isChecked(main)], [false, false]);
  await p.selectOption('.group select', { index: 1 }); await settle(p, 300);
  assert.deepEqual([await p.isChecked(`${box} input`), await p.isChecked(main)], [false, true]); // this one has the map of Aldémar alone
  noErrors(p);
});

/** Paints two neighbouring biomes, names a continent and a country, fills the land with the continent, then paints the first biome with the country. */
async function realm(p) {
  await newWorld(p);
  await p.keyboard.press('b');
  await p.mouse.click(...await cell(p, 0, 0)); await p.mouse.click(...await cell(p, 7, -3));
  await p.keyboard.press('n');
  for (const [type, name, q, r] of [['Continent', 'Aldémar', 7, -5], ['Pays', 'Vael', 0, 0]]) {
    await p.click(`.options [aria-label="Nom de"] button:has-text("${type}")`);
    await p.mouse.click(...await cell(p, q, r)); await p.waitForSelector('.inspector input:focus');
    await p.keyboard.type(name); await p.keyboard.press('Escape');
  }
  await p.keyboard.press('t');
  await p.click('.options .swatch:has-text("Aldémar")'); await p.mouse.click(...await cell(p, 8, -3));
  await p.click('.options .swatch:has-text("Vael")');
  await p.click('.options button:has-text("Pinceau")'); await p.click('.options [aria-label="Taille du pinceau"] button:has-text("Biome")');
  await p.mouse.click(...await cell(p, 1, 1));
  await settle(p);
}

test('territoires : peindre, lire l’encart, et ne rien apprendre à un groupe qui ignore les noms', async () => {
  const p = await newPage();
  await realm(p);
  const w = await world(p);
  const id = (name) => Object.values(w.pois).find((x) => x.name === name).id;
  const cells = (layer, name) => Object.values(w[layer]).reduce((n, { ids, cells: c }) => n + [...c].filter((x) => ids[Number(x) - 1] === id(name)).length, 0);
  assert.deepEqual([cells('continents', 'Aldémar'), cells('countries', 'Vael')], [74, 37]);
  assert.match(await p.textContent('.place'), /Aldémar›Vael/);
  await newGroup(p);
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0)); await p.keyboard.press('Enter');
  await p.click('text=Vue du groupe'); await settle(p, 300);
  assert.match(await p.textContent('.place'), /Aldémar›Vael/);
  await p.keyboard.press('f'); await p.click('.toggle:has-text("Toutes les terres")'); await settle(p, 300);
  assert.equal(await p.textContent('.place'), 'Terre inconnue');
  await p.click('.steps button:nth-child(2)'); await settle(p, 900);
  assert.equal(await p.isHidden('.place'), true);
  noErrors(p);
});

test('territoires à la case : terre orpheline signalée, remplissage en une étape, clic en mer expliqué', async () => {
  const p = await newPage();
  await realm(p);
  const zones = async () => { const w = await world(p); return JSON.stringify([w.continents, w.countries]); };
  assert.equal(await p.locator('.stray').count(), 0);
  // An island at sea: no neighbour to join, hence reported.
  await p.keyboard.press('c'); await p.click('.swatch:has-text("Plaine")'); await p.mouse.click(...await cell(p, -6, 5)); await settle(p);
  await p.keyboard.press('t');
  await p.waitForSelector('.stray:has-text("1 case de terre sans continent")');
  await p.click('.stray button'); await settle(p, 900); // the island is now at the centre of the screen
  await p.click('.options button:has-text("Remplir")'); await p.click('.options .swatch:has-text("Aldémar")');
  const before = await zones();
  await p.mouse.click(...await cell(p, 0, 0)); await settle(p);
  await p.waitForSelector('.stray', { state: 'detached' });
  const after = await zones();
  assert.notEqual(after, before);
  await p.mouse.click(...await cell(p, -2, 0)); await p.waitForSelector('text=rien à remplir en mer');
  await p.keyboard.press('Control+z'); await settle(p);
  assert.equal(await zones(), before);
  // From the panel of a cell, straight to the tool.
  await p.keyboard.press('v'); await p.mouse.click(...await cell(p, 0, 0)); await settle(p);
  await p.click('.inspector button:has-text("Changer les territoires")');
  assert.equal(await p.textContent('.options h2'), 'Territoire');
  noErrors(p);
});

test('outil Territoire : glisser déplace la carte, sauf au pinceau sur une terre', async () => {
  const p = await newPage();
  await realm(p); // leaves the brush in hand
  const painted = async () => { const w = await world(p); return JSON.stringify([w.continents, w.countries]); };
  const before = await painted();
  const print = () => p.evaluate(() => { const c = document.querySelector('#map canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 404) h = (h * 31 + d[i]) | 0; return h; });
  let image = await print();
  const slid = async () => { const now = await print(), moved = now !== image; image = now; return moved; };
  await drag(p, await cell(p, -9, 9), [0, -40]); // from the sea
  assert.deepEqual([await slid(), await painted()], [true, before]);
  await p.click('.options button:has-text("Remplir")');
  const [x, y] = await cell(p, 8, -3);
  await drag(p, [x, y - 40], [60, 40]); // from the land, but filling only takes a click
  assert.deepEqual([await slid(), await painted()], [true, before]);
  await p.click('.options button:has-text("Pinceau")'); await p.click('.options [aria-label="Taille du pinceau"] button:has-text("1 case")');
  await drag(p, [x + 60, y], [33, 0]);
  assert.notEqual(await painted(), before);
  noErrors(p);
});

test('continents cachés : cochés un par un, et proposés au MJ quand le groupe y met le pied', async () => {
  const p = await newPage();
  await realm(p); await newGroup(p);
  await p.keyboard.press('f');
  const land = '.atlas .toggle:has-text("Aldémar") input', all = '.atlas .toggle:has-text("Toutes les terres") input';
  const atlas = async () => (await campaign(p)).atlas;
  assert.equal(await p.isChecked(land), true);
  await p.click(land); await settle(p);
  assert.deepEqual([await atlas(), await p.isChecked(all)], [[], false]);
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0)); await p.keyboard.press('Enter');
  await p.waitForSelector('.reveal:has-text("Les Loups explore Aldémar")');
  await p.click('.reveal button:has-text("Pas maintenant")'); await settle(p);
  assert.equal(await p.isHidden('.reveal'), true);
  await p.mouse.click(...await cell(p, 3, 0)); await p.keyboard.press('Enter'); await settle(p); // already asked: no nagging
  assert.equal(await p.isHidden('.reveal'), true);
  for (let i = 0; i < 4; i++) await p.keyboard.press('Control+z');
  await settle(p);
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0)); await p.keyboard.press('Enter');
  await p.click('.reveal button:has-text("Donner la carte")'); await settle(p);
  assert.equal((await atlas()).length, 1);
  await p.keyboard.press('f');
  assert.deepEqual([await p.isChecked(land), await p.isChecked(all)], [true, false]);
  // The borders of the countries: a choice of its own, off until the GM makes it.
  const borders = '.atlas .toggle:has-text("Frontières des pays") input';
  assert.equal(await p.isChecked(borders), false);
  await p.click(borders); await settle(p);
  assert.equal((await campaign(p)).frontiers, true);
  await p.keyboard.press('Control+z'); await settle(p);
  assert.deepEqual([(await campaign(p)).frontiers, await p.isChecked(borders)], [false, false]);
  await p.click(land); await p.waitForSelector(borders, { state: 'detached' }); // no map, no borders to show on it
  noErrors(p);
});

test('icône importée : réduite, portée par le pion, retirée puis rétablie', async () => {
  const p = await newPage();
  await newWorld(p);
  await p.keyboard.press('p'); await p.mouse.click(...await cell(p, 0, 0)); await p.waitForSelector('.inspector input:focus');
  const give = async (...files) => {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('[aria-label="Importer des icônes"]')]);
    await chooser.setFiles(files.map(([name, mimeType, text]) => ({ name, mimeType, buffer: Buffer.from(text) })));
    await settle(p);
  };
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">${inner}<script>alert(1)</script></svg>`;
  await give(['Dragon rouge.svg', 'image/svg+xml', svg('<rect width="640" height="480" fill="#0000ff"/>')], ['Épée.svg', 'image/svg+xml', svg('<path d="M300 40h40v400h-40z"/>')]);
  const state = async () => { const w = await world(p); return [Object.values(w.icons).map((i) => i.name).sort(), w.icons[Object.values(w.pois)[0].icon]?.name]; };
  assert.deepEqual(await state(), [['Dragon rouge', 'Épée'], 'Dragon rouge']);
  assert.ok(Object.values((await world(p)).icons).every((i) => /^data:image\/(webp|png);base64,/.test(i.src) && i.src.length < 64000));
  const widths = await p.evaluate((srcs) => Promise.all(srcs.map(async (src) => { const i = new Image(); i.src = src; await i.decode(); return i.naturalWidth; })), Object.values((await world(p)).icons).map((i) => i.src));
  assert.deepEqual(widths, [256, 256]); // sharp enough for the card shown on hover
  // The image is indeed drawn on the map, at the centre of the token.
  const [x, y] = await cell(p, 0, 0), box = await p.locator('#map').boundingBox();
  await p.waitForFunction(([px, py]) => {
    const c = [...document.querySelectorAll('canvas')].at(-1), k = c.width / c.clientWidth;
    const [r, g, b, a] = c.getContext('2d').getImageData(px * k, py * k, 1, 1).data;
    return b > 200 && r < 60 && g < 60 && a > 200;
  }, [x - box.x, y - box.y], { timeout: 8000 });
  await p.click('.icon-grid [aria-label="Épée"]'); await settle(p);
  assert.equal((await state())[1], 'Épée');
  await p.click('text=Retirer cette icône du monde'); await settle(p);
  assert.deepEqual(await state(), [['Dragon rouge'], undefined]);
  await p.keyboard.press('Control+z'); await settle(p);
  assert.equal((await state())[1], 'Épée');
  await give(['notes.txt', 'text/plain', 'bonjour']);
  await p.waitForSelector('.toast.error');
  assert.equal((await state())[0].length, 2);
  noErrors(p);
});

test('fiche au survol : ce que l’on a le droit de savoir, rien pendant un geste, et un lieu peut remplir sa case', async () => {
  const p = await newPage();
  await newWorld(p);
  const at = await cell(p, 0, 0), card = p.locator('.hover-card'), box = await p.locator('#map').boundingBox();
  await p.keyboard.press('l'); await p.mouse.click(...at); await p.waitForSelector('.inspector input:focus');
  await p.keyboard.type('Bourg-Franc'); await p.fill('.inspector textarea >> nth=0', 'Un marché couvert.'); await p.fill('.inspector textarea >> nth=1', 'Le maire ment.');
  /** Is the rim of the place where a whole cell would have it? */
  const whole = () => p.evaluate(([x, y]) => {
    const c = document.querySelector('.layer-marks'), k = c.width / c.clientWidth;
    return [...c.getContext('2d').getImageData(Math.round(x * k), Math.round((y - 15.5) * k), 1, 1).data].slice(0, 3).every((v) => v > 235);
  }, [at[0] - box.x, at[1] - box.y]);
  assert.equal(await whole(), false);
  await p.click('.toggle:has-text("Occupe toute sa case")'); await settle(p);
  assert.equal(await whole(), true);
  assert.equal(Object.values((await world(p)).pois)[0].full, true);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  await p.mouse.move(at[0] + 200, at[1]); await p.mouse.move(...at);
  await card.waitFor({ state: 'visible' });
  assert.match(await card.innerText(), /Bourg-Franc[\s\S]*Un marché couvert\./);
  assert.doesNotMatch(await card.innerText(), /maire/); // the GM's note stays in the panel: the screen may be shared
  await p.mouse.wheel(0, 240); await card.waitFor({ state: 'hidden' });
  await p.click('.zoom .steps button >> nth=0'); await settle(p, 900);
  // The party has only spotted it: a small "?", and a card that says no more.
  await newGroup(p);
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 1, 0)); await p.keyboard.press('Enter'); await settle(p);
  await p.click('text=Vue du groupe'); await p.keyboard.press('v'); await settle(p, 400);
  await p.mouse.move(at[0] - 200, at[1]); await p.mouse.move(...at);
  await card.waitFor({ state: 'visible' });
  assert.match(await card.innerText(), /^Lieu inconnu/);
  assert.doesNotMatch(await card.innerText(), /Bourg|marché|Ville|maire/);
  assert.equal(await whole(), false);
  noErrors(p);
});

test('pile : la fiche dit qui s’y trouve, un clic sur le compteur zoome pour les distinguer', async () => {
  const p = await newPage();
  await newWorld(p);
  for (const q of [0, 1]) { await p.keyboard.press('l'); await p.mouse.click(...await cell(p, q, 0)); await p.waitForSelector('.inspector input:focus'); await p.keyboard.type(`Bourg ${q}`); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); }
  const level = () => p.textContent('.zoom .steps [aria-pressed="true"]');
  await p.click('.zoom .steps button:has-text("Biomes")'); await settle(p, 900);
  assert.equal(await level(), 'Biomes');
  const [x, y] = await cell(p, 0, 0), counter = [x + 13, y + 10]; // at the corner of a token 9 px wide
  await p.mouse.move(x + 200, y); await p.mouse.move(...counter); await p.locator('.hover-card').waitFor({ state: 'visible' });
  assert.match(await p.innerText('.hover-card'), /Bourg 0, Bourg 1/);
  await p.mouse.click(...counter); await settle(p, 1000);
  assert.equal(await level(), 'Cases');
  assert.ok(await p.isHidden('.inspector'));
  noErrors(p);
});

test('zoomer agrandit les nuages avec la carte, sans les faire glisser', async () => {
  const p = await newPage({ reducedMotion: 'reduce' }); // no drift: only the zoom moves the fog
  await newWorld(p); await newGroup(p);
  await p.click('text=Vue du groupe'); await settle(p, 400);
  const box = await p.locator('#map').boundingBox();
  const at = [box.width * 0.8, box.height * 0.75]; // far from the world's origin, where the sliding would be strongest
  await p.mouse.move(box.x + at[0], box.y + at[1]);
  /** Likeness (1 = identical) between the previous frame, enlarged around the cursor, and the next one. */
  const likeness = (factor) => p.evaluate(([[cx, cy], k]) => {
    const canvas = document.querySelector('.layer-fog'), { width: w, height: h } = canvas;
    const now = canvas.getContext('2d').getImageData(0, 0, w, h).data, old = window.before;
    window.before = now;
    if (!old) return null;
    const x0 = (cx + 16) / 2, y0 = (cy + 16) / 2, a = [], b = []; // half-resolution layer, overflowing by 16 px
    for (let y = 4; y < h; y += 5) for (let x = 4; x < w; x += 5) {
      const u = Math.round(x0 + (x - x0) / k), v = Math.round(y0 + (y - y0) / k);
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      a.push(now[(y * w + x) * 4]); b.push(old[(v * w + u) * 4]);
    }
    const mean = (l) => l.reduce((n, i) => n + i, 0) / l.length, ma = mean(a), mb = mean(b);
    let ab = 0, aa = 0, bb = 0;
    a.forEach((v, i) => { ab += (v - ma) * (b[i] - mb); aa += (v - ma) ** 2; bb += (b[i] - mb) ** 2; });
    return ab / Math.sqrt(aa * bb);
  }, [at, factor]);
  await likeness(1);
  const seen = [];
  for (const delta of [-50, -50, -50, -50, -50, -50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50]) {
    await p.mouse.wheel(0, delta); await settle(p, 120);
    seen.push(await likeness(Math.exp(-delta * 0.0022)));
  }
  // The cross-fade between two cloud sizes costs a little; sliding would bring it down to 0.8.
  assert.ok(Math.min(...seen) > 0.88, seen.map((n) => n.toFixed(2)).join(' '));
  noErrors(p);
});

test('même monde dans deux onglets : le second est prévenu', async () => {
  const p = await newPage();
  await newWorld(p);
  const twin = await p.context().newPage();
  await twin.goto(p.url());
  await twin.waitForSelector('.toast:has-text("autre onglet")');
  assert.equal((await documents(p)).length, 1);
});

test('le bandeau tient en entier à toutes les largeurs d’ordinateur et de tablette', async () => {
  const p = await newPage();
  await openDemo(p);
  await p.click('.topbar >> text=Campagne');
  await p.evaluate(() => { // long names: the worst case
    document.querySelector('.brand strong').textContent = 'Les Terres du Couchant et leurs îles';
    document.querySelector('.group select option').textContent = 'La Compagnie du sel et des marées';
  });
  for (const width of [1920, 1651, 1650, 1501, 1500, 1420, 1280, 1191, 1190, 1024, 921, 920, 801, 800, 768]) {
    await p.setViewportSize({ width, height: 760 });
    const right = await p.evaluate(() => Math.max(...[...document.querySelectorAll('.topbar > *')].map((e) => e.getBoundingClientRect().right)));
    assert.ok(right <= width, `${width} px : dépasse de ${Math.round(right - width)} px`);
  }
  noErrors(p);
});

test('pion inconnu : signalé au MJ quand le groupe s’arrête dessus, « ? » pour le groupe, puis type, puis tout', async () => {
  const p = await newPage();
  await newWorld(p);
  await p.keyboard.press('p'); await p.mouse.click(...await cell(p, 1, 0)); await settle(p, 150);
  await p.keyboard.type('Maëlle'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  await newGroup(p);
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0)); await p.keyboard.press('Enter');
  const seenByGroup = async () => {
    await p.click('text=Vue du groupe'); await settle(p, 300);
    await p.keyboard.press('v'); await p.mouse.click(...await cell(p, 1, 0)); await settle(p, 200);
    const text = await p.textContent('.inspector');
    await p.click('text=Vue MJ'); await settle(p, 200);
    return text;
  };
  await settle(p);
  assert.equal(await p.isHidden('.reveal'), true); // in sight, not reached: a "?" on the map, no banner
  await p.mouse.click(...await cell(p, 1, 0)); await p.keyboard.press('Enter'); await settle(p);
  await p.mouse.click(...await cell(p, 0, 0)); await settle(p); // the question stays while the GM has not answered
  await p.click('.reveal .found button:has-text("Maëlle")'); // the banner opens the token
  assert.match(await p.textContent('.inspector'), /Que sait le groupe/);
  assert.match(await seenByGroup(), /^Personnage inconnu/);
  const give = async (what) => { await p.mouse.click(...await cell(p, 1, 0)); await p.click(`.inspector [aria-label="Informations données"] >> text=${what}`); await settle(p); };
  await give('Type');
  assert.equal(await p.isHidden('.reveal'), true);
  let text = await seenByGroup();
  assert.ok(text.startsWith('PNJ') && !text.includes('Maëlle'));
  await give('Tout');
  assert.match(await seenByGroup(), /^Maëlle/);
  // Or straight from the banner, when the party comes back to it.
  await give('« ? »');
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 1, 0)); await settle(p);
  await p.click('.reveal .found button:has-text("Tout révéler")'); await settle(p);
  assert.equal(await p.isHidden('.reveal'), true);
  assert.deepEqual(Object.values((await campaign(p)).known), [2]);
  noErrors(p);
});

test('ouvert par double-clic : un message explique quoi faire ; servi normalement, il disparaît', async () => {
  const p = await newPage();
  await p.goto(new URL('../index.html', import.meta.url).href);
  await p.waitForSelector('text=n’a pas démarré', { state: 'visible' });
  const q = await newPage();
  await newWorld(q);
  assert.equal(await q.locator('#boot').count(), 0);
  noErrors(q);
});

test('biomes libres : placement à la case près, Maj emboîte, rien ne se chevauche, un biome se déplace avec ses lieux', async () => {
  const p = await newPage();
  await newWorld(p);
  /** Waits until the saved world contains exactly these biomes. */
  const saved = async (...expected) => {
    let keys;
    for (let i = 0; i < 50; i++) {
      keys = Object.keys((await world(p))?.biomes ?? {}).sort();
      if (keys.join(' ') === expected.join(' ')) return;
      await settle(p, 100);
    }
    assert.deepEqual(keys, expected);
  };
  await p.keyboard.press('b');
  await p.mouse.click(...await cell(p, 0, 0));
  await p.keyboard.down('Shift'); await p.mouse.click(...await cell(p, -8, 3)); await p.keyboard.up('Shift');
  await saved('-7,3', '0,0'); // Shift: interlocked
  await p.keyboard.press('Control+z');
  await p.mouse.click(...await cell(p, 8, -4));
  await saved('0,0', '8,-4'); // without it: exactly where you click, one cell apart
  await p.click('.swatch:has-text("Désert")');
  await p.mouse.click(...await cell(p, 2, 0)); await settle(p); // on a biome: its terrain is changed
  await saved('0,0', '8,-4');
  assert.equal((await world(p)).biomes['0,0'].t, 'd');

  /** Clicks a cell, then waits until the orange of the outline is present in, or absent from, the marks layer. */
  const outlined = async (q, r, expected) => {
    await p.mouse.click(...await cell(p, q, r));
    await p.waitForFunction((want) => {
      const c = [...document.querySelectorAll('canvas')].at(-1), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i + 1] === 184 && d[i + 2] === 77) n++;
      return want ? n > 500 : n === 0;
    }, expected, { timeout: 15000 });
  };
  await p.keyboard.press('v');
  await outlined(10, -4, true); // the cell's biome is highlighted
  await outlined(4, -4, false); // the channel cell belongs to no biome
  await p.keyboard.press('Escape');

  await p.keyboard.press('l'); await p.mouse.click(...await cell(p, 1, 0)); await p.waitForSelector('.inspector input:focus');
  await p.keyboard.type('Oasis'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  await p.mouse.click(...await cell(p, -1, 1)); await p.click('text=Déplacer ce biome');
  await p.mouse.click(...await cell(p, -4, 2));
  await saved('-4,2', '8,-4');
  const [poi] = Object.values((await world(p)).pois);
  assert.deepEqual([poi.q, poi.r], [-3, 2]);
  await p.keyboard.press('Control+z');
  await saved('0,0', '8,-4');
  noErrors(p);
});

test('un monde enregistré par une ancienne version s’ouvre, converti', async () => {
  const p = await newPage();
  await p.goto(url); await settle(p, 300);
  const old = JSON.parse(readFileSync(new URL('../tests/fixtures/monde-v1.json', import.meta.url)));
  await p.evaluate((doc) => new Promise((ok) => {
    const open = indexedDB.open('hexmonde');
    open.onsuccess = () => { const tx = open.result.transaction('documents', 'readwrite'); tx.objectStore('documents').put(doc); tx.oncomplete = () => { open.result.close(); ok(); }; };
  }), old);
  await p.reload(); await p.click('.world .open'); await p.waitForSelector('.rail .tool');
  await p.keyboard.press('b'); await p.click('.steps button:nth-child(2)'); await settle(p, 900);
  assert.match(await p.textContent('.count'), /biomes/);
  noErrors(p);
});

test('clavier : touche maintenue, raccourcis modifiables et gardés', async () => {
  const p = await newPage();
  await newWorld(p);
  // The selected cell tells where the map has moved to: a click in the same place lands on another one.
  await p.keyboard.press('n'); await p.mouse.click(...await cell(p, 0, 0)); await settle(p, 150);
  await p.keyboard.type('Repère'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await settle(p);
  const spot = async () => { await p.keyboard.press('n'); await p.mouse.click(...await cell(p, 0, 0)); await settle(p, 800); const { q, r } = Object.values((await world(p)).pois).find((x) => !x.name); await p.keyboard.press('Escape'); await p.keyboard.press('Delete'); await p.keyboard.press('Escape'); await settle(p); return [q, r]; };
  await p.keyboard.down('d'); await settle(p, 500); await p.keyboard.up('d');
  const [q] = await spot();
  assert.ok(q >= 8, `${q} cells to the right`); // a single press would give one
  await settle(p, 400);
  assert.equal((await spot())[0], q); // released: it stops
  await p.keyboard.down('q'); await p.keyboard.down('z'); await settle(p, 300); await p.keyboard.up('q'); await p.keyboard.up('z');
  const up = await spot();
  assert.ok(up[0] < q && up[1] + up[0] / 2 < -2, `from ${q} to ${up}`);

  await p.click('[aria-label="Aide"]'); await p.click('dialog button:has-text("Modifier les raccourcis")');
  await p.click('.shortcuts [data-action="tool:biome"]'); await p.keyboard.press('Escape'); // gives up on the choice, not on the dialog
  await p.click('.shortcuts [data-action="tool:biome"]'); await p.keyboard.press('l');
  assert.match(await p.textContent('.shortcuts [role=status]'), /« Lieu » passe sur la touche B/);
  await p.click('.shortcuts button:has-text("WASD")');
  assert.match(await p.textContent('.shortcuts [role=status]'), /« Annotation » passe sur la touche Q/);
  await p.click('dialog button:has-text("Terminé")');
  const tool = () => p.textContent('.tool[aria-pressed=true]');
  const tools = async () => { const out = []; for (const key of 'lbqa') { await p.keyboard.press(key); out.push(await tool()); } return out; };
  const mine = ['Biome', 'Lieu', 'Annotation', 'Annotation'];
  assert.deepEqual(await tools(), mine);
  await p.reload(); await p.waitForSelector('.rail .tool');
  assert.deepEqual(await tools(), mine);
  noErrors(p);
});

test('mode Monde : où sont les groupes, avec une bulle pour ceux hors de l’écran', async () => {
  const p = await newPage();
  await newWorld(p);
  for (const [name, q] of [['Les Loups', 0], ['Les Ours', 3]]) {
    if (name === 'Les Loups') await newGroup(p, name);
    else { await p.selectOption('.topbar select', '+'); await p.fill('#ask-text', name); await p.click('dialog button:has-text("Créer")'); await settle(p); }
    await p.keyboard.press('g'); await p.mouse.click(...await cell(p, q, 0)); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await settle(p);
  }
  const [wolves, bears] = [await campaign(p, 'Les Loups'), await campaign(p, 'Les Ours')].map((c) => Object.values(c.annotations)[0]);
  assert.notEqual(wolves.color, bears.color);
  await p.click('.topbar >> text=Monde'); await settle(p);
  assert.equal(await p.locator('.beacon').count(), 0);
  const [x, y] = await cell(p, 0, 0);
  await drag(p, [x, y], [0, 0]); // opens the token: here it can neither be moved nor edited
  assert.match(await p.textContent('.inspector'), /^Les Loups.*campagne du groupe/);
  await drag(p, [x, y], [40, 0]); await settle(p);
  assert.deepEqual(Object.values((await campaign(p, 'Les Loups')).annotations)[0], wolves);
  await p.keyboard.press('Escape');
  for (let i = 0; i < 2; i++) await drag(p, [1300, 300], [-900, 0]);
  assert.deepEqual((await p.locator('.beacon .name').allTextContents()).sort(), ['Les Loups', 'Les Ours']);
  await p.click('.beacon[title="Aller à Les Loups"]'); await settle(p, 1100);
  assert.equal(await p.locator('.beacon').count(), 0);
  await p.mouse.click(x, y); await p.click('button:has-text("Ouvrir cette campagne")'); await settle(p, 1100);
  assert.equal(await p.locator('.topbar select').evaluate((s) => s.selectedOptions[0].text), 'Les Loups');
  noErrors(p);
});

test('clic droit, en mode Monde puis en campagne : rien n’est créé avant d’avoir validé', async () => {
  const p = await newPage();
  await newWorld(p);
  const at = await cell(p, 0, 0), ask = async (to = at) => { await p.mouse.click(...to, { button: 'right' }); await p.waitForSelector('.ask [role="menuitem"]'); };
  const entries = () => p.locator('.ask [role="menuitem"]').allTextContents(), notes = async (doc) => { await settle(p); return Object.values((await doc(p)).annotations); };
  // Dragging with the right button still moves the map, and says nothing.
  await p.mouse.move(...at); await p.mouse.down({ button: 'right' }); await p.mouse.move(at[0] + 66, at[1], { steps: 6 }); await p.mouse.move(...at, { steps: 6 }); await p.mouse.up({ button: 'right' });
  assert.equal(await p.locator('.ask').isVisible(), false);

  await ask();
  assert.deepEqual(await entries(), ['Note', 'Pion libre']); // no ping in World mode: it could point at a secret
  await p.click('.ask >> text=Note');
  await p.waitForSelector('.ask:has-text("visible par toi seul")');
  // The letters are typed, not taken for shortcuts; an empty note goes nowhere; Escape drops everything.
  await p.keyboard.press('Enter'); await p.keyboard.type('b'); await p.keyboard.press('Escape');
  assert.equal(await p.locator('.ask').isVisible(), false);
  assert.equal(await p.locator('.rail .tool[aria-pressed="true"]').textContent().then((s) => s.includes('Sélection')), true);
  assert.deepEqual(await notes(world), []);
  // With a brush in hand, a click outside closes the menu without painting.
  await p.keyboard.press('c'); await ask(); await p.mouse.click(at[0] - 200, at[1] + 100);
  assert.equal(await p.locator('.ask').isVisible(), false);
  await settle(p); assert.deepEqual((await world(p)).cells, {});
  await ask(); await p.click('.ask >> text=Note'); await p.keyboard.type('Gué'); await p.keyboard.press('Shift+Enter'); await p.keyboard.type('à péage'); await p.keyboard.press('Enter');
  assert.deepEqual((await notes(world)).map((a) => [a.q, a.r, a.kind, a.text]), [[0, 0, 'note', 'Gué\nà péage']]);

  await newGroup(p);
  const there = await cell(p, 2, 0);
  await ask(there);
  assert.deepEqual(await entries(), ['Note', 'Pion libre', 'Signal']);
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); // the keyboard is enough
  await p.keyboard.type('Mule'); await p.click('.ask >> text=Réservée au MJ'); await p.click('.ask button:has-text("Ajouter")');
  assert.deepEqual((await notes(campaign)).map((a) => [a.q, a.r, a.kind, a.text, a.gmOnly]), [[2, 0, 'token', 'Mule', true]]);
  // A text under way survives a move of the map, and a second right click.
  await ask(there); assert.deepEqual(await entries(), ['Ouvrir ce pion', 'Supprimer', 'Note', 'Pion libre', 'Signal']);
  await p.click('.ask >> text=/^Note$/'); await p.keyboard.type('Boiteuse');
  await drag(p, [there[0] - 300, there[1] + 150], [-60, 40]); await p.mouse.click(there[0] - 300, there[1] - 150, { button: 'right' });
  assert.equal(await p.inputValue('.ask textarea'), 'Boiteuse');
  await p.click('.ask >> text=Annuler');
  await ask([there[0] - 60, there[1] + 40]); await p.click('.ask >> text=Supprimer');
  assert.deepEqual(await notes(campaign), []);
  await p.keyboard.press('Control+z'); assert.equal((await notes(campaign)).length, 1);

  // From too far, a note would land anywhere, unseen.
  await p.click('.steps button:has-text("Continents")'); await settle(p, 1000);
  await p.mouse.click(at[0] + 200, at[1], { button: 'right' });
  assert.deepEqual(await entries(), ['Signal']);
  await p.waitForSelector('.ask:has-text("Zoome pour poser une note")');
  noErrors(p);
});

test('mode Monde : un continent ou un pays sélectionné ne reste pas écrit au zoom Cases, sauf avec l’outil Nom', async () => {
  const p = await newPage({ prepare: spyNames });
  await newWorld(p);
  await p.keyboard.press('n'); await p.mouse.click(...await cell(p, 0, 0)); await settle(p, 150); await p.keyboard.type('Aldémar'); await p.keyboard.press('Escape');
  assert.ok((await namesOnMap(p)).includes('Aldémar')); // names are being placed: all of them show
  await p.keyboard.press('Escape');
  await p.click('.steps button:has-text("Biomes")'); await settle(p, 900);
  const box = await p.locator('#map').boundingBox();
  await p.mouse.click(box.x + box.width / 2 - 20, box.y + box.height / 2);
  await p.waitForSelector('.inspector:has-text("Aldémar")');
  assert.ok((await namesOnMap(p)).includes('Aldémar'));
  await p.click('.steps button:has-text("Cases")'); await settle(p, 900);
  assert.equal((await namesOnMap(p)).includes('Aldémar'), false);
  assert.ok(await p.isVisible('.inspector:has-text("Aldémar")')); // still selected: its panel stays
  noErrors(p);
});
