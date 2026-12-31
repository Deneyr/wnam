/**
 * Mesure la fluidité dans le vrai site, sur un monde très dense : npm run perf
 * À lancer avant et après toute modification de js/render. Un essai isolé hors du site a déjà mené à une fausse conclusion.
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
  // Neuf pays par blocs, pour que les frontières soient mesurées aussi.
  const { createPoi } = await import('/js/core/world.js');
  const lands = Array.from({ length: 9 }, () => createPoi(0, 0, 'country'));
  for (const p of lands) world.pois[p.id] = p;
  for (const [key, biome] of Object.entries(world.biomes)) {
    const [q, r] = key.split(',').map(Number);
    biome.z = lands[(((Math.floor(q / 45) % 3) + 3) % 3) * 3 + (((Math.floor(r / 45) % 3) + 3) % 3)].id;
  }
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;inset:0;z-index:99';
  document.body.append(root);
  const renderer = new Renderer(root);
  await new Promise((ok) => setTimeout(ok, 100));
  renderer.setScene(createGodScene(() => world, () => null));
  const rows = [];
  for (const s of [1.5, 2.8, 4, 6, 10, 14, 26]) {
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
    rows.push({ 'px par case': s, dessiné: `${renderer.stats.count} ${renderer.stats.unit}`, 'ms par image': Math.round(times.sort((x, y) => x - y)[12]) });
  }
  return rows;
}));
await browser.close();
server.close();
process.exit();
