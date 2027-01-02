/** Right-hand panel: details of the selection. */
import { MAX_SIGHT, MAX_TEXT, playerRights } from '../core/annotations.js';
import { MAX_WALK_FROM, WALK_FROM } from '../core/trail.js';
import { MAX_ICONS } from '../core/custom-icons.js';
import { cellToChunk } from '../core/chunks.js';
import { FOG, KNOWN, fogAt, hasLand, knownLevel } from '../core/campaign.js';
import { CHARACTERS, LABELS, PLACES, fillsCell, isUnknown, poiType } from '../core/poi-types.js';
import { TERRAINS, terrainByCode } from '../core/terrain.js';
import { LAYERS, isTerritory, listTerritories, zoneAt } from '../core/territories.js';
import { FileError } from '../core/schema.js';
import { pickIcons } from '../storage/icon-file.js';
import { toast } from './dialogs.js';
import { terrainAt } from '../core/world.js';
import { button, field, h, icon, iconButton, poiIcon, segmented, toggle } from './dom.js';
import { notesField } from './poi-notes.js';
import { portrait } from './portrait.js';
import { KINDS, colorPicker } from './toolbar.js';
import { plural, tr } from '../core/i18n.js';

const ZOOMS = { 1: tr('Continents'), 2: tr('Biomes'), 3: tr('Cases') };
const FOG_NAMES = { [FOG.UNKNOWN]: tr('Inconnue du groupe'), [FOG.GLIMPSED]: tr('Terrain seul connu du groupe'), [FOG.EXPLORED]: tr('Explorée par le groupe') };

export function mountInspector(app, panel) {
  let shown = null;
  const render = (reason) => {
    const target = app.selection;
    const item = target && target.kind !== 'cell' ? app.findItem(target) : null;
    if (!target || (target.kind !== 'cell' && !item)) { panel.hidden = true; shown = null; if (target) app.selection = null; return; }
    // Do not rebuild a field while it is being typed in.
    if (reason !== 'selection' && shown === target && panel.contains(document.activeElement) && document.activeElement.matches('input:not([type="checkbox"]), textarea')) return;
    shown = target;
    const [title, ...body] = target.kind === 'cell' ? cellPanel(app, target) : target.kind === 'poi' ? poiPanel(app, item, () => render('selection')) : annotationPanel(app, item);
    panel.replaceChildren(h('header', {}, h('h2', {}, title), iconButton('x', tr('Fermer'), () => app.select(null))), ...body.flat().filter(Boolean), ...[showButton(app, target)].filter(Boolean));
    panel.hidden = false;
    if (target.fresh) { delete target.fresh; panel.querySelector('input, textarea')?.focus(); }
  };
  app.onChange((reason) => { if (['selection', 'data', 'context'].includes(reason)) render(reason); });
}

/** For the GM, while players are connected: brings their screens here. */
const showButton = (app, target) => app.role === 'gm' && app.canShow && h('span', {}, button(tr('Montrer aux joueurs'), () => {
  const { q, r } = target.kind === 'cell' ? target : app.findItem(target);
  app.showPlayers(q, r);
}, { iconName: 'eye', title: tr('Amène la vue de tous les joueurs ici, à ton niveau de zoom. La brume ne change pas.') }));

const text = (tag, value, oninput, props = {}) => h(tag, { value, oninput: (e) => oninput(e.target.value), autocomplete: 'off', ...props });
const paragraph = (value) => value && h('p', { class: 'prose' }, value);
const remove = (app, kind, item) => button(tr('Supprimer'), () => app.removeItem(kind, item), { iconName: 'trash-2', kind: 'quiet danger-text' });

