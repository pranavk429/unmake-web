<div align="center">

# unmake-web

**Decompile any live website or interactive UI component into verified, clean-room code.**

Zero external API keys. Vision-optional Design IR. Live WebGL/GLSL shader hooks & CDP event-listener slicing. Section-aligned pixel + symbolic CSS diffing.

*Part of the **Unmake** reverse-engineering stack by [Pranav (@pranavk429)](https://github.com/pranavk429).*

[![License: MIT](https://img.shields.io/badge/license-MIT-18181b?style=flat-square)](LICENSE)
[![Agent Skill](https://img.shields.io/badge/skill-unmake--web-2563eb?style=flat-square)](skills/unmake-web/SKILL.md)
[![Runtime](https://img.shields.io/badge/node-%3E%3D20-16a34a?style=flat-square)](skills/unmake-web/scripts/package.json)
[![API Keys](https://img.shields.io/badge/external%20API%20keys-none-0f766e?style=flat-square)](#why-unmake-web)

</div>

---

## Why `unmake-web`

Most AI web-cloning workflows are **screenshot-only**. They send a URL to a paid screenshot API, dump 15 PNG tiles into an LLM, and ask it to eyeball colors, typography, spacing, and animations from pixels.

That breaks in three predictable ways:
1. **Weak-vision & text-first coding models struggle** to guess exact `font-size`, `letter-spacing`, multi-layer `box-shadow`, or `cubic-bezier` curves from PNGs.
2. **Creative, living components collapse into dead pictures** — scroll-scrubbed timelines, 3D-tilt/magnetic pointer cards, non-ARIA custom tabs, Canvas2D physics, and WebGL GLSL shaders cannot be inferred from a static screenshot.
3. **Context rot** — dumping full rendered HTML and multi-megabyte minified JS bundles into the prompt destroys agent focus.

`unmake-web` replaces blind screenshot guessing with a **local Playwright + Chrome DevTools Protocol (CDP) decompiler**:

| Capability | Screenshot-Only Cloners | `unmake-web` |
|---|---|---|
| **Capture backend** | Paid / API-keyed third-party SaaS (paid plan for scroll) | **100% local Playwright + CDP** (free smooth scroll-through, zero API keys) |
| **Weak-vision / Flash / DeepSeek models** | Guesses CSS from PNG tiles | **Vision-Optional Design IR** + **Symbolic CSS Diff** (exact px/color/font deltas in plain text) |
| **Pixel diffing** | Fixed 900px bands (one 20px hero error shifts every band below it) | **Section-Aligned Visual Diff** + full-page heatmaps + hotspot-to-DOM mapping |
| **WebGL / Shaders / Canvas** | Downgraded to static media | **Pre-load WebGL/GLSL shader hook** + uniform/DPR/PBR channel forensics |
| **Complex JS interactions** | Blind or dumps huge bundles | **CDP `DOMDebugger.getEventListeners`** slices only the ~100-line handler function |
| **Interactive probing** | ARIA roles only; instant viewport jumps | **Smooth scroll-scrub curves**, **pointer-sweep 3D-tilt/canvas probe**, **ARIA + non-ARIA widgets** |
| **Surgical component extraction** | Full page only | **First-class `--selector` Component Mode** — extract any single hero, card, or shader cleanly |
| **Context hygiene** | Reads giant HTML/JSON files directly | **Disk-first `.wre/` + `inspect.mjs` CLI** returning compact <=80-line slices on demand |

---

## Architecture

```mermaid
flowchart LR
    U[URL or URL + Selector] --> C[capture.mjs<br/>Local Playwright + CDP]
    C --> IR[.wre/reference/<br/>PNGs + Tiles + Design IR<br/>tokens + responsive-diff]
    U --> F[forensics.mjs<br/>WebGL/GLSL hook +<br/>CDP event-handler slicer]
    U --> P[probe.mjs<br/>Load + Scroll-Scrub +<br/>Pointer-Sweep + Widgets]
    IR & F & P --> Q[inspect.mjs<br/>Compact <=80-line queries]
    Q --> B[Agent builds section-by-section<br/>or portable component]
    B --> S[snapshot.mjs<br/>Build PNGs + Build IR + Health]
    S --> D[compare.mjs<br/>Section-aligned pixel diff +<br/>Symbolic CSS delta report]
    D -->|deltas remain| B
    D -->|converged| M[probe.mjs --against<br/>Motion & widget parity]
    M --> V[Honest Readiness Verdict]
```

---

## Install

Install directly into your coding agent (Claude Code, Codex, Cursor, Gemini CLI, Antigravity, Factory Droid, etc.):

```bash
npx skills add pranavk429/unmake-web
```

<details>
<summary><b>Manual install</b></summary>

```bash
git clone https://github.com/pranavk429/unmake-web.git
cd unmake-web
npm run setup
npm run doctor
```

Copy `skills/unmake-web` into your agent's skills directory (for example `~/.agents/skills/unmake-web`, `~/.claude/skills/unmake-web`, or `~/.codex/skills/unmake-web`).

</details>

### Requirements
- **Node.js 20+**
- Any Chromium-based browser (Playwright cached Chromium, Google Chrome, Edge, Brave, or Arc). If none is installed:
  ```bash
  npx playwright-core install chromium
  ```
- **No API keys required.**

---

## Usage

### 1. Full Website Reverse Engineering
Open your coding agent in an empty folder or target project and prompt:

```text
Use unmake-web to reverse engineer https://example.com in Next.js
```

### 2. Surgical Component / Shader Extraction
Extract a single interactive component (hero shader, 3D tilt card, pricing toggle, bento grid, navbar) to reuse cleanly in your own codebase:

```text
Use unmake-web to extract the interactive pricing section from https://example.com as a standalone React component
```

---

## CLI Toolkit

Every script lives in `skills/unmake-web/scripts/`, prints `--help`, and works standalone from the terminal:

| Script | Purpose | Example |
|---|---|---|
| `doctor.mjs` | Verifies Node >=20, packages, and Chromium discovery | `node doctor.mjs` |
| `capture.mjs` | Local Playwright capture: full-page PNGs, 900px tiles, Design IR (`blueprint-*.json`, `tokens.json`, `responsive-diff.json`), copy, images, inline SVGs | `node capture.mjs https://example.com` |
| `forensics.mjs` | Pre-load WebGL/GLSL shader interceptor, CDP event-listener JS slicer, PBR R/G/B/A texture analyzer | `node forensics.mjs https://example.com` |
| `probe.mjs` | Load filmstrip, smooth scroll-scrub curves, hover/press diffs, pointer-sweep tilt/canvas liveness, ARIA + non-ARIA widgets, `--against` parity | `node probe.mjs https://example.com` |
| `snapshot.mjs` | Captures local build PNGs + build Design IR + checks overflow, console errors, failed & external requests | `node snapshot.mjs http://localhost:3000` |
| `compare.mjs` | Full-page tiled heatmaps + **section-aligned visual diff** + **symbolic computed-style diff** + hotspot-to-DOM mapping | `node compare.mjs .wre/reference .wre/build` |
| `inspect.mjs` | Anti-context-rot query CLI (`summary`, `tokens`, `sections`, `section <N>`, `component <q>`, `motion`, `shaders`, `diff`) | `node inspect.mjs diff desktop` |

### Example Symbolic + Section-Aligned Diff Output

Even a text-only or weak-vision model immediately receives exact root-cause deltas:

```text
Viewport: desktop | Ref 1440x2190 vs Build 1440x2214
Height delta: +24px | Overall mismatch: 38.4% | First diverging tile: 1

Section-aligned diff + symbolic CSS deltas:
  [1] Hero — aligned mismatch 4.82% | heightDelta +24px
      hotspot -> h1.hero-title (612x98 at y=162)
      • section height: build 544px vs ref 520px (+24px)
      • h1 "Build at lightspeed": fontSize: build 44px vs ref 56px (-12px); letterSpacing: build 0px vs ref -1.4px (-1px)
  [2] Interactive Features — aligned mismatch 3.10% | heightDelta 0px
      • .feature-card: boxShadow: build MISSING vs ref "0 20px 50px rgba(0, 0, 0, 0.45)"
  [3] WebGL Shader Canvas — aligned mismatch 0.00% | heightDelta 0px
```

Notice Section 3 reports **`0.00%` aligned mismatch** even though Section 1 shifted the page by `+24px` (where naive full-page band diffing would flag Section 3 as >50% broken).

---

## Self-Test Suite

`unmake-web` ships an end-to-end automated test suite that serves local HTML/CSS/JS/WebGL fixtures and verifies every script (`doctor`, `capture`, `forensics`, `probe`, `snapshot`, `compare`, `inspect`) in a real headless Chromium instance:

```bash
npm run setup
npm test
```

---

## The Unmake Stack

`unmake-web` is the first release in the **Unmake** reverse-engineering stack by [Pranav (@pranavk429)](https://github.com/pranavk429):

- **`unmake-web`** *(this repo)* — Live URL & interactive web component decompiler (DOM, CSSOM, CDP, WebGL/GLSL, kinematics).
- **`unmake-motion`** *(coming next)* — Video/GIF-to-component reverse engineering (frame tracking, curve/physics fitting, deterministic `renderAt(t)` verification).

---

## Scope & Ethics

- **Public pages only.** `unmake-web` will not bypass logins, paywalls, CAPTCHAs, or anti-bot challenges.
- **Clean-room engineering.** Captured HTML, handler slices, and shaders are technical evidence used to author clean, maintainable implementations — never hotlink third-party CDNs or copy proprietary tracking scripts.
- **Commercial fonts & brand assets.** Proprietary font files are never copied without a license; substitute with metric-matched open fonts and document the substitution. Users are responsible for having rights to any brand copy or media they publish.

---

## License

[MIT](LICENSE) © 2026 Pranav ([@pranavk429](https://github.com/pranavk429))
