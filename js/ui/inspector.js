/** Panneau de droite : détail de ce qui est sélectionné. */
import { MAX_SIGHT, MAX_TEXT } from '../core/annotations.js';
import { MAX_ICONS } from '../core/custom-icons.js';
import { cellToChunk } from '../core/chunks.js';
import { FOG, KNOWN, fogAt, knownLevel } from '../core/campaign.js';
import { CHARACTERS, LABELS, PLACES, isUnknown, poiType } from '../core/poi-types.js';
import { TERRAINS, terrainByCode } from '../core/terrain.js';
import { assignTerritory, isContinent, listTerritories } from '../core/territories.js';
import { FileError } from '../core/schema.js';
import { pickIcons } from '../storage/icon-file.js';
import { toast } from './dialogs.js';
import { terrainAt } from '../core/world.js';
import { button, field, h, icon, iconButton, poiIcon, segmented, toggle } from './dom.js';
import { KINDS, colorPicker } from './toolbar.js';

const ZOOMS = { 1: 'Continents', 2: 'Biomes', 3: 'Cases' };
const FOG_NAMES = { [FOG.UNKNOWN]: 'Inconnue du groupe', [FOG.GLIMPSED]: 'Terrain seul connu du groupe', [FOG.EXPLORED]: 'Explorée par le groupe' };

export function mountInspector(app, panel) {
  let shown = null;
  const render = (reason) => {
    const target = app.selection;
    const item = target && target.kind !== 'cell' ? app.findItem(target) : null;
    if (!target || (target.kind !== 'cell' && !item)) { panel.hidden = true; shown = null; if (target) app.selection = null; return; }
    // Ne pas reconstruire un champ pendant que l'on y écrit.
    if (reason !== 'selection' && shown === target && panel.contains(document.activeElement) && document.activeElement.matches('input:not([type="checkbox"]), textarea')) return;
    shown = target;
    const [title, ...body] = target.kind === 'cell' ? cellPanel(app, target) : target.kind === 'poi' ? poiPanel(app, item) : annotationPanel(app, item);
    panel.replaceChildren(h('header', {}, h('h2', {}, title), iconButton('x', 'Fermer', () => app.select(null))), ...body.flat().filter(Boolean));
    panel.hidden = false;
    if (target.fresh) { delete target.fresh; panel.querySelector('input, textarea')?.focus(); }
  };
  app.onChange((reason) => { if (['selection', 'data', 'context'].includes(reason)) render(reason); });
}

const text = (tag, value, oninput, props = {}) => h(tag, { value, oninput: (e) => oninput(e.target.value), autocomplete: 'off', ...props });
const paragraph = (value) => value && h('p', { class: 'prose' }, value);
const remove = (app, kind, item) => button('Supprimer', () => app.removeItem(kind, item), { iconName: 'trash-2', kind: 'quiet danger-text' });

