import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { EN } from '../js/core/locales/en.js';
import { plural, setLanguage, tr } from '../js/core/i18n.js';
import { EXAMPLES } from '../js/core/examples/index.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const sources = readdirSync(new URL('js/', root), { recursive: true }).map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.js') && !f.startsWith('core/locales/')).map((f) => ({ f, text: read(`js/${f}`).replace(/\/\*[\s\S]*?\*\//g, '') }));

/** Every literal inside the parentheses of tr(…) and plural(…): covers tr(a ? 'x' : 'y') as well. */
function* textsIn(source) {
  for (const { index, 0: call } of source.matchAll(/(?<![.\w])(?:tr|plural)\(/g)) {
    let depth = 1, i = index + call.length;
    while (depth && i < source.length) {
      const c = source[i];
      if (c === "'") {
        const end = source.indexOf("'", i + 1);
        if (!/[=!]== $/.test(source.slice(0, i))) yield source.slice(i + 1, end);
        i = end;
      } else if (c === '(') depth++; else if (c === ')') depth--;
      i++;
    }
  }
}
const holes = (text) => (text.match(/\{\w+\}/g) ?? []).sort();

test('anglais : chaque texte du code et de la page a sa traduction', () => {
  const page = [...read('index.html').matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
  const used = new Set([...page, ...sources.flatMap(({ text }) => [...textsIn(text)])]);
  assert.ok(used.size > 300);
  assert.deepEqual([...used].filter((text) => /\p{L}/u.test(text) && !(text in EN)), []);
});

test('anglais : mêmes valeurs à insérer, et aucune traduction oubliée après la disparition d’un texte', () => {
  const all = sources.map(({ text }) => text).join('\n') + read('index.html');
  for (const [french, english] of Object.entries(EN)) {
    assert.deepEqual(holes(english), holes(french), french);
    assert.ok(all.includes(french), `plus utilisé : ${french}`);
  }
});

test('aucun texte français affiché sans passer par tr()', () => {
  // The examples' tables are translated on creation: checked by the next test.
  const accented = /'[^'\n]*[éèêàçùôîœÉÀ’«][^'\n]*'/g;
  for (const { f, text } of sources.filter((s) => !/^core\/(examples\/(aldemar|eclats)|i18n)/.test(s.f))) {
    const wrapped = new Set(textsIn(text));
    for (const [literal] of text.replace(/\/\/ .*$/gm, '').matchAll(accented)) assert.ok(wrapped.has(literal.slice(1, -1)), `${f} : ${literal}`);
  }
});

test('mondes d’exemple : entièrement traduits, avec les mêmes connaissances', (t) => {
  t.after(() => setLanguage('fr'));
  const knowledge = () => EXAMPLES.map((e) => e.create().campaigns.map((c) => Object.values(c.known).sort()));
  const french = knowledge();
  const missing = new Set();
  setLanguage('en', (text) => missing.add(text));
  assert.deepEqual(knowledge(), french);
  assert.deepEqual([...missing], []);
  assert.equal(EXAMPLES[1].create().world.name, 'The Shards');
});

test('le style ne dépend d’aucun texte affiché : il ne vaudrait que dans une langue', () => {
  for (const f of readdirSync(new URL('css/', root))) assert.doesNotMatch(read(`css/${f}`), /\[(aria-label|title|placeholder|alt)/, f);
});

test('valeurs insérées, pluriels, et langue inconnue', (t) => {
  t.after(() => setLanguage('fr'));
  const cells = (n) => plural(n, '{n} case', '{n} cases');
  assert.deepEqual([0, 1, 2].map(cells), ['0 case', '1 case', '2 cases']);
  setLanguage('en');
  assert.deepEqual([0, 1, 2].map(cells), ['0 hexes', '1 hex', '2 hexes']);
  assert.equal(tr('Supprimer {name}', { name: '{name} $& Vael' }), 'Delete {name} $& Vael');
  assert.equal(tr('Texte absent du catalogue'), 'Texte absent du catalogue');
  setLanguage('de');
  assert.equal(tr('Monde'), 'Monde');
});
