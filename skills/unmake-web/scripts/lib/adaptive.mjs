// Clean-Room Adaptive Engine for unmake-web v4.2 (by Pranav / @pranavk429).
// Deterministic architecture classification, unified scroll timeline synthesis,
// fast frame-stability waiter, and root-cause verification diagnostics.
import sharp from 'sharp';
import { round, sleep } from './common.mjs';

const pad2 = (n) => String(n).padStart(2, '0');

export function classifyArchitecture(site = {}) {
  const sections = Array.isArray(site.sections) ? site.sections : [];
  const fixedLayers = Array.isArray(site.fixedLayers) ? site.fixedLayers : [];
  const shaders = Array.isArray(site.gpu?.shaders) ? site.gpu.shaders : [];
  const passes = Array.isArray(site.gpu?.passes) ? site.gpu.passes : [];
  const dynamicSections = Array.isArray(site.scroll?.dynamicSections) ? site.scroll.dynamicSections : [];
  const gsapTriggers = Array.isArray(site.scroll?.gsapTriggers) ? site.scroll.gsapTriggers : [];
  const cssScrollTimelines = Array.isArray(site.scroll?.cssScrollTimelines) ? site.scroll.cssScrollTimelines : [];
  const richMedia = Array.isArray(site.assets?.richMedia) ? site.assets.richMedia : [];
  const embedded = Array.isArray(site.embeddedComponents) ? site.embeddedComponents : [];
  const docHeight = Number(site.docHeight) || 0;
  const vpArea = Math.max(1, (Number(site.viewports?.desktop?.width) || 1440) * (Number(site.viewports?.desktop?.height) || 900));

  const persistentCanvas = fixedLayers.some(
    (f) => Boolean(f?.hasCanvas) && ((f.rect?.width || 0) * (f.rect?.height || 0)) / vpArea >= 0.35,
  );
  const hasCanvasStage =
    fixedLayers.some((f) => Boolean(f?.hasCanvas)) ||
    embedded.some((c) => c?.kind === 'webgl-canvas' && ((c.width || 0) * (c.height || 0)) / vpArea >= 0.35);

  const isSharedStage = persistentCanvas || (shaders.length >= 4 && sections.length >= 4 && hasCanvasStage);
  const isScroll =
    !isSharedStage &&
    (dynamicSections.length > 0 ||
      Boolean(site.scroll?.hasLenis) ||
      gsapTriggers.length > 0 ||
      cssScrollTimelines.length > 0 ||
      sections.some((s) => Boolean(s?.hasSticky)));

  const strategy = isSharedStage ? 'shared-stage' : isScroll ? 'scroll-choreography' : 'layout-visual';
  const stageFirst = isSharedStage;
  const independentSectionRebuild = !isSharedStage;
  const guidance = isSharedStage
    ? 'Build the persistent fixed canvas/WebGL stage and global scroll state first, then layer transparent sections and HUDs over it. Verify full-page scroll progression together rather than rebuilding sections in isolation.'
    : isScroll
      ? 'Rebuild sections in order from .wre/build-plan.json, wiring sticky containers and scroll-linked tracks against scroll-story-NN.png. Keep SmoothScroll modal-safe and verify scroll progression per dynamic section.'
      : 'Rebuild sections independently in order from .wre/dom/section-NN.tree.json with local fonts and self-contained SVGs. Lock exact media dimensions and typography line counts, then verify per section.';

  const rendering =
    shaders.length > 0 || persistentCanvas || hasCanvasStage || sections.some((s) => Boolean(s?.hasCanvas)) ? 'webgl' : 'dom';
  const scrolling = site.scroll?.hasLenis ? 'lenis' : gsapTriggers.length > 0 ? 'gsap' : 'native';

  const risks = [];
  if ((site.captureTiming?.settledAtMs || 0) >= 600 || site.captureTiming?.blankDetected) risks.push('intro-settle-delay');
  if ((site.assets?.lazyImagesDiscovered || 0) > 0) risks.push('lazy-below-fold-images');
  if (persistentCanvas) risks.push('persistent-shared-canvas');
  if (site.scroll?.hasLenis) risks.push('lenis-smooth-scroll');
  if (docHeight > 14000 || site.references?.desktopFullPage === false) risks.push('ultra-tall-page');
  if (richMedia.length > 0) risks.push('rich-media-assets');
  if (shaders.length >= 4 || passes.length >= 6) risks.push('heavy-shader-pipeline');

  return {
    strategy,
    stageFirst,
    independentSectionRebuild,
    complexity: {
      sections: sections.length,
      fixedLayers: fixedLayers.length,
      shaders: shaders.length,
      passes: passes.length,
      dynamicSections: dynamicSections.length,
      richMediaCount: richMedia.length,
      docHeight,
    },
    rendering,
    scrolling,
    persistentCanvas,
    guidance,
    risks,
  };
}