function cellPanel(app, { q, r }) {
  const contents = app.itemsAt(q, r);
  const list = contents.length ? h('ul', { class: 'items' }, contents.map(({ kind, item }) => h('li', {},
    h('button', { type: 'button', onclick: () => app.select({ kind, id: item.id }) },
      kind === 'poi' ? poiIcon(app.renderer.scene, item, poiType(item.type).icon, 18) : icon(item.kind === 'token' ? 'user' : 'sticky-note', 18),
      h('span', {}, (kind === 'poi' ? item.name || poiType(item.type).name : item.text) || 'Sans texte'))))) : null;

  if (app.role === 'player' || app.view === 'group') {
    const { a, b, i } = cellToChunk(q, r);
    const chunk = app.renderer.scene.chunk(`${a},${b}`);
    if (!chunk.st[i]) return ['Terre inconnue', paragraph('Votre groupe ne sait rien de cet endroit.'), list];
    const { name, about } = TERRAINS[chunk.t[i]];
    return [name, about && h('p', { class: 'hint' }, about), paragraph(app.renderer.scene.biomeName(chunk.own[i])), paragraph(chunk.st[i] === 1 ? 'Aperçu de loin : les lieux de cette case ne sont pas connus.' : ''), list];
  }

  const { key, biome } = app.biomeAt(q, r) ?? {};
  const { name: terrain, about } = terrainByCode(terrainAt(app.world, q, r));
  const note = about && h('p', { class: 'hint' }, about);
  if (app.mode === 'campaign') {
    return [terrain, note, h('p', { class: 'state' }, icon(fogAt(app.campaign, q, r) ? 'eye' : 'eye-off', 18), FOG_NAMES[fogAt(app.campaign, q, r)]),
      biome?.n && paragraph(`Biome : ${biome.n}`), paragraph(biome?.note), list];
  }
  if (!biome) return [terrain, note, h('p', { class: 'hint' }, 'Cette case n’appartient à aucun biome. Tu peux la retoucher avec l’outil Case.'), list];
  const lands = listTerritories(app.world);
  return [terrain, note,
    lands.length > 0 && field('Territoire', h('select', { onchange: (e) => app.editWorld('Territoire', assignTerritory(app.world, [key], e.target.value || null)) },
      h('option', { value: '' }, 'Aucun'),
      lands.map(({ poi, depth }) => h('option', { value: poi.id, selected: poi.id === biome.z }, `${depth ? '\u2003' : ''}${poi.name || poiType(poi.type).name}`)))),
    field('Nom du biome', text('input', biome?.n ?? '', (n) => app.editBiome(key, { n }), { maxLength: 80, placeholder: 'Les Marches grises' }), 'Montré au groupe dès qu’il explore une case du biome.'),
    field('Note du MJ', text('textarea', biome?.note ?? '', (note) => app.editBiome(key, { note }), { maxLength: 2000, rows: 4 }), 'Jamais montrée aux joueurs.'),
    h('span', {}, button('Déplacer ce biome', () => app.carryBiome(key), { iconName: 'hexagon' })),
    list,
    button('Supprimer ce biome', () => app.removeBiome(key), { iconName: 'trash-2', kind: 'quiet danger-text' })];
}

const typeOptions = (types, poi) => types.map((t) => h('option', { value: t.id, selected: t.id === poi.type }, t.name));

function poiPanel(app, poi) {
  const type = poiType(poi.type);
  if (app.mode === 'world') {
    return [poi.name || type.name,
      type.label && h('p', { class: 'hint' }, 'Tant que ce nom est sélectionné, tu peux le faire glisser sur la carte.'),
      field('Nom', text('input', poi.name, (name) => app.editPoi(poi = current(app, 'poi', poi), { name }), { maxLength: 80 })),
      field('Type', h('select', { onchange: (e) => app.editPoi(poi = current(app, 'poi', poi), { type: e.target.value }) },
        typeOptions(type.label ? LABELS : type.mobile ? CHARACTERS : PLACES, poi))),
      poi.type === 'country' && continentField(app, poi),
      !type.label && iconField(app, poi, type),
      !type.label && field('Visible jusqu’au zoom', h('select', { onchange: (e) => app.editPoi(poi = current(app, 'poi', poi), { rank: Number(e.target.value) || undefined }) },
        h('option', { value: '' }, `Par défaut (${ZOOMS[type.rank]})`),
        [3, 2, 1].map((rank) => h('option', { value: rank, selected: rank === poi.rank }, ZOOMS[rank]))), 'Un groupe ne le voit que s’il connaît ce lieu.'),
      field('Description', text('textarea', poi.desc, (desc) => app.editPoi(poi = current(app, 'poi', poi), { desc }), { maxLength: 2000, rows: 3 }), 'Lue par les joueurs qui connaissent ce lieu.'),
      field('Note du MJ', text('textarea', poi.note, (note) => app.editPoi(poi = current(app, 'poi', poi), { note }), { maxLength: 2000, rows: 3 }), 'Jamais montrée aux joueurs.'),
      toggle(type.label ? 'Nom secret' : type.mobile ? 'Personnage secret' : 'Lieu secret', poi.secret, (secret) => app.editPoi(current(app, 'poi', poi), { secret }), type.atlas ? 'Caché à tous les groupes, jusqu’à ce que tu le montres en mode Campagne.' : 'Caché à tous les groupes, même sur une case explorée. Tu le montres à un groupe en mode Campagne.'),
      !type.label && toggle('Reconnu au premier regard', Boolean(poi.obvious), (obvious) => app.editPoi(current(app, 'poi', poi), { obvious: obvious || undefined }), 'Sinon, un groupe qui le découvre ne voit qu’un « ? » jusqu’à ce que tu le renseignes.'),
      remove(app, 'poi', poi)];
  }
  if (app.role === 'player' || app.view === 'group') {
    if (isUnknown(poi.type)) return [type.name, paragraph('Votre groupe l’a repéré, sans savoir encore ce que c’est.')];
    return [poi.name || type.name, h('p', { class: 'state' }, poiIcon(app.renderer.scene, poi, type.icon, poi.icon ? 48 : 18), type.name), paragraph(poi.desc)];
  }
  return [poi.name || type.name,
    h('p', { class: 'state' }, icon(poi.hidden ? 'eye-off' : 'eye', 18), `Le groupe ${poi.hidden ? 'ne voit pas' : 'voit'} ce ${type.label ? 'nom' : type.mobile ? 'personnage' : 'lieu'}`),
    !type.label && knowledge(app, poi),
    visibility(app, poi, type),
    type.mobile && h('p', { class: 'hint' }, `Glisse ce personnage pour le déplacer. Sa position ne change que pour ${app.campaign.name}.`),
    type.mobile && app.campaign.moved[poi.id] && button('Remettre à sa position du monde', () => app.moveCharacter(poi.id)),
    paragraph(poi.desc), poi.note && field('Note du MJ', h('div', { class: 'prose' }, poi.note))];
}

