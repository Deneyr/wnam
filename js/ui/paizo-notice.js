/** Notice required wherever the Golarion example is offered or played. In English: it is the official wording. */
import { PAIZO_NOTICE } from '../core/examples/golarion.js';
import { h } from './dom.js';

export const paizoNotice = () => h('p', { class: 'hint legal', lang: 'en' }, PAIZO_NOTICE.split(/(paizo\.com(?:\/communityuse)?)/)
  .map((part) => (part.startsWith('paizo.com') ? h('a', { href: `https://${part}`, target: '_blank', rel: 'noopener' }, part) : part)));