/** Bandeau du haut : monde, mode, groupe, point de vue, room. */
import { askText, toast } from './dialogs.js';
import { button, fill, h, icon, iconButton, segmented } from './dom.js';
import { openHelp } from './help.js';
import { openRoomPanel } from './room-panel.js';

const logo = () => h('img', { src: 'assets/icon.svg', alt: 'WNAM', class: 'logo', width: 40, height: 40 });

/** [texte, état, icône] de l'indicateur de sauvegarde. */
function saveStatus({ saveState, library }) {
  const { folder } = library;
  if (saveState === 'failed' || !library.persistent) return ['Non enregistré', 'failed', 'triangle-alert'];
  if (folder.state === 'locked') return ['Reconnecter le dossier', 'failed', 'lock'];
  if (folder.state === 'error') return ['Dossier introuvable', 'failed', 'triangle-alert'];
  if (saveState === 'saving' || folder.busy) return ['Enregistrement…', 'saving', 'hard-drive'];
  return folder.state === 'ready' ? [`Enregistré dans ${folder.name}`, 'saved', 'folder-check'] : ['Enregistré ici seulement', 'local', 'hard-drive'];
}

export function mountGmTopbar(app, bar, { openLibrary }) {
  const save = h('button', { type: 'button', class: 'save', title: 'Où sont enregistrés mes mondes ?', onclick: openLibrary });
  let shown = '';
  const showSave = () => {
    const [text, state, iconName] = saveStatus(app);
    if (shown === text) return;
    shown = text;
    save.dataset.state = state;
    save.replaceChildren(icon(iconName, 17), h('span', {}, text));
  };

  const newGroup = async () => {
    const name = await askText({ title: 'Nouveau groupe', label: 'Nom du groupe', action: 'Créer', hint: 'Il aura son propre brouillard et ses propres annotations sur ce monde.' });
    if (name) { await app.addCampaign(name); app.setMode('campaign'); toast(`${name} : tout est dans le brouillard.`); }
  };
  const toCampaign = () => (app.campaign ? app.setMode('campaign') : newGroup());

  const undo = iconButton('undo-2', 'Annuler (Ctrl+Z)', () => app.undo());
  const redo = iconButton('redo-2', 'Rétablir (Ctrl+Maj+Z)', () => app.redo());
  const showHistory = () => { undo.disabled = !app.canUndo; redo.disabled = !app.canRedo; };

  const render = () => {
    fill(bar, 
      h('button', { type: 'button', class: 'brand', title: 'Mes mondes', onclick: openLibrary }, logo(), h('strong', {}, app.world.name), icon('chevron-down', 16)),
      segmented('Mode', [
        { id: 'world', name: 'Monde', iconName: 'globe', title: 'Dessiner la carte source, commune à tous les groupes' },
        { id: 'campaign', name: 'Campagne', iconName: 'cloud-fog', title: 'Gérer ce que sait un groupe' },
      ], app.mode, (m) => (m === 'world' ? app.setMode('world') : toCampaign()), 'on-dark'),
      app.mode === 'campaign' && h('div', { class: 'group' },
        h('select', { 'aria-label': 'Groupe', onchange: (e) => (e.target.value === '+' ? (e.target.value = app.campaign.id, newGroup()) : switchGroup(app, e.target)) },
          app.campaigns.map((c) => h('option', { value: c.id, selected: c.id === app.campaign.id }, c.name)), h('option', { value: '+' }, 'Nouveau groupe…')),
        segmented('Point de vue', [{ id: 'god', name: 'Vue MJ', iconName: 'eye' }, { id: 'group', name: 'Vue du groupe', iconName: 'users' }], app.view, (v) => app.setView(v), 'on-dark')),
      h('span', { class: 'spacer' }), save, undo, redo,
      iconButton('circle-question-mark', 'Aide', () => openHelp()),
      app.room
        ? button(app.room.status === 'open' ? `Room ${app.room.code} · ${app.room.peers.length}` : 'Ouverture…', () => openRoomPanel(app), { iconName: 'radio', kind: 'live' })
        : button('Ouvrir une room', async () => { if (!app.campaign) { await newGroup(); if (!app.campaign) return; } openRoomPanel(app); }, { iconName: 'radio', kind: 'primary' }));
    showSave(); showHistory();
  };
  app.onChange((reason) => { if (reason === 'context') render(); else { showSave(); showHistory(); } });
  render();
}

async function switchGroup(app, select) {
  if (app.room) toast('La room du groupe précédent est fermée.');
  await app.useCampaign(select.value);
}

const STATUS = { connecting: 'Connexion…', reconnecting: 'Connexion perdue, nouvelle tentative…', open: 'Connecté', ended: 'Session terminée' };

export function mountPlayerTopbar(app, bar, { leave }) {
  const render = () => fill(bar, 
    h('span', { class: 'brand' }, logo(), h('strong', {}, app.groupName || 'WNAM')),
    h('span', { class: 'status', 'data-state': app.status, role: 'status' }, STATUS[app.status]),
    h('span', { class: 'spacer' }),
    h('ul', { class: 'peers', 'aria-label': 'Joueurs connectés' }, app.peers.map((p) => h('li', { style: { '--c': p.color }, title: p.name }, p.name))),
    iconButton('circle-question-mark', 'Aide', () => openHelp('player')),
    button('Quitter', leave, { iconName: 'log-out', kind: 'on-dark' }));
  app.onChange((reason) => { if (reason === 'context') render(); });
  render();
}
