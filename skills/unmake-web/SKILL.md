---
name: unmake-web
description: >
  Reverse-engineer any live public website — or any embedded/standalone UI component, React
  element, WebGL/WebGPU shader, Liquid Glass/Metal surface, or interactive widget — from a URL into
  clean-room, offline-safe code verified by pixel heatmaps, symbolic computed-style diffs, and
  semantic optical zone diagnostics. Combines full-site Design-IR + Component Architecture Catalog
  extraction with a deterministic local Component IR + zero-token WebGL2 GPU inverse solver +
  8-target component compiler (Next.js, React, Vite, Astro, Framer, Vue, Svelte, HTML/ESM, SwiftUI,
  RN-Skia, Flutter). Use whenever the user shares a URL and asks to "reverse engineer this site",
  "clone this website", "rebuild this landing page 1:1", "extract this component/shader/animation",
  or recreate a site's layout, React components, shaders, Liquid Glass/Metal effects, scroll
  choreography, or micro-interactions. Zero external API keys. Do NOT use for standalone video/GIF
  files without a URL (use unmake-ui), local repos you own, or to bypass logins, paywalls, or CAPTCHAs.
metadata:
  author: Pranav (@pranavk429)
  repository: https://github.com/pranavk429/unmake-web
  version: "2.0.0"
  license: MIT
---

# unmake-web (v2.0 — Full-Site & Component Inverse-Graphics Compiler)

Recreate any live public website — AND every React component, WebGL/WebGPU shader, Liquid Glass/Metal surface, SVG filter, and interactive widget inside it — as clean-room, offline-safe code verified by pixel heatmaps, symbolic CSS diffs, and semantic optical zone diagnostics.

## Core Principles

- **Measure & inverse-solve before writing code.** Build layouts from `blueprint-*.json`, `tokens.json`, `components.json`, and `responsive-diff.json`. For WebGL/WebGPU shaders, Liquid Glass, Liquid Metal, Fluid/Aurora canvases, and 3D cards, run `forensics.mjs` + zero-token GPU `autotune.mjs` instead of eyeballing optical floats or hand-writing WebGL boilerplate.
- **Two coordinated pipelines inside every site:**
  1. **Layout & Repeated React/UI Components (`inspect.mjs components`)** — Build reusable, props-driven components for every detected repeated pattern (`FeatureCard`, `PricingTier`, `TabGroup`, `AccordionItem`) and assemble sections top-to-bottom from exact measured tokens and geometry.
  2. **Optical / Shader / Canvas / SVG-Displacement Components (`inspect.mjs ir` / `graph`)** — Every shader, canvas, Liquid Glass, Liquid Metal, or 3D optical element automatically gets a typed `.wre/components/<slug>.ir.json` + reference crop. Run `autotune.mjs` (~1–3s on GPU, 0 LLM tokens) and compile with `emit.mjs` (`--all --target react --use-client --out ./src/components/unmade`), then mount the compiled components directly into their page sections!
- **Rebuild the real mechanism — never fake optical materials or paste static screenshots.**
  - **Liquid Glass:** real squircle/rounded-box SDF refraction + RGB dispersion + Fresnel rim, or real SVG `feDisplacementMap` normal-map DOM refraction. Never plain `backdrop-filter: blur()`.
  - **Liquid Metal / Chrome / Foil:** SDF heightfield, analytical normals, high-contrast studio reflection bands, domain-warped FBM ripples, thin-film iridescence, and pointer ripples. Never flat CSS gradients.
- **Keep context compact (strong- and weak-vision safe).** Never dump raw HTML or minified JS bundles into context. Leave full artifacts in `.wre/` and pull `<=80`-line slices with `inspect.mjs`.
- **Fast convergence guardrails.**
  - Never write throwaway snap/server scripts (`tools/snap.mjs`, manual `http.server` daemons) — use `snapshot.mjs --serve <dir>` and `autotune.mjs --serve <dir>` directly.
  - Cap verification loops at 2–4 passes for full sites (max 3 passes per isolated component) and report an honest verdict.
- **Zero external hotlinks or auth bypass.** Vendor images/SVGs/libraries locally; refuse pages behind logins, paywalls, or bot challenges.

## Setup

