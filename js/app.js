/** Entry point: chooses between the GM's screen and a player's, then assembles the modules. */
import { GmApp } from './app/gm-app.js';
import { PlayerApp } from './app/player-app.js';
import { bindInput } from './app/input.js';
import { loadShortcuts } from './app/shortcuts.js';
import { EXAMPLES } from './core/examples/index.js';
import { normalizeRoomCode } from './core/ids.js';
import { Renderer } from './render/renderer.js';
import { createGodScene } from './render/scene.js';
import { openLibrary } from './storage/library.js';
import { mountBeacons } from './ui/beacons.js';
import { askText, openDialog, toast } from './ui/dialogs.js';
import { button, h } from './ui/dom.js';
import { mountContextMenu } from './ui/context-menu.js';
import { mountHoverCard } from './ui/hover-card.js';
import { mountInspector } from './ui/inspector.js';
import { languageButton } from './ui/language.js';
import { openLibraryPanel } from './ui/library-panel.js';
import { mountPlaceBanner } from './ui/place-banner.js';
import { mountRevealPrompt } from './ui/reveal-prompt.js';
import { mountToolbar } from './ui/toolbar.js';
import { mountGmTopbar, mountPlayerTopbar } from './ui/topbar.js';
import { mountZoomBar, mountZoomSetting } from './ui/zoom-bar.js';
import { tr } from './core/i18n.js';

const $ = (id) => document.getElementById(id);
for (const { attributes: { 'aria-label': label } } of document.querySelectorAll('[aria-label]')) label.value = tr(label.value);
document.querySelector('meta[name=description]').content = tr('Cartes hexagonales et sessions de jeu de rôle avec brouillard de guerre.');
$('boot').remove(); // the modules are loaded: the fallback message is no longer needed
const renderer = new Renderer($('map'));
const frames = [mountZoomBar(renderer, $('zoom')), mountPlaceBanner(renderer, $('place')), mountBeacons(renderer, $('beacons'))];
renderer.onFrame = () => frames.forEach((update) => update());

function assemble(app) {
  const input = bindInput(app, $('map'));
  app.onChange((reason) => { if (reason === 'ui' || reason === 'context') input.refreshCursor(); });
  mountToolbar(app, $('rail'), $('options'));
  mountInspector(app, $('inspector'));
  frames.push(mountHoverCard(app, $('map')), mountContextMenu(app, $('map')));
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
    frames.push(mountZoomSetting(app, $('zoom')));
    renderer.invalidate();
    mountGmTopbar(app, $('topbar'), { openLibrary: () => openLibraryPanel({ library, app, openWorld }) });
  };

  let last = null;
  try { last = localStorage.getItem('hexmonde.last'); } catch { /* a convenience */ }
  const world = last && await library.get(last);
  if (world) return openWorld(world);

  // First visit: the example map drifts slowly behind the welcome screen.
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
  bye: [tr('Le MJ a fermé la room'), tr('Vos annotations sont enregistrées dans sa campagne.')],
  'not-found': [tr('Room introuvable'), tr('Vérifiez le code et demandez au MJ si sa room est ouverte.')],
  full: [tr('Room complète'), tr('Demandez au MJ de libérer une place.')],
  version: [tr('Versions différentes'), tr('Rechargez la page, et demandez au MJ d’en faire autant.')],
  unsupported: [tr('Navigateur non compatible'), tr('Essayez avec une version récente de Firefox, Chrome, Edge ou Safari.')],
};

async function startPlayer(code) {
  const leave = () => { location.hash = ''; };
  let name = null;
  try { name = localStorage.getItem('hexmonde.name'); } catch { /* a convenience */ }
  name = await askText({ title: tr('Rejoindre la room {code}', { code }), label: tr('Votre nom à la table'), value: name ?? '', action: tr('Entrer'), maxLength: 30, corner: languageButton() });
  if (!name) return leave();
  try { localStorage.setItem('hexmonde.name', name); } catch { /* a convenience */ }

  const app = new PlayerApp(renderer, code, name, toast);
  assemble(app);
  mountPlayerTopbar(app, $('topbar'), { leave });
  app.onChange(() => {
    if (app.status !== 'ended' || document.querySelector('dialog.ended')) return;
    const [title, text] = ENDINGS[app.detail] ?? [tr('Connexion impossible'), tr('Certains réseaux d’entreprise ou mobiles bloquent les liaisons directes. Essayez un autre réseau.')];
    openDialog({ title, cls: 'small ended', closable: false }, () => h('div', {}, h('p', {}, text),
      h('footer', {}, button(tr('Accueil'), leave), button(tr('Réessayer'), () => location.reload(), { kind: 'primary' }))));
  });
  app.start();
}

const roomCode = () => normalizeRoomCode(new URLSearchParams(location.hash.slice(1)).get('room') ?? '');
addEventListener('hashchange', () => location.reload());
const code = roomCode();
loadShortcuts().then(() => (code.length === 6 ? startPlayer(code) : startGm())).catch((error) => {
  console.error(error);
  openDialog({ title: tr('Le site n’a pas pu démarrer'), cls: 'small', closable: false }, () => h('div', {},
    h('p', {}, code.length === 6 ? tr('Rechargez la page pour réessayer.') : tr('Tes mondes sont toujours sur cet ordinateur. Recharge la page pour réessayer.')),
    h('footer', {}, button(tr('Recharger'), () => location.reload(), { kind: 'primary' }))));
});
