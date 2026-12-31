/** Language button: shows the flag of the current language, and switches to the next one. */
import { LANGUAGES, currentLanguage } from '../core/i18n.js';
import { h } from './dom.js';

/** The page is reloaded: work is already saved, and the browser asks for confirmation if a room is open. */
function choose(id) {
  try { localStorage.setItem('hexmonde.lang', id); } catch { /* a convenience */ }
  location.reload();
}

export function languageButton() {
  const at = LANGUAGES.findIndex((l) => l.id === currentLanguage());
  const next = LANGUAGES[(at + 1) % LANGUAGES.length];
  // Labelled in the language it leads to: whoever looks for it may not read the current one.
  return h('button', { type: 'button', class: 'icon-btn language', lang: next.id, 'aria-label': next.invite, title: next.invite, onclick: () => choose(next.id) },
    h('img', { src: `assets/flags/${LANGUAGES[at].id}.svg`, alt: '', width: 27, height: 18 })); // files: Windows does not draw flag emojis
}
