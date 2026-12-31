/** Application du MJ : un monde ouvert, ses campagnes, et la room éventuelle. */
import { BaseApp } from './base-app.js';
import { FOG, KNOWN, cellsToReveal, createCampaign, knownLevel, setAtlas, setFogAreas, setKnown, setMoved, setRevealed } from '../core/campaign.js';
import { buildAtlas } from '../core/atlas.js';
import { isPoiVisible, keepKnowledge, projectForPlayers } from '../core/projection.js';
import { poiType } from '../core/poi-types.js';
import { createStore } from '../core/store.js';
import { parseKey } from '../core/chunks.js';
import { chunksTouching, findBiome } from '../core/biomes.js';
import { editBiome, moveBiome, putAnnotation, putPoi, removeAnnotation, removeBiome, removePoi, retypePoi } from '../core/world.js';
import { MAX_ICONS, createIcons, putIcons, removeIcon } from '../core/custom-icons.js';
import { listTerritories, territoryTones } from '../core/territories.js';
import { HostSession } from '../net/host-session.js';
import { getTransport } from '../net/transports.js';
import { randomId, randomRoomCode } from '../core/ids.js';
import { createGodScene, createPlayerScene } from '../render/scene.js';
import { NEW_PAWN, TOOLSETS } from './tools.js';

const SAVE_DELAY = 400;
const ATLAS_DELAY = 1500;

export class GmApp extends BaseApp {
  role = 'gm'; userName = 'MJ';
  mode = 'world';      // 'world' (éditer) | 'campaign' (brouillard d'un groupe)
  view = 'god';        // 'god' | 'group', en mode campagne
  campaigns = [];      // documents des groupes de ce monde
  room = null;         // { session, code, status, peers }
  saveState = 'saved';
  carried = null;      // clé du biome en cours de déplacement
  discoveries = [];    // pions que le groupe vient de voir sans savoir ce que c'est (identifiants)
  proposal = null;     // brume à lever autour d'un pion : { id, q, r, name, explore, glimpse }
  #worldStore = null; #campaignStore = null; #scenes = {}; #group = null; #atlas = { value: null }; #pending = new Map(); #timer = 0; #release = null; #inView = new Set();

