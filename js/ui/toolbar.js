/** Tool rail and options of the active tool. */
import { ANNOTATION_COLORS } from '../core/annotations.js';
import { FOG, hasLand } from '../core/campaign.js';
import { CHARACTERS, LABELS, PLACES } from '../core/poi-types.js';
import { SEA, TERRAINS } from '../core/terrain.js';
import { listTerritories, territoryTones } from '../core/territories.js';
import { keyLabel, onShortcuts } from '../app/shortcuts.js';
import { TOOLS, TOOLSETS } from '../app/tools.js';
import { button, h, icon, segmented, toggle } from './dom.js';
import { plural, tr } from '../core/i18n.js';

const SIZES = [{ id: 0, name: tr('1 case') }, { id: 1, name: '7' }, { id: 2, name: '19' }];

export function mountToolbar(app, rail, panel) {
  const render = () => {
    const { tool } = app.ui;
    rail.replaceChildren(...TOOLSETS[app.toolset].map((id) => {
      const t = TOOLS[id];
      return h('button', { type: 'button', class: 'tool', 'aria-pressed': String(id === tool), title: `${t.name} (${keyLabel(`tool:${id}`)})`, onclick: () => app.setTool(id) },
        icon(t.icon, 22), h('span', {}, t.name));
    }));
    const options = OPTIONS[tool]?.(app) ?? [];
    panel.hidden = tool === 'select'; // every other tool shows at least its instructions
    const help = (app.role === 'player' && TOOLS[tool].playerHelp) || TOOLS[tool].help;
    const scrolled = panel.querySelector('.zone-list')?.scrollTop;
    panel.replaceChildren(h('h2', {}, TOOLS[tool].name), ...options, h('p', { class: 'hint' }, help));
    const list = panel.querySelector('.zone-list');
    if (list && scrolled) list.scrollTop = scrolled; // choosing a territory must not send the list back to the top
  };
  /** What the options show of a document, and which may therefore change without them, undo included. */
  const names = () => Object.values(listTerritories(app.world)).map((l) => l.map((p) => [p.id, p.name]));
  const content = () => (app.ui.tool === 'territory' ? JSON.stringify(names()) : app.ui.tool === 'fog' ? JSON.stringify([app.campaign?.atlas, app.campaign?.frontiers, app.campaign?.relief, app.world.parchment, names()]) : '');
  let last = content();
  app.onChange((reason) => {
    const now = content(), flipped = reason === 'data' && last !== now;
    last = now;
    if (reason === 'ui' || reason === 'context' || flipped) render();
  });
  onShortcuts(render);
  render();
}

const terrains = (app, resetLabel, list = TERRAINS) => h('div', { class: 'swatches' },
  list.map((t) => h('button', { type: 'button', class: 'swatch', title: t.about, 'aria-pressed': String(app.ui.terrain === t.code), onclick: () => app.setUi({ terrain: t.code }) },
    h('i', { style: { '--c': t.color } }), t.name)),
  h('button', { type: 'button', class: 'swatch', 'aria-pressed': String(app.ui.terrain === null), onclick: () => app.setUi({ terrain: null }) },
    h('i', { class: 'none' }, icon('eraser', 14)), resetLabel));

const typeGrid = (types, value, onpick) => h('div', { class: 'poi-grid' }, types.map((t) =>
  h('button', { type: 'button', 'aria-pressed': String(value === t.id), style: { '--c': t.tone }, onclick: () => onpick(t.id) }, icon(t.icon, 20), h('span', {}, t.name))));

/** taken: colours that cannot be chosen. */
export const colorPicker = (value, onpick, { colors = ANNOTATION_COLORS, taken = [] } = {}) => h('div', { class: 'colors', role: 'group', 'aria-label': tr('Couleur') },
  colors.map((c, i) => {
    const label = tr('Couleur {n}', { n: i + 1 }), held = taken.includes(c) && c !== value;
    return h('button', { type: 'button', style: { '--c': c }, 'aria-label': held ? tr('Couleur {n}, déjà prise', { n: i + 1 }) : label, title: held && tr('Déjà prise'), disabled: held, 'aria-pressed': String(c === value), onclick: () => onpick(c) });
  }));

export const KINDS = [{ id: 'note', name: tr('Note'), iconName: 'sticky-note' }, { id: 'token', name: tr('Pion'), iconName: 'user' }];

