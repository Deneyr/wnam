/** Bloc « dossier de sauvegarde », dans Mes mondes et à l'accueil. */
import { folderSupported } from '../storage/folder.js';
import { toast } from './dialogs.js';
import { button, fill, h, icon } from './dom.js';

/** @param afterSync(ids) appelé quand des documents ont été repris du dossier */
export function folderPanel(library, { afterSync, first }) {
  const { folder } = library;
  const root = h('section', { class: 'folder' });
  const run = (action) => async () => {
    try {
      const pulled = await action();
      if (!pulled) return;
      toast(pulled.length ? `${pulled.length} fichier${pulled.length > 1 ? 's repris' : ' repris'} depuis « ${folder.name} ».` : `Sauvegarde active dans « ${folder.name} ».`);
      await afterSync(pulled);
    } catch (e) {
      console.error(e);
      toast(e.name === 'SecurityError' ? 'Le navigateur bloque les dossiers dans une page intégrée. Ouvre le site directement.' : 'Dossier inaccessible. Vérifie qu’il existe encore, ou choisis-en un autre.', 'error');
    }
  };
  const choose = run(() => folder.choose());
  const line = (name, title, text) => [icon(name, 22), h('div', {}, h('strong', {}, title), h('p', { class: 'hint' }, text))];

  const VIEWS = {
    none: () => [...line('hard-drive', first ? 'Tu as déjà un dossier de sauvegarde ?' : 'Dossier de sauvegarde',
      first ? 'Ouvre-le pour retrouver tes mondes et tes groupes.' : 'Pour l’instant, tout est dans ce navigateur : le nettoyer effacerait tes mondes. Choisis un dossier pour en garder une copie à jour.'),
    button(first ? 'Ouvrir mon dossier' : 'Choisir un dossier', choose, { kind: first ? '' : 'primary' })],
    locked: () => [...line('lock', `« ${folder.name} » attend ton accord`, 'Le navigateur le redemande au retour sur le site. Coche l’autorisation permanente s’il la propose.'),
      button('Reconnecter', run(() => folder.unlock()), { kind: 'primary' })],
    ready: () => [...line('folder-check', `Sauvegarde dans « ${folder.name} »`, folder.busy ? 'Écriture en cours…' : 'À jour. Les anciennes versions vont dans « archives ».'),
      h('div', { class: 'actions' }, button('Changer', choose),
        !first && button('Déconnecter', async () => { await folder.forget(); toast('Les fichiers restent dans le dossier.'); }, { kind: 'quiet' }))],
    error: () => [...line('triangle-alert', `« ${folder.name} » est introuvable`, 'Déplacé, supprimé ou disque débranché ? Tes données sont encore dans ce navigateur.'),
      button('Choisir un dossier', choose, { kind: 'primary' })],
  };
  const render = () => {
    root.dataset.state = folder.state;
    if (folderSupported()) fill(root, VIEWS[folder.state]());
    else if (!first) fill(root, line('hard-drive', 'Dossier de sauvegarde', 'Firefox et Safari ne permettent pas à un site d’écrire dans un dossier. Utilise Chrome ou Edge sur ordinateur, ou exporte tes fichiers régulièrement.'));
    root.hidden = !root.childElementCount;
  };
  library.onFolderChange(render);
  render();
  return root;
}
