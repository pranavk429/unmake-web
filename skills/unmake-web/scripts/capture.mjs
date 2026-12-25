#!/usr/bin/env node
// Local Playwright + CDP Full-Site & Component Capture, Design-IR & Component Architecture
// Extractor for unmake-web v2.0 (by Pranav / @pranavk429). Zero API keys.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { launchBrowser } from './lib/browser.mjs';
import {
  fail,
  formatBytes,
  isPrivateHost,
  parseHttpUrl,
  resolveViewports,
  sleep,
  slugify,
  toInt,
  writeJson,
} from './lib/common.mjs';
import { captureFullPageBanded, sliceIntoTiles } from './lib/image.mjs';
import { buildIrFromCandidate } from './lib/ir.mjs';
import {
  browserExtractBlueprint,
  computeResponsiveDiff,
  extractTokensFromBlueprint,
} from './lib/style-utils.mjs';

const HELP = `Usage: node capture.mjs <url> [options]

unmake-web v2.0 local Playwright + CDP capture, Design-IR, Component Catalog & Component IR drafter.
Zero external API keys required.

Options:
  --out <dir>              Output directory (default: .wre/reference)
  --viewports <list>       Comma list of desktop,tablet,mobile (default: desktop,mobile)
  --desktop <WxH>          Desktop viewport (default: 1440x900)
  --tablet <WxH>           Tablet viewport (default: 834x1112)
  --mobile <WxH>           Mobile viewport (default: 390x844)
  --selector <css>         Surgical Component Mode: isolate a single component/section
  --theme <light|dark>     Emulate color scheme
  --wait-for <ms|css>      Extra wait in ms or CSS selector to await (default: 1500)
  --no-scroll              Skip smooth scroll-through (lazy-load hydration)
  --keep-cookie-banner     Do not attempt to dismiss cookie banners
  --no-assets              Skip downloading images and extracting inline SVGs
  --max-assets <n>         Maximum images to download (default: 80)
  --no-tiles               Skip slicing full-page screenshots into 900px tiles
  --allow-private-assets   Allow downloading assets from localhost/private IPs (for local fixtures)
  -h, --help               Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: '.wre/reference' },
    viewports: { type: 'string', default: 'desktop,mobile' },
    desktop: { type: 'string' },
    tablet: { type: 'string' },
    mobile: { type: 'string' },
    selector: { type: 'string' },
    theme: { type: 'string' },
    'wait-for': { type: 'string', default: '1500' },
    'no-scroll': { type: 'boolean', default: false },
    'keep-cookie-banner': { type: 'boolean', default: false },
    'no-assets': { type: 'boolean', default: false },
    'max-assets': { type: 'string', default: '80' },
    'no-tiles': { type: 'boolean', default: false },
    'allow-private-assets': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const target = parseHttpUrl(positionals[0], 'Target URL');
const viewports = resolveViewports(values.viewports, {
  desktop: values.desktop,
  tablet: values.tablet,
  mobile: values.mobile,
});
if (values.theme && !['light', 'dark'].includes(values.theme)) {
  fail('--theme must be light or dark');
}
const maxAssets = toInt(values['max-assets'], '--max-assets', 0, 400);
const outDir = values.out;
const wreRoot = basename(outDir) === 'reference' ? dirname(outDir) : outDir;
const MAX_ASSET_BYTES = 15 * 1024 * 1024;
const allowPrivate = values['allow-private-assets'] || isPrivateHost(target.hostname);

async function dismissCookies(page) {
  await page
    .evaluate(() => {
      const patterns = /^(accept( all)?|agree|allow( all)?|got it|i understand|ok|dismiss|reject all)$/i;
      const buttons = [...document.querySelectorAll('button, [role="button"], a')];
      for (const btn of buttons) {
        const text = (btn.innerText || btn.textContent || '').trim();
        if (!patterns.test(text)) continue;
        const container = btn.closest('[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [aria-label*="cookie" i], [role="dialog"]');
        if (container) {
          btn.click();
          return true;
        }
      }
      return false;
    })
    .catch(() => false);
}

async function smoothScrollPage(page) {
  await page.evaluate(async () => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const maxY = () => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
    const step = Math.max(240, Math.floor(window.innerHeight * 0.7));
    for (let y = 0, guard = 0; y < maxY() && guard < 80; y += step, guard += 1) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await pause(120);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    await pause(350);
  });
}

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
};

async function downloadImage(item, index, assetsDir) {
  const record = { ...item, file: null };
  let url;
  try {
    url = new URL(item.url);
  } catch {
    return { ...record, error: 'invalid URL' };
  }
  try {
    let bytes;
    let contentType = 'application/octet-stream';
    if (url.protocol === 'data:') {
      const m = /^data:([^;,]*)((?:;[^,]*)*),(.*)$/s.exec(item.url);
      if (!m) return { ...record, error: 'unreadable data URL' };
      contentType = m[1] || 'application/octet-stream';
      bytes = /;base64/i.test(m[2])
        ? Buffer.from(m[3], 'base64')
        : Buffer.from(decodeURIComponent(m[3]), 'utf8');
      record.url = `data:${contentType} (${bytes.length} bytes)`;
    } else {
      if (!['http:', 'https:'].includes(url.protocol)) return { ...record, error: 'unsupported scheme' };
      if (!allowPrivate && isPrivateHost(url.hostname)) return { ...record, error: 'private host skipped' };
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; unmake-web/2.0)', Referer: target.origin },
        signal: AbortSignal.timeout(25000),
      });
      if (!resp.ok) return { ...record, error: `HTTP ${resp.status}` };
      contentType = (resp.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().toLowerCase();
      bytes = Buffer.from(await resp.arrayBuffer());
    }
    if (!/^image\//i.test(contentType)) return { ...record, error: `not image (${contentType})` };
    if (bytes.length > MAX_ASSET_BYTES) return { ...record, error: 'exceeds 15MB limit' };
    const rawName = url.protocol === 'data:' ? 'inline' : basename(decodeURIComponent(url.pathname));
    const stem = slugify(rawName.replace(extname(rawName), ''), 40);
    const ext = EXT_BY_MIME[contentType] || extname(rawName).toLowerCase() || '.img';
    const file = `${String(index + 1).padStart(3, '0')}-${stem}${ext}`;
    await writeFile(join(assetsDir, file), bytes);
    return { ...record, file: `assets/${file}`, bytes: bytes.length, contentType };
  } catch (error) {
    return { ...record, error: error.message };
  }
}

async function downloadImages(images, assetsDir) {
  await mkdir(assetsDir, { recursive: true });
  const queue = images.slice(0, maxAssets).map((item, idx) => ({ item, idx }));
  const results = new Array(queue.length);
  const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      results[job.idx] = await downloadImage(job.item, job.idx, assetsDir);
    }
  });
  await Promise.all(workers);
  return results;
}

await mkdir(outDir, { recursive: true });
const browser = await launchBrowser();

const manifest = {
  tool: 'unmake-web',
  version: '2.0',
  author: 'Pranav (@pranavk429)',
  sourceUrl: target.href,
  finalUrl: null,
  selector: values.selector ?? null,
  mode: values.selector ? 'component' : 'full-site',
  capturedAt: new Date().toISOString(),
  theme: values.theme ?? 'default',
  viewports: [],
  detectedTrack: 'marketing',
  techSummary: {},
  warnings: [],
};

const blueprintsByViewport = {};
let primaryEvidenceCaptured = false;
const componentCrops = new Map(); // slug -> relative ref image path

try {
  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
      colorScheme: values.theme || undefined,
    });
    const page = await context.newPage();
    const networkLog = [];
    page.on('response', (resp) => {
      try {
        const req = resp.request();
        networkLog.push({
          url: resp.url(),
          resourceType: req.resourceType(),
          status: resp.status(),
          contentType: (resp.headers()['content-type'] || '').split(';')[0],
        });
      } catch {}
    });

    process.stdout.write(`- ${viewport.name} (${viewport.width}x${viewport.height}) ... `);
    const response = await page.goto(target.href, { waitUntil: 'load', timeout: 60000 }).catch((err) => {
      fail(`could not open ${target.href}: ${err.message.split('\n')[0]}`);
    });
    if (response && response.status() >= 400) {
      fail(`${target.href} returned HTTP ${response.status()}. If gated by auth/bot-challenge, do not bypass.`);
    }

    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    if (!values['keep-cookie-banner']) {
      await dismissCookies(page);
      await sleep(250);
    }
    if (!values['no-scroll'] && !values.selector) {
      await smoothScrollPage(page);
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    }
    if (values['wait-for']) {
      if (/^\d+$/.test(values['wait-for'])) await sleep(Number(values['wait-for']));
      else await page.waitForSelector(values['wait-for'], { state: 'visible', timeout: 25000 }).catch(() => {});
    }
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    manifest.finalUrl ??= page.url();

    // Extract Design IR + Component Architecture Catalog for this viewport.
    const blueprint = await page.evaluate(browserExtractBlueprint, {
      selector: values.selector ?? null,
    });
    if (values.selector && blueprint.sections.length === 0) {
      fail(`--selector "${values.selector}" matched no visible element on ${target.href}`);
    }
    blueprintsByViewport[viewport.name] = blueprint;
    await writeJson(join(outDir, `blueprint-${viewport.name}.json`), blueprint);

    // Capture screenshot (isolated component OR banded full page).
    let shotInfo;
    const pngFile = `${viewport.name}.png`;
    const pngPath = join(outDir, pngFile);
    if (values.selector) {
      const locator = page.locator(values.selector).first();
      await locator.scrollIntoViewIfNeeded();
      await sleep(200);
      const buf = await locator.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
      await writeFile(pngPath, buf);
      const box = await locator.boundingBox();
      shotInfo = { width: Math.round(box?.width || viewport.width), height: Math.round(box?.height || viewport.height), bytes: buf.length };
    } else {
      const shot = await captureFullPageBanded(page, viewport, { animations: 'disabled' });
      await writeFile(pngPath, shot.buffer);
      shotInfo = { width: shot.width, height: shot.height, bytes: shot.buffer.length };
      if (!values['no-tiles']) {
        await sliceIntoTiles(pngPath, join(outDir, `${viewport.name}-tiles`));
      }
    }
    console.log(`${shotInfo.width}x${shotInfo.height} (${formatBytes(shotInfo.bytes)}), ${blueprint.sections.length} section(s)`);

    manifest.viewports.push({
      name: viewport.name,
      width: viewport.width,
      height: viewport.height,
      file: pngFile,
      blueprint: `blueprint-${viewport.name}.json`,
      tilesDir: !values.selector && !values['no-tiles'] ? `${viewport.name}-tiles` : null,
      imageWidth: shotInfo.width,
      imageHeight: shotInfo.height,
      horizontalOverflowPx: blueprint.page.horizontalOverflowPx,
      sectionCount: blueprint.sections.length,
    });

    if (blueprint.page.horizontalOverflowPx > 0) {
      manifest.warnings.push(`${viewport.name}: original page has ${blueprint.page.horizontalOverflowPx}px horizontal overflow`);
    }

    // Collect copy, metadata, images, inline SVGs, SVG <filter>s, component crops, and network log on primary viewport.
    if (!primaryEvidenceCaptured) {
      primaryEvidenceCaptured = true;

      // Capture exact reference PNG crops for optical/shader/3D sub-components so autotune.mjs can solve them!
      const opticalCandidates = (blueprint.componentCatalog || [])
        .filter((c) => c.pipeline === 'ir-autotune-emit')
        .slice(0, 6);
      if (opticalCandidates.length > 0) {
        const compImgDir = join(outDir, 'components');
        await mkdir(compImgDir, { recursive: true });
        for (const cand of opticalCandidates) {
          try {
            const loc = page.locator(cand.selector).first();
            await loc.scrollIntoViewIfNeeded().catch(() => {});
            await sleep(100);
            const buf = await loc.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
            const relFile = `components/${cand.slug}.png`;
            await writeFile(join(outDir, relFile), buf);
            componentCrops.set(cand.slug, join(outDir, relFile));
            cand.refImage = join(outDir, relFile);
          } catch {}
        }
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })).catch(() => {});
      }

      // Export full SVG <filter> chains when present.
      if ((blueprint.svgFilters || []).length > 0) {
        const fltDir = join(outDir, 'svg-filters');
        await mkdir(fltDir, { recursive: true });
        for (let i = 0; i < blueprint.svgFilters.length; i += 1) {
          const flt = blueprint.svgFilters[i];
          const fname = `filter-${String(i + 1).padStart(2, '0')}-${slugify(flt.id || 'svg', 24)}.svg`;
          await writeFile(join(fltDir, fname), `<svg xmlns="http://www.w3.org/2000/svg"><defs>\n${flt.outerHTML}\n</defs></svg>\n`, 'utf8');
          flt.file = `svg-filters/${fname}`;
        }
      }

      const evidence = await page.evaluate((sel) => {
        const root = sel ? document.querySelector(sel) || document.body : document.body;
        const lines = [];
        const walkCopy = (node) => {
          for (const el of node.children) {
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden') continue;
            const tag = el.tagName.toLowerCase();
            if (['script', 'style', 'noscript', 'svg'].includes(tag)) continue;
            if (/^h[1-6]$/.test(tag)) {
              const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
              if (txt) lines.push(`${'#'.repeat(Number(tag[1]))} ${txt}`, '');
            } else if (['p', 'li', 'blockquote', 'figcaption', 'dt', 'dd', 'summary', 'button', 'a'].includes(tag) && el.children.length <= 2) {
              const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
              if (txt) lines.push(tag === 'li' ? `- ${txt}` : txt);
            } else {
              walkCopy(el);
            }
          }
        };
        walkCopy(root);

        const meta = (name) =>
          document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content') || null;
        const metadata = {
          title: document.title,
          description: meta('description') || meta('og:description'),
          ogTitle: meta('og:title'),
          ogImage: meta('og:image'),
          canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') || null,
          favicon: document.querySelector('link[rel*="icon"]')?.getAttribute('href') || null,
          lang: document.documentElement.lang || null,
        };

        const seenUrl = new Set();
        const images = [];
        for (const img of root.querySelectorAll('img')) {
          const url = img.currentSrc || img.getAttribute('src');
          if (!url || seenUrl.has(url)) continue;
          seenUrl.add(url);
          const r = img.getBoundingClientRect();
          images.push({
            url: new URL(url, location.href).href,
            alt: img.alt || '',
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            renderedWidth: Math.round(r.width),
            renderedHeight: Math.round(r.height),
          });
        }

        const svgs = [];
        for (const svg of root.querySelectorAll('svg')) {
          const r = svg.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) continue;
          const clone = svg.cloneNode(true);
          if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          svgs.push({
            viewBox: svg.getAttribute('viewBox') || null,
            width: Math.round(r.width),
            height: Math.round(r.height),
            ariaLabel: svg.getAttribute('aria-label') || null,
            markup: clone.outerHTML,
          });
        }

        return { copyMd: lines.join('\n'), metadata, images, svgs };
      }, values.selector ?? null);

      await writeFile(join(outDir, 'copy.md'), `${evidence.copyMd}\n`, 'utf8');
      await writeJson(join(outDir, 'metadata.json'), evidence.metadata);
      await writeJson(join(outDir, 'network.json'), networkLog);

      if (!values['no-assets']) {
        if (evidence.images.length > 0 && maxAssets > 0) {
          const downloaded = await downloadImages(evidence.images, join(outDir, 'assets'));
          await writeJson(join(outDir, 'images.json'), downloaded);
        } else {
          await writeJson(join(outDir, 'images.json'), evidence.images);
        }
        const svgDir = join(outDir, 'svgs');
        await mkdir(svgDir, { recursive: true });
        const seenSvg = new Set();
        const savedSvgs = [];
        for (const svg of evidence.svgs) {
          const hash = createHash('sha1').update(svg.markup).digest('hex').slice(0, 10);
          if (seenSvg.has(hash)) continue;
          seenSvg.add(hash);
          const file = `svg-${String(savedSvgs.length + 1).padStart(3, '0')}-${hash}.svg`;
          await writeFile(join(svgDir, file), `${svg.markup}\n`, 'utf8');
          savedSvgs.push({ file: `svgs/${file}`, width: svg.width, height: svg.height, viewBox: svg.viewBox, ariaLabel: svg.ariaLabel });
        }
        await writeJson(join(outDir, 'svgs.json'), savedSvgs);
      }
    }

    await context.close();
  }
} finally {
  await browser.close();
}

// Compute Design Tokens + Responsive Diff + Component Architecture Catalog + Initial Component IRs
const primaryBp = blueprintsByViewport.desktop || Object.values(blueprintsByViewport)[0];
const tokens = extractTokensFromBlueprint(primaryBp);
await writeJson(join(outDir, 'tokens.json'), tokens);

if (blueprintsByViewport.desktop && blueprintsByViewport.mobile) {
  const responsiveDiff = computeResponsiveDiff(blueprintsByViewport.desktop, blueprintsByViewport.mobile);
  await writeJson(join(outDir, 'responsive-diff.json'), responsiveDiff);
}

const catalog = primaryBp.componentCatalog || [];
await writeJson(join(outDir, 'components.json'), catalog);

// Auto-draft Component IR v2.0 files for every optical/shader/3D component discovered (and isolated --selector target)
const irEntries = [];
const irDir = join(wreRoot, 'components');
const irCandidates = catalog.filter((c) => c.pipeline === 'ir-autotune-emit').slice(0, 6);
if (irCandidates.length > 0) {
  await mkdir(irDir, { recursive: true });
  for (const cand of irCandidates) {
    const ir = buildIrFromCandidate({
      candidate: { ...cand, svgFilters: primaryBp.svgFilters || [] },
      url: manifest.finalUrl || target.href,
      tokens,
      refImage: componentCrops.get(cand.slug) || (values.selector ? join(outDir, 'desktop.png') : null),
    });
    const irFile = join(irDir, `${ir.slug}.ir.json`);
    await writeJson(irFile, ir);
    irEntries.push({
      slug: ir.slug,
      name: ir.name,
      archetype: ir.archetype,
      sectionIndex: ir.source.sectionIndex,
      selector: ir.source.selector,
      mountMode: ir.source.mountMode,
      irFile: `${ir.slug}.ir.json`,
      refImage: ir.source.refImage,
    });
  }
  await writeJson(join(irDir, 'index.json'), {
    sourceUrl: manifest.finalUrl || target.href,
    generatedAt: new Date().toISOString(),
    components: irEntries,
  });
}

const totalCanvases = primaryBp.sections.reduce((s, sec) => s + sec.techFlags.canvasCount, 0);
const hasWebGL = primaryBp.sections.some((sec) => sec.techFlags.hasWebGL);
const hasOptical = primaryBp.sections.some((sec) => sec.techFlags.hasOptical);
const totalVideos = primaryBp.sections.reduce((s, sec) => s + sec.techFlags.videoCount, 0);
const totalInteractive = primaryBp.sections.reduce((s, sec) => s + sec.techFlags.interactiveCount, 0);
const repeatedUiCount = catalog.filter((c) => c.kind === 'repeated-ui').length;
const opticalCompCount = irEntries.length;

manifest.techSummary = {
  sections: primaryBp.sections.length,
  canvases: totalCanvases,
  hasWebGL,
  hasOptical,
  videos: totalVideos,
  interactiveElements: totalInteractive,
  fontsLoaded: primaryBp.fonts.length,
  cssVariables: Object.keys(primaryBp.cssVariables).length,
  cssKeyframes: (primaryBp.cssKeyframes || []).length,
  cssProperties: (primaryBp.cssProperties || []).length,
  svgFilters: (primaryBp.svgFilters || []).length,
  opticalComponents: opticalCompCount,
  repeatedUiComponents: repeatedUiCount,
};
manifest.detectedTrack = values.selector
  ? 'component'
  : hasWebGL || totalCanvases > 0 || opticalCompCount > 0
    ? primaryBp.sections.length <= 2
      ? 'interactive-graphics'
      : 'hybrid'
    : 'marketing';

await writeJson(join(outDir, 'manifest.json'), manifest);

// Compact executive summary (<=20 lines — zero context rot).
console.log(`\nCaptured ${manifest.finalUrl} -> ${outDir}`);
console.log(`Mode: ${manifest.mode} | Track: ${manifest.detectedTrack} | Sections: ${primaryBp.sections.length}`);
console.log(`Tech: canvases=${totalCanvases}, webgl=${hasWebGL}, opticalComponents=${opticalCompCount}, repeatedUI=${repeatedUiCount}, svgFilters=${manifest.techSummary.svgFilters}, keyframes=${manifest.techSummary.cssKeyframes}, fonts=${primaryBp.fonts.length}`);
if (irEntries.length > 0) {
  console.log(`Drafted ${irEntries.length} Component IR(s) in ${irDir}/: ${irEntries.map((e) => `${e.name}[${e.archetype}]`).join(', ')}`);
}
if (manifest.warnings.length) {
  for (const w of manifest.warnings) console.log(`warning: ${w}`);
}
console.log(`Next: node inspect.mjs summary && node inspect.mjs components${hasWebGL || totalCanvases > 0 || hasOptical || values.selector ? ' && node forensics.mjs "' + target.href + '"' : ''}`);
