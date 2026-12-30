import { createAldemar } from './aldemar.js';
import { createEclats } from './eclats.js';

/** Mondes d'exemple proposés à l'accueil. create() renvoie { world, campaigns }, avec de nouveaux identifiants à chaque fois. */
export const EXAMPLES = [
  { id: 'aldemar', name: 'Aldémar', text: 'Un continent naturel : fleuves, montagnes et royaumes.', create: createAldemar },
  { id: 'eclats', name: 'Les Éclats', text: 'Un monde brisé en îles, posées librement.', create: createEclats },
];
