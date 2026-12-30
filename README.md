# unmake-web

An agent skill for reverse-engineering live public websites into a working local web app, with exact fonts, locked SVG and image geometry, dynamic scroll animations, and a live compare overlay.

[![skills.sh](https://skills.sh/b/pranavk429/unmake-web)](https://skills.sh/pranavk429/unmake-web)
[![CI](https://github.com/pranavk429/unmake-web/actions/workflows/ci.yml/badge.svg)](https://github.com/pranavk429/unmake-web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-neutral.svg)](LICENSE)

<!-- Drag and drop your launch demo video here when editing on GitHub -->

Give your coding agent a public URL. `unmake-web` inspects the live page in a warm local Chromium session, classifies its architecture (`layout-visual`, `scroll-choreography`, or `shared-stage`), pulls local `.woff2` fonts, SVGs, below-fold lazy images, shaders, and scroll storyboards, scaffolds a Vite + React + TypeScript + Tailwind app (or fits into an existing Next.js or Astro project), and mounts a dev-only Compare pill on top of the build.

Everything runs locally with Node.js and Chromium. No API keys or external services.

Looking to reverse-engineer a single UI component, shader, or screen recording instead of a whole webpage? Check out the sibling skill [unmake-ui](https://github.com/pranavk429/unmake-ui).

## What you can throw at it

It handles regular landing pages and SaaS sites as well as complex dynamic pages where a single top-of-page screenshot breaks down:

- Static and editorial layouts with exact `.woff2` web fonts, phrase wrap targets, and locked image/SVG proportions (`layout-visual`)
- Scroll-driven pages with pinned sticky tracks, Lenis smooth scrolling, GSAP ScrollTrigger timelines, and CSS scroll animations (`scroll-choreography`)
- Persistent full-screen WebGL/WebGPU 3D stages layered behind scrolling chapters and floating HUDs (`shared-stage`)
- Pages with opening intro animations or below-the-fold lazy-loaded images
- Interactive components embedded on the page (hover/active/focus diffs, tabs, dropdowns, modals)

## Install

Follows the [Agent Skills](https://agentskills.io/) format, so it works with Claude Code, Codex, Cursor, Antigravity, OpenCode, Windsurf, and Gemini CLI.

Using the [skills](https://github.com/vercel-labs/skills) CLI:

```bash
npx skills add pranavk429/unmake-web
```

In Claude Code via the plugin marketplace:

```bash
/plugin marketplace add pranavk429/unmake-web
/plugin install unmake-web
```

Or with the GitHub CLI:

```bash
gh skill install pranavk429/unmake-web
```

### Local dependencies

Node.js >= 20.9 is required. Run this once after installing the skill:

```bash
SCRIPTS="$HOME/.agents/skills/unmake-web/scripts"
npm ci --prefix "$SCRIPTS"
npx --prefix "$SCRIPTS" playwright-core install chromium # skip if Chrome or Chromium is already installed
node "$SCRIPTS/doctor.mjs"
```

## How it works

Give your agent a public URL in an empty folder or an existing repo:

```text
$unmake-web Reverse engineer https://example.com
```

```text
$unmake-web Rebuild https://example.com inside my existing Next.js project
```

The workflow runs in four steps:

1. **Capture.** A warm local Chromium daemon waits for the page to settle past intro animations (`~5-10s`), then saves desktop and mobile screenshots, per-section plates, `.woff2` fonts, self-contained SVGs, scroll-discovered lazy images, captured WebGL shaders, a unified scroll timeline, and 5-frame visual scroll storyboards.
2. **Scaffold.** `scaffold.mjs` writes an adaptive architecture brief to `.wre/build-plan.json`, sets up Vite + React + TypeScript + Tailwind (or preserves Next.js/Astro), copies local fonts and assets into `public/`, emits a modal-safe `SmoothScroll.tsx` when inertia scrolling is detected, and mounts a dev-only Compare overlay.
3. **Assemble.** Following the detected mode (`shared-stage` builds the persistent `<StageCanvas />` + master scroll driver first; `layout-visual` and `scroll-choreography` assemble section by section), the agent reads compact `<=80`-line slices from `.wre/` and optionally tunes shader parameters locally with `autotune.mjs`.
4. **Verify and preview.** `verify.mjs` matches the settled frame timing, runs 3 parity gates, scores 6 categories (structure, typography, visual, motion, runtime health, performance), and returns up to 5 prioritised root-cause fixes before handing you the local preview URL with the bottom-right **Compare** pill.

## Caveats

- Public pages only. It doesn't bypass logins, paywalls, CAPTCHAs, or bot challenges.
- Backends, auth flows, APIs, and checkout/payment logic aren't recreated.
- Paid remote web fonts aren't hotlinked; if a font can't be captured locally, it falls back cleanly and tells you.
- Only use it on sites or assets you have permission to inspect. See [SECURITY.md](SECURITY.md).

## Developing locally

```bash
git clone https://github.com/pranavk429/unmake-web.git
cd unmake-web
npm run setup
npm run doctor
npm test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

## License

MIT
