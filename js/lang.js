/**
 * Chooses the language before anything is displayed: the one picked by the user, otherwise the browser's, otherwise English.
 * A classic script, not a module: it also runs when the page is opened with a double-click, for the fallback message.
 */
(() => {
  const known = ['fr', 'en'];
  let saved = null;
  try { saved = localStorage.getItem('hexmonde.lang'); } catch { /* a convenience */ }
  const wanted = [saved, ...(navigator.languages ?? [navigator.language])].map((l) => String(l).slice(0, 2).toLowerCase());
  document.documentElement.lang = wanted.find((l) => known.includes(l)) ?? 'en';
})();
