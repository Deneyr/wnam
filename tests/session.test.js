import test from 'node:test';
import assert from 'node:assert/strict';
import { HostSession } from '../js/net/host-session.js';
import { GuestSession } from '../js/net/guest-session.js';
import { createStore } from '../js/core/store.js';
import { createAldemar } from '../js/core/examples/aldemar.js';
import { GM_COLOR, PLAYER_COLORS } from '../js/core/annotations.js';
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

async function room(deps = {}) {
  const { world, campaigns: [campaign] } = createAldemar();
  const store = createStore(campaign);
  const transport = memoryTransport();
  const getView = () => projectForPlayers(world, store.doc);
  const pings = [];
  const host = new HostSession(transport, {
    getView,
    getAnnotation: (id) => store.doc.annotations[id],
    countAnnotations: () => Object.keys(store.doc.annotations).length,
    getPlayers: () => store.doc.players, editPlayers: (ops) => store.transact('', ops, { undoable: false }),
    removeAnnotation: (id) => store.transact('j', [{ path: ['annotations', id], value: undefined }], { undoable: false }),
    onPeers() {}, onStatus() {}, onPing: (p) => pings.push(p), ...deps,
  });
  let playing = false; // as in gm-app.js: the host is told which annotations the GM has changed
  const byPlayer = (fn) => (...args) => { playing = true; try { fn(...args); } finally { playing = false; } };
  Object.assign(host.deps, { putAnnotation: byPlayer((ann) => store.follow('j', ['annotations', ann.id], ann)), removeAnnotation: byPlayer(host.deps.removeAnnotation) });
  store.subscribe((ops) => host.sync(playing ? [] : ops.filter((op) => op.path[0] === 'annotations').map((op) => op.path[1])));
  await host.open('ABC234');
  const join = async (name, id) => {
    const seen = [];
    const g = new GuestSession(transport, 'ABC234', { name, id }, { onView() {}, onPeers(list, taken) { Object.assign(g, { list, taken }); }, onYou(you) { g.you = you; }, onHistory(h) { g.history = h; }, onPing() {}, onStatus: (s, d) => seen.push([s, d]) });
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

test('un joueur ne supprime pas une annotation du MJ, ni en prenant son nom ; celle d’un autre joueur, si', async () => {
  const r = await room();
  const a = await r.join('Ana'), liar = await r.join(' mj ');
  assert.equal(liar.you.name, 'Joueur');
  const note = (id, author) => ({ id, q: 0, r: 0, kind: 'note', text: 'Vu', color: '#2276b8', author });
  for (const n of [note('notemj', 'MJ'), note('notegm', 'GM')]) r.store.transact('MJ', [{ path: ['annotations', n.id], value: n }]);
  liar.putAnnotation(note('libre', 'MJ'));
  await wait();
  for (const id of ['notemj', 'notegm', 'libre']) a.removeAnnotation(id);
  await wait();
  assert.deepEqual(['notemj', 'notegm', 'libre'].map((id) => id in r.store.doc.annotations), [true, true, false]);
  assert.deepEqual(a.view, r.getView()); // back on the screen of whoever tried
  r.end(a, liar);
});

test('une note du MJ est en lecture seule ; son pion libre se déplace, sans plus', async () => {
  const r = await room();
  const a = await r.join('Ana');
  const base = { q: 0, r: 0, text: 'Barque', color: '#d8432f', author: 'MJ' };
  const note = { ...base, id: 'notemj', kind: 'note' }, boat = { ...base, id: 'barque', kind: 'token' };
  for (const x of [note, boat]) r.store.transact('MJ', [{ path: ['annotations', x.id], value: x }]);
  await wait();
  const changes = { q: 3, r: 1, text: '', color: '#2276b8', author: 'Ana' };
  // Turning the note into a token first must not open a way around the rule.
  a.putAnnotation({ ...note, ...changes, kind: 'token' }); a.putAnnotation({ ...note, ...changes });
  a.putAnnotation({ ...boat, ...changes, kind: 'note' });
  await wait();
  assert.deepEqual(r.store.doc.annotations.notemj, note);
  assert.deepEqual(r.store.doc.annotations.barque, { ...boat, q: 3, r: 1 });
  assert.deepEqual(a.view, r.getView()); // back on the screen of whoever tried
  a.undo(); await wait();
  assert.deepEqual(r.store.doc.annotations.barque, boat);
  r.end(a);
});

test('note attachée à un pion : son auteur seul y touche, et seulement si le groupe sait tout du pion', async () => {
  const r = await room();
  const a = await r.join('Ana'), b = await r.join('Bo');
  const pois = Object.values(r.getView().pois), town = pois.find((p) => p.notes), hidden = Object.values(r.world.pois).find((p) => !r.getView().pois[p.id]);
  const known = (level) => r.store.transact('MJ', [{ path: ['known', town.id], value: level }]);
  const note = { id: 'notea', on: town.id, q: 0, r: 0, kind: 'note', text: 'Aubergiste louche', color: a.you.color, author: 'Ana' };
  const text = () => r.store.doc.annotations.notea?.text;
  a.putAnnotation(note);
  a.putAnnotation({ ...note, id: 'noteb', on: hidden.id }); a.putAnnotation({ ...note, id: 'notec', on: 'inconnu' }); a.putAnnotation({ ...note, id: 'noted', text: ' ' });
  await wait();
  assert.equal(text(), 'Aubergiste louche');
  for (const id of ['noteb', 'notec', 'noted']) assert.equal(r.store.doc.annotations[id], undefined);
  assert.deepEqual(a.view, r.getView()); assert.deepEqual(b.view, r.getView());
  // Bo cannot change it, delete it, nor sign it; Ana cannot take it off the token.
  b.putAnnotation({ ...note, text: 'Bo', author: 'Bo' }); b.removeAnnotation('notea'); await wait();
  a.putAnnotation({ ...note, on: undefined, kind: 'token', q: 5 }); await wait();
  assert.deepEqual(r.store.doc.annotations.notea, note);
  assert.deepEqual(b.view, r.getView());
  // The party loses what it knew: the note leaves the screens, stays in the campaign, and cannot be changed meanwhile.
  known(1); await wait();
  assert.equal(a.view.annotations.notea, undefined);
  a.putAnnotation({ ...note, text: 'Encore' }); await wait();
  assert.equal(text(), 'Aubergiste louche');
  assert.deepEqual(a.view, r.getView());
  known(2); await wait();
  a.putAnnotation({ ...note, text: 'Ami' }); await wait(); assert.equal(text(), 'Ami');
  a.undo(); await wait(); assert.equal(text(), 'Aubergiste louche');
  a.removeAnnotation('notea'); await wait(); assert.equal(text(), undefined);
  // The GM's own: read only.
  r.store.transact('MJ', [{ path: ['annotations', 'notemj'], value: { ...note, id: 'notemj', author: 'MJ' } }]); await wait();
  a.removeAnnotation('notemj'); await wait();
  assert.ok(r.store.doc.annotations.notemj); assert.deepEqual(a.view, r.getView());
  r.end(a, b);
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
  const g = new GuestSession(r.transport, 'ZZZZZZ', { name: 'x' }, { onStatus: (s, d) => seen.push([s, d]) });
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
  assert.deepEqual(r.store.doc.annotations[pawn.id], { ...pawn, q: pawn.q + 3, trail: { q: pawn.q, r: pawn.r, way: '000' }, walked: 3 });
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
  a.putAnnotation({ ...start, sight: 10, autoReveal: true, q: start.q + 5, toward: 2 });
  await wait();
  assert.deepEqual(pawn(), { ...start, q: start.q + 5, toward: 2, trail: { q: start.q, r: start.r, way: '00000' }, walked: 5 });
  assert.deepEqual(a.view.annotations[id], pawn()); // and the player's screen is put right
  a.putAnnotation({ ...pawn(), toward: 9 });
  await wait();
  assert.equal('toward' in pawn(), false);
  a.putAnnotation(start);
  await wait();
  assert.deepEqual(pawn(), { ...start, trail: { q: start.q + 5, r: start.r, way: '33333' }, past: [{ q: start.q, r: start.r, way: '00000' }], walked: 10 }); // walking back is walking
  r.end(a);
});

test('trajet du groupe : le chemin du joueur est suivi s’il tient debout, et c’est le MJ qui compte', async () => {
  const r = await room();
  const a = await r.join('Ana');
  const { id } = Object.values(r.store.doc.annotations).find((x) => x.sight), pawn = () => r.store.doc.annotations[id], start = pawn();
  const trail = { q: start.q, r: start.r, way: '0011' };
  a.putAnnotation({ ...start, q: start.q + 2, r: start.r + 2, trail, walked: 900 });
  await wait();
  assert.deepEqual([pawn().trail, pawn().walked], [trail, 4]);
  a.putAnnotation({ ...pawn(), text: 'Loups', trail: undefined, walked: undefined }); // not moved: nothing to erase
  await wait();
  assert.deepEqual([pawn().text, pawn().trail, pawn().walked], ['Loups', trail, 4]);
  // A way that starts elsewhere, or leads elsewhere: straight on.
  for (const bad of [{ q: 0, r: 0, way: '0' }, { ...trail, way: '000' }, 'x']) {
    const from = pawn();
    a.putAnnotation({ ...from, q: from.q + 1, trail: bad, walked: 1 });
    await wait();
    assert.deepEqual([pawn().trail, pawn().walked], [{ q: from.q, r: from.r, way: '0' }, from.walked + 1]);
  }
  assert.deepEqual(a.view.annotations[id], pawn());
  a.putAnnotation({ ...pawn(), past: undefined, walkFrom: 20 }); // neither is theirs to change
  await wait();
  assert.deepEqual([pawn().past[0].way.slice(0, 4), pawn().walkFrom], ['0011', undefined]);
  r.end(a);
});

test('trajet proposé au MJ : rien ne bouge avant sa réponse, et l’arrêt surprise n’est dit à personne', async () => {
  const asked = [], r = await room({ holdMove: (ann, by, settle) => { asked.push({ ann, by, settle }); return true; } });
  const a = await r.join('Ana'), answers = [];
  a.deps.onMove = (state) => answers.push(state);
  const { id } = Object.values(r.store.doc.annotations).find((x) => x.sight), pawn = () => r.store.doc.annotations[id], start = pawn();
  const go = { ...start, q: start.q + 3, trail: { q: start.q, r: start.r, way: '000', halted: true } };
  a.proposeMove(go);
  await wait();
  assert.deepEqual([pawn(), a.view.annotations[id], asked[0].by, 'halted' in asked[0].ann.trail, answers], [start, start, 'Ana', false, ['asked']]);
  asked[0].settle(null, 'refused');
  await wait();
  assert.deepEqual([pawn(), answers], [start, ['asked', 'refused']]);
  a.proposeMove(go);
  await wait();
  r.store.transact('MJ', [{ path: ['annotations', id], value: { ...pawn(), text: 'Loups' } }]); // renamed while it waited
  asked[1].settle({ q: go.q, r: go.r, toward: undefined, trail: asked[1].ann.trail, walked: 3 });
  await wait();
  assert.deepEqual([pawn().q, pawn().text, pawn().walked, a.view.annotations[id].q], [go.q, 'Loups', 3, go.q]);
  a.proposeMove({ ...pawn(), q: go.q + 1 });
  await wait();
  r.store.transact('MJ', [{ path: ['annotations', id], value: { ...pawn(), q: 0, r: 0 } }]); // put elsewhere meanwhile
  asked[2].settle({ q: go.q + 1, r: go.r });
  await wait();
  assert.deepEqual([pawn().q, answers.at(-1)], [0, 'late']);
  // Drawn before the move of another player had reached them.
  const from = pawn();
  r.store.transact('J', [{ path: ['annotations', id], value: { ...from, q: 1 } }], { undoable: false }); await wait();
  a.proposeMove({ ...from, q: 3, trail: { q: 0, r: 0, way: '000' } });
  await wait();
  assert.deepEqual([asked.length, pawn().q, answers.at(-1)], [3, 1, 'late']);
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

test('une couleur par joueur : ni doublon après un départ, ni celle du MJ, et la même au retour', async () => {
  const r = await room();
  const a = await r.join('Ana', 'navana'), b = await r.join('Bo', 'navbo'), c = await r.join('Cy', 'navcy');
  const colors = [a, b, c].map((g) => g.you.color);
  assert.equal(new Set([GM_COLOR, ...colors]).size, 4);
  a.leave(); await wait(20);
  const d = await r.join('Dan', 'navdan');
  assert.ok(!colors.includes(d.you.color)); // Ana's is kept for her
  const back = await r.join('Ana', 'navana');
  assert.equal(back.you.color, colors[0]);
  // Taken, the GM's, unknown: refused. Free: everyone is told.
  for (const color of [colors[1], GM_COLOR, '#123456', null]) back.setColor(color);
  await wait(20);
  assert.equal(back.you.color, colors[0]);
  const free = PLAYER_COLORS.find((x) => !b.taken.includes(x));
  back.setColor(free); await wait(20);
  assert.equal(back.you.color, free);
  assert.equal(b.list.find((p) => p.name === 'Ana').color, free);
  assert.equal(r.store.doc.players.navana.color, free);
  assert.equal(r.store.canUndo, false);
  assert.doesNotMatch(r.transport.log.join(''), /navana|navbo/); // a key is worth a colour: the other players never see it
  r.end(back, b, c, d);
});

test('annuler : chaque joueur, ses seules actions, et rétablir', async () => {
  const r = await room();
  const a = await r.join('Ana', 'navana'), b = await r.join('Bo', 'navbo');
  const ann = (id) => r.store.doc.annotations[id];
  const note = (id, text, q = 0) => ({ id, q, r: 0, kind: 'note', text, color: '#2276b8' });
  a.putAnnotation(note('nota', '')); a.putAnnotation(note('nota', 'V')); a.putAnnotation(note('nota', 'Vu'));
  b.putAnnotation(note('notb', 'Bo'));
  a.putAnnotation(note('nota', 'Vu', 4));
  await wait();
  assert.deepEqual([a.history.undo, a.history.redo, b.history.undo], [true, false, true]);
  a.undo(); await wait();
  assert.deepEqual([ann('nota').q, a.view.annotations.nota.q, b.view.annotations.nota.q, a.history.done], [0, 0, 0, 'undo']);
  a.undo(); await wait();
  assert.equal(ann('nota').text, ''); // typing: a single step
  a.undo(); a.undo(); a.undo(); await wait(); // once too many: Bo's note is not hers
  assert.equal(ann('nota'), undefined);
  assert.equal(ann('notb').text, 'Bo');
  assert.deepEqual([a.history.undo, a.history.redo], [false, true]);
  a.redo(); a.redo(); a.redo(); await wait();
  assert.deepEqual([ann('nota').text, ann('nota').q], ['Vu', 4]);
  a.removeAnnotation('nota'); await wait();
  a.undo(); await wait();
  assert.equal(b.view.annotations.nota.text, 'Vu');
  // Her steps survive a lost connection.
  a.leave(); await wait(20);
  const back = await r.join('Ana', 'navana');
  back.undo(); await wait();
  assert.equal(ann('nota').q, 0);
  r.end(back, b);
});

test('annuler : ce que le MJ a modifié depuis reste, et rien n’est trahi', async () => {
  const r = await room();
  const a = await r.join('Ana', 'navana');
  const pawn = () => Object.values(r.store.doc.annotations).find((x) => x.sight), start = pawn();
  const gm = (value) => r.store.transact('MJ', [{ path: ['annotations', value.id], value }]);
  a.putAnnotation({ ...start, q: start.q + 1 }); a.putAnnotation({ ...start, q: start.q + 2 });
  await wait();
  gm({ ...pawn(), q: start.q - 6 });
  await wait();
  a.undo(); await wait();
  assert.equal(pawn().q, start.q - 6);
  assert.deepEqual([a.history.done, a.history.undo], ['stale', false]);
  // A note the GM has kept for themselves since.
  a.putAnnotation({ id: 'note55', q: 0, r: 0, kind: 'note', text: 'Vu', color: '#2276b8' }); await wait();
  gm({ ...r.store.doc.annotations.note55, text: 'Guet-apens', gmOnly: true }); await wait();
  a.undo(); await wait();
  assert.equal(r.store.doc.annotations.note55.text, 'Guet-apens');
  assert.doesNotMatch(r.transport.log.join(''), /Guet-apens/);
  r.end(a);
});

test('même pion déplacé en même temps : la position du MJ compte, puis le joueur reprend la main', async () => {
  const r = await room();
  const a = await r.join('Ana'), b = await r.join('Bo');
  const pawn = () => Object.values(r.store.doc.annotations).find((x) => x.sight), start = pawn();
  const gm = (q) => r.store.transact('MJ', [{ path: ['annotations', start.id], value: { ...pawn(), q } }]);
  gm(start.q + 4);
  a.putAnnotation({ ...start, q: start.q - 4 }); // has not received the GM's move yet
  assert.equal(pawn().q, start.q + 4);
  await wait();
  assert.equal(a.view.annotations[start.id].q, start.q + 4);
  a.putAnnotation({ ...pawn(), q: start.q - 4 }); await wait();
  assert.equal(pawn().q, start.q - 4);
  // A GM's change that cancels itself out before being sent must not block anyone.
  gm(start.q); gm(start.q - 4); await wait();
  b.putAnnotation({ ...pawn(), q: start.q + 1 }); await wait();
  assert.equal(pawn().q, start.q + 1);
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
