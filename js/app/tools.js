/**
 * Outils. Ajouter un outil = ajouter une entrée ici et la citer dans TOOLSETS.
 * Un outil peut définir :
 *   brush(app, q, r)          aperçu sous le curseur : { cells } ou { biome }, plus color
 *   paint(app, cells, stroke, event, gesture) appelé en continu ; stroke identifie le geste, gesture garde son état
 *   click(app, q, r)          appelé au clic simple
 * help s'adresse au MJ (tutoyé) ; un outil des joueurs a aussi playerHelp (vouvoyé).
 */
import { cellToChunk, chunkCenter } from '../core/chunks.js';
import { biomeCells, findSpot, fits } from '../core/biomes.js';
import { FOG, setFog } from '../core/campaign.js';
import { hexDisk, hexToWorld } from '../core/hex.js';
import { randomId } from '../core/ids.js';
import { poiType } from '../core/poi-types.js';
import { SEA, terrainByCode } from '../core/terrain.js';
import { assignTerritory, continentAt } from '../core/territories.js';
import { createPoi, paintCells, placeBiome, putPoi, recolorBiome, removeBiome } from '../core/world.js';

const unique = (pairs) => [...new Map(pairs.map((p) => [p.join(), p])).values()];
/** Biome sous le curseur, ou à défaut la même forme centrée sur le curseur. */
const biomeAround = (app, q, r) => { const here = app.biomeAt(q, r); return here ? [here.q, here.r] : [q, r]; };
/** Poser de la mer revient à effacer. */
const biomeTerrain = (app) => (app.ui.terrain === SEA ? null : app.ui.terrain);
const BLOCKED = '#c8372d';
const under = (cells, size) => unique(cells.flatMap(([q, r]) => hexDisk(q, r, size)));

/** Outil qui pose un point d'intérêt du type choisi dans ui[option]. */
const placing = ({ option, ...tool }) => ({
  ...tool, cursor: 'copy',
  brush: (app, q, r) => ({ cells: [[q, r]], color: poiType(app.ui[option]).tone }),
  click(app, q, r) {
    const poi = createPoi(q, r, app.ui[option]);
    app.editWorld(tool.name, putPoi(poi));
    app.renderer.effect('cell', ...hexToWorld(q, r));
    app.select({ kind: 'poi', id: poi.id, fresh: true });
  },
});

/** Pion du groupe tel qu'il est créé. */
export const NEW_PAWN = { kind: 'token', color: '#d8432f', sight: 2 };

