import { VERSION } from '../version.js';
import { openDialog } from './dialogs.js';
import { h, icon } from './dom.js';

const step = (iconName, title, text) => h('li', {}, icon(iconName, 24), h('div', {}, h('strong', {}, title), h('p', {}, text)));
const keys = (list) => h('dl', { class: 'keys' }, list.flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)]));

const version = () => h('p', { class: 'hint' }, `WNAM ${VERSION}`);

export function openHelp(role = 'gm') {
  if (role === 'player') {
    return openDialog({ title: 'Lire la carte' }, () => h('div', {},
      h('ul', { class: 'steps-list' },
        step('cloud-fog', 'La brume', 'Tout ce que votre groupe ignore. Elle se lève quand le MJ vous fait découvrir un lieu. Un « ? » marque ce que vous n’avez pas encore identifié. Dézoomez : la carte des continents apparaît, si le MJ vous l’a donnée.'),
        step('sticky-note', 'Annotations', 'Posez des notes et des pions : tout le groupe les voit, et ils restent d’une session à l’autre.'),
        step('circle-dot', 'Signal', 'Cliquez pour montrer un endroit aux autres.')),
      keys([['Molette', 'Zoomer'], ['Glisser', 'Se déplacer'], ['A', 'Annotation'], ['P', 'Signal'], ['Suppr', 'Supprimer la sélection']]), version()));
  }
  return openDialog({ title: 'Comment ça marche' }, () => h('div', {},
    h('ul', { class: 'steps-list' },
      step('globe', '1. Monde', 'Ta carte complète, avec tes secrets. Pose des biomes, retouche les côtes, place des lieux et des personnages, nomme les continents et les pays, puis rattache-leur des biomes avec l’outil Territoire.'),
      step('cloud-fog', '2. Campagne', 'Un fichier par groupe : son brouillard et ses annotations. Les personnages s’y déplacent pour lui seul. Le monde reste commun à tous.'),
      step('user', 'Pion du groupe', 'En campagne, pose-le avec l’outil Groupe et règle ce qu’il explore, et jusqu’où il distingue le terrain. Quand il bouge, le site te propose de lever la brume autour de lui.'),
      step('question', 'Pions inconnus', 'Un lieu ou un personnage découvert n’est d’abord qu’un « ? ». Clique dessus pour donner son type, puis tout le reste.'),
      step('radio', '3. Room', 'Tes joueurs rejoignent avec un lien et ne reçoivent que ce que leur groupe connaît.')),
    keys([['Molette', 'Zoomer'], ['Clic droit', 'Déplacer la carte avec n’importe quel outil'], ['Espace', 'Idem, en glissant'],
      ['V B C L P N T A', 'Outils du mode Monde'], ['V G F A P', 'Outils du mode Campagne'], ['Maj', 'Emboîter un biome avec ses voisins'], ['Alt', 'Cacher, avec l’outil Brouillard'], ['Entrée / Échap', 'Lever la brume proposée, ou la laisser'], ['Ctrl Z', 'Annuler'], ['Suppr', 'Supprimer la sélection']]), version()));
}
