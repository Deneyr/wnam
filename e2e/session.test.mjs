import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { PeerServer } from 'peer';
import { campaign, cell, drag, newGroup, newPage, newWorld, noErrors, settle, setup, world } from './helpers.mjs';

setup();

/** Replaces the public service 0.peerjs.com with a local server, touching neither the site's code nor its CSP. */
let broker, port;
before(() => new Promise((ok) => { PeerServer({ port: 0, host: '127.0.0.1', path: '/' }, (s) => { broker = s; port = s.address().port; ok(); }); }));
after(() => { broker.closeAllConnections(); broker.close(); });
async function useLocalBroker(context) {
  await context.route('https://0.peerjs.com/**', async (route) => {
    const { pathname, search } = new URL(route.request().url());
    const answer = await fetch(`http://127.0.0.1:${port}${pathname}${search}`);
    await route.fulfill({ status: answer.status, headers: { 'access-control-allow-origin': '*' }, body: await answer.text() });
  });
  await context.routeWebSocket(/0\.peerjs\.com/, (ws) => {
    const { pathname, search } = new URL(ws.url());
    const real = new WebSocket(`ws://127.0.0.1:${port}${pathname}${search}`);
    const queue = [];
    real.onopen = () => queue.splice(0).forEach((m) => real.send(m));
    real.onmessage = (e) => ws.send(e.data);
    real.onclose = () => ws.close();
    ws.onMessage((m) => (real.readyState === 1 ? real.send(m) : queue.push(m)));
    ws.onClose(() => real.close());
  });
}
const visitor = (options) => newPage({ prepare: useLocalBroker, ...options });

async function openRoom(gm) {
  await gm.click('text=Ouvrir une room');
  await gm.click('dialog >> text=Ouvrir la room');
  await gm.waitForSelector('.share input', { timeout: 30000 });
  return gm.inputValue('.share input');
}
async function join(link, name, options) {
  const p = await visitor(options);
  await p.goto(link);
  await p.fill('#ask-text', name);
  await p.click('dialog button:has-text("Entrer")');
  await p.waitForSelector('.status[data-state=open]', { timeout: 30000 });
  return p;
}

test('passage aux continents : le réglage du MJ vaut pour les joueurs, et s’annule', async () => {
  const gm = await visitor();
  await newWorld(gm);
  await gm.keyboard.press('b'); await gm.mouse.click(...await cell(gm, 0, 0));
  await newGroup(gm);
  const setting = gm.locator('[aria-label="Régler la vue Continents"]');
  assert.equal(await setting.isVisible(), false); // a setting of the world, not of a party
  const ana = await join(await openRoom(gm), 'Ana');
  await gm.click('dialog >> text=Retour à la carte');
  await gm.click('.topbar >> text=Monde');
  await setting.click();
  const here = gm.locator('.zoom-setting button:has-text("à partir d’ici")');
  assert.ok(await here.isDisabled()); // still too close
  const level = (p) => p.textContent('.steps [aria-pressed=true]');
  for (const p of [gm, ana]) { await p.click('.steps button:has-text("Biomes")'); await settle(p, 900); }
  await gm.click('[aria-label="Dézoomer"]'); await settle(gm, 500); // 6 / 1.5 = 4 px per cell
  assert.equal(await level(gm), 'Biomes');
  await here.click(); await settle(gm);
  assert.equal(await level(gm), 'Continents');
  assert.ok(Math.abs((await world(gm)).overview - 4) < 0.02);
  await ana.click('[aria-label="Dézoomer"]'); await settle(ana, 500);
  assert.equal(await level(ana), 'Continents');
  await gm.click('[aria-label^="Annuler"]'); await settle(gm);
  assert.equal(await level(gm), 'Biomes');
  assert.equal(await level(ana), 'Biomes'); // redrawn without the player touching anything
  // The parchment map: same for everyone, drawn on its own canvas, without a change of terrain to trigger it.
  const parchment = (p) => p.evaluate(() => { const c = document.querySelector('.layer-parchment'); return c.style.display !== 'none' && c.getContext('2d').getImageData(c.width >> 1, 40, 1, 1).data[3] === 255; });
  for (const p of [gm, ana]) { await p.click('.steps button:has-text("Continents")'); await settle(p, 1000); }
  assert.deepEqual([await parchment(gm), await parchment(ana)], [false, false]);
  await gm.click('.toggle:has-text("Carte parchemin")'); await settle(gm, 1200);
  assert.equal((await world(gm)).parchment, true);
  assert.deepEqual([await parchment(gm), await parchment(ana)], [true, true]);
  for (const p of [gm, ana]) await p.click('.steps button:has-text("Biomes")');
  await settle(gm, 1000);
  assert.deepEqual([await parchment(gm), await parchment(ana)], [false, false]); // only the continents
  await gm.focus('.zoom-setting button:not(:disabled)'); await gm.keyboard.press('Escape');
  assert.equal(await gm.locator('.zoom-setting').isVisible(), false);
  // Relief of unexplored places: a choice for each party, offered only with this map.
  await gm.click('.topbar >> text=Campagne'); await gm.keyboard.press('f');
  await gm.click('.toggle:has-text("Relief partout")'); await settle(gm);
  assert.equal((await campaign(gm)).relief, true);
  noErrors(gm, ana);
});

