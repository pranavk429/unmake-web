import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import sharp from 'sharp';
import { buildScrollTimeline, classifyArchitecture, diagnoseBuild } from '../lib/adaptive.mjs';
import { shutdownDaemon } from '../lib/browser.mjs';

const execFileAsync = promisify(execFile);
const SCRIPTS_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)));

// ─── 1. classifyArchitecture() unit tests ─────────────────────────────────────

test('classifyArchitecture classifies layout-visual, scroll-choreography, and shared-stage accurately', () => {
  // 1a. Standard static page -> layout-visual
  const staticArch = classifyArchitecture({
    docHeight: 3200,
    viewports: { desktop: { width: 1440, height: 900 } },
    sections: [
      { index: 1, label: 'Hero', hasSticky: false, hasCanvas: false },
      { index: 2, label: 'Features', hasSticky: false, hasCanvas: false },
    ],
    fixedLayers: [],
    scroll: { hasLenis: false, gsapTriggers: [], cssScrollTimelines: [], dynamicSections: [] },
    gpu: { shaders: [], passes: [] },
    assets: { richMedia: [], lazyImagesDiscovered: 0 },
  });
  assert.equal(staticArch.strategy, 'layout-visual');
  assert.equal(staticArch.stageFirst, false);
  assert.equal(staticArch.independentSectionRebuild, true);
  assert.equal(staticArch.rendering, 'dom');
  assert.equal(staticArch.scrolling, 'native');
  assert.equal(staticArch.persistentCanvas, false);
  assert.deepEqual(staticArch.risks, []);

  // 1b. Dynamic scroll page (Lenis / GSAP / sticky) -> scroll-choreography
  const scrollArch = classifyArchitecture({
    docHeight: 6400,
    viewports: { desktop: { width: 1440, height: 900 } },
    captureTiming: { settledAtMs: 750, blankDetected: true },
    sections: [
      { index: 1, label: 'Hero', hasSticky: false },
      { index: 2, label: 'Pinned Story', hasSticky: true },
    ],
    fixedLayers: [{ selector: 'header', rect: { width: 1440, height: 64 }, hasCanvas: false }],
    scroll: {
      hasLenis: true,
      gsapTriggers: [{ triggerId: 'story', pin: true }],
      cssScrollTimelines: [],
      dynamicSections: [{ sectionIndex: 2, label: 'Pinned Story' }],
    },
    gpu: { shaders: [], passes: [] },
    assets: { richMedia: [], lazyImagesDiscovered: 3 },
  });
  assert.equal(scrollArch.strategy, 'scroll-choreography');
  assert.equal(scrollArch.stageFirst, false);
  assert.equal(scrollArch.independentSectionRebuild, true);
  assert.equal(scrollArch.scrolling, 'lenis');
  assert.ok(scrollArch.risks.includes('lenis-smooth-scroll'));
  assert.ok(scrollArch.risks.includes('intro-settle-delay'));
  assert.ok(scrollArch.risks.includes('lazy-below-fold-images'));

  // 1c. Persistent fixed full-screen WebGL canvas -> shared-stage
  const stageArch = classifyArchitecture({
    docHeight: 16500,
    viewports: { desktop: { width: 1440, height: 900 } },
    references: { desktopFullPage: false },
    sections: [
      { index: 1, label: 'Intro', hasCanvas: false },
      { index: 2, label: 'Act 1', hasCanvas: false },
      { index: 3, label: 'Act 2', hasCanvas: false },
      { index: 4, label: 'Finale', hasCanvas: false },
    ],
    fixedLayers: [
      { selector: '#webgl-stage', rect: { width: 1440, height: 900 }, hasCanvas: true },
    ],
    scroll: { hasLenis: true, gsapTriggers: [], cssScrollTimelines: [], dynamicSections: [] },
    gpu: { shaders: [{}, {}, {}, {}], passes: [{}, {}, {}, {}, {}, {}] },
    assets: { richMedia: [{ kind: 'glb', url: '/scene.glb' }], lazyImagesDiscovered: 0 },
  });
  assert.equal(stageArch.strategy, 'shared-stage');
  assert.equal(stageArch.stageFirst, true);
  assert.equal(stageArch.independentSectionRebuild, false);
  assert.equal(stageArch.persistentCanvas, true);
  assert.equal(stageArch.rendering, 'webgl');
  assert.ok(stageArch.risks.includes('persistent-shared-canvas'));
  assert.ok(stageArch.risks.includes('ultra-tall-page'));
  assert.ok(stageArch.risks.includes('rich-media-assets'));
  assert.ok(stageArch.risks.includes('heavy-shader-pipeline'));
});

