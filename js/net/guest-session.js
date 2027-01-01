/** Player side of a room: holds only the view sent by the GM. Reconnects by itself. */
import { isCoord } from '../core/annotations.js';
import { applyViewPatch, emptyView } from '../core/projection.js';
import { PROTOCOL_VERSION, SILENCE_MS, decode } from './protocol.js';

const RETRY_MS = [1000, 2000, 4000, 8000, 15000];

export class GuestSession {
  view = emptyView();
  #wire = null; #tries = 0; #timer = 0; #watch = 0; #ended = false; #joined = false;

  /** @param deps.onView(keys|null) · onPeers(list) · onPing(ping) · onLook({ q, r, s, color }) · onStatus(status, detail) */
  constructor(transport, code, name, deps) { Object.assign(this, { transport, code, name, deps }); }

  start() { this.#connect(); }

  async #connect() {
    if (this.#ended) return;
    this.deps.onStatus(this.#joined ? 'reconnecting' : 'connecting');
    let mine = true; // ignores echoes from an abandoned connection
    const lost = (reason) => { if (mine) { mine = false; this.#retry(reason); } };
    // The opening may happen before or after join() returns: introduce ourselves once both are there.
    let opened = false, wire = null;
    const greet = () => { if (opened && wire) this.#send({ t: 'hello', v: PROTOCOL_VERSION, name: this.name }); };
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
        this.view = msg.view; this.you = msg.you;
        this.#tries = 0;
        this.deps.onView(null, !this.#joined);
        this.#joined = true;
        this.deps.onStatus('open');
        break;
      case 'patch': if (this.#joined) this.deps.onView(applyViewPatch(this.view, msg.patch)); break;
      case 'peers': this.deps.onPeers(msg.list); break;
      case 'ping': this.deps.onPing(msg); break;
      case 'look': if (isCoord(msg.q) && isCoord(msg.r) && msg.s > 0 && Number.isFinite(msg.s)) this.deps.onLook(msg); break;
      case 'refused': this.#end(msg.reason); break;
      case 'bye': this.#end('bye'); break;
    }
  }

  /** Shows it right away, the GM confirms afterwards. */
  putAnnotation(ann) { this.view.annotations[ann.id] = ann; this.#send({ t: 'ann:put', ann }); this.deps.onView([]); }
  removeAnnotation(id) { delete this.view.annotations[id]; this.#send({ t: 'ann:del', id }); this.deps.onView([]); }
  ping(q, r) { this.#send({ t: 'ping', q, r }); }
  #send(msg) { this.#wire?.send(JSON.stringify(msg)); }
}
