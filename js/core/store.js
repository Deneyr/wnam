/**
 * Observable document with undo / redo.
 *
 * Every edit is a list of operations { path, value }:
 *   path = ['field'] or ['collection', 'id']; value = undefined deletes the entry.
 * Values are replaced, never modified in place. This single contract serves
 * the history, the autosave, partial rendering and synchronisation alike.
 */
export function createStore(doc, { historyLimit = 200 } = {}) {
  const listeners = new Set();
  const undoStack = [];
  const redoStack = [];

  const read = ([a, b]) => (b === undefined ? doc[a] : doc[a]?.[b]);
  const write = ([a, b], value) => {
    if (b === undefined) doc[a] = value;
    else if (value === undefined) delete doc[a][b];
    else doc[a][b] = value;
  };

  function apply(ops, origin) {
    for (const op of ops) write(op.path, op.value);
    for (const fn of [...listeners]) fn(ops, origin);
  }

  function transact(label, ops, { undoable = true, merge = null } = {}) {
    const changed = ops.filter((op) => !same(read(op.path), op.value));
    if (!changed.length) return false;
    const backward = [];
    for (const op of changed) {
      backward.unshift({ path: op.path, value: read(op.path) });
      write(op.path, op.value); // as we go: two ops may target the same entry
    }
    if (undoable) {
      const last = undoStack.at(-1);
      if (merge && last?.merge === merge) {
        last.forward.push(...changed);
        last.backward.unshift(...backward);
      } else {
        undoStack.push({ label, forward: [...changed], backward, merge });
        if (undoStack.length > historyLimit) undoStack.shift();
      }
      redoStack.length = 0;
    }
    for (const fn of [...listeners]) fn(changed, 'edit');
    return true;
  }

  /** Puts in this history a change made elsewhere: undo and redo are left to whoever made it. */
  function record(label, undoIt, redoIt) {
    undoStack.push({ label, undoIt, redoIt, forward: [], backward: [], merge: null });
    if (undoStack.length > historyLimit) undoStack.shift();
    redoStack.length = 0;
  }

  /** Changes a few fields of an entry outside this history. The steps already in it learn the new values, so that undoing them does not bring the old ones back. */
  function amend(label, path, patch) {
    for (const { forward, backward } of [...undoStack, ...redoStack]) {
      for (const list of [forward, backward]) list.forEach((op, i) => {
        if (op.value && op.path[0] === path[0] && op.path[1] === path[1]) list[i] = { ...op, value: { ...op.value, ...patch } };
      });
    }
    return transact(label, [{ path, value: { ...read(path), ...patch } }], { undoable: false });
  }

  /**
   * A change made by someone else, outside this history. Undoing a step must undo that step only: the fields it did not change
   * learn the new values, back to the step that last set them. together: fields that only make sense as a whole.
   */
  function follow(label, path, value, together = []) {
    const before = read(path);
    if (before && value) {
      const alone = [...new Set([...Object.keys(before), ...Object.keys(value)])].filter((f) => !together.includes(f)).map((f) => [f]);
      const groups = [together, ...alone].filter((g) => !alike(g, before, value));
      trace([...undoStack].reverse(), ['forward', 'backward'], path, groups, value);
      trace([...redoStack].reverse(), ['backward', 'forward'], path, groups, value);
    }
    return transact(label, [{ path, value }], { undoable: false });
  }
  /** near: the side of each step that leads to the present state. */
  function trace(steps, [near, far], path, groups, value) {
    for (const step of steps) {
      if (!groups.length) return;
      const rank = (side) => step[side].findLastIndex((op) => op.path[0] === path[0] && op.path[1] === path[1]);
      const a = rank(near), b = rank(far);
      if (a < 0) continue;
      const here = step[near][a], there = step[far][b];
      if (here.value) step[near][a] = { ...here, value: withFields(here.value, groups.flat(), value) };
      groups = here.value && there.value ? groups.filter((g) => alike(g, here.value, there.value)) : [];
      if (groups.length) step[far][b] = { ...there, value: withFields(there.value, groups.flat(), value) };
    }
  }

  function undo() {
    const entry = undoStack.pop();
    if (!entry) return null;
    redoStack.push(entry);
    entry.merge = null;
    if (entry.undoIt) entry.undoIt(); else apply(entry.backward, 'undo');
    return entry.label;
  }

  function redo() {
    const entry = redoStack.pop();
    if (!entry) return null;
    undoStack.push(entry);
    if (entry.redoIt) entry.redoIt(); else apply(entry.forward, 'redo');
    return entry.label;
  }

  return {
    get doc() { return doc; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    transact, record, amend, follow, undo, redo,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

const alike = (fields, a, b) => fields.every((f) => same(a[f], b[f]));
/** A copy of an entry, with these fields taken from another one. */
function withFields(entry, fields, source) {
  const out = { ...entry };
  for (const f of fields) if (source[f] === undefined) delete out[f]; else out[f] = source[f];
  return out;
}
const same = (a, b) => a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b));
