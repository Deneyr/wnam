import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAIZO_NOTICE, createGolarion } from '../js/core/examples/golarion.js';
import { setLanguage } from '../js/core/i18n.js';
import { parseDocument } from '../js/core/schema.js';
import { strayLand } from '../js/core/territories.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const text = read('assets/examples/golarion.json'), file = () => JSON.parse(text);

test('Golarion : monde valide, sans perte à la relecture, et nouveaux identifiants à chaque ouverture', () => {
  const { world, campaigns: [party] } = createGolarion(file()), again = createGolarion(file()).world;
  assert.deepEqual(parseDocument(JSON.stringify(world)), world);
  assert.deepEqual(parseDocument(JSON.stringify(party)), party);
  assert.equal(party.worldId, world.id);
  assert.notEqual(world.id, again.id);
  assert.equal(strayLand(world).count, 0);
});

test('Golarion : noms en anglais quand la page est en anglais', (t) => {
  t.after(() => setLanguage('fr'));
  const names = () => { const { world } = createGolarion(file()); return [world.name, ...Object.values(world.pois).map((p) => p.name)]; };
  assert.ok(names().includes('Mer Intérieure'));
  setLanguage('en');
  const english = names();
  assert.ok(english.includes('Inner Sea') && english.includes('Hold of Belkzen'));
  assert.deepEqual(english.filter((name) => /[éèêàçùôîœ]/i.test(name)), []);
});

test('Golarion : la notice de Paizo est complète, affichable et suit le fichier exporté', () => {
  const flat = (s) => s.replace(/\s+/g, ' ');
  for (const part of ['owned by Paizo Inc.', 'Community Use Policy (paizo.com/communityuse)', 'expressly prohibited from charging you', 'not published, endorsed, or specifically approved by Paizo']) assert.ok(PAIZO_NOTICE.includes(part), part);
  assert.equal(file().notice, PAIZO_NOTICE);
  assert.equal(parseDocument(JSON.stringify(createGolarion(file()).world)).credit, PAIZO_NOTICE);
  for (const path of ['assets/examples/LICENSE-golarion.txt', 'LICENCES-TIERCES.md', 'README.md', 'README.fr.md']) assert.ok(flat(read(path)).includes(PAIZO_NOTICE), path);
});

test('Golarion : aucune image dans le fichier, et rien dans le code sous licence MIT', () => {
  assert.doesNotMatch(text, /data:image|https?:/);
  assert.deepEqual(file().world.icons, {});
  assert.doesNotMatch(read('js/core/examples/index.js'), /golarion/i);
});