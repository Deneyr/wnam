/**
 * The GM's non-blocking banner:
 *  1. lift the fog around the token that has just moved?
 *  2. give the map of a continent the party has just set foot on?
 *  3. tokens the party has just stopped on without knowing what they are.
 */
import { KNOWN } from '../core/campaign.js';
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
    const { proposal, landfalls, discoveries: found } = app;
    root.hidden = !proposal && !landfalls.length && !found.length;
    root.dataset.kind = proposal ? 'fog' : landfalls.length ? 'land' : 'found';
    if (!root.hidden) fill(root, proposal ? fog(proposal) : landfalls.length ? landfall(landfalls) : discoveries(found));
  };
  app.onChange((reason) => { if (reason === 'proposal' || reason === 'context') render(); });
  render();
}
