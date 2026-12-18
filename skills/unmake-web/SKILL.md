---
name: unmake-web
description: >
  Reverse-engineer any live public website or standalone UI component from a URL into clean-room,
  visually and behaviorally verified code (Next.js, Vite, React, Astro, or plain HTML/CSS/JS).
  Use whenever the user shares a URL and asks to "reverse engineer this site", "clone this website",
  "rebuild this landing page 1:1", "extract this component/animation/shader from this URL",
  "recreate this hero/card/pricing toggle", or match a site's layout, typography, micro-interactions,
  scroll choreography, Canvas, or WebGL shaders. Runs locally with Playwright and CDP without
  external API keys, extracting computed layout/style blueprints, CDP event-listener slices, and
  WebGL/GLSL shaders. Do NOT use for standalone video/GIF files without a URL, local repositories
  you already own, or to bypass logins, paywalls, or CAPTCHAs.
metadata:
  author: Pranav (@pranavk429)
  repository: https://github.com/pranavk429/unmake-web
  version: "1.0.0"
  license: MIT
---

# unmake-web

Recreate a live public website — or a single interactive UI component — as clean-room, offline-safe code verified by both pixel heatmaps and computed-style diffs.

## Rules

- **Measure before coding.** Build from the extracted layout and style blueprints (`blueprint-*.json`, `tokens.json`, `responsive-diff.json`) instead of guessing dimensions, font metrics, colors, or shadows from screenshots alone.
- **Keep context small.** Do not load raw HTML dumps or full minified JS bundles into context. Leave full artifacts in `.wre/` on disk and pull targeted slices with `inspect.mjs` one section or component at a time.
- **Rebuild real behavior.** When a section uses WebGL shaders, Canvas2D, scroll-scrubbing, or pointer-reactive transforms, capture the shaders and event-handler slices with `forensics.mjs` and rebuild the mechanism cleanly instead of pasting a static image.
- **No external runtime dependencies or hotlinks.** Save images and SVGs locally, vendor runtime libraries locally, and refuse pages behind logins, paywalls, or bot challenges.

## Setup

`SCRIPTS` is `scripts/` next to this `SKILL.md`. Install dependencies once if `node_modules` is missing:

```bash
npm install --prefix "$SCRIPTS"
node "$SCRIPTS/doctor.mjs"
```

Run all commands from the target project root so working files land in `.wre/`.

## Modes

| Mode | When to use | Capture command |
|---|---|---|
| **Full page** | Rebuild the whole page or route | `node "$SCRIPTS/capture.mjs" "<url>"` |
| **Single component** | Extract one hero, card, navbar, shader, or widget | `node "$SCRIPTS/capture.mjs" "<url>" --selector "<css>"` |

Ask one brief question if the stack is not specified (default to **Next.js** for full sites, **React + TypeScript** or plain ESM for standalone components). If the working directory already holds a project, keep its stack and conventions.

## Workflow

### 1. Capture Reference & Blueprints
```bash
node "$SCRIPTS/capture.mjs" "<url>"
```
Add `--viewports desktop,tablet,mobile`, `--theme dark`, or `--selector "<css>"` as needed. Then inspect the overview:

```bash
node "$SCRIPTS/inspect.mjs" summary
node "$SCRIPTS/inspect.mjs" tokens
node "$SCRIPTS/inspect.mjs" sections
```

### 2. Probe Motion & Run Forensics
Record load animations, loops, scroll-scrub curves, hover/press changes, pointer-reactive elements, and working widgets:

```bash
node "$SCRIPTS/probe.mjs" "<url>" --out .wre/motion/reference
node "$SCRIPTS/inspect.mjs" motion
```

When `capture.mjs` reports `canvases > 0`, `webgl=true`, pointer-reactive elements, or you are extracting an interactive component, capture compiled GLSL shaders, texture channel stats, and CDP event-listener slices:

```bash
node "$SCRIPTS/forensics.mjs" "<url>"   # add --selector "<css>" for a single component
node "$SCRIPTS/inspect.mjs" shaders
```

### 3. Read Only Relevant References
- Every build: [references/design-craft.md](references/design-craft.md)
- Motion, scroll-scrub, hover/press, or widgets: [references/kinematics.md](references/kinematics.md)
- WebGL, `<canvas>`, shaders, or physics: [references/webgl-and-shaders.md](references/webgl-and-shaders.md)
- Single-component extraction: [references/component-extraction.md](references/component-extraction.md)
- Before running the verification loop: [references/verification-loop.md](references/verification-loop.md)

### 4. Build Section-by-Section (Resting State First)
1. Define global tokens (`:root` variables, palette, font plan with metric-adjusted fallbacks for commercial fonts, radii, shadows) from `inspect.mjs tokens`.
2. Copy used assets from `.wre/reference/assets/` and `.wre/reference/svgs/` into the project's public/assets directory under descriptive names. Never reference `.wre/` from app code.
3. Work one section at a time:
   - Run `node "$SCRIPTS/inspect.mjs" section <N>` (and view `.wre/reference/desktop-tiles/tile-NN.png` when inspecting visually).
   - Implement semantic, responsive markup matching the measured geometry, typography, spacing, and desktop-to-mobile changes.
   - For Canvas/WebGL/physics code, keep pure math, state, and geometry in testable ESM modules (`node --test`).

### 5. Compare & Fix Loop
Start the local dev server, then snapshot and compare:

```bash
node "$SCRIPTS/snapshot.mjs" http://localhost:3000
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport desktop
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport mobile
node "$SCRIPTS/inspect.mjs" diff desktop
```

- Fix root causes top-to-bottom: content/sections -> shell & heights -> grid & alignment -> typography & wrapping -> assets -> spacing -> surfaces/shadows -> details.
- Use section-aligned mismatch and computed-style deltas together so a height error in an early section does not hide real issues below it.
- Use `--crop x,y,w,h` for full-resolution close-ups when needed.
- Complete at least two compare-and-fix passes per viewport. Confirm `snapshot.json` has `0` console errors, `0` failed requests, `0` unexpected external requests, and `0px` horizontal overflow.

### 6. Wire Interactions & Verify Motion Parity
Once the resting layout matches:
1. Implement tabs, accordions, carousels, toggles, modals, scroll-scrub curves, hover/press states, pointer-reactive effects, and Canvas/WebGL interactivity from `inspect.mjs motion` and `.wre/forensics/`.
2. Support keyboard navigation and `prefers-reduced-motion: reduce`.
3. Verify against the original probe and confirm the resting visual diff did not regress:

```bash
node "$SCRIPTS/probe.mjs" http://localhost:3000 --out .wre/motion/build \
  --against .wre/motion/reference/report.json
node "$SCRIPTS/probe.mjs" http://localhost:3000 --out .wre/motion/build-reduced --reduced-motion
```

### 7. Final Checks & Verdict
Run the project's lint, typecheck, unit tests (`node --test`), and production build. Report:
- Project path, stack, and start command.
- Final overall and section-aligned mismatch percentages and `heightDeltaPx` per viewport.
- Motion/widget parity summary and any substitutions (fonts, dynamic content, missing assets).
- One readiness verdict: `READY`, `READY WITH SUBSTITUTIONS`, `NOT READY`, or `UNVERIFIED`.
