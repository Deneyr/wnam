import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcile } from '../js/storage/reconcile.js';

const doc = (name, savedAt) => ({ id: 'abcd', name, savedAt });

test('dossier et navigateur : la version la plus récente gagne', () => {
  assert.equal(reconcile(doc('a', 5), doc('b', 9), 9), 'pull');
  assert.equal(reconcile(doc('a', 9), doc('b', 5), 5), 'push');
  assert.equal(reconcile(doc('a', 5), doc('a', 9), 9), 'same');
});
test('présent d’un seul côté : il est repris', () => {
  assert.equal(reconcile(undefined, doc('b', 5), 5), 'pull'); // navigateur nettoyé
  assert.equal(reconcile(doc('a', 5), undefined), 'push');
});
test('supprimé pendant que le dossier était déconnecté : archivé, sauf s’il a été modifié depuis', () => {
  assert.equal(reconcile(undefined, doc('b', 5), 5, 8), 'archive');
  assert.equal(reconcile(undefined, doc('b', 9), 9, 8), 'pull');
});
test('fichier sans date : celle du disque fait foi', () => {
  assert.equal(reconcile(doc('a', 5), { id: 'abcd', name: 'b' }, 9), 'pull');
});
