/**
 * Entry point: wires the engine modules together and starts the loop.
 *
 * URL options (handy while developing):
 *   ?portal=mock|poki|crazygames  force an SDK (default: auto-detect, falls back to mock)
 *   ?debug                        verbose SDK logging + FPS counter + window.__game
 */
import { Viewport } from './core/viewport.js';
import { Input } from './core/input.js';
import { GameLoop } from './core/loop.js';
import { storage } from './core/storage.js';
import { AudioManager } from './audio/audio.js';
import { PortalAdapter } from './sdk/portalAdapter.js';
import { Game } from './game/game.js';

const params = new URLSearchParams(window.location.search);
const DEBUG = params.has('debug');

async function boot() {
  const portal = new PortalAdapter({ portal: params.get('portal') || 'auto', debug: DEBUG });
  await portal.init();
  portal.loadingStart();

  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('game'));
  const viewport = new Viewport(canvas);
  const input = new Input(canvas, viewport);
  const audio = new AudioManager(storage);

  let loop = null;
  const stats = { get fps() { return loop ? loop.fps : 0; } };
  const game = new Game({ viewport, input, audio, portal, storage, stats: DEBUG ? stats : null });

  // Portals require the game to pause and go silent during ads.
  portal.on('adstart', () => {
    audio.setAdMuted(true);
    game.setAdActive(true);
  });
  portal.on('adend', () => {
    audio.setAdMuted(false);
    game.setAdActive(false);
  });

  setupMuteButton(audio);
  setupAudioUnlock(audio);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      game.pause();
      audio.suspend();
    } else {
      audio.resume();
    }
  });

  loop = new GameLoop({
    update: (dt) => game.update(dt),
    render: (alpha) => game.render(alpha),
  });
  loop.start();

  document.getElementById('loading')?.remove();
  portal.loadingFinished();

  if (DEBUG) window.__game = { game, portal, audio, loop, viewport };
}

function setupMuteButton(audio) {
  const button = document.getElementById('mute-btn');
  if (!button) return;

  const sync = () => {
    button.classList.toggle('is-muted', audio.muted);
    button.setAttribute('aria-pressed', String(audio.muted));
    button.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
  };

  button.addEventListener('click', () => {
    audio.unlock();
    audio.toggleMute();
    sync();
    button.blur(); // Keep Space/Enter going to the game, not the button.
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat) {
      audio.toggleMute();
      sync();
    }
  });

  sync();
}

/** Browsers block audio until a user gesture; unlock on the first one. */
function setupAudioUnlock(audio) {
  const events = ['pointerdown', 'pointerup', 'touchend', 'keydown'];
  const unlock = () => {
    audio.unlock();
    if (audio.isRunning) {
      for (const type of events) window.removeEventListener(type, unlock, true);
    }
  };
  for (const type of events) window.addEventListener(type, unlock, true);
}

boot().catch((err) => {
  console.error(err);
  const loading = document.getElementById('loading');
  if (loading) loading.textContent = `Failed to start: ${err && err.message ? err.message : err}`;
});
