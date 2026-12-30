/**
 * Bandeau du MJ, non bloquant :
 *  1. lever la brume autour du pion qui vient de bouger ?
 *  2. pions que le groupe vient de découvrir sans savoir ce que c'est.
 */
import { poiType } from '../core/poi-types.js';
import { button, fill, h, icon, iconButton } from './dom.js';

const MAX_SHOWN = 4;
const count = (n, one, many) => `${n} ${n > 1 ? many : one}`;

export function mountRevealPrompt(app, root) {
  const fog = (p) => {
    const explore = p.explore.length, glimpse = p.glimpse.length;
    const text = [explore && count(explore, 'nouvelle case', 'nouvelles cases'),
      glimpse && `le terrain seul de ${count(glimpse, 'case', 'cases')}`].filter(Boolean).join(' et ');
    return [h('p', {}, icon('eye', 20), h('span', {}, 'Autour de ', h('strong', {}, p.name), ` : ${text}. Lever la brume ?`)),
      h('div', {},
        button('Lever', () => app.acceptProposal(), { kind: 'primary', title: 'Entrée' }),
        button('Laisser', () => app.dismissProposal(), { title: 'Échap' }),
        button('Toujours lever', () => app.acceptProposal(true), { kind: 'quiet', title: 'Lève la brume et ne demande plus pour ce pion' }))];
  };
  const discoveries = (ids) => {
    const pois = ids.map((id) => app.world.pois[id]);
    return [h('p', {}, icon('question', 20), h('span', {}, `${count(ids.length, 'pion inconnu découvert', 'pions inconnus découverts')} par `, h('strong', {}, app.campaign.name)),
        iconButton('x', 'Plus tard', () => app.dismissDiscoveries())),
      h('div', { class: 'found' },
        pois.slice(0, MAX_SHOWN).map((p) => button(p.name || poiType(p.type).name, () => app.openDiscovery(p.id), { iconName: poiType(p.type).icon })),
        ids.length > MAX_SHOWN && h('span', { class: 'hint' }, `et ${ids.length - MAX_SHOWN} de plus`))];
  };
  const render = () => {
    const { proposal, discoveries: found } = app;
    root.hidden = !proposal && !found.length;
    root.dataset.kind = proposal ? 'fog' : 'found';
    if (!root.hidden) fill(root, proposal ? fog(proposal) : discoveries(found));
  };
  app.onChange((reason) => { if (reason === 'proposal' || reason === 'context') render(); });
  render();
}
