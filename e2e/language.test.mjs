import test from 'node:test';
import assert from 'node:assert/strict';
import { cell, newPage, noErrors, settle, setup, url, world } from './helpers.mjs';

setup();

const FRENCH = /[àçèêùœ«»]|\b(le|la|les|des|du|un|une|et|est|pour|dans|groupe|monde|lieu|brume|aucun|nom)\b/i;
/** Everything readable or read aloud on the page: texts, labels, tooltips and placeholders. The language button speaks the other language. */
const readable = (p) => p.evaluate(() => {
  const out = [document.title];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.language, script, .boot')) continue;
    for (const node of el.childNodes) if (node.nodeType === 3) out.push(node.data);
    for (const name of ['aria-label', 'title', 'placeholder']) if (el.getAttribute(name)) out.push(el.getAttribute(name));
  }
  return [...new Set(out.map((s) => s.trim()).filter(Boolean))];
});
async function allEnglish(p, where) {
  const left = (await readable(p)).filter((s) => FRENCH.test(s));
  assert.deepEqual(left, [], where);
}

test('en anglais : aucun texte français, de l’accueil à la room', async () => {
  const p = await newPage({ locale: 'en-GB' });
  await p.goto(url);
  await p.waitForSelector('.examples canvas');
  assert.equal(await p.getAttribute('html', 'lang'), 'en');
  await allEnglish(p, 'welcome');
  await p.click('text=New world'); await allEnglish(p, 'new world');
  await p.fill('#ask-text', 'Test'); await p.click('dialog button:has-text("Create")');
  await p.waitForSelector('.rail .tool'); await settle(p, 300);

  for (const key of 'bclpnto') { await p.keyboard.press(key); await allEnglish(p, `world, tool ${key}`); }
  await p.keyboard.press('b'); await p.mouse.click(...await cell(p, 0, 0));
  for (const [key, q] of [['l', 0], ['p', 1], ['n', -1]]) {
    await p.keyboard.press(key); await p.mouse.click(...await cell(p, q, 0)); await p.waitForSelector('.inspector input:focus');
    await allEnglish(p, `inspector, ${key}`);
    await p.keyboard.press('Escape');
  }
  await p.keyboard.press('t'); await allEnglish(p, 'territories');
  await p.keyboard.press('v'); await p.mouse.click(...await cell(p, 2, 0)); await settle(p);
  await allEnglish(p, 'inspector, hex');
  assert.equal(Object.keys((await world(p)).pois).length, 3);

  await p.click('.topbar >> text=Campaign'); await allEnglish(p, 'new party');
  await p.fill('#ask-text', 'The Wolves'); await p.click('dialog button:has-text("Create")');
  await p.waitForSelector('.rail .tool:has-text("Fog")');
  for (const key of 'gfop') { await p.keyboard.press(key); await allEnglish(p, `campaign, tool ${key}`); }
  await p.keyboard.press('g'); await p.mouse.click(...await cell(p, 0, 0));
  await p.waitForSelector('.reveal:not([hidden])'); await allEnglish(p, 'fog to lift');
  await p.keyboard.press('Enter'); await settle(p, 200); await allEnglish(p, 'discoveries');
  await p.click('.found button >> nth=0'); await allEnglish(p, 'inspector, token in a campaign');
  await p.click('.topbar >> text=Party view'); await settle(p, 200);
  for (const q of [2, 9]) { await p.mouse.click(...await cell(p, q, 0)); await allEnglish(p, `party view, hex ${q}`); }
  await p.keyboard.press('Control+z'); await allEnglish(p, 'undo');

  await p.click('.topbar [aria-label="Help"]'); await allEnglish(p, 'help');
  await p.click('dialog button:has-text("Change the shortcuts")'); await p.click('.shortcuts [data-action=ping]'); await allEnglish(p, 'choosing a key');
  await p.keyboard.press('c'); await allEnglish(p, 'shortcuts'); await p.click('dialog button:has-text("Done")');
  await p.click('.topbar >> text=World'); await settle(p, 200); await p.keyboard.press('v'); await p.mouse.click(...await cell(p, 0, 0)); await allEnglish(p, 'party token in the world');
  await p.click('.save'); await allEnglish(p, 'my worlds'); await p.click('dialog.library [aria-label="Close"]');
  await p.click('text=Open a room'); await allEnglish(p, 'room');
  noErrors(p);
});