function continentField(app, poi) {
  const continents = listTerritories(app.world).map((t) => t.poi).filter(isContinent);
  return field('Continent', h('select', { onchange: (e) => app.editPoi(current(app, 'poi', poi), { continent: e.target.value || undefined }) },
    h('option', { value: '' }, continents.length ? 'Aucun' : 'Aucun dans ce monde'),
    continents.map((c) => h('option', { value: c.id, selected: c.id === poi.continent }, c.name || 'Continent sans nom'))), 'Ses biomes se choisissent avec l’outil Territoire.');
}

/** Icône du type, ou l'une de celles importées dans ce monde. */
function iconField(app, poi, type) {
  const set = (id) => app.editPoi(current(app, 'poi', poi), { icon: id });
  const load = async () => {
    try {
      const images = await pickIcons();
      if (images.length && app.world.pois[poi.id] && !app.addIcons(poi, images)) toast(`Un monde contient au plus ${MAX_ICONS} icônes.`, 'error');
    } catch (e) { toast(e instanceof FileError ? e.message : 'Import impossible.', 'error'); }
  };
  const choice = (id, label, content) => h('button', { type: 'button', 'aria-label': label, title: label, 'aria-pressed': String(poi.icon === id), onclick: () => set(id) }, content);
  return h('div', { class: 'field' }, h('strong', {}, 'Icône'),
    h('div', { class: 'icon-grid', role: 'group', 'aria-label': 'Icône' },
      choice(undefined, `Icône du type : ${type.name}`, icon(type.icon, 22)),
      Object.values(app.world.icons).map((i) => choice(i.id, i.name || 'Icône importée', h('img', { src: i.src, alt: '', width: 38, height: 38 }))),
      h('button', { type: 'button', class: 'add', 'aria-label': 'Importer des icônes', title: 'Importer des icônes', onclick: load }, icon('plus', 20))),
    h('p', { class: 'hint' }, 'PNG, JPEG, WebP, GIF ou SVG. Un groupe ne voit une icône importée que s’il sait tout du pion.'),
    poi.icon && button('Retirer cette icône du monde', () => { app.removeIcon(poi.icon); toast('Icône retirée de tous les pions. Ctrl+Z pour revenir.'); }, { kind: 'quiet danger-text', iconName: 'trash-2' }));
}

/** Ce que le groupe sait du pion, une fois qu'il le voit. */
function knowledge(app, poi) {
  const level = knownLevel(poi, app.campaign);
  const hints = ['Un simple « ? » : ni type, ni nom, ni description.', 'Son type, sans le nom ni la description.', 'Type, nom et description. C’est acquis : s’il le retrouve, il le reconnaît.'];
  return h('div', { class: 'field' }, h('strong', {}, 'Que sait le groupe ?'),
    segmented('Informations données', [{ id: KNOWN.NOTHING, name: '« ? »' }, { id: KNOWN.TYPE, name: 'Type' }, { id: KNOWN.ALL, name: 'Tout' }],
      level, (id) => app.identify(poi.id, id)),
    h('p', { class: 'hint' }, hints[level]));
}

