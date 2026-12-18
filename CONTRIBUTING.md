# Contributing to `unmake-web`

Thanks for helping make `unmake-web` the sharpest open-source web & component reverse-engineering toolkit.

## Principles
1. **Zero external API lock-in.** Every core capability must work locally with Node.js + Chromium.
2. **Vision-optional by default.** Any new visual signal should also emit structured, symbolic data so text-first and weak-vision coding models benefit equally.
3. **Anti-context-rot.** Scripts write full artifacts to `.wre/` and print concise summaries; large data is queried on demand via `inspect.mjs`.
4. **Verify with real Chromium tests.** Every change to `skills/unmake-web/scripts/` must pass `npm test`.

## Local Development
```bash
npm run setup
npm run doctor
npm test
```

## Pull Requests
- Keep `SKILL.md` under 200 lines; put specialized domain knowledge in `references/`.
- Add or update fixture coverage in `skills/unmake-web/scripts/test/` for new forensics, probe, or comparator capabilities.
