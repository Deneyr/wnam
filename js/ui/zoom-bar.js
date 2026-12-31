/** Zoom level: three clickable steps and the number of objects actually drawn. */
import { LEVELS, levelScales } from '../render/lod.js';
import { button, h, iconButton, toggle } from './dom.js';
import { currentLanguage, tr } from '../core/i18n.js';

/** Returns the function to call on every frame. */

export function mountZoomBar(renderer, root) {
  const { camera } = renderer;
  const zoom = (factor) => { camera.flyTo({ s: camera.s * factor }, 220); renderer.invalidate(); };
  const steps = LEVELS.map((level, i) => h('button', { type: 'button', onclick: () => { camera.flyTo({ s: levelScales(renderer.scene?.overview())[i] }); renderer.invalidate(); } }, level.name));
  const count = h('output', { class: 'count', title: tr('Objets dessinés à cet instant. Ce nombre dépend de l’écran, pas de la taille du monde.') });
  const pawn = iconButton('users', tr('Aller au pion du groupe'), () => renderer.goToPawn());
  root.append(iconButton('minus', tr('Dézoomer'), () => zoom(1 / 1.5), { 'data-action': 'zoom' }), h('div', { class: 'steps', role: 'group', 'aria-label': tr('Niveau de détail') }, steps),
    iconButton('plus', tr('Zoomer'), () => zoom(1.5), { 'data-action': 'zoom' }), iconButton('maximize', tr('Tout voir'), () => renderer.fit()), pawn, count);
  let last = '';
  return () => {
    pawn.hidden = !renderer.findPawn();
    const { level, count: n, unit } = renderer.stats;
    const text = `${n.toLocaleString(currentLanguage())} ${unit}`;
    if (last === text + level) return;
    last = text + level;
    count.textContent = text;
    steps.forEach((b, i) => b.setAttribute('aria-pressed', String(i === level)));
  };
}

/** How the continents look, and from which zoom: settings of the world, hence in World mode only. Returns the function to call on every frame. */
export function mountZoomSetting(app, root) {
  const here = button(tr('Passer aux continents à partir d’ici'), () => app.setOverview(true), { kind: 'primary' });
  const usual = button(tr('Par défaut'), () => app.setOverview(false));
  const state = h('p', { class: 'hint', role: 'status' });
  const parchment = toggle(tr('Carte parchemin'), false, (on) => app.setParchment(on), tr('Côtes à l’encre et relief, comme une vieille carte. Les joueurs voient la même.'));
  const panel = h('section', { class: 'zoom-setting', id: 'zoom-setting', 'aria-label': tr('Vue Continents'), hidden: true },
    parchment, h('h3', {}, tr('Passage aux continents')),
    h('p', {}, tr('Pour une petite carte, qui serait minuscule à ce zoom. Dézoome jusqu’à la taille voulue, puis valide. Les joueurs auront le même réglage.')),
    state, h('footer', {}, usual, here));
  const open = (on) => { panel.hidden = !on; opener.setAttribute('aria-expanded', String(on)); update(); };
  const opener = iconButton('settings-2', tr('Régler la vue Continents'), () => open(panel.hidden), { 'aria-expanded': 'false', 'aria-controls': 'zoom-setting' });
  root.querySelector('.steps').after(opener);
  root.append(panel);
  // Escape closes it without also changing the tool on the map.
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { e.stopPropagation(); open(false); opener.focus(); } });
  function update() {
    opener.hidden = app.mode !== 'world';
    if (opener.hidden && !panel.hidden) open(false);
    if (panel.hidden) return;
    parchment.querySelector('input').checked = Boolean(app.world.parchment);
    const fit = app.overviewFit, custom = Boolean(app.world.overview);
    here.disabled = fit !== 0;
    usual.disabled = !custom;
    const text = fit > 0 ? tr('Trop près : dézoome encore un peu.') : fit < 0 ? tr('Trop loin : zoome un peu.')
      : custom ? tr('Ce monde a son propre réglage.') : tr('Ce monde suit le réglage par défaut.');
    if (state.textContent !== text) state.textContent = text;
  }
  return update;
}
