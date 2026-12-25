#!/usr/bin/env node
// Deterministic Build Snapshot + Build Design-IR Extractor for unmake-web v2.0 (by Pranav / @pranavk429).
// Supports --serve <dir> (zero manual http.server!), --render-at <t> (deterministic shader frame freeze!),
// full-page OR --selector component capture, and runtime health auditing.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { launchBrowser } from './lib/browser.mjs';
import { fail, isPrivateHost, parseHttpUrl, resolveViewports, sleep, writeJson } from './lib/common.mjs';
import { captureFullPageBanded } from './lib/image.mjs';
import { serveDirectory } from './lib/static-server.mjs';
import { browserExtractBlueprint } from './lib/style-utils.mjs';

const HELP = `Usage: node snapshot.mjs <local-url> [options]

Captures full-page (or --selector component) screenshots AND computed Design-IR blueprints of your local build,
plus checks console errors, failed/external requests, loaded fonts, and horizontal overflow.

Options:
  --serve <dir>          Built-in ephemeral static server for <dir> (no manual http.server!)
  --entry <file>         Entry HTML file for --serve (default: preview.html)
  --render-at <sec>      Call window.renderAt(sec, params) before screenshotting (freezes animated shaders)
  --params <json>        Optional JSON 2nd argument for window.renderAt(sec, params)
  --out <dir>            Output directory (default: .wre/build)
  --viewports <list>     Comma list of desktop,tablet,mobile (default: desktop,mobile)
  --desktop <WxH>        Desktop viewport (default: 1440x900)
  --tablet <WxH>         Tablet viewport (default: 834x1112)
  --mobile <WxH>         Mobile viewport (default: 390x844)
  --selector <css>       Component Mode: snapshot only this element
  --theme <light|dark>   Emulated color scheme (default: light)
  --wait-for <ms|css>    Extra wait in ms or CSS selector
  --reduced-motion       Emulate prefers-reduced-motion: reduce
  --no-scroll            Skip scroll pass before capture
  -h, --help             Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    serve: { type: 'string' },
    entry: { type: 'string', default: 'preview.html' },
    'render-at': { type: 'string' },
    params: { type: 'string' },
    out: { type: 'string', default: '.wre/build' },
    viewports: { type: 'string', default: 'desktop,mobile' },
    desktop: { type: 'string' },
    tablet: { type: 'string' },
    mobile: { type: 'string' },
    selector: { type: 'string' },
    theme: { type: 'string', default: 'light' },
    'wait-for': { type: 'string' },
    'reduced-motion': { type: 'boolean', default: false },
    'no-scroll': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || (!values.serve && positionals.length === 0)) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const tempServer = values.serve ? await serveDirectory(values.serve, values.entry) : null;
const target = parseHttpUrl(tempServer ? tempServer.url : positionals[0], 'Build URL');
const viewports = resolveViewports(values.viewports, {
  desktop: values.desktop,
  tablet: values.tablet,
  mobile: values.mobile,
});
if (!['light', 'dark'].includes(values.theme)) fail('--theme must be light or dark');

const renderAtTime = values['render-at'] !== undefined ? Number(values['render-at']) : null;
if (renderAtTime !== null && !Number.isFinite(renderAtTime)) fail('--render-at must be a number in seconds');
let renderParams = {};
if (values.params) {
  try {
    renderParams = JSON.parse(values.params);
  } catch (err) {
    fail(`--params must be valid JSON: ${err.message}`);
  }
}

async function scrollThrough(page) {
  await page.evaluate(async () => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const step = Math.max(240, Math.floor(window.innerHeight * 0.75));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await pause(100);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    await pause(250);
  });
}

await mkdir(values.out, { recursive: true });
const browser = await launchBrowser();
const report = {
  url: target.href,
  selector: values.selector ?? null,
  renderAtTime,
  capturedAt: new Date().toISOString(),
  theme: values.theme,
  viewports: [],
};
let failed = false;

try {
  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
      colorScheme: values.theme,
      reducedMotion: values['reduced-motion'] ? 'reduce' : 'no-preference',
    });
    const page = await context.newPage();
    const consoleErrors = [];
    const failedRequests = [];
    const externalRequests = [];

    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    page.on('requestfailed', (req) => {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
    });
    page.on('response', (resp) => {
      if (resp.status() >= 400) failedRequests.push(`${resp.url()} HTTP ${resp.status()}`);
      try {
        const u = new URL(resp.url());
        if (['http:', 'https:'].includes(u.protocol) && !isPrivateHost(u.hostname)) {
          externalRequests.push(resp.url());
        }
      } catch {}
    });

    process.stdout.write(`- ${viewport.name} (${viewport.width}x${viewport.height}) ... `);
    try {
      const resp = await page.goto(target.href, { waitUntil: 'load', timeout: 60000 });
      if (resp && resp.status() >= 400) throw new Error(`HTTP ${resp.status()}`);
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      if (!values['no-scroll'] && !values.selector && !values.serve) await scrollThrough(page);
      if (values['wait-for']) {
        if (/^\d+$/.test(values['wait-for'])) await sleep(Number(values['wait-for']));
        else await page.waitForSelector(values['wait-for'], { state: 'visible', timeout: 20000 });
      }
      await page.evaluate(() => document.fonts.ready).catch(() => {});

      const renderAtUsed = await page.evaluate(
        async ({ t, params }) => {
          if (t === null || typeof window.renderAt !== 'function') return false;
          await window.renderAt(t, params);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return true;
        },
        { t: renderAtTime, params: renderParams },
      );

      const blueprint = await page.evaluate(browserExtractBlueprint, {
        selector: values.selector ?? null,
      });
      await writeJson(join(values.out, `blueprint-${viewport.name}.json`), blueprint);

      const file = `${viewport.name}.png`;
      let width = viewport.width;
      let height = viewport.height;
      if (values.selector) {
        const loc = page.locator(values.selector).first();
        await loc.scrollIntoViewIfNeeded();
        const buf = await loc.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
        await writeFile(join(values.out, file), buf);
        const box = await loc.boundingBox();
        width = Math.round(box?.width || width);
        height = Math.round(box?.height || height);
      } else {
        const shot = await captureFullPageBanded(page, viewport, { animations: 'disabled' });
        await writeFile(join(values.out, file), shot.buffer);
        width = shot.width;
        height = shot.height;
      }

      console.log(`${width}x${height} | overflow=${blueprint.page.horizontalOverflowPx}px | errors=${consoleErrors.length} | external=${externalRequests.length}${renderAtUsed ? ` | renderAt(${renderAtTime}s)` : ''}`);
      report.viewports.push({
        name: viewport.name,
        width: viewport.width,
        height: viewport.height,
        file,
        blueprint: `blueprint-${viewport.name}.json`,
        imageWidth: width,
        imageHeight: height,
        horizontalOverflowPx: blueprint.page.horizontalOverflowPx,
        renderAtUsed,
        loadedFonts: blueprint.fonts.map((f) => `${f.family} ${f.weight} ${f.style}`),
        consoleErrors,
        failedRequests: [...new Set(failedRequests)],
        externalRequests: [...new Set(externalRequests)],
      });
    } catch (error) {
      failed = true;
      console.log(`failed (${error.message.split('\n')[0]})`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  if (tempServer) await tempServer.close();
}

await writeJson(join(values.out, 'snapshot.json'), report);
if (failed) process.exit(1);
console.log(`Build snapshot saved to ${values.out}`);
