/**
 * Unified mouse / touch / pen input via Pointer Events.
 *
 * Events are queued into fixed-size typed arrays and drained by the game
 * during its fixed update, so input is processed in simulation order and no
 * objects are allocated per event.
 */
const MAX_TAPS = 16;

export class Input {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {import('./viewport.js').Viewport} viewport
   */
  constructor(canvas, viewport) {
    this.canvas = canvas;
    this.viewport = viewport;

    /** Last pointer position in world units (for hover effects). */
    this.pointerX = -1;
    this.pointerY = -1;
    /** True while a mouse is over the canvas (no hover on touch screens). */
    this.hasHover = false;

    this._tapX = new Float32Array(MAX_TAPS);
    this._tapY = new Float32Array(MAX_TAPS);
    this._tapCount = 0;
    this._confirm = false;
    this._point = { x: 0, y: 0 };

    this._onPointerDown = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const p = this.viewport.clientToWorld(e.clientX, e.clientY, this._point);
      if (this._tapCount < MAX_TAPS) {
        this._tapX[this._tapCount] = p.x;
        this._tapY[this._tapCount] = p.y;
        this._tapCount++;
      }
    };

    this._onPointerMove = (e) => {
      const p = this.viewport.clientToWorld(e.clientX, e.clientY, this._point);
      this.pointerX = p.x;
      this.pointerY = p.y;
      this.hasHover = e.pointerType === 'mouse';
    };

    this._onPointerLeave = () => {
      this.hasHover = false;
    };

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
        // Let focused buttons (e.g. mute) handle their own keys.
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        this._confirm = true;
      }
    };

    this._onContextMenu = (e) => e.preventDefault();

    canvas.addEventListener('pointerdown', this._onPointerDown, { passive: false });
    canvas.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('pointerleave', this._onPointerLeave);
    canvas.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('keydown', this._onKeyDown);
  }

  /**
   * Calls `handler(x, y)` for every tap queued since the last drain, then clears
   * the queue. Pass a pre-bound function to avoid per-frame closures.
   */
  drainTaps(handler) {
    const count = this._tapCount;
    this._tapCount = 0;
    for (let i = 0; i < count; i++) handler(this._tapX[i], this._tapY[i]);
  }

  /** True once per Space/Enter press. */
  consumeConfirm() {
    const c = this._confirm;
    this._confirm = false;
    return c;
  }

  destroy() {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this._onPointerDown);
    c.removeEventListener('pointermove', this._onPointerMove);
    c.removeEventListener('pointerleave', this._onPointerLeave);
    c.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('keydown', this._onKeyDown);
  }
}