// ─── 2. buildScrollTimeline() unit tests ──────────────────────────────────────

test('buildScrollTimeline produces ordered scroll % bands with tracks, scroll uniforms, and persistentCanvasActive', () => {
  const timeline = buildScrollTimeline({
    docHeight: 4900,
    viewports: { desktop: { width: 1440, height: 900 } },
    fixedLayers: [{ selector: '#stage', hasCanvas: true, rect: { width: 1440, height: 900 } }],
    gpu: {
      uniformCausality: {
        uScroll: { role: 'scroll', value: 0.5 },
        uProgress: { role: 'scroll', value: 0.25 },
        uTime: { role: 'time', value: 1.2 },
      },
    },
    scroll: {
      maxScroll: 4000,
      dynamicSections: [
        {
          sectionIndex: 3,
          label: 'Finale',
          hasSticky: false,
          scrollRange: { yStart: 2000, yEnd: 4000 },
          tracks: [{ selector: '#finale-card', channels: ['opacity', 'transform'] }],
        },
        {
          sectionIndex: 2,
          label: 'Sticky Story',
          hasSticky: true,
          scrollRange: { yStart: 400, yEnd: 2000 },
          tracks: [{ selector: '#story-ring', channels: ['strokeDashoffset'] }],
        },
      ],
    },
  });

  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].sectionIndex, 2);
  assert.equal(timeline[0].rangePct, '10% -> 50%');
  assert.equal(timeline[0].hasSticky, true);
  assert.deepEqual(timeline[0].tracks, [{ selector: '#story-ring', channels: ['strokeDashoffset'] }]);
  assert.deepEqual(timeline[0].scrollUniforms, ['uScroll', 'uProgress']);
  assert.equal(timeline[0].persistentCanvasActive, true);

  assert.equal(timeline[1].sectionIndex, 3);
  assert.equal(timeline[1].rangePct, '50% -> 100%');
  assert.deepEqual(timeline[1].tracks, [{ selector: '#finale-card', channels: ['opacity', 'transform'] }]);

  // Fallback to sections[] when dynamicSections is empty but persistent canvas + scroll uniforms exist
  const fallbackTimeline = buildScrollTimeline({
    docHeight: 2900,
    viewports: { desktop: { width: 1440, height: 900 } },
    fixedLayers: [{ selector: '#stage', hasCanvas: true }],
    sections: [
      { index: 1, label: 'Chapter 1', rect: { y: 0, height: 1000 }, hasSticky: false },
      { index: 2, label: 'Chapter 2', rect: { y: 1000, height: 1000 }, hasSticky: true },
    ],
    scroll: { maxScroll: 2000, dynamicSections: [] },
    gpu: { uniformCausality: { uScroll: { role: 'scroll' } } },
  });
  assert.equal(fallbackTimeline.length, 2);
  assert.equal(fallbackTimeline[0].rangePct, '0% -> 50%');
  assert.equal(fallbackTimeline[1].rangePct, '50% -> 100%');
  assert.equal(fallbackTimeline[1].persistentCanvasActive, true);
});

// ─── 3. diagnoseBuild() unit tests ────────────────────────────────────────────

