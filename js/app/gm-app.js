/** The GM's application: one open world, its campaigns, and the room if there is one. */
import { BaseApp } from './base-app.js';
import { FOG, KNOWN, cellsToReveal, createCampaign, giveLand, homeOf, knownLevel, placePoi, setAtlas, setFogAreas, setFrontiers, setKnown, setMoved, setRelief, setRevealed, settlePositions, standsOn, unmappedLands } from '../core/campaign.js';
import { buildAtlas } from '../core/atlas.js';
import { borderedCountries, chartOf, isPoiVisible, keepKnowledge, projectForPlayers, showsRelief, spansFor } from '../core/projection.js';
import { poiType } from '../core/poi-types.js';
import { createStore } from '../core/store.js';
import { ANNOTATION_COLORS, GM_COLOR, PLACE, changedFields } from '../core/annotations.js';
import { haltAfter, journeyBetween, paceOf, progressOf, putDown, travelTo } from '../core/trail.js';
import { parseKey } from '../core/chunks.js';
import { hexToWorld } from '../core/hex.js';
import { chunksTouching, findBiome } from '../core/biomes.js';
import { OVERVIEW_RANGE, cleanOverview, editBiome, moveBiome, putAnnotation, putPoi, removeAnnotation, removeBiome, removePoi, retypePoi } from '../core/world.js';
import { MAX_ICONS, createIcons, putIcons, removeIcon } from '../core/custom-icons.js';
import { followTerrain, layerOf, listTerritories, strayLand, territoryTones } from '../core/territories.js';
import { HostSession } from '../net/host-session.js';
import { getTransport } from '../net/transports.js';
import { randomId, randomRoomCode } from '../core/ids.js';
import { createGodScene, createPlayerScene } from '../render/scene.js';
import { NEW_PAWN, TOOLSETS } from './tools.js';
import { tr } from '../core/i18n.js';

const SAVE_DELAY = 400;
const ATLAS_DELAY = 1500;
const STRAY_DELAY = 250;
const MOVE_SHOWN = 12000;
const SWAP_MS = 700; // time to see that a plan has just replaced another

export class GmApp extends BaseApp {
  role = 'gm'; userName = tr('MJ');
  mode = 'world';      // 'world' (editing) | 'campaign' (one party's fog)
  view = 'god';        // 'god' | 'group', in campaign mode
  campaigns = [];      // documents of this world's parties
  room = null;         // { session, code, status, peers }
  saveState = 'saved';
  carried = null;      // key of the biome being moved
  discoveries = [];    // tokens the party has just reached without knowing what they are (ids)
  landfalls = [];      // continents the party has just set foot on without owning their map (ids)
  stray = { count: 0, at: null }; // land without a continent, known while the Territory tool is in use
  proposal = null;     // fog to lift around a token: { id, q, r, name, explore, glimpse }
  guestMove = null;    // a player has moved the party token: { id, by, from, to, shown }, for as long as it stays there
  plan = null;         // a way drawn for the party token, waiting for the GM's word: { id, cells, before, after, by, settle, stop, explore, glimpse, n, at }
  journey = null;      // the party token on its way: { id, cells, t0, pace, from, stop, lift, timer }. Until it arrives, the party sees from where it set off
  #answer = null;      // what the GM has decided for the journey about to start: { lift, stop }
  #journeys = 0; #plans = 0;
  #byPlayer = false;   // the change under way is a player's
  #worldStore = null; #campaignStore = null; #scenes = {}; #group = null; #atlas = { value: null }; #spans = null; #pending = new Map(); #timer = 0; #release = null; #met = new Set(); #trodden = new Set(); #strayTimer = 0;

