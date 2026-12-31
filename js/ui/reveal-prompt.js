/**
 * The GM's non-blocking banner:
 *  1. lift the fog around the token that has just moved?
 *  2. tokens the party has just discovered without knowing what they are.
 */
import { poiType } from '../core/poi-types.js';
import { button, fill, h, icon, iconButton } from './dom.js';
import { plural, tr } from '../core/i18n.js';

const MAX_SHOWN = 4;

export function mountRevealPrompt(app, root) {
  const fog = (p) => {
    const explore = p.explore.length, glimpse = p.glimpse.length;
    const text = [explore && plural(explore, '{n} nouvelle case', '{n} nouvelles cases'),
      glimpse && plural(glimpse, 'le terrain seul de {n} case', 'le terrain seul de {n} cases')].filter(Boolean).join(tr(' et '));
    return [h('p', {}, icon('eye', 20), h('span', {}, tr('Autour de '), h('strong', {}, p.name), tr(' : {text}. Lever la brume ?', { text }))),
      h('div', {},
        button(tr('Lever'), () => app.acceptProposal(), { kind: 'primary', title: tr('Entrée') }),
        button(tr('Laisser'), () => app.dismissProposal(), { title: tr('Échap') }),
        button(tr('Toujours lever'), () => app.acceptProposal(true), { kind: 'quiet', title: tr('Lève la brume et ne demande plus pour ce pion') }))];
  };
  const discoveries = (ids) => {
    const pois = ids.map((id) => app.world.pois[id]);
    return [h('p', {}, icon('question', 20), h('span', {}, plural(ids.length, '{n} pion inconnu découvert par ', '{n} pions inconnus découverts par '), h('strong', {}, app.campaign.name)),
        iconButton('x', tr('Plus tard'), () => app.dismissDiscoveries())),
      h('div', { class: 'found' },
        pois.slice(0, MAX_SHOWN).map((p) => button(p.name || poiType(p.type).name, () => app.openDiscovery(p.id), { iconName: poiType(p.type).icon })),
        ids.length > MAX_SHOWN && h('span', { class: 'hint' }, tr('et {n} de plus', { n: ids.length - MAX_SHOWN })))];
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
