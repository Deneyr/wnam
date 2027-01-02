import { VERSION } from '../version.js';
import { MOVES, keyLabel } from '../app/shortcuts.js';
import { TOOLSETS } from '../app/tools.js';
import { openDialog } from './dialogs.js';
import { button, h, icon } from './dom.js';
import { paizoNotice } from './paizo-notice.js';
import { openShortcuts } from './shortcuts-panel.js';
import { tr } from '../core/i18n.js';

const step = (iconName, title, text) => h('li', {}, icon(iconName, 24), h('div', {}, h('strong', {}, title), h('p', {}, text)));
const keys = (list) => h('dl', { class: 'keys' }, list.flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)]));

const moving = () => [Object.keys(MOVES).map(keyLabel).join(' '), tr('Se déplacer, en gardant la touche enfoncée')];
const tools = (mode) => TOOLSETS[mode].map((id) => keyLabel(`tool:${id}`)).join(' ');
/** The usual keys may have been changed: what is listed is always what works. */
const change = (role, close) => h('div', {}, button(tr('Modifier les raccourcis'), () => { close(); openShortcuts(role); }, { iconName: 'settings-2' }));
const version = () => [h('p', { class: 'hint' }, `WNAM ${VERSION}`), paizoNotice()];

export function openHelp(role = 'gm') {
  if (role === 'player') {
    return openDialog({ title: tr('Lire la carte') }, (close) => h('div', {},
      h('ul', { class: 'steps-list' },
        step('cloud-fog', tr('La brume'), tr('Tout ce que votre groupe ignore. Elle se lève quand le MJ vous fait découvrir un lieu. Un « ? » marque ce que vous n’avez pas encore identifié. Dézoomez : la carte des continents apparaît, si le MJ vous l’a donnée.')),
        step('sticky-note', tr('Annotations'), tr('Posez des notes et des pions : tout le groupe les voit, et ils restent d’une session à l’autre.')),
        step('circle-dot', tr('Signal'), tr('Cliquez pour montrer un endroit aux autres.'))),
      keys([[tr('Molette'), tr('Zoomer et dézoomer')], [tr('Glisser'), tr('Se déplacer')], [tr('Clic droit'), tr('Poser une note, un pion ou un signal (au doigt : appui long)')], moving(), [tr('Alt + clic'), tr('Signaler un endroit')], [keyLabel('ping'), tr('Signal sous la souris')], [keyLabel('pawn'), tr('Aller au pion du groupe')], [tools('player'), tr('Outils')], ['Ctrl Z', tr('Annuler votre dernière action')], [tr('Suppr'), tr('Supprimer la sélection')]]), change(role, close), version()));
  }
  return openDialog({ title: tr('Comment ça marche') }, (close) => h('div', {},
    h('ul', { class: 'steps-list' },
      step('globe', tr('1. Monde'), tr('Ta carte complète, avec tes secrets. Pose des biomes, retouche les côtes, place des lieux et des personnages, nomme les continents et les pays, puis peins leurs terres avec l’outil Territoire.')),
      step('cloud-fog', tr('2. Campagne'), tr('Un fichier par groupe : son brouillard, ses annotations et ce qu’il sait des pions. Le monde reste commun à tous, comme la position des personnages, sauf si tu en décides autrement.')),
      step('user', tr('Pion du groupe'), tr('En campagne, pose-le avec l’outil Groupe et règle ce qu’il explore, et jusqu’où il distingue le terrain. Glisse-le en Vue du groupe pour tracer sa route : tu valides le départ, et tu peux lui préparer un arrêt surprise. En Vue MJ, tu le téléportes.')),
      step('question', tr('Pions inconnus'), tr('Un lieu ou un personnage découvert n’est d’abord qu’un « ? ». Clique dessus pour donner son type, puis tout le reste.')),
      step('radio', tr('3. Room'), tr('Tes joueurs rejoignent avec un lien et ne reçoivent que ce que leur groupe connaît.'))),
    keys([[tr('Molette'), tr('Zoomer et dézoomer')], [tr('Clic droit'), tr('Poser une note, un pion ou un signal (au doigt : appui long)')], [tr('Clic droit glissé'), tr('Déplacer la carte avec n’importe quel outil')], [tr('Espace'), tr('Idem, en glissant')],
      moving(), [tr('Alt + clic'), tr('Signaler un endroit')], [keyLabel('ping'), tr('Signal sous la souris')], [keyLabel('show'), tr('Montrer aux joueurs, sous la souris')], [keyLabel('pawn'), tr('Aller au pion du groupe')],
      [tools('world'), tr('Outils du mode Monde')], [tools('campaign'), tr('Outils du mode Campagne')], [tr('Maj'), tr('Emboîter un biome avec ses voisins')], ['Alt', tr('Cacher, avec l’outil Brouillard')], [tr('Entrée / Échap'), tr('Lever la brume proposée, ou la laisser')], ['Ctrl Z', tr('Annuler la dernière action')], [tr('Suppr'), tr('Supprimer la sélection')]]), change(role, close), version()));
}
