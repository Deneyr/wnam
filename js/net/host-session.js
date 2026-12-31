/**
 * Room côté MJ. Fait autorité : filtre ce qui part, contrôle tout ce qui arrive.
 * Sans DOM ni accès au stockage, pour pouvoir tourner un jour sur un serveur.
 */
import { ANNOTATION_COLORS, cleanText, isCoord, isId, sanitizeAnnotation } from '../core/annotations.js';
import { diffViews, emptyView } from '../core/projection.js';
import { HEARTBEAT_MS, MAX_MESSAGE, PROTOCOL_VERSION, SILENCE_MS, decode } from './protocol.js';

const MAX_PEERS = 24;
const MAX_ANNOTATIONS = 1000;
const RATE = { burst: 40, perSecond: 20 };
const CALM_MS = 1000;

export class HostSession {
  #peers = new Map(); #sent = emptyView(); #wire = null; #flush = 0; #beat = 0;

  /**
   * @param deps.getView()             projection courante du groupe
   * @param deps.getAnnotation(id)     annotation de campagne, y compris gmOnly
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

  /** À appeler après toute modification du monde ou de la campagne : regroupe et n'envoie que l'écart. */
  sync() {
    this.#flush ||= setTimeout(() => { this.#flush = 0; this.#publish(); }, 50);
  }

  /** Envoie l'écart à tous, sauf à `except`, puis détrompe les joueurs dont une annotation n'a pas été retenue telle quelle. */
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
        if (sent.has(id)) continue; // l'écart vient de lui donner la bonne version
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

  get peers() { return [...this.#peers.values()].filter((p) => p.name).map(({ id, name, color }) => ({ id, name, color })); }

  #receive(id, text) {
    const peer = this.#peers.get(id);
    if (!peer) return;
    if (!this.#allow(peer)) return this.#resendLater(peer);
    const msg = decode(text, MAX_MESSAGE);
    if (!msg) return;
    peer.seen = Date.now();
    if (msg.t === 'hello') return this.#welcome(peer, msg);
    if (!peer.name) return; // rien n'est accepté avant la présentation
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
    peer.name = cleanText(msg.name, 30).trim() || 'Joueur';
    peer.color = ANNOTATION_COLORS[this.peers.length % ANNOTATION_COLORS.length];
    // Les envois en attente partent d'abord, pour que chacun reparte de la même base.
    this.#sendAll(peer);
    this.#announce();
  }

  /** Toute la vue à un joueur, à son arrivée ou pour repartir sur de bonnes bases. */
  #sendAll(peer) {
    this.#publish(peer);
    peer.touched.clear();
    this.#send(peer.id, { t: 'welcome', v: PROTOCOL_VERSION, view: this.#sent, you: { name: peer.name, color: peer.color } });
  }

  /** Le joueur affiche ses modifications sans attendre : son navigateur renverra donc toujours la version du MJ. */
  #touch(peer, id) { if (isId(id)) { peer.touched.add(id); this.sync(); } }

  /** Messages écartés sans être lus : on ignore ce qui manque, donc on renvoie tout, une fois la rafale finie. */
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
    // Les réglages du pion du groupe appartiennent au MJ : un joueur peut le déplacer, pas les changer.
    delete ann.gmOnly; delete ann.sight; delete ann.glimpse; delete ann.autoReveal;
    if (current?.sight) {
      ann.kind = 'token'; ann.sight = current.sight;
      if (current.glimpse) ann.glimpse = current.glimpse;
      if (current.autoReveal) ann.autoReveal = true;
    }
    ann.author = current ? current.author : peer.name;
    this.deps.putAnnotation(ann);
  }

  /** Débit limité par joueur : un client emballé ne peut pas figer la partie. */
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
