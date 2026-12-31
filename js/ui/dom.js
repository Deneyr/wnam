import { ICONS } from '../render/icons.js';

/** h('button', { class: 'x', onclick: fn }, 'texte', enfant…). Le texte n'est jamais interprété comme du HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key in el && !key.startsWith('aria') && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** Remplace le contenu d'un élément en ignorant les enfants vides (null, false). */
export const fill = (el, ...children) => el.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));

export function icon(name, size = 20) {
  const span = h('span', { class: 'icon', 'aria-hidden': 'true' });
  // Contenu constant, issu de render/icons.js.
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ''}</svg>`;
  return span;
}

/** Icône d'un pion : celle importée par le MJ, sinon celle de son type. */
export const poiIcon = (scene, poi, typeIcon, size = 20) => {
  const src = poi.icon && scene.iconSrc(poi.icon);
  return src ? h('img', { class: 'custom-icon', src, alt: '', width: size, height: size }) : icon(typeIcon, size);
};

export const button = (label, onclick, { iconName, kind = '', ...props } = {}) =>
  h('button', { type: 'button', class: `btn ${kind}`, onclick, ...props }, iconName && icon(iconName, 18), label);

export const iconButton = (iconName, label, onclick, props = {}) =>
  h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onclick, ...props }, icon(iconName));

/** Choix unique, sous forme de segments. options : [{ id, name, iconName? }] */
export function segmented(label, options, value, onchange, cls = '') {
  return h('div', { class: `segmented ${cls}`, role: 'group', 'aria-label': label }, options.map((o) =>
    h('button', { type: 'button', 'aria-pressed': String(o.id === value), title: o.title, onclick: () => onchange(o.id) },
      o.iconName ? icon(o.iconName, 17) : '', o.name)));
}

let fieldId = 0;
export function field(label, control, hint) {
  control.id ||= `champ-${++fieldId}`;
  return h('div', { class: 'field' }, h('label', { htmlFor: control.id }, label), control, hint && h('p', { class: 'hint' }, hint));
}

export const toggle = (label, checked, onchange, hint) => h('label', { class: 'toggle' },
  h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }),
  h('span', {}, label, hint && h('small', {}, hint)));
