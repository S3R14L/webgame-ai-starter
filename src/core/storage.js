/**
 * Safe localStorage wrapper.
 *
 * Portals embed games in iframes where storage may be blocked (Safari ITP,
 * private mode, third-party cookie settings). Every call is wrapped so a
 * blocked storage never crashes the game: it just falls back to defaults.
 */
const PREFIX = 'webgame-ai-starter:';

export const storage = {
  get(key, fallback = null) {
    try {
      const value = window.localStorage.getItem(PREFIX + key);
      return value === null ? fallback : value;
    } catch {
      return fallback;
    }
  },

  set(key, value) {
    try {
      window.localStorage.setItem(PREFIX + key, String(value));
    } catch {
      // Storage unavailable: keep running without persistence.
    }
  },

  getNumber(key, fallback = 0) {
    const raw = this.get(key, null);
    if (raw === null) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  },
};
