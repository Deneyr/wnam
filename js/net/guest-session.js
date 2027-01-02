/** Player side of a room: holds only the view sent by the GM. Reconnects by itself. */
import { isCoord } from '../core/annotations.js';
import { applyViewPatch, emptyView } from '../core/projection.js';
import { PROTOCOL_VERSION, SILENCE_MS, decode } from './protocol.js';

const RETRY_MS = [1000, 2000, 4000, 8000, 15000];

export class GuestSession {
  view = emptyView();
  #wire = null; #tries = 0; #timer = 0; #watch = 0; #ended = false; #joined = false; #n = 0;

  /**
   * @param id  identifies this browser to the GM, who remembers its colour; never passed on to the other players
   * @param deps.onView(keys|null) · onPeers(list, taken) · onYou({ name, color }) · onHistory({ undo, redo, done }) · onPing(ping) · onMove('asked' | 'refused' | 'late' | 'replaced') · onLook({ q, r, s, color }) · onStatus(status, detail)
   */
  constructor(transport, code, { name, id }, deps) { Object.assign(this, { transport, code, name, id, deps }); }

  start() { this.#connect(); }

  async #connect() {
    if (this.#ended) return;
    this.deps.onStatus(this.#joined ? 'reconnecting' : 'connecting');
    let mine = true; // ignores echoes from an abandoned connection
    const lost = (reason) => { if (mine) { mine = false; this.#retry(reason); } };
    // The opening may happen before or after join() returns: introduce ourselves once both are there.
    let opened = false, wire = null;
    const greet = () => { if (opened && wire) this.#send({ t: 'hello', v: PROTOCOL_VERSION, name: this.name, id: this.id }); };
    try {
      wire = await this.transport.join(this.code, {
        open: () => { opened = true; greet(); },
        message: (text) => mine && this.#receive(text),
        close: () => lost('closed'),
        error: (err) => lost(err.code),
      });
      if (this.#ended || !mine) { wire.close(); return; }
      this.#wire = wire;
      greet();
      this.#alive(() => { this.#wire?.close(); lost('silence'); });
    } catch (err) { lost(err.code ?? 'network'); }
  }

  #alive(onSilence = this.onSilence) {
    this.onSilence = onSilence;
    clearTimeout(this.#watch);
    this.#watch = setTimeout(onSilence, SILENCE_MS * 2);
  }

  #retry(reason) {
    clearTimeout(this.#watch);
    this.#wire = null;
    if (this.#ended) return;
    if (!this.#joined && (reason === 'not-found' || reason === 'unsupported')) return this.#end(reason);
    if (!this.#joined && this.#tries >= 2) return this.#end(reason);
    const wait = RETRY_MS[Math.min(this.#tries++, RETRY_MS.length - 1)];
    this.deps.onStatus(this.#joined ? 'reconnecting' : 'connecting');
    this.#timer = setTimeout(() => this.#connect(), wait);
  }

  #end(reason) { this.leave(); this.deps.onStatus('ended', reason); }

  leave() {
    this.#ended = true;
    clearTimeout(this.#timer); clearTimeout(this.#watch);
    this.#wire?.close();
  }

  #receive(text) {
    const msg = decode(text);
    if (!msg) return;
    this.#alive();
    switch (msg.t) {
      case 'alive': this.#send({ t: 'alive' }); break;
      case 'welcome':
        this.view = msg.view; this.#n = msg.n;
        this.deps.onYou(msg.you);
        this.#tries = 0;
        this.deps.onView(null, !this.#joined);
        this.#joined = true;
        this.deps.onStatus('open');
        break;
      case 'patch': if (this.#joined) { this.#n = msg.n; this.deps.onView(applyViewPatch(this.view, msg.patch)); } break;
      case 'peers': this.deps.onPeers(msg.list, msg.taken); break;
      case 'you': this.deps.onYou(msg.you); break;
      case 'history': this.deps.onHistory(msg); break;
      case 'ping': this.deps.onPing(msg); break;
      case 'move': this.deps.onMove?.(msg.state); break;
      case 'look': if (isCoord(msg.q) && isCoord(msg.r) && msg.s > 0 && Number.isFinite(msg.s)) this.deps.onLook(msg); break;
      case 'refused': this.#end(msg.reason); break;
      case 'bye': this.#end('bye'); break;
    }
  }

  /** Shows it right away, the GM confirms afterwards. */
  putAnnotation(ann) { this.view.annotations[ann.id] = ann; this.#put(ann); this.deps.onView([]); }
  /** Not shown right away either: the GM may have a say first. */
  proposeMove(ann) { this.#put(ann); }
  /** Without the past of the party token: it is long, and the GM's side only believes its own. */
  #put({ past, ...ann }) { this.#send({ t: 'ann:put', ann, n: this.#n }); }
  removeAnnotation(id) { delete this.view.annotations[id]; this.#send({ t: 'ann:del', id, n: this.#n }); this.deps.onView([]); }
  /** Not shown right away: the GM's side holds this player's history, and may refuse. */
  undo() { this.#send({ t: 'undo' }); }
  redo() { this.#send({ t: 'redo' }); }
  setColor(color) { this.#send({ t: 'color', color }); }
  ping(q, r) { this.#send({ t: 'ping', q, r }); }
  #send(msg) { this.#wire?.send(JSON.stringify(msg)); }
}
