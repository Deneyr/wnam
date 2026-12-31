/** Dossier de sauvegarde : vrais fichiers et vraies poignées (espace privé du navigateur) ; seul le sélecteur est simulé. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cell, newGroup, newPage, newWorld, noErrors, settle, setup, url } from './helpers.mjs';

setup();

const fakePicker = (context) => context.addInitScript(() => {
  if (!globalThis.FileSystemHandle) return;
  window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Mes parties', { create: true });
  FileSystemHandle.prototype.queryPermission = async () => (sessionStorage.lock ? 'prompt' : 'granted');
  FileSystemHandle.prototype.requestPermission = async () => { delete sessionStorage.lock; return 'granted'; };
});
const files = (p) => p.evaluate(async () => {
  const out = {};
  for await (const [name, h] of (await showDirectoryPicker()).entries()) {
    if (h.kind === 'file') out[name] = JSON.parse(await (await h.getFile()).text());
    else { out[name] = []; for await (const [n] of h.entries()) out[name].push(n); }
  }
  return out;
});
const count = async (p) => Object.keys((await files(p))['terres.monde.json'].biomes).length;

test('choisir, écrire, reconnecter, reprendre, nettoyer, supprimer', async () => {
  const p = await newPage({ prepare: fakePicker });
  await newWorld(p, 'Terres');
  assert.match(await p.textContent('.save'), /ici seulement/);
  await p.click('.save'); await p.click('text=Choisir un dossier'); await settle(p);
  assert.deepEqual(Object.keys(await files(p)), ['terres.monde.json']);
  await p.click('dialog [aria-label="Fermer"]');

  await p.keyboard.press('b'); await p.mouse.click(...await cell(p, 0, 0)); await settle(p, 2600);
  assert.equal(await count(p), 1);
  await newGroup(p); await settle(p, 2200);
  assert.ok((await files(p))['les-loups.campagne.json']);

  // Accord à redonner : on travaille quand même, puis tout se remet d'accord.
  await p.evaluate(() => { sessionStorage.lock = '1'; });
  await p.reload(); await p.waitForSelector('.rail .tool');
  assert.match(await p.textContent('.save'), /Reconnecter/);
  await p.keyboard.press('b'); await p.mouse.click(1100, 600); await settle(p, 2300);
  assert.equal(await count(p), 1);
  await p.click('.save'); await p.click('dialog >> text=Reconnecter'); await settle(p);
  assert.equal(await count(p), 2);
  assert.equal((await files(p)).archives.length, 1);

  // Version plus récente venue d'un autre ordinateur.
  await p.evaluate(async () => {
    const h = await (await showDirectoryPicker()).getFileHandle('terres.monde.json');
    const doc = JSON.parse(await (await h.getFile()).text());
    const out = await h.createWritable();
    await out.write(JSON.stringify({ ...doc, name: 'Terres du PC 2', savedAt: Date.now() + 1000 })); await out.close();
  });
  await p.reload(); await p.waitForSelector('.rail .tool');
  assert.match(await p.textContent('.brand'), /PC 2/);
  noErrors(p);

  // Navigateur nettoyé : le dossier rend tout.
  await p.goto(`${url}package.json`);
  await p.evaluate(async () => {
    localStorage.clear();
    for (const d of await indexedDB.databases()) await new Promise((ok) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onblocked = ok; });
  });
  await p.goto(url); await settle(p, 400);
  assert.equal(await p.locator('.world').count(), 0);
  await p.click('text=Ouvrir mon dossier'); await p.click('.world .open');
  await p.waitForSelector('.rail .tool'); await p.click('.topbar >> text=Campagne');
  assert.match(await p.textContent('.topbar'), /Les Loups/);

  // Suppression : archivée, pas détruite.
  await p.click('.brand'); await p.click('[aria-label="Supprimer Les Loups"]');
  await p.click('dialog.small button:has-text("Supprimer")'); await settle(p);
  const left = await files(p);
  assert.ok(!left['les-loups.campagne.json']);
  assert.ok(left.archives.some((n) => n.startsWith('les-loups')));
});
