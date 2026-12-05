/**
 * PortalAdapter: one API for Poki, CrazyGames and a local mock.
 *
 * Game code only talks to this adapter, never to a portal SDK directly, so the
 * same build runs on every portal and locally. Guarantees:
 *
 *  - Methods never throw and ad promises never reject. SDK errors, ad
 *    blockers and missing SDKs are logged and turned into safe results.
 *  - gameplayStart / gameplayStop are idempotent (duplicate calls are ignored).
 *  - Ad breaks stop gameplay first, and emit 'adstart' / 'adend' so the game
 *    can pause and mute. Only one ad runs at a time.
 *
 * Modes (`adapter.portal`):
 *  - 'poki'        Poki SDK v2
 *  - 'crazygames'  CrazyGames SDK v3
 *  - 'mock'        Local development: logs every call and shows a fake ad overlay.
 *  - 'none'        A real SDK failed to load (ad blocker, offline): silent no-ops.
 *
 * Choose the mode with the `portal` option, or the URL (?portal=poki|crazygames|mock).
 * 'auto' detects the portal from the hostname / referrer and defaults to 'mock'.
 */

const SDK_URLS = {
  poki: 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js',
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
};

/** Domains used for auto-detection (game host or embedding page). Extend as portals change. */
const POKI_DOMAINS = ['poki.com', 'poki-gdn.com', 'poki.io'];
const CRAZYGAMES_DOMAINS = ['crazygames.com'];

const LOAD_TIMEOUT_MS = 8000;
/** Safety net so a stuck ad callback can never freeze the game. */
const AD_TIMEOUT_MS = 90000;
const HISTORY_LIMIT = 100;

export class PortalAdapter {
  /**
   * @param {object} [options]
   * @param {'auto'|'poki'|'crazygames'|'mock'|'local'} [options.portal='auto']
   * @param {boolean} [options.debug=false]  Verbose logging (and Poki debug mode).
   * @param {number} [options.mockAdSeconds=2]  Length of mock ad breaks.
   */
  constructor({ portal = 'auto', debug = false, mockAdSeconds = 2 } = {}) {
    this.requested = portal;
    this.debug = debug;
    this.mockAdSeconds = mockAdSeconds;

    /** Resolved mode: 'poki' | 'crazygames' | 'mock' | 'none'. */
    this.portal = 'none';
    this.ready = false;
    /** Recent calls, handy for tests and debugging: [{ time, event, detail }]. */
    this.history = [];

    this._sdk = null;
    this._inGameplay = false;
    this._adActive = false;
    this._adStartEmitted = false;
    this._handlers = { adstart: new Set(), adend: new Set() };
  }

  /** Detect the portal from the URL, hostname or referrer. */
  static detect() {
    const forced = normalize(new URLSearchParams(window.location.search).get('portal'));
    if (forced) return forced;
    let referrerHost = '';
    try {
      referrerHost = document.referrer ? new URL(document.referrer).hostname : '';
    } catch {
      // Cross-origin access or a malformed referrer: ignore it.
    }
    const hosts = [window.location.hostname.toLowerCase(), referrerHost.toLowerCase()];
    // Match registrable domains only, so e.g. "crazygamesfan.github.io" is not a portal.
    const onDomain = (domains) => hosts.some((h) => domains.some((d) => h === d || h.endsWith(`.${d}`)));
    if (onDomain(POKI_DOMAINS)) return 'poki';
    if (onDomain(CRAZYGAMES_DOMAINS)) return 'crazygames';
    return 'mock';
  }

  get isAdActive() {
    return this._adActive;
  }

  get isInGameplay() {
    return this._inGameplay;
  }

  /**
   * Subscribe to 'adstart' or 'adend'. Returns an unsubscribe function.
   * @param {'adstart'|'adend'} event
   * @param {(kind: 'commercial'|'rewarded') => void} handler
   */
  on(event, handler) {
    const set = this._handlers[event];
    if (!set) throw new Error(`PortalAdapter: unknown event "${event}"`);
    set.add(handler);
    return () => set.delete(handler);
  }

