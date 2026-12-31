/** "Backup folder" block, in My worlds and on the welcome screen. */
import { folderSupported } from '../storage/folder.js';
import { toast } from './dialogs.js';
import { button, fill, h, icon } from './dom.js';
import { plural, tr } from '../core/i18n.js';

/** @param afterSync(ids) called when documents have been taken from the folder */
export function folderPanel(library, { afterSync, first }) {
  const { folder } = library;
  const root = h('section', { class: 'folder' });
  const run = (action) => async () => {
    try {
      const pulled = await action();
      if (!pulled) return;
      toast(pulled.length ? `${plural(pulled.length, '{n} fichier repris', '{n} fichiers repris')} ${tr('depuis « {name} ».', { name: folder.name })}` : tr('Sauvegarde active dans « {name} ».', { name: folder.name }));
      await afterSync(pulled);
    } catch (e) {
      console.error(e);
      toast(e.name === 'SecurityError' ? tr('Le navigateur bloque les dossiers dans une page intégrée. Ouvre le site directement.') : tr('Dossier inaccessible. Vérifie qu’il existe encore, ou choisis-en un autre.'), 'error');
    }
  };
  const choose = run(() => folder.choose());
  const line = (name, title, text) => [icon(name, 22), h('div', {}, h('strong', {}, title), h('p', { class: 'hint' }, text))];

  const VIEWS = {
    none: () => [...line('hard-drive', first ? tr('Tu as déjà un dossier de sauvegarde ?') : tr('Dossier de sauvegarde'),
      first ? tr('Ouvre-le pour retrouver tes mondes et tes groupes.') : tr('Pour l’instant, tout est dans ce navigateur : le nettoyer effacerait tes mondes. Choisis un dossier pour en garder une copie à jour.')),
    button(first ? tr('Ouvrir mon dossier') : tr('Choisir un dossier'), choose, { kind: first ? '' : 'primary' })],
    locked: () => [...line('lock', tr('« {name} » attend ton accord', { name: folder.name }), tr('Le navigateur le redemande au retour sur le site. Coche l’autorisation permanente s’il la propose.')),
      button(tr('Reconnecter'), run(() => folder.unlock()), { kind: 'primary' })],
    ready: () => [...line('folder-check', tr('Sauvegarde dans « {name} »', { name: folder.name }), folder.busy ? tr('Écriture en cours…') : tr('À jour. Les anciennes versions vont dans « archives ».')),
      h('div', { class: 'actions' }, button(tr('Changer'), choose),
        !first && button(tr('Déconnecter'), async () => { await folder.forget(); toast(tr('Les fichiers restent dans le dossier.')); }, { kind: 'quiet' }))],
    error: () => [...line('triangle-alert', tr('« {name} » est introuvable', { name: folder.name }), tr('Déplacé, supprimé ou disque débranché ? Tes données sont encore dans ce navigateur.')),
      button(tr('Choisir un dossier'), choose, { kind: 'primary' })],
  };
  const render = () => {
    root.dataset.state = folder.state;
    if (folderSupported()) fill(root, VIEWS[folder.state]());
    else if (!first) fill(root, line('hard-drive', tr('Dossier de sauvegarde'), tr('Firefox et Safari ne permettent pas à un site d’écrire dans un dossier. Utilise Chrome ou Edge sur ordinateur, ou exporte tes fichiers régulièrement.')));
    root.hidden = !root.childElementCount;
  };
  library.onFolderChange(render);
  render();
  return root;
}