  /** notify(message, kind): shows a message; provided by the interface, which this module knows nothing about. */
  constructor(renderer, library, notify) {
    super(renderer);
    this.library = library;
    this.notify = notify;
    const world = () => this.world;
    this.#scenes.world = createGodScene(world, () => null, () => this.partyPawns);
    this.#scenes.god = createGodScene(world, () => this.campaign);
    this.#scenes.group = createPlayerScene(() => this.groupView);
    const secure = () => this.flush().then(() => library.folder.flush());
    addEventListener('visibilitychange', () => { if (document.hidden) secure(); });
    addEventListener('pagehide', () => { this.#arrive(); secure(); });
    library.onFolderChange(() => this.emit('save'));
    addEventListener('beforeunload', (e) => { if (this.room || this.#pending.size || library.folder.busy) e.preventDefault(); });
  }

  get world() { return this.#worldStore?.doc; }
  get campaign() { return this.#campaignStore?.doc ?? null; }
  get toolset() { return this.mode; }
  get #store() { return this.mode === 'world' ? this.#worldStore : this.#campaignStore; }
  get canUndo() { return Boolean(this.#store?.canUndo); }
  get canRedo() { return Boolean(this.#store?.canRedo); }
  /** What the party sees: the very projection sent to the players. */
  get groupView() {
    if (this.#group) return this.#group;
    this.#spans ??= spansFor(this.world, this.campaign);
    const { campaign, journey: j } = this, { annotations } = campaign;
    const seen = j ? { ...campaign, annotations: { ...annotations, [j.id]: { ...annotations[j.id], q: j.from.q, r: j.from.r } } } : campaign;
    return (this.#group = projectForPlayers(this.world, seen, { outline: this.#currentAtlas(), spans: this.#spans, annotations, plan: this.plan }));
  }

  /** Rebuilding the outline of a huge world takes a while: at most once per ATLAS_DELAY while painting. */
  #currentAtlas() {
    const a = this.#atlas, given = this.campaign.atlas;
    const countries = borderedCountries(this.world, this.campaign, this.#spans), bordered = countries?.join() ?? '', relief = showsRelief(this.world, this.campaign);
    if (!a.value || a.given !== given || a.bordered !== bordered || a.relief !== relief || (a.dirty && performance.now() - a.at > ATLAS_DELAY)) {
      this.#atlas = { value: buildAtlas(this.world, given, countries, relief), given, bordered, relief, dirty: false, at: performance.now(), timer: 0 };
    } else if (a.dirty && !a.timer) {
      a.timer = setTimeout(() => {
        a.timer = 0;
        if (this.#atlas !== a) return;
        this.#group = null;
        this.room?.session.sync();
        if (this.view === 'group') this.renderer.invalidate();
      }, ATLAS_DELAY);
    }
    return this.#atlas.value;
  }

  // ——— Opening ———
  async open(world) {
    this.refusePlan();
    this.#arrive();
    await this.closeRoom();
    await this.flush();
    this.#claim(world.id);
    this.#atlas = { value: null };
    this.#spans = null;
    this.stray = { count: 0, at: null };
    this.#worldStore = createStore(world);
    this.#worldStore.subscribe((ops) => this.#changed(ops, this.#worldStore));
    this.campaigns = (await this.library.all()).filter((d) => d.worldId === world.id).sort((a, b) => a.name.localeCompare(b.name));
    this.#settle(world, this.campaigns);
    this.#campaignStore = null;
    this.#propose(null);
    this.mode = 'world'; this.view = 'god'; this.selection = null; this.ui.tool = 'select';
    if (this.campaigns.length) this.#loadCampaign(this.campaigns[0]);
    this.#refreshScene();
    this.renderer.fit(false);
    try { localStorage.setItem('hexmonde.last', world.id); } catch { /* only a convenience */ }
    this.emit('context');
  }

  #settle(world, campaigns) {
    const ops = settlePositions(world, campaigns);
    for (const [doc, list] of [[world, ops.world], ...ops.campaigns]) {
      if (createStore(doc).transact('', list, { undoable: false })) this.#save(doc);
    }
  }

  /** One world open in two tabs: each would overwrite the other's work. Warn about it. */
  #claim(id) {
    this.#release?.();
    this.#release = null;
    navigator.locks?.request(`hexmonde-${id}`, { ifAvailable: true }, (lock) => {
      if (!lock) { this.notify(tr('Ce monde est déjà ouvert dans un autre onglet. Ferme l’un des deux : ils s’écraseraient.'), 'error'); return undefined; }
      if (this.world?.id !== id) return undefined;
      return new Promise((release) => { this.#release = release; });
    });
  }

  #loadCampaign(doc) {
    this.refusePlan();
    this.#arrive();
    this.#propose(null);
    this.guestMove = null;
    this.#group = this.#spans = null;
    if (doc.legacy) { keepKnowledge(this.world, doc); this.#save(doc); }
    this.#campaignStore = createStore(doc);
    this.#campaignStore.subscribe((ops) => this.#changed(ops, this.#campaignStore));
    this.#setDiscoveries([]);
    this.#watchDiscoveries(false);
    this.landfalls = [];
    this.#watchLands(false);
  }

  async useCampaign(id) {
    if (id === this.campaign?.id) return;
    await this.closeRoom();
    this.#loadCampaign(this.campaigns.find((c) => c.id === id));
    this.selection = null;
    this.#refreshScene();
    if (this.mode === 'campaign' && Object.keys(this.campaign.fog).length) this.renderer.ensureKnownInSight();
    this.emit('context');
  }

  async addCampaign(name) {
    const doc = createCampaign(this.world, name);
    await this.library.put(doc);
    this.campaigns.push(doc);
    await this.useCampaign(doc.id);
  }

  setMode(mode) {
    this.mode = mode;
    if (!TOOLSETS[mode].includes(this.ui.tool)) this.ui.tool = 'select';
    this.selection = null;
    this.#refreshScene();
    this.emit('context');
  }
  setView(view) {
    this.view = view; this.selection = null;
    this.#refreshScene();
    if (view === 'group') this.renderer.ensureKnownInSight();
    this.emit('context');
  }

  #refreshScene() {
    const scene = this.#scenes[this.mode === 'world' ? 'world' : this.view];
    scene.invalidate();
    this.renderer.root.dataset.sealed = this.mode === 'campaign' && this.view === 'group' ? 'yes' : '';
    this.renderer.selection = this.renderer.selectedBiome = null;
    this.#markTerritories();
    this.renderer.setScene(scene);
  }

  // ——— Territories ———
  /** What the tool paints: { layer, id }, id null to erase; null if this world has no territory. */
  get territory() {
    const { territory: chosen } = this.ui, { continents, countries } = listTerritories(this.world);
    if (chosen && (chosen.id ? layerOf(this.world.pois[chosen.id]) === chosen.layer : continents.length + countries.length)) return chosen;
    const [first] = [...continents, ...countries];
    return first ? { layer: layerOf(first), id: first.id } : null;
  }
  territoryTone() { return territoryTones(this.world).get(this.territory?.id) ?? '#ffffff'; }
  setTool(tool) { super.setTool(tool); this.#markTerritories(); }
  setUi(patch) { super.setUi(patch); if ('territory' in patch) this.#markTerritories(); }
  /** Opens the tool, ready to paint this territory. */
  drawTerritory(poi) {
    if (poi) this.ui.territory = { layer: layerOf(poi), id: poi.id };
    this.select(null);
    this.setTool('territory');
  }
  /** Counting goes through the whole world: only while the tool is in use, and once the gesture settles. */
  #countStray() {
    clearTimeout(this.#strayTimer);
    this.#strayTimer = setTimeout(() => {
      if (!this.renderer.zones) return;
      const { count } = this.stray;
      this.stray = strayLand(this.world);
      if (this.stray.count !== count) this.emit('ui');
    }, STRAY_DELAY);
  }
  goToStray() {
    if (!this.stray.at) return;
    const [x, y] = hexToWorld(...this.stray.at);
    this.renderer.camera.flyTo({ x, y, s: Math.max(this.renderer.camera.s, 14) });
    this.renderer.invalidate();
  }
  /** The Territory tool colours the cells; it and the Name tool show the large names at every zoom. */
  #markTerritories() {
    const { tool } = this.ui, world = this.mode === 'world';
    this.renderer.zones = world && tool === 'territory' ? { tones: territoryTones(this.world), active: this.territory?.layer } : null;
    if (this.renderer.zones) this.#countStray();
    this.renderer.focus = { ...this.renderer.focus, names: world && (tool === 'territory' || tool === 'label') };
    this.renderer.invalidate('marks');
  }

  // ——— Edits ———
  #changed(ops, store) {
    this.#group = null;
    const touches = (...names) => ops.some((op) => names.includes(op.path[0]));
    if (touches('biomes', 'cells') || (touches('continents') && this.#atlas.given !== 'all') || (touches('countries') && this.#atlas.bordered)) this.#atlas.dirty = true;
    if (touches('continents', 'countries', 'atlas')) this.#spans = null;
    this.#checkJourney();
    this.#checkPlan();
    this.#checkProposal();
    this.#checkGuestMove();
    const keys = ops.flatMap(({ path: [name, id] }) => (name === 'biomes' ? chunksTouching(...parseKey(id)) : ['cells', 'fog', 'continents', 'countries'].includes(name) ? [id] : []));
    // Giving or withdrawing a country's name moves the borders the party sees.
    const renamed = this.view === 'group' && this.mode === 'campaign' && touches('atlas', 'revealed');
    if (this.renderer.zones) this.#markTerritories();
    if (renamed) this.renderer.refresh();
    else if (keys.length) this.renderer.refresh([...new Set(keys)], store === this.#campaignStore); else this.renderer.invalidate('marks');
    this.#save(store.doc);
    this.room?.session.sync(this.#byPlayer ? [] : ops.filter((op) => op.path[0] === 'annotations').map((op) => op.path[1]));
    this.#watchDiscoveries(store === this.#campaignStore || this.mode === 'campaign'); // a shared character moves in the world
    if (touches('fog', 'atlas', 'continents')) this.#watchLands(touches('fog'));
    this.updateSelectionMark();
    this.emit('data');
    if (store === this.#worldStore && ops.some((op) => op.path[0] === 'name')) this.#copyWorldName();
  }
  /** The territories follow the terrain within the same step: undoing one undoes the other. */
  editWorld(label, ops, merge) { return this.#worldStore.transact(label, [...ops, ...followTerrain(this.world, ops)], { merge }); }
  editCampaign(label, ops, merge) { return this.#campaignStore.transact(label, ops, { merge }); }
  undo() { const label = this.#store?.undo(); if (label) this.notify(tr('Annulé : {label}', { label })); }
  redo() { const label = this.#store?.redo(); if (label) this.notify(tr('Rétabli : {label}', { label })); }

  rename(name) { this.editWorld(tr('Nom du monde'), [{ path: ['name'], value: name }]); }
  /** Whether the current zoom may start the continents: 0 yes, 1 too close, -1 too far. */
  get overviewFit() { const { s } = this.renderer.camera; return s > OVERVIEW_RANGE[1] ? 1 : s < OVERVIEW_RANGE[0] ? -1 : 0; }
  /** here: the map switches to the continents from the zoom on screen; otherwise, back to the usual one. */
  setOverview(here) {
    const value = here ? cleanOverview(Math.ceil(this.renderer.camera.s * 100) / 100) : undefined;
    if (!here || value) this.editWorld(tr('Passage aux continents'), [{ path: ['overview'], value }]);
  }
  setParchment(on) { this.editWorld(tr('Carte parchemin'), [{ path: ['parchment'], value: on || undefined }]); }
  /** Each campaign keeps a copy of its world's name. Copied here, so undo and redo are covered too. */
  #copyWorldName() {
    for (const c of this.campaigns) this.#editQuietly(c, [{ path: ['worldName'], value: this.world.name }]);
    this.emit('context');
  }
  /** Edits any campaign of this world, open or not, outside its history. */
  #editQuietly(campaign, ops) {
    const store = campaign === this.campaign ? this.#campaignStore : createStore(campaign);
    if (store.transact('', ops, { undoable: false })) this.#save(campaign);
  }
  editPoi(poi, patch) {
    const { hidden, withheld, known, home, chart, distant, noted, ...clean } = { ...poi, ...patch };
    if ('type' in patch) { this.editWorld(tr('Type'), retypePoi(this.world, clean, patch.type)); return; }
    this.editWorld(tr('Lieu'), putPoi(clean), 'q' in patch ? null : `poi-${poi.id}-${Object.keys(patch)}`);
  }
  /** Adds icons to the world and gives the first one to a token. Returns false when there is no room left. */
  addIcons(poi, images) {
    if (Object.keys(this.world.icons).length + images.length > MAX_ICONS) return false;
    const icons = createIcons(images);
    this.editWorld(tr('Icône'), [...putIcons(icons), ...putPoi({ ...this.world.pois[poi.id], icon: icons[0].id })]);
    return true;
  }
  removeIcon(id) { this.editWorld(tr('Suppression de l’icône'), removeIcon(this.world, id)); }
  /** Biome under a cell: { key, q, r, biome }, or null at sea and outside any biome. */
  biomeAt(q, r) { return findBiome(this.world.biomes, q, r); }
  editBiome(key, patch) { this.editWorld(tr('Biome'), editBiome(this.world, key, patch), `biome-${key}-${Object.keys(patch)}`); }
  removeBiome(key) { this.editWorld(tr('Suppression du biome'), removeBiome(this.world, key)); this.select(null); }
  /** Picks up a biome: it follows the cursor until the next click (the "move" tool). */
  carryBiome(key) { this.carried = key; this.select(null); this.setTool('move'); }
  dropBiome(spot) {
    if (!spot || !this.world.biomes[this.carried]) return;
    this.editWorld(tr('Déplacement du biome'), moveBiome(this.world, this.carried, ...spot));
    this.setTool('select');
    this.select({ kind: 'cell', q: spot[0], r: spot[1] });
  }
  /** on: the whole map, lands without a continent and those to come included; off: nothing. */
  shareAtlas(on) { this.editCampaign(tr('Carte des continents'), setAtlas(on ? 'all' : [])); }
  shareLand(id, on) { this.editCampaign(tr('Carte des continents'), giveLand(this.world, this.campaign, id, on)); }
  shareFrontiers(on) { this.editCampaign(tr('Frontières des pays'), setFrontiers(on)); }
  shareRelief(on) { this.editCampaign(tr('Relief partout'), setRelief(on)); }
  /** level: KNOWN.NOTHING, TYPE or ALL, for the open party */
  identify(poiId, level) { this.editCampaign(tr('Informations données'), setKnown(poiId, level)); }
  /** state: see setRevealed(), for the open party */
  reveal(poiId, state) { this.editCampaign(tr('Visibilité du lieu'), setRevealed(poiId, state)); }

  putAnnotation(ann, patch = {}) {
    const { scope, hidden, ...clean } = { ...ann, ...patch };
    if (!clean.gmOnly) delete clean.gmOnly;
    // Continuous typing counts as one undo step, but each move counts as its own.
    const merge = scope && !('q' in patch) ? `ann-${ann.id}-${Object.keys(patch)}` : null;
    const toWorld = (scope ?? this.mode) === 'world', going = !toWorld && 'q' in patch && this.#setOff(this.campaign.annotations[clean.id], clean);
    (toWorld ? this.#worldStore : this.#campaignStore).transact('q' in patch ? tr('Déplacement') : tr('Annotation'), putAnnotation(clean), { merge: going ? this.journey.step : merge });
    if (!toWorld && !this.journey && ['q', 'r', 'sight', 'glimpse'].some((k) => k in patch)) this.#lookAround(clean.id);
  }
  get noteColor() { return GM_COLOR; }
  canNote() { return this.mode === 'campaign'; }
  /** Unlike removeItem(), keeps the token it was attached to selected. */
  removeNote(note) { this.editCampaign(tr('Suppression'), removeAnnotation(note.id)); }
  // ——— Party token ———
  /** Where each party of this world is, for World mode. Read only: a party's token moves in its campaign. */
  get partyPawns() {
    return this.campaigns.flatMap((c) => Object.values(c.annotations).filter((a) => a.sight).map((a) => ({ ...a, text: a.text || c.name, scope: 'group', campaign: c.id })));
  }
  /** Opens the campaign of a token met in World mode. Refused if it would close the room of another party. */
  async openParty(id) {
    if (this.room && id !== this.campaign.id) return;
    await this.useCampaign(id);
    this.setMode('campaign');
    this.renderer.goToPawn();
  }
  get groupPawn() { return Object.values(this.campaign?.annotations ?? {}).find((a) => a.sight) ?? null; }
  /** Places the party token, or brings it here if it exists: a campaign has only one. It is put there, not walked: see putDown(). */
  placeGroup(q, r) {
    const taken = new Set(this.partyPawns.map((p) => p.color)); // World mode shows every party: tell them apart
    const color = ANNOTATION_COLORS.find((c) => !taken.has(c)) ?? NEW_PAWN.color;
    const pawn = this.groupPawn ?? { ...NEW_PAWN, id: randomId(), q, r, color, text: this.campaign.name, author: this.userName };
    this.putAnnotation({ ...pawn, scope: 'campaign' }, this.groupPawn ? this.#putDown(pawn, { q, r }) : { q, r, sight: pawn.sight });
    this.select({ kind: 'annotation', id: pawn.id });
  }
  /** Taken on its way, the token has only walked up to there. */
  #putDown(pawn, spot) {
    const j = this.journey?.id === pawn.id ? this.journey : null, steps = j && Math.floor(progressOf(j, performance.now()));
    if (!j || steps >= j.cells.length - 1) return putDown(pawn, spot);
    const { trail, past, walked } = steps ? { ...pawn, ...haltAfter(pawn, steps) } : j.from;
    return { ...putDown({ trail, past }, spot), walked };
  }
  /** Wipes the way walked so far off the map, and counts from zero again. */
  newVoyage() {
    this.#arrive();
    const pawn = this.groupPawn;
    if (pawn) this.editCampaign(tr('Nouveau voyage'), putAnnotation({ ...pawn, trail: undefined, past: undefined, walked: undefined }));
  }

  // ——— Way of the party token, before it sets off ———
  /**
   * The GM decides before anything moves, unless they have chosen not to be asked. Returns whether the move has to wait.
   * There is a single plan, the latest one, whoever draws it: everyone sees the same, and nothing is left of the one before.
   */
  #hold(before, after, by, settle) {
    const cells = journeyBetween(before, after);
    if (!cells) return false;
    if (by && this.journey) { settle(null, 'late'); return true; }
    if (before.autoReveal) return false;
    const replaced = this.plan;
    this.#propose(null);
    this.plan = { id: before.id, cells, before, after, by, settle, stop: 0, n: ++this.#plans, at: replaced ? performance.now() : -Infinity };
    replaced?.settle(null, 'replaced');
    this.#measurePlan();
    return true;
  }
  /** What the party would discover on that way, up to where it is to be stopped. */
  #measurePlan() {
    const p = this.plan, pawn = this.campaign.annotations[p.id];
    Object.assign(p, cellsToReveal(this.campaign, { ...pawn, ...p.after, sight: pawn.sight, glimpse: pawn.glimpse }, p.cells.slice(0, (p.stop || p.cells.length) + 1)));
    this.#showPlan();
  }
  #showPlan() {
    this.#group = null;
    this.room?.session.sync();
    this.renderer.plan = this.renderer.proposal = this.plan;
    this.renderer.invalidate('marks');
    this.emit('proposal');
  }
  #checkPlan() {
    const p = this.plan, pawn = p && this.campaign?.annotations[p.id];
    if (!p) return;
    if (!pawn || changedFields(p.before, pawn).some((f) => ['q', 'r', 'trail'].includes(f))) this.refusePlan('late'); else this.#measurePlan();
  }
  /** The party will be stopped in this cell of its way, or no longer if it was there already. Only the GM's side knows. Returns false elsewhere than on the way. */
  setStop(q, r) {
    const p = this.plan, at = p ? p.cells.findIndex((c) => c[0] === q && c[1] === r) : -1;
    if (at < 1 || at >= p.cells.length - 1) return false;
    p.stop = p.stop === at ? 0 : at;
    this.#measurePlan();
    return true;
  }
  /** lift: the fog will lift along the way, once the party has arrived. */
  acceptPlan(lift = true) {
    const p = this.plan;
    if (!p || performance.now() - p.at < SWAP_MS) return; // it has just taken the place of another: that is the one the GM was answering
    const pawn = this.campaign.annotations[p.id], short = !paceOf(p.cells.length - 1, pawn);
    // Too short to be walked on screen: it is stopped from the start.
    const end = short && p.stop ? { ...p.after, ...haltAfter(p.after, p.stop) } : p.after;
    this.#answer = { lift, stop: short ? 0 : p.stop };
    this.plan = null;
    this.#showPlan();
    try { p.settle(Object.fromEntries(PLACE.map((f) => [f, end[f]]))); } finally { this.#answer = null; }
  }
  refusePlan(state = 'refused') {
    const p = this.plan;
    if (!p) return;
    this.plan = null;
    this.#showPlan();
    p.settle(null, state);
  }
  /** The view decides: as the party sees it, the token walks; as the GM sees it, it is put there, whatever is planned or under way. */
  get walks() { return this.view === 'group'; }

  // ——— Party token on its way ———
  /** Call before recording a move. Nothing is learnt before the token arrives: it may be stopped until then. Returns whether it is a journey. */
  #setOff(before, after) {
    const cells = journeyBetween(before, after);
    if (!cells) return false;
    this.#arrive();
    const pace = paceOf(cells.length - 1, after), { id, trail } = after;
    this.journey = { id, cells, trail, pace, ...this.#answer, alert: Boolean(trail.halted), t0: performance.now(), from: before, step: `journey-${++this.#journeys}`, timer: 0 };
    this.#propose(null);
    this.#expect();
    this.renderer.journey = this.journey;
    return true;
  }
  /** A timer rather than the drawing: a hidden tab draws nothing, and the party must arrive all the same. */
  #expect() {
    const j = this.journey, steps = j.stop ? j.stop - 0.5 : j.cells.length - 1; // told half a step ahead: the time for it to reach the players
    clearTimeout(j.timer);
    j.timer = setTimeout(() => { if (j.stop) this.#halt(); else this.#arrive(); }, j.t0 + steps * j.pace - performance.now());
  }
  #arrive() {
    const j = this.journey;
    if (!j) return;
    if (j.stop) this.#halt();
    this.#endJourney();
    this.room?.session.sync();
    this.#watchDiscoveries(true);
    if (j.lift) this.#lift(cellsToReveal(this.campaign, this.campaign.annotations[j.id], j.cells));
    else if (j.lift === undefined) this.#lookAround(j.id, j.cells); // nobody has been asked
    this.updateSelectionMark();
    this.emit('data'); this.emit('proposal');
  }
  #endJourney() {
    clearTimeout(this.journey.timer);
    this.journey = null;
    this.#group = null;
  }
  /** The token has been put elsewhere meanwhile, by an undo for instance: that journey no longer takes place. */
  #checkJourney() {
    const j = this.journey;
    if (!j || JSON.stringify(this.campaign?.annotations[j.id]?.trail) === JSON.stringify(j.trail)) return;
    this.#endJourney();
    this.renderer.journey = null;
    this.emit('proposal');
  }
  /** The players learn it now, and not before: until then, they have been sent the whole way. Part of the same step as the move when it is the GM's own. */
  #halt() {
    const j = this.journey, pawn = this.campaign.annotations[j.id], halted = haltAfter(pawn, j.stop), { q, r, toward, trail } = halted;
    Object.assign(j, { cells: j.cells.slice(0, j.stop + 1), trail, stop: 0, alert: true }); // the renderer holds the same object
    if (this.guestMove?.id === j.id) this.guestMove.to = { q, r, toward };
    this.#expect();
    this.#campaignStore.transact(tr('Arrêt du groupe'), putAnnotation({ ...pawn, ...halted }), { merge: j.step });
  }

  /** After a move: offers to lift the fog within range, all along the way if it has walked one, or does it if the GM has set it so. */
  #lookAround(id, way = null) {
    const pawn = this.campaign.annotations[id];
    const found = cellsToReveal(this.campaign, pawn, way);
    if (!found.explore.length && !found.glimpse.length) { if (this.proposal?.id === id) this.#propose(null); return; }
    const { q, r, text } = pawn;
    this.#propose({ id, q, r, way, ...found, name: text || tr('Le groupe') });
    if (pawn.autoReveal) this.acceptProposal();
  }
  #propose(proposal) {
    this.proposal = proposal;
    this.renderer.proposal = proposal;
    this.renderer.invalidate('marks');
    this.emit('proposal');
  }
  /** The offer only holds for the position where it was made; anything else (undo, fog already lifted) updates it. */
  #checkProposal() {
    const p = this.proposal;
    if (!p) return;
    const pawn = this.campaign?.annotations[p.id];
    const { explore, glimpse } = cellsToReveal(this.campaign, pawn && pawn.q === p.q && pawn.r === p.r ? pawn : null, p.way);
    if (explore.length === p.explore.length && glimpse.length === p.glimpse.length) return;
    this.#propose(explore.length || glimpse.length ? { ...p, explore, glimpse } : null);
  }
  acceptProposal(always = false) {
    const p = this.proposal;
    if (!p) return;
    this.hideGuestMove();
    this.#propose(null);
    this.#lift(p);
    if (always) this.putAnnotation({ ...this.campaign.annotations[p.id], scope: 'campaign' }, { autoReveal: true });
  }
  #lift({ explore, glimpse }) { this.editCampaign(tr('Brume levée'), setFogAreas(this.campaign, [[glimpse, FOG.GLIMPSED], [explore, FOG.EXPLORED]])); }
  dismissProposal() { this.hideGuestMove(); this.#propose(null); }

  // ——— Party token moved by a player ———
  /** Offers the GM to bring the token back: on the banner for a moment, in its panel for as long as it stays there. */
  #noticeGuestMove(id, by, { q, r, toward, trail, past, walked }) {
    const now = this.campaign.annotations[id];
    const move = { id, by, from: { q, r, toward, trail, past, walked }, to: { q: now.q, r: now.r, toward: now.toward }, shown: !this.#answer }; // no need to tell a GM who has just agreed
    this.guestMove = move;
    setTimeout(() => { if (this.guestMove === move) this.hideGuestMove(); }, MOVE_SHOWN + (this.journey ? this.journey.cells.length * this.journey.pace : 0));
    this.emit('data'); this.emit('proposal');
  }
  hideGuestMove() {
    if (!this.guestMove?.shown) return;
    this.guestMove.shown = false;
    this.emit('proposal');
  }
  #checkGuestMove() {
    if (!this.guestMove) return;
    const { id, to } = this.guestMove, pawn = this.campaign?.annotations[id];
    if (pawn && pawn.q === to.q && pawn.r === to.r && pawn.toward === to.toward) return;
    this.guestMove = null;
    this.emit('proposal');
  }
  /** One of the GM's own steps: it can be undone, and the player cannot undo past it. Fog already lifted stays so. */
  bringBack() {
    const { id, from } = this.guestMove ?? {};
    if (id) this.putAnnotation({ ...this.campaign.annotations[id], scope: 'campaign' }, from);
  }

  // ——— Discoveries ———
  /** Records the tokens the party has stopped on. announce: tell the GM about new "?" ones. One seen from a distance stays a "?" without a word. */
  #watchDiscoveries(announce) {
    if (!this.campaign || this.journey) return;
    const seen = Object.values(this.world.pois).filter((p) => !poiType(p.type).label && isPoiVisible(p, this.campaign, this.world));
    const visible = new Set(seen.map((p) => p.id));
    const met = new Set(seen.filter((p) => { const { q, r } = placePoi(p, this.campaign); return standsOn(this.campaign, q, r) && chartOf(p, this.campaign) !== 'only'; }).map((p) => p.id));
    const unknown = (id) => visible.has(id) && knownLevel(this.world.pois[id], this.campaign) === KNOWN.NOTHING;
    const fresh = announce ? [...met].filter((id) => !this.#met.has(id) && unknown(id) && !this.discoveries.includes(id)) : [];
    this.#met = met;
    this.#setDiscoveries([...this.discoveries.filter(unknown), ...fresh]);
  }
  #setDiscoveries(list) {
    if (list.join() === this.discoveries.join()) return;
    this.discoveries = list;
    this.emit('proposal');
  }
  dismissDiscoveries() { this.#setDiscoveries([]); }
  /** Exploring a continent does not give its map: that is for the GM to decide. Asked once, when the party first sets foot there. */
  #watchLands(announce) {
    if (!this.campaign) return;
    const now = unmappedLands(this.world, this.campaign);
    const fresh = announce ? [...now].filter((id) => !this.#trodden.has(id)) : [];
    this.#trodden = now;
    this.#setLandfalls([...this.landfalls.filter((id) => now.has(id) && !fresh.includes(id)), ...fresh]);
  }
  #setLandfalls(list) {
    if (list.join() === this.landfalls.join()) return;
    this.landfalls = list;
    this.emit('proposal');
  }
  /** Answers the first question asked. */
  settleLandfall(give) {
    const [id, ...rest] = this.landfalls;
    this.#setLandfalls(rest);
    if (give) this.shareLand(id, true);
  }
  /** Opens a reported token, from any mode. */
  openDiscovery(id) {
    if (this.mode !== 'campaign') this.setMode('campaign');
    if (this.view !== 'god') this.setView('god');
    this.select({ kind: 'poi', id });
  }

  /** In World mode, a selected cell also shows which biome it belongs to. */
  updateSelectionMark() {
    const t = this.selection;
    const found = this.mode === 'world' && t?.kind === 'cell' ? this.biomeAt(t.q, t.r) : null;
    this.renderer.selectedBiome = found ? [found.q, found.r] : null;
    super.updateSelectionMark();
  }

  removeItem(kind, item) {
    if (kind === 'poi') this.editWorld(tr('Suppression'), removePoi(this.world, item.id));
    else (item.scope === 'world' ? this.#worldStore : this.#campaignStore).transact(tr('Suppression'), removeAnnotation(item.id));
    this.select(null);
  }
  deleteSelection() {
    const t = this.selection;
    if (!t || t.kind === 'cell') return;
    const item = this.findItem(t);
    if (item && this.canEdit(t.kind, item)) this.removeItem(t.kind, item);
  }

  /** The world can only be edited in World mode, the campaign only in Campaign mode. */
  canEdit(kind, item) { return kind === 'poi' ? this.mode === 'world' : item.scope === this.mode; }
  /** The name of a continent, country or region covers a large area: it only moves once selected. */
  canMove(hit) {
    if (hit.kind === 'poi' && this.mode === 'campaign') return Boolean(poiType(hit.item.type).mobile);
    if (!this.canEdit(hit.kind, hit.item)) return false;
    return !(hit.kind === 'poi' && poiType(hit.item.type).label) || this.selection?.id === hit.id;
  }
  /** spot: see pawnSpot(). way: the cells it was dragged through, for the party token. */
  move(hit, spot, way) {
    const { q, r } = spot;
    const item = this.findItem(hit);
    if (!item) return;
    if (hit.kind === 'poi' && this.mode === 'campaign') this.moveCharacter(item.id, { q, r });
    else if (hit.kind === 'poi') this.editPoi(item, { q, r }); else if (!item.sight) this.putAnnotation(item, spot);
    else {
      const stays = spot.q === item.q && spot.r === item.r && !this.journey; // on its way, it is not there yet
      if (!this.walks && !stays) { this.putAnnotation(item, this.#putDown(this.campaign.annotations[item.id], spot)); return; }
      const place = travelTo(item, spot, way), go = (at) => at && this.putAnnotation({ ...this.campaign.annotations[item.id], scope: 'campaign' }, at);
      if (!this.#hold(this.campaign.annotations[item.id], { ...item, ...place }, null, go)) go(place);
    }
  }

  /** Names of the parties that find this character elsewhere than in the world. */
  displacedFor(id) { return this.campaigns.filter((c) => homeOf(this.world.pois[id], c)).map((c) => c.name); }
  /** Moves a character in Campaign mode: for every party if its position is shared, otherwise for this one. at = undefined: back to its position in the world. */
  moveCharacter(id, at) {
    const home = this.world.pois[id];
    if (home.shared) { if (at) this.#editCharacter(tr('Déplacement'), id, { q: at.q, r: at.r }); return; }
    const back = !at || (at.q === home.q && at.r === home.r);
    this.editCampaign(tr('Déplacement'), setMoved(id, back ? undefined : at));
  }

  /** on: a single position from now on, the one on screen. off: each party may have its own, starting from there. */
  shareCharacter(id, on) {
    const { q, r } = this.findItem({ kind: 'poi', id });
    this.#editCharacter(tr('Position du personnage'), id, on ? { shared: true, q, r } : { shared: false }, on);
  }
  /**
   * Edits a character of the world from either mode. The step goes into the history of the current mode, where the GM will look for it;
   * the world's own history is only told about it. merged: the positions kept by the parties are dropped, and come back when undone.
   */
  #editCharacter(label, id, patch, merged = false) {
    const poi = this.world.pois[id];
    const before = Object.fromEntries(Object.keys(patch).map((key) => [key, poi[key]]));
    if (Object.keys(patch).every((key) => patch[key] === before[key])) return;
    const kept = merged ? this.campaigns.filter((c) => c.moved[id]).map((c) => [c, c.moved[id]]) : [];
    const put = (values, positions) => {
      for (const [c, at] of positions) if (this.campaigns.includes(c)) this.#editQuietly(c, setMoved(id, at));
      if (this.world.pois[id]) this.#worldStore.amend(label, ['pois', id], values); else this.emit('data');
    };
    const redo = () => put(patch, kept.map(([c]) => [c, undefined]));
    this.#store.record(label, () => put(before, kept), redo);
    redo();
  }

  // ——— Room ———
  async openRoom() {
    if (this.room || !this.campaign) return;
    const store = this.#campaignStore;
    const asPlayer = (edit) => { this.#byPlayer = true; try { edit(); } finally { this.#byPlayer = false; } };
    let code = this.#lastCode() ?? randomRoomCode();
    let attempts = 0;
    const start = async () => {
      const session = new HostSession(getTransport(), {
        getView: () => this.groupView,
        getAnnotation: (id) => store.doc.annotations[id],
        countAnnotations: () => Object.keys(store.doc.annotations).length,
        holdMove: (ann, by, settle) => this.#hold(store.doc.annotations[ann.id], ann, by, settle),
        putAnnotation: (ann, by) => {
          const before = store.doc.annotations[ann.id];
          this.#setOff(before, ann);
          asPlayer(() => store.follow(tr('Joueur'), ['annotations', ann.id], ann, PLACE));
          if (!before || !changedFields(before, ann).some((f) => PLACE.includes(f))) return;
          if (!this.journey) this.#lookAround(ann.id);
          if (ann.sight && by) this.#noticeGuestMove(ann.id, by, before);
        },
        removeAnnotation: (id) => asPlayer(() => store.transact(tr('Joueur'), removeAnnotation(id), { undoable: false })),
        getPlayers: () => store.doc.players,
        editPlayers: (ops) => store.transact('', ops, { undoable: false }),
        onPeers: (peers) => { if (this.room?.session === session) { this.room.peers = peers; this.emit('context'); } },
        onPing: (ping) => this.showPing(ping),
        onStatus: (status, err) => { if (this.room?.session === session) this.#roomStatus(status, err, retry); },
      });
      this.room = { session, code, status: 'opening', peers: [] };
      this.emit('context');
      try { await session.open(code); } catch (err) { if (this.room?.session === session) this.#roomStatus('error', err, retry); }
    };
    // After a reload, the old code may stay taken for a few seconds: wait before changing it.
    const retry = async () => {
      this.room.session.close();
      if (++attempts > 3) code = randomRoomCode();
      await new Promise((ok) => setTimeout(ok, attempts > 3 ? 0 : 2000));
      if (this.room) await start();
    };
    await start();
  }

  #roomStatus(status, err, retry) {
    if (status === 'open') {
      this.room.status = 'open';
      try { localStorage.setItem(`hexmonde.room.${this.campaign.id}`, this.room.code); } catch { /* a convenience */ }
    } else if (status === 'error') {
      if (err.code === 'code-taken' && this.room.status === 'opening') { retry(); return; }
      if (this.room.status === 'open') return; // connected players stay connected, the transport recovers by itself
      const { session } = this.room;
      this.room = null;
      session.close();
      this.notify(err.code === 'unsupported' ? tr('Ce navigateur ne permet pas les rooms pair-à-pair.') : tr('Room impossible à ouvrir : vérifie ta connexion, puis réessaie.'), 'error');
    }
    this.emit('context');
  }
  #lastCode() { try { return localStorage.getItem(`hexmonde.room.${this.campaign.id}`); } catch { return null; } }

  async closeRoom() {
    if (!this.room) return;
    if (this.plan?.by) this.refusePlan(); // drawn by someone who is leaving
    const { session } = this.room;
    this.room = null;
    session.close();
    this.emit('context');
  }
  ping(q, r) {
    if (this.room) this.room.session.ping(q, r, this.userName, GM_COLOR);
    else this.showPing({ q, r, color: GM_COLOR });
  }

  /** Can the players' screens be brought somewhere? Only from Campaign mode: in World mode, a slip would point at a secret. */
  get canShow() { return this.mode === 'campaign' && this.room?.status === 'open' && this.room.peers.length > 0; }
  /** Brings every player's view to this cell, at the GM's zoom. It lifts no fog: what they do not know stays hidden. */
  showPlayers(q, r) {
    if (!this.canShow) { this.notify(tr('Aucun joueur n’est connecté.')); return; }
    this.room.session.look(q, r, this.renderer.camera.s, GM_COLOR);
    this.showPing({ q, r, color: GM_COLOR });
    this.notify(tr('Endroit montré aux joueurs.'));
  }

  /** Before a deletion: nothing must save these documents again. */
  async discard(ids) {
    if (this.journey && ids.includes(this.campaign?.id)) this.#endJourney();
    if (this.room && ids.includes(this.campaign?.id)) await this.closeRoom();
    ids.forEach((id) => this.#pending.delete(id));
  }

  // ——— Autosave ———
  #save(doc) {
    this.#pending.set(doc.id, doc);
    this.saveState = 'saving';
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), SAVE_DELAY);
  }
  async flush() {
    clearTimeout(this.#timer);
    const docs = [...this.#pending.values()];
    if (!docs.length) return;
    this.#pending.clear();
    try {
      await Promise.all(docs.map((d) => this.library.put(d)));
      if (!this.#pending.size) this.saveState = 'saved';
    } catch {
      docs.forEach((d) => { if (!this.#pending.has(d.id)) this.#pending.set(d.id, d); });
      if (this.saveState !== 'failed') this.notify(tr('Sauvegarde impossible sur cet ordinateur. Exporte tes fichiers pour ne rien perdre.'), 'error');
      this.saveState = 'failed';
    }
    this.emit('save');
  }
}
