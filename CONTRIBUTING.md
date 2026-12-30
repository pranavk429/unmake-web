# Contributing

Thanks for helping improve `unmake-web`.

## Prerequisites

- Node.js >= 20.9.0
- Local Chromium (Playwright Chromium, Google Chrome, Edge, or Brave)

## Local Setup & Tests

```bash
npm run setup           # installs script dependencies
npm run doctor          # verifies Node.js, packages, and Chromium
npm run validate:skill  # checks SKILL.md frontmatter and <=200-line budget
npm test                # runs skill validation and all test suites
```

Individual test suites:

```bash
npm run test:core       # core libraries, perceptual metrics, geometry DOM helpers
npm run test:capture    # single-pass site capture, scroll choreography, WebGL hooks
npm run test:pipeline   # scaffold, verify, and inspect end-to-end flow
```

## Guidelines

- Keep `skills/unmake-web/SKILL.md` under 200 lines and its YAML `description` under 1,024 characters. Put detailed domain craft notes in `skills/unmake-web/references/`.
- Keep `inspect.mjs` output compact (<=80 lines per command) so agents never flood their context window.
- Keep everything runnable locally with Node.js and Chromium without third-party API keys.
- Add or update tests in `skills/unmake-web/scripts/test/` for any script change.
- Never commit `.wre/`, machine-local paths, or unauthorized third-party captures.
- Report security issues privately via [SECURITY.md](SECURITY.md).
