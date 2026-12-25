#!/usr/bin/env node
// Zero-Token In-Browser GPU Inverse Shader Solver for unmake-web v2.0 (by Pranav / @pranavk429).
// Supports:
//   1. Multi-component IR batch tuning (--all or default .wre/components/index.json) in ONE browser session
//   2. Single-component IR tuning (--ir .wre/components/<slug>.ir.json)
//   3. Live custom-shader tuning (--serve <dir> or --url http://localhost:3000 --tune key:lo:hi,...)
// Zero ML weights. Zero new dependencies. Zero LLM tokens per iteration.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { launchBrowser } from './lib/browser.mjs';
import { fail, parseHttpUrl, readJson, round, writeJson } from './lib/common.mjs';
import { createDefaultIr } from './lib/ir.mjs';
import { buildArchetypeFragmentShader, FULLSCREEN_VERTEX_GLSL } from './lib/shader-kernels.mjs';
import { serveDirectory } from './lib/static-server.mjs';

const HELP = `Usage: node autotune.mjs [options]

Zero-token in-browser WebGL2 inverse optimizer for unmake-web v2.0.
Solves continuous optical/shader floats in ~1-3s per component directly against reference pixels
and updates .wre/components/*.ir.json in place.

Options:
  --ir <path>         Tune one specific Component IR JSON
  --all               Tune all tunable Component IRs in .wre/components/index.json (default if --ir omitted)
  --dir <dir>         WRE root directory (default: .wre)
  --serve <dir>       Live custom-shader mode: serve <dir> and tune window.renderAt(t, params)
  --url <httpUrl>     Live custom-shader mode against a running local dev server (e.g. http://localhost:3000)
  --entry <file>      Entry HTML file for --serve (default: preview.html)
  --selector <css>    Canvas/component selector in live mode (default: [data-uui-target] canvas or canvas)
  --tune <spec>       Comma-separated param ranges for live mode: key:lo:hi[:init],...
  --ref-image <png>   Explicit reference PNG
  --size <px>         Optimization grid size (default: 128)
  --evals <n>         Max GPU evaluations per component (default: 160)
  -h, --help          Show this help
`;

