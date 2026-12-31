/**
 * Territoires : à quel pays ou continent appartient un biome.
 *   biome.z        identifiant d'un nom de pays ou de continent (`pois`), ou absent
 *   pays.continent identifiant du continent auquel ce pays appartient, ou absent
 * On ne rattache un biome qu'une fois : au pays, qui connaît son continent, ou directement au continent.
 */
import { findBiome } from './biomes.js';
import { poiType } from './poi-types.js';

export const isTerritory = (poi) => Boolean(poi && poiType(poi.type).atlas);
export const isContinent = (poi) => poi?.type === 'continent';

/** Du plus grand au plus petit : [continent, pays], [continent], [pays] ou []. */
export function territoryChain(pois, id) {
  const own = pois[id];
  if (!isTerritory(own)) return [];
  const parent = own.type === 'country' ? pois[own.continent] : null;
  return isContinent(parent) ? [parent, own] : [own];
}

const byName = (a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);
/** Tous les territoires d'un monde, chaque continent suivi de ses pays ; les pays sans continent à la fin. */
export function listTerritories(world) {
  const all = Object.values(world.pois).filter(isTerritory).sort(byName);
  const countries = all.filter((p) => !isContinent(p));
  const within = (p) => (isContinent(world.pois[p.continent]) ? p.continent : null);
  return [
    ...all.filter(isContinent).flatMap((c) => [{ poi: c, depth: 0 }, ...countries.filter((p) => within(p) === c.id).map((poi) => ({ poi, depth: 1 }))]),
    ...countries.filter((p) => !within(p)).map((poi) => ({ poi, depth: 0 })),
  ];
}

/** Teintes de l'outil Territoire, attribuées dans l'ordre de la liste pour que deux voisins se distinguent. */
const TONES = ['#d8432f', '#2276b8', '#e0a81e', '#7c4bb0', '#1f8a70', '#c4579a', '#5a6fd0', '#a8641e', '#3aa0b8', '#7d8a1f'];
export const territoryTones = (world) => new Map(listTerritories(world).map(({ poi }, i) => [poi.id, TONES[i % TONES.length]]));

/** Rattache des biomes à un territoire. id = null : à aucun. */
export const assignTerritory = (world, keys, id) => keys.map((key) => {
  const { z, ...biome } = world.biomes[key];
  return { path: ['biomes', key], value: id ? { ...biome, z: id } : biome };
});

/** Oublie un territoire qui disparaît ou change de nature : ni biome ni pays ne doit désigner un nom qui n'en est plus un. */
export function unlinkTerritory(world, id, { biomes = true } = {}) {
  const countries = Object.values(world.pois).filter((p) => p.continent === id)
    .map(({ continent, ...poi }) => ({ path: ['pois', poi.id], value: poi }));
  return biomes ? [...countries, ...assignTerritory(world, Object.keys(world.biomes).filter((key) => world.biomes[key].z === id), null)] : countries;
}

/** Continent à proposer pour un pays posé ici : celui du biome, ou le seul du monde. */
export function continentAt(world, q, r) {
  const [top] = territoryChain(world.pois, findBiome(world.biomes, q, r)?.biome.z);
  if (isContinent(top)) return top.id;
  const all = Object.values(world.pois).filter(isContinent);
  return all.length === 1 ? all[0].id : undefined;
}
