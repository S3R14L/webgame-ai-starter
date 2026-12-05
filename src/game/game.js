/**
 * Orbit Pop: a one-screen arcade game.
 *
 * Pop drifting orbs before they fade. Quick consecutive pops build a combo
 * multiplier, gold orbs add time, spiky orbs cost time. A round lasts
 * TUNING.roundTime seconds; a rewarded ad can buy one continue per run.
 *
 * Structure:
 *  - update(dt) runs at a fixed 60 Hz (see core/loop.js): input, rules, motion.
 *  - render(alpha) draws the current state, interpolating motion by alpha.
 *  - All short-lived objects (orbs, particles, popup texts) come from pools.
 */
import { Pool } from '../core/pool.js';
import { TAU, clamp, lerp, rand, randInt, easeOutBack, easeOutCubic, roundRectPath } from '../core/math.js';
import { TUNING, COLORS, FONTS } from './config.js';
import { buildOrbSprites, spriteSizeFor } from './sprites.js';

const STATE = Object.freeze({ MENU: 0, PLAYING: 1, GAME_OVER: 2 });
const KIND = Object.freeze({ NORMAL: 0, GOLD: 1, SPIKE: 2 });

/** Space reserved at the top of the screen for the HUD. */
const HUD_HEIGHT = 130;
const GAME_OVER_INTRO = 0.7;
const SPAWN_GROW = 0.25;
const DESPAWN_SHRINK = 0.3;

function createOrb() {
  return { x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, r: 0, kind: 0, color: 0, age: 0, life: 0, spin: 0, phase: 0 };
}

function createParticle() {
  return { x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 4, color: '#fff', ring: false };
}

function createText() {
  return { x: 0, y: 0, vy: 0, life: 0, maxLife: 1, text: '', color: '#fff', font: '' };
}

function createButton(label, primary) {
  return { x: 0, y: 0, w: 0, h: 0, label, primary, visible: false };
}

function buttonHit(b, x, y) {
  return b.visible && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
}

export class Game {
  /**
   * @param {object} deps
   * @param {import('../core/viewport.js').Viewport} deps.viewport
   * @param {import('../core/input.js').Input} deps.input
   * @param {import('../audio/audio.js').AudioManager} deps.audio
   * @param {import('../sdk/portalAdapter.js').PortalAdapter} deps.portal
   * @param {typeof import('../core/storage.js').storage} deps.storage
   * @param {{ fps: number } | null} [deps.stats]  Pass the loop to show an FPS counter.
   */
  constructor({ viewport, input, audio, portal, storage, stats = null }) {
    this.viewport = viewport;
    this.input = input;
    this.audio = audio;
    this.portal = portal;
    this.storage = storage;
    this.stats = stats;

    this.sprites = buildOrbSprites();
    this.orbs = new Pool(createOrb, undefined, TUNING.maxOrbs);
    this.particles = new Pool(createParticle, undefined, TUNING.maxParticles);
    this.texts = new Pool(createText, undefined, 24);
    this.stars = buildStars(90);

    this.buttons = {
      retry: createButton('Play again', true),
      cont: createButton(`▶  Continue  +${TUNING.continueTime}s`, false),
    };
    this.panel = { x: 0, y: 0, w: 0 };

    this.state = STATE.MENU;
    this.time = 0;
    this.score = 0;
    this.displayScore = 0;
    this.best = storage.getNumber('best', 0);
    this.newBest = false;
    this.timeLeft = 0;
    this.playTime = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.multiplier = 1;
    this.spawnTimer = 0;
    this.ambientTimer = 0;
    this.lastTick = 0;
    this.usedContinue = false;
    this.overTimer = 0;

    this.paused = false;
    this.adActive = false;
    this.busy = false;

    this.shake = 0;
    this.flash = 0;
    this.multPulse = 0;

    // Cached HUD strings: rebuilt only when the value changes (no per-frame garbage).
    this._labels = { score: '', scoreVal: -1, time: '', timeVal: -1, mult: '', multVal: -1, best: '', bestVal: -1 };

    this._portalLabel = `portal: ${portal.portal}`;
    this._bg = null;
    this._titleGrad = null;
    this._onTap = this._onTap.bind(this);
    viewport.onResize(() => this._layout());
    this._layout();
  }