function cellPanel(app, { q, r, pile }) {
  const contents = pile ? pile.map(({ kind, id }) => ({ kind, item: app.findItem({ kind, id }) })).filter((x) => x.item) : app.itemsAt(q, r);
  const list = contents.length ? h('ul', { class: 'items' }, contents.map(({ kind, item }) => h('li', {},
    h('button', { type: 'button', onclick: () => app.select({ kind, id: item.id }) },
      kind === 'poi' ? poiIcon(app.renderer.scene, item, poiType(item.type).icon, 18) : icon(item.kind === 'token' ? 'user' : 'sticky-note', 18),
      h('span', {}, (kind === 'poi' ? item.name || poiType(item.type).name : item.text) || tr('Sans texte')))))) : null;
  if (pile) return [tr('Au même endroit'), list];

  if (app.role === 'player' || app.view === 'group') {
    const { a, b, i } = cellToChunk(q, r);
    const chunk = app.renderer.scene.chunk(`${a},${b}`);
    if (!chunk.st[i]) return [tr('Terre inconnue'), paragraph(tr('Votre groupe ne sait rien de cet endroit.')), list];
    const { name, about } = TERRAINS[chunk.t[i]];
    return [name, about && h('p', { class: 'hint' }, about), paragraph(app.renderer.scene.biomeName(chunk.own[i])), paragraph(chunk.st[i] === 1 ? tr('Aperçu de loin : les lieux de cette case ne sont pas connus.') : ''), list];
  }

  const { key, biome } = app.biomeAt(q, r) ?? {};
  const { name: terrain, about } = terrainByCode(terrainAt(app.world, q, r));
  const note = about && h('p', { class: 'hint' }, about);
  if (app.mode === 'campaign') {
    return [terrain, note, h('p', { class: 'state' }, icon(fogAt(app.campaign, q, r) ? 'eye' : 'eye-off', 18), FOG_NAMES[fogAt(app.campaign, q, r)]),
      biome?.n && paragraph(tr('Biome : {name}', { name: biome.n })), paragraph(biome?.note), list];
  }
  const zones = territoryRow(app, q, r);
  if (!biome) return [terrain, note, zones, h('p', { class: 'hint' }, tr('Cette case n’appartient à aucun biome. Tu peux la retoucher avec l’outil Case.')), list];
  return [terrain, note, zones,
    field(tr('Nom du biome'), text('input', biome?.n ?? '', (n) => app.editBiome(key, { n }), { maxLength: 80, placeholder: tr('Les Marches grises') }), tr('Montré au groupe dès qu’il explore une case du biome.')),
    field(tr('Note du MJ'), text('textarea', biome?.note ?? '', (note) => app.editBiome(key, { note }), { maxLength: 2000, rows: 4 }), tr('Jamais montrée aux joueurs.')),
    h('span', {}, button(tr('Déplacer ce biome'), () => app.carryBiome(key), { iconName: 'hexagon' })),
    list,
    button(tr('Supprimer ce biome'), () => app.removeBiome(key), { iconName: 'trash-2', kind: 'quiet danger-text' })];
}

const typeOptions = (types, poi) => types.map((t) => h('option', { value: t.id, selected: t.id === poi.type }, t.name));

