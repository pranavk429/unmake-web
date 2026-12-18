---
name: unmake-web
description: >
  Decompile any live public website or interactive UI component from a URL into clean-room,
  visually and behaviorally verified code (Next.js, Vite, React, Astro, or vanilla HTML/CSS/JS).
  Use whenever the user shares a URL and asks to "reverse engineer this site", "clone this website",
  "rebuild this landing page 1:1", "extract this component/animation/shader from this URL",
  "steal/recreate this hero/card/pricing toggle", or match a site's exact layout, typography,
  micro-interactions, scroll choreography, Canvas, or WebGL shaders. Works without external API
  keys and works reliably across both strong-vision and text/weak-vision models by extracting a
  symbolic Design IR, CDP event-listener slices, and live WebGL/GLSL shaders. Do NOT use for
  standalone video/GIF files without a URL, local repositories you already own, or to bypass
  logins, paywalls, or CAPTCHAs.
metadata:
  author: Pranav (@pranavk429)
  repository: https://github.com/pranavk429/unmake-web
  version: "1.0.0"
  license: MIT
---

# unmake-web

Decompile any live website — or any single interactive UI component — into clean-room, offline-safe code verified by **both** pixel heatmaps and symbolic computed-style diffs.

```text
URL -> capture (Design IR + PNGs) -> forensics (WebGL + CDP handlers) -> probe (kinematics)
    -> build section-by-section -> snapshot + dual diff -> fix -> motion parity -> verdict
```

## Core Principles

- **Decompile, never eyeball blindly.** Screenshots are a verification oracle, not your primary CSS ruler. Build from the extracted Design IR (`blueprint-*.json`, `tokens.json`, `responsive-diff.json`) so layout, typography, and surfaces land ~95%+ accurate on pass 1 — even on text-first or weak-vision models.
- **Prevent context rot (Pull, Never Dump).** Never read raw HTML dumps or multi-megabyte bundles into context. All evidence stays in `.wre/` on disk; query tiny <=80-line slices with `inspect.mjs` one section or component at a time.
- **Never downgrade living craft to static pictures.** If a hero or card uses real WebGL shaders, Canvas2D physics, scroll-scrubbing, or pointer-following tilt, extract the real shaders and CDP event-handler slice with `forensics.mjs` and rebuild it cleanly.
- **Zero external runtime dependencies or hotlinks.** Save images/SVGs locally, vendor runtime libs locally, and refuse pages gated by logins, paywalls, or bot/CAPTCHA challenges.

## Setup

`SCRIPTS` is `scripts/` next to this `SKILL.md`. Install dependencies once if `node_modules` is missing:

```bash
npm install --prefix "$SCRIPTS"
node "$SCRIPTS/doctor.mjs"
```

Run all commands from the target project root so working artifacts stay isolated in `.wre/`.

## Choose the Mode

| Mode | Trigger | Capture Command |
|---|---|---|
| **Full-Site Clone** | User wants the whole page/site rebuilt | `node "$SCRIPTS/capture.mjs" "<url>"` |
| **Surgical Component Extract** | User wants one hero, card, navbar, shader, or interactive widget for their own project | `node "$SCRIPTS/capture.mjs" "<url>" --selector "<css>"` |

Ask at most one focused question if the target stack isn't already established (recommend **Next.js** for full marketing sites, **React + TypeScript** or **Vanilla ESM** for portable standalone components). If the current directory already contains a project, respect its stack and conventions.

## Step-by-Step Workflow

### 1. Capture Design IR & Visual Reference
```bash
node "$SCRIPTS/capture.mjs" "<url>"
```
Add `--viewports desktop,tablet,mobile`, `--theme dark`, or `--selector "<css>"` as needed. Read the 10-line summary printed by `capture.mjs`, then pull your map:

```bash
node "$SCRIPTS/inspect.mjs" summary
node "$SCRIPTS/inspect.mjs" tokens
node "$SCRIPTS/inspect.mjs" sections
```

### 2. Probe Kinematics & Run White-Box Forensics
Measure how the page actually moves and reacts (load filmstrip, scroll-scrub curves, hover/press diffs, pointer-sweep tilt/spotlight/canvas reactivity, ARIA + non-ARIA widgets):

```bash
node "$SCRIPTS/probe.mjs" "<url>" --out .wre/motion/reference
node "$SCRIPTS/inspect.mjs" motion
```

