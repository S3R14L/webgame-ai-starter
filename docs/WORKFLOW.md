# AI-Assisted Web Game Workflow

A four-stage pipeline for building portal-ready web games with Claude Code. Each stage has a clear goal, a prompt to start it, and a gate that must pass before moving on. Skipping gates is how AI-assisted projects turn into piles of half-working features.

```
Premise  ->  Mockup  ->  Core Loop  ->  Portal Polish
 (what)      (looks)     (fun)          (ship)
```

General rules for every stage:

- **Explore before you change.** Ask the `explorer` agent to map the relevant code and propose an approach. Read its plan, decide, then hand the implementation to the `worker` agent (or do it in the main session if it is small).
- **One change per prompt.** Small, testable steps beat "build the whole game".
- **Validate every step.** `bash scripts/validate.sh` or `powershell -File scripts/validate.ps1`, then play it in the browser.
- **Commit at every gate.** Cheap rollback points let you experiment freely.

---

## 1. Premise

**Goal:** a one-page game design that fits a portal audience: instantly understandable, playable in 30 seconds, works with one finger.

Prompt:

> Write `docs/PREMISE.md` for a new game built on this template. Include: one-sentence pitch, core verb (what the player does every second), win/lose condition, session length, why someone would press "play again", how a rewarded ad fits naturally, and controls for both mouse and touch. Keep it under one page.

Checklist:

- [ ] The core verb can be done with a single tap/click or drag.
- [ ] A first-time player understands the goal in under 5 seconds without a tutorial.
- [ ] A round takes 30 s to 3 min, with a natural break for a commercial ad.
- [ ] There is a reward worth watching an ad for (continue, double coins, extra life).
- [ ] Scope fits one screen and procedural art/audio, or the asset list is explicit.

**Gate:** you can explain the game in one sentence and the doc is committed.

## 2. Mockup

**Goal:** see the game before it plays. Static screens with real layout on desktop and mobile.

Prompts:

> Ask the explorer agent: how do Game.render, the HUD and the menu draw today, and what would we change to draw the screens from docs/PREMISE.md?

> Implement the menu, HUD and game-over screens from docs/PREMISE.md as static mockups in `src/game/`. Placeholder procedural shapes, final layout, no gameplay logic yet. Tuning and colors go in `config.js`.

Checklist:

- [ ] Looks right at 375x812 (portrait phone), 812x375 (landscape phone) and 1920x1080.
- [ ] Nothing important sits under the mute button or near screen edges.
- [ ] Text is readable at phone size; tap targets are at least ~44 CSS px.
- [ ] Palette and fonts are set in `config.js`.

**Gate:** screenshots at the three sizes look intentional. Validator passes.

## 3. Core Loop

**Goal:** the game is fun with placeholder art. This is the stage worth the most iterations.

Prompts:

> Implement the core loop from docs/PREMISE.md: spawning, input, scoring and lose condition. Use Pool for spawned entities, keep logic in update(dt) and drawing in render(alpha), and put every number in config.js.

> Add game feel to the core action: particles, a short screen shake, a popup score and a procedural sound. No allocations per frame.

> Playtest notes: [what felt bad]. Propose three tuning changes in config.js and explain the expected effect of each.

Checklist:

- [ ] Steady 60 fps with `?debug` (FPS counter, bottom right), including on a mid-range phone.
- [ ] No growing memory in the DevTools Performance/Memory panel after 5 minutes of play.
- [ ] Difficulty ramps; a round ends in the target session length.
- [ ] Mouse, touch and keyboard (Space/Enter) all work.
- [ ] You want to play one more round.

**Gate:** a person who has not seen the game plays three rounds without asking how. Validator passes.

## 4. Portal Polish

**Goal:** meet portal technical requirements and feel finished.

Prompts:

> Audit the game against portal rules in CLAUDE.md: gameplayStart/Stop on every state change, commercialBreak only at natural breaks, rewardedBreak only on player choice, pause and mute during ads, storage through core/storage.js. List every violation with file:line, then fix them.

> Test the full ad flow with ?portal=mock&debug: play, game over, rewarded continue (both completed and closed early), play again with commercial break, tab switch during play. Report the PortalAdapter history after each step.

Checklist:

- [ ] `?portal=mock&debug` console shows a clean sequence: `gameplayStart` / `gameplayStop` alternate, never doubled.
- [ ] Rewarded ad closed early gives no reward; completed gives the reward.
- [ ] Sound is muted during ads and when the mute button is on (persisted across reloads).
- [ ] Switching tabs pauses the game.
- [ ] Works with storage blocked (private window, third-party iframe).
- [ ] Bundle size is reported by the validator and within the target portal's current limits.
- [ ] Loading is fast: no large assets on the critical path.
- [ ] Re-checked the portal's own current developer docs and requirements (they change).

**Gate:** validator passes, the checklist is green, and a release is tagged.

---

## Using the agents

| Situation | Agent | Example |
| --- | --- | --- |
| "Where/how does X work?" | `explorer` | "Use the explorer agent to trace what happens from a tap to the score changing." |
| "Plan feature Y" | `explorer` | "Use the explorer agent to propose an architecture for a shop screen. No code." |
| "Build this scoped change" | `worker` | "Use the worker agent to add a pause button following the explorer's plan above." |
| Small fix, one file | main session | Just ask directly. |

The worker runs the validator before it reports. Still play the game yourself: a validator cannot tell you whether it is fun.
