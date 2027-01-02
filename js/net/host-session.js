/**
 * GM side of a room. Has authority: filters what goes out, checks everything that comes in.
 * No DOM and no storage access, so that it could one day run on a server.
 */
import { PLACE, changedFields, cleanText, isCoord, isDirection, isGmName, isId, playerRights, sanitizeAnnotation } from '../core/annotations.js';
import { heldColors, seatPlayer, takeColor } from '../core/players.js';
import { journeyBetween, trailCells, travelTo } from '../core/trail.js';
import { diffViews, emptyView } from '../core/projection.js';
import { HEARTBEAT_MS, MAX_MESSAGE, PROTOCOL_VERSION, SILENCE_MS, decode } from './protocol.js';
import { tr } from '../core/i18n.js';

const MAX_PEERS = 24;
const MAX_ANNOTATIONS = 1000;
const RATE = { burst: 40, perSecond: 20 };
const CALM_MS = 1000;
const MAX_STEPS = 50;

export class HostSession {
  #peers = new Map(); #sent = emptyView(); #wire = null; #flush = 0; #beat = 0;
  #stories = new Map();  // each player's own steps, { undo, redo }: kept when they reconnect
  #n = 0;                // number of the latest patch
  #fresh = new Set();    // annotations the GM has changed since that patch
  #gmAt = new Map();     // annotation → number of the patch that carried the GM's latest change

  /**
   * @param deps.getView()             current projection for the party
   * @param deps.getAnnotation(id)     campaign annotation, gmOnly ones included
   * @param deps.countAnnotations()
   * @param deps.putAnnotation(ann, by) / deps.removeAnnotation(id)   by: the player's name, null when they undo or redo
   * @param deps.holdMove(ann, by, settle)   optional. True if the move of the party token waits for the GM's word: settle(place), or settle(null, 'refused' | 'late' | 'replaced')
   * @param deps.getPlayers() / deps.editPlayers(ops)   campaign.players, see core/players.js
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

  /** Call after any change to the world or the campaign: batches and sends only the difference. byGm: ids of the annotations changed by the GM. */
  sync(byGm = []) {
    for (const id of byGm) this.#fresh.add(id);
    this.#flush ||= setTimeout(() => { this.#flush = 0; this.#publish(); }, 50);
  }

