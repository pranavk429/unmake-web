# unmake-web

An agent skill for reverse-engineering live public websites into a working local web app, with exact fonts, locked SVG and image geometry, dynamic scroll animations, and a live compare overlay.

[![skills.sh](https://skills.sh/b/pranavk429/unmake-web)](https://skills.sh/pranavk429/unmake-web)
[![CI](https://github.com/pranavk429/unmake-web/actions/workflows/ci.yml/badge.svg)](https://github.com/pranavk429/unmake-web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-neutral.svg)](LICENSE)

<!-- Drag and drop your launch demo video here when editing on GitHub -->

Give your coding agent a public URL. `unmake-web` inspects the live page in a warm local Chromium session, pulls local `.woff2` fonts, SVGs, images, shaders, and scroll storyboards, scaffolds a Vite + React + TypeScript + Tailwind app (or fits into an existing Next.js or Astro project), and drops in a dev-only Compare pill so you can check your build directly on top of the original.

Everything runs locally with Node.js and Chromium. No API keys or external services.

Looking to reverse-engineer a single UI component, shader, or screen recording instead of a whole webpage? Check out the sibling skill [unmake-ui](https://github.com/pranavk429/unmake-ui).

## What you can throw at it

It works on regular landing pages and SaaS sites, and it's built to hold up on the dynamic sites where a single top-of-page screenshot falls apart:

- Scroll-driven pages with pinned sticky tracks, Lenis smooth scrolling, GSAP ScrollTrigger timelines, and CSS scroll animations
- Multi-section layouts with exact `.woff2` web fonts, custom editorial typography, and locked image/SVG proportions
- Interactive components embedded on the page (hover/active/focus diffs, tabs, dropdowns, modals, magnetic effects)
- WebGL and WebGPU shader sections with captured GLSL and uniform causality
- Ultra-tall single-page apps with fixed overlays, 3D canvases, and lazy-loaded media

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

The workflow runs in four quick steps:

1. **Capture.** A warm local Chromium daemon scans the site in one pass (`~5-10s`), saving desktop and mobile screenshots, per-section plates, `.woff2` fonts, self-contained SVGs, computed DOM geometry, captured WebGL shaders, and 5-frame visual scroll storyboards for dynamic sections.
2. **Scaffold.** `scaffold.mjs` sets up Vite + React + TypeScript + Tailwind (or preserves Next.js/Astro), copies local fonts and assets into `public/`, adds smooth scrolling when detected, and mounts a dev-only Compare overlay.
3. **Build section by section.** The agent reads compact slices from `.wre/` and builds each section in order against its reference plate and scroll storyboard, using optional local GPU autotuning (`autotune.mjs`) for custom shader sections.
4. **Verify and preview.** `verify.mjs` checks visual match, media/SVG sizing, font line wraps, scroll progression, console errors, and runtime FPS, then hands you a local preview URL with a bottom-right **Compare** pill for live 50% onion-skin and split-wipe overlay against the reference.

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
