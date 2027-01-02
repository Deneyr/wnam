/** What the GM and the players have in common: map, selection, tools. */
import { hexToWorld } from '../core/hex.js';
import { randomId } from '../core/ids.js';
import { ANNOTATION_COLORS } from '../core/annotations.js';
import { FOG } from '../core/campaign.js';
import { poiType } from '../core/poi-types.js';

export class BaseApp {
  ui = {
    tool: 'select', terrain: 'p', size: 0, poiType: 'city', characterType: 'npc', labelType: 'continent',
    annotationKind: 'note', color: ANNOTATION_COLORS[0], fogState: FOG.EXPLORED, fogSize: 1,
    territory: null, // { layer, id }: what the Territory tool paints; id null to erase that layer
    territoryMode: 'fill', territorySize: 0, // 'fill' | 'brush'; 0, 1, 2 or 'biome'
  };
  selection = null;
  spaceHeld = false;
  magnet = false; // Shift held: a biome snaps to its neighbours
  #listeners = new Set();
  #busy = false; #next = null;

  /** Does the party token walk where it is dragged, or is it just put there? Players only walk. */
  get walks() { return true; }
  /** Each person's own choice, kept in their browser: when they drag the party token near an edge, it stops between the two cells. */
  midway = false;

  constructor(renderer) {
    this.renderer = renderer;
    try { this.midway = localStorage.getItem('hexmonde.midway') === 'yes'; } catch { /* a convenience */ }
  }
  setMidway(on) {
    this.midway = on;
    try { localStorage.setItem('hexmonde.midway', on ? 'yes' : 'no'); } catch { /* a convenience */ }
  }

  /** on: a finger or a button is down on the map. */
  setBusy(on) {
    this.#busy = on;
    if (on || !this.#next) return;
    const run = this.#next;
    this.#next = null;
    run();
  }
  /** Runs fn now, or once the gesture under way is over. Only the latest one is kept. */
  whenFree(fn) { if (this.#busy) this.#next = fn; else fn(); }

  onChange(fn) { this.#listeners.add(fn); }
  /** reason: 'ui' | 'data' | 'selection' | 'context' | 'history' (a player's undo and redo) */
  emit(reason) { for (const fn of this.#listeners) fn(reason); }

  setTool(tool) { this.ui.tool = tool; this.renderer.brush = null; this.renderer.invalidate('marks'); this.emit('ui'); }
  setUi(patch) { Object.assign(this.ui, patch); this.emit('ui'); }

  /** Would getting closer tell the tokens of this pile apart? Not in a single cell, nor if one of them only shows on the continent map. */
  canSpread({ item, pile }) { return this.renderer.stats.level > 0 && ![item, ...pile].some((x) => x.chart === 'only'); }
  /** Otherwise the panel lists them. */
  openPile(hit) {
    const { q, r } = hit.item;
    if (this.canSpread(hit)) this.renderer.openPile(hit);
    else this.select({ kind: 'cell', q, r, ...(this.renderer.stats.level > 0 && { pile: [hit.item, ...hit.pile].map((x) => ({ kind: 'type' in x ? 'poi' : 'annotation', id: x.id })) }) });
  }

  /** target: { kind: 'cell', q, r, pile? } | { kind: 'poi' | 'annotation', id } | null — pile: [{ kind, id }], what to list instead of the cell */
  select(target) {
    this.selection = target;
    this.updateSelectionMark();
    this.emit('selection');
  }
  selectAt(hit, q, r) { this.select(hit ? { kind: hit.kind, id: hit.id } : { kind: 'cell', q, r }); }

  updateSelectionMark() {
    const t = this.selection;
    const at = !t ? null : t.kind === 'cell' ? t : this.findItem(t);
    this.renderer.selection = at ? [[at.q, at.r]] : null;
    this.renderer.focus = { ...this.renderer.focus, id: t?.id, vast: Boolean(t?.kind === 'poi' && at && poiType(at.type).atlas) };
    this.renderer.invalidate('marks');
  }

  findItem({ kind, id }) {
    const list = kind === 'poi' ? this.renderer.scene.pois() : this.renderer.scene.annotations();
    return list.find((x) => x.id === id) ?? null;
  }
  itemsAt(q, r) {
    const here = (x) => x.q === q && x.r === r && !(x.chart === 'only' && this.renderer.stats.level < 2); // only on the continent map
    return [
      ...this.renderer.scene.pois().filter(here).map((item) => ({ kind: 'poi', item })),
      ...this.renderer.scene.annotations().filter(here).map((item) => ({ kind: 'annotation', item })),
    ];
  }
  showPing({ q, r, color }) { this.renderer.effect('ping', ...hexToWorld(q, r), color); }
  canRemove() { return true; }
  /** Attaches a note to a place or a character, signed by this person. */
  addNote({ id, q, r }, text) { this.putAnnotation({ id: randomId(), on: id, q, r, kind: 'note', text, color: this.noteColor, author: this.userName }); }
  /** Right click or long press: (hit, q, r). Provided by the interface, which this module knows nothing about. */
  openMenu() {}
  undo() {} redo() {} deleteSelection() {}
}
