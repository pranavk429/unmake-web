# Dual Verification Loop, Optical Zone Diagnostics & Readiness Verdicts (v2.0)

A build that compiles proves nothing. Every cloned site or extracted component must converge through **symbolic computed-style diffing**, **section-aligned visual diffing**, AND **semantic optical zone diagnostics** (for shader/canvas/glass/metal sections and standalone components).

## 1. Run One Convergence Pass
Full site (dev server):
```bash
node "$SCRIPTS/snapshot.mjs" http://localhost:3000
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport desktop
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport mobile
node "$SCRIPTS/inspect.mjs" diff desktop
node "$SCRIPTS/inspect.mjs" diff mobile
```
Standalone component or static build (built-in ephemeral server — never write manual `http.server` daemons!):
```bash
node "$SCRIPTS/snapshot.mjs" --serve ./output --selector "[data-uui-target]" --viewports desktop --render-at 0
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport desktop
node "$SCRIPTS/inspect.mjs" diff desktop
```

## 2. How to Read the Dual Report (Works With or Without Strong Vision)
1. **Layout & Typography Sections (`styleIssues` + `alignedMismatchPercent`):**
   - `alignedMismatchPercent` aligns each section to its own `y` origin so a height bug in Section 1 never masks Section 4.
   - Fix every concrete CSS delta first (`height`, `padding`, `fontSize`, `lineHeight`, `letterSpacing`, `fontWeight`, `gap`, `color`, `bg`, `borderRadius`, `boxShadow`, `backdropFilter`, `aspectRatio`, `lineWrap`).
   - Use `hotspotElement` to jump straight to the worst DOM node.
2. **Optical / Shader / WebGL Sections & Single Components (`zoneDiagnostics` + `nextFixes`):**
   - `compare.mjs` automatically computes `meanMae`, `silhouetteIoU`, `boxShift (dx, dy)`, `zones (bg / interior / bevel / rim MAE)`, `rimLumaBias (TL/TR/BL/BR)`, `contrastDelta`, `chromaticFringeDelta`, and ranked `fix:` hints.
   - Fix geometry/silhouette (`silhouetteIoU`) first -> studio contrast/lighting (`contrastDelta`, `lumaBias`) -> rim/specular (`rimMae`, `rimLumaBias`) -> chromatic fringe (`chromaRimDelta`).
   - If optical floats still drift on a custom shader, run `autotune.mjs --url http://localhost:3000 --selector "<css>" --ref-image .wre/reference/components/<slug>.png --tune ...` (~2s on GPU, 0 LLM tokens) instead of manual guesswork.
3. **Visual Evidence & Runtime Health:**
   - Open `.wre/compare/<vp>/overview.png`, `tile-NN.png`, `tile-NN-diff.png`, or `--crop x,y,w,h` as needed.
   - Confirm `snapshot.json` has `horizontalOverflowPx === 0`, `consoleErrors.length === 0`, `failedRequests.length === 0`, and `externalRequests.length === 0`.

## 3. Root-Cause Fix Order & Guardrails
Fix causes top-to-bottom:
1. Missing/extra sections or wrong copy/state
2. Page shell: `max-width`, gutters, section heights, header height
3. Grid & alignment: column tracks, gaps, flex alignment
4. Typography: font family, real weight, size, line height, tracking, wrap lines
5. Media: dimensions, aspect ratio, crop/object-position, radius
6. Spacing rhythm inside and between components
7. Surfaces & optical materials: colors, gradients, hairline borders, shadows, glass/metal/shader zone alignment
8. Icons, dividers, motion, and interactions

Complete **2–4 passes** for full websites (max **3 passes** for isolated components). Stop if progress plateaus and report remaining deltas honestly.

## 4. Honest Verdicts (Issue Exactly One)
- **READY** — Visual, symbolic CSS, optical zone diagnostics, responsive, motion/widget parity, accessibility, and build checks all pass.
- **READY WITH SUBSTITUTIONS** — All checks pass with documented authorized substitutions (e.g. metric-matched open font, stubbed dynamic feed, approximated 3D asset).
- **NOT READY** — Material visual/optical mismatch, broken widget/motion, console error, overflow, or failing build check remains.
- **UNVERIFIED** — Build exists, but browser snapshot/comparison could not execute.

Never place reference screenshots behind the page, never hack `overflow: hidden` to hide overflow, and never loosen thresholds to fake a passing score.
