/**
 * Example 2: the Shards, a broken world.
 * Biomes placed freely in a sunflower pattern: channels one cell wide at the heart, widening towards the open sea. Impossible on a regular tiling.
 */
import { fits } from '../biomes.js';
import { createCampaign } from '../campaign.js';
import { DIRS, hexDisk, hexDistance, hexLine, worldToHex } from '../hex.js';
import { assignLand } from '../territories.js';
import { createWorld, placeBiome } from '../world.js';
import { addPoi, annotate, explore, hash, isLand, know, paint, run } from './tools.js';
import { tr } from '../i18n.js';

/** Three arms, from the heart outwards: [terrain, optional name]. */
const ARMS = [
  [['v', 'Braise'], ['v', 'Scorie'], ['v'], ['d', 'Sable-Rouge'], ['d', 'Mirage'], ['a'], ['a', 'Ocre'], ['d'], ['c', 'Dorsale'], ['c'], ['p', 'Dernier-Champ'], ['c'], ['p', 'Haleine'], ['p']],
  [['j', 'Racine'], ['j', 'Canopée'], ['j'], ['f', 'Sous-Bois'], ['m', 'Fange'], ['f'], ['f', 'Vieille-Écorce'], ['j'], ['p', 'Clairière'], ['f'], ['m', 'Brume-Basse'], ['m'], ['j', 'Liane-Perdue'], ['f']],
  [['n', 'Givre'], ['t', 'Aiguille'], ['n'], ['n', 'Silence'], ['t', 'Enclume'], ['t'], ['r', 'Cendre-Morte'], ['n'], ['n', 'Blanche'], ['t'], ['r', 'Ossuaire'], ['n'], ['t', 'Sentinelle'], ['r']],
];
const COUNT = 1 + ARMS.flat().length;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const TURN = (2 * Math.PI) / 3;
/** Distance from the heart to the nth shard: an exponent above 0.5 spreads the outer shards apart. */
const farOf = (n) => 7.4 * n ** 0.565;
const angleOf = (arm, far) => arm * TURN + 0.5 + far / 34; // axis of an arm, which spirals
/** Places by biome: [biome name, dq, dr, type, token name, description, settings]. */
const PLACES = [
  ['L’Œil', 0, 0, 'magic', 'La Faille', 'Le monde s’est brisé ici. Il continue de tomber.', { rank: 1 }],
  ['L’Œil', -2, 2, 'legend', 'Le Veilleur', 'Il compte les éclats. Il en manque un.', { secret: true }],
  ['Sable-Rouge', 1, 0, 'city', 'Karesh', 'Cité des tisseurs de voiles.'], ['Mirage', -1, 1, 'ruin', 'Palais sans portes'],
  ['Braise', 0, -1, 'dungeon', 'Fourneau du Premier'], ['Dorsale', 1, 1, 'village', 'Haut-Perchoir'], ['Haleine', 0, 1, 'port', 'Port du Bout'],
  ['Canopée', 1, -1, 'city', 'Sylvanes', 'Suspendue entre deux arbres-monde.'], ['Fange', 0, 0, 'camp', 'Radeau des contrebandiers'],
  ['Clairière', -1, 0, 'temple', 'Autel des Vents'], ['Liane-Perdue', 1, 0, 'ruin', 'Navire dans les arbres'], ['Brume-Basse', 0, 2, 'village', 'Pilotis'],
  ['Silence', 0, 0, 'capital', 'Neige-Reine', 'La seule ville que tous les éclats reconnaissent.', { obvious: true }],
  ['Enclume', 0, -1, 'dungeon', 'La Mine qui flotte'], ['Ossuaire', 0, 0, 'dungeon', 'Le Grand Squelette'], ['Aiguille', 1, 0, 'chasm', 'Pic du Pont-Brisé'],
  ['Clairière', 1, 1, 'npc', 'Oriaz, cartographe', 'Veut redessiner le monde d’avant.'], ['Cendre-Morte', 1, -1, 'enemy', 'Les Sans-Rive'],
  ['Liane-Perdue', -2, 1, 'npc', 'Mousse, naufragé'], ['Ocre', 0, 1, 'enemy', 'Pirates du vent'],
];

