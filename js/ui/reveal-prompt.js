/**
 * The GM's non-blocking banner:
 *  0. a way has been drawn for the party token: let it go, and where to stop it?
 *  1. lift the fog around the token that has just moved?
 *  2. a player has moved the party token: bring it back?
 *  3. give the map of a continent the party has just set foot on?
 *  4. tokens the party has just stopped on without knowing what they are.
 */
import { KNOWN } from '../core/campaign.js';
import { poiType } from '../core/poi-types.js';
import { button, fill, h, icon, iconButton } from './dom.js';
import { plural, tr } from '../core/i18n.js';

const MAX_SHOWN = 4;

export function mountRevealPrompt(app, root) {
  const found = ({ explore: { length: explore }, glimpse: { length: glimpse } }) => [explore && plural(explore, '{n} nouvelle case', '{n} nouvelles cases'),
    glimpse && plural(glimpse, 'le terrain seul de {n} case', 'le terrain seul de {n} cases')].filter(Boolean).join(tr(' et '));
  const planned = (p) => {
    const text = found(p), n = p.cells.length - 1, length = plural(n, '{n} case', '{n} cases');
    return [h('div', { class: 'plan' },
      h('p', {}, icon('waypoints', 20), h('span', {}, h('strong', {}, p.by ? tr('{name} propose un trajet : {length}.', { name: p.by, length }) : tr('Trajet du groupe : {length}.', { length })), ' ', text ? tr('À découvrir : {text}.', { text }) : tr('Rien de nouveau à découvrir.'))),
      n > 1 && h('p', { class: 'hint' }, p.stop ? tr('Arrêt surprise après {length}. Clique la même case pour l’enlever.', { length: plural(p.stop, '{n} case', '{n} cases') }) : tr('Arrêt surprise : clique une case du trajet. Les joueurs n’en sauront rien avant d’y être.'))),
      h('div', {},
        button(text ? tr('Partir et lever la brume') : tr('Partir'), () => app.acceptPlan(), { kind: 'primary', title: tr('Entrée') }),
        text && button(tr('Partir sans lever'), () => app.acceptPlan(false)),
        button(p.by ? tr('Refuser') : tr('Annuler'), () => app.refusePlan(), { kind: 'quiet', title: tr('Échap') }))];
  };
  const fog = (p) => {
    const text = found(p);
    return [h('p', {}, icon('eye', 20), h('span', {}, p.way ? tr('Sur le trajet de ') : tr('Autour de '), h('strong', {}, p.name), tr(' : {text}. Lever la brume ?', { text }))),
      h('div', {},
        button(tr('Lever'), () => app.acceptProposal(), { kind: 'primary', title: tr('Entrée') }),
        button(tr('Laisser'), () => app.dismissProposal(), { title: tr('Échap') }),
        button(tr('Toujours lever'), () => app.acceptProposal(true), { kind: 'quiet', title: tr('Lève la brume et ne demande plus pour ce pion') }),
        app.guestMove?.id === p.id && back())];
  };
  const back = () => button(tr('Ramener le pion'), () => app.bringBack(), { iconName: 'undo-2', kind: 'quiet', title: tr('Déplacé par {name}', { name: app.guestMove.by }) });
  const moved = ({ by }) => [h('p', {}, icon('users', 20), h('span', {}, tr('{name} a déplacé le pion du groupe.', { name: by }))),
    h('div', {}, back(), iconButton('x', tr('Fermer'), () => app.hideGuestMove()))];
  const landfall = ([id]) => {
    const land = app.world.pois[id];
    return [h('p', {}, icon('globe', 20), h('span', {}, tr('{group} explore {land} sans en avoir la carte. La lui donner ?', { group: app.campaign.name, land: land?.name || tr('Continent sans nom') }))),
      h('div', {},
        button(tr('Donner la carte'), () => app.settleLandfall(true), { kind: 'primary' }),
        button(tr('Pas maintenant'), () => app.settleLandfall(false), { title: tr('Échap') }))];
  };
  const discoveries = (ids) => {
    const pois = ids.map((id) => app.world.pois[id]);
    return [h('p', {}, icon('question', 20), h('span', {}, plural(ids.length, '{n} pion inconnu découvert par ', '{n} pions inconnus découverts par '), h('strong', {}, app.campaign.name)),
        iconButton('x', tr('Plus tard'), () => app.dismissDiscoveries())),
      h('div', { class: 'found' },
        pois.slice(0, MAX_SHOWN).map((p) => h('div', {}, button(p.name || poiType(p.type).name, () => app.openDiscovery(p.id), { iconName: poiType(p.type).icon, title: tr('Ouvrir sa fiche') }),
          button(tr('Donner le type'), () => app.identify(p.id, KNOWN.TYPE), { kind: 'quiet' }), button(tr('Tout révéler'), () => app.identify(p.id, KNOWN.ALL), { kind: 'primary' }))),
        ids.length > MAX_SHOWN && h('span', { class: 'hint' }, tr('et {n} de plus', { n: ids.length - MAX_SHOWN })))];
  };
  const render = () => {
    const { journey, plan, proposal, guestMove, landfalls, discoveries: unknown } = app, move = guestMove?.shown;
    root.hidden = Boolean(journey) || (!plan && !proposal && !move && !landfalls.length && !unknown.length); // not a word while the party walks
    root.dataset.kind = journey ? 'going' : plan ? 'plan' : proposal ? 'fog' : move ? 'move' : landfalls.length ? 'land' : 'found';
    if (!root.hidden) fill(root, plan ? planned(plan) : proposal ? fog(proposal) : move ? moved(guestMove) : landfalls.length ? landfall(landfalls) : discoveries(unknown));
  };
  app.onChange((reason) => { if (reason === 'proposal' || reason === 'context') render(); });
  render();
}
