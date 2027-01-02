/**
 * Golarion, the world of Pathfinder: a fan map, redrawn hex by hex. Its names and geography belong to Paizo Inc. and are NOT under
 * WNAM's MIT licence (assets/examples/LICENSE-golarion.txt). Its data stays in its own file, so that it can be removed in one go.
 * PAIZO_NOTICE is the wording required by Paizo's Community Use Policy: never translate nor shorten it.
 */
import { randomId } from '../ids.js';
import { currentLanguage } from '../i18n.js';
import { parseDocument } from '../schema.js';

export const PAIZO_NOTICE = "WNAM uses trademarks and/or copyrights owned by Paizo Inc., used under Paizo's Community Use Policy (paizo.com/communityuse). We are expressly prohibited from charging you to use or access this content. WNAM is not published, endorsed, or specifically approved by Paizo. For more information about Paizo Inc. and Paizo products, visit paizo.com.";

/** file: content of assets/examples/golarion.json. Like the other examples: new ids each time, names in the language of the page. */
export function createGolarion(file) {
  const world = parseDocument(file.world), party = parseDocument(file.campaign);
  const say = (text) => (text && currentLanguage() !== 'fr' ? file.en[text] ?? text : text);
  for (const poi of Object.values(world.pois)) { poi.name = say(poi.name); poi.desc = say(poi.desc); }
  for (const biome of Object.values(world.biomes)) if (biome.n) biome.n = say(biome.n);
  for (const note of Object.values(party.annotations)) { note.text = say(note.text); note.author = say(note.author); }
  Object.assign(world, { id: randomId(), name: say(world.name) });
  Object.assign(party, { id: randomId(), name: say(party.name), worldId: world.id, worldName: world.name });
  return { world, campaigns: [party] };
}