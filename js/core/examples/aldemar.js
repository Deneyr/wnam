/**
 * Example 1: Aldémar, a natural continent.
 * Interlocking biomes, coasts retouched cell by cell, a mountain range, rivers, a lake and a consistent climate.
 */
import { CHUNK_CELLS, chunkCell, chunkCenter, chunkKey } from '../chunks.js';
import { biomeCells, biomeKey, findBiome, findSpot } from '../biomes.js';
import { assignLand } from '../territories.js';
import { createCampaign } from '../campaign.js';
import { hexDisk, hexLine, hexToWorld, worldToHex } from '../hex.js';
import { NO_TOUCH, createWorld, placeBiome, terrainAt } from '../world.js';
import { addPoi, annotate, explore, fbm, hash, isLand, know, landNear, paint, run, spread } from './tools.js';
import { tr } from '../i18n.js';

/** Land masses: [x, y, radius, strength]. A negative strength carves a gulf. */
const MASSES = [
  [-8, -14, 58, 1], [58, -34, 42, 0.9], [-62, 12, 40, 0.9], [42, 34, 40, 0.95], [92, -8, 26, 0.7], [-34, 52, 26, 0.75],
  [2, 48, 24, -0.75], [-26, -66, 20, -0.5], [100, 40, 16, -0.4],
  [-112, -48, 22, 0.95], [-96, -66, 14, 0.7], [112, 78, 24, 0.95], [88, 92, 14, 0.7], [-84, 92, 15, 0.9], [138, 40, 9, 0.85], [10, 88, 10, 0.85],
];
/** Ridge line of the Spine. */
const RIDGE = [[-52, -30], [-30, -22], [-8, -26], [16, -16], [38, -22], [60, -14], [80, -24]];
const RIVERS = [
  [[-18, -20], [-24, -4], [-20, 10], [-30, 22], [-24, 34], [-14, 46]],
  [[18, -12], [24, 4], [18, 16], [24, 28], [16, 38], [12, 50]],
  [[46, -20], [50, -36], [44, -50], [50, -64], [48, -84]],
];
const LAKE = [24, 4, 3.4];

/** Archipelagos, offshore. */
const ISLES = [[-70, 62], [-77, 70], [-66, 74], [128, 8], [136, 16], [-48, -72]];

/** Biome names, placed near a point. */
const REGIONS = [
  [-66, 8, 'Marches de l’Ouest'], [-6, -46, 'Lande des Géants'], [-30, 14, 'Val-Clair'], [40, 30, 'Pays de Sel'], [62, -14, 'La Gueule'],
  [58, -52, 'Bois-Givré'], [-38, 50, 'Les Roselières'], [90, -2, 'Côte des Brisants'], [2, 14, 'Grand-Plaine'], [112, 78, 'Île-aux-Corbeaux'],
  [-112, -48, 'Terre-Gelée'], [-34, -24, 'Dents du Roi'],
];
const PLACES = [
  [-16, 26, 'capital', 'Aldéria', 'Capitale du royaume, bâtie sur les deux rives de la Claire.'],
  [6, 34, 'port', 'Port-Brume', 'On y trouve de tout, sauf la vérité.'],
  [-68, 16, 'city', 'Hauteroche'], [56, -58, 'city', 'Fort-Givre'], [94, 2, 'port', 'Brisevent'], [44, 48, 'city', 'Saltemarche'],
  [-32, 6, 'village', 'Clairgué', 'Un gué, une auberge, et trop de questions.'], [-44, 18, 'village', 'Ormeval'], [30, 10, 'village', 'Sombrelac'],
  [-20, -14, 'dungeon', 'Mine d’Orkhal', 'Abandonnée depuis que les mineurs ont creusé trop bas.'], [64, -18, 'dungeon', 'La Forge éteinte'],
  [-112, -50, 'dungeon', 'Crypte de givre'], [-10, -48, 'ruin', 'Cercle des Géants'], [112, 80, 'temple', 'Temple aux mille plumes'],
  [-38, 54, 'camp', 'Camp des passeurs'], [20, -20, 'chasm', 'Col du Vent'], [48, 24, 'ruin', 'Colonnes de sel'], [138, 40, 'magic', 'Récif chantant'],
];
const PEOPLE = [
  [-30, 9, 'npc', 'Maëlle la passeuse', 'Connaît chaque gué du royaume.'], [-26, -4, 'enemy', 'Meute de l’Échine'],
  [62, -12, 'legend', 'Vharn, dragon de cendre', '', true], [-50, 6, 'npc', 'Marchand égaré'], [40, 40, 'enemy', 'Pillards du sel'],
];

