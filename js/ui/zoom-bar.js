/** Niveau de zoom : trois paliers cliquables et le nombre d'objets réellement dessinés. */
import { LEVELS } from '../render/lod.js';
import { h, iconButton } from './dom.js';

/** Renvoie la fonction à appeler à chaque image. */

export function mountZoomBar(renderer, root) {
  const { camera } = renderer;
  const zoom = (factor) => { camera.flyTo({ s: camera.s * factor }, 220); renderer.invalidate(); };
  const steps = LEVELS.map((level) => h('button', { type: 'button', onclick: () => { camera.flyTo({ s: level.scale }); renderer.invalidate(); } }, level.name));
  const count = h('output', { class: 'count', title: 'Objets dessinés à cet instant. Ce nombre dépend de l’écran, pas de la taille du monde.' });
  const pawn = iconButton('users', 'Aller au pion du groupe', () => renderer.goToPawn());
  root.append(iconButton('minus', 'Dézoomer', () => zoom(1 / 1.5)), h('div', { class: 'steps', role: 'group', 'aria-label': 'Niveau de détail' }, steps),
    iconButton('plus', 'Zoomer', () => zoom(1.5)), iconButton('maximize', 'Tout voir', () => renderer.fit()), pawn, count);
  let last = '';
  return () => {
    pawn.hidden = !renderer.findPawn();
    const { level, count: n, unit } = renderer.stats;
    const text = `${n.toLocaleString('fr-FR')} ${unit}`;
    if (last === text + level) return;
    last = text + level;
    count.textContent = text;
    steps.forEach((b, i) => b.setAttribute('aria-pressed', String(i === level)));
  };
}
