/** Tool rail and options of the active tool. */
import { ANNOTATION_COLORS } from '../core/annotations.js';
import { FOG } from '../core/campaign.js';
import { CHARACTERS, LABELS, PLACES } from '../core/poi-types.js';
import { SEA, TERRAINS } from '../core/terrain.js';
import { listTerritories, territoryTones } from '../core/territories.js';
import { TOOLS, TOOLSETS } from '../app/tools.js';
import { button, h, icon, segmented, toggle } from './dom.js';
import { tr } from '../core/i18n.js';

const SIZES = [{ id: 0, name: tr('1 case') }, { id: 1, name: '7' }, { id: 2, name: '19' }];

export function mountToolbar(app, rail, panel) {
  const render = () => {
    const { tool } = app.ui;
    rail.replaceChildren(...TOOLSETS[app.toolset].map((id) => {
      const t = TOOLS[id];
      return h('button', { type: 'button', class: 'tool', 'aria-pressed': String(id === tool), title: `${t.name} (${t.key})`, onclick: () => app.setTool(id) },
        icon(t.icon, 22), h('span', {}, t.name));
    }));
    const options = OPTIONS[tool]?.(app) ?? [];
    panel.hidden = tool === 'select'; // every other tool shows at least its instructions
    const help = (app.role === 'player' && TOOLS[tool].playerHelp) || TOOLS[tool].help;
    panel.replaceChildren(h('h2', {}, TOOLS[tool].name), ...options, h('p', { class: 'hint' }, help));
  };
  /** What the options show of a document, and which may therefore change without them, undo included. */
  const content = () => (app.ui.tool === 'territory' ? listTerritories(app.world).map(({ poi, depth }) => [poi.id, poi.name, depth]).join() : app.campaign?.atlas);
  let last = content();
  app.onChange((reason) => {
    const now = content(), flipped = reason === 'data' && last !== now;
    last = now;
    if (reason === 'ui' || reason === 'context' || flipped) render();
  });
  render();
}

const terrains = (app, resetLabel, list = TERRAINS) => h('div', { class: 'swatches' },
  list.map((t) => h('button', { type: 'button', class: 'swatch', title: t.about, 'aria-pressed': String(app.ui.terrain === t.code), onclick: () => app.setUi({ terrain: t.code }) },
    h('i', { style: { '--c': t.color } }), t.name)),
  h('button', { type: 'button', class: 'swatch', 'aria-pressed': String(app.ui.terrain === null), onclick: () => app.setUi({ terrain: null }) },
    h('i', { class: 'none' }, icon('eraser', 14)), resetLabel));

const typeGrid = (types, value, onpick) => h('div', { class: 'poi-grid' }, types.map((t) =>
  h('button', { type: 'button', 'aria-pressed': String(value === t.id), style: { '--c': t.tone }, onclick: () => onpick(t.id) }, icon(t.icon, 20), h('span', {}, t.name))));

export const colorPicker = (value, onpick) => h('div', { class: 'colors', role: 'group', 'aria-label': tr('Couleur') },
  ANNOTATION_COLORS.map((c, i) => h('button', { type: 'button', style: { '--c': c }, 'aria-label': tr('Couleur {n}', { n: i + 1 }), 'aria-pressed': String(c === value), onclick: () => onpick(c) })));

export const KINDS = [{ id: 'note', name: tr('Note'), iconName: 'sticky-note' }, { id: 'token', name: tr('Pion'), iconName: 'user' }];

function territories(app) {
  const list = listTerritories(app.world);
  if (!list.length) {
    return [h('p', {}, tr('Ce monde n’a encore ni continent ni pays. Écris d’abord leurs noms sur la carte.')),
      h('div', {}, button(tr('Écrire un nom'), () => app.setTool('label'), { iconName: 'type' }))];
  }
  const tones = territoryTones(app.world);
  const row = (id, depth, mark, name) => h('button', { type: 'button', class: 'swatch', 'data-depth': depth, 'aria-pressed': String(app.territory === id), onclick: () => app.setUi({ territory: id }) }, mark, name);
  return [h('div', { class: 'swatches single' },
    list.map(({ poi, depth }) => row(poi.id, depth, h('i', { style: { '--c': tones.get(poi.id) } }), poi.name || (poi.type === 'country' ? tr('Pays sans nom') : tr('Continent sans nom')))),
    row(null, 0, h('i', { class: 'none' }, icon('eraser', 14)), tr('Aucun territoire')))];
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
    toggle(tr('Carte des continents'), app.campaign.atlas, (on) => app.shareAtlas(on), tr('En dézoomant, le groupe voit la silhouette des terres et leurs noms.')),
  ],
  annotation: (app) => [
    segmented(tr('Type'), KINDS, app.ui.annotationKind, (annotationKind) => app.setUi({ annotationKind })),
    colorPicker(app.ui.color, (color) => app.setUi({ color })),
  ],
};
