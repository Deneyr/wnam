/**
 * Tuiles : découpage technique et invisible du plan, pour stocker, mettre à jour et dessiner par paquets.
 * Une tuile est un hexagone de 37 cases. Elle a la taille d'un biome mais n'en est pas un (voir biomes.js) :
 * les tuiles pavent le plan sans trou, les biomes se posent où l'on veut.
 *
 * Le réseau est engendré par A = (7, -3) et B = (3, 4). C'est le seul choix, à un miroir près,
 * qui ne laisse ni trou ni chevauchement. Il est inscrit dans les fichiers : ne jamais le changer.
 * Une tuile est repérée par (a, b), une case dans sa tuile par un index de 0 à 36.
 */
import { DIRS, hexDisk, hexToWorld } from './hex.js';

const CHUNK_RADIUS = 3;
export const CHUNK_CELLS = 37;
const A = [7, -3];
const B = [3, 4];

export const OFFSETS = hexDisk(0, 0, CHUNK_RADIUS);

const mod = (n, m) => ((n % m) + m) % m;
/** 11q + r (mod 37) est nul sur les centres et distinct pour chacune des 37 cases d'une tuile. */
const signature = (q, r) => mod(11 * q + r, CHUNK_CELLS);
const INDEX_BY_SIGNATURE = new Array(CHUNK_CELLS);
OFFSETS.forEach(([q, r], i) => { INDEX_BY_SIGNATURE[signature(q, r)] = i; });

export const chunkCenter = (a, b) => [A[0] * a + B[0] * b, A[1] * a + B[1] * b];
export const chunkKey = (a, b) => `${a},${b}`;
export const parseKey = (key) => key.split(',').map(Number);

export function cellToChunk(q, r) {
  const i = INDEX_BY_SIGNATURE[signature(q, r)];
  const cq = q - OFFSETS[i][0];
  const cr = r - OFFSETS[i][1];
  return { a: (4 * cq - 3 * cr) / 37 + 0, b: (3 * cq + 7 * cr) / 37 + 0, i };
}

export function chunkCell(a, b, i) {
  const [cq, cr] = chunkCenter(a, b);
  return [cq + OFFSETS[i][0], cr + OFFSETS[i][1]];
}

/** NEIGHBORS[i * 6 + dir] = { da, db, j } : voisin d'une case sans recalcul de coordonnées. */
export const NEIGHBORS = OFFSETS.flatMap(([q, r]) =>
  DIRS.map(([dq, dr]) => {
    const n = cellToChunk(q + dq, r + dr);
    return { da: n.a, db: n.b, j: n.i };
  }));

/** Grand hexagone équivalent à une tuile (il pave aussi le plan). */
export const CHUNK_CORNERS = (() => {
  const around = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]
    .map(([a, b]) => hexToWorld(...chunkCenter(a, b)))
    .sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]));
  return around.map((p, i) => {
    const n = around[(i + 1) % 6];
    return [(p[0] + n[0]) / 3, (p[1] + n[1]) / 3];
  });
})();
export const CHUNK_OUTER = Math.hypot(...CHUNK_CORNERS[0]);

/** Position (décimale) dans le réseau des tuiles, pour borner la zone visible. */
export function worldToLattice(x, y) {
  const q = x / 1.5;
  const r = y / Math.sqrt(3) - q / 2;
  return [(4 * q - 3 * r) / 37, (3 * q + 7 * r) / 37];
}