function territories(app) {
  const { continents, countries } = listTerritories(app.world);
  if (!continents.length && !countries.length) {
    return [h('p', {}, tr('Ce monde n’a encore ni continent ni pays. Écris d’abord leurs noms sur la carte.')),
      h('div', {}, button(tr('Écrire un nom'), () => app.setTool('label'), { iconName: 'type' }))];
  }
  const tones = territoryTones(app.world);
  const chosen = app.territory;
  const row = (layer, id, mark, name) => h('button', { type: 'button', class: 'swatch', 'aria-pressed': String(chosen.layer === layer && chosen.id === id), onclick: () => app.setUi({ territory: { layer, id } }) }, mark, name);
  const group = (layer, list, title, unnamed, eraser) => list.length > 0 && h('div', { class: 'swatches single', role: 'group', 'aria-label': title }, h('h3', {}, title),
    list.map((poi) => row(layer, poi.id, h('i', { style: { '--c': tones.get(poi.id) } }), poi.name || unnamed)),
    row(layer, null, h('i', { class: 'none' }, icon('eraser', 14)), eraser));
  const { territoryMode: mode, territorySize } = app.ui, { count } = app.stray;
  return [
    segmented(tr('Façon de peindre'), [{ id: 'fill', name: tr('Remplir'), iconName: 'paint-bucket' }, { id: 'brush', name: tr('Pinceau'), iconName: 'brush' }], mode, (territoryMode) => app.setUi({ territoryMode })),
    mode === 'brush' && segmented(tr('Taille du pinceau'), [...SIZES, { id: 'biome', name: tr('Biome') }], territorySize, (size) => app.setUi({ territorySize: size })),
    h('div', { class: 'zone-list' },
      group('continents', continents, tr('Continents'), tr('Continent sans nom'), tr('Retirer du continent')),
      group('countries', countries, tr('Pays'), tr('Pays sans nom'), tr('Retirer du pays'))),
    continents.length > 0 && count > 0 && h('p', { class: 'stray' }, plural(count, '{n} case de terre sans continent', '{n} cases de terre sans continent'), button(tr('Voir'), () => app.goToStray(), { kind: 'quiet' })),
  ].filter(Boolean);
}

/** Which continents this party has the map of. */
function atlas(app) {
  const { continents, countries } = listTerritories(app.world);
  return h('div', { class: 'atlas', role: 'group', 'aria-label': tr('Carte des continents') }, h('h3', {}, tr('Carte des continents')),
    toggle(tr('Toutes les terres'), app.campaign.atlas === 'all', (on) => app.shareAtlas(on), tr('En dézoomant, le groupe voit leur silhouette et leurs noms. Sinon, coche celles qu’il connaît.')),
    continents.length > 0 && h('div', { class: 'zone-list' }, continents.map((poi) =>
      toggle(poi.name || tr('Continent sans nom'), hasLand(app.campaign, poi.id), (on) => app.shareLand(poi.id, on)))),
    countries.length > 0 && app.campaign.atlas.length > 0 && toggle(tr('Frontières des pays'), app.campaign.frontiers, (on) => app.shareFrontiers(on),
      tr('Sur les terres données, celles des pays dont le groupe connaît le nom. Sinon, il les découvre en explorant.')),
    app.world.parchment && app.campaign.atlas.length > 0 && toggle(tr('Relief partout'), app.campaign.relief, (on) => app.shareRelief(on),
      tr('Sur les terres données de la carte parchemin, montagnes et forêts même là où le groupe n’est pas allé. Sinon, elles apparaissent en explorant.')));
}

const OPTIONS = {
  territory: territories,
  biome: (app) => [terrains(app, tr('Effacer'), TERRAINS.filter((t) => t.code !== SEA))],
  cell: (app) => [segmented(tr('Taille du pinceau'), SIZES, app.ui.size, (size) => app.setUi({ size })), terrains(app, tr('Terrain du biome'))],
  poi: (app) => [typeGrid(PLACES, app.ui.poiType, (poiType) => app.setUi({ poiType }))],
  character: (app) => [typeGrid(CHARACTERS, app.ui.characterType, (characterType) => app.setUi({ characterType }))],
  label: (app) => [segmented(tr('Nom de'), LABELS, app.ui.labelType, (labelType) => app.setUi({ labelType }), 'plain')],
  fog: (app) => [
    segmented(tr('Action'), [
      { id: FOG.EXPLORED, name: tr('Tout révéler'), iconName: 'eye' },
      { id: FOG.GLIMPSED, name: tr('Terrain seul'), iconName: 'cloud-fog' },
      { id: FOG.UNKNOWN, name: tr('Cacher'), iconName: 'eye-off' },
    ], app.ui.fogState, (fogState) => app.setUi({ fogState }), 'stack'),
    segmented(tr('Taille du pinceau'), [...SIZES, { id: 'biome', name: tr('Biome') }], app.ui.fogSize, (fogSize) => app.setUi({ fogSize })),
    atlas(app),
  ],
  annotation: (app) => [
    segmented(tr('Type'), KINDS, app.ui.annotationKind, (annotationKind) => app.setUi({ annotationKind })),
    colorPicker(app.ui.color, (color) => app.setUi({ color })),
  ],
};