/** Seats from which the realms spread: [x, y, head start]. The Giants' moor answers to no country. */
const SEATS = {
  vael: [[-68, 16, 0], [-16, 26, 0], [6, 34, 8]], orm: [[56, -58, 0], [40, -44, 0]], salt: [[44, 48, 0], [48, 24, 0]],
  shore: [[94, 2, 0]], giants: [[-10, -48, 0]], north: [[-112, -50, 0]], isle: [[108, 84, 0]],
};
/** What it costs a realm to cross a cell of this terrain. Rivers and ranges make the borders. */
const TOLL = { l: 26, x: 60, t: 7, n: 2.4, v: 5, m: 2, c: 1.5, f: 1.3, j: 1.6 };

const toRidge = (x, y) => Math.min(...RIDGE.slice(1).map(([x1, y1], i) => {
  const [x0, y0] = RIDGE[i];
  const u = Math.max(0, Math.min(1, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2)));
  return Math.hypot(x - x0 - u * (x1 - x0), y - y0 - u * (y1 - y0));
}));

/** Positive: land. Around zero: the shoreline. */
function height(x, y) {
  const wx = x + (fbm(x / 26, y / 26, 5) - 0.5) * 26, wy = y + (fbm(x / 26, y / 26, 9) - 0.5) * 26;
  let h = -0.42;
  for (const [mx, my, r, w] of MASSES) h += w * Math.exp(-((wx - mx) ** 2 + (wy - my) ** 2) / (r * r));
  return h + (fbm(x / 13, y / 13, 21) - 0.5) * 0.3;
}

function climate(x, y, a, b) {
  const ridge = toRidge(x, y) + (fbm(x / 20, y / 20, 33) - 0.5) * 10;
  const cold = -y / 70 + (fbm(x / 40, y / 40, 40) - 0.5) * 0.7;
  const wet = fbm(x / 34, y / 34, 51) + (x < 10 ? 0.08 : -0.1);
  if (Math.hypot(x - 63, y + 14) < 11) return 'v';
  if (toRidge(x, y) < 2.6 && hash(a, b, 13) > 0.35) return 'x'; // the heart of the Spine can only be crossed through its passes
  if (ridge < 6.5) return cold > 0.42 ? 'n' : 't';
  if (cold > 0.66) return 'n';
  if (ridge < 13) return hash(a, b, 7) > 0.5 ? 'c' : 'f';
  if (x > 24 && y > 12) return wet < 0.46 ? 'd' : wet < 0.54 ? 'a' : 'c';
  if (y > 36) return wet > 0.5 ? 'm' : 'j';
  if (y > 60) return 'j';
  if (Math.hypot(x + 8, y + 48) < 9) return 'r';
  return wet > 0.6 ? 'f' : wet > 0.47 ? 'p' : wet > 0.4 ? 'c' : 'f';
}

