---
name: unmake-web
description: >
  Reverse-engineer any live public website — including complex dynamic scroll-linked animations,
  pinned sticky tracks, exact fonts, geometry-locked illustrations/SVGs, interactive UI components,
  and multi-pass WebGL/WebGPU shaders — into a fast, 60fps, pixel-accurate local web app (Vite +
  React + TypeScript + Tailwind by default, or preserving an existing Next.js/Astro project) with a
  live scroll-synced Compare overlay. Runs locally via warm Chromium CDP with zero external API keys.
  Do NOT use for standalone video/GIF clips without a URL (use unmake-ui), local repos you own, or
  to bypass logins, paywalls, or CAPTCHAs.
metadata:
  author: Pranav (@pranavk429)
  repository: https://github.com/pranavk429/unmake-web
  version: "4.2.0"
  license: MIT
---

# unmake-web v4.2

Recreate any live public website from single-pass `.wre/` browser data, matching exact fonts, locked image and SVG geometry, dynamic scroll choreography, interactive states, and WebGL shaders.

## Core Laws

1. **Single-pass browser truth.** Run `capture-site.mjs` once (~5-10s) to wait past intro fades, capture settled visuals, DOM geometry, lazy images, and scroll storyboards, then inspect compact `<=80`-line slices.
2. **Follow the adaptive build strategy.** Check `inspect.mjs plan` before writing code so you match the site's real architecture (`layout-visual`, `scroll-choreography`, or `shared-stage`).
3. **Exact fonts and locked geometry.** Mount harvested local `.woff2` fonts (`src/styles/fonts.css`), preserve exact `width`/`height`/`aspectRatio`/`objectFit`/`gridColumn` on images, bento cards, and self-contained SVGs (`public/assets/svgs/`), and keep `animatedOnScroll` SVGs inline.
4. **Real scroll choreography and 60fps components.** Match every dynamic section's 5-frame storyboard (`scroll-story-NN.png`), pinned sticky heights, SVG stroke draws, and WebGL `uScroll` uniforms. Use adaptive DPR, offscreen pause (`IntersectionObserver` + `visibilitychange`), compile-once shaders, zero per-frame React re-renders, and captured `:hover`/`:active`/`:focus-visible` states.
5. **Preview-first delivery.** Start the dev server and hand back the clickable preview link (with the `?compare=1` Split-Wipe / 50% Onion-Skin pill) in a short plain-English summary.

## Adaptive Build Modes

`capture-site.mjs` and `scaffold.mjs` classify every site into one of three modes in `.wre/build-plan.json`:

- **`layout-visual`** — Standard static or editorial pages. Rebuild sections independently in order from `.wre/dom/section-NN.tree.json`, locking typography wraps and media dimensions.
- **`scroll-choreography`** — Pages with Lenis, GSAP `ScrollTrigger`, CSS `ScrollTimeline`, or pinned sticky tracks. Rebuild sections in order against `.wre/scroll/scroll-story-NN.png` and the unified scroll timeline from `inspect.mjs scroll`, keeping `SmoothScroll.tsx` modal-safe.
- **`shared-stage`** (`stageFirst: true`) — Sites with a persistent fixed full-screen WebGL/Canvas layer behind scrolling chapters. Build the shared `<StageCanvas />` and master scroll driver first, then layer transparent sections and HUDs over it and verify full-page scroll progression together.

## Setup

`SCRIPTS` is `scripts/` next to this `SKILL.md`. Install once if `node_modules` is missing:

```bash
npm install --prefix "$SCRIPTS" && node "$SCRIPTS/doctor.mjs"
```

Never capture sites behind logins, paywalls, or CAPTCHAs.

## 4-Stage Workflow

### Stage 1: Single-Pass Settled Capture (`~5-10s`)

```bash
node "$SCRIPTS/capture-site.mjs" "<url>" --out .wre
```

