import { VERSION } from '../version.js';
import { openDialog } from './dialogs.js';
import { h, icon } from './dom.js';
import { tr } from '../core/i18n.js';

const step = (iconName, title, text) => h('li', {}, icon(iconName, 24), h('div', {}, h('strong', {}, title), h('p', {}, text)));
const keys = (list) => h('dl', { class: 'keys' }, list.flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)]));

const version = () => h('p', { class: 'hint' }, `WNAM ${VERSION}`);

export function openHelp(role = 'gm') {
  if (role === 'player') {
    return openDialog({ title: tr('Lire la carte') }, () => h('div', {},
      h('ul', { class: 'steps-list' },
        step('cloud-fog', tr('La brume'), tr('Tout ce que votre groupe ignore. Elle se lève quand le MJ vous fait découvrir un lieu. Un « ? » marque ce que vous n’avez pas encore identifié. Dézoomez : la carte des continents apparaît, si le MJ vous l’a donnée.')),
        step('sticky-note', tr('Annotations'), tr('Posez des notes et des pions : tout le groupe les voit, et ils restent d’une session à l’autre.')),
        step('circle-dot', tr('Signal'), tr('Cliquez pour montrer un endroit aux autres.'))),
      keys([[tr('Molette'), tr('Zoomer et dézoomer')], [tr('Glisser'), tr('Se déplacer')], ['A', tr('Annotation')], ['P', tr('Signal')], [tr('Suppr'), tr('Supprimer la sélection')]]), version()));
  }
  return openDialog({ title: tr('Comment ça marche') }, () => h('div', {},
    h('ul', { class: 'steps-list' },
      step('globe', tr('1. Monde'), tr('Ta carte complète, avec tes secrets. Pose des biomes, retouche les côtes, place des lieux et des personnages, nomme les continents et les pays, puis peins leurs terres avec l’outil Territoire.')),
      step('cloud-fog', tr('2. Campagne'), tr('Un fichier par groupe : son brouillard, ses annotations et ce qu’il sait des pions. Le monde reste commun à tous, comme la position des personnages, sauf si tu en décides autrement.')),
      step('user', tr('Pion du groupe'), tr('En campagne, pose-le avec l’outil Groupe et règle ce qu’il explore, et jusqu’où il distingue le terrain. Quand il bouge, le site te propose de lever la brume autour de lui.')),
      step('question', tr('Pions inconnus'), tr('Un lieu ou un personnage découvert n’est d’abord qu’un « ? ». Clique dessus pour donner son type, puis tout le reste.')),
      step('radio', tr('3. Room'), tr('Tes joueurs rejoignent avec un lien et ne reçoivent que ce que leur groupe connaît.'))),
    keys([[tr('Molette'), tr('Zoomer et dézoomer')], [tr('Clic droit'), tr('Déplacer la carte avec n’importe quel outil')], [tr('Espace'), tr('Idem, en glissant')],
      ['V B C L P N T A', tr('Outils du mode Monde')], ['V G F A P', tr('Outils du mode Campagne')], [tr('Maj'), tr('Emboîter un biome avec ses voisins')], ['Alt', tr('Cacher, avec l’outil Brouillard')], [tr('Entrée / Échap'), tr('Lever la brume proposée, ou la laisser')], ['Ctrl Z', tr('Annuler la dernière action')], [tr('Suppr'), tr('Supprimer la sélection')]]), version()));
}
