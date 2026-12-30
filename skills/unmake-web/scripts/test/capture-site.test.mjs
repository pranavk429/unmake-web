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
import { shutdownDaemon } from '../lib/browser.mjs';

const execFileAsync = promisify(execFile);
const SCRIPTS_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CAPTURE_SITE = join(SCRIPTS_DIR, 'capture-site.mjs');

const DYNAMIC_SITE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>unmake-web v4 Dynamic Scroll & Shader Fixture</title>
<style>
  :root { --brand: #38bdf8; --bg: #080b12; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; }
  header {
    position: sticky; top: 0; z-index: 20; height: 64px;
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 40px; background: rgba(8,11,18,0.85); backdrop-filter: blur(12px);
    border-bottom: 1px solid rgba(255,255,255,0.08);
  }
  .cta-btn {
    padding: 10px 20px; border-radius: 999px; border: 1px solid #38bdf8;
    background: #0f172a; color: #f8fafc; font-weight: 600; cursor: pointer;
    transition: background-color 180ms ease, transform 180ms ease;
  }
  .cta-btn:hover { background: #38bdf8; color: #080b12; transform: translateY(-2px); }
  .cta-btn:active { background: #0284c7; transform: scale(0.96); }

  #hero {
    padding: 80px 40px; display: flex; align-items: center; justify-content: space-between; gap: 40px;
    min-height: 460px;
  }
  #hero h1 { font-size: 56px; line-height: 1.08; letter-spacing: -0.03em; margin: 0 0 16px; max-width: 560px; }
  #hero-illo { width: 240px; height: 120px; color: rgb(56, 189, 248); flex-shrink: 0; }

  #scroll-showcase { position: relative; height: 1800px; background: #0c1220; }
  .sticky-stage {
    position: sticky; top: 64px; height: calc(100vh - 64px);
    display: flex; align-items: center; justify-content: center; gap: 36px; padding: 32px;
  }
  #morph-card {
    width: 340px; height: 220px; border-radius: 12px; background: #1e293b;
    display: grid; place-items: center; font-size: 22px; font-weight: 700;
  }
  #scroll-svg { width: 160px; height: 160px; }
  #scroll-canvas { width: 260px; height: 200px; border-radius: 14px; display: block; }

  #bento { padding: 72px 40px; }
  .bento-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
  .bento-card { background: #111827; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 24px; min-height: 180px; }
  .bento-wide { grid-column: span 2; }

  footer { padding: 48px 40px; border-top: 1px solid rgba(255,255,255,0.08); }
  [role="tablist"] { display: inline-flex; gap: 8px; }
  [role="tab"] { padding: 8px 16px; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #cbd5e1; cursor: pointer; }
  [role="tab"][aria-selected="true"] { background: #38bdf8; color: #080b12; }
</style>
</head>
<body>
  <header>
    <strong>UnmakeWeb v4</strong>
    <button id="nav-cta" class="cta-btn" type="button">Get Started</button>
  </header>
  <main>
    <section id="hero">
      <div>
        <h1>Reverse Engineer Dynamic Scroll Websites</h1>
        <p>Exact fonts, locked illustration sizes, and real scroll choreography.</p>
      </div>
      <svg id="hero-illo" viewBox="0 0 200 100" aria-label="Hero Illustration">
        <rect x="10" y="10" width="180" height="80" rx="20" fill="currentColor" opacity="0.22" />
        <circle cx="100" cy="50" r="28" fill="currentColor" />
      </svg>
    </section>

    <section id="scroll-showcase">
      <div class="sticky-stage">
        <div id="morph-card">Scroll Progress: 0%</div>
        <svg id="scroll-svg" viewBox="0 0 120 120">
          <circle id="scroll-ring" cx="60" cy="60" r="46" fill="none" stroke="#38bdf8" stroke-width="8" stroke-dasharray="289" stroke-dashoffset="289" />
        </svg>
        <canvas id="scroll-canvas" width="260" height="200"></canvas>
      </div>
    </section>

    <section id="bento">
      <h2>Bento Features</h2>
      <div class="bento-grid">
        <article class="bento-card bento-wide"><h3>Wide Span 2</h3><p>Hero bento tile</p></article>
        <article class="bento-card"><h3>Compact 1</h3><p>Side tile</p></article>
        <article class="bento-card"><h3>Compact 2</h3><p>Bottom tile</p></article>
      </div>
    </section>
  </main>
  <footer>
    <div role="tablist" aria-label="Footer modes">
      <button role="tab" aria-selected="true" type="button">Design</button>
      <button role="tab" aria-selected="false" type="button">Shaders</button>
    </div>
  </footer>
  <script>
    // Mock ScrollTrigger metadata so white-box GSAP introspection is verified too
    window.ScrollTrigger = {
      getAll: () => [{
        trigger: document.getElementById('scroll-showcase'),
        start: 520,
        end: 2100,
        pin: true,
        vars: { scrub: 0.6 },
        animation: null,
      }],
      update: () => {},
    };

    const section = document.getElementById('scroll-showcase');
    const card = document.getElementById('morph-card');
    const ring = document.getElementById('scroll-ring');
    const canvas = document.getElementById('scroll-canvas');
    const gl = canvas.getContext('webgl2');

    let scrollProg = 0;
    function updateScroll() {
      const r = section.getBoundingClientRect();
      const span = Math.max(1, section.offsetHeight - window.innerHeight);
      scrollProg = Math.max(0, Math.min(1, -r.top / span));
      card.style.transform = \`translate3d(\${(scrollProg * 60).toFixed(1)}px, \${(-scrollProg * 30).toFixed(1)}px, 0) scale(\${(1 + scrollProg * 0.18).toFixed(3)})\`;
      card.style.borderRadius = \`\${Math.round(12 + scrollProg * 36)}px\`;
      card.style.backgroundColor = scrollProg > 0.5 ? 'rgb(14, 116, 144)' : 'rgb(30, 41, 59)';
      card.textContent = \`Scroll Progress: \${Math.round(scrollProg * 100)}%\`;
      ring.style.strokeDashoffset = String(Math.round(289 * (1 - scrollProg)));
    }
    window.addEventListener('scroll', updateScroll, { passive: true });
    updateScroll();

    if (gl) {
      const vs = \`#version 300 es
        in vec2 aPos; out vec2 vUv;
        void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }\`;
      const fs = \`#version 300 es
        precision highp float; in vec2 vUv;
        uniform float uTime; uniform float uScroll; uniform mat4 uModel;
        out vec4 outColor;
        void main() {
          float band = 0.5 + 0.5 * sin(vUv.x * 8.0 + uScroll * 6.2831 + uTime * 1.2 + uModel[0][0] * 0.001);
          outColor = vec4(0.1 + uScroll * 0.7, 0.3 + band * 0.5, 0.9 - uScroll * 0.4, 1.0);
        }\`;
      const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); return sh; };
      const p = gl.createProgram();
      gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(p, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const uTime = gl.getUniformLocation(p, 'uTime');
      const uScroll = gl.getUniformLocation(p, 'uScroll');
      const uModel = gl.getUniformLocation(p, 'uModel');
      const ident = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
      const t0 = performance.now();
      (function tick(now) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(p);
        gl.uniform1f(uTime, (now - t0) * 0.001);
        gl.uniform1f(uScroll, scrollProg);
        gl.uniformMatrix4fv(uModel, false, ident);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        requestAnimationFrame(tick);
      })(performance.now());
    }

    document.querySelectorAll('[role="tab"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[role="tab"]').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      });
    });
  </script>
</body>
</html>`;

async function startFixture() {
  const srv = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(DYNAMIC_SITE_HTML);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}/`, close: () => new Promise((r) => srv.close(r)) };
}

test('capture-site v4 performs single-pass extraction: 4-sensor scroll storyboards, GSAP metadata, SVG self-containment, bento geometry, WebGL scroll causality, and 0ms hover states', async () => {
  const fixture = await startFixture();
  const tmp = await mkdtemp(join(tmpdir(), 'wre-v4-cap-'));
  try {
    // 1. SSRF guard blocks localhost by default
    await assert.rejects(
      execFileAsync(process.execPath, [CAPTURE_SITE, fixture.url, '--out', join(tmp, 'ssrf')]),
      /Blocked private\/local host/,
    );

    // 2. Single-pass full-site capture
    const outDir = join(tmp, '.wre');
    const t0 = performance.now();
    await execFileAsync(process.execPath, [CAPTURE_SITE, fixture.url, '--allow-local', '--out', outDir]);
    const elapsedMs = performance.now() - t0;

    assert.ok(elapsedMs < 15000, `single-pass capture should be fast (<15s), took ${elapsedMs.toFixed(0)}ms`);
    assert.equal(existsSync(join(outDir, 'site.json')), true);
    assert.equal(existsSync(join(outDir, 'reference', 'desktop.png')), true);
    assert.equal(existsSync(join(outDir, 'reference', 'mobile.png')), true);

    const site = JSON.parse(await readFile(join(outDir, 'site.json'), 'utf8'));
    assert.ok(/^4\.\d+/.test(site.version), `expected v4.x version, got ${site.version}`);
    assert.ok(site.sections.length >= 4, `expected >=4 sections, got ${site.sections.length}`);

    // Geometry-locked DOM preserves width/height/gridColumn & never collapses asymmetric bento cards
    const bentoSec = site.sections.find((s) => /bento/i.test(`${s.label} ${s.selector}`));
    assert.ok(bentoSec, 'should detect bento section');
    const bentoTree = JSON.parse(await readFile(join(outDir, bentoSec.domFile), 'utf8'));
    const bentoJson = JSON.stringify(bentoTree);
    assert.match(bentoJson, /span 2/, 'bento card gridColumn span 2 must be preserved');
    assert.ok(!bentoJson.includes('"kind":"repeat"'), 'asymmetric bento cards must not be collapsed into uniform repeat');

    // Self-contained SVG illustration keeps exact rendered 240x120 and bakes currentColor
    const heroSvg = site.assets.svgs.find((s) => s.id === 'hero-illo' || s.width === 240);
    assert.ok(heroSvg, 'should extract hero-illo SVG');
    const svgContent = await readFile(join(outDir, heroSvg.file), 'utf8');
    assert.match(svgContent, /width="240"/);
    assert.match(svgContent, /height="120"/);
    assert.ok(!svgContent.includes('currentColor'), 'baked SVG should replace currentColor');

    // 4-Sensor Scroll Choreography Engine: GSAP + dynamic scroll tracks + visual storyboard + WebGL scroll uniform
    assert.ok(site.scroll.gsapTriggers.length >= 1, 'should introspect window.ScrollTrigger');
    assert.ok(site.scroll.dynamicSections.length >= 1, 'should detect dynamic scroll showcase section');
    const dynSec = site.scroll.dynamicSections[0];
    assert.equal(existsSync(join(outDir, dynSec.storyboardFile)), true, 'should render visual scroll storyboard PNG');
    assert.ok(dynSec.tracks.some((t) => t.channels.includes('borderRadius') || t.channels.includes('transform') || t.channels.includes('strokeDashoffset')));

    // Multi-pass GPU + scroll uniform causality
    assert.ok(site.gpu.shaders.length >= 1, 'should extract WebGL2 shaders');
    assert.equal(site.gpu.uniformCausality.uScroll.role, 'scroll', 'should tag uScroll as scroll-driven');

    // 0ms CSS.forcePseudoState interactive states captured on nav CTA
    const hoverItem = site.interactiveStates.find((x) => x.selector.includes('nav-cta') || x.hover?.backgroundColor);
    assert.ok(hoverItem && hoverItem.hover.backgroundColor, 'should capture 0ms :hover backgroundColor diff');
  } finally {
    await fixture.close();
    await rm(tmp, { recursive: true, force: true });
    await shutdownDaemon();
  }
});

const COMPLEX_SPA_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>v4.1 Complex SPA & Nested Scroll Fixture</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #070a12; color: #f8fafc; font-family: system-ui, sans-serif; }
  #fixed-stage { position: fixed; inset: 0; z-index: 1; pointer-events: none; }
  #fixed-stage canvas { width: 100%; height: 100%; display: block; }
  #fixed-hud {
    position: fixed; top: 16px; right: 20px; z-index: 50;
    padding: 10px 16px; border-radius: 999px; background: rgba(15,23,42,0.85);
    display: flex; gap: 10px; align-items: center;
  }
  .spa-btn {
    padding: 8px 14px; border-radius: 999px; border: 1px solid #38bdf8;
    background: #0f172a; color: #f8fafc; cursor: pointer;
  }
  .spa-btn:hover { background: #38bdf8; color: #070a12; }
  #wrapper-sibling { height: 60px; padding: 16px 32px; position: relative; z-index: 5; }
  #main-content { position: relative; z-index: 5; }
  #main-content > section { height: 820px; padding: 64px 48px; border-bottom: 1px solid rgba(255,255,255,0.08); }
</style>
</head>
<body>
  <div id="fixed-stage" aria-label="Persistent 3D Stage"><canvas width="400" height="300"></canvas></div>
  <nav id="fixed-hud" aria-label="Floating HUD">
    <button id="ephemeral-btn" class="spa-btn" type="button">Hydrating CTA</button>
    <button id="stable-cta" class="spa-btn" type="button">Explore</button>
  </nav>
  <main>
    <div id="wrapper-sibling">Announcement Ribbon</div>
    <div id="main-content">
      <section id="chap-1"><h1>Chapter One</h1><p>Nested inside giant main-content wrapper.</p></section>
      <section id="chap-2"><h2>Chapter Two</h2><p>Second unwrapped section.</p></section>
      <section id="chap-3"><h2>Chapter Three</h2><p>Third unwrapped section.</p></section>
      <section id="chap-4"><h2>Chapter Four</h2><p>Fourth unwrapped section.</p></section>
    </div>
  </main>
  <script>
    // Trigger rich-media network fetches (3D glb, ktx2 texture, Rive)
    fetch('/assets/scene.glb').catch(() => {});
    fetch('/assets/hero.ktx2').catch(() => {});
    fetch('/assets/anim.riv').catch(() => {});

    // Simulate SPA hydration replacing/removing a DOM node mid-CDP capture
    new MutationObserver(() => {
      const el = document.getElementById('ephemeral-btn');
      if (el) el.remove();
    }).observe(document.head, { childList: true });
  </script>
</body>
</html>`;

async function startSpaFixture() {
  const srv = createServer((req, res) => {
    if (req.url === '/assets/scene.glb') {
      res.writeHead(200, { 'Content-Type': 'model/gltf-binary' });
      return res.end(Buffer.from('glTF'));
    }
    if (req.url === '/assets/hero.ktx2') {
      res.writeHead(200, { 'Content-Type': 'image/ktx2' });
      return res.end(Buffer.from('KTX2'));
    }
    if (req.url === '/assets/anim.riv') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(Buffer.from('RIVE'));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(COMPLEX_SPA_HTML);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}/`, close: () => new Promise((r) => srv.close(r)) };
}

test('capture-site v4.1 unwraps giant nested section wrappers, survives SPA DOM node removal, catalogs fixedLayers and richMedia', async () => {
  const fixture = await startSpaFixture();
  const tmp = await mkdtemp(join(tmpdir(), 'wre-v41-spa-'));
  try {
    const outDir = join(tmp, '.wre');
    await execFileAsync(process.execPath, [CAPTURE_SITE, fixture.url, '--allow-local', '--no-mobile', '--no-assets', '--out', outDir]);

    const site = JSON.parse(await readFile(join(outDir, 'site.json'), 'utf8'));
    assert.ok(/^4\.\d+/.test(site.version), `expected v4.x version, got ${site.version}`);

    // 1. Recursive section unwrapping: all 4 nested <section>s inside #main-content must be unwrapped
    const secIds = site.sections.map((s) => s.selector);
    for (const id of ['#chap-1', '#chap-2', '#chap-3', '#chap-4']) {
      assert.ok(secIds.includes(id), `expected unwrapped section ${id} in ${JSON.stringify(secIds)}`);
    }

    // 2. CDP resilience: ephemeral-btn disappeared mid-capture without crashing, and stable-cta hover was captured
    const stableHover = site.interactiveStates.find((x) => x.selector.includes('stable-cta'));
    assert.ok(stableHover?.hover?.backgroundColor, 'expected stable-cta hover state after surviving ephemeral node removal');

    // 3. Fixed-layer catalog
    assert.ok(Array.isArray(site.fixedLayers) && site.fixedLayers.length >= 2, `expected >=2 fixedLayers, got ${JSON.stringify(site.fixedLayers)}`);
    const stage = site.fixedLayers.find((f) => f.selector === '#fixed-stage');
    assert.ok(stage && stage.hasCanvas === true, 'expected #fixed-stage fixed layer with hasCanvas=true');
    const hud = site.fixedLayers.find((f) => f.selector === '#fixed-hud');
    assert.ok(hud && Number(hud.zIndex) === 50, 'expected #fixed-hud fixed layer with zIndex=50');

    // 4. Passive rich-media network catalog
    assert.ok(Array.isArray(site.assets.richMedia), 'expected assets.richMedia array');
    const kinds = new Set(site.assets.richMedia.map((m) => m.kind));
    assert.ok(kinds.has('glb'), `expected glb in richMedia: ${JSON.stringify(site.assets.richMedia)}`);
    assert.ok(kinds.has('ktx2'), `expected ktx2 in richMedia: ${JSON.stringify(site.assets.richMedia)}`);
    assert.ok(kinds.has('rive'), `expected rive in richMedia: ${JSON.stringify(site.assets.richMedia)}`);

    // 5. references.desktopFullPage explicitly recorded
    assert.equal(site.references.desktopFullPage, true);
  } finally {
    await fixture.close();
    await rm(tmp, { recursive: true, force: true });
    await shutdownDaemon();
  }
});