test('le choix de la langue l’emporte sur celle du navigateur, et reste', async () => {
  const p = await newPage();
  await p.goto(url);
  await p.waitForSelector('text=Nouveau monde');
  assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Nouveau monde'); // not the flag: Enter must not change the language
  await p.click('.welcome [aria-label="Switch to English"]');
  await p.waitForSelector('text=New world');
  await p.reload(); await p.waitForSelector('text=New world');
  await p.click('.examples button >> nth=1'); await p.waitForSelector('.rail .tool');
  assert.equal(await p.textContent('.brand strong'), 'The Shards');
  assert.match(await p.getAttribute('.topbar .language img', 'src'), /en\.svg$/);
  await p.click('.topbar [aria-label="Passer en français"]');
  await p.waitForSelector('.topbar [aria-label="Aide"]');
  assert.equal(await p.textContent('.brand strong'), 'The Shards'); // names belong to the world: they are not translated
  noErrors(p);
});

test('un joueur peut changer de langue avant d’entrer, et taper son nom sans viser le drapeau', async () => {
  const p = await newPage();
  await p.goto(`${url}#room=ABC234`); await p.waitForSelector('#ask-text');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'ask-text');
  await p.click('dialog [aria-label="Switch to English"]');
  await p.waitForSelector('text=Join room ABC234');
  noErrors(p);
});

test('en anglais : le bandeau tient aussi à toutes les largeurs', async () => {
  const p = await newPage({ locale: 'en-GB' });
  await p.goto(url); await p.click('.examples button >> nth=1'); await p.waitForSelector('.rail .tool');
  await p.click('.topbar >> text=Campaign');
  for (const width of [1440, 1280, 1100, 1024, 900, 820, 768]) {
    await p.setViewportSize({ width, height: 800 }); await settle(p, 100);
    assert.ok(await p.evaluate(() => { const bar = document.querySelector('.topbar'); return bar.scrollWidth <= bar.clientWidth; }), `${width} px`);
    assert.equal(await p.locator('[data-action=redo]').isVisible(), width > 920);
  }
  await p.setViewportSize({ width: 390, height: 780 }); await settle(p, 100);
  assert.equal(await p.locator('.zoom [data-action=zoom]:visible').count(), 0); // on a phone, two fingers do it
  noErrors(p);
});

test('ni français ni anglais : l’anglais par défaut', async () => {
  const p = await newPage({ locale: 'de-DE' });
  await p.goto(url); await p.waitForSelector('text=New world');
  noErrors(p);
});

test('Golarion : mention de Paizo à l’accueil et dans l’aide, carte téléchargée au clic seulement', async () => {
  const p = await newPage({ locale: 'en-GB' }), asked = [];
  p.on('request', (r) => asked.push(r.url()));
  await p.goto(url); await p.waitForSelector('.examples .wide');
  assert.match(await p.textContent('.examples .legal'), /under Paizo's Community Use Policy .* not published, endorsed, or specifically approved by Paizo/);
  assert.ok(!asked.some((u) => u.endsWith('golarion.json')));
  await p.click('.examples .wide'); await p.waitForSelector('.rail .tool'); await settle(p);
  const made = await world(p);
  assert.equal(made.name, 'Golarion, the Inner Sea');
  assert.match(made.credit, /owned by Paizo Inc\./);
  await p.click('.topbar [aria-label="Help"]');
  assert.ok(await p.locator('dialog .legal').isVisible());
  await allEnglish(p, 'Golarion');
  noErrors(p);
});

test('Golarion indisponible : un message, et l’exemple reste cliquable', async () => {
  const p = await newPage();
  await p.route('**/golarion.json', (r) => r.fulfill({ status: 404, body: '' }));
  await p.goto(url); await p.click('.examples .wide');
  await p.waitForSelector('text=Exemple indisponible');
  assert.ok(await p.locator('.examples .wide').isEnabled());
  assert.equal(await world(p), undefined);
});