function poiPanel(app, poi, refresh) {
  const type = poiType(poi.type);
  if (app.mode === 'world') {
    const elsewhere = type.mobile ? app.displacedFor(poi.id) : [];
    return [poi.name || type.name,
      elsewhere.length > 0 && h('div', { class: 'field displaced' }, h('strong', {}, tr('Déplacé pour : {names}', { names: elsewhere.join(', ') })),
        h('p', { class: 'hint' }, tr('Le déplacer ici ne change rien pour ces groupes. Leur position se règle en mode Campagne.'))),
      type.label && h('p', { class: 'hint' }, tr('Tant que ce nom est sélectionné, tu peux le faire glisser sur la carte.')),
      field(tr('Nom'), text('input', poi.name, (name) => app.editPoi(poi = current(app, 'poi', poi), { name }), { maxLength: 80 })),
      field(tr('Type'), h('select', { onchange: (e) => app.editPoi(poi = current(app, 'poi', poi), { type: e.target.value }) },
        typeOptions(type.label ? LABELS : type.mobile ? CHARACTERS : PLACES, poi))),
      isTerritory(poi) && h('span', {}, button(tr('Peindre son territoire'), () => app.drawTerritory(poi), { iconName: 'flag' })),
      !type.label && iconField(app, poi, type),
      !type.label && field(tr('Visible jusqu’au zoom'), h('select', { onchange: (e) => app.editPoi(poi = current(app, 'poi', poi), { rank: Number(e.target.value) || undefined }) },
        h('option', { value: '' }, tr('Par défaut ({zoom})', { zoom: ZOOMS[type.rank] })),
        [3, 2, 1].map((rank) => h('option', { value: rank, selected: rank === poi.rank }, ZOOMS[rank]))), tr('Un groupe ne le voit que s’il connaît ce lieu.')),
      !type.label && !type.mobile && toggle(tr('Occupe toute sa case'), fillsCell(poi), (on) => app.editPoi(current(app, 'poi', poi), { full: on === Boolean(type.full) ? undefined : on }), tr('Au zoom Cases, son dessin remplit l’hexagone. Un « ? » garde toujours la petite taille.')),
      field(tr('Description'), text('textarea', poi.desc, (desc) => app.editPoi(poi = current(app, 'poi', poi), { desc }), { maxLength: 2000, rows: 3 }), tr('Lue par les joueurs qui connaissent ce lieu.')),
      field(tr('Note du MJ'), text('textarea', poi.note, (note) => app.editPoi(poi = current(app, 'poi', poi), { note }), { maxLength: 2000, rows: 3 }), tr('Jamais montrée aux joueurs.')),
      toggle(type.label ? tr('Nom secret') : type.mobile ? tr('Personnage secret') : tr('Lieu secret'), poi.secret, (secret) => app.editPoi(current(app, 'poi', poi), { secret }), type.atlas ? tr('Caché à tous les groupes, jusqu’à ce que tu le montres en mode Campagne.') : tr('Caché à tous les groupes, même sur une case explorée. Tu le montres à un groupe en mode Campagne.')),
      !type.label && toggle(tr('Reconnu au premier regard'), Boolean(poi.obvious), (obvious) => app.editPoi(current(app, 'poi', poi), { obvious: obvious || undefined }), tr('Sinon, un groupe qui le découvre ne voit qu’un « ? » jusqu’à ce que tu le renseignes.')),
      type.mobile && samePlace(app, poi, elsewhere.length > 0 && tr('Cocher ramène ces groupes à la position du monde.')),
      remove(app, 'poi', poi)];
  }
  if (app.role === 'player' || app.view === 'group') {
    if (isUnknown(poi.type)) return [type.name, paragraph(tr('Votre groupe l’a repéré, sans savoir encore ce que c’est.'))];
    return [poi.name || type.name, poi.icon && portrait(app.renderer.scene, poi), h('p', { class: 'state' }, icon(type.icon, 18), type.name),
      poi.chart === 'only' && h('p', { class: 'hint' }, tr('Votre groupe le connaît par la carte, sans y être encore allé.')),
      paragraph(poi.desc), poi.notes && notesField(app, poi, refresh)];
  }
  return [poi.name || type.name,
    h('p', { class: 'state' }, icon(poi.hidden ? 'eye-off' : 'eye', 18), poi.hidden ? tr(type.label ? tr('Le groupe ne voit pas ce nom') : type.mobile ? tr('Le groupe ne voit pas ce personnage') : tr('Le groupe ne voit pas ce lieu')) : tr(type.label ? tr('Le groupe voit ce nom') : type.mobile ? tr('Le groupe voit ce personnage') : poi.distant ? tr('Le groupe voit ce lieu sur la carte des continents') : tr('Le groupe voit ce lieu'))),
    !type.label && knowledge(app, poi),
    poi.type === 'continent' && toggle(tr('Carte de ce continent'), hasLand(app.campaign, poi.id), (on) => app.shareLand(poi.id, on), tr('Sa silhouette, que le groupe voit en dézoomant. Explorer ne la donne pas.')),
    visibility(app, poi, type),
    type.mobile && h('p', { class: 'hint' }, poi.shared ? tr('Glisse ce personnage pour le déplacer.') : tr('Glisse ce personnage pour le déplacer. Sa position ne change que pour {name}.', { name: app.campaign.name })),
    type.mobile && samePlace(app, poi, poi.home && tr('Cocher donne à tous les groupes la position qu’il a ici.')),
    poi.home && h('p', { class: 'hint' }, tr('La trace en pointillés marque sa position du monde. Toi seul la vois.')),
    type.mobile && !poi.shared && app.campaign.moved[poi.id] && button(tr('Remettre à sa position du monde'), () => app.moveCharacter(poi.id)),
    paragraph(poi.desc), poi.note && field(tr('Note du MJ'), h('div', { class: 'prose' }, poi.note)),
    !type.label && notesField(app, poi, refresh)];
}

