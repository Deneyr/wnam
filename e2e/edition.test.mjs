import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cell, campaign, documents, drag, newGroup, newPage, newWorld, noErrors, openDemo, settle, setup, url, world } from './helpers.mjs';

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
  const before = (await world(p)).pois;
  await newGroup(p);
  await drag(p, await cell(p, 2, -2), [80, 60]); // un lieu : c'est la carte qui glisse
  assert.deepEqual((await campaign(p)).moved, {});
  const [x, y] = await cell(p, -2, 0), [u, v] = await cell(p, -4, 3);
  await p.keyboard.press('Escape');
  await drag(p, [x + 80, y + 60], [u - x, v - y]);
  assert.equal(Object.keys((await campaign(p)).moved).length, 1);
  assert.deepEqual((await world(p)).pois, before);
  noErrors(p);
});

test('un nom de continent ne se déplace qu’une fois sélectionné', async () => {
  const p = await newPage();
  await newWorld(p);
  await p.keyboard.press('n'); await p.mouse.click(...await cell(p, 0, 0)); await settle(p, 150);
  await p.keyboard.type('Aldémar');
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  await p.click('.steps button:nth-child(2)'); await settle(p, 900); // au zoom Cases, un nom de continent n'est pas écrit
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
  /** Teinte posée sur une case : rouge moins bleu, forte en ambre, nulle en blanc ; null si rien n'est dessiné. */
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
  await p.mouse.up();
  assert.ok(explored > 100, `exploration : ${explored}`);
  assert.ok(glimpsed !== null && Math.abs(glimpsed) < 10, `terrain : ${glimpsed}`);
  assert.equal(beyond, null);
  noErrors(p);
});

test('carte des continents : réglage gardé pour chaque groupe après rechargement', async () => {
  const p = await newPage();
  await openDemo(p);
  const box = '.toggle:has-text("Carte des continents")';
  await p.click('.topbar >> text=Campagne'); await p.keyboard.press('f');
  const first = await p.inputValue('.group select');
  await p.click(box); await settle(p);
  await p.reload(); await p.waitForSelector('.rail .tool');
  await p.click('.topbar >> text=Campagne'); await p.keyboard.press('f');
  await p.selectOption('.group select', first); await settle(p, 300);
  assert.equal(await p.isChecked(`${box} input`), false);
  await p.selectOption('.group select', { index: 1 }); await settle(p, 300);
  assert.equal(await p.isChecked(`${box} input`), true);
  noErrors(p);
});

/** Peint deux biomes voisins, nomme un continent et un pays, puis donne le premier biome au pays et l'autre au continent. */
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
  await p.click('.options .swatch:has-text("Vael")'); await p.mouse.click(...await cell(p, 1, 1));
  await p.click('.options .swatch:has-text("Aldémar")'); await p.mouse.click(...await cell(p, 8, -3));
  await settle(p);
}

test('territoires : peindre, lire l’encart, et ne rien apprendre à un groupe qui ignore les noms', async () => {
  const p = await newPage();
  await realm(p);
  const w = await world(p);
  const id = (name) => Object.values(w.pois).find((x) => x.name === name).id;
  assert.deepEqual([w.biomes['0,0'].z, w.biomes['7,-3'].z, w.pois[id('Vael')].continent], [id('Vael'), id('Aldémar'), id('Aldémar')]);
  assert.match(await p.textContent('.place'), /Aldémar›Vael/);
  await newGroup(p);
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0)); await p.keyboard.press('Enter');
  await p.click('text=Vue du groupe'); await settle(p, 300);
  assert.match(await p.textContent('.place'), /Aldémar›Vael/);
  await p.keyboard.press('f'); await p.click('.toggle:has-text("Carte des continents")'); await settle(p, 300);
  assert.equal(await p.textContent('.place'), 'Terre inconnue');
  await p.click('.steps button:nth-child(2)'); await settle(p, 900);
  assert.equal(await p.isHidden('.place'), true);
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
  // L'image est bien dessinée sur la carte, au centre du pion.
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

