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
  version: "4.1.0"
  license: MIT
---

# unmake-web v4.1 — Single-Pass Capture + 4-Sensor Scroll Choreography + Live Twin Studio

Recreate any live public website from single-pass lossless `.wre/` browser truth — locking exact fonts, illustration/SVG sizing, complex scroll-driven choreography, 60fps interactive components, and multi-pass shaders.

## Core Laws

1. **Single-pass lossless truth — never guess sizes, fonts, or scroll motion.** Run `capture-site.mjs` once (~5-10s), inspect compact `<=80`-line slices + visual scroll storyboards, then assemble section by section.
2. **Exact fonts & locked illustration geometry.** Mount harvested local `.woff2` fonts (`src/styles/fonts.css`), preserve exact `width`/`height`/`aspectRatio`/`objectFit`/`gridColumn` on every image, bento card, and self-contained SVG (`public/assets/svgs/`), and keep `animatedOnScroll` SVGs inline.
3. **Real dynamic scroll choreography.** Never turn scroll-driven sections into static boxes or teleporting snaps. Match every dynamic section's 5-frame visual storyboard (`scroll-story-NN.png`), pinned sticky heights, SVG `stroke-dashoffset` draws, and WebGL `uScroll` uniforms.
4. **Embedded `unmake-ui v4` 60fps component craft.** Every WebGL/Canvas or rich UI component uses adaptive DPR scaling, `IntersectionObserver` + `visibilitychange` offscreen pause, compile-once shaders, zero per-frame React re-renders, and real 0ms-captured `:hover`/`:active`/`:focus-visible` states.
5. **Preview-First UX.** Launch the Vite dev server and deliver the clickable preview link (with the live `?compare=1` Split-Wipe / 50% Onion-Skin pill) in a short plain-English summary — never dump walls of code upfront.

## Setup

`SCRIPTS` is `scripts/` next to this `SKILL.md`. Install once if `node_modules` is missing:

```bash
npm install --prefix "$SCRIPTS" && node "$SCRIPTS/doctor.mjs"
```

Never capture sites behind logins, paywalls, or CAPTCHAs.

## 4-Stage Workflow

### Stage 1 — Single-Pass Warm-Daemon Capture (`~5-10s`)

```bash
node "$SCRIPTS/capture-site.mjs" "<url>" --out .wre
```

Extracts in one browser session:
- Desktop (`1440x900`) & mobile (`390x844`) screenshots + per-section plates (safe viewport-clipped plates on ultra-tall `>14,000px` sites)
- Exact `.woff2` font files (`assets/fonts/` + `styles/fonts.css`) + live phrase line-count targets
- Geometry-locked DOM trees (`dom/section-NN.tree.json`) with recursive section unwrapping, `fixedLayers[]` (persistent 3D canvases / floating HUDs), bento-safe folding, self-contained SVGs, and passive `assets.richMedia[]` (`.glb`, `.ktx2`, `.riv`, `.mp4`/`.webm`, Lottie, decoders)
- **4-Sensor Scroll Choreography Engine:** Viewport-proportional scroll strides, Lenis/native/wheel driver, GSAP `ScrollTrigger` & CSS `ScrollTimeline` introspection, full-spectrum property/SVG/canvas scroll deltas, and up to 8 5-frame **Visual Scroll Storyboards (`scroll/scroll-story-NN.png`)**
- Multi-pass WebGL/WebGPU `.clean.glsl` shaders + uniform causality (`time`, `pointer`, `scroll`, `resolution`, `constant`) + resilient 0ms `:hover`/`:active`/`:focus-visible` diffs

### Stage 2 — Zero-Token Project Bootstrap (`scaffold.mjs`)

```bash
node "$SCRIPTS/scaffold.mjs" --dir .wre --out .
node "$SCRIPTS/inspect.mjs" plan
node "$SCRIPTS/inspect.mjs" fonts
node "$SCRIPTS/inspect.mjs" scroll
```

Defaults to **Vite + React + TypeScript + Tailwind** (or preserves an existing Next.js/Astro project), vendors all fonts/SVGs/images/textures into `public/`, copies `src/styles/{fonts,tokens}.css`, emits `SmoothScroll.tsx` (when Lenis/wheel inertia is detected) and dev-only `DevCompareOverlay.tsx`, and writes `.wre/build-plan.json`.

### Stage 3 — Bounded-Context Per-Section Assembly

Work strictly in `.wre/build-plan.json` order (`section 1..N`). For each section `N`, read ONLY:
1. `node "$SCRIPTS/inspect.mjs" section <N>` + `.wre/dom/section-NN.tree.json`
2. `.wre/reference/sections/section-NN.png`
3. `.wre/scroll/scroll-story-NN.png` (if dynamic scroll is flagged!)
4. `node "$SCRIPTS/inspect.mjs" shaders` / `components` (if the section hosts WebGL or interactive widgets)

Load a specialist craft doc ONLY when relevant:
- Scroll choreography (pinned tracks, Lenis lerp, SVG stroke-draw, WebGL `uScroll`): [references/scroll-choreography.md](references/scroll-choreography.md)
- Layout, exact typography & SVG sizing parity: [references/design-craft.md](references/design-craft.md)
- Multi-pass WebGL/WebGPU & 60fps adaptive DPR: [references/webgl-and-shaders.md](references/webgl-and-shaders.md)
- Optical glass / liquid metal surfaces: [references/optical-materials.md](references/optical-materials.md)

For custom optical/WebGL sections needing fine visual tuning, run `node "$SCRIPTS/autotune.mjs" --url http://127.0.0.1:5173 --ref-image .wre/reference/sections/section-NN.png --tune "key:lo:hi:init,..."` (~1.5s, 0 LLM tokens).

### Stage 4 — Fast 3-Gate Parity Verification & Live Preview Delivery

Start the dev server (`npm run dev`), then run the ~5s warm-daemon verifier (use `--section <N>` for rapid section-by-section verification on large multi-section sites):

```bash
node "$SCRIPTS/verify.mjs" http://127.0.0.1:5173 --wre .wre          # full-site 3-gate check
node "$SCRIPTS/verify.mjs" http://127.0.0.1:5173 --wre .wre --section 1  # fast single-section check
node "$SCRIPTS/inspect.mjs" diff
```

`verify.mjs` enforces 3 machine-checked gates:
1. **Visual, Media/SVG Sizing & Font Parity:** Per-section OKLab/Sobel/IoU match, explicit `<img>`/`<svg>` dimension drift (`<=18%`), phrase line-count parity, 0 console errors, 0 external hotlinks, 0px horizontal overflow.
2. **Scroll Choreography Parity:** Drives the exact reference scroll stops and confirms live visual progression across every dynamic section.
3. **Interactivity & 60fps Runtime:** Smooth FPS, real interactive states, active WebGL draws (`draws > 0`, no shader recompiles on scroll).

Iterate up to 2 targeted passes on any failing section, then reply in **4 short plain-English lines**:
1. **Live Preview Link:** `http://127.0.0.1:5173/` (mention the bottom-right **Compare** pill for live Split-Wipe & 50% Onion-Skin against the original).
2. **What's Interactive & Dynamic:** 1 sentence summarizing scroll animations, shaders, and controls.
3. **Verification Summary:** Per-section match %, sizing/scroll gates, live FPS, and any honest differences.
4. **Next Step:** Invite tweaks or clean production build (`npm run build`).
