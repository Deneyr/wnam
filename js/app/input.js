/** Mouse, pen, touch and keyboard → camera moves and tool gestures. */
import { itemPoint, pawnReach, pawnSpot } from '../core/campaign.js';
import { hexLine, worldToHex } from '../core/hex.js';
import { MOVES, actionFor } from './shortcuts.js';
import { TOOLS, TOOLSETS } from './tools.js';

const CLICK_SLOP = { touch: 10, other: 5 }; // a finger held still trembles more than a mouse
const LONG_PRESS = 500;
const PAN_SPEED = 950; // pixels per second while a key is held
const PAN_TAP = 30;    // and at once: a brief press must move the map too
const BORDER_SCALE = 10; // pixels per cell radius below which a border is too fine to aim at

export function bindInput(app, surface) {
  const { renderer } = app;
  const { camera } = renderer;
  const pointers = new Map();
  let gesture = null;
  let strokes = 0;
  let altClicked = false;
  let press = 0; // a finger held still asks for the menu: it has no right button

  const local = (e) => { const r = surface.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const cellAt = (p) => worldToHex(...camera.toWorld(...p));
  /** Where the dragged item would land. Only a party token can stop on a border, if this person wants it to. */
  const spotAt = (p, item) => pawnSpot(item, ...camera.toWorld(...p), Boolean(item.sight) && app.midway && camera.s >= BORDER_SCALE);
  const tool = () => TOOLS[app.ui.tool];
  const moved = () => { renderer.invalidate(); };

  const ask = (p) => { const hit = renderer.hit(...p); app.openMenu(hit, ...cellAt(p)); };
  const slop = (e) => (e.pointerType === 'touch' ? CLICK_SLOP.touch : CLICK_SLOP.other);

  let pointer = null; // last hovered position, to react to a key without the mouse moving
  function hover(p) {
    pointer = p;
    const cell = p && cellAt(p);
    renderer.brush = cell && tool().brush ? tool().brush(app, ...cell) : null;
    renderer.invalidate('marks');
    surface.style.cursor = p && app.ui.tool === 'select' && renderer.hit(...p) ? 'pointer' : tool().cursor;
  }

  function paintTo(p, event) {
    const cell = cellAt(p);
    if (gesture.last && gesture.last.join() === cell.join()) return;
    const cells = gesture.last ? hexLine(...gesture.last, ...cell) : [cell];
    gesture.last = cell;
    tool().paint(app, cells, gesture.stroke, event, gesture);
  }

  surface.addEventListener('pointerdown', (e) => {
    const p = local(e);
    app.magnet = e.shiftKey;
    renderer.flush();
    surface.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, p);
    app.setBusy(true);
    clearTimeout(press);
    document.activeElement?.blur?.();
    if (pointers.size === 2) { gesture = { type: 'pinch', ...pinch() }; renderer.dragging = null; return; }
    if (pointers.size > 2) return;
    if (e.pointerType === 'touch') {
      press = setTimeout(() => {
        if (!gesture || gesture.travelled || (gesture.type === 'paint' && !gesture.pending)) return;
        gesture = null; // lifting the finger does nothing more
        renderer.dragging = null;
        ask(p);
      }, LONG_PRESS);
    }
    const wantsPan = e.button === 1 || e.button === 2 || app.spaceHeld;
    if (!wantsPan && tool().paint && (tool().grips?.(app, ...cellAt(p)) ?? true)) {
      gesture = { type: 'paint', stroke: `geste-${++strokes}`, last: null };
      // With a finger, wait a little: the gesture may be a two-finger zoom.
      if (e.pointerType === 'touch') gesture.pending = p; else paintTo(p, e);
      return;
    }
    const hit = !wantsPan && app.ui.tool === 'select' ? renderer.hit(...p) : null;
    const asks = e.button === 2 || (e.button === 0 && e.ctrlKey && /Mac/.test(navigator.platform)); // Ctrl+click is the right click of a Mac
    const pings = e.button === 0 && e.altKey && !wantsPan && TOOLSETS[app.toolset].includes('ping'); // not with the Fog tool, where Alt hides: it has painted above
    altClicked ||= pings;
    gesture = { asks, pings, type: hit && hit.kind !== 'pile' && app.canMove(hit) ? 'move' : 'pan', start: p, prev: p, hit, wantsPan, travelled: false };
    if (gesture.type === 'pan') surface.style.cursor = 'grabbing';
  });

  surface.addEventListener('pointermove', (e) => {
    const p = local(e);
    app.magnet = e.shiftKey;
    if (!pointers.has(e.pointerId)) { if (e.pointerType !== 'touch') hover(p); return; }
    pointers.set(e.pointerId, p);
    if (!gesture) return;
    if (gesture.type === 'pinch') {
      if (pointers.size < 2) return;
      const now = pinch();
      camera.panBy(now.x - gesture.x, now.y - gesture.y);
      camera.zoomAt(now.x, now.y, now.d / gesture.d);
      Object.assign(gesture, now);
      moved();
    } else if (gesture.type === 'paint') {
      if (gesture.pending) { const first = gesture.pending; gesture.pending = null; paintTo(first, e); }
      for (const c of e.getCoalescedEvents?.() ?? [e]) paintTo(local(c), e);
      hover(p);
    } else {
      if (!gesture.travelled && Math.hypot(p[0] - gesture.start[0], p[1] - gesture.start[1]) < slop(e)) return;
      gesture.travelled = true;
      if (gesture.type === 'pan') { camera.panBy(p[0] - gesture.prev[0], p[1] - gesture.prev[1]); moved(); }
      else {
        const { item } = gesture.hit, spot = spotAt(p, item), { q, r } = spot;
        const [x, y] = spot.toward === undefined ? camera.toWorld(...p) : itemPoint(spot); // snaps to the border: seen before letting go
        renderer.dragging = { id: gesture.hit.id, x, y, stand: spot.toward === undefined ? null : [q, r] };
        renderer.brush = item.sight ? pawnReach({ ...item, q, r }) : { cells: [[q, r]], color: '#ffffff' };
        renderer.invalidate('marks');
      }
      gesture.prev = p;
    }
  });

  const release = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    clearTimeout(press);
    finish(e);
    if (!pointers.size) app.setBusy(false);
  };
  const finish = (e) => {
    const g = gesture;
    if (g?.type === 'pinch') { if (!pointers.size) gesture = null; return; }
    gesture = null;
    renderer.dragging = null;
    const p = local(e);
    if (!g || e.type === 'pointercancel') return hover(null);
    if (g.type === 'paint') { if (g.pending) { gesture = g; paintTo(g.pending, e); gesture = null; } }
    else if (g.type === 'move' && g.travelled) app.move(g.hit, spotAt(p, g.hit.item));
    else if (!g.travelled && g.asks) { ask(p); return; }
    else if (!g.travelled && g.pings) app.ping(...cellAt(p));
    else if (!g.travelled && !g.wantsPan) {
      if (tool().click) tool().click(app, ...cellAt(p));
      else if (g.hit?.kind !== 'pile') app.selectAt(g.hit, ...cellAt(p));
      else app.openPile(g.hit);
    }
    hover(e.pointerType === 'touch' ? null : p);
  };
  surface.addEventListener('pointerup', release);
  surface.addEventListener('pointercancel', release);
  surface.addEventListener('pointerleave', () => { if (!pointers.size) hover(null); });
  surface.addEventListener('contextmenu', (e) => e.preventDefault());
  surface.addEventListener('wheel', (e) => {
    e.preventDefault();
    const step = e.deltaMode === 1 ? 32 : 1;
    camera.zoomAt(...local(e), Math.exp(-Math.max(-120, Math.min(120, e.deltaY * step)) * (e.ctrlKey ? 0.01 : 0.0022)));
    moved();
  }, { passive: false });

  function pinch() {
    const [a, b] = [...pointers.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])) };
  }

  // Moving with the keyboard: every frame, for as long as a key is down.
  const held = new Map(); // physical key → direction: the letter may change if Shift is pressed meanwhile
  let last = 0;
  const pan = (distance) => {
    let dx = 0, dy = 0;
    for (const [x, y] of held.values()) { dx += x; dy += y; }
    const length = Math.hypot(dx, dy);
    if (!length) return;
    camera.panBy((dx / length) * distance, (dy / length) * distance);
    moved();
    if (pointer && !gesture) hover(pointer); // another cell has come under the cursor
  };
  const glide = (now) => {
    if (document.querySelector('dialog[open]')) held.clear();
    if (!held.size) { last = 0; return; }
    pan(Math.min(50, now - last) / 1000 * PAN_SPEED);
    last = now;
    requestAnimationFrame(glide);
  };
  function hold(code, direction) {
    if (held.has(code)) return;
    held.set(code, direction);
    pan(PAN_TAP);
    if (!last) { last = performance.now(); requestAnimationFrame(glide); }
  }
  const letGo = () => held.clear();
  addEventListener('blur', letGo); // the release of the key would go unseen
  addEventListener('focusin', (e) => { if (typing(e.target)) letGo(); });

  /** What a key does, other than moving and choosing a tool. Those "under the mouse" need it to be over the map. */
  const ACTS = {
    zoomIn: () => { camera.zoomAt(camera.width / 2, camera.height / 2, 1.3); moved(); },
    zoomOut: () => { camera.zoomAt(camera.width / 2, camera.height / 2, 1 / 1.3); moved(); },
    pawn: () => renderer.goToPawn(),
    ping: (e) => { if (pointer && !e.repeat) app.ping(...cellAt(pointer)); },
    show: (e) => { if (pointer && !e.repeat) app.showPlayers(...cellAt(pointer)); },
  };

  const typing = (el) => el?.matches?.('input, textarea, select, [contenteditable]');
  addEventListener('keydown', (e) => {
    if (typing(e.target) && e.key === 'Escape' && !e.target.closest('dialog')) { e.target.blur(); return; }
    if (typing(e.target) || document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod) letGo(); // macOS does not report keys released while Cmd is down
    const key = e.key.toLowerCase();
    if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
    if (mod && key === 'y') { e.preventDefault(); app.redo(); return; }
    if (mod || e.altKey) return;
    if (e.key === ' ' && !e.target.closest?.('button')) { e.preventDefault(); app.spaceHeld = true; surface.style.cursor = 'grab'; return; }
    if (app.proposal && e.key === 'Escape') { app.dismissProposal(); return; }
    if (app.proposal && e.key === 'Enter' && !e.target.closest?.('button')) { app.acceptProposal(); return; }
    if (app.guestMove?.shown && e.key === 'Escape' && !app.selection) { app.hideGuestMove(); return; }
    if (app.landfalls?.length && e.key === 'Escape' && !app.selection) { app.settleLandfall(false); return; }
    if (app.discoveries?.length && e.key === 'Escape' && !app.selection) { app.dismissDiscoveries(); return; }
    if (e.key === 'Escape') { app.select(null); app.setTool('select'); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { app.deleteSelection(); return; }
    const action = key.startsWith('arrow') ? key.slice(5) : actionFor(key, app.toolset);
    if (Object.hasOwn(MOVES, action ?? '')) { e.preventDefault(); hold(e.code, MOVES[action]); } // or the focused list would scroll along
    else if (action?.startsWith('tool:')) app.setTool(action.slice(5));
    else if (action) ACTS[action](e);
  });
  addEventListener('keyup', (e) => { held.delete(e.code); });
  // Alt alone opens the browser's menu on some systems: not when it was held for a ping.
  addEventListener('keyup', (e) => { if (e.key === 'Alt' && altClicked) { e.preventDefault(); altClicked = false; } });
  for (const type of ['keydown', 'keyup']) addEventListener(type, (e) => {
    if (e.key !== 'Shift' || typing(e.target)) return;
    app.magnet = type === 'keydown';
    if (pointer && !gesture) hover(pointer);
  });
  addEventListener('keyup', (e) => { if (e.key === ' ') { app.spaceHeld = false; surface.style.cursor = tool().cursor; } });

  return { refreshCursor: () => { surface.style.cursor = tool().cursor; renderer.brush = null; } };
}

