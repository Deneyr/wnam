/** Application d'un joueur : la vue du groupe, ses annotations et les signaux. */
import { BaseApp } from './base-app.js';
import { GuestSession } from '../net/guest-session.js';
import { getTransport } from '../net/transports.js';
import { createPlayerScene } from '../render/scene.js';

export class PlayerApp extends BaseApp {
  role = 'player'; toolset = 'player'; mode = 'player'; view = 'group';
  status = 'connecting'; peers = []; saveState = 'saved';

  constructor(renderer, code, name) {
    super(renderer);
    this.code = code; this.userName = name;
    this.session = new GuestSession(getTransport(), code, name, {
      onView: (keys, first) => {
        if (keys?.length === 0) renderer.invalidate('marks'); else renderer.refresh(keys ?? undefined);
        if (first) renderer.fit(false, false);
        this.updateSelectionMark();
        this.emit(keys ? 'data' : 'context');
      },
      onPeers: (peers) => { this.peers = peers; this.emit('context'); },
      onPing: (ping) => this.showPing(ping),
      onStatus: (status, detail) => { this.status = status; this.detail = detail; this.emit('context'); },
    });
    renderer.root.dataset.sealed = 'yes';
    renderer.setScene(createPlayerScene(() => this.session.view));
    addEventListener('pagehide', () => this.session.leave());
  }
  start() { this.session.start(); }

  get groupName() { return this.session.view.meta.name; }
  canEdit(kind) { return kind === 'annotation' && this.status === 'open'; }
  canMove(hit) { return this.canEdit(hit.kind); }
  putAnnotation(ann, patch = {}) {
    if (this.status !== 'open') return;
    const { scope, hidden, ...clean } = { ...ann, ...patch };
    this.session.putAnnotation(clean);
  }
  removeItem(kind, item) { this.session.removeAnnotation(item.id); this.select(null); }
  deleteSelection() {
    const t = this.selection;
    if (t?.kind === 'annotation' && this.canEdit('annotation') && !this.findItem(t)?.sight) this.removeItem('annotation', t);
  }
  move(hit, q, r) { const item = this.findItem(hit); if (item) this.putAnnotation(item, { q, r }); }
  ping(q, r) { this.session.ping(q, r); }
}
