import { createAldemar } from './aldemar.js';
import { createEclats } from './eclats.js';
import { tr } from '../i18n.js';

/** Example worlds offered on the welcome screen. create() returns { world, campaigns }, with new ids each time. */
export const EXAMPLES = [
  { id: 'aldemar', name: tr('Aldémar'), text: tr('Un continent naturel : fleuves, montagnes et royaumes.'), create: createAldemar },
  { id: 'eclats', name: tr('Les Éclats'), text: tr('Un monde brisé en îles, posées librement.'), create: createEclats },
];
