/**
 * Niveaux de détail, choisis d'après la taille d'une case à l'écran (en pixels).
 * Chaque niveau dessine un nombre d'objets borné par l'écran, jamais par la taille du monde.
 * Entre deux niveaux, les deux sont dessinés et fondus l'un dans l'autre.
 */
export const LEVELS = [
  { id: 'cells', name: 'Cases', scale: 26 },
  { id: 'biomes', name: 'Biomes', scale: 6 },
  { id: 'continents', name: 'Continents', scale: 1.5 },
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