/** Ce que voit le groupe ouvert : automatique, ou décision du MJ. */
function visibility(app, poi, type) {
  const choice = app.campaign.revealed[poi.id];
  const auto = poi.secret ? 'Lieu secret : caché tant que tu ne choisis pas « Montré ».'
    : type.mobile ? (app.groupPawn ? 'Visible tant qu’il est à portée d’exploration du groupe, sur une case explorée.' : 'Visible sur une case explorée. Avec un pion du groupe sur la carte, seulement à sa portée.')
    : type.atlas ? 'Suit la carte des continents du groupe.' : 'Apparaît quand le groupe explore sa case.';
  const hints = { auto, shown: type.mobile ? 'Visible où qu’il aille, même loin du groupe.' : 'Visible même dans la brume, comme une rumeur.', kept: type.mobile ? 'Caché même sous les yeux du groupe. À toi de le lever.' : 'Caché même si le groupe explore sa case. À toi de le lever.' };
  const now = choice === undefined ? 'auto' : choice ? 'shown' : 'kept';
  return h('div', { class: 'field' }, h('strong', {}, 'Quand le voit-il ?'),
    segmented('Visibilité pour ce groupe', [{ id: 'auto', name: 'Auto' }, { id: 'shown', name: 'Montré', iconName: 'eye' }, { id: 'kept', name: 'Caché', iconName: 'eye-off' }],
      now, (id) => app.reveal(poi.id, { auto: undefined, shown: true, kept: false }[id]), 'plain'),
    h('p', { class: 'hint' }, hints[now]));
}

function annotationPanel(app, ann) {
  const title = ann.sight ? 'Pion du groupe' : ann.kind === 'token' ? 'Pion' : 'Note';
  const author = ann.author && h('p', { class: 'hint' }, `Ajouté par ${ann.author}`);
  if (!app.canEdit('annotation', ann)) return [title, paragraph(ann.text), author];
  const edit = (patch) => app.putAnnotation(current(app, 'annotation', ann), patch);
  return [title,
    ann.kind === 'token'
      ? field('Nom', text('input', ann.text, (v) => edit({ text: v }), { maxLength: 60 }))
      : field('Texte', text('textarea', ann.text, (v) => edit({ text: v }), { maxLength: MAX_TEXT, rows: 4 })),
    !ann.sight && segmented('Type', KINDS, ann.kind, (kind) => edit({ kind })),
    colorPicker(ann.color, (color) => edit({ color })),
    ann.sight && app.role === 'gm' && app.mode === 'campaign' && pawnSettings(ann, edit),
    app.role === 'player' && ann.sight && h('p', { class: 'hint' }, 'Pion du groupe : vous pouvez le déplacer, le MJ décide de ce que vous découvrez.'),
    app.role === 'gm' && app.mode === 'campaign' && toggle('Réservée au MJ', Boolean(ann.gmOnly), (gmOnly) => edit({ gmOnly }), 'Les joueurs ne la reçoivent pas.'),
    app.mode === 'world' && h('p', { class: 'hint' }, 'Annotation du monde : visible par toi seul, dans tous les groupes.'),
    author, !(app.role === 'player' && ann.sight) && remove(app, 'annotation', ann)];
}

function pawnSettings(ann, edit) {
  const range = (label, key, min, name, hint) => {
    const value = h('output', {}, name(ann[key] ?? 0));
    const input = h('input', { type: 'range', min, max: MAX_SIGHT, value: ann[key] ?? 0,
      oninput: (e) => { const n = Number(e.target.value); value.textContent = name(n); edit({ [key]: n || undefined }); } });
    return h('div', { class: 'range' }, field(label, input), value, h('p', { class: 'hint' }, hint));
  };
  const cells = (n) => `${n} case${n > 1 ? 's' : ''}`;
  return h('div', { class: 'pawn' },
    range('Portée d’exploration', 'sight', 1, cells, 'Tout est révélé : terrain et lieux. Les personnages ne se voient qu’à cette portée.'),
    range('Portée de terrain', 'glimpse', 0, (n) => (n ? `${cells(n)} de plus` : 'Aucune'), 'Au-delà, le groupe distingue le terrain, sans les lieux.'),
    toggle('Toujours lever la brume', Boolean(ann.autoReveal), (autoReveal) => edit({ autoReveal }), 'Sans demander, même si un joueur le déplace.'));
}

/** Version à jour de l'élément : le panneau peut dater d'avant la dernière frappe. */
const current = (app, kind, item) => app.findItem({ kind, id: item.id }) ?? item;
