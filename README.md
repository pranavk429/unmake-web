# unmake-web (v2.0)

An Agent Skill for recreating live public websites — and every embedded or standalone UI component, React pattern, WebGL/WebGPU shader, Liquid Glass/Metal surface, and interactive widget inside them — as clean, verified code.

It combines full-site Design-IR and Component Architecture Catalog extraction with the local inverse-graphics compiler core (Component IR, Render-Pass DAG, GLSL de-bloating, uniform causality, zero-token Chromium WebGL2 GPU inverse solving, 8-target compilation, and semantic optical zone diagnostics) using Playwright and Chrome DevTools Protocol with zero external API keys.

## What's New in v2.0

- **Component Architecture Catalog (`components.json`)**: Automatically detects both repeated UI/React component patterns (with instance counts and inferred props) and optical/shader/3D/SVG-displacement sub-components per section, capturing tight reference crops and drafting typed `.wre/components/<slug>.ir.json` files.
- **White-Box GPU Forensics v2 (`forensics.mjs`)**: Traces 2-frame WebGL1/2 Render-Pass DAGs (programs, FBO attachments, bound texture units, draw calls), captures WebGPU WGSL shaders and small static `texImage2D` textures, strips dead Three.js `#ifdef` chunks into `.clean.glsl`, infers a Uniform Causality Table (`clock`, `scroll_reactive`, `pointer_reactive`, `pointer_velocity`, `hover_reactive`, `press_reactive`, `resolution`, `const`), exports full SVG `<filter>` chains, and enriches `.wre/components/*.ir.json`.
- **Zero-Token GPU Inverse Solver (`autotune.mjs`)**: Optimizes continuous optical and shader floats on the local Chromium WebGL2 GPU (~1–3s per component, 0 LLM tokens) in batch across all site Component IRs or live against any custom shader via `--serve` / `--url` + `--tune`.
- **Deterministic 8-Target Component Compiler (`emit.mjs`)**: Compiles one (`--ir`) or all (`--all`) site Component IRs to `react` (with `--use-client` for Next.js App Router and responsive section mounts), `html`, `framer`, `vue`, `svelte`, `swiftui` (`.metal`), `rn-skia` (SkSL), or `flutter` (`FragmentProgram`), automatically upgrading captured GLSL 1.00 fragment shaders to GLSL ES 3.00 and wiring `IntersectionObserver` off-screen pause, `prefers-reduced-motion`, and `preview.html` (`window.renderAt(t, params)`).
- **Dual Layout + Optical Zone Verification (`snapshot.mjs` + `compare.mjs`)**: Adds ephemeral `--serve <dir>` and deterministic `--render-at <sec>` to `snapshot.mjs`, and adds semantic optical zone diagnostics (`meanMae`, `silhouetteIoU`, `bg/interior/bevel/rim MAE`, directional rim bias, `contrastDelta`, `chromaticFringeDelta`, and ranked `nextFixes[]`) to `compare.mjs` for WebGL/canvas/optical sections and isolated components.

## Install

```bash
npx skills add pranavk429/unmake-web
```

Or install manually:

```bash
git clone https://github.com/pranavk429/unmake-web.git
cd unmake-web
npm run setup
npm run doctor
```

Then copy `skills/unmake-web` into your agent's skills directory (`~/.agents/skills/`, `~/.claude/skills/`, `~/.config/opencode/skills/`, `~/.codex/skills/`, or `~/.cursor/skills/`).

## Try it

Open your coding agent in an empty folder or an existing project:

```text
Reverse engineer https://example.com in Next.js
```

To extract a single component or shader instead of a full page:

```text
Extract the interactive hero shader from https://example.com as a standalone React component
```

## Requirements

- Node.js 20 or newer.
- A local Chromium-based browser (Playwright Chromium, Google Chrome, Edge, Brave, or Arc). If none is installed: `npx playwright-core install chromium`.
- No external API keys are required.

## Scripts

All scripts live in [`skills/unmake-web/scripts/`](skills/unmake-web/scripts) and print `--help`.

- `doctor.mjs` checks Node.js, dependencies, and Chromium availability.
- `capture.mjs` captures desktop and mobile full-page screenshots, 900px tiles, computed layout/style blueprints (`@keyframes`, `@property`, SVG `<filter>` chains), clustered tokens, responsive diffs, Component Architecture Catalog (`components.json`), component reference crops, initial Component IRs, copy, images, and inline SVGs. Pass `--selector "<css>"` to isolate one component.
- `forensics.mjs` captures WebGL1/2 Render-Pass DAGs, de-bloated `.clean.glsl` and WebGPU `.wgsl` shaders, live uniform values and Uniform Causality (`clock`, `scroll_reactive`, `pointer_reactive`, `hover`, `press`), static textures, full SVG `<filter>` chains, CDP event-listener slices, and PBR channel-packed textures, enriching `.wre/components/*.ir.json`.
- `autotune.mjs` runs a zero-token Chromium WebGL2 inverse optimizer across `.wre/components/*.ir.json` (or live against a custom shader via `--serve` / `--url` + `--tune`).
- `emit.mjs` compiles one (`--ir`) or all (`--all`) Component IRs to `react | html | framer | vue | svelte | swiftui | rn-skia | flutter` plus standalone `preview.html` (`window.renderAt(t, params)`).
- `probe.mjs` records load animations, loops, scroll-triggered and scroll-scrubbed transforms, sticky headers, hover/press changes, pointer-reactive elements, and interactive widgets (tabs, accordions, carousels). Run with `--against <report.json>` to compare a build against the reference.
- `snapshot.mjs` screenshots a local dev server or static directory (`--serve <dir>`), supports deterministic `--render-at <sec>`, extracts its computed blueprint, and checks console errors, failed or external requests, loaded fonts, and horizontal overflow.
- `compare.mjs` generates side-by-side tiles, pixel-difference heatmaps, section-aligned mismatch percentages, computed-style diffs, and semantic optical zone diagnostics + ranked `nextFixes[]` for shader/optical sections and standalone components.
- `inspect.mjs` queries `.wre/` in compact `<=80`-line slices (`summary`, `tokens`, `sections`, `section <N>`, `components`, `ir [<slug>]`, `component <query>`, `graph`, `shaders`, `svg-filters`, `motion`, `diff`).

## Working files

During a run, artifacts are written to `.wre/` in the project root:

```text
.wre/
├── reference/   screenshots, tiles, blueprint-*.json, tokens.json, components.json, components/*.png, svg-filters/, copy.md, assets/, svgs/
├── components/  index.json, <slug>.ir.json (typed Component IR v2.0 specs)
├── forensics/   forensics.json, shaders/*.clean.glsl, shaders/*.wgsl, textures/, svg-filters/, handlers/*.js
├── motion/      reference/ and build/ probe reports and contact sheets
├── build/       build screenshots, blueprint-*.json, snapshot.json
└── compare/     side-by-side tiles, diff heatmaps, report.json
```

## Tests

The repository includes both unit tests and an end-to-end Chromium test suite against local HTML/CSS/JS/WebGL fixtures:

```bash
npm run setup
npm test
```

## Limits

- Public pages only. Pages behind logins, paywalls, or bot challenges are out of scope.
- Proprietary font files are not copied; the skill substitutes an open equivalent and records the substitution.
- Backends, authentication, and payment flows are not recreated.
- You are responsible for having the right to reuse any brand copy or media you publish.

## License

[MIT](LICENSE) — Pranav ([@pranavk429](https://github.com/pranavk429))
