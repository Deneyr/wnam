/** Tools shared by the browser tests: real Chrome, real CSP, site served from a subfolder as on GitHub Pages. */
import { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from '../tools/serve.mjs';

const BASE = '/hexmonde/';
let server, browser;
export let url;

export function setup() {
  before(async () => {
    server = await serve(0, BASE);
    url = `http://localhost:${server.address().port}${BASE}`;
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  });
  // A page left open keeps drawing: each test would slow down the next ones, up to their time limit.
  afterEach(async () => { for (const context of browser.contexts()) await context.close(); });
  after(async () => { await browser?.close(); server?.closeAllConnections(); server?.close(); });
}

/** A blank browser. Any page error, CSP violation included, makes the test fail through page.errors. */
export async function newPage({ prepare, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: 'fr-FR', ...options });
  // The browser may tell which keyboard the computer has: the shortcuts would change from one computer to the next.
  await context.addInitScript(() => Object.defineProperty(navigator, 'keyboard', { value: undefined }));
  await prepare?.(context);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.stack));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  return page;
}
export const noErrors = (...pages) => { for (const p of pages) assert.deepEqual(p.errors, []); };

/** Contents of the local library. */
export const documents = (page) => page.evaluate(() => new Promise((ok) => {
  const open = indexedDB.open('hexmonde');
  open.onsuccess = () => { const all = open.result.transaction('documents').objectStore('documents').getAll(); all.onsuccess = () => { open.result.close(); ok(all.result); }; };
}));
export const world = async (page) => (await documents(page)).find((d) => d.biomes);
export const campaign = async (page, name) => (await documents(page)).find((d) => d.fog && (!name || d.name === name));
/** For newPage({ prepare }): records the names written on the map. */
export const spyNames = async (context) => { await context.addInitScript(() => { const f = CanvasRenderingContext2D.prototype.fillText; window.written = new Set(); CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { window.written.add(t); return f.call(this, t, ...a); }; }); };
/** Names written by the last drawing: nudges the map to get a whole new one. */
export async function namesOnMap(page) {
  await page.evaluate(() => window.written.clear());
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
  return page.evaluate(() => [...window.written]);
}
export const settle = (page, ms = 650) => page.waitForTimeout(ms); // lets the deferred save go through

export async function newWorld(page, name = 'Test') {
  await page.goto(url);
  await page.click('text=Nouveau monde');
  await page.fill('#ask-text', name);
  await page.click('dialog button:has-text("Créer")');
  await page.waitForSelector('.rail .tool');
  await settle(page, 300);
}
export async function newGroup(page, name = 'Les Loups') {
  await page.click('.topbar >> text=Campagne');
  await page.fill('#ask-text', name);
  await page.click('dialog button:has-text("Créer")');
  await page.waitForSelector('.rail .tool:has-text("Brouillard")'); // opened only once the party is written to disk
}
export async function openDemo(page) {
  await page.goto(url);
  await page.click('.examples button >> nth=0');
  await page.waitForSelector('.rail .tool');
  await settle(page, 900);
}
export async function drag(page, [x, y], [dx, dy]) {
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up();
  await arrived(page);
  await settle(page);
}
/** The party token walks to its cell; the GM learns what is there once it has arrived. */
export const arrived = (page) => page.waitForFunction(() => document.querySelector('#reveal').dataset.kind !== 'going');
/** On-screen centre of cell (q, r) in a new world (scale 22, origin at the centre). */
export async function cell(page, q, r) {
  const box = await page.locator('#map').boundingBox();
  return [box.x + box.width / 2 + 33 * q, box.y + box.height / 2 + Math.sqrt(3) * 22 * (r + q / 2)];
}
