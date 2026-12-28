# `unmake-web` v4.0 Design Specification — Single-Pass Capture + 4-Sensor Scroll Choreography + Geometry-Locked Parity

**Date:** 2026-12-28
**Author:** Pranav (@pranavk429) & Antigravity
**Repository:** `/Users/pranav1296/unmake-web`
**Status:** Approved & Implementing

---

## 1. Root Causes Fixed from v2/v3
1. **Missed Dynamic Scroll Animations:** Previous `motion-ir.mjs` used `window.scrollTo` + 2 rAFs on 6 scalar properties, missing Lenis/virtual-wheel hijackers, GSAP ScrollTrigger metadata, CSS `ScrollTimeline`, WebGL/Canvas scroll scenes, SVG `stroke-dashoffset`, layout/color scroll morphs, and visual scroll storyboards.
2. **Broken Fonts:** Previous `fonts-ir.mjs` never harvested actual `.woff2` files — it substituted Google Font lookalikes that broke offline, failed on hashed `next/font` names, and dropped variable font axes.
3. **Wrong Illustration/SVG/Component Sizing:** Previous `dom-ir.mjs` omitted `width`/`height`/`aspectRatio`/`objectFit`/`flex`/`gridColumn`/`gridRow`, stripped inherited `currentColor`/dimensions from SVGs, and crushed asymmetric bento grids into uniform repeat templates.
4. **Slow & Redundant Pipeline:** Launched cold Chromium 5–7 times across 3 separate full-site loads (`capture.mjs`, `forensics.mjs`, `probe.mjs`) with 37 `sleep()` calls and an outdated rigid `emit.mjs` template compiler.

## 2. Architecture
- **Warm Browser Daemon (`lib/browser.mjs`):** `connectOverCDP` reusable 127.0.0.1 Chromium daemon with `--use-mock-keychain`, `--password-store=basic`, isolated `BrowserContext` per run, and 10-minute idle auto-exit.
- **Single-Pass Extractor (`capture-site.mjs`):** Loads the site ONCE and extracts:
  - Desktop & mobile screenshots + section tiles
  - **Exact `.woff2` Font Harvest** via CDP `Network.getResponseBody` -> `assets/fonts/` + offline `fonts.css` + variable-axis & phrase line-count ground truth
  - **Geometry-Locked DOM Trees** (`lib/geometry-dom.mjs`): full sizing/placement CSS (`width`, `height`, `minWidth`, `maxWidth`, `aspectRatio`, `objectFit`, `objectPosition`, `flex`, `gridColumn`, `gridRow`, `% of container`), bento-safe repeat folding, and self-contained SVG packaging (explicit `viewBox`, rendered `width`/`height`, baked `currentColor`/computed fills/strokes, animated-SVG flag)
  - **4-Sensor Scroll Choreography Engine:**
    1. Universal Scroll Driver (Lenis immediate + native scroll + synthetic `WheelEvent` for virtual scroll)
    2. Pre-load GSAP / ScrollTrigger / Lenis / CSS `ScrollTimeline` introspection
    3. Full-spectrum delta tracker (DOM transform/opacity/size/radius/color/clipPath + SVG `strokeDashoffset` + sticky pin ranges + active class/ARIA flips + `<canvas>` pixel-change energy & WebGL scroll uniforms)
    4. Per-section 5-frame **Visual Scroll Storyboards (`scroll-story-NN.png`)**
  - **Embedded `unmake-ui v4` Component Forensics:** 0ms `CSS.forcePseudoState` `:hover`/`:active`/`:focus-visible` diffs, multi-pass WebGL/WebGPU DAG + `debloatGlsl()` + uniform causality (`time`/`pointer`/`scroll`/`resolution`/`constant`).
- **Zero-Token Bootstrapper (`scaffold.mjs`):** Defaults to **Vite + React + TypeScript + Tailwind** (preserves host Next.js/Astro if inside an existing repo). Vendors assets, SVGs, media, and exact `.woff2` fonts into `public/`, generates `src/styles/fonts.css` & `tokens.css`, emits `SmoothScroll.tsx` when wheel inertia is present, emits dev-only `DevCompareOverlay.tsx` (floating `?compare=1` Split-Wipe / 50% Onion-Skin / Desktop-Mobile / live 60fps pill), and writes `.wre/build-plan.json`.
- **Fast Perceptual, Sizing & Scroll-Parity Verifier (`verify.mjs`):** Warm-daemon 3-gate check (~4–6s):
  1. Per-section OKLab/Sobel/IoU visual match + explicit `<img>`/`<svg>` rendered size ratio check + heading phrase line-count parity + 0 errors/hotlinks/overflow.
  2. Scroll choreography parity across reference scroll stops + sticky/pinned & visual motion continuity.
  3. Live 60fps scroll performance + real click/hover/tab interactivity + active WebGL draws (`draws > 0`, `shaderRecompileCount <= 1`).
- **Live GPU Parameter Locker (`autotune.mjs`):** Zero-IPC 4-term perceptual optimizer (`OKLab + SSIM + Sobel + IoU`) for custom optical/shader components.