/** One position for all the parties, or one each. warning: what ticking it would move. */
const samePlace = (app, poi, warning) => toggle(tr('Même position pour tous les groupes'), Boolean(poi.shared), (on) => app.shareCharacter(poi.id, on),
  warning || tr('Quand il bouge, il bouge pour tous. Sinon, chaque groupe a sa propre position.'));

/** Continent and country of a cell, with a way to change them. Nothing in a world without territories. */
function territoryRow(app, q, r) {
  const all = listTerritories(app.world);
  if (!all.continents.length && !all.countries.length) return null;
  const names = LAYERS.map((layer) => app.world.pois[zoneAt(app.world, layer, q, r)]).filter(Boolean).map((p) => p.name || poiType(p.type).name);
  return h('div', { class: 'field' }, h('strong', {}, tr('Territoire')), h('p', {}, names.join(' › ') || tr('Aucun')),
    h('span', {}, button(tr('Changer les territoires'), () => app.drawTerritory(), { iconName: 'flag' })));
}

/** The type's icon, or one of those imported into this world. */
function iconField(app, poi, type) {
  const set = (id) => app.editPoi(current(app, 'poi', poi), { icon: id });
  const load = async () => {
    try {
      const images = await pickIcons();
      if (images.length && app.world.pois[poi.id] && !app.addIcons(poi, images)) toast(tr('Un monde contient au plus {n} icônes.', { n: MAX_ICONS }), 'error');
    } catch (e) { toast(e instanceof FileError ? e.message : tr('Import impossible.'), 'error'); }
  };
  const choice = (id, label, content) => h('button', { type: 'button', 'aria-label': label, title: label, 'aria-pressed': String(poi.icon === id), onclick: () => set(id) }, content);
  return h('div', { class: 'field' }, h('strong', {}, tr('Icône')),
    h('div', { class: 'icon-grid', role: 'group', 'aria-label': tr('Icône') },
      choice(undefined, tr('Icône du type : {name}', { name: type.name }), icon(type.icon, 22)),
      Object.values(app.world.icons).map((i) => choice(i.id, i.name || tr('Icône importée'), h('img', { src: i.src, alt: '', width: 38, height: 38 }))),
      h('button', { type: 'button', class: 'add', 'aria-label': tr('Importer des icônes'), title: tr('Importer des icônes'), onclick: load }, icon('plus', 20))),
    h('p', { class: 'hint' }, tr('PNG, JPEG, WebP, GIF ou SVG. Un groupe ne voit une icône importée que s’il sait tout du pion.')),
    poi.icon && button(tr('Retirer cette icône du monde'), () => { app.removeIcon(poi.icon); toast(tr('Icône retirée de tous les pions. Ctrl+Z pour revenir.')); }, { kind: 'quiet danger-text', iconName: 'trash-2' }));
}

/** What the party knows about the token, once it sees it. */
function knowledge(app, poi) {
  const level = knownLevel(poi, app.campaign);
  const hints = [tr('Un simple « ? » : ni type, ni nom, ni description.'), tr('Son type, sans le nom ni la description.'), tr('Type, nom et description. C’est acquis : s’il le retrouve, il le reconnaît.')];
  return h('div', { class: 'field' }, h('strong', {}, tr('Que sait le groupe ?')),
    segmented(tr('Informations données'), [{ id: KNOWN.NOTHING, name: tr('« ? »') }, { id: KNOWN.TYPE, name: tr('Type') }, { id: KNOWN.ALL, name: tr('Tout') }],
      level, (id) => app.identify(poi.id, id)),
    h('p', { class: 'hint' }, hints[level]));
}

