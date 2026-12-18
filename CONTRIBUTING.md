# Contributing

## Setup

```bash
npm run setup
npm run doctor
npm test
```

## Guidelines

- Keep everything runnable locally with Node.js and Chromium without requiring third-party API keys.
- Keep `skills/unmake-web/SKILL.md` concise; put detailed domain instructions in `skills/unmake-web/references/`.
- Keep script output compact on stdout and write full data to `.wre/`.
- Add or update coverage in `skills/unmake-web/scripts/test/` for any changes to the scripts, and make sure `npm test` passes before opening a PR.