test('diagnoseBuild surfaces root causes across all failure modes and caps prioritised output at 5', () => {
  // Blank page
  const blankRes = diagnoseBuild({ blankPageDetected: true });
  assert.equal(blankRes.diagnostics.length, 1);
  assert.equal(blankRes.diagnostics[0].category, 'runtimeHealth');
  assert.equal(blankRes.diagnostics[0].severity, 'high');
  assert.match(blankRes.diagnostics[0].symptom, /blank/i);

  // Black/inactive WebGL canvas
  const canvasRes = diagnoseBuild({
    site: { gpu: { shaders: [{ file: 'frag.glsl' }] } },
    gates: { interactivityAndPerf: { webglDraws: 0, medianFps: 60 } },
    blankCanvasDetected: true,
  });
  assert.ok(canvasRes.diagnostics.some((d) => d.category === 'performance' && /canvas|webgl/i.test(d.symptom)));

  // Console errors, external hotlinks, broken images, missing local fonts
  const healthRes = diagnoseBuild({
    gates: {
      visualAndSizing: {
        consoleErrors: ['TypeError: Cannot read properties of undefined'],
        externalRequests: ['https://cdn.example.com/hero.jpg'],
      },
    },
    brokenImages: 2,
    unloadedFonts: ['PP Neue Montreal', 'Sohne'],
  });
  const symptoms = healthRes.diagnostics.map((d) => d.symptom).join('\n');
  assert.match(symptoms, /console\/runtime error/i);
  assert.match(symptoms, /external network request/i);
  assert.match(symptoms, /2 visible <img>/i);
  assert.match(symptoms, /PP Neue Montreal/);

  // docHeight drift, static dynamic scroll, low FPS
  const motionPerfRes = diagnoseBuild({
    site: { docHeight: 4000 },
    docHeight: 2000,
    gates: {
      scrollChoreography: {
        checks: [{ sectionIndex: 2, label: 'Pinned Gallery', visualMotionDetected: false }],
      },
      interactivityAndPerf: { medianFps: 14, medianFrameMs: 71.4 },
    },
  });
  assert.ok(motionPerfRes.diagnostics.some((d) => d.category === 'structure' && /height drifted 50%/i.test(d.symptom)));
  assert.ok(motionPerfRes.diagnostics.some((d) => d.category === 'motion' && /appears static on scroll/i.test(d.symptom)));
  assert.ok(motionPerfRes.diagnostics.some((d) => d.category === 'performance' && /14 fps/i.test(d.symptom)));

  // Max-5 prioritisation cap (high severity ranked ahead of medium severity)
  const cappedRes = diagnoseBuild({
    site: { docHeight: 5000, gpu: { shaders: [{}] } },
    docHeight: 2500,
    brokenImages: 3,
    unloadedFonts: ['CustomDisplay'],
    blankPageDetected: true,
    blankCanvasDetected: true,
    gates: {
      visualAndSizing: {
        consoleErrors: ['ReferenceError: boom'],
        externalRequests: ['https://remote.invalid/a.png'],
        overflowPx: 48,
        mediaSizeMismatches: [
          { tag: 'img', selector: '#a', expected: { width: 300, height: 200 }, actual: { width: 100, height: 200 } },
        ],
        phraseMismatches: [{ selector: 'h1', expectedLines: 2, actualLines: 5 }],
        sections: [{ index: 1, label: 'Hero', matchScore: 62 }],
      },
      scrollChoreography: {
        checks: [{ sectionIndex: 2, label: 'Scroll', visualMotionDetected: false }],
      },
      interactivityAndPerf: { medianFps: 12, medianFrameMs: 83.3, webglDraws: 0 },
    },
  });
  assert.equal(cappedRes.diagnostics.length, 5, 'diagnostics must be capped at 5 items');
  assert.equal(cappedRes.nextFixes.length, 5, 'nextFixes must match capped diagnostics length');
  assert.ok(
    cappedRes.diagnostics.every((d) => d.severity === 'high'),
    'high-severity root causes must take priority over medium-severity items when capped at 5',
  );
});

// ─── 4. End-to-end browser integration test for v4.2 upgrades ─────────────────