export function createAldemar() {
  const world = createWorld(tr('Aldémar'));
  for (const [a, b] of hexDisk(0, 0, 17)) {
    const [x, y] = hexToWorld(...chunkCenter(a, b));
    const t = climate(x, y, a, b);
    let land = 0;
    const codes = Array.from({ length: CHUNK_CELLS }, (_, i) => {
      const e = height(...hexToWorld(...chunkCell(a, b, i)));
      if (e > 0) land++;
      return e > 0 ? t : e > -0.07 ? 'h' : 'o';
    });
    const whole = land > CHUNK_CELLS / 2;
    const touches = codes.map((c) => (c === (whole ? t : 'o') ? '.' : c)).join('');
    if (touches !== NO_TOUCH) world.cells[chunkKey(a, b)] = touches;
    if (whole) world.biomes[biomeKey(...chunkCenter(a, b))] = { t };
  }
  for (const river of RIVERS) paint(world, meander(river).filter((c) => isLand(world, ...c)), 'l');
  paint(world, hexDisk(...worldToHex(LAKE[0], LAKE[1]), 4).filter(([q, r]) => {
    const [x, y] = hexToWorld(q, r);
    return Math.hypot(x - LAKE[0], (y - LAKE[1]) * 1.2) < LAKE[2] * (0.75 + fbm(x / 3, y / 3, 60) * 0.7);
  }), 'l');

  for (const [x, y, n] of REGIONS) { const found = findBiome(world.biomes, ...landNear(world, x, y)); if (found) found.biome.n = tr(n); }
  for (const [x, y, type, name, desc = ''] of PLACES) addPoi(world, landNear(world, x, y), type, name, { desc, ...(type === 'capital' && { obvious: true }) });
  for (const [x, y, type, name, desc = '', secret = false] of PEOPLE) {
    addPoi(world, landNear(world, x, y), type, name, { desc, secret, ...(secret && { note: 'Secret : le groupe ne le voit que si tu le montres.' }) });
  }
  for (const [x, y] of ISLES) {
    const spot = findSpot(world.biomes, ...worldToHex(x, y));
    if (spot && biomeCells(...spot).every((c) => !isLand(world, ...c))) run(world, placeBiome(world, ...spot, 'i'));
  }
  const label = (x, y, type, name) => ({ x, y, poi: addPoi(world, landNear(world, x, y), type, name) });
  const continents = [label(6, -2, 'continent', 'Aldémar'), label(-112, -56, 'continent', 'Norrhal'), label(108, 84, 'continent', 'Ysmère')];
  const countries = [label(-56, 4, 'country', 'Royaume de Vael'), label(50, -44, 'country', 'Marches d’Orm'), label(46, 36, 'country', 'Ligue du Sel'), label(92, 10, 'country', 'Franc-Rivage')];
  const [main, north, isle] = continents.map((l) => l.poi.id);
  const [vael, orm, salt, shore] = countries.map((l) => l.poi.id);
  /** Uneven ground makes a border wind; land near the coast costs more, so that a border settles in a neck of land. */
  const toll = (q, r) => {
    const code = terrainAt(world, q, r);
    if (!isLand(world, q, r) && code !== 'l') return Infinity;
    const [x, y] = hexToWorld(q, r);
    return (TOLL[code] ?? 1) * Math.exp((fbm(x / 12, y / 12, 80) - 0.5) * 5) + 40 * Math.max(0, 0.2 - height(x, y));
  };
  // Ysmère is surrounded by the sea; Norrhal holds to Aldémar by a neck of land.
  const owners = { north: [north, null], isle: [isle, null], vael: [main, vael], orm: [main, orm], salt: [main, salt], shore: [main, shore], giants: [main, null] };
  const ownerAt = spread(Object.entries(SEATS).flatMap(([name, seats]) => seats.map(([x, y, start]) => [...landNear(world, x, y), owners[name], start])), toll);
  Object.assign(world, assignLand(world, (q, r) => ownerAt(q, r) ?? [main, null]));
  annotate(world, landNear(world, -26, 0), 'note', 'Embuscade prévue ici', '#7c4bb0', { author: 'MJ' });

  const at = (x, y) => landNear(world, x, y);
  const first = createCampaign(world, tr('Les Corbeaux gris'));
  first.atlas = [main]; // of Norrhal and Ysmère, these know nothing: the land north-west is lost in the fog
  explore(first, [at(-44, 18), at(-39, 14), at(-35, 9), at(-32, 6), at(-28, 12), at(-23, 17), at(-19, 23)], 2);
  know(world, first, { Ormeval: 2, Clairgué: 2, 'Maëlle la passeuse': 1 });
  annotate(first, at(-29, 7), 'token', 'Corbeaux', '#d8432f', { sight: 3 });
  annotate(first, at(-38, 18), 'note', 'L’aubergiste ment sur la mine', '#2276b8');
  const second = createCampaign(world, tr('La Compagnie du sel'));
  explore(second, [at(44, 48), at(44, 42), at(42, 36), at(46, 30)], 2);
  know(world, second, { Saltemarche: 2 });
  annotate(second, at(45, 31), 'token', 'Compagnie', '#2f8f5b', { sight: 2, glimpse: 2 });
  return { world, campaigns: [first, second] };
}

/** Turns a few points into a winding river, cell by cell. */
function meander(points) {
  const cells = [];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    let last = cells.at(-1) ?? worldToHex(x0, y0);
    for (let k = 1; k <= 4; k++) {
      const u = k / 4, bend = k === 4 ? 0 : (fbm(i * 3.7 + k, x0 / 9, 70) - 0.5) * 9;
      const next = worldToHex(x0 + (x1 - x0) * u - ((y1 - y0) / 16) * bend, y0 + (y1 - y0) * u + ((x1 - x0) / 16) * bend);
      cells.push(...hexLine(...last, ...next));
      last = next;
    }
  }
  return cells;
}
