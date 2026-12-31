/** Zoom level: three clickable steps and the number of objects actually drawn. */
import { LEVELS } from '../render/lod.js';
import { h, iconButton } from './dom.js';
import { currentLanguage, tr } from '../core/i18n.js';

/** Returns the function to call on every frame. */

export function mountZoomBar(renderer, root) {
  const { camera } = renderer;
  const zoom = (factor) => { camera.flyTo({ s: camera.s * factor }, 220); renderer.invalidate(); };
  const steps = LEVELS.map((level) => h('button', { type: 'button', onclick: () => { camera.flyTo({ s: level.scale }); renderer.invalidate(); } }, level.name));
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
