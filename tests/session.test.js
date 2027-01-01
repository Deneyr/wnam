import test from 'node:test';
import assert from 'node:assert/strict';
import { HostSession } from '../js/net/host-session.js';
import { GuestSession } from '../js/net/guest-session.js';
import { createStore } from '../js/core/store.js';
import { createAldemar } from '../js/core/examples/aldemar.js';
import { FOG, setFog } from '../js/core/campaign.js';
import { projectForPlayers } from '../js/core/projection.js';
import { hexDisk } from '../js/core/hex.js';

/** In-memory transport that honours the contract of js/net/transports.js. */
function memoryTransport() {
  const rooms = new Map();
  const log = [];
  return {
    log,
    async host(code, on) {
      const guests = new Map();
      rooms.set(code, { on, guests });
      queueMicrotask(on.open);
      return {
        send: (id, text) => { log.push(text); queueMicrotask(() => guests.get(id)?.message(text)); },
        kick: (id) => { const g = guests.get(id); guests.delete(id); g?.close(); },
        close: () => { rooms.delete(code); },
      };
    },
    async join(code, on) {
      const room = rooms.get(code);
      if (!room) throw Object.assign(new Error(), { code: 'not-found' });
      const id = `g${room.guests.size}`;
      room.guests.set(id, on);
      room.on.connect(id);
      queueMicrotask(on.open);
      return { send: (t) => room.on.message(id, t), close: () => { room.guests.delete(id); room.on.disconnect(id); } };
    },
  };
}
const wait = (ms = 90) => new Promise((r) => setTimeout(r, ms));

async function room() {
  const { world, campaigns: [campaign] } = createAldemar();
  const store = createStore(campaign);
  const transport = memoryTransport();
  const getView = () => projectForPlayers(world, store.doc);
  const pings = [];
  const host = new HostSession(transport, {
    getView,
    getAnnotation: (id) => store.doc.annotations[id],
    countAnnotations: () => Object.keys(store.doc.annotations).length,
    putAnnotation: (ann) => store.transact('j', [{ path: ['annotations', ann.id], value: ann }], { undoable: false }),
    removeAnnotation: (id) => store.transact('j', [{ path: ['annotations', id], value: undefined }], { undoable: false }),
    onPeers() {}, onStatus() {}, onPing: (p) => pings.push(p),
  });
  store.subscribe(() => host.sync());
  await host.open('ABC234');
  const join = async (name) => {
    const seen = [];
    const g = new GuestSession(transport, 'ABC234', name, { onView() {}, onPeers() {}, onPing() {}, onStatus: (s, d) => seen.push([s, d]) });
    g.statuses = seen;
    g.start();
    await wait(20);
    return g;
  };
  return { world, store, transport, host, getView, join, pings, end: (...g) => { g.forEach((x) => x.leave()); host.close(); } };
}

test('un joueur reçoit la vue du groupe, puis chaque changement', async () => {
  const r = await room();
  const a = await r.join('Ana'), b = await r.join('Bo');
  assert.deepEqual(a.view, r.getView());
  r.store.transact('f', setFog(r.store.doc, hexDisk(9, -6, 3), FOG.EXPLORED));
  await wait();
  assert.deepEqual(a.view, r.getView());
  assert.deepEqual(b.view, r.getView());
  assert.doesNotMatch(r.transport.log.join(''), /Embuscade|Ennemi surpuissant|"secret"|"note":/);
  r.end(a, b);
});

test('l’annotation d’un joueur rejoint le fichier de campagne et les autres joueurs, signée par le MJ', async () => {
  const r = await room();
  const a = await r.join('Ana'), b = await r.join('Bo');
  a.putAnnotation({ id: 'note22', q: 1, r: 1, kind: 'note', text: 'Trace de pas', color: '#2276b8', author: 'Usurpé', gmOnly: true });
  await wait();
  assert.equal(r.store.doc.annotations.note22.author, 'Ana');
  assert.equal(r.store.doc.annotations.note22.gmOnly, undefined);
  assert.equal(b.view.annotations.note22.text, 'Trace de pas');
  assert.equal(r.store.canUndo, false);
  r.end(a, b);
});

