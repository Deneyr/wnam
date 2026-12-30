import { isWorld, parseDocument } from '../core/schema.js';

const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'sans-nom';
export const fileNameOf = (doc) => `${slug(doc.name)}.${isWorld(doc) ? 'monde' : 'campagne'}.json`;

export function downloadDocument(doc) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: fileNameOf(doc) });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Ouvre le sélecteur de fichiers. Renvoie les documents valides ; lève FileError sinon. */
export function pickDocuments() {
  return new Promise((ok, ko) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json', multiple: true });
    input.addEventListener('change', async () => {
      try { ok(await Promise.all([...input.files].map(async (f) => parseDocument(await f.text())))); } catch (e) { ko(e); }
    });
    input.addEventListener('cancel', () => ok([]));
    input.click();
  });
}
