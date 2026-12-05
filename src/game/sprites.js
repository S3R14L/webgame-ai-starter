/**
 * Procedural sprite cache.
 *
 * Gradients and glows are expensive to build every frame, so each orb look is
 * rendered once into an offscreen canvas at startup and then blitted with
 * drawImage. No image files are needed.
 */
import { COLORS } from './config.js';
import { TAU } from '../core/math.js';

const SIZE = 256;
/** Orb body radius as a fraction of the sprite size (the rest is glow). */
export const SPRITE_BODY_RATIO = 0.32;
const BODY = SIZE * SPRITE_BODY_RATIO;
const MID = SIZE / 2;

/** Draw width for a sprite whose body should have radius `r`. */
export function spriteSizeFor(r) {
  return r / SPRITE_BODY_RATIO;
}

export function buildOrbSprites() {
  return {
    normal: COLORS.normal.map((c) => orbSprite(c)),
    gold: goldSprite(),
    spike: spikeSprite(),
  };
}

function makeCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  return canvas;
}

function drawGlow(g, color, alpha) {
  const glow = g.createRadialGradient(MID, MID, BODY * 0.6, MID, MID, MID);
  glow.addColorStop(0, rgba(color, alpha));
  glow.addColorStop(1, rgba(color, 0));
  g.fillStyle = glow;
  g.fillRect(0, 0, SIZE, SIZE);
}

function drawBody(g, color, radius) {
  const body = g.createRadialGradient(MID - radius * 0.35, MID - radius * 0.4, radius * 0.1, MID, MID, radius);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.28, color);
  body.addColorStop(1, shade(color, 0.45));
  g.fillStyle = body;
  g.beginPath();
  g.arc(MID, MID, radius, 0, TAU);
  g.fill();

  g.lineWidth = radius * 0.06;
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.stroke();
}

function drawHighlight(g, radius) {
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.beginPath();
  g.ellipse(MID - radius * 0.35, MID - radius * 0.45, radius * 0.28, radius * 0.15, -0.6, 0, TAU);
  g.fill();
}

function orbSprite(color) {
  const canvas = makeCanvas();
  const g = canvas.getContext('2d');
  drawGlow(g, color, 0.5);
  drawBody(g, color, BODY);
  drawHighlight(g, BODY);
  return canvas;
}

function goldSprite() {
  const canvas = makeCanvas();
  const g = canvas.getContext('2d');
  drawGlow(g, COLORS.gold, 0.8);
  drawBody(g, COLORS.gold, BODY);

  // Four-point sparkle in the middle marks it as a bonus.
  g.fillStyle = '#ffffff';
  g.beginPath();
  const outer = BODY * 0.55;
  const inner = BODY * 0.13;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU - Math.PI / 2;
    const rr = i % 2 === 0 ? outer : inner;
    g.lineTo(MID + Math.cos(a) * rr, MID + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
  drawHighlight(g, BODY);
  return canvas;
}

function spikeSprite() {
  const canvas = makeCanvas();
  const g = canvas.getContext('2d');
  const color = COLORS.danger;
  drawGlow(g, color, 0.55);

  // Spiky star outline (slightly larger than the hit radius on purpose).
  const points = 12;
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * TAU;
    const rr = i % 2 === 0 ? BODY * 1.12 : BODY * 0.78;
    g.lineTo(MID + Math.cos(a) * rr, MID + Math.sin(a) * rr);
  }
  g.closePath();
  g.fillStyle = shade(color, 0.3);
  g.fill();

  drawBody(g, color, BODY * 0.78);

  // Angry little eyes so players read it as "do not touch".
  g.fillStyle = '#2a0610';
  const eye = BODY * 0.12;
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(MID + side * BODY * 0.12, MID - BODY * 0.12);
    g.lineTo(MID + side * BODY * 0.42, MID - BODY * 0.24);
    g.lineTo(MID + side * BODY * 0.38, MID - BODY * 0.08);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(MID + side * BODY * 0.27, MID + BODY * 0.02, eye, 0, TAU);
    g.fill();
  }
  return canvas;
}

function parseHex(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(hex, alpha) {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Darken a hex color by `amount` (0..1). */
function shade(hex, amount) {
  const [r, g, b] = parseHex(hex);
  const k = 1 - amount;
  return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
}
