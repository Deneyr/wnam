/**
 * GM side of a room. Has authority: filters what goes out, checks everything that comes in.
 * No DOM and no storage access, so that it could one day run on a server.
 */
import { ANNOTATION_COLORS, cleanText, isCoord, isDirection, isId, sanitizeAnnotation } from '../core/annotations.js';
import { lastStand } from '../core/campaign.js';
import { diffViews, emptyView } from '../core/projection.js';
import { HEARTBEAT_MS, MAX_MESSAGE, PROTOCOL_VERSION, SILENCE_MS, decode } from './protocol.js';
import { tr } from '../core/i18n.js';

const MAX_PEERS = 24;
const MAX_ANNOTATIONS = 1000;
const RATE = { burst: 40, perSecond: 20 };
const CALM_MS = 1000;

export class HostSession {
  #peers = new Map(); #sent = emptyView(); #wire = null; #flush = 0; #beat = 0;

  /**
   * @param deps.getView()             current projection for the party
   * @param deps.getAnnotation(id)     campaign annotation, gmOnly ones included
   * @param deps.countAnnotations()
   * @param deps.putAnnotation(ann, author) / deps.removeAnnotation(id)
   * @param deps.onPeers(list) · deps.onPing(ping) · deps.onStatus(status, err)
   */
  constructor(transport, deps) { this.transport = transport; this.deps = deps; }

  async open(code) {
    this.code = code;
    this.#wire = await this.transport.host(code, {
      open: () => this.deps.onStatus('open'),
      connect: (id) => this.#peers.set(id, { id, name: null, seen: Date.now(), tokens: RATE.burst, at: Date.now(), touched: new Set(), resend: 0 }),
      message: (id, text) => this.#receive(id, text),
      disconnect: (id) => { if (this.#peers.delete(id)) this.#announce(); },
      error: (err) => this.deps.onStatus('error', err),
    });
    this.#beat = setInterval(() => this.#heartbeat(), HEARTBEAT_MS);
  }

