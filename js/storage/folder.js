/**
 * Dossier de sauvegarde choisi par le MJ sur son ordinateur (Chrome, Edge et navigateurs de la même famille).
 *
 * Un fichier .json par monde et par campagne. Rien n'est jamais détruit : une version remplacée
 * ou un document supprimé part dans le sous-dossier « archives ».
 * state : 'none' | 'locked' (le navigateur attend l'accord du MJ) | 'ready' | 'error'
 */
import { parseDocument } from '../core/schema.js';
import { fileNameOf } from './files.js';
import { reconcile } from './reconcile.js';

const ARCHIVE = 'archives';
const WRITE_DELAY = 1500; // regroupe les écritures : un dossier synchronisé dans le cloud n'est pas saturé
const ACCESS = { mode: 'readwrite' };

export const folderSupported = () => 'showDirectoryPicker' in globalThis;

export class Folder {
  state = 'none'; name = ''; busy = false;
  #handle = null; #files = new Map(); #queue = new Map(); #timer = 0; #chain = Promise.resolve();

  /** @param settings { get(key), set(key, value) } · base : bibliothèque du navigateur · onChange() */
  constructor(settings, base, onChange) { Object.assign(this, { settings, base, onChange }); }

  /** Au démarrage : reprend le dossier connu si le navigateur l'autorise encore. */
  async restore() {
    const handle = folderSupported() ? await this.settings.get('folder') : null;
    if (!handle) return;
    this.#handle = handle; this.name = handle.name;
    if (await handle.queryPermission(ACCESS) === 'granted') await this.#start(); else this.#set('locked');
  }

  /** À appeler depuis un clic. Renvoie les identifiants repris du dossier, ou null si le MJ renonce. */
  async choose() {
    let handle;
    try { handle = await showDirectoryPicker({ id: 'hexmonde', startIn: 'documents', ...ACCESS }); } catch (e) {
      if (e.name === 'AbortError') return null;
      throw e;
    }
    await this.flush();
    this.#handle = handle; this.name = handle.name;
    await this.settings.set('folder', handle);
    return this.#start();
  }

  /** À appeler depuis un clic : le navigateur redemande l'accord après un redémarrage. */
  async unlock() {
    if (await this.#handle.requestPermission(ACCESS) !== 'granted') return null;
    return this.#start();
  }

  async forget() {
    await this.flush();
    this.#handle = null; this.name = ''; this.#files.clear();
    await this.settings.set('folder', undefined);
    this.#set('none');
  }

  save(doc) {
    if (this.state === 'none' || this.state === 'locked') return;
    this.#queue.set(doc.id, doc);
    this.busy = true;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), WRITE_DELAY);
    this.onChange();
  }

  flush() {
    clearTimeout(this.#timer);
    return this.#serial(async () => {
      const docs = [...this.#queue.values()];
      this.#queue.clear();
      try {
        for (const doc of docs) await this.#write(doc);
        if (docs.length) this.state = 'ready';
      } catch (e) {
        console.error('Écriture dans le dossier impossible', e);
        docs.forEach((d) => { if (!this.#queue.has(d.id)) this.#queue.set(d.id, d); }); // repris à la prochaine sauvegarde
        this.state = e.name === 'NotAllowedError' ? 'locked' : 'error';
      }
      this.busy = false;
      this.onChange();
    });
  }

  async remove(id) {
    this.#queue.delete(id);
    if (this.state === 'none') return;
    const deleted = (await this.settings.get('deleted')) ?? {};
    await this.settings.set('deleted', { ...deleted, [id]: Date.now() });
    if (this.state !== 'ready') return; // le fichier sera archivé à la prochaine connexion
    await this.#serial(async () => {
      const known = this.#files.get(id);
      if (known) { await this.#archive(known.name); await this.#handle.removeEntry(known.name); this.#files.delete(id); }
    }).catch((e) => console.error('Archivage impossible', e));
  }

  // ——— Interne ———
  #set(state) { this.state = state; this.onChange(); }
  #serial(task) { const run = this.#chain.then(task); this.#chain = run.catch(() => {}); return run; }

  async #start() {
    try {
      const pulled = await this.#serial(() => this.#sync());
      this.#set('ready');
      return pulled;
    } catch (e) {
      this.#set('error');
      throw e;
    }
  }

  /** Met d'accord le dossier et le navigateur : la version la plus récente gagne, l'autre est archivée. */
  async #sync() {
    const found = await this.#scan();
    const local = new Map((await this.base.all()).map((d) => [d.id, d]));
    const deleted = (await this.settings.get('deleted')) ?? {};
    const pulled = [];
    for (const id of new Set([...found.keys(), ...local.keys()])) {
      const theirs = found.get(id), mine = local.get(id);
      const verdict = reconcile(mine, theirs?.doc, theirs?.time, deleted[id]);
      if (verdict === 'push') await this.#write(mine, Boolean(theirs));
      else if (verdict === 'archive') { await this.#archive(theirs.name); await this.#handle.removeEntry(theirs.name); this.#files.delete(id); }
      else if (verdict === 'pull') {
        if (mine) await this.#archiveText(theirs.name, JSON.stringify(mine));
        await this.base.put(theirs.doc);
        pulled.push(id);
      }
    }
    await this.settings.set('deleted', {});
    return pulled;
  }

  async #scan() {
    const found = new Map();
    this.#files.clear();
    for await (const [name, entry] of this.#handle.entries()) {
      if (entry.kind !== 'file' || !name.endsWith('.json')) continue;
      const file = await entry.getFile();
      let doc;
      try { doc = parseDocument(await file.text()); } catch { continue; } // pas un fichier WNAM : on n'y touche pas
      const other = found.get(doc.id);
      if (other && (other.doc.savedAt ?? other.time) >= (doc.savedAt ?? file.lastModified)) continue;
      found.set(doc.id, { doc, name, time: file.lastModified });
      this.#files.set(doc.id, { name, time: file.lastModified });
    }
    return found;
  }

  async #write(doc, archiveFirst = false) {
    const known = this.#files.get(doc.id);
    const name = known?.name ?? await this.#freeName(fileNameOf(doc));
    if (known) {
      const now = await this.#timeOf(name);
      // Fichier modifié par un autre ordinateur ou un autre programme : on garde sa version à côté.
      if (now !== null && (archiveFirst || now !== known.time)) await this.#archive(name);
    }
    await this.#put(this.#handle, name, JSON.stringify(doc));
    this.#files.set(doc.id, { name, time: await this.#timeOf(name) });
  }

  /** Le navigateur n'échange l'ancien fichier contre le nouveau qu'à close() : pas de fichier à moitié écrit. */
  async #put(dir, name, text) {
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await out.write(text);
    await out.close();
  }
  async #timeOf(name) {
    try { return (await (await this.#handle.getFileHandle(name)).getFile()).lastModified; } catch (e) {
      if (e.name === 'NotFoundError') return null;
      throw e;
    }
  }
  async #freeName(name) {
    const cut = name.indexOf('.');
    for (let n = 1; ; n++) {
      const candidate = n === 1 ? name : `${name.slice(0, cut)}-${n}${name.slice(cut)}`;
      if (await this.#timeOf(candidate) === null) return candidate;
    }
  }
  async #archive(name) { await this.#archiveText(name, await (await (await this.#handle.getFileHandle(name)).getFile()).text()); }
  async #archiveText(name, text) {
    const dir = await this.#handle.getDirectoryHandle(ARCHIVE, { create: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    await this.#put(dir, name.replace(/\.json$/, `.${stamp}.json`), text);
  }
}