const { values } = parseArgs({
  options: {
    ir: { type: 'string' },
    all: { type: 'boolean', default: false },
    dir: { type: 'string', default: '.wre' },
    serve: { type: 'string' },
    url: { type: 'string' },
    entry: { type: 'string', default: 'preview.html' },
    selector: { type: 'string' },
    tune: { type: 'string' },
    'ref-image': { type: 'string' },
    size: { type: 'string', default: '128' },
    evals: { type: 'string', default: '160' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const wreDir = resolve(values.dir);

// ─── MODE A: LIVE CUSTOM-SHADER TUNING (--serve <dir> or --url <httpUrl> + --tune) ───
if (values.serve || values.url) {
  if (!values.tune) fail('Live custom-shader mode requires --tune key:lo:hi[:init],...');
  const tuneSpecs = values.tune
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [key, loS, hiS, initS] = entry.split(':');
      const lo = Number(loS);
      const hi = Number(hiS);
      const init = initS !== undefined ? Number(initS) : (lo + hi) / 2;
      if (!key || !Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
        fail(`Invalid --tune entry "${entry}". Expected key:lo:hi[:init]`);
      }
      return { key, lo, hi, init };
    });

  let refImg = values['ref-image'] ? resolve(values['ref-image']) : null;
  if (!refImg && existsSync(join(wreDir, 'reference', 'desktop.png'))) {
    refImg = join(wreDir, 'reference', 'desktop.png');
  }
  if (!refImg || !existsSync(refImg)) fail('No reference image found for live autotune. Pass --ref-image <png>.');

  const grid = Math.min(192, Math.max(64, Number(values.size) || 96));
  const budget = Math.min(200, Math.max(24, Number(values.evals) || 80));
  const targetArr = Array.from(
    await sharp(refImg, { limitInputPixels: false }).resize(grid, grid, { fit: 'fill' }).ensureAlpha().raw().toBuffer(),
  );

  const srv = values.serve ? await serveDirectory(values.serve, values.entry) : null;
  const liveUrl = parseHttpUrl(srv ? srv.url : values.url, 'Preview URL');
  const t0 = Date.now();
  const browser = await launchBrowser();
  let liveRes;
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(liveUrl.href, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(250);
    liveRes = await page.evaluate(
      async ({ targetPixels, W, H, specs, maxEvals: cap, sel }) => {
        if (typeof window.renderAt !== 'function') {
          return { error: 'Target page does not expose window.renderAt(t, params)' };
        }
        const host = sel ? document.querySelector(sel) : null;
        const canvas =
          (host?.tagName === 'CANVAS' ? host : host?.querySelector?.('canvas')) ||
          document.querySelector('[data-uui-target] canvas') ||
          document.querySelector('canvas');
        if (!canvas) return { error: 'No <canvas> found for zero-IPC live autotune' };
        const off = document.createElement('canvas');
        off.width = W;
        off.height = H;
        const ctx2 = off.getContext('2d', { willReadFrequently: true });
        const tgt = new Uint8Array(targetPixels);

        const evalVec = async (vec) => {
          const params = {};
          for (let i = 0; i < specs.length; i++) params[specs[i].key] = vec[i];
          await window.renderAt(0, params);
          ctx2.clearRect(0, 0, W, H);
          ctx2.drawImage(canvas, 0, 0, W, H);
          const px = ctx2.getImageData(0, 0, W, H).data;
          let sum = 0;
          for (let i = 0; i < px.length; i += 4) {
            sum += Math.abs(px[i] - tgt[i]) + Math.abs(px[i + 1] - tgt[i + 1]) + Math.abs(px[i + 2] - tgt[i + 2]);
          }
          return sum / (3 * W * H * 255);
        };

        let seed = 9001;
        const rand = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        const initVec = specs.map((s) => Math.min(s.hi, Math.max(s.lo, s.init)));
        const lossBefore = await evalVec(initVec);
        let bestVec = [...initVec];
        let bestLoss = lossBefore;
        let evals = 1;

        const lhs = Math.min(Math.max(12, Math.floor(cap * 0.35)), cap - 1);
        for (let i = 0; i < lhs && evals < cap; i++) {
          const c = specs.map((s) => s.lo + rand() * (s.hi - s.lo));
          const l = await evalVec(c);
          evals += 1;
          if (l < bestLoss) {
            bestLoss = l;
            bestVec = c;
          }
        }
        const steps = specs.map((s) => (s.hi - s.lo) * 0.22);
        while (evals < cap) {
          let imp = false;
          for (let d = 0; d < specs.length && evals < cap; d++) {
            for (const dir of [-1, 1]) {
              if (evals >= cap) break;
              const nv = Math.min(specs[d].hi, Math.max(specs[d].lo, bestVec[d] + dir * steps[d]));
              if (Math.abs(nv - bestVec[d]) < 1e-6) continue;
              const c = [...bestVec];
              c[d] = nv;
              const l = await evalVec(c);
              evals += 1;
              if (l < bestLoss - 1e-5) {
                bestLoss = l;
                bestVec = c;
                imp = true;
                break;
              }
            }
          }
          if (!imp) {
            for (let d = 0; d < specs.length; d++) steps[d] *= 0.5;
            if (steps.every((st, idx) => st < (specs[idx].hi - specs[idx].lo) * 0.008)) break;
          }
        }
        const bestParams = {};
        for (let i = 0; i < specs.length; i++) bestParams[specs[i].key] = Math.round(bestVec[i] * 10000) / 10000;
        return { lossBefore, lossAfter: bestLoss, evals, bestParams };
      },
      { targetPixels: targetArr, W: grid, H: grid, specs: tuneSpecs, maxEvals: budget, sel: values.selector || null },
    );
  } finally {
    await browser.close();
    if (srv) await srv.close();
  }
  if (liveRes?.error) fail(`Live autotune failed: ${liveRes.error}`);
  const out = {
    mode: 'live-custom-shader',
    elapsedMs: Date.now() - t0,
    evals: liveRes.evals,
    lossBefore: round(liveRes.lossBefore, 4),
    lossAfter: round(liveRes.lossAfter, 4),
    bestParams: liveRes.bestParams,
  };
  await writeJson(join(wreDir, 'autotune-live.json'), out);
  console.log(`Live-tuned custom shader in ${out.elapsedMs}ms (${out.evals} evals, 0 LLM tokens)`);
  console.log(`- L1 loss: ${out.lossBefore} -> ${out.lossAfter}`);
  console.log(`- Best params: ${JSON.stringify(out.bestParams)}`);
  process.exit(0);
}

// ─── MODE B: IR ARCHETYPE GPU INVERSE SOLVER (SINGLE OR MULTI-COMPONENT SITE BATCH) ───
const irPaths = [];
if (values.ir) {
  irPaths.push(resolve(values.ir));
} else {
  const indexPath = join(wreDir, 'components', 'index.json');
  if (existsSync(indexPath)) {
    const idx = await readJson(indexPath);
    for (const c of idx.components || []) {
      const p = join(wreDir, 'components', c.irFile);
      if (existsSync(p)) irPaths.push(p);
    }
  }
}

if (irPaths.length === 0) {
  console.log(`No Component IRs found in ${join(wreDir, 'components')}. Run capture.mjs / forensics.mjs first, or pass --ir <path>.`);
  process.exit(0);
}

const gridSize = Math.min(256, Math.max(64, Number(values.size) || 128));
const maxEvals = Math.min(600, Math.max(40, Number(values.evals) || 160));

const buildParamSpecs = (archetype, ir) => {
  const map = {
    'liquid-glass': [
      { key: 'refraction', path: ['optics', 'refraction'], lo: 0.005, hi: 0.16, init: ir.optics.refraction },
      { key: 'dispersion', path: ['optics', 'dispersion'], lo: 0.0, hi: 0.45, init: ir.optics.dispersion },
      { key: 'bevelWidth', path: ['geometry', 'bevelWidth'], lo: 4, hi: Math.min(60, gridSize * 0.4), init: ir.geometry.bevelWidth },
      { key: 'bevelExponent', path: ['optics', 'bevelExponent'], lo: 0.6, hi: 3.2, init: ir.optics.bevelExponent },
      { key: 'rimIntensity', path: ['optics', 'rimIntensity'], lo: 0.05, hi: 1.2, init: ir.optics.rimIntensity },
      { key: 'fresnelPower', path: ['optics', 'fresnelPower'], lo: 1.2, hi: 5.0, init: ir.optics.fresnelPower },
    ],
    'liquid-metal': [
      { key: 'iridescence', path: ['optics', 'iridescence'], lo: 0.0, hi: 1.0, init: ir.optics.iridescence },
      { key: 'rippleScale', path: ['optics', 'rippleScale'], lo: 1.0, hi: 16.0, init: ir.optics.rippleScale },
      { key: 'darkHorizon', path: ['optics', 'darkHorizon'], lo: 0.1, hi: 0.96, init: ir.optics.darkHorizon },
      { key: 'keyAngle', path: ['optics', 'keyAngle'], lo: -1.57, hi: 1.57, init: ir.optics.keyAngle },
      { key: 'keySharpness', path: ['optics', 'keySharpness'], lo: 2.0, hi: 18.0, init: ir.optics.keySharpness },
      { key: 'contrast', path: ['optics', 'contrast'], lo: 0.45, hi: 2.0, init: ir.optics.contrast },
      { key: 'metalness', path: ['optics', 'metalness'], lo: 0.2, hi: 1.4, init: ir.optics.metalness },
    ],
    'fluid-sim': [
      { key: 'rippleScale', path: ['optics', 'rippleScale'], lo: 1.0, hi: 14.0, init: ir.optics.rippleScale },
      { key: 'curl', path: ['optics', 'curl'], lo: 0.2, hi: 3.2, init: ir.optics.curl },
      { key: 'bloom', path: ['optics', 'bloom'], lo: 0.0, hi: 1.2, init: ir.optics.bloom },
      { key: 'speed', path: ['optics', 'speed'], lo: 0.1, hi: 3.5, init: ir.optics.speed },
    ],
    'aurora-mesh': [
      { key: 'bloom', path: ['optics', 'bloom'], lo: 0.0, hi: 1.2, init: ir.optics.bloom },
      { key: 'grain', path: ['optics', 'grain'], lo: 0.0, hi: 0.12, init: ir.optics.grain },
      { key: 'speed', path: ['optics', 'speed'], lo: 0.1, hi: 3.5, init: ir.optics.speed },
    ],
    'holo-card-3d': [
      { key: 'iridescence', path: ['optics', 'iridescence'], lo: 0.0, hi: 1.0, init: ir.optics.iridescence },
      { key: 'glitter', path: ['optics', 'glitter'], lo: 0.0, hi: 1.2, init: ir.optics.glitter },
      { key: 'rimIntensity', path: ['optics', 'rimIntensity'], lo: 0.05, hi: 1.2, init: ir.optics.rimIntensity },
    ],
  };
  return map[archetype] || map['liquid-metal'];
};

// Prepare jobs (skip non-WebGL / captured-glsl custom shaders that already have exact site GLSL)
const jobs = [];
for (const irPath of irPaths) {
  const ir = createDefaultIr(await readJson(irPath, 'Component IR'));
  if (ir.archetype === 'kinetic-dom' || ir.optics.renderMode === 'svg-displacement') {
    console.log(`Skipped ${ir.name} (${ir.archetype}/${ir.optics.renderMode}) — DOM/SVG parameters already measured directly.`);
    continue;
  }
  const hasCapturedGlsl = (ir.passes || []).some((p) => p.kind === 'captured-glsl' && p.fragmentFile);
  if (ir.archetype === 'custom-shader' && hasCapturedGlsl && !values.ir) {
    console.log(`Skipped ${ir.name} (custom-shader with captured GLSL) — emit directly or use --serve --tune for live uniform tuning.`);
    continue;
  }

  let refImg = values['ref-image'] ? resolve(values['ref-image']) : null;
  if (!refImg && ir.source?.refImage) {
    const candidates = [resolve(ir.source.refImage), resolve(dirname(irPath), ir.source.refImage), resolve(wreDir, ir.source.refImage)];
    refImg = candidates.find((c) => existsSync(c)) || null;
  }
  if (!refImg && existsSync(join(wreDir, 'reference', 'components', `${ir.slug}.png`))) {
    refImg = join(wreDir, 'reference', 'components', `${ir.slug}.png`);
  }
  if (!refImg && existsSync(join(wreDir, 'reference', 'desktop.png'))) {
    refImg = join(wreDir, 'reference', 'desktop.png');
  }
  if (!refImg || !existsSync(refImg)) {
    console.log(`Skipped ${ir.name} — no reference crop found (pass --ref-image <png>).`);
    continue;
  }

  const targetPixels = Array.from(
    await sharp(refImg, { limitInputPixels: false }).resize(gridSize, gridSize, { fit: 'fill' }).ensureAlpha().raw().toBuffer(),
  );
  const archetype = ir.archetype === 'custom-shader' ? 'aurora-mesh' : ir.archetype;
  jobs.push({
    irPath,
    ir,
    archetype,
    fragSrc: buildArchetypeFragmentShader(archetype, ir),
    paramSpecs: buildParamSpecs(archetype, ir),
    targetPixels,
  });
}

if (jobs.length === 0) {
  console.log('No tunable archetype IRs pending.');
  process.exit(0);
}

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: gridSize, height: gridSize } });

  for (const job of jobs) {
    const tStart = Date.now();
    const result = await page.evaluate(
      ({ W, H, vertSrc, fragSrc: fSrc, targetArr, baseIr, specs, maxEvals: budget }) => {
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, preserveDrawingBuffer: true });
        if (!gl) return { error: 'WebGL2 unavailable' };

        const compile = (type, src) => {
          const sh = gl.createShader(type);
          gl.shaderSource(sh, src);
          gl.compileShader(sh);
          if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
          return sh;
        };
        const prog = gl.createProgram();
        gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertSrc));
        gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fSrc));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
        gl.useProgram(prog);

        const locs = {};
        for (const n of [
          'uResolution', 'uTime', 'uPointer', 'uPointerVel', 'uHasBg', 'uRefraction', 'uDispersion',
          'uBevel', 'uBevelExp', 'uRadius', 'uSquircleN', 'uFresnelPower', 'uRimIntensity', 'uMetaball',
          'uTint', 'uSpeed', 'uMetalness', 'uIridescence', 'uRippleScale', 'uDarkHorizon', 'uKeyAngle',
          'uKeySharpness', 'uContrast', 'uBloom', 'uGrain', 'uGlitter', 'uCurl',
        ]) {
          locs[n] = gl.getUniformLocation(prog, n);
        }

        const target = new Uint8Array(targetArr);
        const readBuf = new Uint8Array(W * H * 4);
        const tgtLuma = new Float32Array(W * H);
        for (let i = 0, p = 0; i < target.length; i += 4, p += 1) {
          tgtLuma[p] = 0.2126 * target[i] + 0.7152 * target[i + 1] + 0.0722 * target[i + 2];
        }
        const tgtEdge = new Float32Array(W * H);
        for (let y = 1; y < H - 1; y++) {
          for (let x = 1; x < W - 1; x++) {
            const idx = y * W + x;
            tgtEdge[idx] = Math.hypot(tgtLuma[idx + 1] - tgtLuma[idx - 1], tgtLuma[idx + W] - tgtLuma[idx - W]);
          }
        }

        const buildLuma = new Float32Array(W * H);
        const scaleFactor = W / Math.max(1, baseIr.geometry.width);

        const evalVec = (vec) => {
          const o = { ...baseIr.optics };
          const g = { ...baseIr.geometry };
          for (let i = 0; i < specs.length; i++) {
            const s = specs[i];
            if (s.path[0] === 'optics') o[s.path[1]] = vec[i];
            else if (s.path[0] === 'geometry') g[s.path[1]] = vec[i];
          }
          gl.viewport(0, 0, W, H);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          const s1 = (n, v) => { if (locs[n] !== null) gl.uniform1f(locs[n], v); };
          const s2 = (n, x, y) => { if (locs[n] !== null) gl.uniform2f(locs[n], x, y); };
          const s3 = (n, a) => { if (locs[n] !== null) gl.uniform3f(locs[n], a[0], a[1], a[2]); };
          s2('uResolution', W, H);
          s1('uTime', 0);
          s2('uPointer', 0.5, 0.5);
          s2('uPointerVel', 0, 0);
          s1('uHasBg', 0);
          s1('uRefraction', o.refraction);
          s1('uDispersion', o.dispersion);
          s1('uBevel', Math.max(2, g.bevelWidth * scaleFactor));
          s1('uBevelExp', o.bevelExponent);
          s1('uRadius', Math.max(0, g.radius * scaleFactor));
          s1('uSquircleN', g.squircleN);
          s1('uFresnelPower', o.fresnelPower);
          s1('uRimIntensity', o.rimIntensity);
          s1('uMetaball', g.metaball ? 1 : 0);
          s3('uTint', o.tint);
          s1('uSpeed', o.speed);
          s1('uMetalness', o.metalness);
          s1('uIridescence', o.iridescence);
          s1('uRippleScale', o.rippleScale);
          s1('uDarkHorizon', o.darkHorizon);
          s1('uKeyAngle', o.keyAngle);
          s1('uKeySharpness', o.keySharpness);
          s1('uContrast', o.contrast);
          s1('uBloom', o.bloom);
          s1('uGrain', o.grain);
          s1('uGlitter', o.glitter);
          s1('uCurl', o.curl);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, readBuf);

          let sumRgb = 0, sumChroma = 0, meanA = 0, meanB = 0;
          for (let y = 0; y < H; y++) {
            const glRow = (H - 1 - y) * W * 4;
            const imgRow = y * W * 4;
            for (let x = 0; x < W; x++) {
              const gi = glRow + x * 4;
              const ti = imgRow + x * 4;
              const r = readBuf[gi], gv = readBuf[gi + 1], b = readBuf[gi + 2];
              const tr = target[ti], tg = target[ti + 1], tb = target[ti + 2];
              sumRgb += Math.abs(r - tr) + Math.abs(gv - tg) + Math.abs(b - tb);
              sumChroma += Math.abs((r - b) - (tr - tb));
              const l = 0.2126 * r + 0.7152 * gv + 0.0722 * b;
              buildLuma[y * W + x] = l;
              meanA += l;
              meanB += tgtLuma[y * W + x];
            }
          }
          const N = W * H;
          meanA /= N; meanB /= N;
          let varA = 0, varB = 0, cov = 0, sumEdge = 0;
          for (let y = 1; y < H - 1; y++) {
            for (let x = 1; x < W - 1; x++) {
              const idx = y * W + x;
              const da = buildLuma[idx] - meanA;
              const db = tgtLuma[idx] - meanB;
              varA += da * da; varB += db * db; cov += da * db;
              const gx = buildLuma[idx + 1] - buildLuma[idx - 1];
              const gy = buildLuma[idx + W] - buildLuma[idx - W];
              sumEdge += Math.abs(Math.hypot(gx, gy) - tgtEdge[idx]);
            }
          }
          const nInner = (W - 2) * (H - 2);
          varA /= nInner; varB /= nInner; cov /= nInner;
          const c1 = 6.5025, c2 = 58.5225;
          const ssim = ((2 * meanA * meanB + c1) * (2 * cov + c2)) / ((meanA * meanA + meanB * meanB + c1) * (varA + varB + c2));
          return (
            0.45 * (sumRgb / (3 * N * 255)) +
            0.25 * (1 - Math.max(-1, Math.min(1, ssim))) +
            0.20 * (sumEdge / (nInner * 255)) +
            0.10 * (sumChroma / (N * 255))
          );
        };

        let seed = 133742;
        const rand = () => {
          seed |= 0;
          seed = (seed + 0x6d2b79f5) | 0;
          let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };

        const D = specs.length;
        const initVec = specs.map((s) => Math.min(s.hi, Math.max(s.lo, Number(s.init))));
        let bestVec = [...initVec];
        const lossBefore = evalVec(initVec);
        let bestLoss = lossBefore;
        let evals = 1;

        const lhsCount = Math.min(Math.max(18, Math.floor(budget * 0.35)), budget - 1);
        for (let i = 0; i < lhsCount && evals < budget; i++) {
          const cand = specs.map((s) => s.lo + rand() * (s.hi - s.lo));
          const l = evalVec(cand);
          evals += 1;
          if (l < bestLoss) {
            bestLoss = l;
            bestVec = cand;
          }
        }

        const steps = specs.map((s) => (s.hi - s.lo) * 0.2);
        while (evals < budget) {
          let improved = false;
          for (let d = 0; d < D && evals < budget; d++) {
            const s = specs[d];
            for (const dir of [-1, 1]) {
              if (evals >= budget) break;
              const nextVal = Math.min(s.hi, Math.max(s.lo, bestVec[d] + dir * steps[d]));
              if (Math.abs(nextVal - bestVec[d]) < 1e-6) continue;
              const cand = [...bestVec];
              cand[d] = nextVal;
              const l = evalVec(cand);
              evals += 1;
              if (l < bestLoss - 1e-5) {
                bestLoss = l;
                bestVec = cand;
                improved = true;
                break;
              }
            }
          }
          if (!improved) {
            for (let d = 0; d < D; d++) steps[d] *= 0.5;
            if (steps.every((st, idx) => st < (specs[idx].hi - specs[idx].lo) * 0.004)) break;
          }
        }
        return { lossBefore, lossAfter: bestLoss, evals, bestVec };
      },
      {
        W: gridSize,
        H: gridSize,
        vertSrc: FULLSCREEN_VERTEX_GLSL,
        fragSrc: job.fragSrc,
        targetArr: job.targetPixels,
        baseIr: job.ir,
        specs: job.paramSpecs,
        maxEvals,
      },
    );

    if (result?.error) fail(`Autotune failed on ${job.ir.name}: ${result.error}`);

    for (let i = 0; i < job.paramSpecs.length; i += 1) {
      const s = job.paramSpecs[i];
      const val = round(result.bestVec[i], 4);
      if (s.path[0] === 'optics') job.ir.optics[s.path[1]] = val;
      else if (s.path[0] === 'geometry') job.ir.geometry[s.path[1]] = val;
    }
    const elapsedMs = Date.now() - tStart;
    job.ir.autotune = {
      ran: true,
      lossBefore: round(result.lossBefore, 4),
      lossAfter: round(result.lossAfter, 4),
      evals: result.evals,
      elapsedMs,
    };
    await writeJson(job.irPath, job.ir);
    console.log(`Autotuned ${job.ir.name} (${job.archetype}) in ${elapsedMs}ms (${result.evals} GPU evals, 0 LLM tokens) | loss ${job.ir.autotune.lossBefore} -> ${job.ir.autotune.lossAfter}`);
  }
} finally {
  await browser.close();
}