  /** Load and initialize the SDK. Always resolves. */
  async init() {
    const target = this.requested === 'auto' ? PortalAdapter.detect() : normalize(this.requested) || 'mock';

    if (target === 'mock') {
      this.portal = 'mock';
      this.ready = true;
      this._record('init', 'mock');
      return this;
    }

    try {
      await withTimeout(loadScript(SDK_URLS[target]), LOAD_TIMEOUT_MS, 'SDK script load');
    } catch (err) {
      this._fallback(target, err);
      return this;
    }

    try {
      if (target === 'poki') {
        const sdk = window.PokiSDK;
        if (!sdk) throw new Error('PokiSDK global missing');
        this._sdk = sdk;
        this.portal = 'poki';
        if (this.debug && typeof sdk.setDebug === 'function') sdk.setDebug(true);
        try {
          await withTimeout(sdk.init(), LOAD_TIMEOUT_MS, 'PokiSDK.init');
        } catch (err) {
          // Poki rejects init when an ad blocker is active, but the SDK keeps
          // working (ads simply resolve without playing). Carry on.
          this._log('PokiSDK.init rejected (ad blocker?), continuing', err);
        }
      } else {
        const sdk = window.CrazyGames && window.CrazyGames.SDK;
        if (!sdk) throw new Error('CrazyGames.SDK global missing');
        await withTimeout(sdk.init(), LOAD_TIMEOUT_MS, 'CrazyGames.SDK.init');
        this._sdk = sdk;
        this.portal = 'crazygames';
      }
    } catch (err) {
      this._fallback(target, err);
      return this;
    }

    this.ready = true;
    this._record('init', this.portal);
    return this;
  }

  /** Call when your own asset loading begins (after init). */
  loadingStart() {
    this._record('loadingStart');
    if (this.portal === 'crazygames') this._safe(() => this._sdk.game.loadingStart());
  }

  /** Call when the game is ready to play. */
  loadingFinished() {
    this._record('loadingFinished');
    if (this.portal === 'poki') this._safe(() => this._sdk.gameLoadingFinished());
    else if (this.portal === 'crazygames') this._safe(() => this._sdk.game.loadingStop());
  }

  /** The player is actively playing (not in menus, pause screens or ads). */
  gameplayStart() {
    if (this._adActive) {
      this._warn('gameplayStart ignored: an ad is playing');
      return;
    }
    if (this._inGameplay) return;
    this._inGameplay = true;
    this._record('gameplayStart');
    if (this.portal === 'poki') this._safe(() => this._sdk.gameplayStart());
    else if (this.portal === 'crazygames') this._safe(() => this._sdk.game.gameplayStart());
  }

  /** The player stopped playing (game over, pause, menu, before an ad). */
  gameplayStop() {
    if (!this._inGameplay) return;
    this._inGameplay = false;
    this._record('gameplayStop');
    if (this.portal === 'poki') this._safe(() => this._sdk.gameplayStop());
    else if (this.portal === 'crazygames') this._safe(() => this._sdk.game.gameplayStop());
  }

  /** A celebratory moment (new high score, level beaten). */
  happyTime() {
    this._record('happyTime');
    if (this.portal === 'crazygames') this._safe(() => this._sdk.game.happytime());
    // Poki SDK v2 has no happy-time call; it is recorded and ignored there.
  }

  /**
   * Interstitial ad at a natural break (e.g. before "Play again").
   * Resolves when the game may continue. Never rejects.
   * @returns {Promise<void>}
   */
  async commercialBreak() {
    if (!this._beginAd('commercial')) return;
    try {
      if (this.portal === 'poki') {
        this._adStarted('commercial');
        await withTimeout(this._sdk.commercialBreak(), AD_TIMEOUT_MS, 'commercialBreak');
      } else if (this.portal === 'crazygames') {
        await this._crazyAd('midgame');
      } else if (this.portal === 'mock') {
        await this._mockAd('commercial');
      }
    } catch (err) {
      this._log('commercialBreak failed', err);
    } finally {
      this._endAd('commercial');
    }
  }

  /**
   * Rewarded ad the player opted into. Resolves `true` only if the reward
   * should be granted. Never rejects.
   * @returns {Promise<boolean>}
   */
  async rewardedBreak() {
    if (!this._beginAd('rewarded')) return false;
    let rewarded = false;
    try {
      if (this.portal === 'poki') {
        this._adStarted('rewarded');
        rewarded = Boolean(await withTimeout(this._sdk.rewardedBreak(), AD_TIMEOUT_MS, 'rewardedBreak'));
      } else if (this.portal === 'crazygames') {
        rewarded = await this._crazyAd('rewarded');
      } else if (this.portal === 'mock') {
        rewarded = await this._mockAd('rewarded');
      }
    } catch (err) {
      this._log('rewardedBreak failed', err);
      rewarded = false;
    } finally {
      this._endAd('rewarded', rewarded);
    }
    return rewarded;
  }

  // ------------------------------------------------------------ internals ---

