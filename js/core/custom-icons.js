/**
 * Icons imported by the GM, stored in the world file: { id: { id, name, src } }.
 * `src` is a small image made by the site itself (storage/icon-file.js), never the original file.
 * A token refers to it with `poi.icon`; without it, the token keeps the icon of its type.
 */
import { randomId } from './ids.js';

/** Sizes tried in turn, until the image is light enough. The first one suits the card shown on hover, on a dense screen. */
export const ICON_SIZES = [256, 176, 96];
export const MAX_ICONS = 100;
const MAX_SRC = 64000; // never raise it: an older page would erase the heavier icons of a world it opens

/** Only bitmap images are accepted: no outside address, no SVG. */
export const isIconSrc = (src) => typeof src === 'string' && src.length <= MAX_SRC && /^data:image\/(png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(src);

export const createIcons = (images) => images.map(({ name, src }) => ({ id: randomId(), name, src }));
export const putIcons = (icons) => icons.map((icon) => ({ path: ['icons', icon.id], value: icon }));
/** Removes an icon from the world; the tokens that used it go back to the icon of their type. */
export const removeIcon = (world, id) => [
  { path: ['icons', id], value: undefined },
  ...Object.values(world.pois).filter((p) => p.icon === id).map(({ icon, ...poi }) => ({ path: ['pois', poi.id], value: poi })),
];