async function startV42FixtureServer() {
  const widePng = await sharp({
    create: { width: 320, height: 140, channels: 4, background: { r: 56, g: 189, b: 248, alpha: 1 } },
  }).png().toBuffer();
  const squarePng = await sharp({
    create: { width: 140, height: 140, channels: 4, background: { r: 244, g: 114, b: 182, alpha: 1 } },
  }).png().toBuffer();
  const lazyPng = await sharp({
    create: { width: 280, height: 160, channels: 4, background: { r: 52, g: 211, b: 153, alpha: 1 } },
  }).png().toBuffer();

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>v4.2 Adaptive Engine Fixture</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b1120; color: #f8fafc; font-family: system-ui, sans-serif; }
  #intro-overlay {
    position: fixed; inset: 0; z-index: 9999; background: #000000;
  }
  section#hero {
    min-height: 440px; padding: 64px 48px; background: linear-gradient(135deg, #1e293b, #0f172a);
    display: flex; flex-direction: column; justify-content: center; gap: 16px;
  }
  #hero h1 { font-size: 52px; margin: 0; max-width: 620px; line-height: 1.1; }
  section#gallery {
    padding: 56px 48px; background: #111827;
  }
  .row { display: flex; gap: 24px; align-items: flex-start; }
  .card { padding: 12px; border-radius: 12px; background: #1f2937; }
  .wide-img { width: 320px; height: 140px; display: block; }
  .square-img { width: 140px; height: 140px; display: block; }
  section#scroll-stage {
    position: relative; height: 1500px; background: #0f172a;
  }
  .sticky-panel {
    position: sticky; top: 40px; height: 520px; display: grid; place-items: center;
  }
  #scroll-tile {
    width: 340px; height: 180px; border-radius: 14px; background: #1e293b;
    display: grid; place-items: center; font-size: 24px; font-weight: 700;
  }
  section#lazy-footer {
    min-height: 460px; padding: 56px 48px; background: #0c1425;
  }
  #lazy-slot { min-height: 180px; margin-top: 20px; }