  // ------------------------------------------------------------ public API ---

  /** Pause gameplay (tab hidden, portal request). Resumes on the next tap. */
  pause() {
    if (this.state !== STATE.PLAYING || this.paused) return;
    this.paused = true;
    this.portal.gameplayStop();
  }

  /** Freeze everything while a portal ad is on screen. */
  setAdActive(active) {
    this.adActive = active;
  }

  update(dt) {
    this.time += dt;
    this.input.drainTaps(this._onTap);
    if (this.input.consumeConfirm()) this._onConfirm();
    if (this.paused || this.adActive) return;

    this.shake = Math.max(0, this.shake - dt * 1.8);
    this.flash = Math.max(0, this.flash - dt * 3);
    this.multPulse = Math.max(0, this.multPulse - dt * 3);
    this.displayScore += (this.score - this.displayScore) * Math.min(1, dt * 12);
    if (Math.abs(this.score - this.displayScore) < 0.5) this.displayScore = this.score;

    if (this.state === STATE.PLAYING) {
      this._updatePlaying(dt);
    } else if (this.state === STATE.MENU) {
      this.ambientTimer -= dt;
      if (this.ambientTimer <= 0) {
        this._spawnOrb(KIND.NORMAL);
        this.ambientTimer = 0.55;
      }
    } else {
      this.overTimer = Math.max(0, this.overTimer - dt);
    }

    this._updateOrbs(dt);
    this._updateParticles(dt);
    this._updateTexts(dt);
  }

  render(alpha) {
    const vp = this.viewport;
    const ctx = vp.ctx;
    const W = vp.width;
    const H = vp.height;

    vp.beginFrame();
    ctx.fillStyle = this._bg;
    ctx.fillRect(0, 0, W, H);
    this._drawStars(ctx, W, H);

    const frozen = this.paused || this.adActive;
    ctx.save();
    if (this.shake > 0 && !frozen) {
      const s = this.shake * this.shake * TUNING.maxShake;
      ctx.translate((Math.random() * 2 - 1) * s, (Math.random() * 2 - 1) * s);
    }
    this._drawOrbs(ctx, frozen ? 1 : alpha);
    this._drawParticles(ctx, frozen ? 1 : alpha);
    if (this.state !== STATE.GAME_OVER) this._drawTexts(ctx);
    ctx.restore();

    if (this.flash > 0) {
      ctx.globalAlpha = this.flash * 0.3;
      ctx.fillStyle = COLORS.danger;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }

    if (this.state === STATE.MENU) this._drawMenu(ctx, W, H);
    else if (this.state === STATE.PLAYING) this._drawHud(ctx, W);
    else {
      this._drawGameOver(ctx, W, H);
      this._drawTexts(ctx); // Popups ("No reward this time") sit above the panel.
    }

    if (this.paused) this._drawPaused(ctx, W, H);
    else if (this.busy) {
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(0, 0, W, H);
    }

    if (this.stats) {
      ctx.font = FONTS.tiny;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = COLORS.dim;
      ctx.fillText(`${Math.round(this.stats.fps)} fps`, W - 12, H - 12);
    }
  }

  // ----------------------------------------------------------- game flow ---

  _startRound() {
    this.orbs.releaseAll();
    this.texts.releaseAll();
    this.score = 0;
    this.displayScore = 0;
    this.timeLeft = TUNING.roundTime;
    this.playTime = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.multiplier = 1;
    this.spawnTimer = 0.15;
    this.lastTick = Math.ceil(this.timeLeft);
    this.usedContinue = false;
    this.newBest = false;
    this.buttons.retry.visible = false;
    this.buttons.cont.visible = false;
    this.state = STATE.PLAYING;
    this.audio.start();
    this.portal.gameplayStart();
  }

