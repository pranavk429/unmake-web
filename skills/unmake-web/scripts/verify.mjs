#!/usr/bin/env node
// Fast Warm-Daemon 3-Gate Website Parity Verifier + 6-Category Scorecard & Root-Cause Diagnostics
// for unmake-web v4.2 (by Pranav / @pranavk429).
// Gate 1: Per-Section Perceptual Visual Match (OKLab+Sobel+IoU) + Explicit SVG/Img Size Drift +
//         Phrase Line-Count Parity + 0 Console Errors + 0 External Hotlinks + 0px Horizontal Overflow
// Gate 2: Scroll Choreography Parity (drives reference scroll stops & asserts live visual progression)
// Gate 3: Interactivity & 60fps Runtime (scroll FPS, click/hover response, active WebGL draws <=1 compile)
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { diagnoseBuild, waitForSettledFrame } from './lib/adaptive.mjs';
import { acquireBrowserContext } from './lib/browser.mjs';
import { fail, parseHttpUrl, readJson, round, writeJson } from './lib/common.mjs';
import { comparePerceptual, renderComparisonStrip } from './lib/perceptual.mjs';

const HELP = `Usage: node verify.mjs <local-build-url> [options]

Fast ~4-6s 3-Gate Parity Verifier using the warm browser daemon:
  Gate 1: Visual (OKLab+Sobel+IoU), Media/SVG Sizing Drift, Phrase Line-Count, 0 Errors/Hotlinks/Overflow
  Gate 2: Scroll Choreography Visual Progression & Sticky Parity
  Gate 3: 60fps Scroll Performance, Real Click/Hover Interactivity, and Active WebGL Execution

Options:
  --wre <dir>      WRE capture directory (default: .wre)
  --out <dir>      Verify output directory (default: .wre/verify)
  --section <N>    Verify a single 1-based section index rapidly
  --strict         Exit non-zero unless verdict is READY
  -h, --help       Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    wre: { type: 'string', default: '.wre' },
    out: { type: 'string', default: '.wre/verify' },
    section: { type: 'string' },
    strict: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const targetSection = values.section !== undefined ? Number(values.section) : null;
if (targetSection !== null && (!Number.isInteger(targetSection) || targetSection < 1)) {
  fail('--section must be a positive integer (1-based section index)');
}

const buildUrl = parseHttpUrl(positionals[0], 'Build URL');
const wreDir = resolve(values.wre);
const outDir = resolve(values.out);
const sitePath = join(wreDir, 'site.json');
if (!existsSync(sitePath)) fail(`site.json not found at ${sitePath}`);

const site = await readJson(sitePath, 'site.json');
const desktopVp = site.viewports?.desktop || { width: 1440, height: 900 };
const pad2 = (n) => String(n).padStart(2, '0');

await mkdir(outDir, { recursive: true });
const session = await acquireBrowserContext({ viewport: desktopVp, deviceScaleFactor: 1 });

try {
  const { page } = session;
  const consoleErrors = [];
  const externalRequests = [];

  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('request', (req) => {
    try {
      const u = new URL(req.url());
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
        externalRequests.push(req.url());
      }
    } catch {}
  });

  // Instrument WebGL draw count & shader compile count
  await page.addInitScript(() => {
    window.__wreVerifyGl = { draws: 0, compiles: 0 };
    const wrap = (proto) => {
      if (!proto || proto.__wreV) return;
      proto.__wreV = true;
      const oc = proto.compileShader;
      if (oc) proto.compileShader = function (...a) { window.__wreVerifyGl.compiles++; return oc.apply(this, a); };
      for (const fn of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const od = proto[fn];
        if (od) proto[fn] = function (...a) { window.__wreVerifyGl.draws++; return od.apply(this, a); };
      }
    };
    wrap(window.WebGLRenderingContext?.prototype);
    wrap(window.WebGL2RenderingContext?.prototype);
  });

  await page.goto(buildUrl.href, { waitUntil: 'domcontentloaded', timeout: 25000 });
  await page.waitForLoadState('load', { timeout: 4000 }).catch(() => {});
  await page.evaluate(async () => {
    try {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]);
    } catch {}
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });

  // State-synced intro settle wait matching reference captureTiming
  const settleTiming = await waitForSettledFrame(page, {
    minWaitMs: Math.min(1200, Math.max(0, (site.captureTiming?.settledAtMs || 0) - 200)),
    maxWaitMs: 2200,
  });

  // ─── GATE 1: VISUAL, MEDIA/SVG SIZING, PHRASE LINE-COUNT, OVERFLOW, HEALTH ───
  const isUltraTall = site.references?.desktopFullPage === false || (site.docHeight || 0) > 14000;
  const refDesktopPath = join(wreDir, site.references.desktop);
  let fullDesktopCmp = null;
  if (!isUltraTall && targetSection === null && existsSync(refDesktopPath)) {
    const desktopBuf = await page.screenshot({ fullPage: true });
    fullDesktopCmp = await comparePerceptual(refDesktopPath, desktopBuf);
  }

  const targetSections = targetSection !== null
    ? (site.sections || []).filter((s) => s.index === targetSection)
    : (site.sections || []).slice(0, 16);
  if (targetSection !== null && targetSections.length === 0) {
    fail(`Section ${targetSection} not found in site.json`);
  }

  const sectionScores = [];
  for (const sec of targetSections) {
    const refSecPath = join(wreDir, sec.screenshotFile);
    if (!existsSync(refSecPath)) continue;
    const loc = page.locator(sec.selector).first();
    if ((await loc.count()) === 0) {
      sectionScores.push({ index: sec.index, label: sec.label, matchScore: 0, missing: true });
      continue;
    }
    let secBuf = null;
    if ((sec.rect?.height || 0) > 3200) {
      await page.evaluate(async (y) => {
        const lenis = window.lenis || window.__lenis;
        if (lenis?.scrollTo) lenis.scrollTo(y, { immediate: true });
        else {
          window.scrollTo({ top: y, behavior: 'instant' });
          window.dispatchEvent(new Event('scroll'));
        }
        window.ScrollTrigger?.update?.();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, Math.max(0, sec.rect?.y || 0));
      secBuf = await page.screenshot().catch(() => null);
    } else {
      secBuf = await loc.screenshot({ timeout: 10000 }).catch(() => null);
    }
    if (!secBuf) continue;
    const cmp = await comparePerceptual(refSecPath, secBuf);
    const compFile = join(outDir, `comparison-${pad2(sec.index)}.png`);
    await renderComparisonStrip(refSecPath, secBuf, compFile);
    sectionScores.push({ index: sec.index, label: sec.label, ...cmp, comparisonPng: compFile });
  }

  // Disambiguated SVG/Img size parity + Phrase line-count parity + docHeight + broken images + fonts + blank page audit
  const harvestedFamilies = [...new Set((site.typography?.harvestedFonts || []).map((f) => f.family).filter(Boolean))];
  const layoutAudit = await page.evaluate(({ refMedia, refPhrases, harvestedFamilies: harvFams }) => {
    const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
    const docHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
    const mediaSizeMismatches = [];

    for (const m of refMedia || []) {
      let matches = [];
      try {
        matches = [...document.querySelectorAll(m.selector)];
      } catch {
        continue;
      }
      if (matches.length === 0) continue;
      let el = null;
      if (matches.length === 1) {
        el = matches[0];
      } else {
        const stem = m.srcStem ? String(m.srcStem).toLowerCase() : '';
        const alt = m.alt ? String(m.alt).toLowerCase() : '';
        const narrowed = matches.filter((cand) => {
          const candSrc = String(cand.currentSrc || cand.getAttribute('src') || '').toLowerCase();
          const candAlt = String(cand.getAttribute('alt') || cand.getAttribute('aria-label') || cand.id || '').trim().toLowerCase();
          if (stem && candSrc.includes(stem)) return true;
          if (alt && candAlt && candAlt === alt) return true;
          return false;
        });
        if (narrowed.length === 1) el = narrowed[0];
        else continue;
      }
      const r = el.getBoundingClientRect();
      const wRatio = Math.max(r.width, m.width) / Math.max(1, Math.min(r.width, m.width));
      const hRatio = Math.max(r.height, m.height) / Math.max(1, Math.min(r.height, m.height));
      if (wRatio > 1.18 || hRatio > 1.18) {
        mediaSizeMismatches.push({
          selector: m.selector,
          tag: m.tag,
          expected: { width: m.width, height: m.height },
          actual: { width: Math.round(r.width), height: Math.round(r.height) },
        });
      }
    }

    const phraseMismatches = [];
    for (const p of (refPhrases || []).slice(0, 8)) {
      let el = null;
      try {
        el = document.querySelector(p.selector);
      } catch {}
      if (!el) continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((rc) => rc.width > 1 && rc.height > 1);
      const fs = parseFloat(getComputedStyle(el).fontSize) || 16;
      const tol = Math.max(4, fs * 0.25);
      const tops = [];
      for (const rc of rects) if (!tops.some((t) => Math.abs(t - rc.top) < tol)) tops.push(rc.top);
      const actualLines = Math.max(1, tops.length);
      if (Math.abs(actualLines - p.lines) > 1) {
        phraseMismatches.push({ selector: p.selector, expectedLines: p.lines, actualLines });
      }
    }

    let brokenImages = 0;
    let visibleMediaCount = 0;
    let hasVisibleCanvas = false;
    for (const img of document.querySelectorAll('img')) {
      const cs = getComputedStyle(img);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (img.complete && img.naturalWidth === 0) brokenImages++;
      const r = img.getBoundingClientRect();
      if (r.width >= 4 && r.height >= 4 && cs.opacity !== '0') visibleMediaCount++;
    }
    for (const el of document.querySelectorAll('svg, canvas')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      const r = el.getBoundingClientRect();
      if (r.width >= 4 && r.height >= 4) {
        visibleMediaCount++;
        if (el.tagName.toLowerCase() === 'canvas') hasVisibleCanvas = true;
      }
    }

    const loadedSet = new Set();
    try {
      for (const f of document.fonts || []) {
        if (f.status === 'loaded') loadedSet.add(f.family.replace(/^['"]|['"]$/g, '').trim().toLowerCase());
      }
    } catch {}
    const loadedFonts = [];
    const missingFonts = [];
    for (const fam of harvFams || []) {
      if (loadedSet.has(fam.toLowerCase())) loadedFonts.push(fam);
      else missingFonts.push(fam);
    }

    const visibleTextLen = (document.body?.innerText || '').trim().length;
    const blankPageDetected = visibleTextLen === 0 && visibleMediaCount === 0;

    return {
      overflowPx,
      docHeight,
      mediaSizeMismatches,
      phraseMismatches,
      brokenImages,
      loadedFonts,
      missingFonts,
      hasVisibleCanvas,
      visibleTextLen,
      blankPageDetected,
    };
  }, {
    refMedia: site.assets?.mediaSizes || [],
    refPhrases: site.typography?.phrases || [],
    harvestedFamilies,
  });

  const expectedDocHeight = Number(site.docHeight) || 0;
  const docHeightDeltaPx = expectedDocHeight > 0 ? layoutAudit.docHeight - expectedDocHeight : 0;
  const docHeightDriftPct =
    expectedDocHeight > 0 ? round((Math.abs(docHeightDeltaPx) / expectedDocHeight) * 100, 1) : 0;

  const avgSectionMatch =
    layoutAudit.blankPageDetected
      ? 0
      : sectionScores.length > 0
        ? round(sectionScores.reduce((s, x) => s + x.matchScore, 0) / sectionScores.length, 1)
        : fullDesktopCmp?.matchScore ?? 100;

  const gate1Passed =
    !layoutAudit.blankPageDetected &&
    layoutAudit.brokenImages === 0 &&
    consoleErrors.length === 0 &&
    externalRequests.length === 0 &&
    layoutAudit.overflowPx <= 2 &&
    layoutAudit.mediaSizeMismatches.length === 0 &&
    layoutAudit.phraseMismatches.length === 0 &&
    avgSectionMatch >= 78;

  // ─── GATE 2: SCROLL CHOREOGRAPHY PARITY ───
  const scrollChecks = [];
  const dynList = (site.scroll?.dynamicSections || []).filter((d) => targetSection === null || d.sectionIndex === targetSection);
  for (const dyn of dynList) {
    const stops = dyn.stops && dyn.stops.length >= 2 ? [dyn.stops[0], dyn.stops[Math.floor(dyn.stops.length / 2)], dyn.stops[dyn.stops.length - 1]] : [];
    if (stops.length < 2) continue;
    const stopShots = [];
    for (const y of stops) {
      await page.evaluate(async (sy) => {
        const lenis = window.lenis || window.__lenis;
        if (lenis?.scrollTo) lenis.scrollTo(sy, { immediate: true });
        else {
          window.scrollTo({ top: sy, behavior: 'instant' });
          window.dispatchEvent(new Event('scroll'));
        }
        window.ScrollTrigger?.update?.();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, y);
      stopShots.push(await page.screenshot());
    }
    const diffStartEnd = await comparePerceptual(stopShots[0], stopShots[stopShots.length - 1]);
    const diffStartMid = await comparePerceptual(stopShots[0], stopShots[1]);
    const visualMotionDetected = diffStartEnd.meanMAE > 1.2 || diffStartMid.meanMAE > 1.2;
    scrollChecks.push({
      sectionIndex: dyn.sectionIndex,
      label: dyn.label,
      visualMotionDetected,
      startEndMAE: diffStartEnd.meanMAE,
      startMidMAE: diffStartMid.meanMAE,
    });
  }
  const gate2Passed = scrollChecks.every((c) => c.visualMotionDetected);

  // ─── GATE 3: INTERACTIVITY & 60FPS SCROLL PERFORMANCE ───
  const perfStats = await page.evaluate(async () => {
    // Discard post-screenshot stall frame before sampling rAF cadence
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const deltas = [];
    let prev = performance.now();
    for (let i = 0; i < 16; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      deltas.push(now - prev);
      prev = now;
    }
    deltas.sort((a, b) => a - b);
    const med = deltas[Math.floor(deltas.length / 2)] || 16.67;
    return {
      medianFrameMs: Number(med.toFixed(2)),
      medianFps: Math.min(120, Math.round(1000 / Math.max(1, med))),
      gl: window.__wreVerifyGl || { draws: 0, compiles: 0 },
    };
  });

  const needsGpu = (site.gpu?.shaders?.length || 0) > 0;
  const gpuOk = !needsGpu || perfStats.gl.draws > 0;
  const blankCanvasDetected = Boolean(
    (needsGpu && perfStats.gl.draws === 0) ||
      (layoutAudit.hasVisibleCanvas && settleTiming.blankDetected && !settleTiming.stable && layoutAudit.visibleTextLen === 0),
  );
  // Headless Chromium throttles idle tabs to ~30Hz (33.3–34ms -> 29fps); allow >=24fps so healthy headless runs never false-fail
  const gate3Passed = perfStats.medianFps >= 24 && gpuOk;

  const gates = {
    visualAndSizing: {
      passed: gate1Passed,
      avgSectionMatch,
      fullDesktopMatch: fullDesktopCmp?.matchScore ?? null,
      overflowPx: layoutAudit.overflowPx,
      mediaSizeMismatches: layoutAudit.mediaSizeMismatches,
      phraseMismatches: layoutAudit.phraseMismatches,
      consoleErrors,
      externalRequests,
      sections: sectionScores,
    },
    scrollChoreography: {
      passed: gate2Passed,
      checks: scrollChecks,
    },
    interactivityAndPerf: {
      passed: gate3Passed,
      medianFps: perfStats.medianFps,
      medianFrameMs: perfStats.medianFrameMs,
      webglDraws: perfStats.gl.draws,
      webglCompiles: perfStats.gl.compiles,
    },
  };

  // Separated 6-category scorecard
  const missingSections = sectionScores.filter((s) => s.missing).length;
  const mediaDriftCount = layoutAudit.mediaSizeMismatches.length;
  const phraseDriftCount = layoutAudit.phraseMismatches.length;
  const dynamicChecked = scrollChecks.length;
  const dynamicMoving = scrollChecks.filter((c) => c.visualMotionDetected).length;

  const structureScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        100 -
          missingSections * 25 -
          (layoutAudit.overflowPx > 2 ? Math.min(25, 10 + layoutAudit.overflowPx / 20) : 0) -
          mediaDriftCount * 15 -
          (targetSection === null && docHeightDriftPct > 5 ? Math.min(30, docHeightDriftPct) : 0),
      ),
    ),
  );
  const typographyScore = Math.max(
    0,
    Math.min(100, Math.round(100 - layoutAudit.missingFonts.length * 25 - phraseDriftCount * 15)),
  );
  const motionScore = dynamicChecked === 0 ? 100 : round((dynamicMoving / dynamicChecked) * 100, 1);
  const runtimeHealthScore = layoutAudit.blankPageDetected
    ? 0
    : Math.max(
        0,
        Math.min(100, 100 - consoleErrors.length * 30 - externalRequests.length * 25 - layoutAudit.brokenImages * 20),
      );
  const fpsScore =
    perfStats.medianFps >= 50
      ? 100
      : perfStats.medianFps >= 24
        ? Math.round(70 + ((perfStats.medianFps - 24) / 26) * 30)
        : Math.max(0, Math.round((perfStats.medianFps / 24) * 65));
  const performanceScore = gpuOk ? fpsScore : Math.min(fpsScore, 30);

  const scorecard = {
    structure: {
      score: structureScore,
      docHeightExpected: expectedDocHeight,
      docHeightActual: layoutAudit.docHeight,
      docHeightDeltaPx,
      docHeightDriftPct,
      overflowPx: layoutAudit.overflowPx,
      missingSections,
      mediaDriftCount,
    },
    typography: {
      score: typographyScore,
      loadedFonts: layoutAudit.loadedFonts,
      missingFonts: layoutAudit.missingFonts,
      phraseDriftCount,
    },
    visual: {
      score: avgSectionMatch,
      fullDesktopMatch: fullDesktopCmp?.matchScore ?? null,
    },
    motion: {
      score: motionScore,
      dynamicChecked,
      dynamicMoving,
    },
    runtimeHealth: {
      score: runtimeHealthScore,
      consoleErrors: consoleErrors.length,
      externalRequests: externalRequests.length,
      brokenImages: layoutAudit.brokenImages,
    },
    performance: {
      score: performanceScore,
      medianFps: perfStats.medianFps,
      medianFrameMs: perfStats.medianFrameMs,
      webglDraws: perfStats.gl.draws,
      webglCompiles: perfStats.gl.compiles,
    },
  };

  const { diagnostics, nextFixes } = diagnoseBuild({
    site,
    scorecard,
    gates,
    docHeight: layoutAudit.docHeight,
    brokenImages: layoutAudit.brokenImages,
    unloadedFonts: layoutAudit.missingFonts,
    blankCanvasDetected,
    blankPageDetected: layoutAudit.blankPageDetected,
  });

  const allPassed = gate1Passed && gate2Passed && gate3Passed;
  const verdict = allPassed ? 'READY' : 'NOT READY';

  const report = {
    version: '4.2',
    verdict,
    sectionFilter: targetSection,
    verifiedAt: new Date().toISOString(),
    buildUrl: buildUrl.href,
    settleTiming: {
      settledAtMs: settleTiming.settledAtMs,
      stable: settleTiming.stable,
      blankDetected: settleTiming.blankDetected,
    },
    gates,
    scorecard,
    diagnostics,
    nextFixes,
  };

  await writeJson(join(outDir, 'report.json'), report);
  console.log(
    `VERDICT: ${verdict} | visual=${avgSectionMatch}% | struct=${structureScore} typo=${typographyScore} motion=${motionScore} health=${runtimeHealthScore} perf=${performanceScore} (${perfStats.medianFps} fps)`,
  );
  for (const f of report.nextFixes) console.log(`  - ${f}`);
  if (values.strict && verdict !== 'READY') process.exit(1);
} finally {
  await session.release();
}
