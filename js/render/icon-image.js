import { isIconSrc } from '../core/custom-icons.js';

const cache = new Map();
/** Image d'une icône importée, ou null tant qu'elle n'est pas décodée ; onReady est alors appelé une fois prête. */
export function iconImage(src, onReady) {
  if (!isIconSrc(src)) return null; // chez un joueur, la source vient du réseau
  let image = cache.get(src);
  if (!image) {
    image = new Image();
    image.onload = onReady;
    image.src = src;
    cache.set(src, image);
  }
  return image.complete && image.naturalWidth ? image : null;
}