  _gameOver() {
    this.state = STATE.GAME_OVER;
    this.timeLeft = 0;
    this.portal.gameplayStop();
    this._resetCombo();
    this.overTimer = GAME_OVER_INTRO;
    this.newBest = this.score > this.best;
    if (this.newBest) {
      this.best = this.score;
      this.storage.set('best', this.best);
      this.portal.happyTime();
      this.audio.newBest();
    } else {
      this.audio.gameOver();
    }
    this.buttons.retry.visible = true;
    this.buttons.cont.visible = !this.usedContinue && this.score > 0;
    this._layout();

    // Let remaining orbs fade out quickly.
    const orbs = this.orbs.active;
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      o.life = Math.min(o.life, o.age + DESPAWN_SHRINK);
    }
  }

  /** "Play again": interstitial at a natural break, then a fresh round. */
  async _retry() {
    this.busy = true;
    await this.portal.commercialBreak();
    this.busy = false;
    this._startRound();
  }

  /** "Continue": rewarded ad, then resume with bonus time. */
  async _continue() {
    this.busy = true;
    const rewarded = await this.portal.rewardedBreak();
    this.busy = false;
    if (this.state !== STATE.GAME_OVER) return;

    const W = this.viewport.width;
    const H = this.viewport.height;
    if (!rewarded) {
      this._popup(W / 2, this.buttons.cont.y + this.buttons.cont.h + 34, 'No reward this time', COLORS.dim, FONTS.label);
      return;
    }
    this.usedContinue = true;
    this.buttons.retry.visible = false;
    this.buttons.cont.visible = false;
    this.timeLeft = TUNING.continueTime;
    this.lastTick = Math.ceil(this.timeLeft);
    this.spawnTimer = 0.3;
    this.state = STATE.PLAYING;
    this._popup(W / 2, H / 2, `+${TUNING.continueTime}s`, COLORS.gold, FONTS.big);
    this.audio.start();
    this.portal.gameplayStart();
  }

  _updatePlaying(dt) {
    this.playTime += dt;
    this.timeLeft -= dt;

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this._resetCombo();
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this._spawnOrb();
      const d = this._difficulty();
      this.spawnTimer = lerp(TUNING.spawnIntervalStart, TUNING.spawnIntervalEnd, d) * rand(0.7, 1.3);
    }

    const sec = Math.ceil(this.timeLeft);
    if (sec !== this.lastTick) {
      this.lastTick = sec;
      if (sec > 0 && sec <= 5) this.audio.tick();
    }

    if (this.timeLeft <= 0) this._gameOver();
  }

  _difficulty() {
    return clamp(this.playTime / TUNING.rampTime, 0, 1);
  }

  _resetCombo() {
    this.combo = 0;
    this.comboTimer = 0;
    this.multiplier = 1;
  }

  // --------------------------------------------------------------- input ---

  _onTap(x, y) {
    if (this.adActive || this.busy) return;
    if (this.paused) {
      this._resume();
      return;
    }
    if (this.state === STATE.MENU) {
      this._startRound();
    } else if (this.state === STATE.PLAYING) {
      this._tapPlaying(x, y);
    } else if (this.overTimer <= 0) {
      if (buttonHit(this.buttons.retry, x, y)) {
        this.audio.click();
        this._retry();
      } else if (buttonHit(this.buttons.cont, x, y)) {
        this.audio.click();
        this._continue();
      }
    }
  }

  _onConfirm() {
    if (this.adActive || this.busy) return;
    if (this.paused) this._resume();
    else if (this.state === STATE.MENU) this._startRound();
    else if (this.state === STATE.GAME_OVER && this.overTimer <= 0) {
      this.audio.click();
      this._retry();
    }
  }

  _resume() {
    this.paused = false;
    this.portal.gameplayStart();
  }

  _tapPlaying(x, y) {
    const orbs = this.orbs.active;
    let hit = -1;
    let bestDist = Infinity;
    // Pick the orb whose center is relatively closest, so overlapping orbs
    // resolve the way the player expects.
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      const rr = o.r * this._orbScale(o) * TUNING.touchSlop;
      if (rr <= 0) continue;
      const dx = x - o.x;
      const dy = y - o.y;
      const d = (dx * dx + dy * dy) / (rr * rr);
      if (d <= 1 && d < bestDist) {
        bestDist = d;
        hit = i;
      }
    }
    if (hit >= 0) this._pop(hit);
    else this._miss(x, y);
  }

  _pop(index) {
    const o = this.orbs.active[index];
    const W = this.viewport.width;

    if (o.kind === KIND.NORMAL) {
      this.combo++;
      this.comboTimer = TUNING.comboWindow;
      const mult = Math.min(TUNING.maxMultiplier, 1 + Math.floor((this.combo - 1) / TUNING.popsPerMultiplier));
      if (mult > this.multiplier) {
        this.multPulse = 1;
        this.audio.combo(mult);
        this._popup(W / 2, HUD_HEIGHT + 50, `x${mult} COMBO!`, COLORS.accent2, FONTS.big);
      }
      this.multiplier = mult;
      const points = TUNING.pointsPerPop * mult;
      this.score += points;
      const color = COLORS.normal[o.color];
      this._popup(o.x, o.y, `+${points}`, color, FONTS.popup);
      this._burst(o.x, o.y, o.r, color, TUNING.particleBurst);
      this.audio.pop(this.combo);
      this._addShake(0.12);
    } else if (o.kind === KIND.GOLD) {
      const points = TUNING.goldPoints * this.multiplier;
      this.score += points;
      this.timeLeft += TUNING.goldTimeBonus;
      this._popup(o.x, o.y - 24, `+${TUNING.goldTimeBonus}s`, COLORS.gold, FONTS.big);
      this._popup(o.x, o.y + 22, `+${points}`, COLORS.gold, FONTS.popup);
      this._burst(o.x, o.y, o.r, COLORS.gold, TUNING.particleBurst * 2);
      this.audio.bonus();
      this._addShake(0.2);
    } else {
      this.timeLeft = Math.max(0, this.timeLeft - TUNING.spikeTimePenalty);
      this._resetCombo();
      this._popup(o.x, o.y, `-${TUNING.spikeTimePenalty}s`, COLORS.danger, FONTS.big);
      this._burst(o.x, o.y, o.r, COLORS.danger, TUNING.particleBurst * 2);
      this.audio.hurt();
      this._addShake(0.65);
      this.flash = 1;
    }

    this.orbs.releaseAt(index);
  }

  _miss(x, y) {
    if (this.combo > 0) this._resetCombo();
    this.audio.miss();
    this._ring(x, y, 10, COLORS.faint, 0.3);
  }

  _addShake(amount) {
    this.shake = Math.min(1, this.shake + amount);
  }

  // ------------------------------------------------------------ entities ---

  _spawnOrb(forcedKind) {
    if (this.orbs.size >= TUNING.maxOrbs) return;
    const W = this.viewport.width;
    const H = this.viewport.height;
    const d = this._difficulty();

    let kind = forcedKind;
    if (kind === undefined) {
      const roll = Math.random();
      kind = KIND.NORMAL;
      if (roll < TUNING.goldChance) kind = KIND.GOLD;
      else if (this.playTime > TUNING.spikeUnlockTime && roll < TUNING.goldChance + TUNING.spikeChance * (0.6 + d * 0.4)) {
        kind = KIND.SPIKE;
      }
    }

    const r = kind === KIND.GOLD ? TUNING.orbRadiusMin : rand(TUNING.orbRadiusMin, TUNING.orbRadiusMax);
    const margin = r + 12;
    let x = W / 2;
    let y = (HUD_HEIGHT + H) / 2;
    for (let attempt = 0; attempt < 8; attempt++) {
      x = rand(margin, Math.max(margin, W - margin));
      y = rand(HUD_HEIGHT + margin, Math.max(HUD_HEIGHT + margin, H - margin));
      if (!this._overlapsOrb(x, y, r)) break;
    }

    const speed = rand(TUNING.orbSpeedMin, TUNING.orbSpeedMax) * (1 + d * 0.6);
    const angle = rand(0, TAU);
    const o = this.orbs.acquire();
    o.x = o.px = x;
    o.y = o.py = y;
    o.vx = Math.cos(angle) * speed;
    o.vy = Math.sin(angle) * speed;
    o.r = r;
    o.kind = kind;
    o.color = randInt(0, COLORS.normal.length - 1);
    o.age = 0;
    o.life = kind === KIND.GOLD ? TUNING.goldLife : rand(TUNING.orbLifeMin, TUNING.orbLifeMax) * (1 - d * 0.25);
    if (this.state === STATE.MENU) o.life *= 1.8;
    o.spin = rand(0, TAU);
    o.phase = rand(0, TAU);
  }

  _overlapsOrb(x, y, r) {
    const orbs = this.orbs.active;
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      const dx = x - o.x;
      const dy = y - o.y;
      const min = r + o.r;
      if (dx * dx + dy * dy < min * min) return true;
    }
    return false;
  }

  /** Visual + hit scale: grows in on spawn, shrinks out at end of life. */
  _orbScale(o) {
    const grow = easeOutBack(clamp(o.age / SPAWN_GROW, 0, 1));
    const shrink = easeOutCubic(clamp((o.life - o.age) / DESPAWN_SHRINK, 0, 1));
    return grow * shrink;
  }

  _updateOrbs(dt) {
    const W = this.viewport.width;
    const H = this.viewport.height;
    const orbs = this.orbs.active;
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      o.px = o.x;
      o.py = o.y;
      o.age += dt;
      if (o.age >= o.life) {
        this.orbs.releaseAt(i);
        continue;
      }
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.spin += dt * (o.kind === KIND.SPIKE ? 1.5 : 0.4);

      // Bounce inside the play area (also re-clamps after a resize).
      if (o.x < o.r) {
        o.x = o.r;
        o.vx = Math.abs(o.vx);
      } else if (o.x > W - o.r) {
        o.x = W - o.r;
        o.vx = -Math.abs(o.vx);
      }
      if (o.y < HUD_HEIGHT + o.r) {
        o.y = HUD_HEIGHT + o.r;
        o.vy = Math.abs(o.vy);
      } else if (o.y > H - o.r) {
        o.y = H - o.r;
        o.vy = -Math.abs(o.vy);
      }
    }
  }

  _burst(x, y, radius, color, count) {
    for (let i = 0; i < count; i++) {
      if (this.particles.size >= TUNING.maxParticles) break;
      const p = this.particles.acquire();
      const a = rand(0, TAU);
      const speed = rand(140, 460);
      p.x = p.px = x + Math.cos(a) * radius * 0.5;
      p.y = p.py = y + Math.sin(a) * radius * 0.5;
      p.vx = Math.cos(a) * speed;
      p.vy = Math.sin(a) * speed;
      p.maxLife = p.life = rand(0.35, 0.7);
      p.size = rand(4, 9);
      p.color = color;
      p.ring = false;
    }
    this._ring(x, y, radius, color, 0.35);
  }

  _ring(x, y, radius, color, life) {
    if (this.particles.size >= TUNING.maxParticles) return;
    const p = this.particles.acquire();
    p.x = p.px = x;
    p.y = p.py = y;
    p.vx = p.vy = 0;
    p.maxLife = p.life = life;
    p.size = radius;
    p.color = color;
    p.ring = true;
  }

  _updateParticles(dt) {
    const list = this.particles.active;
    const drag = Math.max(0, 1 - 4 * dt);
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.releaseAt(i);
        continue;
      }
      p.px = p.x;
      p.py = p.y;
      if (p.ring) {
        p.size += 240 * dt;
      } else {
        p.vx *= drag;
        p.vy = p.vy * drag + 500 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
  }

  _popup(x, y, text, color, font) {
    if (this.texts.size >= 24) return;
    const t = this.texts.acquire();
    t.x = x;
    t.y = y;
    t.vy = -90;
    t.maxLife = t.life = 0.9;
    t.text = text;
    t.color = color;
    t.font = font;
  }

  _updateTexts(dt) {
    const list = this.texts.active;
    for (let i = list.length - 1; i >= 0; i--) {
      const t = list[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.texts.releaseAt(i);
        continue;
      }
      t.y += t.vy * dt;
      t.vy *= Math.max(0, 1 - 3 * dt);
    }
  }

  // ------------------------------------------------------------- drawing ---

  _layout() {
    const vp = this.viewport;
    const ctx = vp.ctx;
    const W = vp.width;
    const H = vp.height;

    this._bg = ctx.createLinearGradient(0, 0, 0, H);
    this._bg.addColorStop(0, COLORS.bgTop);
    this._bg.addColorStop(1, COLORS.bgBottom);

    this._titleGrad = ctx.createLinearGradient(W / 2 - 260, 0, W / 2 + 260, 0);
    this._titleGrad.addColorStop(0, COLORS.accent2);
    this._titleGrad.addColorStop(0.5, COLORS.accent);
    this._titleGrad.addColorStop(1, COLORS.pink);

    const pw = Math.min(W - 48, 520);
    const ph = this.buttons.cont.visible ? 470 : 380;
    this.panel.w = pw;
    this.panel.h = ph;
    this.panel.x = (W - pw) / 2;
    this.panel.y = Math.max(HUD_HEIGHT * 0.5, (H - ph) / 2);

    const bw = pw - 64;
    const bh = 76;
    const retry = this.buttons.retry;
    retry.w = bw;
    retry.h = bh;
    retry.x = (W - bw) / 2;
    retry.y = this.panel.y + 266;

    const cont = this.buttons.cont;
    cont.w = bw;
    cont.h = bh;
    cont.x = retry.x;
    cont.y = retry.y + bh + 16;
  }

  _drawStars(ctx, W, H) {
    ctx.fillStyle = '#ffffff';
    const stars = this.stars;
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      ctx.globalAlpha = 0.25 + 0.25 * Math.sin(this.time * s.speed + s.phase);
      ctx.fillRect(s.x * W, s.y * H, s.size, s.size);
    }
    ctx.globalAlpha = 1;
  }

  _drawOrbs(ctx, alpha) {
    const orbs = this.orbs.active;
    const sprites = this.sprites;
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      const k = this._orbScale(o) * (1 + Math.sin(this.time * 3 + o.phase) * 0.03);
      if (k <= 0.01) continue;
      const x = lerp(o.px, o.x, alpha);
      const y = lerp(o.py, o.y, alpha);
      const size = spriteSizeFor(o.r * k);
      const half = size / 2;

      if (o.kind === KIND.NORMAL) {
        ctx.drawImage(sprites.normal[o.color], x - half, y - half, size, size);
      } else {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(o.kind === KIND.SPIKE ? o.spin : Math.sin(o.spin * 4) * 0.2);
        ctx.drawImage(o.kind === KIND.SPIKE ? sprites.spike : sprites.gold, -half, -half, size, size);
        ctx.restore();
      }
    }
  }

  _drawParticles(ctx, alpha) {
    const list = this.particles.active;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const t = p.life / p.maxLife;
      ctx.globalAlpha = t;
      if (p.ring) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2 + 6 * t;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.stroke();
      } else {
        const s = p.size * (0.4 + 0.6 * t);
        ctx.fillStyle = p.color;
        ctx.fillRect(lerp(p.px, p.x, alpha) - s / 2, lerp(p.py, p.y, alpha) - s / 2, s, s);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  _drawTexts(ctx) {
    const list = this.texts.active;
    if (list.length === 0) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      ctx.globalAlpha = Math.min(1, t.life / (t.maxLife * 0.4));
      ctx.font = t.font;
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  _drawHud(ctx, W) {
    const L = this._refreshLabels();
    const pad = 24;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = FONTS.label;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('SCORE', pad, 42);
    ctx.font = FONTS.hud;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(L.score, pad, 86);

    // Time bar.
    const bw = Math.min(W * 0.4, 340);
    const bh = 30;
    const bx = (W - bw) / 2;
    const by = 24;
    const frac = clamp(this.timeLeft / TUNING.roundTime, 0, 1);
    const low = this.timeLeft <= 5;
    roundRectPath(ctx, bx, by, bw, bh, bh / 2);
    ctx.fillStyle = COLORS.faint;
    ctx.fill();
    if (frac > 0) {
      roundRectPath(ctx, bx, by, Math.max(bh, bw * frac), bh, bh / 2);
      ctx.fillStyle = low ? (Math.sin(this.time * 16) > 0 ? COLORS.danger : COLORS.warn) : COLORS.accent2;
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = FONTS.label;
    ctx.fillStyle = '#0b0618';
    ctx.fillText(L.time, W / 2, by + bh / 2 + 1);

    // Multiplier and combo window.
    if (this.multiplier > 1) {
      const s = 1 + this.multPulse * 0.5;
      ctx.save();
      ctx.translate(W / 2, by + bh + 38);
      ctx.scale(s, s);
      ctx.font = FONTS.hud;
      ctx.fillStyle = COLORS.accent2;
      ctx.fillText(L.mult, 0, 0);
      ctx.restore();
    }
    if (this.comboTimer > 0) {
      const cw = 120 * (this.comboTimer / TUNING.comboWindow);
      ctx.fillStyle = COLORS.accent;
      ctx.fillRect(W / 2 - cw / 2, by + bh + 66, cw, 4);
    }
  }

  _drawMenu(ctx, W, H) {
    const cy = H * 0.3;
    const L = this._refreshLabels();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = FONTS.title;
    ctx.shadowColor = COLORS.accent;
    ctx.shadowBlur = 30;
    ctx.fillStyle = this._titleGrad;
    ctx.fillText('ORBIT POP', W / 2, cy);
    ctx.shadowBlur = 0;

    ctx.font = FONTS.body;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('Pop orbs. Chain combos. Dodge the spikes.', W / 2, cy + 70);

    // Legend.
    const ly = cy + 175;
    const gap = Math.min(200, (W - 80) / 3);
    const icon = spriteSizeFor(30);
    const entries = LEGEND;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const x = W / 2 + (i - 1) * gap;
      const sprite = e.kind === KIND.NORMAL ? this.sprites.normal[0] : e.kind === KIND.GOLD ? this.sprites.gold : this.sprites.spike;
      ctx.drawImage(sprite, x - icon / 2, ly - icon / 2, icon, icon);
      ctx.font = FONTS.label;
      ctx.fillStyle = e.color;
      ctx.fillText(e.text, x, ly + 56);
    }

    const pulse = 0.6 + 0.4 * Math.sin(this.time * 4);
    ctx.globalAlpha = pulse;
    ctx.font = FONTS.big;
    ctx.fillStyle = COLORS.text;
    ctx.fillText('TAP TO PLAY', W / 2, H * 0.72);
    ctx.globalAlpha = 1;

    ctx.font = FONTS.label;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('or press Space', W / 2, H * 0.72 + 44);
    if (this.best > 0) {
      ctx.fillStyle = COLORS.gold;
      ctx.fillText(L.best, W / 2, H * 0.72 + 84);
    }

    ctx.textAlign = 'left';
    ctx.font = FONTS.tiny;
    ctx.fillStyle = COLORS.faint;
    ctx.fillText(this._portalLabel, 12, H - 14);
  }

  _drawGameOver(ctx, W, H) {
    const L = this._refreshLabels();
    const t = easeOutCubic(1 - this.overTimer / GAME_OVER_INTRO);
    const p = this.panel;

    ctx.globalAlpha = t;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(0, (1 - t) * 40);
    roundRectPath(ctx, p.x, p.y, p.w, p.h, 28);
    ctx.fillStyle = COLORS.panel;
    ctx.fill();
    ctx.strokeStyle = COLORS.faint;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = FONTS.label;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText("TIME'S UP", W / 2, p.y + 56);

    ctx.font = FONTS.score;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(L.score, W / 2, p.y + 128);

    if (this.newBest) {
      const s = 1 + Math.sin(this.time * 6) * 0.06;
      ctx.save();
      ctx.translate(W / 2, p.y + 200);
      ctx.scale(s, s);
      ctx.font = FONTS.button;
      ctx.fillStyle = COLORS.gold;
      ctx.fillText('NEW BEST!', 0, 0);
      ctx.restore();
    } else {
      ctx.font = FONTS.body;
      ctx.fillStyle = COLORS.gold;
      ctx.fillText(L.best, W / 2, p.y + 200);
    }

    this._drawButton(ctx, this.buttons.retry);
    this._drawButton(ctx, this.buttons.cont);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  _drawButton(ctx, b) {
    if (!b.visible) return;
    const hover = this.input.hasHover && buttonHit(b, this.input.pointerX, this.input.pointerY);
    roundRectPath(ctx, b.x, b.y, b.w, b.h, 22);
    ctx.fillStyle = b.primary ? COLORS.accent : COLORS.faint;
    ctx.fill();
    if (hover) {
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fill();
    }
    ctx.font = FONTS.button;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
    if (!b.primary) {
      ctx.font = FONTS.tiny;
      ctx.fillStyle = COLORS.dim;
      ctx.textAlign = 'right';
      ctx.fillText('AD', b.x + b.w - 20, b.y + b.h / 2 + 1);
      ctx.textAlign = 'center';
    }
  }

  _drawPaused(ctx, W, H) {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = FONTS.big;
    ctx.fillStyle = COLORS.text;
    ctx.fillText('PAUSED', W / 2, H / 2 - 20);
    ctx.font = FONTS.body;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('Tap to resume', W / 2, H / 2 + 34);
  }

  /** Rebuild HUD strings only when their values change. */
  _refreshLabels() {
    const L = this._labels;
    const score = Math.round(this.displayScore);
    if (score !== L.scoreVal) {
      L.scoreVal = score;
      L.score = String(score);
    }
    const time = Math.max(0, Math.ceil(this.timeLeft));
    if (time !== L.timeVal) {
      L.timeVal = time;
      L.time = `${time}s`;
    }
    if (this.multiplier !== L.multVal) {
      L.multVal = this.multiplier;
      L.mult = `x${this.multiplier}`;
    }
    if (this.best !== L.bestVal) {
      L.bestVal = this.best;
      L.best = `BEST  ${this.best}`;
    }
    return L;
  }
}

const LEGEND = Object.freeze([
  Object.freeze({ kind: KIND.NORMAL, text: '+ points', color: COLORS.accent2 }),
  Object.freeze({ kind: KIND.GOLD, text: '+ time', color: COLORS.gold }),
  Object.freeze({ kind: KIND.SPIKE, text: '- time', color: COLORS.danger }),
]);

function buildStars(count) {
  const stars = [];
  for (let i = 0; i < count; i++) {
    stars.push({ x: Math.random(), y: Math.random(), size: rand(1, 3), speed: rand(0.5, 2), phase: rand(0, TAU) });
  }
  return stars;
}
