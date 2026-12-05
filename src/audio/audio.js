/**
 * Procedural audio via the Web Audio API.
 *
 * Every sound is synthesized at runtime from oscillators and a shared noise
 * buffer, so the game ships zero audio files. Browsers only allow audio after
 * a user gesture: call `unlock()` from an input handler (main.js does this).
 *
 * Two independent mute flags:
 *  - `muted`     the player's choice, persisted in storage.
 *  - `_adMuted`  forced while a portal ad is playing (required by portals).
 */
const MAX_VOICES = 24;
const MASTER_VOLUME = 0.6;

export class AudioManager {
  /** @param {{ get(k: string, f?: any): any, set(k: string, v: any): void }} storage */
  constructor(storage) {
    this._storage = storage;
    /** @type {AudioContext | null} */
    this.ctx = null;
    this.master = null;
    this.muted = storage.get('muted', '0') === '1';
    this._adMuted = false;
    this._voices = 0;
    this._noise = null;
  }

  /** True once the AudioContext exists and is running. */
  get isRunning() {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Create / resume the AudioContext. Safe to call many times. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._targetGain();
      this.master.connect(this.ctx.destination);
      this._noise = this._buildNoise();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  /** Pause the audio clock (e.g. tab hidden). */
  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  toggleMute() {
    this.setMuted(!this.muted);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._storage.set('muted', this.muted ? '1' : '0');
    this._applyGain();
  }

  /** Called by the portal adapter around ad breaks. */
  setAdMuted(muted) {
    this._adMuted = Boolean(muted);
    this._applyGain();
  }

  // ---------------------------------------------------------------- sfx ---

  /** Pop: pitch climbs with the combo count. */
  pop(combo = 1) {
    const f = 440 * Math.pow(2, Math.min(combo, 16) / 12);
    this._tone('sine', f, f * 1.9, 0.13, 0.32);
    this._tone('triangle', f * 2, f * 2.6, 0.07, 0.1);
  }

  /** Multiplier went up. */
  combo(multiplier = 2) {
    const base = 523.25 * Math.pow(2, (multiplier - 2) / 12);
    this._tone('square', base, base, 0.08, 0.08);
    this._tone('square', base * 1.5, base * 1.5, 0.12, 0.08, 0.07);
  }

  bonus() {
    this._tone('square', 880, 880, 0.08, 0.1);
    this._tone('square', 1108.7, 1108.7, 0.08, 0.1, 0.06);
    this._tone('square', 1318.5, 1318.5, 0.16, 0.1, 0.12);
  }

  hurt() {
    this._tone('sawtooth', 240, 70, 0.32, 0.25);
    this._noiseBurst(0.22, 0.25, 900);
  }

  miss() {
    this._tone('sine', 220, 140, 0.09, 0.12);
  }

  click() {
    this._tone('square', 660, 660, 0.04, 0.07);
  }

  tick() {
    this._tone('square', 1200, 1200, 0.035, 0.06);
  }

  start() {
    this._tone('triangle', 392, 392, 0.1, 0.22);
    this._tone('triangle', 523.25, 523.25, 0.1, 0.22, 0.08);
    this._tone('triangle', 783.99, 783.99, 0.18, 0.22, 0.16);
  }

  gameOver() {
    const notes = [523.25, 440, 349.23, 261.63];
    for (let i = 0; i < notes.length; i++) {
      this._tone('triangle', notes[i], notes[i] * 0.98, 0.22, 0.22, i * 0.13);
    }
  }

  newBest() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i++) {
      this._tone('square', notes[i], notes[i], 0.14, 0.1, i * 0.09);
      this._tone('triangle', notes[i] * 2, notes[i] * 2, 0.14, 0.08, i * 0.09);
    }
  }

  // ----------------------------------------------------------- internals ---

  _targetGain() {
    return this.muted || this._adMuted ? 0 : MASTER_VOLUME;
  }

  _applyGain() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this._targetGain(), this.ctx.currentTime, 0.02);
  }

  _canPlay() {
    return this.isRunning && !this.muted && !this._adMuted && this._voices < MAX_VOICES;
  }

  /** One oscillator with an exponential attack/decay envelope. */
  _tone(type, freqStart, freqEnd, duration, volume, delay = 0) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) osc.frequency.exponentialRampToValueAtTime(freqEnd, t0 + duration);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + Math.min(0.01, duration * 0.3));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(this.master);
    this._track(osc, gain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  /** Filtered white-noise burst (impacts, hits). */
  _noiseBurst(duration, volume, cutoff, delay = 0) {
    if (!this._canPlay() || !this._noise) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    src.buffer = this._noise;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t0);
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    this._track(src, gain, filter);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  /** Count live voices and disconnect nodes when they finish (no leaks). */
  _track(source, ...nodes) {
    this._voices++;
    source.onended = () => {
      this._voices--;
      source.disconnect();
      for (let i = 0; i < nodes.length; i++) nodes[i].disconnect();
    };
  }

  _buildNoise() {
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}
