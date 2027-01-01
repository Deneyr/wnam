/**
 * Right click (or a long press) on the map: a short menu, then a bubble to write in, without leaving the tool in hand.
 * Nothing is created nor sent before the text is confirmed: a slip of the mouse must not reach the whole table.
 */
import { MAX_TEXT } from '../core/annotations.js';
import { hexToWorld } from '../core/hex.js';
import { randomId } from '../core/ids.js';
import { isUnknown, poiType } from '../core/poi-types.js';
import { TOOLSETS } from '../app/tools.js';
import { showsNotes } from '../render/layer-marks.js';
import { toast } from './dialogs.js';
import { button, fill, h, icon, toggle } from './dom.js';
import { tr } from '../core/i18n.js';

const MAX_NAME = 60, MAX_NOTES = 3, GAP = 16;

export function mountContextMenu(app, surface) {
  const { renderer } = app, { camera } = renderer;
  const panel = h('div', { class: 'ask', hidden: true });
  surface.after(panel);
  let cell = null, view = '', context = '';

  const place = () => `${camera.x} ${camera.y} ${camera.s} ${camera.width} ${camera.height}`;
  const contextOf = () => `${app.mode} ${app.view} ${app.campaign?.id} ${app.world?.id}`;
  const mark = () => { renderer.selection = [cell]; renderer.focus = { ...renderer.focus, vast: false }; renderer.invalidate('marks'); };
  const written = () => panel.querySelector('textarea, input[type="text"]')?.value.trim() ?? '';

  function close() {
    if (!cell) return;
    cell = null;
    panel.hidden = true;
    fill(panel);
    app.updateSelectionMark(); // the cell of the menu gives way to the selection
  }
  function put() {
    view = place();
    const [x, y] = camera.toScreen(...hexToWorld(...cell)), { offsetWidth: w, offsetHeight: ph } = panel, gap = GAP + Math.min(camera.s, 26) * 0.6;
    const left = x + gap + w < camera.width - 8 ? x + gap : x - gap - w;
    const at = (v, max) => Math.round(Math.max(8, Math.min(max - 8, v)));
    panel.style.transform = `translate(${at(left, camera.width - w)}px, ${at(y - 22, camera.height - ph)}px)`;
  }
  function show(props, ...content) {
    for (const name of ['role', 'aria-label']) if (props[name]) panel.setAttribute(name, props[name]); else panel.removeAttribute(name);
    fill(panel, ...content);
    panel.hidden = false;
    put();
    panel.querySelector('textarea, input[type="text"], button')?.focus({ preventScroll: true });
  }

  const entry = (iconName, label, run, cls = '') => h('button', { type: 'button', role: 'menuitem', class: cls, onclick: run }, icon(iconName, 18), h('span', {}, label));
  /** An entry that is over once chosen. */
  const act = (iconName, label, run, cls) => entry(iconName, label, () => { const [q, r] = cell; close(); run(q, r); }, cls);

  /** hit: what was aimed at, if anything (Renderer.hit). */
  function open(hit, q, r) {
    if (cell && written()) { panel.querySelector('textarea, input').focus(); return; } // what is being written is not lost to a second click
    close();
    const aimed = hit && !hit.item.sight && !poiType(hit.item.type).label ? hit : null; // a large name covers many cells, and everyone may walk under the party token
    const near = showsNotes(renderer.stats.level, camera.s), pings = TOOLSETS[app.toolset].includes('ping');
    const item = aimed && aimed.kind !== 'pile' ? aimed.item : null;
    const editable = item && aimed.kind === 'annotation' && app.canEdit('annotation', item) && app.canRemove(item);
    const poi = item && aimed.kind === 'poi' && !isUnknown(item.type) && app.canNote(item) ? item : null;
    cell = [q, r]; context = contextOf();
    const own = [
      aimed?.kind === 'pile' && act('eye', tr('Voir tout ce qui est ici'), () => app.openPile(aimed)),
      aimed?.kind === 'annotation' && act(item.kind === 'token' ? 'user' : 'sticky-note', item.kind === 'token' ? tr('Ouvrir ce pion') : tr('Ouvrir cette note'), () => app.select({ kind: 'annotation', id: item.id })),
      editable && act('trash-2', tr('Supprimer'), () => app.removeItem('annotation', item), 'danger-text'),
      poi && entry('sticky-note', tr('Note sur « {name} »', { name: poi.name || poiType(poi.type).name }), () => writeOn(poi)),
    ].filter(Boolean);
    const free = [
      near && entry('sticky-note', poi ? tr('Note sur la case') : tr('Note'), () => write('note')),
      near && entry('user', tr('Pion libre'), () => write('token')),
      pings && act('circle-dot', tr('Signal'), (...at) => app.ping(...at)),
    ].filter(Boolean);
    mark();
    show({ role: 'menu', 'aria-label': tr('Actions sur cette case') }, own, own.length > 0 && free.length > 0 && h('hr'), free,
      !near && h('p', { class: 'hint' }, app.role === 'gm' ? tr('Zoome pour poser une note ou un pion.') : tr('Zoomez pour poser une note ou un pion.')));
  }

  /** The bubble. save(text): returns nothing; only called with the connection up. */
  function compose({ title, label, long = true, optional = false, before, after, save }) {
    const submit = () => {
      const text = written();
      if (!text && !optional) { panel.querySelector('textarea, input')?.focus(); return; }
      if (app.role === 'player' && app.status !== 'open') { toast(tr('Connexion perdue : votre texte reste ici, réessayez dans un instant.'), 'error'); return; }
      const [q, r] = cell;
      close();
      save(text, q, r);
      renderer.effect('cell', ...hexToWorld(q, r));
    };
    const control = long ? h('textarea', { rows: 3, maxLength: MAX_TEXT, 'aria-label': label, placeholder: label }) : h('input', { type: 'text', maxLength: MAX_NAME, autocomplete: 'off', 'aria-label': label, placeholder: label });
    // Shift+Enter: a new line. While an input method is composing, Enter belongs to it.
    control.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
    show({ role: 'dialog', 'aria-label': title }, h('div', { class: 'write' }, h('strong', {}, title), before, control, after,
      h('div', { class: 'row' }, button(tr('Ajouter'), submit, { kind: 'primary' }), button(tr('Annuler'), close, { kind: 'quiet' }))));
  }

  function write(kind) {
    let gmOnly = false;
    const token = kind === 'token';
    const audience = app.mode === 'world' ? h('p', { class: 'hint' }, tr('Annotation du monde : visible par toi seul, dans tous les groupes.'))
      : app.role === 'gm' ? toggle(tr('Réservée au MJ'), false, (on) => { gmOnly = on; }, tr('Les joueurs ne la reçoivent pas.'))
        : h('p', { class: 'hint' }, tr('Visible par le groupe et le MJ.'));
    compose({ title: token ? tr('Pion libre') : tr('Note'), label: token ? tr('Nom (facultatif)') : tr('Texte de la note'), long: !token, optional: token, after: audience,
      save: (text, q, r) => app.putAnnotation({ id: randomId(), q, r, kind, text, color: app.ui.color, author: app.userName, ...(gmOnly && { gmOnly }) }) });
  }
  function writeOn(poi) {
    const notes = renderer.scene.notesOn(poi.id).slice(-MAX_NOTES);
    compose({ title: poi.name || poiType(poi.type).name, label: tr('Ce que le groupe doit retenir'),
      before: notes.map((n) => h('p', { class: 'said', style: { '--c': n.color } }, n.text, h('span', {}, ` — ${n.author}`))),
      after: h('p', { class: 'hint' }, app.role === 'gm' ? tr('Les joueurs les lisent tant qu’ils voient ce pion et en savent tout.') : tr('Signée de votre nom, lue par le groupe et le MJ. Vous seul et le MJ pourrez la modifier.')),
      save: (text) => app.addNote(poi, text) });
  }

  // The map's own shortcuts must not hear what is typed here.
  panel.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { close(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], items = [...panel.querySelectorAll('[role="menuitem"]')];
    if (!step || !items.length) return;
    e.preventDefault();
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
  });
  panel.addEventListener('contextmenu', (e) => { if (!e.target.matches('textarea, input')) e.preventDefault(); });
  // A text under way survives a click outside: the map can be moved to check something. Escape or Cancel drops it.
  addEventListener('pointerdown', (e) => {
    if (!cell || panel.contains(e.target) || written()) return;
    close();
    if (e.button === 0 && app.ui.tool !== 'select' && surface.contains(e.target)) e.stopPropagation(); // dismissing the menu must not paint
  }, { capture: true });
  app.onChange(() => { if (!cell) return; if (contextOf() !== context) close(); else mark(); });
  app.openMenu = open;
  /** On every frame: follows its cell. */
  return () => { if (cell && view !== place()) put(); };
}
