/**
 * Tools. Adding a tool = adding an entry here and listing it in TOOLSETS.
 * A tool may define:
 *   brush(app, q, r)          preview under the cursor: { cells } or { biome }, plus color; or a token's ranges, { explore, glimpse }
 *   paint(app, cells, stroke, event, gesture) called continuously; stroke identifies the gesture, gesture keeps its state
 *   grips(app, q, r)          optional: does paint have anything to do from this cell? If not, dragging moves the map
 *   click(app, q, r)          called on a plain click
 * help speaks to the GM (French "tu"); a tool for players also has playerHelp (French "vous").
 */
import { cellToChunk, chunkCenter } from '../core/chunks.js';
import { biomeCells, findSpot, fits } from '../core/biomes.js';
import { FOG, pawnReach, setFog } from '../core/campaign.js';
import { hexDisk, hexToWorld } from '../core/hex.js';
import { randomId } from '../core/ids.js';
import { poiType } from '../core/poi-types.js';
import { GROUND, SEA, groundOf, terrainByCode } from '../core/terrain.js';
import { fillTerritory, paintTerritory } from '../core/territories.js';
import { createPoi, paintCells, placeBiome, putPoi, recolorBiome, removeBiome, terrainAt } from '../core/world.js';
import { tr } from '../core/i18n.js';

const unique = (pairs) => [...new Map(pairs.map((p) => [p.join(), p])).values()];
/** Biome under the cursor, or failing that the same shape centred on the cursor. */
const biomeAround = (app, q, r) => { const here = app.biomeAt(q, r); return here ? [here.q, here.r] : [q, r]; };
/** Placing sea amounts to erasing. */
const biomeTerrain = (app) => (app.ui.terrain === SEA ? null : app.ui.terrain);
const BLOCKED = '#c8372d';
/** Cells under the brush. size: a radius, or 'biome'. */
const under = (app, cells, size) => (size === 'biome' ? unique(unique(cells.map((c) => biomeAround(app, ...c))).flatMap((c) => biomeCells(...c)))
  : unique(cells.flatMap(([q, r]) => hexDisk(q, r, size))));
const brushOf = (app, q, r, size, color) => (size === 'biome' ? { biome: biomeAround(app, q, r), color } : { cells: hexDisk(q, r, size), color });

/** A tool that places a point of interest of the type chosen in ui[option]. */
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

/** The party token as first created. */
export const NEW_PAWN = { kind: 'token', color: '#d8432f', sight: 2 };

