/** Top bar: world, mode, party, point of view, room. */
import { PLAYER_COLORS } from '../core/annotations.js';
import { askText, openDialog, toast } from './dialogs.js';
import { button, fill, h, icon, iconButton, segmented, toggle } from './dom.js';
import { openHelp } from './help.js';
import { languageButton } from './language.js';
import { openRoomPanel } from './room-panel.js';
import { colorPicker } from './toolbar.js';
import { tr } from '../core/i18n.js';

const logo = () => h('img', { src: 'assets/icon.svg', alt: 'WNAM', class: 'logo', width: 40, height: 40 });

/** [text, state, icon] of the save indicator. */
function saveStatus({ saveState, library }) {
  const { folder } = library;
  if (saveState === 'failed' || !library.persistent) return [tr('Non enregistré'), 'failed', 'triangle-alert'];
  if (folder.state === 'locked') return [tr('Reconnecter le dossier'), 'failed', 'lock'];
  if (folder.state === 'error') return [tr('Dossier introuvable'), 'failed', 'triangle-alert'];
  if (saveState === 'saving' || folder.busy) return [tr('Enregistrement…'), 'saving', 'hard-drive'];
  return folder.state === 'ready' ? [tr('Enregistré dans {name}', { name: folder.name }), 'saved', 'folder-check'] : [tr('Enregistré ici seulement'), 'local', 'hard-drive'];
}

export function mountGmTopbar(app, bar, { openLibrary }) {
  const save = h('button', { type: 'button', class: 'save', title: tr('Où sont enregistrés mes mondes ?'), onclick: openLibrary });
  let shown = '';
  const showSave = () => {
    const [text, state, iconName] = saveStatus(app);
    if (shown === text) return;
    shown = text;
    save.dataset.state = state;
    save.replaceChildren(icon(iconName, 17), h('span', {}, text));
  };

  const newGroup = async () => {
    const name = await askText({ title: tr('Nouveau groupe'), label: tr('Nom du groupe'), action: tr('Créer'), hint: tr('Il aura son propre brouillard et ses propres annotations sur ce monde.') });
    if (name) { await app.addCampaign(name); app.setMode('campaign'); toast(tr('{name} : tout est dans le brouillard.', { name })); }
  };
  const toCampaign = () => (app.campaign ? app.setMode('campaign') : newGroup());

  const undo = iconButton('undo-2', tr('Annuler (Ctrl+Z)'), () => app.undo());
  const redo = iconButton('redo-2', tr('Rétablir (Ctrl+Maj+Z)'), () => app.redo(), { 'data-action': 'redo' });
  const showHistory = () => { undo.disabled = !app.canUndo; redo.disabled = !app.canRedo; };

  const render = () => {
    fill(bar, 
      h('button', { type: 'button', class: 'brand', title: tr('Mes mondes'), onclick: openLibrary }, logo(), h('strong', {}, app.world.name), icon('chevron-down', 16)),
      segmented(tr('Mode'), [
        { id: 'world', name: tr('Monde'), iconName: 'globe', title: tr('Dessiner la carte source, commune à tous les groupes') },
        { id: 'campaign', name: tr('Campagne'), iconName: 'cloud-fog', title: tr('Gérer ce que sait un groupe') },
      ], app.mode, (m) => (m === 'world' ? app.setMode('world') : toCampaign()), 'on-dark'),
      app.mode === 'campaign' && h('div', { class: 'group' },
        h('select', { 'aria-label': tr('Groupe'), onchange: (e) => (e.target.value === '+' ? (e.target.value = app.campaign.id, newGroup()) : switchGroup(app, e.target)) },
          app.campaigns.map((c) => h('option', { value: c.id, selected: c.id === app.campaign.id }, c.name)), h('option', { value: '+' }, tr('Nouveau groupe…'))),
        segmented(tr('Point de vue'), [{ id: 'god', name: tr('Vue MJ'), iconName: 'eye' }, { id: 'group', name: tr('Vue du groupe'), iconName: 'users' }], app.view, (v) => app.setView(v), 'on-dark')),
      h('span', { class: 'spacer' }), save, undo, redo,
      iconButton('circle-question-mark', tr('Aide'), () => openHelp()), languageButton(),
      app.room
        ? button(app.room.status === 'open' ? `Room ${app.room.code} · ${app.room.peers.length}` : tr('Ouverture…'), () => openRoomPanel(app), { iconName: 'radio', kind: 'live' })
        : button(tr('Ouvrir une room'), async () => { if (!app.campaign) { await newGroup(); if (!app.campaign) return; } openRoomPanel(app); }, { iconName: 'radio', kind: 'primary' }));
    showSave(); showHistory();
  };
  app.onChange((reason) => { if (reason === 'context') render(); else { showSave(); showHistory(); } });
  render();
}

