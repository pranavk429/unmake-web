# WebGL, Shaders, Canvas2D & Physics Forensics

Load this guide whenever `capture.mjs` flags `hasWebGL=true`, `canvases > 0`, or complex physics/drag components.

## 1. Read Captured Shaders Before Writing a Line of Code
`forensics.mjs` hooks `WebGLRenderingContext` / `WebGL2RenderingContext` before page load and dumps every compiled shader to `.wre/forensics/shaders/`.
- Run `node "$SCRIPTS/inspect.mjs" shaders` to inspect shader files, uniform names (`uTime`, `uMouse`, `uResolution`, etc.), clear colors, and canvas DPR ratios.
- Read the exact `.vert.glsl` / `.frag.glsl` files and rebuild the pipeline cleanly (raw WebGL2 or Three.js depending on scene complexity).

## 2. Common Production Graphics Tricks to Check
| Technique | How to Spot It | Clean-Room Implementation |
|---|---|---|
| **Sub-frustum 3D cropping** | Canvas `cssW < innerWidth * 0.7` moving via CSS `transform`; bundle uses `camera.setViewOffset` | Render small high-DPR WebGL canvas over full-stage virtual projection synced with an invisible DOM hitbox |
| **Multi-canvas stacking** | 2–4 overlaid `<canvas>` elements (`z-index` stack) | Separate static/cached layers from dirty-rect foreground and active FX overlay so 60fps holds effortlessly |
| **Channel-packed PBR maps** | `forensics.mjs` flags `channelPackedTextures` where R/G/B means/stds diverge | Map R/G/B independently (`roughnessMap` G, `metalnessMap` B, `bumpMap` luminance) — never flatten to grayscale |
| **Exact artwork luminance** | Flat-face rendered RGB looks washed out vs reference | Check `THREE.NoToneMapping`, `SRGBColorSpace`, procedural `PMREMGenerator.fromScene(...)` IBL rig, and contact shadow plane |
| **Procedural SVG noise** | `hasInlineSvgNoise: true` or `<feTurbulence>` filter | Inline the SVG filter cleanly with matching `baseFrequency`, `numOctaves`, and `background-blend-mode` |

## 3. Physics, Drag & High-Frequency Loops
- Read the CDP event-listener slices in `.wre/forensics/handlers/` (`pointerdown`, `pointermove`, `wheel`) for exact spring `stiffness`, `damping`, `substeps`, drag thresholds, and touch pointer offsets (`pointerType === 'touch'`).
- **Always clamp frame delta:** `const dt = Math.min(rawDt, 1 / 30)` and step stiff springs in `>= 2` fixed substeps so tab switches never explode the simulation.
- **Architecture:** Put pure math, spring integrators, spatial hashes, and procedural geometry builders in framework-free ESM modules and verify them with `node --test`.
- **Deterministic verification hook:** Expose a clean `window.renderAt?.(seconds, state)` helper in dev/test builds when debugging animated canvases so `snapshot.mjs` / `compare.mjs` can compare exact frames deterministically.
- **Battery & lifecycle hygiene:** Pause `requestAnimationFrame` loops when off-screen (`IntersectionObserver`) or when `document.hidden` is true, and honor `prefers-reduced-motion`.