`SCRIPTS` is `scripts/` next to this `SKILL.md`. Install once if `node_modules` is missing:

```bash
npm install --prefix "$SCRIPTS"
node "$SCRIPTS/doctor.mjs"
```

Run all commands from the target project root so working artifacts land in `.wre/`.

## Modes

| Mode | When to use | Capture command |
|---|---|---|
| **Full website** | Rebuild a complete page/route + all embedded components & shaders | `node "$SCRIPTS/capture.mjs" "<url>"` |
| **Single component** | Extract one hero, card, navbar, shader, glass/metal widget | `node "$SCRIPTS/capture.mjs" "<url>" --selector "<css>"` |

Default stack: **Next.js (App Router + Tailwind)** for full sites, **React + TypeScript + Tailwind** for standalone components (also supports `html | framer | vue | svelte | swiftui | rn-skia | flutter` via `emit.mjs`). If the working directory already has a project, preserve its stack.

## Workflow

### 1. Capture Site Blueprints, Component Catalog & Initial Component IRs
```bash
node "$SCRIPTS/capture.mjs" "<url>"
```
Add `--viewports desktop,tablet,mobile`, `--theme dark`, or `--selector "<css>"` as needed. `capture.mjs` automatically extracts:
- Full-page banded PNGs + 900px tiles + computed DOM/CSSOM blueprints (`@keyframes`, `@property`, `:root` vars, full SVG `<filter>` chains)
- **Component Architecture Catalog** (`.wre/reference/components.json`): repeated React/UI component patterns with inferred props AND optical/shader/3D sub-components
- Tight reference crops (`.wre/reference/components/<slug>.png`) + initial typed Component IRs (`.wre/components/<slug>.ir.json`)

Inspect the compact overview first:
```bash
node "$SCRIPTS/inspect.mjs" summary
node "$SCRIPTS/inspect.mjs" tokens
node "$SCRIPTS/inspect.mjs" components
node "$SCRIPTS/inspect.mjs" sections
```

### 2. Probe Motion & Run White-Box GPU/DOM Forensics
Record load animations, loops, scroll-scrub curves, hover/press deltas, pointer-reactive elements, and working widgets:

```bash
node "$SCRIPTS/probe.mjs" "<url>" --out .wre/motion/reference
node "$SCRIPTS/inspect.mjs" motion
```

Whenever `capture.mjs` reports `canvases > 0`, `webgl=true`, `opticalComponents > 0`, `svgFilters > 0`, or `--selector` mode is active, run `forensics.mjs` to capture the **WebGL1/2 Render-Pass DAG**, **WebGPU WGSL**, **de-bloated `.clean.glsl` shaders**, **Uniform Causality Table** (`clock`, `scroll_reactive`, `pointer_reactive`, `hover`, `press`), small static textures, SVG filter chains, CDP event-listener slices, and enrich `.wre/components/*.ir.json`:

```bash
node "$SCRIPTS/forensics.mjs" "<url>"   # add --selector "<css>" for single-component mode
node "$SCRIPTS/inspect.mjs" graph
node "$SCRIPTS/inspect.mjs" shaders
node "$SCRIPTS/inspect.mjs" ir
```

### 3. Zero-Token GPU Autotune & Multi-Target Component Compilation
Whenever `.wre/components/index.json` lists optical/shader Component IRs (whether embedded on a full website OR isolated via `--selector`), **compile them instead of hand-writing boilerplate**:

```bash
# 1. Solve continuous optical/shader floats on local Chromium WebGL2 GPU (~1-3s/component, 0 LLM tokens)
node "$SCRIPTS/autotune.mjs"

# 2. Compile ALL optical/shader components cleanly (add --use-client for Next.js App Router)
node "$SCRIPTS/emit.mjs" --all --target react --use-client --out ./src/components/unmade
```

- For a **single component** target (`react | html | framer | vue | svelte | swiftui | rn-skia | flutter`), run `emit.mjs --ir .wre/components/<slug>.ir.json --target <fmt> --out ./output`.
- For **bespoke custom shaders / 3D raymarchers** that need uniform tuning against a live build, expose floats in `window.renderAt(t, params)` and run `node "$SCRIPTS/autotune.mjs" --url http://localhost:3000 --selector "#shader-canvas" --ref-image .wre/reference/components/<slug>.png --tune key:lo:hi,...` (or `--serve ./output`)!

