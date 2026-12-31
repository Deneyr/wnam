/**
 * Territories: which country or continent a biome belongs to.
 *   biome.z           id of a country or continent name (`pois`), or absent
 *   country.continent id of the continent this country belongs to, or absent
 * A biome is attached only once: to the country, which knows its continent, or directly to the continent.
 */
import { findBiome } from './biomes.js';
import { poiType } from './poi-types.js';

export const isTerritory = (poi) => Boolean(poi && poiType(poi.type).atlas);
export const isContinent = (poi) => poi?.type === 'continent';

/** From largest to smallest: [continent, country], [continent], [country] or []. */
export function territoryChain(pois, id) {
  const own = pois[id];
  if (!isTerritory(own)) return [];
  const parent = own.type === 'country' ? pois[own.continent] : null;
  return isContinent(parent) ? [parent, own] : [own];
}

const byName = (a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);
/** All the territories of a world, each continent followed by its countries; countries without a continent come last. */
export function listTerritories(world) {
  const all = Object.values(world.pois).filter(isTerritory).sort(byName);
  const countries = all.filter((p) => !isContinent(p));
  const within = (p) => (isContinent(world.pois[p.continent]) ? p.continent : null);
  return [
    ...all.filter(isContinent).flatMap((c) => [{ poi: c, depth: 0 }, ...countries.filter((p) => within(p) === c.id).map((poi) => ({ poi, depth: 1 }))]),
    ...countries.filter((p) => !within(p)).map((poi) => ({ poi, depth: 0 })),
  ];
}

/** Tints of the Territory tool, assigned in list order so that two neighbours can be told apart. */
const TONES = ['#d8432f', '#2276b8', '#e0a81e', '#7c4bb0', '#1f8a70', '#c4579a', '#5a6fd0', '#a8641e', '#3aa0b8', '#7d8a1f'];
export const territoryTones = (world) => new Map(listTerritories(world).map(({ poi }, i) => [poi.id, TONES[i % TONES.length]]));

/** Attaches biomes to a territory. id = null: to none. */
export const assignTerritory = (world, keys, id) => keys.map((key) => {
  const { z, ...biome } = world.biomes[key];
  return { path: ['biomes', key], value: id ? { ...biome, z: id } : biome };
});

/** Forgets a territory that disappears or changes nature: no biome or country may point to a name that no longer is one. */
export function unlinkTerritory(world, id, { biomes = true } = {}) {
  const countries = Object.values(world.pois).filter((p) => p.continent === id)
    .map(({ continent, ...poi }) => ({ path: ['pois', poi.id], value: poi }));
  return biomes ? [...countries, ...assignTerritory(world, Object.keys(world.biomes).filter((key) => world.biomes[key].z === id), null)] : countries;
}

/** Continent to suggest for a country placed here: the biome's, or the only one in the world. */
export function continentAt(world, q, r) {
  const [top] = territoryChain(world.pois, findBiome(world.biomes, q, r)?.biome.z);
  if (isContinent(top)) return top.id;
  const all = Object.values(world.pois).filter(isContinent);
  return all.length === 1 ? all[0].id : undefined;
}
