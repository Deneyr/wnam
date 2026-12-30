import { CHUNK_OUTER, chunkCenter, chunkKey, parseKey, worldToLattice } from '../core/chunks.js';
import { hexToWorld } from '../core/hex.js';

/** Tuiles dont l'emprise touche l'écran : [{ a, b, key, x, y }]. margin : débord supplémentaire, en unités monde. */
export function visibleChunks(camera, scene, includeEmpty, margin = 0) {
  const box = camera.bounds(CHUNK_OUTER + 0.5 + margin);
  const corners = [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]].map((p) => worldToLattice(...p));
  const a0 = Math.floor(Math.min(...corners.map((c) => c[0]))), a1 = Math.ceil(Math.max(...corners.map((c) => c[0])));
  const b0 = Math.floor(Math.min(...corners.map((c) => c[1]))), b1 = Math.ceil(Math.max(...corners.map((c) => c[1])));
  const out = [];
  const consider = (a, b, key) => {
    const [x, y] = hexToWorld(...chunkCenter(a, b));
    if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) out.push({ a, b, key, x, y });
  };
  const keys = scene.keys();
  const count = keys.size ?? keys.length;
  if (!includeEmpty && count < (a1 - a0) * (b1 - b0)) {
    for (const key of keys) consider(...parseKey(key), key);
  } else {
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) consider(a, b, chunkKey(a, b));
  }
  return out;
}