### 4. Read Only Relevant References
- Every build: [references/design-craft.md](references/design-craft.md)
- Motion, scroll-scrub, hover/press, or widgets: [references/kinematics.md](references/kinematics.md)
- WebGL, WebGPU, Render-Pass DAG, shaders, or physics: [references/webgl-and-shaders.md](references/webgl-and-shaders.md)
- Liquid Glass, Liquid Metal, Fluid, Aurora, Holo 3D Card specs: [references/optical-materials.md](references/optical-materials.md)
- Component architecture & standalone extraction: [references/component-extraction.md](references/component-extraction.md)
- Before running the verification loop: [references/verification-loop.md](references/verification-loop.md)

### 5. Build Reusable Components & Assemble Sections (Resting State First)
1. Define global tokens (`:root` variables, palette, font plan with metric-adjusted fallbacks for commercial fonts, radii, shadows, `@keyframes`, `@property`) from `inspect.mjs tokens`.
2. Copy used assets from `.wre/reference/assets/` and `.wre/reference/svgs/` into `public/assets/` under descriptive names. Never reference `.wre/` from app code.
3. Implement every repeated UI component identified in `inspect.mjs components` (clean, typed props; scoped styling; reusable across instances).
4. Work one section at a time (`node "$SCRIPTS/inspect.mjs" section <N>` + `.wre/reference/desktop-tiles/tile-NN.png`):
   - Mount the compiled optical/shader components from Step 3 directly into their sections, customizing only semantic DOM slots, typography, icons, or bespoke props while keeping `IntersectionObserver` pause and `prefers-reduced-motion`.
   - Match measured geometry, typography, spacing, and desktop-to-mobile responsive changes.
   - Keep pure math/physics/shader helpers in testable ESM modules (`node --test`).

### 6. Dual Compare & Fix Loop (Symbolic CSS + Pixel + Optical Zone Diagnostics)
Snapshot the running app (or `--serve ./output` for standalone components; pass `--render-at 0` to deterministically freeze animated shaders) and compare:

```bash
node "$SCRIPTS/snapshot.mjs" http://localhost:3000            # or --serve ./output --selector "[data-uui-target]" --render-at 0
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport desktop
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport mobile
node "$SCRIPTS/inspect.mjs" diff desktop
```

- Fix root causes top-to-bottom: sections/content -> shell & heights -> grid & alignment -> typography & wrapping -> assets -> spacing -> surfaces/shadows -> optical/shader zone fixes (`silhouetteIoU`, `rimMae`, `contrastDelta`, `chromaRimDelta`, ranked `fix:` lines).
- Complete 2–4 compare-and-fix passes (max 3 for standalone components). Confirm `snapshot.json` has `0` console errors, `0` failed requests, `0` external hotlinks, and `0px` horizontal overflow.

### 7. Wire Interactions & Verify Motion Parity
1. Wire tabs, accordions, carousels, toggles, modals, scroll-scrub curves, hover/press states, pointer-reactive effects, and WebGL scroll/pointer uniforms from `inspect.mjs motion`, `inspect.mjs graph`, and `.wre/forensics/handlers/`.
2. Support keyboard navigation and `prefers-reduced-motion: reduce`.
3. Verify against the original probe and confirm the resting visual diff did not regress:

```bash
node "$SCRIPTS/probe.mjs" http://localhost:3000 --out .wre/motion/build \
  --against .wre/motion/reference/report.json
node "$SCRIPTS/probe.mjs" http://localhost:3000 --out .wre/motion/build-reduced --reduced-motion
```

### 8. Final Checks & Honest Verdict
Run lint, typecheck, unit tests (`node --test`), and production build. Report:
- Project/component path(s), stack/target, start command, and compiled/extracted components inventory.
- Final overall & section-aligned mismatch percentages, `heightDeltaPx`, and optical zone diagnostics (`MAE`, `silhouetteIoU`) per viewport.
- Motion/widget parity summary and any documented substitutions (fonts, dynamic feeds, missing assets).
- One honest verdict: `READY`, `READY WITH SUBSTITUTIONS`, `NOT READY`, or `UNVERIFIED`.