export function buildScrollTimeline(site = {}) {
  const dynamicSections = Array.isArray(site.scroll?.dynamicSections) ? site.scroll.dynamicSections : [];
  const sections = Array.isArray(site.sections) ? site.sections : [];
  const fixedLayers = Array.isArray(site.fixedLayers) ? site.fixedLayers : [];
  const vpH = Number(site.viewports?.desktop?.height) || 900;
  const maxScroll = Math.max(1, Number(site.scroll?.maxScroll) || Math.max(1, (Number(site.docHeight) || 1) - vpH));
  const scrollUniforms = Object.entries(site.gpu?.uniformCausality || {})
    .filter(([, meta]) => meta?.role === 'scroll')
    .map(([name]) => name);
  const persistentCanvasActive = fixedLayers.some((f) => Boolean(f?.hasCanvas));

  let rawBands = [];
  if (dynamicSections.length > 0) {
    rawBands = dynamicSections.map((d) => ({
      yStart: Math.max(0, Math.round(d.scrollRange?.yStart ?? 0)),
      yEnd: Math.max(Math.max(0, Math.round(d.scrollRange?.yStart ?? 0)), Math.round(d.scrollRange?.yEnd ?? 0)),
      sectionIndex: d.sectionIndex,
      label: d.label || `Section ${d.sectionIndex}`,
      hasSticky: Boolean(d.hasSticky),
      tracks: (d.tracks || []).slice(0, 6).map((t) => ({ selector: t.selector, channels: Array.isArray(t.channels) ? t.channels : [] })),
    }));
  } else if ((persistentCanvasActive || scrollUniforms.length > 0) && sections.length > 0) {
    rawBands = sections.slice(0, 12).map((s) => {
      const yStart = Math.max(0, Math.round(s.rect?.y ?? 0));
      return {
        yStart,
        yEnd: Math.min(maxScroll, Math.max(yStart, Math.round(yStart + (s.rect?.height ?? vpH)))),
        sectionIndex: s.index,
        label: s.label || `Section ${s.index}`,
        hasSticky: Boolean(s.hasSticky),
        tracks: [],
      };
    });
  }

  return rawBands
    .sort((a, b) => a.yStart - b.yStart || a.sectionIndex - b.sectionIndex)
    .slice(0, 12)
    .map((b) => {
      const startPct = Math.max(0, Math.min(100, Math.round((b.yStart / maxScroll) * 100)));
      const endPct = Math.max(startPct, Math.min(100, Math.round((b.yEnd / maxScroll) * 100)));
      return { rangePct: `${startPct}% -> ${endPct}%`, ...b, scrollUniforms, persistentCanvasActive };
    });
}

async function captureThumbStats(page) {
  const buf = await page.screenshot({ type: 'jpeg', quality: 65 });
  const raw = await sharp(buf).resize(160, 100, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const n = Math.max(1, raw.length / 3);
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < raw.length; i += 3) {
    const luma = 0.2126 * raw[i] + 0.7152 * raw[i + 1] + 0.0722 * raw[i + 2];
    sum += luma;
    sumSq += luma * luma;
  }
  const mean = sum / n;
  const stddev = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  return { raw, isBlank: stddev < 2.5 };
}

function rawMae(a, b) {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let diff = 0;
  for (let i = 0; i < len; i++) diff += Math.abs(a[i] - b[i]);
  return diff / len;
}

