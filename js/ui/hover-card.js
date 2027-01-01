/**
 * Card shown when the mouse rests on a token. It only reads the scene on display: a player's holds nothing their party ignores.
 * With a finger there is no hovering: the right-hand panel plays this part.
 */
import { isUnknown, poiType } from '../core/poi-types.js';
import { fill, h } from './dom.js';
import { portrait } from './portrait.js';
import { plural, tr } from '../core/i18n.js';

const DELAY = 380, NEXT = 90; // ms: before the first card, then from one token to the next
const MAX_NOTES = 2, MAX_NOTE = 110; // the whole of them is in the panel
const MAX_DESC = 260, MAX_OTHERS = 6;

const short = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const isPoi = (item) => 'type' in item;
const nameOf = (item) => (isPoi(item) ? item.name || poiType(item.type).name : item.sight ? item.text || tr('Pion du groupe') : short(item.text, 60) || (item.kind === 'token' ? tr('Pion') : tr('Note')));

export function mountHoverCard(app, surface) {
  const { renderer } = app, { camera } = renderer;
  // Hidden from screen readers: everything in it is in the right-hand panel, which the keyboard can reach.
  const card = h('div', { class: 'hover-card', 'aria-hidden': 'true', hidden: true });
  surface.after(card);
  let pointer = null, aimed = null, timer = 0, view = '';

  const hide = () => { clearTimeout(timer); aimed = null; card.hidden = true; };
  const hit = () => (pointer && app.ui.tool === 'select' ? renderer.hit(...pointer) : null);
  const aimOf = (found) => (found ? `${found.kind} ${found.id}` : null);
  const place = () => `${camera.x} ${camera.y} ${camera.s}`;

  /** Everything else in the same spot: the rest of the pile, or of the cell. */
  function others({ kind, item, pile }) {
    const here = (x) => x.q === item.q && x.r === item.r && !(isPoi(x) && poiType(x.type).label);
    const list = pile ?? (renderer.stats.level > 0 ? [] : app.itemsAt(item.q, item.r).map((x) => x.item).filter((x) => here(x) && x.id !== item.id));
    return kind === 'pile' ? [item, ...list] : list;
  }

  function content(found) {
    const { kind, item } = found, rest = others(found);
    const names = rest.slice(0, MAX_OTHERS).map(nameOf).join(', ') + (rest.length > MAX_OTHERS ? '…' : '');
    if (kind === 'pile') return [h('div', {}, h('strong', {}, tr('Au même endroit')), h('p', {}, names), h('p', { class: 'hint' }, app.canSpread(found) ? tr('Cliquer pour zoomer et les distinguer.') : tr('Cliquer pour tous les voir dans le panneau.')))];
    const also = rest.length > 0 && h('p', { class: 'hint also' }, tr('Aussi ici : {names}', { names }));
    if (kind === 'annotation') {
      if (!item.sight && !item.text && !also) return null;
      return [h('div', {}, h('strong', {}, item.kind === 'token' ? nameOf(item) : tr('Note')), item.sight && h('p', { class: 'kind' }, tr('Pion du groupe')),
        item.kind === 'note' && item.text && h('p', { class: 'prose' }, short(item.text, MAX_DESC)), !item.sight && item.author && h('p', { class: 'hint' }, tr('Ajouté par {name}', { name: item.author })), also)];
    }
    const type = poiType(item.type);
    if (type.label) return item.desc ? [h('div', {}, h('strong', {}, nameOf(item)), h('p', { class: 'kind' }, type.name), h('p', { class: 'prose' }, short(item.desc, MAX_DESC)))] : null;
    const notes = item.noted ? renderer.scene.notesOn(item.id) : [];
    return [portrait(renderer.scene, item), h('div', {}, h('strong', {}, nameOf(item)), item.name && h('p', { class: 'kind' }, type.name),
      isUnknown(item.type) && h('p', {}, tr('Votre groupe l’a repéré, sans savoir encore ce que c’est.')), item.desc && h('p', { class: 'prose' }, short(item.desc, MAX_DESC)),
      item.hidden && h('p', { class: 'hint' }, tr('Le groupe ne le voit pas.')),
      notes.slice(-MAX_NOTES).map((n) => h('p', { class: 'note', style: { '--c': n.color } }, short(n.text, MAX_NOTE), h('span', {}, ` — ${n.author}`))),
      notes.length > MAX_NOTES && h('p', { class: 'hint' }, plural(notes.length - MAX_NOTES, 'et {n} autre note', 'et {n} autres notes')), also)];
  }

  function show() {
    const found = hit(), inside = found && aimOf(found) === aimed && !(app.selection?.id === found.id && found.kind !== 'pile') && content(found);
    if (!inside) { card.hidden = true; return; }
    fill(card, ...inside);
    card.hidden = false;
    view = place();
    const { offsetWidth: w, offsetHeight: ch } = card, gap = found.r + 14;
    const right = found.x + gap + w < camera.width - 8, left = found.x - gap - w > 8;
    const x = right ? found.x + gap : left ? found.x - gap - w : Math.max(8, Math.min(camera.width - w - 8, found.x - w / 2));
    const y = right || left ? found.y - ch / 2 : found.y - gap - ch > 8 ? found.y - gap - ch : found.y + gap;
    card.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(8, Math.min(camera.height - ch - 8, y)))}px)`;
  }

  surface.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || e.buttons) { pointer = null; hide(); return; }
    const box = surface.getBoundingClientRect();
    pointer = [e.clientX - box.left, e.clientY - box.top];
    const aim = aimOf(hit());
    if (aim === aimed) return;
    const wait = card.hidden ? DELAY : NEXT;
    hide();
    aimed = aim;
    if (aim) timer = setTimeout(show, wait);
  });
  for (const type of ['pointerdown', 'pointerleave']) surface.addEventListener(type, () => { pointer = null; hide(); });
  // Someone may hide or rename a token while its card is open.
  app.onChange(() => { if (!card.hidden) { renderer.flush(); show(); } });
  /** On every frame: the map has moved under the mouse. */
  return () => { if (!card.hidden && view !== place()) hide(); };
}
