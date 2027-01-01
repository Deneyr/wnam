/** Notes signed by the players (or the GM) on a place or a character. Shown in the right-hand panel. */
import { MAX_TEXT } from '../core/annotations.js';
import { button, h, iconButton } from './dom.js';
import { tr } from '../core/i18n.js';

// The panel is rebuilt whenever something changes in the room: what is being written must survive it.
const started = new Map(); // token → text of the note to come
let editing = null;        // { id, text }

/** refresh(): rebuilds the panel. Returns null if there is nothing to read nor to write. */
export function notesField(app, poi, refresh) {
  const notes = app.renderer.scene.notesOn(poi.id), canAdd = app.canNote(poi);
  if (!notes.length && !canAdd) return null;
  const write = (label, text, oninput) => h('textarea', { value: text, 'aria-label': label, placeholder: tr('Ce que le groupe doit retenir'), maxLength: MAX_TEXT, rows: 3, oninput: (e) => oninput(e.target.value) });
  const one = (note) => {
    if (editing?.id === note.id && app.canEdit('annotation', note)) {
      const stop = () => { editing = null; refresh(); };
      return h('li', {}, write(tr('Modifier la note'), editing.text, (v) => { editing.text = v; }),
        h('div', { class: 'row' }, button(tr('Enregistrer'), () => {
          const text = editing.text.trim();
          editing = null;
          if (text && text !== note.text) app.putAnnotation(note, { text }); else refresh();
        }), button(tr('Annuler'), stop, { kind: 'quiet' })));
    }
    return h('li', {}, h('p', { class: 'prose' }, note.text),
      h('div', { class: 'by', style: { '--c': note.color } }, h('span', {}, note.author || tr('Joueur')),
        app.canEdit('annotation', note) && iconButton('pencil', tr('Modifier la note'), () => { editing = { id: note.id, text: note.text }; refresh(); }),
        app.canEdit('annotation', note) && iconButton('trash-2', tr('Supprimer la note'), () => app.removeNote(note))));
  };
  return h('section', { class: 'notes' }, h('strong', {}, tr('Notes du groupe')),
    notes.length > 0 && h('ul', {}, notes.map(one)),
    canAdd && h('div', { class: 'new' }, write(tr('Nouvelle note'), started.get(poi.id) ?? '', (v) => started.set(poi.id, v)),
      h('p', { class: 'hint' }, app.role === 'gm' ? tr('Les joueurs les lisent tant qu’ils voient ce pion et en savent tout.') : tr('Signée de votre nom, lue par le groupe et le MJ. Vous seul et le MJ pourrez la modifier.')),
      h('div', { class: 'row' }, button(tr('Ajouter la note'), () => {
        const text = started.get(poi.id)?.trim();
        if (!text) return;
        started.delete(poi.id);
        app.addNote(poi, text);
      }, { iconName: 'plus' }))));
}
