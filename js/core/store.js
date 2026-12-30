/**
 * Document observable avec annuler / rétablir.
 *
 * Toute modification est une liste d'opérations { path, value } :
 *   path = ['champ'] ou ['collection', 'id'] ; value = undefined supprime l'entrée.
 * Les valeurs sont remplacées, jamais modifiées en place. Ce contrat unique sert à la fois
 * à l'historique, à la sauvegarde automatique, au rendu partiel et à la synchronisation.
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
      write(op.path, op.value); // au fil de l'eau : deux ops peuvent viser la même entrée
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

  function undo() {
    const entry = undoStack.pop();
    if (!entry) return null;
    redoStack.push(entry);
    entry.merge = null;
    apply(entry.backward, 'undo');
    return entry.label;
  }

  function redo() {
    const entry = redoStack.pop();
    if (!entry) return null;
    undoStack.push(entry);
    apply(entry.forward, 'redo');
    return entry.label;
  }

  return {
    get doc() { return doc; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    transact, undo, redo,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

const same = (a, b) => a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b));