export function createEclats() {
  const world = createWorld(tr('Les Éclats'));
  const place = new Map(); // name → centre
  const centres = [];
  const armOf = new Map(); // centre cell → arm
  const put = (x, y, t, n, arm) => {
    const [q, r] = worldToHex(x, y);
    const spot = hexDisk(q, r, 5).sort((p, s) => hexDistance(p[0] - q, p[1] - r) - hexDistance(s[0] - q, s[1] - r))
      .find(([a, b]) => fits(world.biomes, a, b) && !hexDisk(a, b, 4).some((c) => isLand(world, ...c))); // at least one cell of water
    if (!spot) return;
    run(world, placeBiome(world, ...spot, t));
    centres.push(spot);
    armOf.set(spot.join(), arm);
    if (n) { world.biomes[spot.join()].n = tr(n); place.set(n, spot); }
  };
  put(0, 0, 'r', 'L’Œil');

  // Each shard joins the nearest arm; when an arm is full, the next one takes the rest.
  const rows = ARMS.map(() => []);
  for (let n = 1; n < COUNT; n++) {
    const far = farOf(n), turn = n * GOLDEN;
    const gap = (k) => Math.abs(Math.atan2(Math.sin(turn - angleOf(k, far)), Math.cos(turn - angleOf(k, far))));
    const arm = [0, 1, 2].filter((k) => rows[k].length < ARMS[k].length).sort((a, b) => gap(a) - gap(b))[0];
    rows[arm].push([Math.cos(turn) * far, Math.sin(turn) * far]);
  }
  for (let i = 0; i < ARMS[0].length; i++) ARMS.forEach((arm, k) => put(...rows[k][i], arm[i][0], arm[i][1], k));

  // Shallows: the old plateau, visible under the water around each shard.
  for (const [q, r] of centres) paint(world, hexDisk(q, r, 5).filter((c) => !isLand(world, ...c) && hash(...c, 9) > 0.15), 'h');

  // Debris: islets of one to three cells, thrown out to sea.
  const edge = farOf(COUNT);
  for (let i = 0; i < 80; i++) {
    const far = edge + 5 + hash(i, 3, 5) ** 2 * 30, turn = i * GOLDEN;
    const arm = [0, 1, 2].find((k) => Math.cos(turn - angleOf(k, far)) >= 0.5) ?? 0;
    const [q, r] = worldToHex(Math.cos(turn) * far, Math.sin(turn) * far);
    const cells = [[q, r], ...DIRS.slice(0, Math.floor(hash(i, 4, 5) * 3)).map(([a, b]) => [q + a, r + b])];
    if (cells.some(([a, b]) => hexDisk(a, b, 1).some((c) => isLand(world, ...c)))) continue;
    paint(world, cells, ['c', 'f', 't'][arm]);
  }
  // The Rift: a hole of water in the middle of the Eye, and a few natural bridges.
  const [eq, er] = place.get('L’Œil');
  paint(world, hexDisk(eq + 1, er - 1, 1).filter(([q, r]) => q !== eq || r !== er), 'l');
  /** Land bridge to the nearest neighbouring shard. */
  const bridge = (name, terrain) => {
    const from = place.get(name), away = ([q, r]) => hexDistance(q - from[0], r - from[1]);
    const to = centres.filter((c) => c !== from).sort((p, s) => away(p) - away(s))[0];
    paint(world, hexLine(...from, ...to).filter((c) => !isLand(world, ...c)), terrain);
    return to;
  };
  bridge('Canopée', 'f'); bridge('Silence', 't'); bridge('Mirage', 'c'); bridge('Ossuaire', 'r');
  const beyond = bridge('Clairière', 'f');

  for (const [biome, dq, dr, type, name, desc = '', extra = {}] of PLACES) {
    const [q, r] = place.get(biome);
    addPoi(world, [q + dq, r + dr], type, name, { desc, ...extra });
  }
  const label = (x, y, type, name) => addPoi(world, worldToHex(x, y), type, name);
  const whole = label(0, -edge - 12, 'continent', 'Les Éclats');
  // One country per arm; the Eye, in the middle, belongs to none.
  const lands = [['Bras de Feu', 'vdcpa'], ['Bras Vert', 'jfmp'], ['Bras Pâle', 'ntrx']].map(([name, terrains], k) => {
    const poi = label(Math.cos(angleOf(k, edge)) * edge * 0.72, Math.sin(angleOf(k, edge)) * edge * 0.72, 'country', name);
    return { poi, terrains };
  });
  const armAt = (q, r) => armOf.get(centres.reduce((best, c) => (hexDistance(q - c[0], r - c[1]) < hexDistance(q - best[0], r - best[1]) ? c : best)).join());
  Object.assign(world, assignLand(world, (q, r) => [whole.id, lands[armAt(q, r)]?.poi.id ?? null]));
  annotate(world, place.get('Haleine').map((v, i) => v + (i ? -2 : 1)), 'note', 'Le navire pirate arrive au 3e jour', '#7c4bb0', { author: 'MJ' });

  // Castaways, without the continent map: they know nothing of the rest of the world.
  const [q, r] = place.get('Liane-Perdue');
  const lost = createCampaign(world, tr('Les Naufragés'));
  lost.atlas = [];
  explore(lost, [[q - 2, r + 2], [q - 1, r + 1]], 1);
  annotate(lost, [q - 2, r + 2], 'token', 'Naufragés', '#e08a1e', { sight: 1, glimpse: 2 });
  annotate(lost, [q - 1, r + 1], 'note', 'Notre épave', '#2276b8');
  const [cq, cr] = place.get('Clairière');
  const crew = createCampaign(world, tr('L’équipage d’Oriaz'));
  explore(crew, [[cq, cr], ...hexLine(cq, cr, ...beyond).filter((_, i) => i % 2)], 3);
  know(world, crew, { 'Oriaz, cartographe': 2, 'Autel des Vents': 1 });
  annotate(crew, [cq, cr + 1], 'token', 'Équipage', '#2f8f5b', { sight: 3, glimpse: 3 });
  return { world, campaigns: [lost, crew] };
}
