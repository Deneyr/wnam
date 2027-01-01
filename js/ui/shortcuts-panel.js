/** Dialog where each person chooses their own keys. The wording fits both the GM and the players. */
import { ACTIONS, LAYOUTS, MOVES, assignKey, isKey, keyLabel, setShortcuts, shortcuts } from '../app/shortcuts.js';
import { openDialog } from './dialogs.js';
import { button, fill, h, segmented } from './dom.js';
import { tr } from '../core/i18n.js';

export const openShortcuts = (role = 'gm') => openDialog({ title: tr('Raccourcis clavier'), cls: 'shortcuts' }, (close) => {
  let waiting = null; // the action about to receive a key
  const list = h('div', { class: 'key-groups' }), status = h('p', { class: 'hint', role: 'status' });
  const say = (text = '') => { status.textContent = text || tr('Un clic sur une touche, puis la nouvelle touche. Les flèches marchent toujours.'); };

  const row = ({ id, name }) => h('li', {}, h('span', {}, name),
    h('button', { type: 'button', 'data-action': id, 'aria-label': `${name} : ${keyLabel(id)}`, 'aria-pressed': String(waiting === id), onclick: () => { waiting = waiting === id ? null : id; say(waiting && tr('Nouvelle touche pour « {name} »… Échap pour annuler.', { name })); render(id); } },
      waiting === id ? '…' : keyLabel(id)));
  const group = (title, actions, extra) => actions.length > 0 && h('section', {}, h('h3', {}, title), extra, h('ul', { class: 'key-list' }, actions.map(row)));
  const render = (focus) => {
    const tools = (mode) => ACTIONS.filter((a) => a.id.startsWith('tool:') && a.modes.includes(mode));
    const mine = ACTIONS.filter((a) => !a.id.startsWith('tool:') && a.modes.some((m) => (m === 'player') === (role === 'player')));
    const keys = shortcuts(), chosen = Object.keys(LAYOUTS).find((l) => Object.keys(MOVES).every((id) => keys[id] === LAYOUTS[l][id]));
    fill(list,
      group(tr('Se déplacer'), mine.filter((a) => a.id in MOVES), segmented(tr('Touches de déplacement'), [{ id: 'zqsd', name: 'ZQSD' }, { id: 'wasd', name: 'WASD' }], chosen, useLayout)),
      group(tr('Actions'), mine.filter((a) => !(a.id in MOVES)), h('p', { class: 'hint' }, tr('Alt + clic signale aussi un endroit. Ce geste ne change pas.'))),
      ...(role === 'player' ? [group(tr('Outils'), tools('player'))] : [group(tr('Outils du mode Monde'), tools('world')), group(tr('Outils du mode Campagne'), tools('campaign'))]));
    if (focus) list.querySelector(`[data-action="${focus}"]`)?.focus();
  };
  /** One sentence about the actions that lost their key. */
  const report = (moved) => say(moved.map(({ id, name }) => (shortcuts()[id] ? tr('« {name} » passe sur la touche {key}.', { name, key: keyLabel(id) }) : tr('« {name} » n’a plus de touche.', { name }))).join(' '));
  const useLayout = (layout) => {
    let keys = shortcuts();
    const others = new Map();
    for (const [id, key] of Object.entries(LAYOUTS[layout])) {
      const done = assignKey(keys, id, key);
      keys = done.keys;
      for (const a of done.moved) if (!(a.id in MOVES)) others.set(a.id, a);
    }
    waiting = null; setShortcuts(keys); report([...others.values()]); render();
  };

  const root = h('div', {
    onkeydown: (e) => {
      if (!waiting || e.key === 'Tab') return;
      e.preventDefault(); e.stopPropagation(); // Escape cancels the choice without closing the dialog
      const id = waiting;
      if (e.key === 'Escape') { waiting = null; say(); render(id); return; }
      if (['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock'].includes(e.key)) return;
      if (!isKey(e.key) || ((e.ctrlKey || e.metaKey || e.altKey) && !e.getModifierState('AltGraph'))) { say(tr('Seuls les lettres, les chiffres et les signes conviennent.')); return; }
      const { keys, moved } = assignKey(shortcuts(), id, e.key.toLowerCase());
      waiting = null; setShortcuts(keys); report(moved); render(id);
    },
  }, status, list, h('footer', {},
    button(tr('Touches habituelles'), () => { waiting = null; setShortcuts(null); say(); render(); }),
    button(tr('Terminé'), () => close(), { kind: 'primary' })));
  say(); render();
  return root;
});
