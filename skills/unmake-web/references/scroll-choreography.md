# Scroll Choreography Reference (`unmake-web v4`)

Use this guide whenever `inspect.mjs scroll` or `build-plan.json` flags a dynamic scroll section (`scroll-story-NN.png`).

## 1. Pinned Sticky Track Pattern (Zero Layout Jump)
Give the outer track the exact measured `rect.height` from `dom/section-NN.tree.json`, and place a `position: sticky; top: 0; height: 100vh` stage inside it. Drive all transforms from a single normalized progress value `p ∈ [0, 1]` updated via `requestAnimationFrame` (never `setState` per scroll pixel!):

```ts
const computeProgress = (track: HTMLElement) => {
  const rect = track.getBoundingClientRect();
  const span = Math.max(1, track.offsetHeight - window.innerHeight);
  return Math.max(0, Math.min(1, -rect.top / span));
};
```

Apply `p` directly to DOM refs (`el.style.transform`, `el.style.borderRadius`, `svgPath.style.strokeDashoffset`) or a WebGL uniform ref (`scrollRef.current = p`) so React never re-renders at 60fps.

## 2. SVG Scroll Drawing (`animatedOnScroll: true`)
When `site.json` marks an SVG as `animatedOnScroll: true`, keep it **inline in JSX** instead of `<img src>` so you can drive `strokeDashoffset = pathLength * (1 - p)` smoothly on scroll.

## 3. WebGL / Canvas Scroll Uniforms (`uScroll`)
When `inspect.mjs shaders` tags a uniform as `scroll`, feed `scrollRef.current` (smoothed lightly with `cur += (target - cur) * 0.14` when `scrub` is enabled) into `gl.uniform1f(loc, cur)` inside the compile-once `requestAnimationFrame` loop, paired with adaptive DPR scaling and `IntersectionObserver` offscreen pause.

## 4. `prefers-reduced-motion: reduce`
When reduced motion is enabled, render each section cleanly at its resting keyframe without dizzying parallax or continuous wheel hijacking.
