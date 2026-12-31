/** Camera: (x, y) = world point at the centre of the screen, s = size of a cell in pixels. */
const MIN_SCALE = 0.35;
const MAX_SCALE = 64;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Camera {
  x = 0; y = 0; s = 24;
  width = 1; height = 1;
  #flight = null;

  toScreen(x, y) { return [(x - this.x) * this.s + this.width / 2, (y - this.y) * this.s + this.height / 2]; }
  toWorld(px, py) { return [(px - this.width / 2) / this.s + this.x, (py - this.height / 2) / this.s + this.y]; }

  /** Visible rectangle, in world units. */
  bounds(margin = 0) {
    const hw = this.width / 2 / this.s + margin, hh = this.height / 2 / this.s + margin;
    return { x0: this.x - hw, y0: this.y - hh, x1: this.x + hw, y1: this.y + hh };
  }

  panBy(dx, dy) { this.#flight = null; this.x -= dx / this.s; this.y -= dy / this.s; }

  zoomAt(px, py, factor) {
    this.#flight = null;
    const [wx, wy] = this.toWorld(px, py);
    this.s = clamp(this.s * factor, MIN_SCALE, MAX_SCALE);
    this.x = wx - (px - this.width / 2) / this.s;
    this.y = wy - (py - this.height / 2) / this.s;
  }

  jumpTo({ x = this.x, y = this.y, s = this.s }) { this.#flight = null; this.x = x; this.y = y; this.s = clamp(s, MIN_SCALE, MAX_SCALE); }

  flyTo(target, duration = 700) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { this.jumpTo(target); return; }
    this.#flight = {
      from: { x: this.x, y: this.y, s: this.s },
      to: { x: target.x ?? this.x, y: target.y ?? this.y, s: clamp(target.s ?? this.s, MIN_SCALE, MAX_SCALE) },
      t0: performance.now(), duration,
    };
  }

  /** Advances the current animation. Returns true until it is over. */
  step(now) {
    const f = this.#flight;
    if (!f) return false;
    const t = clamp((now - f.t0) / f.duration, 0, 1);
    const k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    this.s = f.from.s * (f.to.s / f.from.s) ** k; // zoom that looks steady to the eye
    this.x = f.from.x + (f.to.x - f.from.x) * k;
    this.y = f.from.y + (f.to.y - f.from.y) * k;
    if (t === 1) this.#flight = null;
    return t < 1;
  }
}
