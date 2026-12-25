# WebGL, WebGPU, Shaders, Render-Pass DAG & Physics Forensics (v2.0)

Load this guide whenever `capture.mjs` flags `hasWebGL=true`, `canvases > 0`, `opticalComponents > 0`, or complex physics/drag components.

## 1. Extract White-Box Render Graph, De-bloated Shaders & Uniform Causality
`forensics.mjs` hooks `WebGLRenderingContext`, `WebGL2RenderingContext`, and `GPUDevice` before page scripts run:
- Run `node "$SCRIPTS/inspect.mjs" graph` to inspect the **2-frame Render-Pass DAG** (draw calls, program IDs, FBO ping-pong attachments, bound texture units), **Uniform Causality Table** (`clock` with exact rate/s, `scroll_reactive`, `pointer_reactive`, `pointer_velocity`, `hover_reactive`, `press_reactive`, `resolution`, `const`), WebGPU WGSL shaders, and captured small static textures (`<=512px`).
- Run `node "$SCRIPTS/inspect.mjs" shaders` to inspect **de-bloated `.clean.glsl`** files (Three.js dead `#ifdef` uber-shader chunks already stripped!) with live sampled uniform values and optical feature flags (`hasSdf`, `hasRefraction`, `hasFresnel`, `hasNoise`, `hasIridescence`, `hasFluid`, `hasAurora`, `hasRaymarch`).

## 2. Compile Instead of Hand-Writing Boilerplate
`forensics.mjs` automatically enriches `.wre/components/<slug>.ir.json` with the captured Render-Pass DAG, de-bloated shader paths, and uniform causality:
1. Run `node "$SCRIPTS/inspect.mjs" ir` to verify the archetype (`liquid-glass`, `liquid-metal`, `fluid-sim`, `aurora-mesh`, `holo-card-3d`, `custom-shader`) and pass wiring.
2. Run `node "$SCRIPTS/autotune.mjs"` to inverse-solve optical floats directly on the local Chromium WebGL2 GPU (~1–3s/component, 0 LLM tokens).
3. Run `node "$SCRIPTS/emit.mjs" --all --target react --use-client --out ./src/components/unmade` to emit clean, responsive WebGL2/SVG components (automatically upgrades captured GLSL 1.00 fragment shaders to GLSL ES 3.00, wires `uPointer`/`uMouse`/`uScroll`, `ResizeObserver`, DPR clamp `<= 2`, `IntersectionObserver` pause, and `prefers-reduced-motion`).
4. For custom raymarchers or bespoke multi-pass shaders, expose tunable floats in `window.renderAt(t, params)` and run:
   ```bash
   node "$SCRIPTS/autotune.mjs" --url http://localhost:3000 --selector "#shader-canvas" \
     --ref-image .wre/reference/components/<slug>.png --tune scale:0.6:1.4,exposure:0.6:1.6
   ```

## 3. Common Production Graphics Tricks to Check
| Technique | How to Spot It | Clean-Room Implementation |
|---|---|---|
| **Sub-frustum 3D cropping** | Canvas `cssW < innerWidth * 0.7` moving via CSS `transform`; bundle uses `camera.setViewOffset` | Render small high-DPR WebGL canvas over full-stage virtual projection synced with an invisible DOM hitbox |
| **Multi-pass FBO ping-pong** | `inspect.mjs graph` shows `FBO#1 -> FBO#2 -> screen` | Mirror the exact FBO chain (`RGBA16F` / `HALF_FLOAT` when needed) cleanly in a small ESM renderer module |
| **Scroll-driven shaders** | `inspect.mjs graph` flags a uniform as `scroll_reactive` | Feed normalized scroll progress `[0..1]` from `scroll` / `IntersectionObserver` into the shader uniform |
| **Channel-packed PBR maps** | `forensics.mjs` flags `channelPackedTextures` where R/G/B means/stds diverge | Map R/G/B independently (`roughnessMap` G, `metalnessMap` B, `bumpMap` luminance) — never flatten to grayscale |
| **Procedural SVG filters** | `inspect.mjs svg-filters` shows `feDisplacementMap`, `feTurbulence`, or `feColorMatrix` | Preserve exact filter primitive chain and scales; generate normal maps procedurally for Liquid Glass DOM refraction |

## 4. Physics, Drag & Lifecycle Hygiene
- Read CDP handler slices in `.wre/forensics/handlers/` (`pointerdown`, `pointermove`, `wheel`) for exact spring `stiffness`, `damping`, `substeps`, and drag thresholds.
- Always clamp frame delta (`const dt = Math.min(rawDt, 1 / 30)`) and step stiff springs in `>= 2` fixed substeps.
- Put pure math, spring integrators, and procedural geometry in framework-free ESM modules verified with `node --test`.
- Expose `window.renderAt?.(seconds, params)` so `snapshot.mjs --render-at 0` and `autotune.mjs` verify and tune frames deterministically.
- Pause `requestAnimationFrame` loops when off-screen (`IntersectionObserver`) or when `document.hidden` is true, and honor `prefers-reduced-motion`.
