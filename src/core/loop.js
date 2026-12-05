/**
 * Fixed-timestep game loop.
 *
 * Simulation always advances in constant `step` increments (default 1/60 s),
 * so gameplay is deterministic regardless of display refresh rate. Rendering
 * runs once per animation frame and receives `alpha` (0..1), the fraction of a
 * step left in the accumulator, for smooth interpolation between states.
 */
export class GameLoop {
  /**
   * @param {object} options
   * @param {(dt: number) => void} options.update  Called with the fixed step in seconds.
   * @param {(alpha: number) => void} options.render  Called once per frame.
   * @param {number} [options.step=1/60]  Fixed simulation step in seconds.
   * @param {number} [options.maxFrameTime=0.25]  Clamp for long frames (tab switches, breakpoints).
   * @param {number} [options.maxStepsPerFrame=5]  Guard against the "spiral of death".
   */
  constructor({ update, render, step = 1 / 60, maxFrameTime = 0.25, maxStepsPerFrame = 5 }) {
    this.update = update;
    this.render = render;
    this.step = step;
    this.maxFrameTime = maxFrameTime;
    this.maxStepsPerFrame = maxStepsPerFrame;
    this.fps = 60;

    this._running = false;
    this._raf = 0;
    this._last = 0;
    this._acc = 0;
    this._tick = this._tick.bind(this);
  }

  get running() {
    return this._running;
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._last = performance.now();
    this._acc = 0;
    this._raf = requestAnimationFrame(this._tick);
  }

  stop() {
    this._running = false;
    cancelAnimationFrame(this._raf);
  }

  _tick(now) {
    if (!this._running) return;

    let frame = (now - this._last) / 1000;
    this._last = now;
    if (frame > this.maxFrameTime) frame = this.maxFrameTime;
    if (frame < 0) frame = 0;

    this._acc += frame;
    let steps = 0;
    while (this._acc >= this.step && steps < this.maxStepsPerFrame) {
      this.update(this.step);
      this._acc -= this.step;
      steps++;
    }
    // Still behind after the max steps: drop the backlog instead of spiralling.
    if (this._acc >= this.step) this._acc = 0;

    this.render(this._acc / this.step);

    if (frame > 0) this.fps += (1 / frame - this.fps) * 0.05;
    this._raf = requestAnimationFrame(this._tick);
  }
}