test('un joueur ne peut ni voir, ni modifier, ni supprimer une note réservée au MJ', async () => {
  const r = await room();
  const a = await r.join('Ana');
  const secret = { id: 'piege', q: 0, r: 0, kind: 'note', text: 'Piège', color: '#2276b8', author: 'MJ', gmOnly: true };
  r.store.transact('s', [{ path: ['annotations', 'piege'], value: secret }]);
  await wait();
  a.putAnnotation({ ...secret, text: 'x' });
  a.removeAnnotation('piege');
  await wait();
  assert.deepEqual(r.store.doc.annotations.piege, secret);
  r.end(a);
});

test('messages invalides et rafales ignorés', async () => {
  const r = await room();
  const a = await r.join('Ana');
  a.putAnnotation({ id: 'BAD ID', q: 0, r: 0 });
  a.putAnnotation({ id: 'abcd', q: 1e9, r: 0 });
  for (let i = 0; i < 200; i++) a.ping(1, 1);
  await wait();
  assert.ok(!r.store.doc.annotations.abcd);
  assert.ok(r.pings.length <= 45, `${r.pings.length} pings`);
  r.end(a);
});

test('modification refusée : le joueur retrouve la version du MJ', async () => {
  const r = await room();
  const a = await r.join('Ana');
  const pawn = Object.values(r.store.doc.annotations).find((x) => x.sight);
  // The party token: neither deleted, nor turned into a plain note.
  a.removeAnnotation(pawn.id);
  assert.equal(a.view.annotations[pawn.id], undefined);
  await wait();
  assert.deepEqual(a.view, r.getView());
  a.putAnnotation({ ...pawn, sight: 9 });
  await wait();
  assert.deepEqual(a.view, r.getView());
  // Full campaign: the note in excess disappears from its author's side too.
  const full = Array.from({ length: 1000 }, (_, i) => ({ id: `plein${i}`, q: i, r: 0, kind: 'note', text: '', color: '#2276b8', author: 'MJ' }));
  r.store.transact('plein', full.map((ann) => ({ path: ['annotations', ann.id], value: ann })));
  await wait();
  a.putAnnotation({ id: 'detrop', q: 0, r: 0, kind: 'note', text: 'x', color: '#2276b8' });
  assert.ok(a.view.annotations.detrop);
  await wait();
  assert.equal(a.view.annotations.detrop, undefined);
  assert.deepEqual(a.view, r.getView());
  r.end(a);
});

test('note passée en « réservée au MJ » pendant qu’un joueur l’écrit : elle disparaît chez lui, sans rien trahir', async () => {
  const r = await room();
  const a = await r.join('Ana');
  const note = { id: 'note33', q: 0, r: 0, kind: 'note', text: 'Vu', color: '#2276b8', author: 'MJ' };
  r.store.transact('n', [{ path: ['annotations', note.id], value: note }]);
  await wait();
  r.store.transact('n', [{ path: ['annotations', note.id], value: { ...note, text: 'Guet-apens', gmOnly: true } }]);
  await wait();
  a.putAnnotation({ ...note, text: 'Vu !' });
  await wait();
  assert.equal(a.view.annotations.note33, undefined);
  assert.doesNotMatch(r.transport.log.join(''), /Guet-apens/);
  r.end(a);
});

test('rafale : ce qui a été écarté est corrigé une fois le calme revenu', async () => {
  const r = await room();
  const a = await r.join('Ana');
  for (let i = 0; i < 80; i++) a.ping(1, 1);
  a.putAnnotation({ id: 'note44', q: 0, r: 0, kind: 'note', text: '', color: '#2276b8' });
  await wait();
  assert.equal(r.store.doc.annotations.note44, undefined); // lost: the GM has not even read it
  assert.ok(a.view.annotations.note44);
  await wait(1100);
  assert.deepEqual(a.view, r.getView());
  assert.equal(a.statuses.at(-1)[0], 'open');
  r.end(a);
});

