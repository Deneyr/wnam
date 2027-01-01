/** Fixed pseudo-random values: same point, same value, on every computer. */
export function hash2(x, y) {
  let h = Math.imul(Math.floor(x) | 0, 374761393) ^ Math.imul(Math.floor(y) | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const COS = Float64Array.from({ length: 256 }, (_, i) => Math.cos((i / 128) * Math.PI));
const SIN = Float64Array.from({ length: 256 }, (_, i) => Math.sin((i / 128) * Math.PI));
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const wrap = (v, n) => (n ? ((v % n) + n) % n : v);
/** Slope at a corner of the grid, applied to the distance to that corner. */
function pull(i, j, dx, dy) { // hash2() for whole numbers, of which only the top 8 bits matter
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  const a = (h ^ (h >>> 16)) >>> 24;
  return COS[a] * dx + SIN[a] * dy;
}

/** Gradient noise, about -1 to 1. period: repeats every n units, for a seamless tile. */
export function noise(x, y, period = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, u = ease(fx), v = ease(fy);
  const i0 = wrap(x0, period), i1 = wrap(x0 + 1, period), j0 = wrap(y0, period), j1 = wrap(y0 + 1, period);
  const top = pull(i0, j0, fx, fy) * (1 - u) + pull(i1, j0, fx - 1, fy) * u;
  const bottom = pull(i0, j1, fx, fy - 1) * (1 - u) + pull(i1, j1, fx - 1, fy - 1) * u;
  return 1.5 * (top * (1 - v) + bottom * v);
}
