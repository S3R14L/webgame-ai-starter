/**
 * Game tuning and visual constants.
 *
 * Balance changes should happen here, not inside game logic. Units: world
 * units (see core/viewport.js) and seconds.
 */
export const TUNING = Object.freeze({
  roundTime: 40,
  continueTime: 10,

  // Difficulty ramps from the start values to the end values over rampTime.
  rampTime: 45,
  spawnIntervalStart: 0.8,
  spawnIntervalEnd: 0.3,
  maxOrbs: 14,

  orbRadiusMin: 36,
  orbRadiusMax: 60,
  orbSpeedMin: 25,
  orbSpeedMax: 95,
  orbLifeMin: 2.0,
  orbLifeMax: 3.2,
  goldLife: 1.6,

  goldChance: 0.08,
  spikeChance: 0.15,
  spikeUnlockTime: 6,

  comboWindow: 1.0,
  popsPerMultiplier: 5,
  maxMultiplier: 5,
  pointsPerPop: 10,
  goldPoints: 50,
  goldTimeBonus: 2,
  spikeTimePenalty: 3,

  /** Hit radius multiplier: forgiving taps feel better on touch screens. */
  touchSlop: 1.15,

  maxParticles: 320,
  particleBurst: 14,
  maxShake: 18,
});

export const COLORS = Object.freeze({
  bgTop: '#1d1240',
  bgBottom: '#07040f',
  text: '#ffffff',
  dim: 'rgba(255,255,255,0.6)',
  faint: 'rgba(255,255,255,0.12)',
  accent: '#7c5cff',
  accent2: '#4fd1ff',
  pink: '#ff5cad',
  gold: '#ffd447',
  danger: '#ff4757',
  warn: '#ffa94d',
  panel: 'rgba(20,12,44,0.94)',
  scrim: 'rgba(5,2,15,0.6)',
  normal: Object.freeze(['#4fd1ff', '#7c5cff', '#ff5cad', '#5cffa1']),
});

const FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const FONTS = Object.freeze({
  title: `900 92px ${FAMILY}`,
  big: `800 46px ${FAMILY}`,
  score: `900 72px ${FAMILY}`,
  hud: `800 42px ${FAMILY}`,
  button: `800 28px ${FAMILY}`,
  body: `600 24px ${FAMILY}`,
  popup: `800 30px ${FAMILY}`,
  label: `700 18px ${FAMILY}`,
  tiny: `600 15px ${FAMILY}`,
});
