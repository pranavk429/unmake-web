#!/usr/bin/env node
// Live Zero-IPC In-Browser GPU Parameter Locker for unmake-web v4.0 (by Pranav / @pranavk429).
// Optimizes continuous shader/optical floats on any live page exposing window.renderAt(t, params).
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { acquireBrowserContext } from './lib/browser.mjs';
import { fail, parseHttpUrl, round, writeJson } from './lib/common.mjs';

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    'ref-image': { type: 'string' },
    tune: { type: 'string' },
    size: { type: 'string', default: '96' },
    evals: { type: 'string', default: '120' },
    out: { type: 'string', default: '.wre/autotune.json' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || !values.url || !values['ref-image'] || !values.tune) {
  console.log(`Usage: node autotune.mjs --url <http://localhost:...> --ref-image <png> --tune key:lo:hi[:init],...`);
  process.exit(values.help ? 0 : 1);
}

const liveUrl = parseHttpUrl(values.url, '--url');
const refPath = resolve(values['ref-image']);
if (!existsSync(refPath)) fail(`--ref-image not found: ${refPath}`);

const specs = values.tune
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((entry) => {
    const [key, loS, hiS, initS] = entry.split(':');
    const lo = Number(loS);
    const hi = Number(hiS);
    const init = initS !== undefined && initS !== '' ? Number(initS) : (lo + hi) / 2;
    if (!key || !Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo || !Number.isFinite(init)) {
      fail(`Invalid --tune entry "${entry}"`);
    }
    return { key, lo, hi, init };
  });

const meta = await sharp(refPath).metadata();
const aspect = Math.max(0.2, Math.min(5, (meta.width || 1) / Math.max(1, meta.height || 1)));
const maxSide = Math.min(160, Math.max(48, Number(values.size) || 96));
const W = aspect >= 1 ? maxSide : Math.max(32, Math.round(maxSide * aspect));
const H = aspect >= 1 ? Math.max(32, Math.round(maxSide / aspect)) : maxSide;
const refPixels = Array.from(await sharp(refPath).flatten({ background: '#000000' }).resize(W, H, { fit: 'fill' }).ensureAlpha().raw().toBuffer());
const budget = Math.min(240, Math.max(24, Number(values.evals) || 120));

const t0 = performance.now();
const session = await acquireBrowserContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
try {
  const { page } = session;
  await page.goto(liveUrl.href, { waitUntil: 'load', timeout: 20000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  const res = await page.evaluate(async ({ pixels, W: w, H: h, tuneSpecs, maxEvals }) => {
    if (typeof window.renderAt !== 'function') return { error: 'Page does not expose window.renderAt(t, params)' };
    const canvas = document.querySelector('canvas');
    if (!canvas) return { error: 'No <canvas> found on page' };
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    const tgt = new Uint8Array(pixels);
    const N = w * h;

    const evalVec = async (vec) => {
      const p = {};
      for (let i = 0; i < tuneSpecs.length; i++) p[tuneSpecs[i].key] = vec[i];
      await window.renderAt(0, p);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(canvas, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, w, h).data;
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) {
        sum += Math.abs(px[i] - tgt[i]) + Math.abs(px[i + 1] - tgt[i + 1]) + Math.abs(px[i + 2] - tgt[i + 2]);
      }
      return sum / (3 * N * 255);
    };

    const init = tuneSpecs.map((s) => s.init);
    const lossBefore = await evalVec(init);
    let best = [...init];
    let bestLoss = lossBefore;
    let evals = 1;
    const steps = tuneSpecs.map((s) => (s.hi - s.lo) * 0.2);

    while (evals < maxEvals) {
      let imp = false;
      for (let d = 0; d < tuneSpecs.length && evals < maxEvals; d++) {
        for (const dir of [1, -1]) {
          if (evals >= maxEvals) break;
          const c = [...best];
          c[d] = Math.max(tuneSpecs[d].lo, Math.min(tuneSpecs[d].hi, c[d] + dir * steps[d]));
          const l = await evalVec(c);
          evals++;
          if (l < bestLoss) {
            bestLoss = l;
            best = c;
            imp = true;
          }
        }
      }
      if (!imp) {
        for (let d = 0; d < steps.length; d++) steps[d] *= 0.5;
        if (Math.max(...steps) < 1e-4) break;
      }
    }
    const bestParams = {};
    for (let i = 0; i < tuneSpecs.length; i++) bestParams[tuneSpecs[i].key] = Number(best[i].toFixed(4));
    return { lossBefore, lossAfter: bestLoss, evals, improved: bestLoss < lossBefore, bestParams };
  }, { pixels: refPixels, W, H, tuneSpecs: specs, maxEvals: budget });

  if (res.error) fail(res.error);
  const out = { version: '4.0', elapsedMs: Math.round(performance.now() - t0), ...res, lossBefore: round(res.lossBefore, 5), lossAfter: round(res.lossAfter, 5) };
  await writeJson(resolve(values.out), out);
  console.log(`AUTOTUNE (${out.elapsedMs}ms): ${out.lossBefore} -> ${out.lossAfter} | ${JSON.stringify(out.bestParams)}`);
} finally {
  await session.release();
}
