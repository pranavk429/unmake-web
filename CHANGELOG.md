# Changelog

All notable changes to `unmake-web` are documented here.

## [4.2.0] — 2026-12-30

### Clean-Room Adaptive Engine

- **Adaptive architecture classification (`lib/adaptive.mjs`):** Classifies captured pages into `layout-visual`, `scroll-choreography`, or `shared-stage` (`stageFirst: true`) with explicit risk flags and build guidance written into `site.json`, `.wre/build-plan.json`, and `inspect.mjs plan`.
- **Settled-frame capture and verification:** Added `waitForSettledFrame()` so `capture-site.mjs` waits past opening preloaders or black fades before snapping visuals and `verify.mjs` synchronises against the same `captureTiming.settledAtMs`.
- **Scroll-synced lazy-image discovery & disambiguated media selectors:** Discovers and downloads below-the-fold lazy images during the scroll sweep (`assets.lazyImagesDiscovered`, bounded concurrency pool) and generates `:nth-of-type()` disambiguated selectors to eliminate false-positive media size drift on sibling wrappers.
- **Unified scroll timeline & modal-safe smooth scroll:** Synthesises ordered scroll `%` bands with tracks, scroll uniforms, and persistent canvas status (`inspect.mjs scroll`), and guards inner scrollable containers inside `SmoothScroll.tsx`.
- **6-category scorecard & root-cause diagnostics:** Extended `verify.mjs` and `inspect.mjs diff` with separate `structure`, `typography`, `visual`, `motion`, `runtimeHealth`, and `performance` scores plus up to 5 prioritised root-cause fixes (`diagnoseBuild()`).
- **Automated v4.2 test suite:** Added `adaptive-v42.test.mjs` covering unit tests for architecture classification, scroll timeline synthesis, diagnostics, and an end-to-end local server integration test.

## [4.1.0] — 2026-12-29

### Universal Complex-Scroll & SPA Resilience

- **Resilient CDP & ultra-tall page capture:** Hardened `capture-site.mjs` against transient detached nodes, added recursive section unwrapping for SPA wrappers, tracked `fixedLayers[]` for persistent canvases and floating chrome, and added viewport-clipped section plates for ultra-tall (`>14,000px`) pages.
- **Viewport-proportional scroll sampling:** Replaced fixed pixel scroll strides with proportional stops and added passive `assets.richMedia[]` cataloging (`.glb`, `.ktx2`, `.riv`, `.mp4`/`.webm`, Lottie, decoders).
- **WebGL hook fix:** Fixed `uniformMatrix3fv` / `uniformMatrix4fv` argument forwarding so Three.js and complex WebGL2 sites render cleanly during capture.
- **Section-aware Compare & verification:** Updated `DevCompareOverlay.tsx` with a per-section plate selector for ultra-tall sites and added `--section <N>` filtering to `verify.mjs`.
- **macOS Keychain fix:** Added `--use-mock-keychain` and `--password-store=basic` to the persistent Chromium daemon so macOS never prompts for Chromium Safe Storage passwords.
- **Open-source skill packaging:** Added `.claude-plugin/marketplace.json`, updated README, contributing, security, CI, and issue templates for v4.1.

## [4.0.0] — 2026-12-28

### Architecture Rewrite (18k → ~3.9k lines)

- **Warm persistent Chromium daemon (`lib/browser.mjs`):** Eliminates cold browser boot overhead for single-pass ~5–10s site captures.
- **4-Sensor Scroll Choreography Engine (`capture-site.mjs`):** Detects Lenis/wheel inertia, inspects GSAP `ScrollTrigger` and CSS `ScrollTimeline`, captures property/SVG/canvas scroll deltas, and renders 5-frame visual scroll storyboards (`scroll-story-NN.png`).
- **Exact `.woff2` font harvest & geometry-locked SVGs (`lib/geometry-dom.mjs`):** Vendors local fonts and self-contained SVGs with explicit sizing and phrase line-wrap checks.
- **Zero-token scaffold & live Compare (`scaffold.mjs`):** Bootstraps Vite + React + TypeScript + Tailwind (or preserves Next.js/Astro) with `SmoothScroll.tsx` and a dev-only Split-Wipe / Onion-Skin `DevCompareOverlay.tsx`.
- **3-Gate Verification (`verify.mjs`):** Checks visual/sizing/font parity, scroll choreography progression, and live 60fps/WebGL runtime.

## [2.0.0] — 2026-12-23

- Added Component Architecture Catalog, GPU Render-Pass DAG forensics, WebGL2 autotuning, and optical zone diagnostics.

## [1.0.0] — 2026-12-18

- Initial release of `unmake-web`.
