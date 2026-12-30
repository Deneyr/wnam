import { ICONS } from './icons.js';

const cache = new Map();
/** Convertit une icône SVG (grille 24 × 24) en Path2D pour le canvas. */
export function iconPath(name) {
  if (cache.has(name)) return cache.get(name);
  const path = new Path2D();
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${ICONS[name] ?? ''}</svg>`, 'image/svg+xml');
  for (const el of doc.documentElement.children) {
    const n = (attr) => Number(el.getAttribute(attr) ?? 0);
    if (el.tagName === 'path') path.addPath(new Path2D(el.getAttribute('d')));
    else if (el.tagName === 'circle') { path.moveTo(n('cx') + n('r'), n('cy')); path.arc(n('cx'), n('cy'), n('r'), 0, 7); }
    else if (el.tagName === 'rect') path.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx'));
  }
  cache.set(name, path);
  return path;
}
