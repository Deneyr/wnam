/** Encart du zoom Cases : le continent et le pays au centre de l'écran, dont les grands noms ne sont pas écrits à cette échelle. */
import { worldToHex } from '../core/hex.js';
import { poiType } from '../core/poi-types.js';
import { fill, h, icon } from './dom.js';

const NOWHERE = { sea: 'En mer', unknown: 'Terre inconnue' };

/** Renvoie la fonction à appeler à chaque image. */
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
