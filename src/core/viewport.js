/**
 * Responsive canvas viewport.
 *
 * The game works in "world units": the shorter screen side is always
 * DESIGN_MIN units long, and the longer side grows with the aspect ratio. A
 * portrait phone gets roughly 720 x 1560 units, a 16:9 desktop 1280 x 720.
 * Gameplay code reads `width` / `height` and never deals with CSS pixels or
 * devicePixelRatio.
 */
export const DESIGN_MIN = 720;

/** Upper bound on backing-store pixels, so 4K/retina screens keep 60 fps. */
const MAX_PIXELS = 2560 * 1440;

export class Viewport {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ maxDpr?: number }} [options]
   */
  constructor(canvas, { maxDpr = 2 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.maxDpr = maxDpr;

    /** World size in game units. */
    this.width = DESIGN_MIN;
    this.height = DESIGN_MIN;
    /** CSS pixels per world unit. */
    this.scale = 1;
    /** Device pixels per world unit (what the context transform uses). */
    this.pixelRatio = 1;
    this.dpr = 1;
    this.cssWidth = 0;
    this.cssHeight = 0;

    this._listeners = [];
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', this._onResize);

    this.resize();
  }

  resize() {
    const cssW = Math.max(1, Math.floor(window.innerWidth));
    const cssH = Math.max(1, Math.floor(window.innerHeight));
    let dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    dpr = Math.min(dpr, Math.sqrt(MAX_PIXELS / (cssW * cssH)));
    dpr = Math.max(dpr, 0.5);

    if (cssW === this.cssWidth && cssH === this.cssHeight && dpr === this.dpr) return;

    this.cssWidth = cssW;
    this.cssHeight = cssH;
    this.dpr = dpr;

    const canvas = this.canvas;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    this.scale = Math.min(cssW, cssH) / DESIGN_MIN;
    this.width = cssW / this.scale;
    this.height = cssH / this.scale;
    this.pixelRatio = this.scale * dpr;
    this.ctx.imageSmoothingEnabled = true;

    for (let i = 0; i < this._listeners.length; i++) this._listeners[i](this);
  }

  /** Register a callback fired after every effective resize. Returns an unsubscribe function. */
  onResize(fn) {
    this._listeners.push(fn);
    return () => {
      const i = this._listeners.indexOf(fn);
      if (i >= 0) this._listeners.splice(i, 1);
    };
  }

  /** Reset the transform so drawing happens in world units. Call once per frame. */
  beginFrame() {
    const r = this.pixelRatio;
    this.ctx.setTransform(r, 0, 0, r, 0, 0);
  }

  /** Convert client (CSS pixel) coordinates to world units, writing into `out`. */
  clientToWorld(clientX, clientY, out) {
    const rect = this.canvas.getBoundingClientRect();
    out.x = (clientX - rect.left) / this.scale;
    out.y = (clientY - rect.top) / this.scale;
    return out;
  }

  destroy() {
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    if (window.visualViewport) window.visualViewport.removeEventListener('resize', this._onResize);
    this._listeners.length = 0;
  }
}