  _beginAd(kind) {
    if (!this.ready) {
      this._warn(`${kind} break ignored: call init() first`);
      return false;
    }
    if (this._adActive) {
      this._warn(`${kind} break ignored: another ad is already running`);
      return false;
    }
    if (this._inGameplay) {
      this._log(`${kind} break: stopping gameplay first`);
      this.gameplayStop();
    }
    this._adActive = true;
    this._adStartEmitted = false;
    this._record(`${kind}Break`);
    return true;
  }

  _adStarted(kind) {
    if (this._adStartEmitted) return;
    this._adStartEmitted = true;
    this._emit('adstart', kind);
  }

  _endAd(kind, result) {
    this._adActive = false;
    this._record(`${kind}Break:end`, result);
    if (this._adStartEmitted) this._emit('adend', kind);
    this._adStartEmitted = false;
  }

  /** CrazyGames ads use callbacks; wrap them in a promise. */
  _crazyAd(type) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => done(false), AD_TIMEOUT_MS);
      try {
        this._sdk.ad.requestAd(type, {
          adStarted: () => this._adStarted(type === 'rewarded' ? 'rewarded' : 'commercial'),
          adFinished: () => done(true),
          adError: (error) => {
            this._log(`CrazyGames ${type} ad error`, error);
            done(false);
          },
        });
      } catch (err) {
        this._log('CrazyGames requestAd threw', err);
        done(false);
      }
    });
  }

  /** Fake ad overlay so the full ad flow can be tested locally. */
  _mockAd(kind) {
    this._adStarted(kind);
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-label', 'Mock ad');
      overlay.style.cssText =
        'position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;align-items:center;' +
        'justify-content:center;gap:16px;background:rgba(0,0,0,.88);color:#fff;' +
        'font:600 18px system-ui,sans-serif;text-align:center;padding:24px;';

      const title = document.createElement('div');
      title.style.cssText = 'font-size:14px;letter-spacing:.2em;opacity:.6';
      title.textContent = `MOCK ${kind.toUpperCase()} AD`;

      const counter = document.createElement('div');
      counter.style.cssText = 'font-size:48px;font-weight:800';

      overlay.append(title, counter);

      let remaining = Math.max(1, Math.round(this.mockAdSeconds));
      let finished = false;
      const finish = (value) => {
        if (finished) return;
        finished = true;
        clearInterval(interval);
        overlay.remove();
        resolve(value);
      };

      if (kind === 'rewarded') {
        const skip = document.createElement('button');
        skip.type = 'button';
        skip.textContent = 'Close early (no reward)';
        skip.style.cssText =
          'margin-top:8px;padding:10px 18px;border:0;border-radius:999px;background:#ff4757;color:#fff;' +
          'font:700 15px system-ui,sans-serif;cursor:pointer';
        skip.addEventListener('click', () => finish(false));
        overlay.append(skip);
      }

      counter.textContent = String(remaining);
      const interval = setInterval(() => {
        remaining--;
        counter.textContent = String(Math.max(remaining, 0));
        if (remaining <= 0) finish(kind === 'rewarded');
      }, 1000);

      document.body.append(overlay);
    });
  }

  _fallback(target, err) {
    console.warn(`[PortalAdapter] ${target} SDK unavailable (${err && err.message}). Ads disabled.`);
    this._sdk = null;
    this.portal = 'none';
    this.ready = true;
    this._record('init', 'none');
  }

  _emit(event, kind) {
    this._handlers[event].forEach((handler) => {
      try {
        handler(kind);
      } catch (err) {
        console.error(`[PortalAdapter] "${event}" handler threw`, err);
      }
    });
  }

  _safe(fn) {
    try {
      const result = fn();
      if (result && typeof result.catch === 'function') {
        result.catch((err) => this._log('SDK call rejected', err));
      }
    } catch (err) {
      this._log('SDK call threw', err);
    }
  }

  _record(event, detail) {
    this.history.push({ time: Math.round(performance.now()), event, detail });
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
    if (this.portal === 'mock' || this.debug) {
      console.info(`%c[PortalAdapter:${this.portal}]`, 'color:#7c5cff;font-weight:bold', event, detail ?? '');
    }
  }

  _log(message, err) {
    if (this.debug || this.portal === 'mock') console.info(`[PortalAdapter] ${message}`, err ?? '');
  }

  _warn(message) {
    console.warn(`[PortalAdapter] ${message}`);
  }
}

function normalize(name) {
  if (!name) return null;
  const n = String(name).toLowerCase();
  if (n === 'local') return 'mock';
  return n === 'poki' || n === 'crazygames' || n === 'mock' ? n : null;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`failed to load ${src}`));
    document.head.append(script);
  });
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}
