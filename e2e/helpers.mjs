/** Outils communs aux tests de navigateur : vrai Chrome, vraie CSP, site servi dans un sous-dossier comme sur GitHub Pages. */
import { after, before } from 'node:test';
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
  after(async () => { await browser?.close(); server?.closeAllConnections(); server?.close(); });
}

/** Un navigateur vierge. Toute erreur de page, violation de CSP comprise, fait échouer le test via page.errors. */
export async function newPage({ prepare, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, ...options });
  await prepare?.(context);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.stack));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  return page;
}
export const noErrors = (...pages) => { for (const p of pages) assert.deepEqual(p.errors, []); };

/** Contenu de la bibliothèque locale. */
export const documents = (page) => page.evaluate(() => new Promise((ok) => {
  const open = indexedDB.open('hexmonde');
  open.onsuccess = () => { const all = open.result.transaction('documents').objectStore('documents').getAll(); all.onsuccess = () => { open.result.close(); ok(all.result); }; };
}));
export const world = async (page) => (await documents(page)).find((d) => d.biomes);
export const campaign = async (page, name) => (await documents(page)).find((d) => d.fog && (!name || d.name === name));
export const settle = (page, ms = 650) => page.waitForTimeout(ms); // laisse passer la sauvegarde différée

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
  await page.waitForSelector('.rail .tool:has-text("Brouillard")'); // ouvert seulement une fois le groupe écrit sur le disque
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
  await settle(page);
}
/** Centre à l'écran de la case (q, r) dans un monde neuf (échelle 22, origine au centre). */
export async function cell(page, q, r) {
  const box = await page.locator('#map').boundingBox();
  return [box.x + box.width / 2 + 33 * q, box.y + box.height / 2 + Math.sqrt(3) * 22 * (r + q / 2)];
}