</style>
</head>
<body>
  <div id="intro-overlay" aria-hidden="true"></div>
  <main>
    <section id="hero">
      <h1>Clean-Room Adaptive Verification</h1>
      <p>Waits past the 450ms black intro overlay before snapping settled state.</p>
    </section>

    <section id="gallery">
      <h2>Disambiguated Sibling Media</h2>
      <div class="row">
        <div class="card"><img class="wide-img" src="/wide.png" alt="Wide banner" /></div>
        <div class="card"><img class="square-img" src="/square.png" alt="Square badge" /></div>
      </div>
    </section>

    <section id="scroll-stage">
      <div class="sticky-panel">
        <div id="scroll-tile">Progress 0%</div>
      </div>
    </section>

    <section id="lazy-footer">
      <h2>Below-Fold Lazy Media</h2>
      <div id="lazy-slot"></div>
    </section>
  </main>
  <script>
    // 1. 450ms solid-black intro overlay removed after load
    window.addEventListener('load', () => {
      setTimeout(() => {
        const el = document.getElementById('intro-overlay');
        if (el) el.remove();
      }, 450);
    });

    // 2. Lenis presence + dynamic scroll + lazy below-fold image injection when scrollY > 400
    window.lenis = {
      scrollTo(y) {
        window.scrollTo({ top: y, behavior: 'instant' });
        window.dispatchEvent(new Event('scroll'));
      },
    };
    const stage = document.getElementById('scroll-stage');
    const tile = document.getElementById('scroll-tile');
    const lazySlot = document.getElementById('lazy-slot');
    let lazyInjected = false;

    function onScroll() {
      const r = stage.getBoundingClientRect();
      const p = Math.max(0, Math.min(1, -r.top / Math.max(1, stage.offsetHeight - window.innerHeight)));
      tile.style.transform = \`translate3d(\${(p * 110).toFixed(1)}px, 0, 0) scale(\${(1 + p * 0.22).toFixed(3)})\`;
      tile.style.backgroundColor = p > 0.45 ? '#0284c7' : '#1e293b';
      tile.textContent = \`Progress \${Math.round(p * 100)}%\`;

      if (!lazyInjected && window.scrollY > 400) {
        lazyInjected = true;
        const img = document.createElement('img');
        img.src = '/lazy-below.png';
        img.alt = 'Lazy revealed card';
        img.style.width = '280px';
        img.style.height = '160px';
        img.style.display = 'block';
        lazySlot.appendChild(img);
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  </script>
</body>
</html>`;

  const srv = createServer((req, res) => {
    if (req.url === '/wide.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(widePng);
    }
    if (req.url === '/square.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(squarePng);
    }
    if (req.url === '/lazy-below.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(lazyPng);
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${srv.address().port}/`,
    close: () => new Promise((r) => srv.close(r)),
  };
}

test('v4.2 end-to-end: settled intro wait, :nth-of-type media disambiguation, scroll-synced lazy image download, modal-safe SmoothScroll, 6-category scorecard, and compact inspect views', async () => {
  const srv = await startV42FixtureServer();
  const tmp = await mkdtemp(join(tmpdir(), 'wre-v42-e2e-'));
  try {
    const wreDir = join(tmp, '.wre');
    const appDir = join(tmp, 'app');
    const verifyDir = join(tmp, 'verify');

    // 1. Capture site (waits past 450ms black intro overlay, disambiguates sibling imgs, discovers lazy img on scroll)
    await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'capture-site.mjs'),
      srv.url,
      '--allow-local',
      '--no-mobile',
      '--out',
      wreDir,
    ]);

    const site = JSON.parse(await readFile(join(wreDir, 'site.json'), 'utf8'));
    assert.equal(site.version, '4.2');
    assert.ok(site.captureTiming, 'site.json should record captureTiming');
    assert.ok(site.captureTiming.settledAtMs >= 350, `expected settledAtMs >= 350ms, got ${site.captureTiming.settledAtMs}`);
    assert.equal(site.captureTiming.blankDetected, true, 'should detect initial solid-black intro overlay');
    assert.equal(site.captureTiming.stable, true, 'should wait until settled non-blank frame');

    assert.equal(site.architecture.strategy, 'scroll-choreography');
    assert.ok(site.architecture.risks.includes('lenis-smooth-scroll'));
    assert.ok(site.architecture.risks.includes('lazy-below-fold-images'));
    assert.ok(Array.isArray(site.scroll.timeline) && site.scroll.timeline.length >= 1, 'should synthesize scroll timeline');

    // Sibling <img> selectors disambiguated via :nth-of-type()
    const imgSizes = site.assets.mediaSizes.filter((m) => m.tag === 'img');
    assert.ok(imgSizes.length >= 2, `expected >=2 img mediaSizes, got ${imgSizes.length}`);
    assert.ok(
      imgSizes.some((m) => m.selector.includes(':nth-of-type(1)')) &&
        imgSizes.some((m) => m.selector.includes(':nth-of-type(2)')),
      `expected :nth-of-type disambiguation on sibling wrappers, got ${JSON.stringify(imgSizes.map((m) => m.selector))}`,
    );

    // Below-fold lazy image discovered on scroll and downloaded locally
    assert.ok(site.assets.lazyImagesDiscovered >= 1, `expected lazyImagesDiscovered >= 1, got ${site.assets.lazyImagesDiscovered}`);
    const savedLazy = site.assets.images.find((i) => i.url.includes('/lazy-below.png'));
    assert.ok(savedLazy && savedLazy.file, 'lazy-below.png should be downloaded into saved images');
    assert.equal(existsSync(join(wreDir, savedLazy.file)), true, 'downloaded lazy image file must exist on disk');

    // 2. Scaffold emits v4.2 build-plan.json with architecture block and modal-safe SmoothScroll.tsx
    await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'scaffold.mjs'),
      '--dir',
      wreDir,
      '--out',
      appDir,
    ]);
    const buildPlan = JSON.parse(await readFile(join(wreDir, 'build-plan.json'), 'utf8'));
    assert.equal(buildPlan.version, '4.2');
    assert.equal(buildPlan.architecture.strategy, 'scroll-choreography');
    assert.equal(buildPlan.architecture.stageFirst, false);
    assert.equal(buildPlan.architecture.independentSectionRebuild, true);
    assert.ok(typeof buildPlan.architecture.guidance === 'string' && buildPlan.architecture.guidance.length > 10);

    const smoothPath = join(appDir, 'src', 'components', 'SmoothScroll.tsx');
    assert.equal(existsSync(smoothPath), true, 'SmoothScroll.tsx must be emitted when hasLenis is true');
    const smoothSrc = await readFile(smoothPath, 'utf8');
    assert.match(smoothSrc, /overflowY/, 'SmoothScroll.tsx must inspect inner element overflowY');
    assert.match(smoothSrc, /scrollHeight\s*>\s*el\.clientHeight/, 'SmoothScroll.tsx must guard inner scrollable containers');
    assert.match(smoothSrc, /canScrollUp\s*\|\|\s*canScrollDown/, 'SmoothScroll.tsx must allow native scroll inside scrollable containers');

    // 3. Verify matches settled frame (READY, high match, 0 sibling media false positives, 6-category scorecard)
    await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'verify.mjs'),
      srv.url,
      '--wre',
      wreDir,
      '--out',
      verifyDir,
    ]);
    const report = JSON.parse(await readFile(join(verifyDir, 'report.json'), 'utf8'));
    assert.equal(report.version, '4.2');
    assert.equal(report.verdict, 'READY', `expected READY verdict, got diagnostics: ${JSON.stringify(report.diagnostics)}`);
    assert.ok(report.gates.visualAndSizing.avgSectionMatch >= 85, `expected high settled match >=85%, got ${report.gates.visualAndSizing.avgSectionMatch}`);
    assert.equal(
      report.gates.visualAndSizing.mediaSizeMismatches.length,
      0,
      `expected 0 false-positive mediaSizeMismatches, got ${JSON.stringify(report.gates.visualAndSizing.mediaSizeMismatches)}`,
    );
    assert.ok(Array.isArray(report.diagnostics));

    for (const key of ['structure', 'typography', 'visual', 'motion', 'runtimeHealth', 'performance']) {
      assert.ok(report.scorecard && report.scorecard[key], `missing scorecard category ${key}`);
      assert.equal(typeof report.scorecard[key].score, 'number', `scorecard.${key}.score must be numeric`);
    }

    // 4. Inspect plan, scroll, and diff all exit 0, stay <=80 lines, and show v4.2 sections
    const { stdout: planOut } = await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'inspect.mjs'),
      'plan',
      '--dir',
      wreDir,
    ]);
    assert.ok(planOut.trim().split('\n').length <= 80, 'inspect plan must be <=80 lines');
    assert.match(planOut, /Strategy:\s*scroll-choreography/);
    assert.match(planOut, /StageFirst:/);
    assert.match(planOut, /Guidance:/);

    const { stdout: scrollOut } = await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'inspect.mjs'),
      'scroll',
      '--dir',
      wreDir,
    ]);
    assert.ok(scrollOut.trim().split('\n').length <= 80, 'inspect scroll must be <=80 lines');
    assert.match(scrollOut, /Scroll Timeline:/);
    assert.match(scrollOut, /\d+%\s*->\s*\d+%/);

    const { stdout: diffOut } = await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'inspect.mjs'),
      'diff',
      '--dir',
      verifyDir,
    ]);
    assert.ok(diffOut.trim().split('\n').length <= 80, 'inspect diff must be <=80 lines');
    assert.match(diffOut, /Scorecard:\s*Structure=.*Typography=.*Visual=.*Motion=.*Health=.*Perf=/);
  } finally {
    await srv.close();
    await rm(tmp, { recursive: true, force: true });
    await shutdownDaemon();
  }
});
