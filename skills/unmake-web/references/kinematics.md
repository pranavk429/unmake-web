# Kinematics, Scroll-Scrub & Interactive Widgets

Motion is a transfer function (`input -> curve -> property delta`), never a generic fade-in slapped onto every section. Ground every animation in `inspect.mjs motion` and `.wre/motion/reference/report.json`.

## 1. Choose the Cheapest Tool That Preserves Feel
| Observed Behavior | Best Clean-Room Tool |
|---|---|
| Hover / press / focus micro-interactions | Named CSS transitions (`transform`, `opacity`, `background-color`, `border-color`) — never `transition: all` |
| Load entrances & infinite loops (marquees, pulses) | CSS `@keyframes` (`animation-fill-mode: both`); pause marquees on hover/focus |
| Discrete scroll reveals | One shared `IntersectionObserver` toggling a data attribute/class (content stays visible without JS) |
| Continuous scroll-scrubbed parallax / pinned timelines | CSS `animation-timeline: view()` / `scroll()` with fallback, OR `requestAnimationFrame` reading `scrollY` progress `[0..1]`, OR GSAP ScrollTrigger if choreography is complex |
| Pointer-follow tilt, magnetic pull, spotlight borders | `pointermove` updating CSS custom properties (`--mx`, `--my`) or damped `rAF` lerp (`cur += (target - cur) * k`) |
| Interruptible spring physics / FLIP shared-element pills | Pure spring integrator (`stiffness`, `damping`, `mass`, clamped `dt <= 1/30`, 2+ substeps) or `motion` |

## 2. Reproducing Scroll-Scrub Curves
When `probe.mjs` populates `scrollScrub[]`, each entry maps `scrollY -> { transform, opacity, clipPath }`:
1. Identify the active scroll range `[startY, endY]` and normalize `p = clamp((scrollY - startY) / (endY - startY), 0, 1)`.
2. Interpolate the measured start/end transforms cleanly with `will-change: transform` only on active elements.
3. Ensure resting state at `scrollY = 0` matches the static reference screenshot.

## 3. Reproducing Pointer-Reactive Components
When `probe.mjs` flags `pointerSweep[]` (`transformVaries`, `cssVarsVary`, or `canvasReacts`):
1. Read the matching CDP handler slice in `.wre/forensics/handlers/` to get the exact tilt angle (`deg`), perspective (`px`), magnetic radius, or damping factor.
2. Reset cleanly on `pointerleave` with a smooth spring or ease-out return.
3. Gate pointer-hover effects to fine pointers so touchscreens don't get stuck in tilted states.

## 4. Working Widgets (ARIA & Non-ARIA)
Never ship a dead screenshot of tabs, accordions, pricing switches, or carousels:
- Extract all hidden tab/accordion copy from `.wre/reference/copy.md` and `probe.mjs` contact sheets (`tabs-N.png`).
- Rebuild even non-ARIA reference widgets using proper native/accessible semantics (`role="tablist"`, `<button aria-expanded>`, `<dialog>`, scroll-snap + prev/next buttons) and full keyboard navigation (Arrow keys, Enter/Space, Escape).
- Reserve container height across tab states so switching tabs never causes layout jump.

## 5. Reduced Motion & Interruptibility
- Under `@media (prefers-reduced-motion: reduce)`: keep content 100% visible, stop infinite loops/parallax, and replace large translations with subtle fades or instant state swaps.
- Verify with `probe.mjs <url> --reduced-motion` and `probe.mjs <url> --against .wre/motion/reference/report.json`.