async function switchGroup(app, select) {
  if (app.room) toast(tr('La room du groupe précédent est fermée.'));
  await app.useCampaign(select.value);
}

const STATUS = { connecting: tr('Connexion…'), reconnecting: tr('Connexion perdue, nouvelle tentative…'), open: tr('Connecté'), ended: tr('Session terminée') };

const openColors = (app) => openDialog({ title: tr('Votre couleur'), cls: 'small' }, (close) => {
  const body = h('div', {});
  const render = () => fill(body, h('p', {}, tr('Celle de vos signaux, de vos prochaines notes et de vos prochains pions. Le MJ la garde pour vous d’une session à l’autre.')),
    colorPicker(app.color, (color) => { app.chooseColor(color); close(); }, { colors: PLAYER_COLORS, taken: app.taken }));
  app.onChange((reason) => { if (reason === 'context' && body.isConnected) render(); });
  render();
  return body;
});

const openPreferences = (app) => openDialog({ title: tr('Vos préférences'), cls: 'small' }, () => h('div', {},
  h('p', { class: 'hint' }, tr('Pour vous seul, et gardées dans ce navigateur.')),
  toggle(tr('Noms des biomes sur la carte'), app.biomeNames, (on) => app.setBiomeNames(on), tr('Sans eux, cliquez sur une case pour lire le nom de son biome.')),
  toggle(tr('Arrêt entre deux cases'), app.midway, (on) => { app.setMidway(on); app.emit('context'); }, tr('Glissez le pion du groupe près d’un bord pour l’arrêter sur la frontière.'))));

export function mountPlayerTopbar(app, bar, { leave }) {
  const undo = iconButton('undo-2', tr('Annuler votre dernière action (Ctrl+Z)'), () => app.undo());
  const redo = iconButton('redo-2', tr('Rétablir votre action (Ctrl+Maj+Z)'), () => app.redo(), { 'data-action': 'redo' });
  const showHistory = () => { undo.disabled = !app.canUndo; redo.disabled = !app.canRedo; };
  const render = () => fill(bar, 
    h('span', { class: 'brand' }, logo(), h('strong', {}, app.groupName || 'WNAM')),
    h('span', { class: 'status', 'data-state': app.status, role: 'status' }, STATUS[app.status]),
    h('span', { class: 'spacer' }),
    h('ul', { class: 'peers', 'aria-label': tr('Joueurs connectés') }, app.peers.map((p) => h('li', { style: { '--c': p.color }, title: p.name }, p.name))),
    app.color && h('button', { type: 'button', class: 'icon-btn mine', style: { '--c': app.color }, 'aria-label': tr('Votre couleur'), title: tr('Votre couleur'), onclick: () => openColors(app) }),
    undo, redo,
    iconButton('settings-2', tr('Vos préférences'), () => openPreferences(app)), iconButton('circle-question-mark', tr('Aide'), () => openHelp('player')), languageButton(),
    button(tr('Quitter'), leave, { iconName: 'log-out', kind: 'on-dark leave', title: tr('Quitter') }));
  app.onChange((reason) => { if (reason === 'context') render(); showHistory(); });
  render(); showHistory();
}
