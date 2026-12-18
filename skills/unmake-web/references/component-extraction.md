# Surgical Component Extraction Mode

Use this guide when the user wants to extract **one specific component, hero, shader, or interactive widget** from a website so they can drop it directly into their own codebase.

## 1. Isolate Cleanly at Capture Time
```bash
node "$SCRIPTS/capture.mjs" "<url>" --selector "<css-selector>"
node "$SCRIPTS/forensics.mjs" "<url>" --selector "<css-selector>"
node "$SCRIPTS/probe.mjs" "<url>" --selector "<css-selector>" --out .wre/motion/reference
```
If the exact selector isn't known yet, run a quick full-page `capture.mjs` (or `--no-assets --no-tiles`) and locate the selector via `inspect.mjs sections` or `inspect.mjs component "<text>"`.

## 2. Clean-Room Portability Contract
A reusable extracted component must feel like it was hand-crafted for a top-tier UI library, not ripped from a messy site:
- **Self-contained directory:**
  ```text
  <component-name>/
  ├── Component.tsx (or .jsx / .js)   # Clean props-driven implementation
  ├── Component.css (or Tailwind)     # Scoped styles + local CSS custom properties (no global body resets!)
  ├── engine.ts / shaders.ts          # Optional pure math/physics/GLSL module (unit-tested with node --test)
  ├── demo.html (or page.tsx)         # Standalone interactive preview matching the reference surface/background
  └── README.md                       # Props API, dependencies, customization tokens, attribution/license note
  ```
- **Props over hardcoding:** Expose content, items/tabs, accent colors, and sizing as clean props with defaults matching the reference so visual parity verification passes out of the box.
- **Zero external dependencies unless essential:** Copy required local SVGs/textures into the component folder; never hotlink the original site's CDN.
- **Interaction & Accessibility:** Preserve hover, press, pointer-sweep, drag, keyboard focus/arrows, mobile touch ergonomics, and `prefers-reduced-motion`.

## 3. Component Parity Verification
Serve the standalone preview (`demo.html` or route) and verify directly against the isolated reference crop:
```bash
node "$SCRIPTS/snapshot.mjs" http://localhost:3000 --selector "<build-selector>"
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport desktop
node "$SCRIPTS/probe.mjs" http://localhost:3000 --selector "<build-selector>" --out .wre/motion/build \
  --against .wre/motion/reference/report.json
```
Confirm zero console/network errors, matching interaction counts, and visual convergence before handing over.