export async function waitForSettledFrame(
  page,
  { maxWaitMs = 1800, intervalMs = 220, stableMaeThreshold = 0.65, minWaitMs = 0 } = {},
) {
  const t0 = performance.now();
  const safeMax = Math.max(0, Number(maxWaitMs) || 0);
  const safeInterval = Math.max(50, Number(intervalMs) || 220);
  const safeMin = Math.min(safeMax, Math.max(0, Number(minWaitMs) || 0));
  if (safeMin > 0) await sleep(safeMin);

  let prev;
  try {
    prev = await captureThumbStats(page);
  } catch {
    return { settledAtMs: Math.round(performance.now() - t0), stable: false, framesChecked: 0, blankDetected: false };
  }
  let framesChecked = 1;
  let blankDetected = prev.isBlank;

  while (performance.now() - t0 < safeMax) {
    const remaining = safeMax - (performance.now() - t0);
    if (remaining <= 10) break;
    await sleep(Math.min(safeInterval, remaining));
    let curr;
    try {
      curr = await captureThumbStats(page);
    } catch {
      break;
    }
    framesChecked++;
    if (curr.isBlank) blankDetected = true;
    if (!curr.isBlank && rawMae(prev.raw, curr.raw) < stableMaeThreshold) {
      return { settledAtMs: Math.round(performance.now() - t0), stable: true, framesChecked, blankDetected };
    }
    prev = curr;
  }
  return { settledAtMs: Math.round(performance.now() - t0), stable: false, framesChecked, blankDetected };
}

