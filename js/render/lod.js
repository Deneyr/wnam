/**
 * Levels of detail, chosen from the size of a cell on screen (in pixels).
 * Each level draws a number of objects bounded by the screen, never by the size of the world.
 * Between two levels, both are drawn and faded into one another.
 *
 * overview: size from which the continents are fully shown, if the GM chose one for this world (world.overview).
 * On a small map, the usual one comes too late: the whole world is by then a stamp in the middle of the screen.
 */
import { tr } from '../core/i18n.js';

export const LEVELS = [
  { id: 'cells', name: tr('Cases') },
  { id: 'biomes', name: tr('Biomes') },
  { id: 'continents', name: tr('Continents') },
];
const CELL_BAND = [10.5, 13.5];
const BIOME_BAND = [2.3, 3.2];
const BIOME_STEP = 2.75;
/** The band keeps its proportions: the fade lasts as long, wherever it takes place. */
const shift = (overview) => (overview ?? BIOME_BAND[0]) / BIOME_BAND[0];

/** Zoom reached by the button of each level. Continents: exactly where the GM made the choice. Biomes: between the two fades. */
export const levelScales = (overview) => [26, Math.max(6, Math.sqrt(BIOME_BAND[1] * shift(overview) * CELL_BAND[0])), overview ?? 1.5];

const smooth = (v, [lo, hi]) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

export function levelWeights(s, overview) {
  const cells = smooth(s, CELL_BAND);
  const biomes = smooth(s, BIOME_BAND.map((v) => v * shift(overview)));
  return { cells, biomes, continents: 1 - biomes };
}
export const currentLevel = (s, overview) => (s >= 12 ? 0 : s >= BIOME_STEP * shift(overview) ? 1 : 2);