  close() {
    clearInterval(this.#beat); clearTimeout(this.#flush);
    this.#broadcast({ t: 'bye' });
    this.#wire?.close();
    this.#peers.clear();
    this.deps.onStatus('closed');
  }

  /** Call after any change to the world or the campaign: batches and sends only the difference. */
  sync() {
    this.#flush ||= setTimeout(() => { this.#flush = 0; this.#publish(); }, 50);
  }

  /** Sends the difference to everyone but `except`, then corrects the players whose annotation was not kept as is. */
  #publish(except = null) {
    const view = structuredClone(this.deps.getView());
    const patch = diffViews(this.#sent, view);
    this.#sent = view;
    const text = patch && JSON.stringify({ t: 'patch', patch });
    const sent = new Set([...Object.keys(patch?.set.annotations ?? {}), ...(patch?.del.annotations ?? [])]);
    for (const peer of this.#peers.values()) {
      if (!peer.name || peer === except) continue;
      if (text) this.#wire?.send(peer.id, text);
      const fix = { set: {}, del: {} };
      for (const id of peer.touched) {
        if (sent.has(id)) continue; // the difference has just given them the right version
        if (Object.hasOwn(view.annotations, id)) (fix.set.annotations ??= {})[id] = view.annotations[id];
        else (fix.del.annotations ??= []).push(id);
      }
      peer.touched.clear();
      if (fix.set.annotations || fix.del.annotations) this.#send(peer.id, { t: 'patch', patch: fix });
    }
  }

  ping(q, r, by, color) {
    const ping = { t: 'ping', q, r, by, color };
    this.#broadcast(ping);
    this.deps.onPing(ping);
  }

  /** Brings the players' screens to a cell. s: zoom, in pixels per cell. */
  look(q, r, s, color) { this.#broadcast({ t: 'look', q, r, s, color }); }

  get peers() { return [...this.#peers.values()].filter((p) => p.name).map(({ id, name, color }) => ({ id, name, color })); }

  #receive(id, text) {
    const peer = this.#peers.get(id);
    if (!peer) return;
    if (!this.#allow(peer)) return this.#resendLater(peer);
    const msg = decode(text, MAX_MESSAGE);
    if (!msg) return;
    peer.seen = Date.now();
    if (msg.t === 'hello') return this.#welcome(peer, msg);
    if (!peer.name) return; // nothing is accepted before the introduction
    if (msg.t === 'ann:put') { this.#touch(peer, msg.ann?.id); this.#putAnnotation(peer, msg.ann); }
    else if (msg.t === 'ann:del' && isId(msg.id)) {
      this.#touch(peer, msg.id);
      const current = this.deps.getAnnotation(msg.id);
      if (current && !current.gmOnly && !current.sight) this.deps.removeAnnotation(msg.id);
    } else if (msg.t === 'ping' && isCoord(msg.q) && isCoord(msg.r)) this.ping(msg.q, msg.r, peer.name, peer.color);
  }

  #welcome(peer, msg) {
    const refuse = (reason) => { this.#send(peer.id, { t: 'refused', reason }); this.#wire.kick(peer.id); this.#peers.delete(peer.id); };
    if (msg.v !== PROTOCOL_VERSION) return refuse('version');
    if (this.peers.length >= MAX_PEERS) return refuse('full');
    peer.name = cleanText(msg.name, 30).trim() || tr('Joueur');
    peer.color = ANNOTATION_COLORS[this.peers.length % ANNOTATION_COLORS.length];
    // Pending messages go out first, so that everyone starts again from the same base.
    this.#sendAll(peer);
    this.#announce();
  }

  /** The whole view to one player, on arrival or to start again from a sound base. */
  #sendAll(peer) {
    this.#publish(peer);
    peer.touched.clear();
    this.#send(peer.id, { t: 'welcome', v: PROTOCOL_VERSION, view: this.#sent, you: { name: peer.name, color: peer.color } });
  }

  /** The player shows their changes without waiting, so always send the GM's version back. */
  #touch(peer, id) { if (isId(id)) { peer.touched.add(id); this.sync(); } }

  /** Messages dropped unread: there is no telling what is missing, so send everything again, once the burst is over. */
  #resendLater(peer) {
    clearTimeout(peer.resend);
    peer.resend = setTimeout(() => { if (peer.name && this.#peers.get(peer.id) === peer) this.#sendAll(peer); }, CALM_MS);
  }

  #putAnnotation(peer, raw) {
    const ann = sanitizeAnnotation(raw);
    if (!ann) return;
    const current = this.deps.getAnnotation(ann.id);
    if (current?.gmOnly) return;
    if (!current && this.deps.countAnnotations() >= MAX_ANNOTATIONS) return;
    // The party token's settings belong to the GM: a player may move it, not change them.
    delete ann.gmOnly; delete ann.sight; delete ann.glimpse; delete ann.autoReveal; delete ann.toward; delete ann.rest;
    if (current?.sight) {
      ann.kind = 'token'; ann.sight = current.sight;
      if (current.glimpse) ann.glimpse = current.glimpse;
      if (current.autoReveal) ann.autoReveal = true;
      if (isDirection(raw.toward)) Object.assign(ann, { toward: raw.toward, rest: lastStand(current) }); // rest: worked out here, never taken from the player
    }
    ann.author = current ? current.author : peer.name;
    this.deps.putAnnotation(ann);
  }

  /** Rate limit per player: a runaway client cannot freeze the game. */
  #allow(peer) {
    const now = Date.now();
    peer.tokens = Math.min(RATE.burst, peer.tokens + ((now - peer.at) / 1000) * RATE.perSecond);
    peer.at = now;
    if (peer.tokens < 1) return false;
    peer.tokens -= 1;
    return true;
  }

  #heartbeat() {
    for (const p of [...this.#peers.values()]) {
      if (Date.now() - p.seen > SILENCE_MS) { this.#wire.kick(p.id); this.#peers.delete(p.id); this.#announce(); }
    }
    this.#broadcast({ t: 'alive' });
  }
  #announce() { const list = this.peers.map(({ name, color }) => ({ name, color })); this.#broadcast({ t: 'peers', list }); this.deps.onPeers(this.peers); }
  #send(id, msg) { this.#wire?.send(id, JSON.stringify(msg)); }
  #broadcast(msg) { const text = JSON.stringify(msg); for (const p of this.#peers.values()) if (p.name) this.#wire?.send(p.id, text); }
}
