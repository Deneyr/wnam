/**
 * The GM's library: worlds and campaigns.
 *  - working copy in the browser (IndexedDB), fast and always available;
 *  - duplicate in a folder on the computer, if the GM has chosen one (see folder.js).
 * Every document read back goes through the schema: those from an older version of the site are upgraded.
 */
import { parseDocument } from '../core/schema.js';
import { Folder } from './folder.js';

const upgrade = (doc) => {
  try { return doc && parseDocument(doc); } catch (e) { console.error('Unreadable document, left untouched:', doc?.name, e); return undefined; }
};

const wrap = (request) => new Promise((ok, ko) => {
  request.onsuccess = () => ok(request.result);
  request.onerror = () => ko(request.error);
});

async function openTable(database, store, options) {
  const open = indexedDB.open(database, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(store, options);
  const db = await wrap(open);
  return (mode) => db.transaction(store, mode).objectStore(store);
}

async function openBase() {
  try {
    const table = await openTable('hexmonde', 'documents', { keyPath: 'id' });
    return {
      persistent: true,
      all: async () => (await wrap(table('readonly').getAll())).map(upgrade).filter(Boolean),
      get: async (id) => upgrade(await wrap(table('readonly').get(id))),
      put: (doc) => wrap(table('readwrite').put(doc)),
      remove: (id) => wrap(table('readwrite').delete(id)),
    };
  } catch {
    const memory = new Map(); // strict private browsing: work in memory, the interface warns about it
    return {
      persistent: false,
      all: async () => [...memory.values()].map((d) => structuredClone(d)),
      get: async (id) => structuredClone(memory.get(id)),
      put: async (doc) => { memory.set(doc.id, structuredClone(doc)); },
      remove: async (id) => { memory.delete(id); },
    };
  }
}

async function openSettings() {
  try {
    const table = await openTable('hexmonde-reglages', 'reglages');
    return {
      get: (key) => wrap(table('readonly').get(key)),
      set: (key, value) => wrap(value === undefined ? table('readwrite').delete(key) : table('readwrite').put(value, key)),
    };
  } catch {
    const memory = new Map();
    return { get: async (key) => memory.get(key), set: async (key, value) => { memory.set(key, value); } };
  }
}

export async function openLibrary() {
  const base = await openBase();
  const listeners = new Set();
  const folder = new Folder(await openSettings(), base, () => listeners.forEach((fn) => fn()));
  try { await folder.restore(); } catch (e) { console.error('Backup folder unreachable', e); }
  return {
    folder,
    get persistent() { return base.persistent || folder.state === 'ready'; },
    onFolderChange: (fn) => listeners.add(fn),
    all: base.all,
    get: base.get,
    async put(doc) {
      doc.savedAt = Date.now();
      await base.put(doc);
      folder.save(doc);
    },
    async remove(id) { await base.remove(id); await folder.remove(id); },
  };
}
