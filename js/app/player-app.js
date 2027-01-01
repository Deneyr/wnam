/** A player's application: the party's view, its annotations and the pings. */
import { BaseApp } from './base-app.js';
import { GuestSession } from '../net/guest-session.js';
import { getTransport } from '../net/transports.js';
import { createPlayerScene } from '../render/scene.js';
import { hexToWorld } from '../core/hex.js';
import { isByGm, isId, playerRights } from '../core/annotations.js';
import { randomId } from '../core/ids.js';
import { tr } from '../core/i18n.js';

/** Told to the GM only, who gives this browser its colour back from one session to the next. */
function browserId() {
  try {
    const known = localStorage.getItem('hexmonde.player');
    if (isId(known)) return known;
    const id = randomId();
    localStorage.setItem('hexmonde.player', id);
    return id;
  } catch { return randomId(); }
}
const ANSWERS = {
  undo: tr('Votre dernière action est annulée.'), redo: tr('Votre action est rétablie.'),
  stale: tr('Impossible : quelqu’un a modifié cet élément depuis. Sa version reste.'),
};

export class PlayerApp extends BaseApp {
  role = 'player'; toolset = 'player'; mode = 'player'; view = 'group';
  status = 'connecting'; peers = []; saveState = 'saved';
  color = null;  // this player's own, given by the GM's side
  taken = [];    // colours held by someone, this player included
  canUndo = false; canRedo = false;
  /** This player's own choice, kept in their browser. */
  biomeNames = true;

  /** notify(message): see GmApp. */
  constructor(renderer, code, name, notify) {
    super(renderer);
    this.notify = notify;
    try { this.biomeNames = localStorage.getItem('hexmonde.biomeNames') !== 'no'; } catch { /* a convenience */ }
    renderer.biomeNames = this.biomeNames;
    this.code = code; this.userName = name;
    this.session = new GuestSession(getTransport(), code, { name, id: browserId() }, {
      onView: (keys, first) => {
        if (keys?.length === 0) renderer.invalidate('marks'); else renderer.refresh(keys ?? undefined);
        if (first) renderer.fit(false, false);
        this.updateSelectionMark();
        this.emit(keys ? 'data' : 'context');
      },
      onPeers: (peers, taken) => { this.peers = peers; this.taken = taken; this.emit('context'); },
      onYou: ({ name, color }) => { this.userName = name; this.#wear(color); }, // the GM's side may have changed the name
      onHistory: ({ undo, redo, done }) => {
        this.canUndo = undo; this.canRedo = redo;
        if (done) notify(ANSWERS[done]);
        this.emit('history');
      },
      onPing: (ping) => this.showPing(ping),
      onLook: (look) => this.whenFree(() => this.#look(look)),
      onStatus: (status, detail) => { this.status = status; this.detail = detail; this.emit('context'); },
    });
    renderer.root.dataset.sealed = 'yes';
    renderer.setScene(createPlayerScene(() => this.session.view));
    addEventListener('pagehide', () => this.session.leave());
  }
  /** Also the colour of their next notes and tokens, unless they have picked another one for those. */
  #wear(color) {
    if (!this.color || this.ui.color === this.color) this.ui.color = color;
    this.color = color;
    this.emit('context');
  }
  chooseColor(color) { if (this.status === 'open') this.session.setColor(color); }
  undo() { if (this.status === 'open' && this.canUndo) this.session.undo(); }
  redo() { if (this.status === 'open' && this.canRedo) this.session.redo(); }
  /** The GM shows the table a spot: the view glides there, at the GM's zoom. */
  #look({ q, r, s, color }) {
    const [x, y] = hexToWorld(q, r);
    this.renderer.camera.flyTo({ x, y, s });
    this.showPing({ q, r, color });
    this.notify(tr('Le MJ vous montre un endroit.'));
  }
  setBiomeNames(on) {
    this.biomeNames = this.renderer.biomeNames = on;
    try { localStorage.setItem('hexmonde.biomeNames', on ? 'yes' : 'no'); } catch { /* a convenience */ }
    this.renderer.invalidate('marks');
  }
  start() { this.session.start(); }

  get groupName() { return this.session.view.meta.name; }
  /** For display only, like the next two: the GM's side checks it again. */
  canEdit(kind, item) { return kind === 'annotation' && this.status === 'open' && playerRights(item, this.userName) === 'all'; }
  canRemove(ann) { return !ann.sight && !isByGm(ann); }
  canMove(hit) { return hit.kind === 'annotation' && this.status === 'open' && playerRights(hit.item) !== 'none'; }
  putAnnotation(ann, patch = {}) {
    if (this.status !== 'open') return;
    const { scope, hidden, ...clean } = { ...ann, ...patch };
    this.session.putAnnotation(clean);
  }
  get noteColor() { return this.color; }
  canNote(poi) { return this.status === 'open' && Boolean(poi.notes); }
  removeNote(note) { this.session.removeAnnotation(note.id); }
  removeItem(kind, item) { this.session.removeAnnotation(item.id); this.select(null); }
  deleteSelection() {
    const t = this.selection, item = t?.kind === 'annotation' && this.status === 'open' ? this.findItem(t) : null;
    if (item && this.canRemove(item)) this.removeItem('annotation', t);
    else if (item && !item.sight) this.notify(tr('Cette annotation est au MJ : lui seul peut la modifier ou la supprimer.'));
  }
  move(hit, spot) { const item = this.findItem(hit); if (item) this.putAnnotation(item, spot); }
  ping(q, r) { this.session.ping(q, r); }
}
