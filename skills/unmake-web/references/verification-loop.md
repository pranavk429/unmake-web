# Dual Verification Loop & Readiness Verdicts

A build that compiles proves nothing. Every clone or extracted component must converge through **both** symbolic style diffing and visual comparison.

## 1. Run One Convergence Pass
```bash
node "$SCRIPTS/snapshot.mjs" http://localhost:3000
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport desktop
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport mobile
node "$SCRIPTS/inspect.mjs" diff desktop
node "$SCRIPTS/inspect.mjs" diff mobile
```

## 2. How to Read the Dual Report (Works With or Without Strong Vision)
1. **Start with `sectionDiffs` (Section-Aligned + Symbolic CSS Deltas):**
   - Unlike naive full-page pixel diffing, `alignedMismatchPercent` aligns each section to its own `y` origin. A `+24px` height bug in Section 1 will NOT hide whether Sections 2–6 are actually accurate.
   - Fix every concrete CSS delta listed under `styleIssues` first (`height`, `padding`, `fontSize`, `lineHeight`, `letterSpacing`, `fontWeight`, `gap`, `color`, `bg`, `borderRadius`, `boxShadow`, `aspectRatio`, `lineWrap`).
   - Check `hotspotElement` to see which exact DOM node contains the worst pixel-diff cluster.
2. **Inspect Visual Evidence (When Vision Is Available):**
   - Open `.wre/compare/<vp>/overview.png` for global rhythm and height balance.
   - Open `tile-NN.png` (side-by-side) and `tile-NN-diff.png` (red heatmap) for the first diverging tile and worst tiles.
   - Use `--crop x,y,w,h` for 1:1 resolution inspection of typography, icons, borders, and shadows.
3. **Check `snapshot.json` Health:**
   - `horizontalOverflowPx` must be `0`.
   - `consoleErrors` and `failedRequests` must be empty.
   - `externalRequests` must be empty (zero hotlinking).

## 3. Root-Cause Fix Order
Always fix causes top-to-bottom — earlier issues cause later ones:
1. Missing/extra sections or wrong copy/state
2. Page shell: `max-width`, gutters, section heights, header height
3. Grid & alignment: column tracks, gaps, flex alignment
4. Typography: font family, real weight, size, line height, tracking, wrap lines
5. Media: dimensions, aspect ratio, crop/object-position, radius
6. Spacing rhythm inside and between components
7. Surfaces: colors, gradients, hairline borders, multi-layer shadows, blur/grain
8. Icons, dividers, optical tweaks, and finally motion/interactions

## 4. Stopping Criteria & Honest Verdicts
Complete **at least 2 full compare-and-fix passes** per viewport. Stop when:
- Section count and order match.
- `heightDeltaPx` is within ~1% of reference height.
- Every section's `styleIssues` are cleared (or documented substitutions) and no glanceable visual discrepancy remains.
- Stop after 6 passes without meaningful progress and report remaining deltas honestly.

Issue **exactly one verdict**:
- **READY** — Visual, symbolic, responsive, motion/widget parity, accessibility, and build checks all pass.
- **READY WITH SUBSTITUTIONS** — All checks pass, with documented authorized substitutions (e.g. commercial font replaced with metric-matched open font, dynamic feed stubbed).
- **NOT READY** — Material visual mismatch, broken widget/motion, console error, overflow, or failing build check remains.
- **UNVERIFIED** — Build exists, but browser snapshot/comparison could not run.

Never place reference screenshots behind the page, never hack `overflow: hidden` to conceal broken layout, and never alter diff thresholds to manufacture a lower percentage.
