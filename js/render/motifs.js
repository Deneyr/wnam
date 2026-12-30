/** Petits motifs dessinés dans les cases quand on est assez près. Coordonnées : unité = rayon d'une case. */
const poly = (c, x, y, pts) => {
  c.moveTo(x + pts[0], y + pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(x + pts[i], y + pts[i + 1]);
};
const tree = (c, x, y, k) => { poly(c, x, y, [-0.15 * k, 0.14 * k, 0, -0.24 * k, 0.15 * k, 0.14 * k]); c.closePath(); };
const peak = (c, x, y, k) => { poly(c, x, y, [-0.36 * k, 0.24 * k, 0, -0.34 * k, 0.36 * k, 0.24 * k]); c.closePath(); };
const wave = (c, x, y, w) => { c.moveTo(x - w, y); c.quadraticCurveTo(x - w / 2, y - 0.12, x, y); c.quadraticCurveTo(x + w / 2, y + 0.12, x + w, y); };
const spots = [[-0.42, -0.2], [0.05, -0.45], [0.42, -0.08], [-0.15, 0.12], [0.25, 0.42], [-0.45, 0.4]];

/** code terrain → { color, mode: 'fill' | 'stroke', draw(ctx, x, y, variante 0..5) } */
export const MOTIFS = {
  p: { color: 'rgba(40,80,20,.32)', mode: 'stroke', draw(c, x, y, v) {
    for (const i of [v % 6, (v + 2) % 6]) { const [a, b] = spots[i]; poly(c, x + a, y + b, [-0.07, -0.1, 0, 0.04, 0.07, -0.1]); }
  } },
  f: { color: 'rgba(12,58,34,.55)', mode: 'fill', draw(c, x, y, v) {
    for (const i of [v % 6, (v + 2) % 6, (v + 3) % 6]) tree(c, x + spots[i][0], y + spots[i][1], 1.15);
  } },
  j: { color: 'rgba(4,46,26,.6)', mode: 'fill', draw(c, x, y, v) {
    for (let i = 0; i < 5; i++) { const [a, b] = spots[(v + i) % 6]; c.moveTo(x + a + 0.15, y + b); c.arc(x + a, y + b, 0.15, 0, 7); }
  } },
  m: { color: 'rgba(25,60,60,.5)', mode: 'stroke', draw(c, x, y, v) {
    for (const i of [v % 6, (v + 3) % 6]) { const [a, b] = spots[i]; wave(c, x + a * 0.8, y + b, 0.2); poly(c, x + a * 0.8, y + b - 0.05, [0, 0, 0, -0.2]); }
  } },
  c: { color: 'rgba(80,80,20,.45)', mode: 'stroke', draw(c, x, y, v) {
    const f = v % 2 ? 1 : -1;
    c.moveTo(x - 0.5 * f, y + 0.12); c.quadraticCurveTo(x - 0.22 * f, y - 0.32, x + 0.06 * f, y + 0.12);
    c.moveTo(x - 0.08 * f, y + 0.3); c.quadraticCurveTo(x + 0.22 * f, y - 0.16, x + 0.52 * f, y + 0.3);
  } },
  t: { color: 'rgba(48,44,58,.55)', mode: 'fill', draw(c, x, y, v) {
    const f = v % 2 ? 1 : -1; peak(c, x - 0.2 * f, y - 0.02, 1.15); peak(c, x + 0.32 * f, y + 0.18, 0.8);
  } },
  n: { color: 'rgba(120,150,175,.6)', mode: 'stroke', draw(c, x, y, v) {
    for (const i of [v % 6, (v + 3) % 6]) { const [a, b] = spots[i]; poly(c, x + a, y + b, [-0.1, 0, 0.1, 0]); poly(c, x + a, y + b, [-0.05, -0.09, 0.05, 0.09]); poly(c, x + a, y + b, [-0.05, 0.09, 0.05, -0.09]); }
  } },
  d: { color: 'rgba(150,100,30,.45)', mode: 'stroke', draw(c, x, y, v) {
    const o = (v - 2.5) * 0.05; wave(c, x + o, y - 0.25, 0.42); wave(c, x - o, y + 0.22, 0.42);
  } },
  v: { color: 'rgba(255,150,60,.6)', mode: 'stroke', draw(c, x, y, v) {
    const f = v % 2 ? 1 : -1; poly(c, x, y, [-0.5 * f, -0.3, -0.15 * f, -0.05, -0.2 * f, 0.2, 0.2 * f, 0.4]); poly(c, x, y, [-0.15 * f, -0.05, 0.3 * f, -0.2, 0.5 * f, -0.02]);
  } },
  r: { color: 'rgba(30,18,32,.5)', mode: 'stroke', draw(c, x, y, v) {
    const [a, b] = spots[v % 6]; poly(c, x + a * 0.5, y + b * 0.5, [0, 0.3, 0, -0.25]); poly(c, x + a * 0.5, y + b * 0.5, [-0.2, -0.2, 0, 0, 0.2, -0.12]);
  } },
  l: { color: 'rgba(255,255,255,.5)', mode: 'stroke', draw(c, x, y, v) { wave(c, x, y + (v - 2) * 0.1, 0.3); } },
  h: { color: 'rgba(255,255,255,.35)', mode: 'stroke', draw(c, x, y, v) { if (v % 2) wave(c, x, y + (v - 2) * 0.1, 0.26); } },
  o: { color: 'rgba(255,255,255,.2)', mode: 'stroke', draw(c, x, y, v) { if (v === 0) wave(c, x, y, 0.3); } },
};