Extracts in one warm-daemon browser session:
- Settled-state wait (`captureTiming`) so opening preloaders or black fades finish before snapping desktop (`1440x900`), mobile (`390x844`), and section plates (viewport-clipped plates on ultra-tall `>14,000px` pages)
- Local `.woff2` fonts (`assets/fonts/` + `styles/fonts.css`) and live phrase line-count targets
- Geometry-locked DOM trees (`dom/section-NN.tree.json`) with recursive section unwrapping, `fixedLayers[]`, bento-safe folding, self-contained SVGs, `:nth-of-type()` disambiguated media selectors, scroll-synced below-fold lazy-image downloads, and passive `assets.richMedia[]` cataloging
- 4-sensor scroll choreography (viewport-proportional sweep, Lenis/native/wheel driver, GSAP/CSS timeline introspection, unified `%` scroll timeline, and up to 8 5-frame `scroll/scroll-story-NN.png` storyboards)
- Multi-pass WebGL/WebGPU `.clean.glsl` shaders with uniform causality (`time`, `pointer`, `scroll`, `resolution`, `constant`) and 0ms `:hover`/`:active`/`:focus-visible` diffs

### Stage 2: Project Bootstrap (`scaffold.mjs`)

```bash
node "$SCRIPTS/scaffold.mjs" --dir .wre --out .
node "$SCRIPTS/inspect.mjs" plan
node "$SCRIPTS/inspect.mjs" fonts
node "$SCRIPTS/inspect.mjs" scroll
```

Defaults to Vite + React + TypeScript + Tailwind (or preserves an existing Next.js/Astro project), vendors fonts/SVGs/images/textures into `public/`, copies `src/styles/{fonts,tokens}.css`, emits modal-safe `SmoothScroll.tsx` (when Lenis/wheel inertia is detected) and dev-only `DevCompareOverlay.tsx`, and writes `.wre/build-plan.json` with the architecture brief and risk flags.

### Stage 3: Bounded-Context Assembly

When `inspect.mjs plan` reports `shared-stage` (`stageFirst: true`), implement the shared `<StageCanvas />` and master scroll driver first, then layer transparent sections and fixed HUDs over it. For `layout-visual` and `scroll-choreography`, assemble sections in `.wre/build-plan.json` order (`1..N`). For each section `N`, read only:
1. `node "$SCRIPTS/inspect.mjs" section <N>` + `.wre/dom/section-NN.tree.json`
2. `.wre/reference/sections/section-NN.png`
3. `.wre/scroll/scroll-story-NN.png` (when dynamic scroll is flagged)
4. `node "$SCRIPTS/inspect.mjs" shaders` / `components` (when hosting WebGL or interactive widgets)

Load a reference doc only when needed:
- Scroll choreography: [references/scroll-choreography.md](references/scroll-choreography.md)
- Layout, typography, and SVG sizing: [references/design-craft.md](references/design-craft.md)
- Multi-pass WebGL/WebGPU and adaptive DPR: [references/webgl-and-shaders.md](references/webgl-and-shaders.md)
- Optical glass and liquid metal surfaces: [references/optical-materials.md](references/optical-materials.md)

For shader parameters needing numeric tuning, run `node "$SCRIPTS/autotune.mjs" --url http://127.0.0.1:5173 --ref-image .wre/reference/sections/section-NN.png --tune "key:lo:hi:init,..."` (~1.5s, 0 LLM tokens).

### Stage 4: State-Synced Verification and Preview Delivery

Start the dev server (`npm run dev`), then run the verifier (use `--section <N>` for quick single-section checks on large pages):

```bash
node "$SCRIPTS/verify.mjs" http://127.0.0.1:5173 --wre .wre
node "$SCRIPTS/verify.mjs" http://127.0.0.1:5173 --wre .wre --section 1
node "$SCRIPTS/inspect.mjs" diff
```

`verify.mjs` waits for the same settled frame timing as capture, checks 3 gates (visual/sizing/fonts/health, scroll choreography progression, and runtime FPS/WebGL draws), computes a 6-category scorecard (`structure`, `typography`, `visual`, `motion`, `runtimeHealth`, `performance`), and outputs up to 5 prioritised root-cause fixes.

Iterate up to 2 targeted passes on failing items, then reply in 4 short plain-English lines:
1. **Live Preview:** `http://127.0.0.1:5173/` (mention the bottom-right **Compare** pill for Split-Wipe and 50% Onion-Skin).
2. **Interactive & Dynamic:** 1 sentence covering scroll animations, shaders, and controls.
3. **Verification:** 6-category scorecard summary, section match %, FPS, and any honest differences.
4. **Next Step:** Offer tweaks or a production build (`npm run build`).