Whenever `capture.mjs` reports `canvases > 0`, `webgl=true`, pointer-reactive elements, or you are extracting a complex interactive component, run white-box forensics to capture live GLSL shaders, PBR channel stats, and ~100-line CDP event-listener slices:

```bash
node "$SCRIPTS/forensics.mjs" "<url>"   # add --selector "<css>" in component mode
node "$SCRIPTS/inspect.mjs" shaders
```

### 3. Load Only the Specialist References You Need
Keep context lean — read only the playbooks triggered by what you observed:

- Every build -> read [references/design-craft.md](references/design-craft.md)
- Motion, scroll-scrub, hover/press, or widgets observed -> read [references/kinematics.md](references/kinematics.md)
- `webgl=true`, `<canvas>`, shaders, or physics observed -> read [references/webgl-and-shaders.md](references/webgl-and-shaders.md)
- Surgical Component Mode -> read [references/component-extraction.md](references/component-extraction.md)
- Before running the verification loop -> read [references/verification-loop.md](references/verification-loop.md)

### 4. Build Section-by-Section (Static Resting State First)
1. Establish global tokens (`:root` variables, palette, font plan with metric-adjusted fallbacks for commercial fonts, radii, shadows) from `inspect.mjs tokens`.
2. Copy required assets from `.wre/reference/assets/` and `.wre/reference/svgs/` into your project's public/assets directory under semantic names. Never reference `.wre/` from app code.
3. Work **one section at a time** (keeping context tiny):
   - Run `node "$SCRIPTS/inspect.mjs" section <N>` (and open `.wre/reference/desktop-tiles/tile-NN.png` when vision is available).
   - Build semantic, responsive code for that section matching the exact geometry, typography, spacing, and desktop->mobile transformations.
   - For Canvas/WebGL/physics components, keep pure math/state/geometry in testable ESM modules (`node --test`).

### 5. Dual Verification Loop (Symbolic CSS Diff + Section-Aligned Pixel Diff)
Start the local dev server and capture your build:

```bash
node "$SCRIPTS/snapshot.mjs" http://localhost:3000
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport desktop
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport mobile
node "$SCRIPTS/inspect.mjs" diff desktop
```

- Fix root causes top-to-bottom in priority order: **content/missing sections -> shell & section heights -> grid/alignment -> typography & wrapping -> assets -> spacing -> surfaces/shadows -> details**.
- Trust **section-aligned mismatch** + **symbolic style deltas** to fix multiple sections accurately in parallel without cascading height-shift blindness.
- Use `--crop x,y,w,h` for full-resolution close-ups on typography, icons, or seams.
- Complete **at least 2 full compare-and-fix passes** per viewport. Verify `snapshot.json` reports `0` console errors, `0` failed requests, `0` unexpected external requests, and `0px` unintended horizontal overflow.

### 6. Wire Kinematics, Interactions & Verify Motion Parity
Only after the resting layout converges (adding animation earlier hides geometry bugs):
1. Implement working tabs, accordions, carousels, toggles, modals, scroll-scrub curves, hover/press states, pointer-follow tilt/spotlights, and WebGL/Canvas interactivity from `inspect.mjs motion` and `.wre/forensics/`.
2. Respect `prefers-reduced-motion: reduce` and full keyboard accessibility.
3. Verify parity against the original probe and confirm the resting visual diff did not regress:

```bash
node "$SCRIPTS/probe.mjs" http://localhost:3000 --out .wre/motion/build \
  --against .wre/motion/reference/report.json
node "$SCRIPTS/probe.mjs" http://localhost:3000 --out .wre/motion/build-reduced --reduced-motion
```

### 7. Final Checks & Honest Readiness Verdict
Run the project's lint, typecheck, unit tests (`node --test`), and production build. Hand over with:
- Project path, stack, and run command.
- Final overall + section-aligned mismatch % and `heightDeltaPx` per viewport.
- Motion/interaction parity summary and any documented substitutions (e.g. commercial font -> metric-matched open font).
- **Exactly one verdict:** `READY`, `READY WITH SUBSTITUTIONS`, `NOT READY`, or `UNVERIFIED`. Never claim "pixel-perfect" or "1:1" unless the final `compare.mjs` and `probe.mjs --against` evidence proves it.
