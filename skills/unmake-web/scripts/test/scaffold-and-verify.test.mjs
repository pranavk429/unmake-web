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

const SITE_HTML = (imgWidth = 240, scrollActive = true) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Parity Test Site</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #080b12; color: #f8fafc; font-family: system-ui, sans-serif; }
  section#hero { padding: 64px 40px; display: flex; justify-content: space-between; align-items: center; min-height: 400px; }
  #hero h1 { font-size: 48px; margin: 0; max-width: 520px; }
  #hero-illo { width: ${imgWidth}px; height: ${Math.round(imgWidth / 2)}px; color: #38bdf8; }
  section#scroll-sec { position: relative; height: 1500px; background: #0e1628; }
  .sticky-box { position: sticky; top: 40px; height: 600px; display: grid; place-items: center; }
  #moving-card { width: 320px; height: 180px; border-radius: 16px; background: #1e293b; display: grid; place-items: center; font-size: 24px; font-weight: 700; }
</style>
</head>
<body>
  <main>
    <section id="hero">
      <h1>Pixel Exact Scroll Sites</h1>
      <svg id="hero-illo" viewBox="0 0 240 120"><rect width="240" height="120" rx="20" fill="currentColor" /></svg>
    </section>
    <section id="scroll-sec">
      <div class="sticky-box">
        <div id="moving-card" role="button" tabindex="0">Stage 0%</div>
      </div>
    </section>
  </main>
  <script>
    const sec = document.getElementById('scroll-sec');
    const card = document.getElementById('moving-card');
    card.addEventListener('click', () => card.setAttribute('data-clicked', '1'));
    ${
      scrollActive
        ? `
      function onScroll() {
        const r = sec.getBoundingClientRect();
        const p = Math.max(0, Math.min(1, -r.top / Math.max(1, sec.offsetHeight - window.innerHeight)));
        card.style.transform = \`translate3d(\${(p * 120).toFixed(1)}px, 0, 0) scale(\${(1 + p * 0.25).toFixed(3)})\`;
        card.style.backgroundColor = p > 0.5 ? '#0284c7' : '#1e293b';
        card.textContent = \`Stage \${Math.round(p * 100)}%\`;
      }
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    `
        : ''
    }
  </script>
</body>
</html>`;

async function serveHtml(html) {
  const srv = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}/`, close: () => new Promise((r) => srv.close(r)) };
}

test('scaffold v4 bootstraps Vite+React+TS+Tailwind + DevCompareOverlay, inspect v4 outputs compact slices, and verify v4 catches wrong illustration sizes and dead scroll', async () => {
  const refSrv = await serveHtml(SITE_HTML(240, true));
  const brokenSrv = await serveHtml(SITE_HTML(60, false)); // 4x smaller SVG illustration + dead scroll!
  const tmp = await mkdtemp(join(tmpdir(), 'wre-v4-sv-'));
  try {
    const wreDir = join(tmp, '.wre');
    const appDir = join(tmp, 'app');

    // 1. Capture reference
    await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'capture-site.mjs'),
      refSrv.url,
      '--allow-local',
      '--no-mobile',
      '--out',
      wreDir,
    ]);

    // 2. Scaffold Vite+React+TS+Tailwind project + DevCompareOverlay + build-plan.json
    await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'scaffold.mjs'),
      '--dir',
      wreDir,
      '--out',
      appDir,
    ]);
    assert.equal(existsSync(join(appDir, 'package.json')), true);
    assert.equal(existsSync(join(appDir, 'vite.config.ts')), true);
    assert.equal(existsSync(join(appDir, 'src', 'components', 'DevCompareOverlay.tsx')), true);
    assert.equal(existsSync(join(appDir, 'src', 'styles', 'fonts.css')), true);
    assert.equal(existsSync(join(appDir, 'src', 'styles', 'tokens.css')), true);
    assert.equal(existsSync(join(appDir, 'public', '__wre_ref', 'sections', 'section-01.png')), true);
    assert.equal(existsSync(join(wreDir, 'build-plan.json')), true);
    const pkg = JSON.parse(await readFile(join(appDir, 'package.json'), 'utf8'));
    assert.ok(pkg.devDependencies.vite, 'default scaffold should use Vite');

    // 3. Verify identical build passes all 3 gates
    const passVerifyDir = join(tmp, 'verify-pass');
    await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'verify.mjs'),
      refSrv.url,
      '--wre',
      wreDir,
      '--out',
      passVerifyDir,
    ]);
    const passReport = JSON.parse(await readFile(join(passVerifyDir, 'report.json'), 'utf8'));
    assert.equal(passReport.verdict, 'READY');
    assert.equal(passReport.gates.visualAndSizing.passed, true);
    assert.equal(passReport.gates.scrollChoreography.passed, true);
    assert.equal(passReport.gates.interactivityAndPerf.passed, true);

    // 3b. Verify single-section rapid mode (--section 1)
    const sec1VerifyDir = join(tmp, 'verify-sec1');
    await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'verify.mjs'),
      refSrv.url,
      '--wre',
      wreDir,
      '--section',
      '1',
      '--out',
      sec1VerifyDir,
    ]);
    const sec1Report = JSON.parse(await readFile(join(sec1VerifyDir, 'report.json'), 'utf8'));
    assert.equal(sec1Report.verdict, 'READY', `sec1Report failed: ${JSON.stringify(sec1Report.gates)}`);
    assert.equal(sec1Report.sectionFilter, 1);
    assert.equal(sec1Report.gates.visualAndSizing.sections.length, 1);
    assert.equal(sec1Report.gates.visualAndSizing.sections[0].index, 1);
    assert.equal(sec1Report.gates.scrollChoreography.checks.length, 0);

    // 4. Verify broken build (4x shrunk illustration + dead scroll) fails Gate 1 sizing & Gate 2 scroll!
    const failVerifyDir = join(tmp, 'verify-fail');
    await execFileAsync(process.execPath, [
      join(SCRIPTS_DIR, 'verify.mjs'),
      brokenSrv.url,
      '--wre',
      wreDir,
      '--out',
      failVerifyDir,
    ]);
    const failReport = JSON.parse(await readFile(join(failVerifyDir, 'report.json'), 'utf8'));
    assert.equal(failReport.verdict, 'NOT READY');
    assert.ok(failReport.gates.visualAndSizing.mediaSizeMismatches.length >= 1, 'must catch 4x shrunk SVG illustration');
    assert.equal(failReport.gates.scrollChoreography.passed, false, 'must catch dead static scroll section');

    // 5. Inspect compact <=80-line slices
    const { stdout: planOut } = await execFileAsync(process.execPath, [join(SCRIPTS_DIR, 'inspect.mjs'), 'plan', '--dir', wreDir]);
    assert.ok(planOut.split('\n').length <= 80);
    assert.match(planOut, /Section 1|scroll-story/i);

    const { stdout: diffOut } = await execFileAsync(process.execPath, [join(SCRIPTS_DIR, 'inspect.mjs'), 'diff', '--dir', failVerifyDir]);
    assert.ok(diffOut.split('\n').length <= 80);
    assert.match(diffOut, /NOT READY/i);
  } finally {
    await refSrv.close();
    await brokenSrv.close();
    await rm(tmp, { recursive: true, force: true });
    await shutdownDaemon();
  }
});
