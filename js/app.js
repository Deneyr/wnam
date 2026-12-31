/** Point d'entrée : choisit entre l'écran du MJ et celui d'un joueur, puis assemble les modules. */
import { GmApp } from './app/gm-app.js';
import { PlayerApp } from './app/player-app.js';
import { bindInput } from './app/input.js';
import { EXAMPLES } from './core/examples/index.js';
import { normalizeRoomCode } from './core/ids.js';
import { Renderer } from './render/renderer.js';
import { createGodScene } from './render/scene.js';
import { openLibrary } from './storage/library.js';
import { askText, openDialog, toast } from './ui/dialogs.js';
import { button, h } from './ui/dom.js';
import { mountInspector } from './ui/inspector.js';
import { openLibraryPanel } from './ui/library-panel.js';
import { mountPlaceBanner } from './ui/place-banner.js';
import { mountRevealPrompt } from './ui/reveal-prompt.js';
import { mountToolbar } from './ui/toolbar.js';
import { mountGmTopbar, mountPlayerTopbar } from './ui/topbar.js';
import { mountZoomBar } from './ui/zoom-bar.js';

const $ = (id) => document.getElementById(id);
$('boot').remove(); // les modules sont chargés : le message de secours n'a plus lieu d'être
const renderer = new Renderer($('map'));
const frames = [mountZoomBar(renderer, $('zoom')), mountPlaceBanner(renderer, $('place'))];
renderer.onFrame = () => frames.forEach((update) => update());

function assemble(app) {
  const input = bindInput(app, $('map'));
  app.onChange((reason) => { if (reason === 'ui' || reason === 'context') input.refreshCursor(); });
  mountToolbar(app, $('rail'), $('options'));
  mountInspector(app, $('inspector'));
  document.body.dataset.ready = 'yes';
}

async function startGm() {
  const library = await openLibrary();
  const app = new GmApp(renderer, library, toast);
  let assembled = false;
  const openWorld = async (world) => {
    await app.open(world);
    if (assembled) return;
    assembled = true;
    assemble(app);
    mountRevealPrompt(app, $('reveal'));
    mountGmTopbar(app, $('topbar'), { openLibrary: () => openLibraryPanel({ library, app, openWorld }) });
  };

  let last = null;
  try { last = localStorage.getItem('hexmonde.last'); } catch { /* confort */ }
  const world = last && await library.get(last);
  if (world) return openWorld(world);

  // Première visite : la carte d'exemple dérive doucement derrière l'accueil.
  const { world: backdrop } = EXAMPLES[0].create();
  renderer.showGrid = false;
  renderer.setScene(createGodScene(() => backdrop, () => null));
  renderer.fit(false);
  renderer.camera.flyTo({ x: -20, y: 0, s: 6.5 }, 26000);
  renderer.invalidate();
  await openLibraryPanel({ library, openWorld, first: true });
  renderer.showGrid = true;
  renderer.invalidate();
}

const ENDINGS = {
  bye: ['Le MJ a fermé la room', 'Vos annotations sont enregistrées dans sa campagne.'],
  'not-found': ['Room introuvable', 'Vérifiez le code et demandez au MJ si sa room est ouverte.'],
  full: ['Room complète', 'Demandez au MJ de libérer une place.'],
  version: ['Versions différentes', 'Rechargez la page, et demandez au MJ d’en faire autant.'],
  unsupported: ['Navigateur non compatible', 'Essayez avec une version récente de Firefox, Chrome, Edge ou Safari.'],
};

async function startPlayer(code) {
  const leave = () => { location.hash = ''; };
  let name = null;
  try { name = localStorage.getItem('hexmonde.name'); } catch { /* confort */ }
  name = await askText({ title: `Rejoindre la room ${code}`, label: 'Votre nom à la table', value: name ?? '', action: 'Entrer', maxLength: 30 });
  if (!name) return leave();
  try { localStorage.setItem('hexmonde.name', name); } catch { /* confort */ }

  const app = new PlayerApp(renderer, code, name);
  assemble(app);
  mountPlayerTopbar(app, $('topbar'), { leave });
  app.onChange(() => {
    if (app.status !== 'ended' || document.querySelector('dialog.ended')) return;
    const [title, text] = ENDINGS[app.detail] ?? ['Connexion impossible', 'Certains réseaux d’entreprise ou mobiles bloquent les liaisons directes. Essayez un autre réseau.'];
    openDialog({ title, cls: 'small ended', closable: false }, () => h('div', {}, h('p', {}, text),
      h('footer', {}, button('Accueil', leave), button('Réessayer', () => location.reload(), { kind: 'primary' }))));
  });
  app.start();
}

const roomCode = () => normalizeRoomCode(new URLSearchParams(location.hash.slice(1)).get('room') ?? '');
addEventListener('hashchange', () => location.reload());
const code = roomCode();
(code.length === 6 ? startPlayer(code) : startGm()).catch((error) => {
  console.error(error);
  openDialog({ title: 'Le site n’a pas pu démarrer', cls: 'small', closable: false }, () => h('div', {},
    h('p', {}, code.length === 6 ? 'Rechargez la page pour réessayer.' : 'Tes mondes sont toujours sur cet ordinateur. Recharge la page pour réessayer.'),
    h('footer', {}, button('Recharger', () => location.reload(), { kind: 'primary' }))));
});
