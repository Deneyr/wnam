/**
 * Exemple 2 : les Éclats, un monde brisé.
 * Des biomes posés librement en tournesol : des chenaux d'une case au cœur, qui s'élargissent vers le large. Impossible sur un pavage régulier.
 */
import { fits } from '../biomes.js';
import { createCampaign } from '../campaign.js';
import { DIRS, hexDisk, hexDistance, hexLine, worldToHex } from '../hex.js';
import { createWorld, placeBiome } from '../world.js';
import { addPoi, annotate, explore, hash, isLand, know, paint, run } from './tools.js';

/** Trois bras, du cœur vers le large : [terrain, nom facultatif]. */
const ARMS = [
  [['v', 'Braise'], ['v', 'Scorie'], ['v'], ['d', 'Sable-Rouge'], ['d', 'Mirage'], ['a'], ['a', 'Ocre'], ['d'], ['c', 'Dorsale'], ['c'], ['p', 'Dernier-Champ'], ['c'], ['p', 'Haleine'], ['p']],
  [['j', 'Racine'], ['j', 'Canopée'], ['j'], ['f', 'Sous-Bois'], ['m', 'Fange'], ['f'], ['f', 'Vieille-Écorce'], ['j'], ['p', 'Clairière'], ['f'], ['m', 'Brume-Basse'], ['m'], ['j', 'Liane-Perdue'], ['f']],
  [['n', 'Givre'], ['t', 'Aiguille'], ['n'], ['n', 'Silence'], ['t', 'Enclume'], ['t'], ['r', 'Cendre-Morte'], ['n'], ['n', 'Blanche'], ['t'], ['r', 'Ossuaire'], ['n'], ['t', 'Sentinelle'], ['r']],
];
const COUNT = 1 + ARMS.flat().length;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const TURN = (2 * Math.PI) / 3;
/** Distance au cœur du n-ième éclat : l'exposant au-dessus de 0,5 écarte les éclats du bord. */
const farOf = (n) => 7.4 * n ** 0.565;
const angleOf = (arm, far) => arm * TURN + 0.5 + far / 34; // axe d'un bras, qui s'enroule
/** Lieux par biome : [nom du biome, dq, dr, type, nom du pion, description, réglages]. */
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
  const world = createWorld('Les Éclats');
  const place = new Map(); // nom → centre
  const centres = [];
  const armOf = new Map(); // case centrale → bras
  const put = (x, y, t, n, arm) => {
    const [q, r] = worldToHex(x, y);
    const spot = hexDisk(q, r, 5).sort((p, s) => hexDistance(p[0] - q, p[1] - r) - hexDistance(s[0] - q, s[1] - r))
      .find(([a, b]) => fits(world.biomes, a, b) && !hexDisk(a, b, 4).some((c) => isLand(world, ...c))); // au moins une case d'eau
    if (!spot) return;
    run(world, placeBiome(world, ...spot, t));
    centres.push(spot);
    armOf.set(spot.join(), arm);
    if (n) { world.biomes[spot.join()].n = n; place.set(n, spot); }
  };
  put(0, 0, 'r', 'L’Œil');

  // Chaque éclat rejoint le bras le plus proche ; quand un bras est complet, le suivant prend le reste.
  const rows = ARMS.map(() => []);
  for (let n = 1; n < COUNT; n++) {
    const far = farOf(n), turn = n * GOLDEN;
    const gap = (k) => Math.abs(Math.atan2(Math.sin(turn - angleOf(k, far)), Math.cos(turn - angleOf(k, far))));
    const arm = [0, 1, 2].filter((k) => rows[k].length < ARMS[k].length).sort((a, b) => gap(a) - gap(b))[0];
    rows[arm].push([Math.cos(turn) * far, Math.sin(turn) * far]);
  }
  for (let i = 0; i < ARMS[0].length; i++) ARMS.forEach((arm, k) => put(...rows[k][i], arm[i][0], arm[i][1], k));

  // Hauts-fonds : l'ancien plateau, visible sous l'eau autour de chaque éclat.
  for (const [q, r] of centres) paint(world, hexDisk(q, r, 5).filter((c) => !isLand(world, ...c) && hash(...c, 9) > 0.15), 'h');

  // Débris : des îlots d'une à trois cases, projetés au large.
  const edge = farOf(COUNT);
  for (let i = 0; i < 80; i++) {
    const far = edge + 5 + hash(i, 3, 5) ** 2 * 30, turn = i * GOLDEN;
    const arm = [0, 1, 2].find((k) => Math.cos(turn - angleOf(k, far)) >= 0.5) ?? 0;
    const [q, r] = worldToHex(Math.cos(turn) * far, Math.sin(turn) * far);
    const cells = [[q, r], ...DIRS.slice(0, Math.floor(hash(i, 4, 5) * 3)).map(([a, b]) => [q + a, r + b])];
    if (cells.some(([a, b]) => hexDisk(a, b, 1).some((c) => isLand(world, ...c)))) continue;
    paint(world, cells, ['c', 'f', 't'][arm]);
  }
  // La Faille : un trou d'eau au centre de l'Œil, et quelques ponts naturels.
  const [eq, er] = place.get('L’Œil');
  paint(world, hexDisk(eq + 1, er - 1, 1).filter(([q, r]) => q !== eq || r !== er), 'l');
  /** Pont de terre vers l'éclat voisin le plus proche. */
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
  // Un pays par bras ; L'Œil, au centre, n'appartient à aucun.
  const lands = [['Bras de Feu', 'vdcpa'], ['Bras Vert', 'jfmp'], ['Bras Pâle', 'ntrx']].map(([name, terrains], k) => {
    const poi = label(Math.cos(angleOf(k, edge)) * edge * 0.72, Math.sin(angleOf(k, edge)) * edge * 0.72, 'country', name);
    poi.continent = whole.id;
    return { poi, terrains };
  });
  for (const [key, biome] of Object.entries(world.biomes)) biome.z = key === place.get('L’Œil').join() ? whole.id : lands[armOf.get(key)].poi.id;
  annotate(world, place.get('Haleine').map((v, i) => v + (i ? -2 : 1)), 'note', 'Le navire pirate arrive au 3e jour', '#7c4bb0', { author: 'MJ' });

  // Des naufragés, sans carte des continents : ils ignorent tout du reste du monde.
  const [q, r] = place.get('Liane-Perdue');
  const lost = createCampaign(world, 'Les Naufragés');
  lost.atlas = false;
  explore(lost, [[q - 2, r + 2], [q - 1, r + 1]], 1);
  annotate(lost, [q - 2, r + 2], 'token', 'Naufragés', '#e08a1e', { sight: 1, glimpse: 2 });
  annotate(lost, [q - 1, r + 1], 'note', 'Notre épave', '#2276b8');
  const [cq, cr] = place.get('Clairière');
  const crew = createCampaign(world, 'L’équipage d’Oriaz');
  explore(crew, [[cq, cr], ...hexLine(cq, cr, ...beyond).filter((_, i) => i % 2)], 3);
  know(world, crew, { 'Oriaz, cartographe': 2, 'Autel des Vents': 1 });
  annotate(crew, [cq, cr + 1], 'token', 'Équipage', '#2f8f5b', { sight: 3, glimpse: 3 });
  return { world, campaigns: [lost, crew] };
}