export function diagnoseBuild({
  site = {},
  scorecard = {},
  gates = {},
  docHeight = 0,
  brokenImages = 0,
  unloadedFonts = [],
  blankCanvasDetected = false,
  blankPageDetected = false,
} = {}) {
  const g1 = gates.visualAndSizing || {};
  const g2 = gates.scrollChoreography || {};
  const g3 = gates.interactivityAndPerf || {};
  const consoleErrors = Array.isArray(g1.consoleErrors) ? g1.consoleErrors : [];
  const externalRequests = Array.isArray(g1.externalRequests) ? g1.externalRequests : [];
  const mediaMismatches = Array.isArray(g1.mediaSizeMismatches) ? g1.mediaSizeMismatches : [];
  const phraseMismatches = Array.isArray(g1.phraseMismatches) ? g1.phraseMismatches : [];
  const sections = Array.isArray(g1.sections) ? g1.sections : [];
  const overflowPx = Number(g1.overflowPx) || 0;
  const staticScrolls = (Array.isArray(g2.checks) ? g2.checks : []).filter((c) => !c.visualMotionDetected);
  const needsGpu = (site.gpu?.shaders?.length || 0) > 0;
  const webglDraws = Number(g3.webglDraws) || 0;
  const medianFps = Number(g3.medianFps ?? scorecard.performance?.medianFps ?? 60);
  const medianFrameMs = Number(g3.medianFrameMs ?? scorecard.performance?.medianFrameMs ?? 16.67);
  const missingFonts = Array.isArray(unloadedFonts) ? unloadedFonts : [];
  const expectedDocH = Number(scorecard.structure?.docHeightExpected ?? site.docHeight ?? 0);
  const actualDocH = Number(docHeight || scorecard.structure?.docHeightActual || 0);
  const docDriftPct =
    scorecard.structure?.docHeightDriftPct ??
    (expectedDocH > 0 ? round((Math.abs(actualDocH - expectedDocH) / expectedDocH) * 100, 1) : 0);

  const items = [];
  const add = (severity, category, symptom, cause, action) => items.push({ severity, category, symptom, cause, action });

  if (blankPageDetected) {
    add('high', 'runtimeHealth', 'Page rendered blank (no visible text, images, SVG, or canvas)', 'App failed to mount or threw before initial render', 'Inspect runtime errors and verify src/App.tsx mounts sections from .wre/build-plan.json');
  }
  if (consoleErrors.length > 0) {
    add('high', 'runtimeHealth', `${consoleErrors.length} console/runtime error(s): ${String(consoleErrors[0]).slice(0, 100)}`, 'Uncaught JavaScript exception or failed module/asset import', 'Resolve the first runtime error and re-run verify.mjs');
  }
  if (blankCanvasDetected || (needsGpu && webglDraws === 0)) {
    add('high', 'performance', blankCanvasDetected ? 'WebGL canvas rendered blank or inactive' : 'Reference uses WebGL shaders but rebuilt site recorded 0 WebGL draw calls', 'Shader compilation failed, uniforms unbound, or rAF draw loop not running', 'Check shader compile logs, bind uTime/uScroll/uResolution, and verify active draw calls');
  }
  if (externalRequests.length > 0) {
    add('high', 'runtimeHealth', `${externalRequests.length} external network request(s), e.g. ${String(externalRequests[0]).slice(0, 90)}`, 'Component references remote URL instead of locally vendored assets', 'Replace remote URLs with local /assets/ or /fonts/ paths vendored in public/');
  }
  if (brokenImages > 0) {
    add('high', 'runtimeHealth', `${brokenImages} visible <img> element(s) failed to load (naturalWidth === 0)`, 'Missing vendored image file or wrong public/assets/images/ path', 'Fix broken <img src> paths to point to files in public/assets/images/');
  }
  if (missingFonts.length > 0) {
    add('high', 'typography', `Harvested local font(s) did not load: ${missingFonts.slice(0, 3).join(', ')}`, 'src/styles/fonts.css not imported or @font-face font-family/URL mismatch', 'Import src/styles/fonts.css in globals.css and match font-family names to @font-face rules');
  }
  if (expectedDocH > 0 && actualDocH > 0 && docDriftPct > 12) {
    add('high', 'structure', `Document height drifted ${docDriftPct}% (expected ${expectedDocH}px, got ${actualDocH}px)`, 'Missing section(s), collapsed sticky scroll track height, or mismatched vertical spacing', 'Match section heights and scroll spacer heights to .wre/build-plan.json rects');
  }
  if (overflowPx > 2) {
    add('high', 'structure', `Horizontal overflow of ${overflowPx}px detected at desktop viewport`, 'Fixed-width child or unclipped transform overflows viewport width', 'Constrain wide children or add overflow-x: clip on offending section wrappers');
  }
  if (staticScrolls.length > 0) {
    const first = staticScrolls[0];
    add('high', 'motion', `Section #${first.sectionIndex} (${first.label}) appears static on scroll (${staticScrolls.length} dynamic section(s) affected)`, 'Scroll progress listener, sticky container, or ScrollTrigger transform is not wired', `Wire scroll-linked transforms/styles per scroll/scroll-story-${pad2(first.sectionIndex)}.png`);
  }
  if (mediaMismatches.length > 0) {
    const mm = mediaMismatches[0];
    add('medium', 'structure', `${mediaMismatches.length} media/SVG element(s) drifted in size (${mm.tag} ${mm.selector}: ${mm.actual.width}x${mm.actual.height}px vs ${mm.expected.width}x${mm.expected.height}px)`, 'Missing explicit width/height, aspect-ratio, or flex-shrink: 0 on media element', 'Lock exact width, height, and object-fit from .wre/dom/section-NN.tree.json');
  }
  if (phraseMismatches.length > 0) {
    const pm = phraseMismatches[0];
    add('medium', 'typography', `${phraseMismatches.length} phrase(s) wrapped to wrong line count (${pm.selector}: ${pm.actualLines} vs ${pm.expectedLines} lines)`, 'Container max-width, font-size, letter-spacing, or font-weight differs from reference', 'Match font metrics and container max-width from inspect.mjs fonts');
  }
  if (medianFps < 24) {
    add('medium', 'performance', `Low runtime frame rate (${medianFps} fps, ${medianFrameMs}ms/frame)`, 'Layout thrashing during scroll, heavy filters, or expensive shader pass', 'Animate GPU-composited transform/opacity only and avoid sync layout reads per frame');
  }
  const lowVisual = sections
    .filter((s) => s.missing || (typeof s.matchScore === 'number' && s.matchScore < 78))
    .sort((a, b) => (a.matchScore ?? 0) - (b.matchScore ?? 0));
  if (lowVisual.length > 0) {
    const worst = lowVisual[0];
    add(
      worst.missing || (worst.matchScore ?? 0) < 55 ? 'high' : 'medium',
      'visual',
      worst.missing ? `Section #${worst.index} (${worst.label}) selector missing from DOM` : `Lowest visual match: Section #${worst.index} (${worst.label}) at ${worst.matchScore}%`,
      worst.missing ? 'Section component not rendered or root selector/id does not match reference' : 'Colors, geometry, spacing, or assets diverge from reference section plate',
      `Inspect .wre/verify/comparison-${pad2(worst.index)}.png and .wre/dom/section-${pad2(worst.index)}.tree.json`,
    );
  }

  const rank = { high: 0, medium: 1 };
  const diagnostics = items.sort((a, b) => rank[a.severity] - rank[b.severity]).slice(0, 5);
  return { diagnostics, nextFixes: diagnostics.map((d) => `[${d.category}] ${d.symptom} — ${d.action}`) };
}