test('code inconnu : fin propre, sans boucle', async () => {
  const r = await room();
  const seen = [];
  const g = new GuestSession(r.transport, 'ZZZZZZ', 'x', { onStatus: (s, d) => seen.push([s, d]) });
  g.start();
  await wait(20);
  assert.deepEqual(seen.at(-1), ['ended', 'not-found']);
  r.end();
});

test('pion du groupe : un joueur le déplace, mais ne touche ni à sa portée ni à la brume', async () => {
  const r = await room();
  const a = await r.join('Ana');
  const pawn = Object.values(r.store.doc.annotations).find((x) => x.sight);
  const fog = JSON.stringify(r.store.doc.fog);
  a.putAnnotation({ ...pawn, q: pawn.q + 3, kind: 'note', sight: 10, glimpse: 9, autoReveal: true });
  await wait();
  assert.deepEqual(r.store.doc.annotations[pawn.id], { ...pawn, q: pawn.q + 3 });
  a.removeAnnotation(pawn.id);
  await wait();
  assert.ok(r.store.doc.annotations[pawn.id]);
  a.putAnnotation({ id: 'faux', q: 0, r: 0, kind: 'token', text: 'x', sight: 9, autoReveal: true });
  await wait();
  assert.equal(r.store.doc.annotations.faux.sight, undefined);
  assert.equal(JSON.stringify(r.store.doc.fog), fog);
  r.end(a);
});

test('arrêt entre deux cases : un joueur peut y poser le pion, sans avancer la vision du groupe', async () => {
  const r = await room();
  const a = await r.join('Ana');
  const { id } = Object.values(r.store.doc.annotations).find((x) => x.sight), pawn = () => r.store.doc.annotations[id];
  const start = pawn();
  a.putAnnotation({ ...start, sight: 10, autoReveal: true, q: start.q + 5, toward: 2, rest: { q: start.q + 5, r: start.r } }); // lies about where it last stood
  await wait();
  assert.deepEqual(pawn(), { ...start, q: start.q + 5, toward: 2, rest: { q: start.q, r: start.r } });
  assert.deepEqual(a.view.annotations[id], pawn()); // and the player's screen is put right
  a.putAnnotation({ ...pawn(), toward: 9 });
  await wait();
  assert.equal('toward' in pawn(), false);
  a.putAnnotation(start);
  await wait();
  assert.deepEqual(pawn(), start);
  r.end(a);
});

test('un joueur éloigne le pion : le personnage disparaît chez tous, le lieu reste', async () => {
  const r = await room();
  const pawn = Object.values(r.store.doc.annotations).find((x) => x.sight);
  const id = 'pnj1234';
  r.world.pois[id] = { id, q: pawn.q, r: pawn.r, type: 'npc', name: 'Maëlle', desc: '', note: '', secret: false };
  const a = await r.join('Ana'), b = await r.join('Bo');
  assert.ok(b.view.pois[id]);
  const places = Object.keys(b.view.pois).length;
  a.putAnnotation({ ...pawn, q: pawn.q + 5 });
  await wait();
  assert.equal(b.view.pois[id], undefined);
  assert.ok(places > 1 && Object.keys(b.view.pois).length >= 1);
  assert.deepEqual(b.view, r.getView());
  r.end(a, b);
});

test('montrer aux joueurs : l’endroit et le zoom du MJ, à chacun, sans rien de plus', async () => {
  const r = await room();
  const a = await r.join('Ana'), b = await r.join('Bo');
  const seen = [], view = structuredClone(a.view);
  a.deps.onLook = (m) => seen.push(['a', m]); b.deps.onLook = (m) => seen.push(['b', m]);
  r.host.look(40, -3, 18.5, '#d8432f');
  r.host.look(1e9, 0, 18, '#d8432f'); r.host.look(0, 0, 0, '#d8432f'); // nonsense: ignored
  await wait(20);
  const look = { t: 'look', q: 40, r: -3, s: 18.5, color: '#d8432f' };
  assert.deepEqual(seen, [['a', look], ['b', look]]);
  assert.deepEqual(a.view, view); // an unknown cell stays unknown
  r.end(a, b);
});