test('une session complète, en WebRTC', async () => {
  const gm = await visitor();
  await newWorld(gm);
  await gm.keyboard.press('b'); await gm.mouse.click(...await cell(gm, 0, 0));
  await gm.keyboard.press('l'); await gm.mouse.click(...await cell(gm, 1, 0)); await settle(gm, 150);
  await gm.keyboard.type('Repaire'); await gm.click('.toggle:has-text("Lieu secret")');
  await newGroup(gm);
  await gm.keyboard.press('g'); await gm.mouse.click(...await cell(gm, 0, 0)); await gm.keyboard.press('Enter');
  const link = await openRoom(gm);
  const ana = await join(link, 'Ana');
  await gm.click('dialog >> text=Retour à la carte');

  // The GM is typing while a player arrives: the input carries on.
  await gm.fill('.inspector input', 'Les Lou');
  await gm.focus('.inspector input'); await gm.keyboard.press('End');
  const bo = await join(link, 'Bo', { viewport: { width: 390, height: 800 }, hasTouch: true });
  await gm.keyboard.type('ps gris'); await settle(gm);
  assert.equal(Object.values((await campaign(gm)).annotations)[0].text, 'Les Loups gris');
  assert.match(await gm.textContent('.topbar'), /· 2/);

  // A player's annotation reaches the party's file, signed.
  await ana.keyboard.press('a');
  assert.match(await ana.textContent('.options'), /Cliquez pour poser/); // the player is addressed formally ("vous")
  await ana.mouse.click(700, 300); await settle(ana, 150);
  await ana.keyboard.type('Traces suspectes'); await settle(gm, 1000);
  const note = Object.values((await campaign(gm)).annotations).find((a) => a.kind === 'note');
  assert.deepEqual([note.text, note.author], ['Traces suspectes', 'Ana']);

  // A player moves the token: nothing lifts without the GM.
  const known = async () => Object.values((await campaign(gm)).fog).join('').replace(/[01]/g, '').length;
  const before = await known();
  await ana.keyboard.press('Escape'); await ana.keyboard.press('Escape');
  await ana.click('[aria-label="Aller au pion du groupe"]'); await settle(ana, 900);
  const box = await ana.locator('#map').boundingBox();
  await drag(ana, [box.x + box.width / 2, box.y + box.height / 2], [140, 0]);
  assert.equal(await known(), before);
  await gm.waitForSelector('.reveal:not([hidden])');
  await gm.click('.reveal button:has-text("Toujours lever")'); await settle(gm);
  assert.ok(await known() > before);

  // The player turns the option on, for themselves alone, and puts the token on an edge: nothing is lifted, even with "always lift".
  const pawn = async () => Object.values((await campaign(gm)).annotations).find((a) => a.sight), lifted = await known();
  await ana.click('[aria-label="Aller au pion du groupe"]'); await settle(ana, 900);
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await ana.mouse.click(cx, cy); await ana.click('.toggle:has-text("Arrêt entre deux cases")'); await settle(gm, 800);
  const mine = (p) => p.evaluate(() => localStorage.getItem('hexmonde.midway'));
  assert.deepEqual([await mine(ana), await mine(gm), 'midway' in await pawn()], ['yes', null, false]);
  await drag(ana, [cx, cy], [0, 19]); await settle(gm, 800);
  assert.deepEqual([(await pawn()).toward, await known()], [1, lifted]);
  await ana.waitForSelector('.inspector:has-text("mi-chemin entre deux cases")');
  await ana.click('.toggle:has-text("Arrêt entre deux cases")'); await settle(ana);
  assert.deepEqual([await mine(ana), (await pawn()).toward], ['no', 1]); // the token stays where it is

  // The GM shows a spot: the players' screens go there, zoom included, and learn nothing more.
  const level = (p) => p.textContent('.steps [aria-pressed=true]');
  await ana.click('.steps button:has-text("Continents")'); await settle(ana, 900);
  assert.equal(await level(ana), 'Continents');
  await gm.keyboard.press('Escape'); await gm.keyboard.press('v');
  await gm.mouse.click(...await cell(gm, -18, 9)); await gm.click('.inspector button:has-text("Montrer aux joueurs")');
  await ana.waitForSelector('.toast:has-text("Le MJ vous montre un endroit")'); await settle(ana, 900);
  assert.equal(await level(ana), 'Cases');
  await ana.keyboard.press('Escape'); await ana.mouse.click(cx, cy); await settle(ana, 200);
  assert.match(await ana.textContent('.inspector'), /^Terre inconnue/);
  assert.equal(await ana.locator('.beacon').count(), 1); // their token is off screen
  await ana.click('.beacon'); await settle(ana, 900);
  assert.equal(await ana.locator('.beacon').count(), 0);

  // The GM reloads: same code, and Ana comes back by herself.
  gm.once('dialog', (d) => d.accept());
  await gm.reload(); await gm.waitForSelector('.rail .tool');
  assert.equal(await openRoom(gm), link);
  await ana.waitForSelector('.status[data-state=open]', { timeout: 40000 });
  await settle(gm, 1500);

  // Players are told about the closing.
  await gm.click('dialog >> text=Fermer la room');
  await ana.waitForSelector('text=Le MJ a fermé la room', { timeout: 8000 });
  noErrors(gm, ana, bo);
});

