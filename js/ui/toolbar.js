/** Rail d'outils et options de l'outil actif. */
import { ANNOTATION_COLORS } from '../core/annotations.js';
import { FOG } from '../core/campaign.js';
import { CHARACTERS, LABELS, PLACES } from '../core/poi-types.js';
import { SEA, TERRAINS } from '../core/terrain.js';
import { TOOLS, TOOLSETS } from '../app/tools.js';
import { h, icon, segmented, toggle } from './dom.js';

const SIZES = [{ id: 0, name: '1 case' }, { id: 1, name: '7' }, { id: 2, name: '19' }];

export function mountToolbar(app, rail, panel) {
  const render = () => {
    const { tool } = app.ui;
    rail.replaceChildren(...TOOLSETS[app.toolset].map((id) => {
      const t = TOOLS[id];
      return h('button', { type: 'button', class: 'tool', 'aria-pressed': String(id === tool), title: `${t.name} (${t.key})`, onclick: () => app.setTool(id) },
        icon(t.icon, 22), h('span', {}, t.name));
    }));
    const options = OPTIONS[tool]?.(app) ?? [];
    panel.hidden = tool === 'select'; // tous les autres outils affichent au moins leur mode d'emploi
    const help = (app.role === 'player' && TOOLS[tool].playerHelp) || TOOLS[tool].help;
    panel.replaceChildren(h('h2', {}, TOOLS[tool].name), ...options, h('p', { class: 'hint' }, help));
  };
  let atlas = app.campaign?.atlas;
  app.onChange((reason) => {
    const flipped = reason === 'data' && atlas !== app.campaign?.atlas; // annulation comprise
    atlas = app.campaign?.atlas;
    if (reason === 'ui' || reason === 'context' || flipped) render();
  });
  render();
}

const terrains = (app, resetLabel, list = TERRAINS) => h('div', { class: 'swatches' },
  list.map((t) => h('button', { type: 'button', class: 'swatch', 'aria-pressed': String(app.ui.terrain === t.code), onclick: () => app.setUi({ terrain: t.code }) },
    h('i', { style: { '--c': t.color } }), t.name)),
  h('button', { type: 'button', class: 'swatch', 'aria-pressed': String(app.ui.terrain === null), onclick: () => app.setUi({ terrain: null }) },
    h('i', { class: 'none' }, icon('eraser', 14)), resetLabel));

const typeGrid = (types, value, onpick) => h('div', { class: 'poi-grid' }, types.map((t) =>
  h('button', { type: 'button', 'aria-pressed': String(value === t.id), style: { '--c': t.tone }, onclick: () => onpick(t.id) }, icon(t.icon, 20), h('span', {}, t.name))));

export const colorPicker = (value, onpick) => h('div', { class: 'colors', role: 'group', 'aria-label': 'Couleur' },
  ANNOTATION_COLORS.map((c, i) => h('button', { type: 'button', style: { '--c': c }, 'aria-label': `Couleur ${i + 1}`, 'aria-pressed': String(c === value), onclick: () => onpick(c) })));

export const KINDS = [{ id: 'note', name: 'Note', iconName: 'sticky-note' }, { id: 'token', name: 'Pion', iconName: 'user' }];

const OPTIONS = {
  biome: (app) => [terrains(app, 'Effacer', TERRAINS.filter((t) => t.code !== SEA))],
  cell: (app) => [segmented('Taille du pinceau', SIZES, app.ui.size, (size) => app.setUi({ size })), terrains(app, 'Terrain du biome')],
  poi: (app) => [typeGrid(PLACES, app.ui.poiType, (poiType) => app.setUi({ poiType }))],
  character: (app) => [typeGrid(CHARACTERS, app.ui.characterType, (characterType) => app.setUi({ characterType }))],
  label: (app) => [segmented('Nom de', LABELS, app.ui.labelType, (labelType) => app.setUi({ labelType }), 'plain')],
  fog: (app) => [
    segmented('Action', [
      { id: FOG.EXPLORED, name: 'Tout révéler', iconName: 'eye' },
      { id: FOG.GLIMPSED, name: 'Terrain seul', iconName: 'cloud-fog' },
      { id: FOG.UNKNOWN, name: 'Cacher', iconName: 'eye-off' },
    ], app.ui.fogState, (fogState) => app.setUi({ fogState }), 'stack'),
    segmented('Taille du pinceau', [...SIZES, { id: 'biome', name: 'Biome' }], app.ui.fogSize, (fogSize) => app.setUi({ fogSize })),
    toggle('Carte des continents', app.campaign.atlas, (on) => app.shareAtlas(on), 'En dézoomant, le groupe voit la silhouette des terres et leurs noms.'),
  ],
  annotation: (app) => [
    segmented('Type', KINDS, app.ui.annotationKind, (annotationKind) => app.setUi({ annotationKind })),
    colorPicker(app.ui.color, (color) => app.setUi({ color })),
  ],
};
