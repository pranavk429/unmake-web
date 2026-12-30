# Security Policy

## Reporting a Vulnerability

Please report security issues privately through [GitHub Security Advisories](https://github.com/pranavk429/unmake-web/security/advisories/new). Do not open a public issue for an undisclosed vulnerability. Include the affected version, impact, and a minimal reproduction.

## Trust Boundary

`unmake-web` runs locally and treats every external website, DOM tree, stylesheet, shader source, font, and media file as **untrusted input**. Site capture loads target pages in a local headless Chromium instance where page JavaScript executes normally. Only inspect public pages or sites you own or are authorized to analyze.

## Local-Only Execution

- Captures (`.wre/`), vendored fonts/assets, and verification outputs stay local. Nothing is uploaded and no external API keys are used.
- `DevCompareOverlay.tsx` is dev-only and renders nothing in production builds (`import.meta.env.PROD`).
- Rebuilt apps are verified to make zero external hotlink requests.

## Responsible Use

`unmake-web` does not bypass authentication, paywalls, CAPTCHAs, DRM, or access controls, and does not manage credentials or session cookies. Respect applicable terms of service and copyright when inspecting third-party sites.
