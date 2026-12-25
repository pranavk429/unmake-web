# Component Architecture & Surgical Component Extraction (v2.0)

Use this guide BOTH when decomposing a full website into reusable React/Vue/Svelte components AND when extracting a single component via `--selector "<css>"`.

## 1. Two-Track Component Architecture on Full Websites
Run `node "$SCRIPTS/inspect.mjs" components` after `capture.mjs` (and `forensics.mjs` if canvases/optical surfaces exist). Every detected component falls into one of two clear tracks:

1. **Optical / Shader / 3D / SVG-Displacement Components (`pipeline: ir-autotune-emit`)**
   - Stored as typed IR files in `.wre/components/<slug>.ir.json` with tight reference crops in `.wre/reference/components/<slug>.png`.
   - Workflow: `node "$SCRIPTS/autotune.mjs"` -> `node "$SCRIPTS/emit.mjs" --all --target react --use-client --out ./src/components/unmade` -> mount into page sections and customize only semantic children/slots.
2. **Repeated UI & Interactive Widget Components (`pipeline: react-token-component`)**
   - Automatically clustered from repeating DOM skeletons (`FeatureCard x3`, `PricingCard x4`, `TabButton x3`, `AccordionItem x4`) with `inferredProps` (`title`, `description`, `image`, `icon`, `href`, `actionLabel`) and React/Vue component names when exposed.
   - Build ONE clean props-driven component per pattern using exact measured styles from `inspect.mjs section <N>` and `inspect.mjs tokens` — never copy-paste 4 hardcoded cards inline!

## 2. Surgical Single-Component Extraction Mode
```bash
node "$SCRIPTS/capture.mjs" "<url>" --selector "<css-selector>" --viewports desktop
node "$SCRIPTS/forensics.mjs" "<url>" --selector "<css-selector>"
node "$SCRIPTS/probe.mjs" "<url>" --selector "<css-selector>" --out .wre/motion/reference
node "$SCRIPTS/inspect.mjs" ir
node "$SCRIPTS/autotune.mjs"
node "$SCRIPTS/emit.mjs" --all --target react --out ./output
```
Supported `--target` formats in `emit.mjs`: `react | html | framer | vue | svelte | swiftui | rn-skia | flutter`.

## 3. Clean-Room Portability Contract
- **Props over hardcoding:** Expose content, items/tabs, optical floats (`refraction`, `dispersion`, `iridescence`, `speed`, `tint`), and sizing as clean typed props with defaults matching the reference.
- **Scoped & concise (`<=450` lines per component):** No global `body` resets in extracted components; keep shader/physics math in clean helpers.
- **Zero external hotlinks:** Copy required local SVGs/textures into the component folder.
- **Accessibility & Reduced Motion:** Preserve hover, press, pointer-sweep, drag, keyboard navigation, and `prefers-reduced-motion: reduce`.

## 4. Fast Verification Without Throwaway Servers
Verify any emitted component's `preview.html` directly using `snapshot.mjs --serve` (no manual `http.server` needed!):
```bash
node "$SCRIPTS/snapshot.mjs" --serve ./output --selector "[data-uui-target]" --viewports desktop --render-at 0
node "$SCRIPTS/compare.mjs" .wre/reference .wre/build --viewport desktop
node "$SCRIPTS/inspect.mjs" diff desktop
```
Check both symbolic CSS deltas AND semantic optical zone diagnostics (`MAE`, `silhouetteIoU`, `rimMae`, `contrastDelta`, `chromaRimDelta`, ranked `fix:` items). Cap at 3 verify-and-fix passes per component.
