/**
 * Interface language. French is written in the code and is the key: tr('Nouveau monde') looks up its translation.
 * A text missing from the catalogue stays in French, and a test refuses it (tests/i18n.test.js).
 *
 * The language is known before any module loads (js/lang.js) and only changes with a reload,
 * so constants such as the list of terrains can be translated once and for all.
 * Texts typed by the users (names, notes) are never translated.
 */
import { EN } from './locales/en.js';

const CATALOGUES = { en: EN };
export const LANGUAGES = [{ id: 'fr', invite: 'Passer en français' }, { id: 'en', invite: 'Switch to English' }];

let language = 'fr';
let onMissing = () => {};
/** missing(text): told about each text without a translation, for the tests. */
export function setLanguage(id, missing = () => {}) { language = id in CATALOGUES ? id : 'fr'; onMissing = missing; }
export const currentLanguage = () => language;
setLanguage(globalThis.document?.documentElement.lang);

/** Translates a text; {name} is replaced by values.name. */
export function tr(text, values = {}) {
  const found = language === 'fr' ? text : CATALOGUES[language][text];
  if (found === undefined) onMissing(text);
  return (found ?? text).replace(/\{(\w+)\}/g, (whole, key) => values[key] ?? whole);
}

/** Singular or plural, {n} being the number. Zero is singular in French, plural in English. */
export const plural = (n, one, many) => tr((language === 'fr' ? n < 2 : n === 1) ? one : many, { n: n.toLocaleString(language) });