  /** notify(message, genre) : affiche un message ; fourni par l'interface, que ce module ne connaît pas. */
  constructor(renderer, library, notify) {
    super(renderer);
    this.library = library;
    this.notify = notify;
    const world = () => this.world;
    this.#scenes.world = createGodScene(world, () => null);
    this.#scenes.god = createGodScene(world, () => this.campaign);
    this.#scenes.group = createPlayerScene(() => this.groupView);
    const secure = () => this.flush().then(() => library.folder.flush());
    addEventListener('visibilitychange', () => { if (document.hidden) secure(); });
    addEventListener('pagehide', secure);
    library.onFolderChange(() => this.emit('save'));
    addEventListener('beforeunload', (e) => { if (this.room || this.#pending.size || library.folder.busy) e.preventDefault(); });
  }

  get world() { return this.#worldStore?.doc; }
  get campaign() { return this.#campaignStore?.doc ?? null; }
  get toolset() { return this.mode; }
  get #store() { return this.mode === 'world' ? this.#worldStore : this.#campaignStore; }
  get canUndo() { return Boolean(this.#store?.canUndo); }
  get canRedo() { return Boolean(this.#store?.canRedo); }
  /** Ce que voit le groupe : la même projection que celle envoyée aux joueurs. */
  get groupView() { return (this.#group ??= projectForPlayers(this.world, this.campaign, this.#currentAtlas())); }

  /** Refaire la silhouette d'un monde immense prend un moment : au plus une fois par ATLAS_DELAY pendant qu'on peint. */
  #currentAtlas() {
    const a = this.#atlas;
    if (!a.value || (a.dirty && performance.now() - a.at > ATLAS_DELAY)) {
      this.#atlas = { value: buildAtlas(this.world), dirty: false, at: performance.now(), timer: 0 };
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

  // ——— Ouverture ———
  async open(world) {
    await this.closeRoom();
    await this.flush();
    this.#claim(world.id);
    this.#atlas = { value: null };
    this.#worldStore = createStore(world);
    this.#worldStore.subscribe((ops) => this.#changed(ops, this.#worldStore));
    this.campaigns = (await this.library.all()).filter((d) => d.worldId === world.id).sort((a, b) => a.name.localeCompare(b.name));
    this.#campaignStore = null;
    this.#propose(null);
    this.mode = 'world'; this.view = 'god'; this.selection = null; this.ui.tool = 'select';
    if (this.campaigns.length) this.#loadCampaign(this.campaigns[0]);
    this.#refreshScene();
    this.renderer.fit(false);
    try { localStorage.setItem('hexmonde.last', world.id); } catch { /* confort seulement */ }
    this.emit('context');
  }

  /** Un monde ouvert dans deux onglets : chacun écraserait le travail de l'autre. On prévient. */
  #claim(id) {
    this.#release?.();
    this.#release = null;
    navigator.locks?.request(`hexmonde-${id}`, { ifAvailable: true }, (lock) => {
      if (!lock) { this.notify('Ce monde est déjà ouvert dans un autre onglet. Ferme l’un des deux : ils s’écraseraient.', 'error'); return undefined; }
      if (this.world?.id !== id) return undefined;
      return new Promise((release) => { this.#release = release; });
    });
  }

  #loadCampaign(doc) {
    this.#propose(null);
    this.#group = null;
    if (doc.legacy) { keepKnowledge(this.world, doc); this.#save(doc); }
    this.#campaignStore = createStore(doc);
    this.#campaignStore.subscribe((ops) => this.#changed(ops, this.#campaignStore));
    this.#setDiscoveries([]);
    this.#watchDiscoveries(false);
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

  // ——— Territoires ———
  /** Territoire à peindre : un identifiant, null pour détacher, undefined s'il n'y en a aucun dans ce monde. */
  get territory() {
    const { territory: chosen } = this.ui;
    if (chosen === null || this.world.pois[chosen]) return chosen;
    return listTerritories(this.world)[0]?.poi.id;
  }
  territoryTone(id) { return territoryTones(this.world).get(id) ?? '#ffffff'; }
  setTool(tool) { super.setTool(tool); this.#markTerritories(); }
  /** L'outil Territoire teinte les biomes ; lui et l'outil Nom montrent les grands noms à tous les zooms. */
  #markTerritories() {
    const { tool } = this.ui, world = this.mode === 'world';
    this.renderer.zoneTones = world && tool === 'territory' ? territoryTones(this.world) : null;
    this.renderer.focus = { ...this.renderer.focus, names: world && (tool === 'territory' || tool === 'label') };
    this.renderer.invalidate('marks');
  }

  // ——— Modifications ———
  #changed(ops, store) {
    this.#group = null;
    if (ops.some((op) => op.path[0] === 'biomes' || op.path[0] === 'cells')) this.#atlas.dirty = true;
    this.#checkProposal();
    const keys = ops.flatMap(({ path: [name, id] }) => (name === 'biomes' ? chunksTouching(...parseKey(id)) : name === 'cells' || name === 'fog' ? [id] : []));
    // Donner ou retirer un nom de pays déplace les frontières que voit le groupe.
    const renamed = this.view === 'group' && this.mode === 'campaign' && ops.some((op) => op.path[0] === 'atlas' || op.path[0] === 'revealed');
    if (this.renderer.zoneTones) this.#markTerritories();
    if (renamed) this.renderer.refresh();
    else if (keys.length) this.renderer.refresh([...new Set(keys)], store === this.#campaignStore); else this.renderer.invalidate('marks');
    this.#save(store.doc);
    this.room?.session.sync();
    this.#watchDiscoveries(store === this.#campaignStore);
    this.updateSelectionMark();
    this.emit('data');
    if (store === this.#worldStore && ops.some((op) => op.path[0] === 'name')) this.#copyWorldName();
  }
  editWorld(label, ops, merge) { return this.#worldStore.transact(label, ops, { merge }); }
  editCampaign(label, ops, merge) { return this.#campaignStore.transact(label, ops, { merge }); }
  undo() { const label = this.#store?.undo(); if (label) this.notify(`Annulé : ${label}`); }
  redo() { const label = this.#store?.redo(); if (label) this.notify(`Rétabli : ${label}`); }

  rename(name) { this.editWorld('Nom du monde', [{ path: ['name'], value: name }]); }
  /** Chaque campagne rappelle le nom de son monde. Recopié ici, donc aussi quand on annule ou rétablit. */
  #copyWorldName() {
    for (const c of this.campaigns) {
      const store = c === this.campaign ? this.#campaignStore : createStore(c);
      if (store.transact('Nom du monde', [{ path: ['worldName'], value: this.world.name }], { undoable: false })) this.#save(c);
    }
    this.emit('context');
  }
  editPoi(poi, patch) {
    const { hidden, withheld, known, ...clean } = { ...poi, ...patch };
    if ('type' in patch) { this.editWorld('Type', retypePoi(this.world, clean, patch.type)); return; }
    this.editWorld('Lieu', putPoi(clean), 'q' in patch ? null : `poi-${poi.id}-${Object.keys(patch)}`);
  }
  /** Ajoute des icônes au monde et donne la première à un pion. Renvoie faux s'il n'y a plus de place. */
  addIcons(poi, images) {
    if (Object.keys(this.world.icons).length + images.length > MAX_ICONS) return false;
    const icons = createIcons(images);
    this.editWorld('Icône', [...putIcons(icons), ...putPoi({ ...this.world.pois[poi.id], icon: icons[0].id })]);
    return true;
  }
  removeIcon(id) { this.editWorld('Suppression de l’icône', removeIcon(this.world, id)); }
  /** Biome sous une case : { key, q, r, biome }, ou null en mer et hors biome. */
  biomeAt(q, r) { return findBiome(this.world.biomes, q, r); }
  editBiome(key, patch) { this.editWorld('Biome', editBiome(this.world, key, patch), `biome-${key}-${Object.keys(patch)}`); }
  removeBiome(key) { this.editWorld('Suppression du biome', removeBiome(this.world, key)); this.select(null); }
  /** Prend un biome : il suit le curseur jusqu'au prochain clic (outil « move »). */
  carryBiome(key) { this.carried = key; this.select(null); this.setTool('move'); }
  dropBiome(spot) {
    if (!spot || !this.world.biomes[this.carried]) return;
    this.editWorld('Déplacement du biome', moveBiome(this.world, this.carried, ...spot));
    this.setTool('select');
    this.select({ kind: 'cell', q: spot[0], r: spot[1] });
  }
  shareAtlas(on) { this.editCampaign('Carte des continents', setAtlas(on)); }
  /** level : KNOWN.NOTHING, TYPE ou ALL, pour le groupe ouvert */
  identify(poiId, level) { this.editCampaign('Informations données', setKnown(poiId, level)); }
  /** state : true (montré), false (caché) ou undefined (automatique), pour le groupe ouvert */
  reveal(poiId, state) { this.editCampaign('Visibilité du lieu', setRevealed(poiId, state)); }

  putAnnotation(ann, patch = {}) {
    const { scope, hidden, ...clean } = { ...ann, ...patch };
    if (!clean.gmOnly) delete clean.gmOnly;
    // Une frappe continue compte pour une étape d'annulation, mais chaque déplacement pour la sienne.
    const merge = scope && !('q' in patch) ? `ann-${ann.id}-${Object.keys(patch)}` : null;
    const toWorld = (scope ?? this.mode) === 'world';
    (toWorld ? this.#worldStore : this.#campaignStore).transact('Annotation', putAnnotation(clean), { merge });
    if (!toWorld && ['q', 'r', 'sight', 'glimpse'].some((k) => k in patch)) this.#lookAround(clean.id);
  }
  // ——— Pion du groupe ———
  get groupPawn() { return Object.values(this.campaign?.annotations ?? {}).find((a) => a.sight) ?? null; }
  /** Pose le pion du groupe, ou l'y amène s'il existe : une campagne n'en a qu'un. */
  placeGroup(q, r) {
    const pawn = this.groupPawn ?? { ...NEW_PAWN, id: randomId(), q, r, text: this.campaign.name, author: this.userName };
    this.putAnnotation({ ...pawn, scope: 'campaign' }, this.groupPawn ? { q, r } : { q, r, sight: pawn.sight });
    this.select({ kind: 'annotation', id: pawn.id });
  }
  /** Après un déplacement : propose de lever la brume à portée, ou le fait si le MJ l'a réglé ainsi. */
  #lookAround(id) {
    const pawn = this.campaign.annotations[id];
    const found = cellsToReveal(this.campaign, pawn);
    if (!found.explore.length && !found.glimpse.length) { if (this.proposal?.id === id) this.#propose(null); return; }
    const { q, r, text } = pawn;
    this.#propose({ id, q, r, ...found, name: text || 'Le groupe' });
    if (pawn.autoReveal) this.acceptProposal();
  }
  #propose(proposal) {
    this.proposal = proposal;
    this.renderer.proposal = proposal;
    this.renderer.invalidate('marks');
    this.emit('proposal');
  }
  /** La demande ne vaut que pour la position où elle a été faite ; le reste (annulation, brume déjà levée) la met à jour. */
  #checkProposal() {
    const p = this.proposal;
    if (!p) return;
    const pawn = this.campaign?.annotations[p.id];
    const { explore, glimpse } = cellsToReveal(this.campaign, pawn && pawn.q === p.q && pawn.r === p.r ? pawn : null);
    if (explore.length === p.explore.length && glimpse.length === p.glimpse.length) return;
    this.#propose(explore.length || glimpse.length ? { ...p, explore, glimpse } : null);
  }
  acceptProposal(always = false) {
    const p = this.proposal;
    if (!p) return;
    this.#propose(null);
    this.editCampaign('Brume levée', setFogAreas(this.campaign, [[p.glimpse, FOG.GLIMPSED], [p.explore, FOG.EXPLORED]]));
    if (always) this.putAnnotation({ ...this.campaign.annotations[p.id], scope: 'campaign' }, { autoReveal: true });
  }
  dismissProposal() { this.#propose(null); }

  // ——— Découvertes ———
  /** Relève les pions que le groupe voit. announce : signaler au MJ les nouveaux « ? ». */
  #watchDiscoveries(announce) {
    if (!this.campaign) return;
    const now = new Set(Object.values(this.world.pois)
      .filter((p) => !poiType(p.type).label && isPoiVisible(p, this.campaign)).map((p) => p.id));
    const unknown = (id) => now.has(id) && knownLevel(this.world.pois[id], this.campaign) === KNOWN.NOTHING;
    const fresh = announce ? [...now].filter((id) => !this.#inView.has(id) && unknown(id) && !this.discoveries.includes(id)) : [];
    this.#inView = now;
    this.#setDiscoveries([...this.discoveries.filter(unknown), ...fresh]);
  }
  #setDiscoveries(list) {
    if (list.join() === this.discoveries.join()) return;
    this.discoveries = list;
    this.emit('proposal');
  }
  dismissDiscoveries() { this.#setDiscoveries([]); }
  /** Ouvre un pion signalé, depuis n'importe quel mode. */
  openDiscovery(id) {
    if (this.mode !== 'campaign') this.setMode('campaign');
    if (this.view !== 'god') this.setView('god');
    this.select({ kind: 'poi', id });
  }

  /** En mode Monde, une case sélectionnée montre aussi à quel biome elle appartient. */
  updateSelectionMark() {
    const t = this.selection;
    const found = this.mode === 'world' && t?.kind === 'cell' ? this.biomeAt(t.q, t.r) : null;
    this.renderer.selectedBiome = found ? [found.q, found.r] : null;
    super.updateSelectionMark();
  }

  removeItem(kind, item) {
    if (kind === 'poi') this.editWorld('Suppression', removePoi(this.world, item.id));
    else (item.scope === 'world' ? this.#worldStore : this.#campaignStore).transact('Suppression', removeAnnotation(item.id));
    this.select(null);
  }
  deleteSelection() {
    const t = this.selection;
    if (!t || t.kind === 'cell') return;
    const item = this.findItem(t);
    if (item && this.canEdit(t.kind, item)) this.removeItem(t.kind, item);
  }

  /** Le monde ne se modifie qu'en mode Monde, la campagne qu'en mode Campagne. */
  canEdit(kind, item) { return kind === 'poi' ? this.mode === 'world' : item.scope === this.mode; }
  /** Un nom de continent, pays ou région couvre une grande surface : il ne se déplace qu'une fois sélectionné. */
  canMove(hit) {
    if (hit.kind === 'poi' && this.mode === 'campaign') return Boolean(poiType(hit.item.type).mobile);
    if (!this.canEdit(hit.kind, hit.item)) return false;
    return !(hit.kind === 'poi' && poiType(hit.item.type).label) || this.selection?.id === hit.id;
  }
  move(hit, q, r) {
    const item = this.findItem(hit);
    if (!item) return;
    if (hit.kind === 'poi' && this.mode === 'campaign') this.moveCharacter(item.id, { q, r });
    else if (hit.kind === 'poi') this.editPoi(item, { q, r }); else this.putAnnotation(item, { q, r });
  }

  /** Déplace un personnage pour le groupe ouvert seulement. at = undefined : retour à sa position du monde. */
  moveCharacter(id, at) {
    const home = this.world.pois[id];
    const back = !at || (at.q === home.q && at.r === home.r);
    this.editCampaign('Déplacement', setMoved(id, back ? undefined : at));
  }

  // ——— Room ———
  async openRoom() {
    if (this.room || !this.campaign) return;
    const store = this.#campaignStore;
    const silent = { undoable: false };
    let code = this.#lastCode() ?? randomRoomCode();
    let attempts = 0;
    const start = async () => {
      const session = new HostSession(getTransport(), {
        getView: () => this.groupView,
        getAnnotation: (id) => store.doc.annotations[id],
        countAnnotations: () => Object.keys(store.doc.annotations).length,
        putAnnotation: (ann) => {
          const before = store.doc.annotations[ann.id];
          store.transact('Joueur', putAnnotation(ann), silent);
          if (before && (before.q !== ann.q || before.r !== ann.r)) this.#lookAround(ann.id);
        },
        removeAnnotation: (id) => store.transact('Joueur', removeAnnotation(id), silent),
        onPeers: (peers) => { if (this.room?.session === session) { this.room.peers = peers; this.emit('context'); } },
        onPing: (ping) => this.showPing(ping),
        onStatus: (status, err) => { if (this.room?.session === session) this.#roomStatus(status, err, retry); },
      });
      this.room = { session, code, status: 'opening', peers: [] };
      this.emit('context');
      try { await session.open(code); } catch (err) { if (this.room?.session === session) this.#roomStatus('error', err, retry); }
    };
    // Après un rechargement, l'ancien code peut rester pris quelques secondes : on patiente avant d'en changer.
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
      try { localStorage.setItem(`hexmonde.room.${this.campaign.id}`, this.room.code); } catch { /* confort */ }
    } else if (status === 'error') {
      if (err.code === 'code-taken' && this.room.status === 'opening') { retry(); return; }
      if (this.room.status === 'open') return; // les joueurs connectés le restent, le transport se rétablit seul
      const { session } = this.room;
      this.room = null;
      session.close();
      this.notify(err.code === 'unsupported' ? 'Ce navigateur ne permet pas les rooms pair-à-pair.' : 'Room impossible à ouvrir : vérifie ta connexion, puis réessaie.', 'error');
    }
    this.emit('context');
  }
  #lastCode() { try { return localStorage.getItem(`hexmonde.room.${this.campaign.id}`); } catch { return null; } }

  async closeRoom() {
    if (!this.room) return;
    const { session } = this.room;
    this.room = null;
    session.close();
    this.emit('context');
  }
  ping(q, r) {
    if (this.room) this.room.session.ping(q, r, this.userName, '#d8432f');
    else this.showPing({ q, r, color: '#d8432f' });
  }

  /** Avant une suppression : plus rien ne doit réenregistrer ces documents. */
  async discard(ids) {
    if (this.room && ids.includes(this.campaign?.id)) await this.closeRoom();
    ids.forEach((id) => this.#pending.delete(id));
  }

  // ——— Sauvegarde automatique ———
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
      if (this.saveState !== 'failed') this.notify('Sauvegarde impossible sur cet ordinateur. Exporte tes fichiers pour ne rien perdre.', 'error');
      this.saveState = 'failed';
    }
    this.emit('save');
  }
}