test('joueurs : une couleur chacun, gardée ; Ctrl+Z sur leurs seules actions ; le MJ ramène le pion', async () => {
  const gm = await visitor();
  await newWorld(gm);
  await gm.keyboard.press('b'); await gm.mouse.click(...await cell(gm, 0, 0));
  await newGroup(gm);
  await gm.keyboard.press('g'); await gm.mouse.click(...await cell(gm, 0, 0)); await gm.keyboard.press('Enter');
  const link = await openRoom(gm);
  const ana = await join(link, 'Ana'), bo = await join(link, 'Bo', { viewport: { width: 390, height: 800 } });
  await gm.click('dialog >> text=Retour à la carte');
  const colorOf = (p) => p.evaluate(() => document.querySelector('.mine').style.getPropertyValue('--c'));
  assert.notEqual(await colorOf(ana), await colorOf(bo));

  // Ana picks a free colour: Bo's is greyed out, and her next note follows.
  await ana.click('.mine');
  assert.equal(await ana.locator('dialog .colors button').count(), 12);
  assert.equal(await ana.locator('dialog .colors button:disabled').count(), 1);
  await ana.click('dialog .colors button >> nth=4'); await settle(ana, 300);
  const pink = await colorOf(ana);
  assert.equal(Object.values((await settle(gm), await campaign(gm)).players).find((p) => p.name === 'Ana').color, pink);
  await ana.keyboard.press('a'); await ana.mouse.click(700, 300); await settle(ana, 150);
  await ana.keyboard.type('Traces'); await settle(gm, 900);
  const notes = async () => Object.values((await campaign(gm)).annotations).filter((a) => a.kind === 'note');
  assert.deepEqual((await notes()).map((n) => [n.text, n.color]), [['Traces', pink]]);

  // Undo and redo, by key and by button; Bo has nothing to undo.
  assert.ok(await bo.locator('[aria-label^="Annuler votre"]').isDisabled());
  await ana.keyboard.press('Escape'); await ana.keyboard.press('Control+z'); await settle(gm, 900);
  assert.deepEqual((await notes()).map((n) => n.text), ['']);
  await ana.click('[aria-label^="Annuler votre"]'); await settle(gm, 900);
  assert.deepEqual(await notes(), []);
  await ana.keyboard.press('Control+y'); await ana.keyboard.press('Control+y'); await settle(gm, 900);
  assert.deepEqual((await notes()).map((n) => n.text), ['Traces']);

  // Ana moves the token; the GM's own Ctrl+Z does not touch it, the button brings it back, and Ana cannot undo past that.
  const pawn = async () => { const { q, r } = Object.values((await campaign(gm)).annotations).find((a) => a.sight); return [q, r]; };
  const start = await pawn();
  const box = await ana.locator('#map').boundingBox();
  await ana.keyboard.press('Escape'); await ana.click('[aria-label="Aller au pion du groupe"]'); await settle(ana, 900);
  await drag(ana, [box.x + box.width / 2, box.y + box.height / 2], [99, 0]);
  const there = await pawn();
  assert.notDeepEqual(there, start);
  await gm.keyboard.press('Escape'); // the fog offered
  await gm.keyboard.press('Escape'); await gm.keyboard.press('v');
  await gm.click('[aria-label="Aller au pion du groupe"]'); await settle(gm, 900);
  await gm.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await gm.click('.inspector button:has-text("Ramener le pion")'); await settle(gm);
  assert.deepEqual(await pawn(), start);
  assert.equal(await gm.locator('button:has-text("Ramener le pion"):visible').count(), 0);
  await ana.keyboard.press('Control+z');
  await ana.waitForSelector('.toast:has-text("quelqu’un a modifié")'); await settle(gm);
  assert.deepEqual(await pawn(), start);
  await drag(ana, [box.x + box.width / 2, box.y + box.height / 2], [99, 0]);
  await gm.click('.reveal button:has-text("Ramener le pion")'); await settle(gm);
  assert.deepEqual(await pawn(), start);

  // A note of the GM's: Ana reads it, and that is all.
  await gm.keyboard.press('Escape'); await gm.keyboard.press('Escape');
  const spot = [box.x + box.width / 2 - 99, box.y + box.height / 2 - 57];
  await gm.keyboard.press('a'); await gm.mouse.click(...spot); await settle(gm, 150); await gm.keyboard.type('Ici dort un dragon'); await settle(gm, 900);
  await gm.keyboard.press('Escape'); await gm.keyboard.press('Escape');
  await gm.mouse.move(spot[0] + 3, spot[1]); await gm.keyboard.press('r'); await settle(ana, 1200); // brings Ana's screen to the note
  await ana.keyboard.press('Escape'); await ana.keyboard.press('v'); await ana.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await ana.waitForSelector('.inspector:has-text("Ici dort un dragon"):has-text("seulement la lire")');
  assert.equal(await ana.locator('.inspector textarea, .inspector button:has-text("Supprimer")').count(), 0);
  await ana.keyboard.press('Delete'); await ana.waitForSelector('.toast:has-text("lui seul peut")');
  await ana.keyboard.press('Escape');

  // Ana leaves and comes back: same colour, and still the only one to have it.
  await ana.reload(); await ana.click('dialog button:has-text("Entrer")');
  await ana.waitForSelector('.status[data-state=open]', { timeout: 30000 });
  assert.equal(await colorOf(ana), pink);
  noErrors(gm, ana, bo);
});

test('supprimer un groupe pendant sa room : il ne revient pas', async () => {
  const gm = await visitor();
  await newWorld(gm); await newGroup(gm);
  await openRoom(gm);
  await gm.click('dialog >> text=Retour à la carte');
  await gm.click('.brand');
  await gm.click('[aria-label="Supprimer Les Loups"]');
  await gm.click('dialog.small button:has-text("Supprimer")');
  await settle(gm, 1200);
  assert.equal(await campaign(gm), undefined);
  assert.match(await gm.textContent('.topbar'), /Ouvrir une room/);
  noErrors(gm);
});
