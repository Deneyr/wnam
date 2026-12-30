/**
 * Transports : ils acheminent du texte et ne connaissent rien au jeu.
 *
 * host(code, on) → { send(peerId, text), kick(peerId), close() }
 *     on = { open(), connect(peerId), message(peerId, text), disconnect(peerId), error(err) }
 * join(code, on) → { send(text), close() }
 *     on = { open(), message(text), close(), error(err) }
 *
 * err.code : 'code-taken' | 'not-found' | 'network' | 'unsupported'
 * Passer à un serveur WebSocket = écrire un troisième objet respectant ce contrat.
 */
import { CONFIG } from '../config.js';
import { randomId } from '../core/ids.js';

const failure = (code, cause) => Object.assign(new Error(code), { code, cause });

const peerTransport = {
  async host(code, on) {
    const Peer = await loadPeer();
    const peer = new Peer(PREFIX + code, { ...CONFIG.peer });
    const links = new Map();
    let closed = false;
    peer.on('open', () => on.open());
    peer.on('connection', (link) => {
      const id = randomId();
      link.on('open', () => { links.set(id, link); on.connect(id); });
      link.on('data', (data) => on.message(id, data));
      const drop = () => { if (links.delete(id)) on.disconnect(id); };
      link.on('close', drop);
      link.on('error', drop);
    });
    // La mise en relation peut tomber sans couper les joueurs déjà connectés : on la rétablit.
    peer.on('disconnected', () => { if (!closed) setTimeout(() => { if (!closed && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000); });
    peer.on('error', (e) => { if (!closed) on.error(failure(PEER_ERRORS[e.type] ?? 'network', e)); });
    return {
      send: (id, text) => { const l = links.get(id); if (l?.open) l.send(text); },
      kick: (id) => { const l = links.get(id); if (l) setTimeout(() => l.close(), 200); },
      close: () => { closed = true; setTimeout(() => peer.destroy(), 200); },
    };
  },
  async join(code, on) {
    const Peer = await loadPeer();
    const peer = new Peer({ ...CONFIG.peer });
    let link = null, done = false;
    const finish = (fn, arg) => { if (!done) { done = true; clearTimeout(timer); peer.destroy(); fn(arg); } };
    const timer = setTimeout(() => finish(on.error, failure('network')), 20000);
    peer.on('open', () => {
      link = peer.connect(PREFIX + code, { reliable: true });
      link.on('open', () => { clearTimeout(timer); on.open(); });
      link.on('data', (data) => on.message(data));
      link.on('close', () => finish(on.close));
      link.on('error', (e) => finish(on.error, failure('network', e)));
    });
    peer.on('error', (e) => { if (!link?.open) finish(on.error, failure(PEER_ERRORS[e.type] ?? 'network', e)); });
    return {
      send: (text) => { if (link?.open) link.send(text); },
      close: () => { done = true; clearTimeout(timer); peer.destroy(); },
    };
  },
};

const PREFIX = 'hexmonde-v1-';
const PEER_ERRORS = { 'unavailable-id': 'code-taken', 'peer-unavailable': 'not-found', 'browser-incompatible': 'unsupported' };
let peerScript = null;
function loadPeer() {
  peerScript ??= new Promise((ok, ko) => {
    const script = Object.assign(document.createElement('script'), { src: new URL('../../vendor/peerjs.min.js', import.meta.url).href });
    script.onload = () => ok(globalThis.Peer);
    script.onerror = () => { peerScript = null; ko(failure('network')); };
    document.head.append(script);
  });
  return peerScript;
}

/** Même contrat, entre onglets d'un même navigateur. */
const localTransport = {
  async host(code, on) {
    const channel = new BroadcastChannel(`hexmonde-${code}`);
    const known = new Set();
    channel.onmessage = ({ data: m }) => {
      if (m.to !== 'host') return;
      if (m.kind === 'join') { known.add(m.from); channel.postMessage({ to: m.from, kind: 'open' }); on.connect(m.from); }
      else if (m.kind === 'data' && known.has(m.from)) on.message(m.from, m.text);
      else if (m.kind === 'leave' && known.delete(m.from)) on.disconnect(m.from);
    };
    queueMicrotask(() => on.open());
    const kick = (id) => { if (known.delete(id)) channel.postMessage({ to: id, kind: 'close' }); };
    return {
      send: (id, text) => channel.postMessage({ to: id, kind: 'data', text }),
      kick,
      close: () => { [...known].forEach(kick); setTimeout(() => channel.close(), 100); },
    };
  },
  async join(code, on) {
    const channel = new BroadcastChannel(`hexmonde-${code}`);
    const me = randomId();
    const say = (m) => channel.postMessage({ ...m, from: me, to: 'host' });
    const timer = setTimeout(() => { channel.close(); on.error(failure('not-found')); }, 1500);
    channel.onmessage = ({ data: m }) => {
      if (m.to !== me) return;
      if (m.kind === 'open') { clearTimeout(timer); on.open(); }
      else if (m.kind === 'data') on.message(m.text);
      else if (m.kind === 'close') { channel.close(); on.close(); }
    };
    addEventListener('pagehide', () => { try { say({ kind: 'leave' }); } catch { /* déjà fermé */ } }, { once: true });
    say({ kind: 'join' });
    return {
      send: (text) => say({ kind: 'data', text }),
      close: () => { clearTimeout(timer); say({ kind: 'leave' }); channel.close(); },
    };
  },
};

export const getTransport = () => ({ peer: peerTransport, local: localTransport })[CONFIG.transport];
