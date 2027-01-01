/** Party tokens that are off screen: a bubble on the edge, in their direction. A click goes there. Returns the function to call on every frame. */
import { itemPoint } from '../core/campaign.js';
import { h, icon } from './dom.js';
import { tr } from '../core/i18n.js';

const SPACING = 52;

export function mountBeacons(renderer, root) {
  const { camera } = renderer;
  const stage = root.parentElement;
  const shown = new Map(); // id → element

  const create = (id) => {
    const el = h('button', { type: 'button', class: 'beacon', onclick: () => renderer.goToPawn(renderer.pawns().find((p) => p.id === id)) }, icon('users', 22), h('span', { class: 'name' }));
    root.append(el);
    shown.set(id, el);
    return el;
  };

  /** The part of the map that nothing covers: panels are on the sides, or at the bottom of a narrow screen. */
  function clearArea(named) {
    const side = named ? 66 : 36, under = named ? 28 : 0; // the name is written below
    const { width: w, height } = camera, box = { x0: side, y0: 84, x1: w - side, y1: height - 98 - under };
    for (const el of stage.querySelectorAll(':scope > .panel:not([hidden]), :scope > .reveal:not([hidden])')) {
      const { offsetLeft: x, offsetTop: y, offsetWidth: ew } = el;
      if (ew > w * 0.6 || el.classList.contains('reveal')) box.y1 = Math.min(box.y1, y - 38 - under);
      else if (x < w / 2) box.x0 = Math.max(box.x0, x + ew + side);
      else box.x1 = Math.min(box.x1, x - side);
    }
    return box.x1 > box.x0 && box.y1 > box.y0 ? box : { x0: w / 2, x1: w / 2, y0: height / 2, y1: height / 2 };
  }

  return () => {
    const pawns = renderer.pawns();
    const away = pawns.map((pawn) => ({ pawn, at: camera.toScreen(...itemPoint(pawn)) }))
      .filter(({ at: [x, y] }) => x < 0 || y < 0 || x > camera.width || y > camera.height);
    for (const [id, el] of shown) if (!away.some(({ pawn }) => pawn.id === id)) { el.remove(); shown.delete(id); }
    if (!away.length) return;

    const named = pawns.length > 1; // several parties on the world: say which is which
    const box = clearArea(named), cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2, placed = [];
    for (const { pawn, at: [x, y] } of away) {
      const el = shown.get(pawn.id) ?? create(pawn.id), dx = x - cx, dy = y - cy;
      const t = Math.min(dx ? ((dx > 0 ? box.x1 : box.x0) - cx) / dx : Infinity, dy ? ((dy > 0 ? box.y1 : box.y0) - cy) / dy : Infinity, 1);
      const px = cx + dx * t, step = cy + dy * t > cy ? -SPACING : SPACING;
      let py = cy + dy * t;
      while (placed.some(([ox, oy]) => Math.abs(ox - px) < (named ? 120 : SPACING) && Math.abs(oy - py) < SPACING)) py += step * (named ? 1.4 : 1);
      placed.push([px, py]);
      const name = pawn.text || tr('Le groupe'), label = tr('Aller à {name}', { name });
      if (el.title !== label) { el.title = label; el.setAttribute('aria-label', label); }
      const text = el.querySelector('.name'), wanted = named ? name : '';
      if (text.textContent !== wanted) text.textContent = wanted;
      el.style.setProperty('--c', pawn.color);
      el.style.setProperty('--turn', `${Math.atan2(y - py, x - px)}rad`);
      el.style.transform = `translate(${Math.round(px)}px, ${Math.round(py)}px)`;
    }
  };
}
