/**
 * Keyboard shortcuts: each person's own, kept in their browser. An action has one key, a single character as the keyboard types it,
 * or '' for none. Two actions may share a key as long as no mode offers both ("P" is Character in a world, Ping in a campaign).
 * Fixed, and therefore not listed here: arrows, Space, Enter, Escape, Delete, Ctrl+Z.
 */
import { currentLanguage, tr } from '../core/i18n.js';
import { TOOLS, TOOLSETS } from './tools.js';

const EVERYWHERE = ['world', 'campaign', 'player'], AT_THE_TABLE = ['campaign', 'player'];
export const MOVES = { up: [0, 1], left: [1, 0], down: [0, -1], right: [-1, 0] };
export const LAYOUTS = { zqsd: { up: 'z', left: 'q', down: 's', right: 'd' }, wasd: { up: 'w', left: 'a', down: 's', right: 'd' } };

/** modes: where it can be used, as in TOOLSETS. */
export const ACTIONS = [
  { id: 'up', name: tr('Vers le haut'), modes: EVERYWHERE },
  { id: 'left', name: tr('Vers la gauche'), modes: EVERYWHERE },
  { id: 'down', name: tr('Vers le bas'), modes: EVERYWHERE },
  { id: 'right', name: tr('Vers la droite'), modes: EVERYWHERE },
  { id: 'zoomIn', name: tr('Zoomer'), key: '+', modes: EVERYWHERE },
  { id: 'zoomOut', name: tr('Dézoomer'), key: '-', modes: EVERYWHERE },
  { id: 'pawn', name: tr('Aller au pion du groupe'), key: 'c', modes: AT_THE_TABLE },
  { id: 'ping', name: tr('Signal sous la souris'), key: 'e', modes: AT_THE_TABLE },
  { id: 'show', name: tr('Montrer aux joueurs, sous la souris'), key: 'r', modes: ['campaign'] },
  ...[...new Set(Object.values(TOOLSETS).flat())].map((id) => ({ id: `tool:${id}`, name: TOOLS[id].name, key: TOOLS[id].key.toLowerCase(), modes: Object.keys(TOOLSETS).filter((m) => TOOLSETS[m].includes(id)) })),
];
const BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));

export const isKey = (key) => typeof key === 'string' && key.length === 1 && key.trim() === key;
/** The actions, other than this one, that the key already triggers in a mode they share. */
const rivals = (keys, id, key) => (key ? ACTIONS.filter((a) => a.id !== id && keys[a.id] === key && a.modes.some((m) => BY_ID.get(id).modes.includes(m))) : []);

/** Gives a key to an action. Whoever had it takes the one this leaves, if it can. Returns { keys, moved: actions that changed key }. */
export function assignKey(keys, id, key) {
  const next = { ...keys, [id]: key }, moved = rivals(next, id, key);
  for (const a of moved) next[a.id] = '';
  for (const a of moved) if (!rivals(next, a.id, keys[id]).length) next[a.id] = keys[id];
  return { keys: next, moved };
}

export function defaultKeys(layout) {
  const keys = Object.fromEntries(ACTIONS.map((a) => [a.id, a.key ?? LAYOUTS[layout][a.id]]));
  if (layout === 'wasd') keys['tool:annotation'] = 'o'; // A moves the map
  return keys;
}
/** What was saved, if it still makes sense: an action added since then gets its usual key, unless that one is taken. */
export function cleanKeys(raw, defaults) {
  const saved = raw && typeof raw === 'object' ? raw : {}, keys = {};
  const own = (id) => Object.hasOwn(saved, id) && (saved[id] === '' || isKey(saved[id]));
  for (const { id } of [...ACTIONS].sort((a, b) => own(b.id) - own(a.id))) {
    const key = own(id) ? saved[id].toLowerCase() : defaults[id];
    keys[id] = rivals(keys, id, key).length ? '' : key;
  }
  return keys;
}

// ——— This person's shortcuts ———
const STORED = 'hexmonde.keys';
let layout = currentLanguage() === 'fr' ? 'zqsd' : 'wasd';
let current = defaultKeys(layout);
const listeners = new Set();

/** Reads the saved ones. Without any, the letters follow the keyboard where the browser tells which it is: French is also typed on QWERTY. */
export async function loadShortcuts() {
  try {
    const map = await Promise.race([navigator.keyboard?.getLayoutMap?.(), new Promise((ok) => setTimeout(ok, 300))]);
    const top = map?.get('KeyW');
    if (top) layout = top === 'z' && map.get('KeyA') === 'q' ? 'zqsd' : 'wasd';
  } catch { /* refused: the language decides */ }
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORED)); } catch { /* unreadable: the usual ones */ }
  current = cleanKeys(saved, defaultKeys(layout));
}
export const shortcuts = () => current;
/** keys = null: back to the usual ones. */
export function setShortcuts(keys) {
  current = keys ?? defaultKeys(layout);
  try { if (keys) localStorage.setItem(STORED, JSON.stringify(keys)); else localStorage.removeItem(STORED); } catch { /* a convenience */ }
  for (const fn of listeners) fn();
}
export const onShortcuts = (fn) => { listeners.add(fn); };
/** What to print on a key: '—' for none. */
export const keyLabel = (id) => current[id].toUpperCase() || '—';
/** Action of a key in this mode, or undefined. */
export const actionFor = (key, mode) => ACTIONS.find((a) => current[a.id] === key && a.modes.includes(mode))?.id;
