# unmake-web

An Agent Skill for recreating live public websites and standalone UI components as clean, verified code.

It inspects a running page locally with Playwright and Chrome DevTools Protocol, extracts its computed layout, styles, assets, animations, event listeners, and WebGL shaders, and verifies the rebuilt output against the original using both pixel diffs and computed-style diffs.

## Install

```bash
npx skills add pranavk429/unmake-web
```

Or install manually:

```bash
git clone https://github.com/pranavk429/unmake-web.git
cd unmake-web
npm run setup
npm run doctor
```

Then copy `skills/unmake-web` into your agent's skills directory (`~/.agents/skills/`, `~/.claude/skills/`, `~/.config/opencode/skills/`, `~/.codex/skills/`, or `~/.cursor/skills/`).

## Try it

Open your coding agent in an empty folder or an existing project:

```text
Reverse engineer https://example.com in Next.js
```

To extract a single component instead of a full page:

```text
Extract the pricing section from https://example.com as a standalone React component
```

## Requirements

- Node.js 20 or newer.
- A local Chromium-based browser (Playwright Chromium, Google Chrome, Edge, Brave, or Arc). If none is installed: `npx playwright-core install chromium`.
- No external API keys are required.

## Scripts

All scripts live in [`skills/unmake-web/scripts/`](skills/unmake-web/scripts) and print `--help`.

- `doctor.mjs` checks Node.js, dependencies, and Chromium availability.
- `capture.mjs` captures desktop and mobile full-page screenshots, 900px tiles, computed layout and style blueprints, clustered tokens, responsive diffs, copy, images, and inline SVGs. Pass `--selector "<css>"` to isolate one component.
- `forensics.mjs` hooks WebGL shader compilation (`shaderSource`, uniforms, clear colors), slices attached DOM event handlers via CDP `DOMDebugger.getEventListeners`, and checks image textures for channel-packed PBR maps.
- `probe.mjs` records load animations, loops, scroll-triggered and scroll-scrubbed transforms, sticky headers, hover/press changes, pointer-reactive elements, and interactive widgets (tabs, accordions, carousels). Run with `--against <report.json>` to compare a build against the reference.
- `snapshot.mjs` screenshots the local build, extracts its computed blueprint, and checks console errors, failed or external requests, loaded fonts, and horizontal overflow.
- `compare.mjs` generates side-by-side tiles, pixel-difference heatmaps, section-aligned mismatch percentages, and a computed-style diff report per section.
- `inspect.mjs` queries `.wre/` in small sections (`summary`, `tokens`, `sections`, `section <N>`, `component <query>`, `motion`, `shaders`, `diff`).

## Working files

During a run, artifacts are written to `.wre/` in the project root:

```text
.wre/
├── reference/   screenshots, tiles, blueprint-*.json, tokens.json, copy.md, assets/, svgs/
├── forensics/   forensics.json, shaders/*.glsl, handlers/*.js
├── motion/      reference/ and build/ probe reports and contact sheets
├── build/       build screenshots, blueprint-*.json, snapshot.json
└── compare/     side-by-side tiles, diff heatmaps, report.json
```

## Tests

The repository includes an end-to-end test suite against local HTML/CSS/JS/WebGL fixtures:

```bash
npm run setup
npm test
```

## Limits

- Public pages only. Pages behind logins, paywalls, or bot challenges are out of scope.
- Proprietary font files are not copied; the skill substitutes an open equivalent and records the substitution.
- Backends, authentication, and payment flows are not recreated.
- You are responsible for having the right to reuse any brand copy or media you publish.

## License

[MIT](LICENSE) — Pranav ([@pranavk429](https://github.com/pranavk429))
