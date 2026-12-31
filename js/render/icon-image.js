import { isIconSrc } from '../core/custom-icons.js';

const cache = new Map();
/** Image of an imported icon, or null until it is decoded; onReady is then called once it is ready. */
export function iconImage(src, onReady) {
  if (!isIconSrc(src)) return null; // on a player's side, the source comes from the network
  let image = cache.get(src);
  if (!image) {
    image = new Image();
    image.onload = onReady;
    image.src = src;
    cache.set(src, image);
  }
  return image.complete && image.naturalWidth ? image : null;
}
