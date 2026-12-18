# The 6-Layer Design Craft Grammar

AI clones look like "generic Tailwind" when they copy individual utilities without understanding the craft system holding the page together. Use `inspect.mjs tokens` and `inspect.mjs section <N>` to reproduce all six layers faithfully.

## 1. Spatial Rhythm & Optical Alignment
- **Lock the container rails first:** Match `max-width`, side gutters, and section vertical padding before touching inner cards. A 16px error in container width changes line wraps everywhere.
- **Respect negative space ratios:** Never compress generous whitespace into cramped cards. If the reference uses `padding: 120px 0`, keep `120px`, not `py-12`.
- **Optical vs mathematical alignment:** Play triangles nudge +1–2px right; large display headlines often pull slightly left (`margin-left: -0.04em`); pill badges need slightly more horizontal padding than vertical.

## 2. Typographic Engineering
- **Treat type as geometry:** Match `fontSize`, `lineHeight`, `fontWeight`, and `letterSpacing` simultaneously. Display headings (`>=40px`) almost always tighten tracking (`-0.02em` to `-0.045em`) and leading (`1.0` to `1.15`).
- **Real weights only:** Never allow browser faux-bold. Load the exact weights listed in `blueprint.fonts`.
- **Commercial font substitutions:** Never pirate/hotlink proprietary font files. Choose the closest open equivalent (Google Fonts / Fontsource) and apply `@font-face` metric overrides (`size-adjust`, `ascent-override`, `descent-override`) so line wraps match the reference. Always record the substitution.
- **Numerical stability:** Apply `font-variant-numeric: tabular-nums` to counters, prices, timers, and stat blocks so changing digits never jitter horizontally.

## 3. Surface, Light & Materiality
- **Tinted neutrals:** Notice whether darks lean cool-slate (`#09090b`, `#0b0f19`) or warm-charcoal (`#141210`) and lights lean warm-paper (`#faf9f6`) vs sterile `#ffffff`. Use exact hex/rgba values from `tokens.json`.
- **Light-catching hairline edges:** Premium dark UIs separate surfaces with subtle `1px solid rgba(255,255,255,0.08)` borders plus a top-edge inner highlight (`inset 0 1px 0 rgba(255,255,255,0.10)`), not heavy solid borders.
- **Multi-layer shadows:** Preserve exact multi-stop `box-shadow` stacks (tight contact shadow + soft ambient shadow). Never collapse a 3-layer shadow into Tailwind `shadow-md`.
- **Atmospheric textures:** Watch for inline SVG `<feTurbulence>` grain overlays (`background-blend-mode: multiply` or low-opacity noise pseudo-elements), radial spotlight masks, and `backdrop-filter: blur(...) saturate(...)`.

## 4. Responsive Recomposition (Not Shrunk Desktop)
- Always consult `responsive-diff.json` (`inspect.mjs sections`).
- Match how each section transforms at mobile width: column count (`3 -> 1`), typography scale (`h1 64px -> 36px`), padding reduction, navigation collapse into an accessible mobile drawer, and touch target sizes (`>=44px`).
- Never duplicate desktop and mobile DOM trees unless layout order genuinely requires it. Eliminate every pixel of horizontal overflow (`horizontalOverflowPx === 0`).

## 5. Complete State Coverage
- Every interactive control gets defined `rest`, `:hover` (gated under `@media (hover: hover) and (pointer: fine)`), `:active`, `:focus-visible`, and `disabled` states.
- Never let hover/active states shift sibling layout boxes.

## 6. Fidelity Over Personal Taste
- The reference site is the specification. Do not apply generic "anti-pattern" refactors (e.g., removing emojis the reference intentionally uses, or replacing intentional minimalism with extra cards) when cloning 1:1.
