/**
 * Levels of detail, chosen from the size of a cell on screen (in pixels).
 * Each level draws a number of objects bounded by the screen, never by the size of the world.
 * Between two levels, both are drawn and faded into one another.
 */
import { tr } from '../core/i18n.js';

export const LEVELS = [
  { id: 'cells', name: tr('Cases'), scale: 26 },
  { id: 'biomes', name: tr('Biomes'), scale: 6 },
  { id: 'continents', name: tr('Continents'), scale: 1.5 },
];
const CELL_BAND = [10.5, 13.5];
const BIOME_BAND = [2.3, 3.2];

const smooth = (v, [lo, hi]) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

export function levelWeights(s) {
  const cells = smooth(s, CELL_BAND);
  const biomes = smooth(s, BIOME_BAND);
  return { cells, biomes, continents: 1 - biomes };
}
export const currentLevel = (s) => (s >= 12 ? 0 : s >= 2.75 ? 1 : 2);