  /** Sends the difference to everyone but `except`, then corrects the players whose annotation was not kept as is. */
  #publish(except = null) {
    const view = structuredClone(this.deps.getView());
    const patch = diffViews(this.#sent, view);
    this.#sent = view;
    if (patch) { this.#n++; for (const id of this.#fresh) this.#gmAt.set(id, this.#n); }
    this.#fresh.clear();
    const text = patch && JSON.stringify({ t: 'patch', patch, n: this.#n });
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
      if (fix.set.annotations || fix.del.annotations) this.#send(peer.id, { t: 'patch', patch: fix, n: this.#n });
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
    if (msg.t === 'ann:put') { this.#touch(peer, msg.ann?.id); if (!this.#tooLate(msg.ann?.id, msg.n)) this.#putAnnotation(peer, msg.ann); else this.#answer(peer, 'late'); }
    else if (msg.t === 'ann:del' && isId(msg.id)) {
      this.#touch(peer, msg.id);
      const current = this.deps.getAnnotation(msg.id);
      if (current && !current.gmOnly && !current.sight && playerRights(current, peer.name) === 'all' && !this.#tooLate(msg.id, msg.n)) this.#change(peer, current, undefined);
    } else if (msg.t === 'undo') this.#rewind(peer, 'undo', 'redo');
    else if (msg.t === 'redo') this.#rewind(peer, 'redo', 'undo');
    else if (msg.t === 'color') this.#recolor(peer, msg.color);
    else if (msg.t === 'ping' && isCoord(msg.q) && isCoord(msg.r)) this.ping(msg.q, msg.r, peer.name, peer.color);
  }

  #welcome(peer, msg) {
    const refuse = (reason) => { this.#send(peer.id, { t: 'refused', reason }); this.#wire.kick(peer.id); this.#peers.delete(peer.id); };
    if (msg.v !== PROTOCOL_VERSION) return refuse('version');
    if (this.peers.length >= MAX_PEERS) return refuse('full');
    peer.name = cleanText(msg.name, 30).trim();
    if (!peer.name || isGmName(peer.name)) peer.name = tr('Joueur'); // their notes would pass for the GM's
    const present = new Set([...this.#peers.values()].filter((p) => p !== peer && p.name).map((p) => p.key ?? p.id));
    const { key, color, ops } = seatPlayer(this.deps.getPlayers(), present, { id: isId(msg.id) ? msg.id : null, name: peer.name }, Date.now());
    Object.assign(peer, { key, color });
    if (ops.length) this.deps.editPlayers(ops);
    // Pending messages go out first, so that everyone starts again from the same base.
    this.#sendAll(peer);
    this.#announce();
  }

  /** The whole view to one player, on arrival or to start again from a sound base. */
  #sendAll(peer) {
    this.#publish(peer);
    peer.touched.clear();
    this.#send(peer.id, { t: 'welcome', v: PROTOCOL_VERSION, view: this.#sent, you: this.#you(peer), n: this.#n });
    peer.told = '';
    this.#tell(peer);
  }
  #you({ name, color }) { return { name, color }; }

  #recolor(peer, color) {
    const ops = takeColor(this.deps.getPlayers(), peer.key, color);
    if (!ops) return; // taken meanwhile: their list of free colours is already on its way
    this.deps.editPlayers(ops);
    for (const p of this.#peers.values()) if (p.name && p.key === peer.key) { p.color = color; this.#send(p.id, { t: 'you', you: this.#you(p) }); }
    this.#announce();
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
    const rights = current ? playerRights(current, peer.name) : 'all';
    if (rights === 'none') return;
    // Attached once and for all, and only to a token the party knows everything about.
    const on = current ? current.on : ann.on;
    delete ann.on;
    if (on) {
      if (!this.#canNote(on) || !ann.text.trim()) return;
      Object.assign(ann, { on, kind: 'note', ...(current && { q: current.q, r: current.r }) });
    }
    if (rights === 'move') Object.assign(ann, { kind: current.kind, text: current.text, color: current.color });
    if (!current && this.deps.countAnnotations() >= MAX_ANNOTATIONS) return;
    // The party token's settings belong to the GM: a player may move it, not change them. The cells walked are counted here, not on their side.
    const way = trailCells(ann.trail);
    delete ann.gmOnly; delete ann.sight; delete ann.glimpse; delete ann.autoReveal; delete ann.toward; delete ann.trail; delete ann.past; delete ann.walked; delete ann.walkFrom;
    if (current?.sight) {
      ann.kind = 'token'; ann.sight = current.sight;
      if (current.glimpse) ann.glimpse = current.glimpse;
      if (current.autoReveal) ann.autoReveal = true;
      if (current.walkFrom) ann.walkFrom = current.walkFrom;
      const { trail, past, walked } = current;
      for (const [key, value] of Object.entries({ trail, past, walked, ...travelTo(current, { q: ann.q, r: ann.r, toward: isDirection(raw.toward) ? raw.toward : undefined }, way) })) if (value !== undefined) ann[key] = value;
    }
    ann.author = current ? current.author : peer.name;
    // Drawn from where the token no longer is: someone else's way has been accepted meanwhile.
    const moved = current?.sight && (ann.q !== current.q || ann.r !== current.r);
    if (moved && way.length && (way[0][0] !== current.q || way[0][1] !== current.r)) return this.#answer(peer, 'late');
    if (current?.sight && journeyBetween(current, ann) && this.deps.holdMove?.(ann, peer.name, (place, state) => this.#settle(peer, current, place, state))) return this.#answer(peer, 'asked');
    this.#change(peer, current, ann);
  }

  /** The GM has decided about a move of the party token. Its other fields may have changed while it waited. */
  #settle(peer, before, place, state) {
    if (!place) return this.#answer(peer, state);
    const now = this.deps.getAnnotation(before.id);
    if (!now || changedFields(before, now).some((f) => PLACE.includes(f))) return this.#answer(peer, 'late');
    this.#change(peer, now, Object.fromEntries(Object.entries({ ...now, ...place }).filter(([, value]) => value !== undefined)));
  }
  /** About the way this player has proposed. Nothing is said of what the GM has in store. */
  #answer(peer, state) { if (this.#peers.get(peer.id) === peer) this.#send(peer.id, { t: 'move', state }); }

  #canNote(id) { const { pois } = this.deps.getView(); return Object.hasOwn(pois, id) && pois[id].notes === true; }

  /** The GM comes first: has the GM changed this annotation in a way the player had not received when they changed it too? */
  #tooLate(id, n) { return this.#fresh.has(id) || (this.#gmAt.get(id) ?? 0) > (Number.isInteger(n) ? n : 0); }

  // ——— Each player's own history ———
  // Kept here rather than on their side: only the GM knows for sure whether an annotation is still as the player left it.
  #story(peer) {
    const key = peer.key ?? peer.id;
    if (!this.#stories.has(key)) this.#stories.set(key, { undo: [], redo: [] });
    return this.#stories.get(key);
  }
  #apply(id, ann, by) { if (ann) this.deps.putAnnotation(ann, by); else this.deps.removeAnnotation(id); }

  #change(peer, before, after) {
    const fields = changedFields(before, after);
    if (!fields.length) return;
    const { id } = before ?? after, story = this.#story(peer), last = story.undo.at(-1);
    this.#apply(id, after, peer.name);
    // Continuous typing counts as one step, each move as its own: same rule as for the GM.
    const merge = before && after && !fields.some((f) => PLACE.includes(f)) ? fields.join() : null;
    if (merge && last?.id === id && last.merge === merge && !changedFields(last.after, before).length) last.after = after;
    else story.undo.push({ id, before, after, merge });
    if (story.undo.length > MAX_STEPS) story.undo.shift();
    story.redo = [];
    this.#tell(peer);
  }

  #rewind(peer, from, to) {
    const story = this.#story(peer), step = story[from].pop();
    if (!step) return this.#tell(peer);
    const [now, next] = from === 'undo' ? [step.after, step.before] : [step.before, step.after];
    const current = this.deps.getAnnotation(step.id);
    if (changedFields(current, now).length || (next && !current && this.deps.countAnnotations() >= MAX_ANNOTATIONS)) {
      // Someone has changed it since: their version stays, and no older step about it holds any more.
      for (const side of ['undo', 'redo']) story[side] = story[side].filter((s) => s.id !== step.id);
      return this.#tell(peer, 'stale');
    }
    step.merge = null;
    story[to].push(step);
    this.#apply(step.id, next, null);
    this.#tell(peer, from);
  }

  /** What the player can undo or redo, and how their request went. Said only when it changes: typing sends a message per letter. */
  #tell(peer, done) {
    const story = this.#story(peer), state = { undo: story.undo.length > 0, redo: story.redo.length > 0 }, told = JSON.stringify(state);
    if (done || peer.told !== told) this.#send(peer.id, { t: 'history', ...state, done });
    peer.told = told;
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
  #announce() { const list = this.peers.map(({ name, color }) => ({ name, color })); this.#broadcast({ t: 'peers', list, taken: heldColors(this.deps.getPlayers()) }); this.deps.onPeers(this.peers); }
  #send(id, msg) { this.#wire?.send(id, JSON.stringify(msg)); }
  #broadcast(msg) { const text = JSON.stringify(msg); for (const p of this.#peers.values()) if (p.name) this.#wire?.send(p.id, text); }
}
