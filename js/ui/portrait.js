/** Large picture of a token, in the shape it has on the map. */
import { poiType } from '../core/poi-types.js';
import { h, poiIcon } from './dom.js';

export function portrait(scene, poi) {
  const type = poiType(poi.type);
  return h('div', { class: `portrait ${type.mobile ? 'character' : 'site'}`, style: { '--c': type.tone } }, h('div', {}, poiIcon(scene, poi, type.icon, poi.icon ? 112 : 52)));
}
