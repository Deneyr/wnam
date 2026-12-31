/**
 * Icônes importées par le MJ, rangées dans le fichier monde : { id: { id, name, src } }.
 * `src` est une petite image fabriquée par le site lui-même (storage/icon-file.js), jamais le fichier d'origine.
 * Un pion la désigne par `poi.icon` ; sans elle, il garde l'icône de son type.
 */
import { randomId } from './ids.js';

export const ICON_SIZE = 96; // le plus grand pion fait 44 px, le double sur un écran dense
export const MAX_ICONS = 100;
const MAX_SRC = 64000;

/** Seules des images en points sont admises : ni adresse extérieure, ni SVG. */
export const isIconSrc = (src) => typeof src === 'string' && src.length <= MAX_SRC && /^data:image\/(png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(src);

export const createIcons = (images) => images.map(({ name, src }) => ({ id: randomId(), name, src }));
export const putIcons = (icons) => icons.map((icon) => ({ path: ['icons', icon.id], value: icon }));
/** Retire une icône du monde ; les pions qui la portaient reprennent celle de leur type. */
export const removeIcon = (world, id) => [
  { path: ['icons', id], value: undefined },
  ...Object.values(world.pois).filter((p) => p.icon === id).map(({ icon, ...poi }) => ({ path: ['pois', poi.id], value: poi })),
];
