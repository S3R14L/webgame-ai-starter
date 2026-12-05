# webgame-ai-starter

A lightweight **HTML5 Canvas + vanilla JavaScript** template for web games aimed at portals like **Poki** and **CrazyGames**, bundled with a **Claude Code workflow kit** so you can build the game with AI assistance from the first idea to a portal-ready release.

No bundler, no framework, no `npm install`. Open it with any static server, or push it to GitHub Pages.

![Zero build](https://img.shields.io/badge/build-none-7c5cff) ![Dependencies](https://img.shields.io/badge/dependencies-0-4fd1ff) ![License: MIT](https://img.shields.io/badge/license-MIT-5cffa1)

---

## The problem it solves

Shipping a small web game to a portal involves the same boilerplate every time: a stable game loop, responsive canvas scaling for desktop and mobile, unified mouse and touch input, audio that respects autoplay rules, and a portal SDK integration that must follow strict rules (gameplay events, ad breaks, muting during ads). Each portal has its own SDK, and testing ad flows locally is awkward.

AI coding assistants speed this up, but without guardrails they produce code that drops frames, leaks memory, or calls portal SDKs in the wrong places.

This template gives you both:

1. **A small, readable engine core** with a polished example game, ready to replace with your own.
2. **A portal adapter** with one API for Poki, CrazyGames and a local mock that simulates ads.
3. **An AI workflow kit**: project rules in `CLAUDE.md`, two focused subagents, validation scripts, and a four-stage pipeline.

## Features

**Game core**
- Fixed-timestep loop (60 Hz simulation, interpolated rendering, spiral-of-death guard)
- Responsive canvas: world units scale to any aspect ratio, DPR-aware, backing store capped for 4K screens
- Pointer Events input (mouse, touch, pen) plus keyboard, queued without per-event allocations
- Object pools for every runtime entity; no allocations in the hot path
- Procedural sprites cached to offscreen canvases (no image files)
- Safe `localStorage` wrapper for sandboxed portal iframes
- Pauses on tab switch; resumes on tap

**Portal SDK adapter** (`src/sdk/portalAdapter.js`)
- One API: `gameplayStart`, `gameplayStop`, `commercialBreak`, `rewardedBreak`, `happyTime`, `loadingStart`, `loadingFinished`
- Poki SDK v2, CrazyGames SDK v3, and a **local mock** that logs every call and shows a fake ad overlay
- Never throws, ad promises never reject, gameplay events are deduplicated, only one ad at a time
- Falls back to silent no-ops if a real SDK is blocked (ad blockers, offline)
- `adstart` / `adend` events to pause and mute the game

**Procedural audio** (`src/audio/audio.js`)
- Web Audio synthesized sound effects: zero audio files
- Mute button (persisted) plus `M` shortcut, automatic muting during ads, voice limit, no node leaks

**Example game: Orbit Pop**
- Pop drifting orbs, chain combos for a multiplier, grab gold orbs for time, avoid spikes
- Rewarded "Continue +10s", commercial break before "Play again", happy time on a new best score

**AI workflow kit**
- `CLAUDE.md` with architecture, performance and portal rules
- `.claude/agents/explorer.md` (read-only mapper) and `.claude/agents/worker.md` (implementer)
- `scripts/validate.sh` / `scripts/validate.ps1`: JS syntax, broken references, bundle size
- `docs/WORKFLOW.md`: Premise -> Mockup -> Core Loop -> Portal Polish

## Quick start

ES modules do not load from `file://`, so use any local static server:

```bash
git clone https://github.com/<you>/webgame-ai-starter.git
cd webgame-ai-starter

npm start                       # zero-dependency Node server -> http://localhost:8080
# or
python -m http.server 8080      # any static server works
```

Then open:

| URL | What you get |
| --- | --- |
| `http://localhost:8080/` | The game with the local mock SDK |
| `http://localhost:8080/?portal=mock&debug` | Verbose SDK log, FPS counter, `window.__game` for inspection |
| `http://localhost:8080/?portal=poki` | Loads the real Poki SDK (use Poki's own dev tooling for ads) |
| `http://localhost:8080/?portal=crazygames` | Loads the real CrazyGames SDK |

To test on a phone on the same network: `HOST=0.0.0.0 npm start` and open your computer's LAN IP.

**GitHub Pages:** push the repository, then enable *Settings -> Pages -> Deploy from branch*. All paths are relative and `.nojekyll` is included, so it works from a subpath as is.

**Controls:** tap or click orbs. Space/Enter starts or restarts. `M` toggles sound.

## Project structure

```
index.html                 Canvas, mute button, module entry
src/
  main.js                  Wiring: creates modules, connects events, starts the loop
  style.css
  core/                    Game-agnostic engine
    loop.js                Fixed-timestep loop
    viewport.js            Responsive canvas + world units
    input.js               Pointer + keyboard input
    pool.js                Object pool
    storage.js             Safe localStorage
    math.js                Helpers (clamp, easing, roundRect)
  audio/audio.js           Procedural Web Audio sfx + mute
  sdk/portalAdapter.js     Poki / CrazyGames / mock adapter
  game/                    The example game (replace with yours)
    config.js              All tuning numbers, colors, fonts
    sprites.js             Procedural sprite cache
    game.js                States, rules, rendering
scripts/
  validate.sh / .ps1       Validation
  serve.mjs                Dev server
.claude/agents/            explorer + worker subagents
docs/WORKFLOW.md           AI-assisted pipeline
CLAUDE.md                  Rules for Claude Code
```

## Using the Portal SDK Adapter

```js
import { PortalAdapter } from './sdk/portalAdapter.js';

// 'auto' reads ?portal=, then the hostname/referrer, and defaults to 'mock'.
const portal = new PortalAdapter({ portal: 'auto', debug: false });
await portal.init();          // always resolves, even if the SDK is blocked
portal.loadingStart();
// ...load your assets...
portal.loadingFinished();

// Pause and mute while an ad is on screen.
portal.on('adstart', () => { audio.setAdMuted(true); game.setAdActive(true); });
portal.on('adend',   () => { audio.setAdMuted(false); game.setAdActive(false); });

// Player takes control / loses control.
portal.gameplayStart();
portal.gameplayStop();

// Natural break, e.g. before "Play again". Stops gameplay first if needed.
await portal.commercialBreak();

// Player opted in to a reward. Grant it only on `true`.
if (await portal.rewardedBreak()) giveExtraLife();

// Celebrate (CrazyGames happytime; recorded and ignored on Poki).
portal.happyTime();
```

| Adapter call | Poki SDK v2 | CrazyGames SDK v3 | Mock |
| --- | --- | --- | --- |
| `init()` | `PokiSDK.init()` | `CrazyGames.SDK.init()` | log |
| `loadingStart()` | - | `SDK.game.loadingStart()` | log |
| `loadingFinished()` | `gameLoadingFinished()` | `SDK.game.loadingStop()` | log |
| `gameplayStart()` / `Stop()` | `gameplayStart()` / `Stop()` | `SDK.game.gameplayStart()` / `Stop()` | log |
| `commercialBreak()` | `commercialBreak()` | `SDK.ad.requestAd('midgame')` | overlay with countdown |
| `rewardedBreak()` | `rewardedBreak()` | `SDK.ad.requestAd('rewarded')` | overlay; "Close early" = no reward |
| `happyTime()` | - | `SDK.game.happytime()` | log |

`portal.history` keeps the last 100 calls, which is useful for automated checks. Portal SDKs evolve: check each portal's current developer documentation before you submit, and adjust the adapter in one place if an API changes.

## Using the Claude Code workflow

1. Open the project in [Claude Code](https://claude.com/claude-code). `CLAUDE.md` is loaded automatically, so every request follows the architecture, performance and portal rules.
2. Follow [`docs/WORKFLOW.md`](docs/WORKFLOW.md) stage by stage. It contains ready-to-use prompts and a gate checklist for each stage.
3. Delegate with the bundled subagents:
   - *"Use the explorer agent to map how scoring works and propose how to add power-ups."*
   - *"Use the worker agent to implement the power-up plan above."*
4. Validate before calling anything done:

```bash
bash scripts/validate.sh                                   # macOS / Linux / Git Bash
powershell -ExecutionPolicy Bypass -File scripts/validate.ps1   # Windows
```

The validator checks:
- **JS syntax** of every file in `src/` and `scripts/` with `node --check` (skipped with a warning if Node is missing)
- **Broken references**: `src`/`href` in HTML files and relative `import` paths in JS
- **Bundle size** of shipped files (`index.html`, `src/`, `assets/`): warns above 5 MB and fails above 20 MB by default. These are conservative defaults: set `WARN_KB` / `MAX_KB` (or `-WarnKB` / `-MaxKB`) to the current limits of your target portal.

A GitHub Actions workflow (`.github/workflows/validate.yml`) runs the same check on every push and pull request.

## Making it your own

1. Read `docs/WORKFLOW.md` and write your premise.
2. Replace `src/game/` with your game. Keep `src/core/`, `src/audio/` and `src/sdk/`.
3. Keep the contract `main.js` expects: a class with `update(dt)`, `render(alpha)`, `pause()` and `setAdActive(active)`.
4. Rename the storage prefix in `src/core/storage.js` so saves do not collide with other games on the same domain.

## Roadmap

- [ ] Scene manager for multi-screen games (menu, levels, shop)
- [ ] Optional asset loader with progress reporting to the portal SDK
- [ ] More adapters (GameDistribution, GameMonetize) behind the same API
- [ ] Headless smoke test that drives the mock SDK flow in CI
- [ ] Localization helper for portal language detection
- [ ] More example games and Claude Code slash commands per workflow stage

## Contributing

Issues and pull requests are welcome. Keep the zero-build, zero-dependency philosophy, follow `CLAUDE.md`, and run the validator before opening a PR.

## License

[MIT](LICENSE). Not affiliated with Poki, CrazyGames or Anthropic; their names are used only to describe compatibility.