export const TOOLS = {
  select: {
    name: 'Sélection', key: 'V', icon: 'hand', cursor: 'grab',
    help: 'Glisse pour te déplacer, molette pour zoomer. Clique sur une case ou un lieu pour l’ouvrir, glisse un lieu ou un pion pour le bouger.',
  },
  biome: {
    name: 'Biome', key: 'B', icon: 'hexagon', cursor: 'crosshair',
    help: 'Pose un biome de 37 cases où tu veux. Maintiens Maj pour l’emboîter avec ses voisins. Glisse pour en poser plusieurs à la suite. Clique sur un biome existant pour changer son terrain.',
    brush(app, q, r) {
      const terrain = biomeTerrain(app);
      const here = app.biomeAt(q, r);
      if (here) return { biome: [here.q, here.r], color: colorOf(terrain) };
      if (terrain === null) return { cells: [[q, r]], color: '#ffffff' };
      const spot = findSpot(app.world.biomes, q, r, { magnet: app.magnet });
      return spot ? { biome: spot, color: colorOf(terrain) } : { biome: [q, r], color: BLOCKED };
    },
    paint(app, cells, stroke, event, gesture) {
      const terrain = biomeTerrain(app);
      const run = (ops, q, r) => { if (app.editWorld('Biome', ops, stroke)) app.renderer.effect('biome', ...hexToWorld(q, r), colorOf(terrain)); };
      if (!gesture.mode) {
        // Le premier point décide du geste : effacer, recolorer, ou poser et prolonger.
        const here = app.biomeAt(...cells[0]);
        if (terrain === null) gesture.mode = 'erase';
        else if (here && here.biome.t !== terrain) gesture.mode = 'recolor';
        else {
          const spot = here ? [here.q, here.r] : findSpot(app.world.biomes, ...cells[0], { magnet: event.shiftKey });
          if (!spot) { gesture.mode = 'none'; return; }
          if (!here) run(placeBiome(app.world, ...spot, terrain), ...spot);
          Object.assign(gesture, { mode: 'extend', anchor: spot });
        }
      }
      for (const [q, r] of cells) {
        const here = app.biomeAt(q, r);
        if (gesture.mode === 'extend') {
          if (here) continue;
          // Les suivants s'emboîtent avec le premier, sur un pavage régulier qui part de lui.
          const [aq, ar] = gesture.anchor;
          const { a, b } = cellToChunk(q - aq, r - ar);
          const [cq, cr] = chunkCenter(a, b);
          if (fits(app.world.biomes, aq + cq, ar + cr)) run(placeBiome(app.world, aq + cq, ar + cr, terrain), aq + cq, ar + cr);
        } else if (here && gesture.mode === 'erase') run(removeBiome(app.world, here.key), here.q, here.r);
        else if (here && gesture.mode === 'recolor') run(recolorBiome(app.world, here.key, terrain), here.q, here.r);
      }
    },
  },
  /** Sans place dans le rail : ouvert par « Déplacer ce biome ». */
  move: {
    name: 'Déplacer', key: '', icon: 'hexagon', cursor: 'grabbing',
    help: 'Clique là où poser le biome. Ses lieux et ses retouches le suivent. Maj : l’emboîter avec ses voisins. Échap : annuler.',
    spot: (app, q, r) => findSpot(app.world.biomes, q, r, { magnet: app.magnet, ignore: app.carried }),
    brush(app, q, r) {
      const spot = TOOLS.move.spot(app, q, r);
      return { biome: spot ?? [q, r], color: spot ? '#ffc454' : BLOCKED };
    },
    click: (app, q, r) => app.dropBiome(TOOLS.move.spot(app, q, r)),
  },
  cell: {
    name: 'Case', key: 'C', icon: 'brush', cursor: 'crosshair',
    help: 'Retouche case par case pour dessiner une côte, un lac ou une crique. « Terrain du biome » annule la retouche.',
    brush: (app, q, r) => ({ cells: hexDisk(q, r, app.ui.size), color: colorOf(app.ui.terrain) }),
    paint(app, cells, stroke) {
      const list = under(cells, app.ui.size);
      if (app.editWorld('Cases', paintCells(app.world, list, app.ui.terrain), stroke) && list.length < 30) {
        for (const [q, r] of list) app.renderer.effect('cell', ...hexToWorld(q, r));
      }
    },
  },
  poi: placing({
    name: 'Lieu', key: 'L', icon: 'castle', option: 'poiType',
    help: 'Choisis un type, puis clique sur la carte. Un lieu ne se déplace qu’ici, en mode Monde.',
  }),
  character: placing({
    name: 'Personnage', key: 'P', icon: 'user', option: 'characterType',
    help: 'Pose un PNJ ou un ennemi. En mode Campagne, tu pourras le déplacer pour chaque groupe séparément. Un groupe ne le voit qu’à portée de son pion.',
  }),
  label: {
    name: 'Nom', key: 'N', icon: 'type', cursor: 'text',
    help: 'Clique sur la carte, puis écris le nom. Les groupes voient les continents et les pays en dézoomant, sauf ceux que tu gardes secrets.',
    brush: (app, q, r) => ({ cells: [[q, r]], color: '#ffffff' }),
    click(app, q, r) {
      const poi = createPoi(q, r, app.ui.labelType);
      const continent = poi.type === 'country' && continentAt(app.world, q, r);
      if (continent) poi.continent = continent;
      app.editWorld('Nom', putPoi(poi));
      app.select({ kind: 'poi', id: poi.id, fresh: true });
    },
  },
  territory: {
    name: 'Territoire', key: 'T', icon: 'flag', cursor: 'crosshair',
    help: 'Choisis un pays ou un continent, puis peins les biomes qui en font partie. Un pays suit son continent : ne peins le continent que là où il n’y a pas de pays.',
    brush(app, q, r) {
      const here = app.biomeAt(q, r);
      return here ? { biome: [here.q, here.r], color: app.territoryTone(app.territory) } : { cells: [[q, r]], color: '#ffffff' };
    },
    paint(app, cells, stroke) {
      if (app.territory === undefined) return;
      const keys = [...new Set(cells.map((c) => app.biomeAt(...c)?.key).filter(Boolean))];
      app.editWorld('Territoire', assignTerritory(app.world, keys, app.territory), stroke);
    },
  },
  fog: {
    name: 'Brouillard', key: 'F', icon: 'cloud-fog', cursor: 'crosshair',
    help: 'Peins ce que le groupe connaît. « Terrain seul » montre les cases sans les lieux. Maintiens Alt pour cacher.',
    brush: (app, q, r) => (app.ui.fogSize === 'biome'
      ? { biome: biomeAround(app, q, r), color: '#ffffff' }
      : { cells: hexDisk(q, r, app.ui.fogSize), color: '#ffffff' }),
    paint(app, cells, stroke, event) {
      const list = app.ui.fogSize === 'biome' ? unique(unique(cells.map((c) => biomeAround(app, ...c))).flatMap((c) => biomeCells(...c))) : under(cells, app.ui.fogSize);
      app.editCampaign('Brouillard', setFog(app.campaign, list, event.altKey ? FOG.UNKNOWN : app.ui.fogState), stroke);
    },
  },
  group: {
    name: 'Groupe', key: 'G', icon: 'users', cursor: 'crosshair',
    help: 'Clique là où se trouve le groupe : son pion s’y pose, ou s’y déplace s’il est déjà sur la carte. Le site te propose alors de lever la brume autour.',
    brush: (app, q, r) => { const { sight, glimpse = 0 } = app.groupPawn ?? NEW_PAWN; return { cells: hexDisk(q, r, sight + glimpse), color: '#ffc454' }; },
    click: (app, q, r) => app.placeGroup(q, r),
  },
  annotation: {
    name: 'Annotation', key: 'A', icon: 'sticky-note', cursor: 'copy',
    help: 'Clique pour poser une note ou un pion libre (monture, repère, allié…). Un pion se glisse ensuite d’une case à l’autre avec l’outil Sélection.',
    playerHelp: 'Cliquez pour poser une note ou un pion libre (monture, repère, allié…). Un pion se glisse ensuite d’une case à l’autre avec l’outil Sélection.',
    brush: (app, q, r) => ({ cells: [[q, r]], color: app.ui.color }),
    click(app, q, r) {
      const ann = { id: randomId(), q, r, kind: app.ui.annotationKind, text: '', color: app.ui.color, author: app.userName };
      app.putAnnotation(ann);
      app.select({ kind: 'annotation', id: ann.id, fresh: true });
    },
  },
  ping: {
    name: 'Signal', key: 'P', icon: 'circle-dot', cursor: 'crosshair',
    help: 'Clique pour attirer l’attention de toute la table sur un endroit. Rien n’est enregistré.',
    playerHelp: 'Cliquez pour attirer l’attention de toute la table sur un endroit. Rien n’est enregistré.',
    click: (app, q, r) => app.ping(q, r),
  },
};

export const TOOLSETS = {
  world: ['select', 'biome', 'cell', 'poi', 'character', 'label', 'territory', 'annotation'],
  campaign: ['select', 'group', 'fog', 'annotation', 'ping'],
  player: ['select', 'annotation', 'ping'],
};

const colorOf = (code) => (code === null ? '#ffffff' : terrainByCode(code).color);
