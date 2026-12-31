/** Banner of the Hexes zoom: the continent and country at the centre of the screen, whose large names are not written at this scale. */
import { worldToHex } from '../core/hex.js';
import { poiType } from '../core/poi-types.js';
import { fill, h, icon } from './dom.js';
import { tr } from '../core/i18n.js';

const NOWHERE = { sea: tr('En mer'), unknown: tr('Terre inconnue') };

/** Returns the function to call on every frame. */
export function mountPlaceBanner(renderer, root) {
  const { camera } = renderer;
  let shown = null;
  return () => {
    const place = renderer.stats.level === 0 ? renderer.scene?.placeAt(...worldToHex(camera.x, camera.y)) : null;
    const names = place ? place.names.map((poi) => poi.name || poiType(poi.type).name) : [];
    const key = place && JSON.stringify([names, place.where]);
    if (key === shown) return;
    shown = key;
    root.hidden = !place;
    if (!place) return;
    fill(root, icon('globe', 18), names.length
      ? names.flatMap((name, i) => [i > 0 && h('span', { class: 'then', 'aria-hidden': 'true' }, '›'), h(i === names.length - 1 ? 'strong' : 'span', {}, name)])
      : h('em', {}, NOWHERE[place.where]));
  };
}