export const TOOLS = {
  select: {
    name: tr('Sélection'), key: 'V', icon: 'hand', cursor: 'grab',
    help: tr('Glisse pour te déplacer, molette pour zoomer. Clique sur une case ou un lieu pour l’ouvrir, glisse un lieu ou un pion pour le bouger.'),
  },
  biome: {
    name: tr('Biome'), key: 'B', icon: 'hexagon', cursor: 'crosshair',
    help: tr('Pose un biome de 37 cases où tu veux. Maintiens Maj pour l’emboîter avec ses voisins. Glisse pour en poser plusieurs à la suite. Clique sur un biome existant pour changer son terrain.'),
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
      const run = (ops, q, r) => { if (app.editWorld(tr('Biome'), ops, stroke)) app.renderer.effect('biome', ...hexToWorld(q, r), colorOf(terrain)); };
      if (!gesture.mode) {
        // The first point decides the gesture: erase, recolour, or place and extend.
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
          // The next ones interlock with the first, on a regular tiling that starts from it.
          const [aq, ar] = gesture.anchor;
          const { a, b } = cellToChunk(q - aq, r - ar);
          const [cq, cr] = chunkCenter(a, b);
          if (fits(app.world.biomes, aq + cq, ar + cr)) run(placeBiome(app.world, aq + cq, ar + cr, terrain), aq + cq, ar + cr);
        } else if (here && gesture.mode === 'erase') run(removeBiome(app.world, here.key), here.q, here.r);
        else if (here && gesture.mode === 'recolor') run(recolorBiome(app.world, here.key, terrain), here.q, here.r);
      }
    },
  },
  /** Not on the rail: opened by "Move this biome". */
  move: {
    name: tr('Déplacer'), key: '', icon: 'hexagon', cursor: 'grabbing',
    help: tr('Clique là où poser le biome. Ses lieux et ses retouches le suivent. Maj : l’emboîter avec ses voisins. Échap : annuler.'),
    spot: (app, q, r) => findSpot(app.world.biomes, q, r, { magnet: app.magnet, ignore: app.carried }),
    brush(app, q, r) {
      const spot = TOOLS.move.spot(app, q, r);
      return { biome: spot ?? [q, r], color: spot ? '#ffc454' : BLOCKED };
    },
    click: (app, q, r) => app.dropBiome(TOOLS.move.spot(app, q, r)),
  },
  cell: {
    name: tr('Case'), key: 'C', icon: 'brush', cursor: 'crosshair',
    help: tr('Retouche case par case pour dessiner une côte, un lac ou une crique. « Terrain du biome » annule la retouche.'),
    brush: (app, q, r) => ({ cells: hexDisk(q, r, app.ui.size), color: colorOf(app.ui.terrain) }),
    paint(app, cells, stroke) {
      const list = under(app, cells, app.ui.size);
      if (app.editWorld(tr('Cases'), paintCells(app.world, list, app.ui.terrain), stroke) && list.length < 30) {
        for (const [q, r] of list) app.renderer.effect('cell', ...hexToWorld(q, r));
      }
    },
  },
  poi: placing({
    name: tr('Lieu'), key: 'L', icon: 'castle', option: 'poiType',
    help: tr('Choisis un type, puis clique sur la carte. Un lieu ne se déplace qu’ici, en mode Monde.'),
  }),
  character: placing({
    name: tr('Personnage'), key: 'P', icon: 'user', option: 'characterType',
    help: tr('Pose un PNJ ou un ennemi. En mode Campagne, tu pourras le déplacer pour chaque groupe séparément. Un groupe ne le voit qu’à portée de son pion.'),
  }),
  label: {
    name: tr('Nom'), key: 'N', icon: 'type', cursor: 'text',
    help: tr('Clique sur la carte, puis écris le nom. Les groupes voient les continents et les pays en dézoomant, sauf ceux que tu gardes secrets.'),
    brush: (app, q, r) => ({ cells: [[q, r]], color: '#ffffff' }),
    click(app, q, r) {
      const poi = createPoi(q, r, app.ui.labelType);
      app.editWorld(tr('Nom'), putPoi(poi));
      app.select({ kind: 'poi', id: poi.id, fresh: true });
    },
  },
  territory: {
    name: tr('Territoire'), key: 'T', icon: 'flag', cursor: 'crosshair',
    help: tr('Une case a un continent et un pays, chacun sa couleur. « Remplir » s’arrête à la mer, aux hauts-fonds, aux archipels et aux pics infranchissables. Pour découper un pays, trace sa frontière au pinceau, puis remplis l’intérieur. Glisse pour te déplacer ; avec le pinceau, pars de la mer ou utilise le clic droit.'),
    brush(app, q, r) {
      const fill = app.ui.territoryMode === 'fill';
      return brushOf(app, q, r, fill ? 0 : app.ui.territorySize, app.territoryTone());
    },
    // Filling takes a click, so dragging is free to move the map. So it is with the brush, from the sea: nothing to paint there.
    grips: (app, q, r) => Boolean(app.territory) && app.ui.territoryMode === 'brush' && under(app, [[q, r]], app.ui.territorySize).some((c) => groundOf(terrainAt(app.world, ...c)) !== GROUND.SEA),
    paint(app, cells, stroke) {
      const { layer, id } = app.territory;
      app.editWorld(tr('Territoire'), paintTerritory(app.world, layer, under(app, cells, app.ui.territorySize), id), stroke);
    },
    click(app, q, r) {
      const { layer, id } = app.territory ?? {};
      if (!layer || app.ui.territoryMode === 'brush') return;
      const ops = fillTerritory(app.world, layer, q, r, id);
      if (ops) app.editWorld(tr('Remplissage'), ops);
      else app.notify(tr('Clique sur une terre : il n’y a rien à remplir en mer.'));
    },
  },
  fog: {
    name: tr('Brouillard'), key: 'F', icon: 'cloud-fog', cursor: 'crosshair',
    help: tr('Peins ce que le groupe connaît. « Terrain seul » montre les cases sans les lieux. Maintiens Alt pour cacher.'),
    brush: (app, q, r) => brushOf(app, q, r, app.ui.fogSize, '#ffffff'),
    paint(app, cells, stroke, event) {
      const list = under(app, cells, app.ui.fogSize);
      app.editCampaign(tr('Brouillard'), setFog(app.campaign, list, event.altKey ? FOG.UNKNOWN : app.ui.fogState), stroke);
    },
  },
  group: {
    name: tr('Groupe'), key: 'G', icon: 'users', cursor: 'crosshair',
    help: tr('Clique là où se trouve le groupe : son pion s’y pose, ou s’y déplace s’il est déjà sur la carte. Il y est posé, sans trajet ni cases comptées : pour le faire voyager, glisse-le en Vue du groupe.'),
    brush: (app, q, r) => pawnReach({ ...(app.groupPawn ?? NEW_PAWN), q, r }),
    click: (app, q, r) => app.placeGroup(q, r),
  },
  annotation: {
    name: tr('Annotation'), key: 'A', icon: 'sticky-note', cursor: 'copy',
    help: tr('Clique pour poser une note ou un pion libre (monture, repère, allié…). Un pion se glisse ensuite d’une case à l’autre avec l’outil Sélection.'),
    playerHelp: tr('Cliquez pour poser une note ou un pion libre (monture, repère, allié…). Un pion se glisse ensuite d’une case à l’autre avec l’outil Sélection.'),
    brush: (app, q, r) => ({ cells: [[q, r]], color: app.ui.color }),
    click(app, q, r) {
      const ann = { id: randomId(), q, r, kind: app.ui.annotationKind, text: '', color: app.ui.color, author: app.userName };
      app.putAnnotation(ann);
      app.select({ kind: 'annotation', id: ann.id, fresh: true });
    },
  },
  ping: {
    name: tr('Signal'), key: 'P', icon: 'circle-dot', cursor: 'crosshair',
    help: tr('Clique pour attirer l’attention de toute la table sur un endroit. Rien n’est enregistré. Sans changer d’outil : Alt + clic, sauf avec Brouillard.'),
    playerHelp: tr('Cliquez pour attirer l’attention de toute la table sur un endroit. Rien n’est enregistré. Sans changer d’outil : Alt + clic.'),
    click: (app, q, r) => app.ping(q, r),
  },
};

export const TOOLSETS = {
  world: ['select', 'biome', 'cell', 'poi', 'character', 'label', 'territory', 'annotation'],
  campaign: ['select', 'group', 'fog', 'annotation', 'ping'],
  player: ['select', 'annotation', 'ping'],
};

const colorOf = (code) => (code === null ? '#ffffff' : terrainByCode(code).color);
