# CLAUDE.md

HTML5 Canvas web game template for portals (Poki, CrazyGames). Vanilla JS ES modules, no build step, no runtime dependencies.

## Commands

- Run: `npm start` (zero-dependency server at http://localhost:8080) or `python -m http.server 8080`. ES modules do not load from `file://`.
- Validate: `bash scripts/validate.sh` (macOS/Linux/Git Bash) or `powershell -ExecutionPolicy Bypass -File scripts/validate.ps1` (Windows). Run it before calling any task done.
- Test the ad flow locally: open `?portal=mock&debug` and watch the console.

## Architecture

```
index.html            canvas, mute button, loads src/main.js
src/main.js           wiring only: creates modules, connects events, starts the loop
src/core/             engine, game-agnostic: loop, viewport, input, pool, storage, math
src/audio/audio.js    procedural Web Audio sfx + mute
src/sdk/portalAdapter.js  the ONLY place that touches portal SDKs
src/game/             game-specific: config (tuning), sprites (procedural), game (rules + rendering)
```

Rules:
- `src/core/` must not import from `src/game/`. Engine code stays reusable.
- Game code never calls `PokiSDK` / `CrazyGames` directly. Go through `PortalAdapter`.
- Tuning numbers live in `src/game/config.js`, not inline in logic.
- Dependencies are passed in through constructors. No globals other than the debug-only `window.__game`.
- No build tools, bundlers, frameworks or npm runtime dependencies. Relative paths only, so GitHub Pages works.

## Performance (60 fps is a requirement)

- Simulation runs in `update(dt)` at a fixed 1/60 s step; drawing only in `render(alpha)`. Never mix them.
- No allocations in per-frame paths: no `new`, object/array literals, closures, `map`/`filter`, or string building inside update/render loops. Use `Pool` for anything spawned at runtime, preallocate, cache strings (see `_refreshLabels`).
- Iterate pools backwards with an index loop when releasing (`releaseAt` is swap-remove).
- Pre-render expensive visuals (gradients, glows, shadows) to offscreen canvases once, then `drawImage`.
- Listeners added by anything created or destroyed at runtime (modules with `destroy()`, entities, screens) must be removed with it; app-lifetime wiring in `main.js` is the only exception. Every audio node is disconnected when it ends. No leaks.
- Cap work: particle and orb counts are bounded; canvas backing store is capped by `MAX_PIXELS`.

## Portal rules

- `gameplayStart()` when the player is in control, `gameplayStop()` on game over, pause or menu.
- `commercialBreak()` only at natural breaks (before restart), never during play. `rewardedBreak()` only when the player chooses it, and grant the reward only if it resolves `true`.
- Game must pause and mute during ads (handled via the adapter's `adstart` / `adend` events).
- Storage may be blocked inside portal iframes: always use `core/storage.js`.
- Keep the shipped bundle small (validate script reports it). Prefer procedural art and audio.

## Code conventions

- English everywhere: code, comments, docs, commit messages.
- ES2020+ modules, `const`/`let`, 2-space indent, single quotes, semicolons.
- Private members start with `_`. Classes PascalCase, functions camelCase, constants UPPER_SNAKE_CASE.
- JSDoc on public methods. Comments explain why, not what.
- Small focused modules; one class per file in `core/`.

## Agents

- `explorer` (read-only): map files, trace a feature, propose an architecture before changes.
- `worker`: implement a scoped change, then run the validator.

Pipeline: see `docs/WORKFLOW.md` (Premise -> Mockup -> Core Loop -> Portal Polish).