/** What the open party sees: automatic, or the GM's decision. */
function visibility(app, poi, type) {
  const choice = app.campaign.revealed[poi.id];
  const auto = poi.secret ? tr('Lieu secret : caché tant que tu ne choisis pas « Montré ».')
    : type.mobile ? (app.groupPawn ? tr('Visible tant qu’il est à portée d’exploration du groupe, sur une case explorée.') : tr('Visible sur une case explorée. Avec un pion du groupe sur la carte, seulement à sa portée.'))
    : poi.type === 'continent' ? tr('Connu avec la carte de ce continent.') : type.atlas ? tr('Connu avec la carte d’un continent où il s’étend.') : tr('Apparaît quand le groupe explore sa case.');
  const place = !type.mobile && !type.label;
  const hints = { auto, map: tr('Visible au zoom Continents, même dans la brume. De plus près, seulement une fois sa case explorée.'), shown: type.mobile ? tr('Visible où qu’il aille, même loin du groupe.') : tr('Visible même dans la brume, comme une rumeur.'), kept: type.mobile ? tr('Caché même sous les yeux du groupe. À toi de le lever.') : tr('Caché même si le groupe explore sa case. À toi de le lever.') };
  const now = choice === undefined ? 'auto' : choice === 'map' ? (place ? 'map' : 'auto') : choice ? 'shown' : 'kept';
  return h('div', { class: 'field' }, h('strong', {}, tr('Quand le voit-il ?')),
    segmented(tr('Visibilité pour ce groupe'), [{ id: 'auto', name: tr('Auto') }, place && { id: 'map', name: tr('Sur la carte'), iconName: 'globe' }, { id: 'shown', name: tr('Montré'), iconName: 'eye' }, { id: 'kept', name: tr('Caché'), iconName: 'eye-off' }].filter(Boolean),
      now, (id) => app.reveal(poi.id, { auto: undefined, map: 'map', shown: true, kept: false }[id]), place ? 'plain two' : 'plain'),
    h('p', { class: 'hint' }, hints[now]));
}

function annotationPanel(app, ann) {
  if (ann.scope === 'group') {
    return [ann.text, h('p', { class: 'state' }, icon('users', 18), tr('Pion du groupe')), h('p', { class: 'hint' }, tr('Il se déplace dans la campagne du groupe.')),
      (!app.room || ann.campaign === app.campaign.id) && h('span', {}, button(tr('Ouvrir cette campagne'), () => app.openParty(ann.campaign), { iconName: 'cloud-fog' }))];
  }
  const title = ann.sight ? tr('Pion du groupe') : ann.kind === 'token' ? tr('Pion') : tr('Note');
  const author = ann.author && h('p', { class: 'hint' }, tr('Ajouté par {name}', { name: ann.author }));
  if (!app.canEdit('annotation', ann)) {
    const rights = app.role === 'player' ? playerRights(ann) : 'all';
    return [title, paragraph(ann.text), author, rights !== 'all' && h('p', { class: 'hint' }, rights === 'move' ? tr('Ce pion est au MJ : vous pouvez seulement le déplacer.') : tr('Cette note est au MJ : vous pouvez seulement la lire.'))];
  }
  const edit = (patch) => app.putAnnotation(current(app, 'annotation', ann), patch);
  return [title,
    ann.toward !== undefined && h('p', { class: 'state' }, icon('waypoints', 18), tr('À mi-chemin entre deux cases : la vision part de la case marquée d’une croix rouge.')),
    ann.sight && walked(app, ann),
    ann.kind === 'token'
      ? field(tr('Nom'), text('input', ann.text, (v) => edit({ text: v }), { maxLength: 60 }))
      : field(tr('Texte'), text('textarea', ann.text, (v) => edit({ text: v }), { maxLength: MAX_TEXT, rows: 4 })),
    !ann.sight && segmented(tr('Type'), KINDS, ann.kind, (kind) => edit({ kind })),
    colorPicker(ann.color, (color) => edit({ color })),
    ann.sight && app.role === 'gm' && app.guestMove?.id === ann.id && h('div', { class: 'field' }, h('p', { class: 'hint' }, tr('Déplacé par {name}', { name: app.guestMove.by })),
      h('span', {}, button(tr('Ramener le pion'), () => app.bringBack(), { iconName: 'undo-2' }))),
    ann.sight && app.role === 'gm' && app.mode === 'campaign' && pawnSettings(app, ann, edit),
    app.role === 'player' && ann.sight && h('p', { class: 'hint' }, tr('Pion du groupe : vous pouvez le déplacer, le MJ décide de ce que vous découvrez.')),
    app.role === 'player' && ann.sight && midwayToggle(app, tr('Réglage personnel : glissez le pion près d’un bord pour l’arrêter sur la frontière. Le groupe se trouve alors dans la case marquée d’une croix rouge, la plus proche de son départ.')),
    app.role === 'gm' && app.mode === 'campaign' && toggle(tr('Réservée au MJ'), Boolean(ann.gmOnly), (gmOnly) => edit({ gmOnly }), tr('Les joueurs ne la reçoivent pas.')),
    app.mode === 'world' && h('p', { class: 'hint' }, tr('Annotation du monde : visible par toi seul, dans tous les groupes.')),
    author, app.canRemove(ann) && remove(app, 'annotation', ann)];
}

