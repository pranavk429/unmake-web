# Optical Materials & Shader Archetypes Reference (v2.0)

Use this guide whenever `inspect.mjs components`, `inspect.mjs ir`, or `inspect.mjs svg-filters` detects optical surfaces (Liquid Glass, Liquid Metal/Chrome/Foil, Fluid Sim, Aurora Mesh, or 3D Holo Cards) inside a website or isolated component.

## 1. Never Fake Optical Materials
- **Liquid Glass is NOT `backdrop-filter: blur()`.** Real liquid glass bends background pixels nonlinearly along a curved squircle bevel, splits R/G/B channels (chromatic dispersion), and catches sharp Fresnel rim specular highlights.
  - **WebGL2 path (`renderMode: "webgl2"`):** `sdSquircleBox` SDF + gradient normals (`gradGlass`) + Snell-like `refractDir` with RGB dispersion (`1 - uDispersion`, `1`, `1 + uDispersion`) + Fresnel rim + dual specular lights + optional `smin` metaball droplet fusion.
  - **DOM-overlay path (`renderMode: "svg-displacement"`):** Inline SVG `<filter>` with procedurally generated RGBA normal-map `<feImage>` + `<feDisplacementMap scale="...">` + `<feColorMatrix type="saturate">` applied via `backdrop-filter: url(#...)`.
- **Liquid Metal / Chrome / Foil is NOT a flat CSS gradient.** Real liquid metal derives surface normals from a smooth dome + domain-warped FBM heightfield + damped pointer ripples, reflects high-contrast studio light bands with a dark horizon trough (`darkHorizon`), and optionally modulates thin-film interference (`cos(phase + vec3(0, 2.094, 4.188))`) for holographic chrome (`iridescence > 0`).

## 2. Built-In Component IR Archetypes (`emit.mjs` & `autotune.mjs`)

| Archetype | Use When | Key Tunable IR Fields (`optics` / `geometry`) |
|---|---|---|
| `liquid-glass` | Curved glass lens, squircle bevel refraction, chromatic dispersion, metaball pills, or SVG `feDisplacementMap` refraction | `refraction`, `dispersion`, `bevelWidth`, `bevelExponent`, `radius`, `squircleN`, `fresnelPower`, `rimIntensity`, `svgDisplacementScale`, `renderMode` |
| `liquid-metal` | Chrome, mercury, brushed metal, holographic liquid foil with dark studio horizon bands & fluid FBM ripples | `metalness`, `iridescence`, `rippleScale`, `speed`, `darkHorizon`, `keyAngle`, `keySharpness`, `contrast`, `tint` |
| `fluid-sim` | Interactive dye advection, curl-noise fluid ribbons, pointer velocity splats (Stripe/Lusion/Raycast hero backdrops) | `speed`, `curl`, `viscosity`, `rippleScale`, `bloom`, `palette[4]` |
| `aurora-mesh` | Volumetric mesh gradients, glowing aurora cards, noisy ambient shader backdrops | `speed`, `bloom`, `grain`, `palette[4]`, `radius`, `squircleN` |
| `holo-card-3d` | Perspective-tilting holographic trading/hero cards with diffraction sheen & micro-glitter | `tiltDegrees`, `iridescence`, `glitter`, `rimIntensity`, `palette[4]` |
| `custom-shader` | Bespoke captured site GLSL/WGSL shader (`passes[0].kind = "captured-glsl"`) | Emits captured `.clean.glsl` directly (auto-upgraded to GLSL ES 3.00); use `autotune.mjs --serve/--url --tune` if uniform floats need tuning |

## 3. Multi-Target Single-Source Transpilation
`emit.mjs` compiles any `.wre/components/<slug>.ir.json` into:
- **Web (Chromium pixel-verified):** `react` (`.tsx`, supports `--use-client` for Next.js App Router + responsive `width: '100%'` for full-site sections), `html` (`.mjs`), `framer` (`.tsx` + `addPropertyControls`), `vue` (`.vue`), `svelte` (`.svelte`)
- **Mobile (shader math transpiled from verified WebGL preview):** `swiftui` (`.metal` + `View.swift`), `rn-skia` (SkSL `.tsx`), `flutter` (`shaders/*.frag` + `.dart`)
- Every web/standalone emit also writes a deterministic `preview.html` pre-wired with `[data-uui-target]` and `window.renderAt(t, params)`.
