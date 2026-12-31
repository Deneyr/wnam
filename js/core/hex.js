/**
 * Hexagon geometry (flat top), in axial coordinates (q, r).
 * "World" unit: a cell's radius is 1. The y axis points down.
 */
export const SQRT3 = Math.sqrt(3);

/** Neighbours. DIRS[i] is the cell behind edge i (from corner i to corner i + 1). */
export const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];

/** Corners in integer coordinates (x = X / 2, y = Y * √3 / 2): comparable without rounding errors. */
export const CORNERS_INT = [[2, 0], [1, 1], [-1, 1], [-2, 0], [-1, -1], [1, -1]];
export const CORNERS = CORNERS_INT.map(([x, y]) => [x / 2, (y * SQRT3) / 2]);

export const hexToWorld = (q, r) => [1.5 * q, SQRT3 * (r + q / 2)];
export const hexDistance = (dq, dr) => Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));

export function worldToHex(x, y) {
  const fq = x / 1.5;
  const fr = y / SQRT3 - fq / 2;
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return [q + 0, r + 0]; // + 0: avoids -0
}

/** Every cell at distance ≤ radius. */
export function hexDisk(q, r, radius) {
  const out = [];
  for (let dq = -radius; dq <= radius; dq++) {
    const from = Math.max(-radius, -dq - radius);
    const to = Math.min(radius, -dq + radius);
    for (let dr = from; dr <= to; dr++) out.push([q + dq, r + dr]);
  }
  return out;
}

/** Cells crossed by a segment: avoids gaps when painting fast. */
export function hexLine(q0, r0, q1, r1) {
  const n = hexDistance(q1 - q0, r1 - r0);
  if (n === 0) return [[q0, r0]];
  const [x0, y0] = hexToWorld(q0, r0);
  const [x1, y1] = hexToWorld(q1, r1);
  return Array.from({ length: n + 1 }, (_, i) =>
    worldToHex(x0 + ((x1 - x0) * i) / n + 1e-6, y0 + ((y1 - y0) * i) / n + 1e-6));
}