function pawnSettings(app, ann, edit) {
  const range = (label, key, min, name, hint, { max = MAX_SIGHT, usual = 0 } = {}) => {
    const value = h('output', {}, name(ann[key] ?? usual));
    const input = h('input', { type: 'range', min, max, value: ann[key] ?? usual,
      oninput: (e) => { const n = Number(e.target.value); value.textContent = name(n); edit({ [key]: n || undefined }); } });
    return h('div', { class: 'range' }, field(label, input), value, h('p', { class: 'hint' }, hint));
  };
  const cells = (n) => plural(n, '{n} case', '{n} cases');
  return h('div', { class: 'pawn' },
    h('p', { class: 'hint' }, tr('Glisse-le en Vue du groupe pour le faire voyager, en Vue MJ pour le téléporter.')),
    range(tr('Portée d’exploration'), 'sight', 1, cells, tr('Tout est révélé : terrain et lieux. Les personnages ne se voient qu’à cette portée.')),
    range(tr('Portée de terrain'), 'glimpse', 0, (n) => (n ? plural(n, '{n} case de plus', '{n} cases de plus') : tr('Aucune')), tr('Au-delà, le groupe distingue le terrain, sans les lieux.')),
    toggle(tr('Toujours lever la brume'), Boolean(ann.autoReveal), (autoReveal) => edit({ autoReveal }), tr('Le groupe part aussi sans te demander, même si un joueur le déplace.')),
    range(tr('Trajet animé'), 'walkFrom', WALK_FROM, (n) => plural(n, 'À partir de {n} case', 'À partir de {n} cases'), tr('En dessous, le pion arrive aussitôt, chez les joueurs aussi.'), { max: MAX_WALK_FROM, usual: WALK_FROM }),
    midwayToggle(app, tr('Réglage personnel : glisse le pion près d’un bord pour l’arrêter sur la frontière. Le groupe se trouve alors dans la case marquée d’une croix rouge, la plus proche de son départ.')));
}
/** Everyone sees it; only the GM starts it again. */
const walked = (app, { walked: n = 0, trail, past }) => h('div', { class: 'walked' }, h('p', { class: 'state' }, icon('flag', 18), plural(n, '{n} case parcourue', '{n} cases parcourues')),
  (n > 0 || trail || past) && app.role === 'gm' && app.mode === 'campaign' && button(tr('Nouveau voyage'), () => app.newVoyage(), { kind: 'quiet', title: tr('Efface le tracé de la carte et remet le total à zéro') }));

/** Not a setting of the token: it only changes what this person's own gestures do. */
const midwayToggle = (app, hint) => toggle(tr('Arrêt entre deux cases'), app.midway, (on) => app.setMidway(on), hint);

/** Up-to-date version of the item: the panel may predate the last keystroke. */
const current = (app, kind, item) => app.findItem({ kind, id: item.id }) ?? item;
