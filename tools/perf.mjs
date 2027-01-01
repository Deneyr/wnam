/**
 * Measures smoothness in the real site, on a very dense world: npm run perf
 * Run it before and after any change to js/render. A trial isolated from the site has already led to a wrong conclusion.
 */
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const server = await serve(0);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForTimeout(500);
console.table(await page.evaluate(async () => {
  const { createWorld } = await import('/js/core/world.js');
  const { chunkCenter } = await import('/js/core/chunks.js');
  const { biomeKey } = await import('/js/core/biomes.js');
  const { Renderer } = await import('/js/render/renderer.js');
  const { createGodScene } = await import('/js/render/scene.js');
  const world = createWorld('Mesure');
  const codes = 'pfjmctndvr';
  for (let a = -35; a <= 35; a++) for (let b = -35; b <= 35; b++) {
    if ((a * 13 + b * 7 + 9999) % 9) world.biomes[biomeKey(...chunkCenter(a, b))] = { t: codes[(a * 7 + b * 3 + 990) % 10] };
  }
  // Nine countries in blocks, so that borders are measured too.
  const { createPoi } = await import('/js/core/world.js');
  const lands = Array.from({ length: 9 }, () => createPoi(0, 0, 'country'));
  for (const p of lands) world.pois[p.id] = p;
  const { assignLand, territoryTones } = await import('/js/core/territories.js');
  const mainland = createPoi(0, 0, 'continent');
  world.pois[mainland.id] = mainland;
  Object.assign(world, assignLand(world, (q, r) => [mainland.id, lands[(((Math.floor(q / 45) % 3) + 3) % 3) * 3 + (((Math.floor(r / 45) % 3) + 3) % 3)].id]));
  // A token and a name in every biome: far more than a real world, to measure how they are laid out.
  const crowd = { ...world.pois };
  for (const key of Object.keys(world.biomes)) {
    const [q, r] = key.split(',').map(Number), poi = { ...createPoi(q, r, ['city', 'port', 'npc', 'capital'][Math.abs(q * 3 + r) % 4]), name: `Lieu ${key}`, rank: 2 };
    crowd[poi.id] = poi;
  }
  const alone = world.pois;
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;inset:0;z-index:99';
  document.body.append(root);
  const renderer = new Renderer(root);
  await new Promise((ok) => setTimeout(ok, 100));
  renderer.setScene(createGodScene(() => world, () => null));
  const rows = [];
  // Then again with the Territory tool open.
  // Finally the parchment map, up to its closest setting.
  for (const [s, tool, old, many] of [1.5, 2.8, 4, 6, 10, 14, 26].map((s) => [s, false]).concat([[1.5, true], [4, true], [10, true], [14, true], [0.8, false, true], [1.5, false, true], [4, false, true], [3, false, false, true], [6, false, false, true], [14, false, false, true]])) {
    world.pois = many ? crowd : alone;
    world.parchment = old; world.overview = old && s > 2 ? s : undefined;
    renderer.zones = tool ? { tones: territoryTones(world), active: 'countries' } : null;
    renderer.camera.jumpTo({ x: 0, y: 0, s }); renderer.invalidate();
    await new Promise((ok) => setTimeout(ok, 300));
    const times = [];
    let last = 0;
    await new Promise((done) => {
      renderer.onFrame = () => {
        const now = performance.now();
        if (last) times.push(now - last);
        last = now;
        if (times.length > 24) { renderer.onFrame = () => {}; done(); } else { renderer.camera.panBy(6, 3); renderer.invalidate(); }
      };
      renderer.invalidate();
    });
    rows.push({ 'px par case': s, territoires: tool ? 'oui' : '', parchemin: old ? 'oui' : '', pions: many ? 'oui' : '', dessiné: `${renderer.stats.count} ${renderer.stats.unit}`, 'ms par image': Math.round(times.sort((x, y) => x - y)[12]), 'la pire': Math.round(times.at(-1)) });
  }
  return rows;
}));
await browser.close();
server.close();
process.exit();
