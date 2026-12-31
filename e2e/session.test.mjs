import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { PeerServer } from 'peer';
import { campaign, cell, drag, newGroup, newPage, newWorld, noErrors, settle, setup } from './helpers.mjs';

setup();

/** Remplace le service public 0.peerjs.com par un serveur local, sans toucher ni au code ni à la CSP du site. */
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

  // Le MJ écrit pendant qu'un joueur arrive : sa saisie continue.
  await gm.fill('.inspector input', 'Les Lou');
  await gm.focus('.inspector input'); await gm.keyboard.press('End');
  const bo = await join(link, 'Bo', { viewport: { width: 390, height: 800 }, hasTouch: true });
  await gm.keyboard.type('ps gris'); await settle(gm);
  assert.equal(Object.values((await campaign(gm)).annotations)[0].text, 'Les Loups gris');
  assert.match(await gm.textContent('.topbar'), /· 2/);

  // L'annotation d'un joueur arrive dans le fichier du groupe, signée.
  await ana.keyboard.press('a');
  assert.match(await ana.textContent('.options'), /Cliquez pour poser/); // le joueur est vouvoyé
  await ana.mouse.click(700, 300); await settle(ana, 150);
  await ana.keyboard.type('Traces suspectes'); await settle(gm, 1000);
  const note = Object.values((await campaign(gm)).annotations).find((a) => a.kind === 'note');
  assert.deepEqual([note.text, note.author], ['Traces suspectes', 'Ana']);

  // Un joueur déplace le pion : rien ne se lève sans le MJ.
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

  // Le MJ recharge : même code, et Ana revient seule.
  gm.once('dialog', (d) => d.accept());
  await gm.reload(); await gm.waitForSelector('.rail .tool');
  assert.equal(await openRoom(gm), link);
  await ana.waitForSelector('.status[data-state=open]', { timeout: 40000 });
  await settle(gm, 1500);

  // Fermeture annoncée aux joueurs.
  await gm.click('dialog >> text=Fermer la room');
  await ana.waitForSelector('text=Le MJ a fermé la room', { timeout: 8000 });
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