test('zoomer agrandit les nuages avec la carte, sans les faire glisser', async () => {
  const p = await newPage({ reducedMotion: 'reduce' }); // sans dérive : seul le zoom fait bouger la brume
  await newWorld(p); await newGroup(p);
  await p.click('text=Vue du groupe'); await settle(p, 400);
  const box = await p.locator('#map').boundingBox();
  const at = [box.width * 0.8, box.height * 0.75]; // loin de l'origine du monde, là où le glissement serait le plus fort
  await p.mouse.move(box.x + at[0], box.y + at[1]);
  /** Ressemblance (1 = identique) entre l'image d'avant, agrandie autour du curseur, et celle d'après. */
  const likeness = (factor) => p.evaluate(([[cx, cy], k]) => {
    const canvas = document.querySelector('.layer-fog'), { width: w, height: h } = canvas;
    const now = canvas.getContext('2d').getImageData(0, 0, w, h).data, old = window.before;
    window.before = now;
    if (!old) return null;
    const x0 = (cx + 16) / 2, y0 = (cy + 16) / 2, a = [], b = []; // couche à demi-résolution, qui déborde de 16 px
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
  // Le fondu entre deux tailles de nuages coûte un peu ; un glissement ferait tomber à 0,8.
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
  await p.evaluate(() => { // noms longs : le cas défavorable
    document.querySelector('.brand strong').textContent = 'Les Terres du Couchant et leurs îles';
    document.querySelector('.group select option').textContent = 'La Compagnie du sel et des marées';
  });
  for (const width of [1920, 1601, 1600, 1461, 1460, 1420, 1280, 1161, 1160, 1024, 921, 920, 800]) {
    await p.setViewportSize({ width, height: 760 });
    const right = await p.evaluate(() => Math.max(...[...document.querySelectorAll('.topbar > *')].map((e) => e.getBoundingClientRect().right)));
    assert.ok(right <= width, `${width} px : dépasse de ${Math.round(right - width)} px`);
  }
  noErrors(p);
});

test('pion inconnu : signalé au MJ, « ? » pour le groupe, puis type, puis tout', async () => {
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
  await p.click('.reveal .found button:has-text("Maëlle")'); // le bandeau ouvre le pion
  assert.match(await p.textContent('.inspector'), /Que sait le groupe/);
  assert.match(await seenByGroup(), /^Personnage inconnu/);
  const give = async (what) => { await p.mouse.click(...await cell(p, 1, 0)); await p.click(`.inspector [aria-label="Informations données"] >> text=${what}`); await settle(p); };
  await give('Type');
  assert.equal(await p.isHidden('.reveal'), true);
  let text = await seenByGroup();
  assert.ok(text.startsWith('PNJ') && !text.includes('Maëlle'));
  await give('Tout');
  assert.match(await seenByGroup(), /^Maëlle/);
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
  /** Attend que le monde enregistré contienne exactement ces biomes. */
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
  await saved('-7,3', '0,0'); // Maj : emboîté
  await p.keyboard.press('Control+z');
  await p.mouse.click(...await cell(p, 8, -4));
  await saved('0,0', '8,-4'); // sans rien : exactement là où l'on clique, à une case d'écart
  await p.click('.swatch:has-text("Désert")');
  await p.mouse.click(...await cell(p, 2, 0)); await settle(p); // sur un biome : on change son terrain
  await saved('0,0', '8,-4');
  assert.equal((await world(p)).biomes['0,0'].t, 'd');

  /** Clique une case, puis attend que l'orange du contour soit présent ou absent de la couche des repères. */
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
  await outlined(10, -4, true); // le biome de la case est mis en valeur
  await outlined(4, -4, false); // la case du chenal n'appartient à aucun biome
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
