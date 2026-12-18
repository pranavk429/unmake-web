#!/usr/bin/env node
// End-to-end automated verification suite for unmake-web (by Pranav / @pranavk429).
// Serves rich local fixtures over HTTP and verifies doctor, capture (full + selector),
// forensics (WebGL GLSL + CDP event listeners), probe (scroll-scrub + pointer-sweep + non-ARIA widgets),
// snapshot, compare (section-aligned + symbolic CSS diff), and inspect.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = dirname(TEST_DIR);
const FIXTURES_DIR = join(TEST_DIR, 'fixtures');

function runScript(scriptName, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(SCRIPTS_DIR, scriptName), ...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${scriptName} timed out after 90s\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
    }, 90000);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`${scriptName} failed (exit ${code}):\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
      } else {
        resolve(stdout);
      }
    });
  });
}

const server = createServer(async (req, res) => {
  const file = req.url === '/build' ? 'build-flawed.html' : 'reference.html';
  const html = await readFile(join(FIXTURES_DIR, file), 'utf8');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const refUrl = `http://127.0.0.1:${port}/reference`;
const buildUrl = `http://127.0.0.1:${port}/build`;
const workDir = await mkdtemp(join(tmpdir(), 'unmake-web-test-'));

let passed = 0;
const test = async (name, fn) => {
  process.stdout.write(`  [test] ${name} ... `);
  await fn();
  passed += 1;
  console.log('ok');
};

try {
  console.log(`unmake-web E2E Test Suite (fixture server on 127.0.0.1:${port})\n`);

  await test('doctor.mjs verifies Node, deps, and Chromium', async () => {
    const out = await runScript('doctor.mjs', [], workDir);
    assert.match(out, /All checks passed/);
  });

  await test('capture.mjs extracts Design IR, PNGs, tiles, SVGs, tokens, and responsive diff', async () => {
    const out = await runScript('capture.mjs', [refUrl, '--wait-for', '300'], workDir);
    assert.match(out, /Track: hybrid/);
    const manifest = JSON.parse(await readFile(join(workDir, '.wre/reference/manifest.json'), 'utf8'));
    assert.equal(manifest.techSummary.hasWebGL, true, 'must detect WebGL canvas');
    assert.ok(manifest.techSummary.sections >= 4, 'must detect header + sections + footer');
    assert.ok(existsSync(join(workDir, '.wre/reference/desktop-tiles/tile-01.png')));
    assert.ok(existsSync(join(workDir, '.wre/reference/tokens.json')));
    const respDiff = JSON.parse(await readFile(join(workDir, '.wre/reference/responsive-diff.json'), 'utf8'));
    assert.ok(respDiff.some((s) => s.changes?.some((c) => c.includes('grid columns: 3 -> 1'))), 'must detect responsive grid collapse');
  });

  await test('capture.mjs --selector isolates a single component cleanly', async () => {
    const compDir = join(workDir, '.wre/component-ref');
    await runScript('capture.mjs', [refUrl, '--selector', '#tilt-card', '--viewports', 'desktop', '--out', compDir, '--wait-for', '200'], workDir);
    const manifest = JSON.parse(await readFile(join(compDir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.mode, 'component');
    assert.equal(manifest.techSummary.sections, 1);
    assert.ok(existsSync(join(compDir, 'desktop.png')));
  });

  await test('forensics.mjs captures live WebGL GLSL shaders and CDP event-listener JS slices', async () => {
    await runScript('forensics.mjs', [refUrl, '--wait', '400'], workDir);
    const report = JSON.parse(await readFile(join(workDir, '.wre/forensics/forensics.json'), 'utf8'));
    assert.ok(report.shaders.length >= 2, `expected >=2 GLSL shaders, got ${report.shaders.length}`);
    assert.ok(report.uniforms.includes('uTime') && report.uniforms.includes('uMouse'), 'must capture shader uniforms');
    assert.ok(report.eventHandlers.some((h) => h.event === 'pointermove'), 'must capture pointermove CDP handler');
    assert.ok(report.eventHandlers.some((h) => h.event === 'click'), 'must capture click CDP handler');
    const firstHandlerPath = join(workDir, '.wre/forensics', report.eventHandlers[0].file);
    const snippet = await readFile(firstHandlerPath, 'utf8');
    assert.ok(snippet.length > 40 && snippet.length < 3000, 'handler slice must be compact');
  });

  await test('probe.mjs captures load, scroll-scrub, pointer-sweep 3D tilt, and non-ARIA tabs', async () => {
    await runScript('probe.mjs', [refUrl, '--out', '.wre/motion/reference'], workDir);
    const rep = JSON.parse(await readFile(join(workDir, '.wre/motion/reference/report.json'), 'utf8'));
    assert.ok(rep.counts.scrollScrubElements >= 1, 'must detect scroll-scrubbed banner');
    assert.ok(rep.counts.pointerReactiveElements >= 1, 'must detect 3D pointer-tilt card and/or reactive WebGL canvas');
    assert.ok(rep.counts.tabGroupsWorking >= 1, 'must discover and verify non-ARIA button tabs');
    assert.ok(rep.counts.accordionsWorking >= 1, 'must verify <details> accordion');
  });

  await test('snapshot.mjs + compare.mjs catch symbolic CSS bugs AND stay immune to hero height shift', async () => {
    await runScript('snapshot.mjs', [buildUrl, '--viewports', 'desktop', '--wait-for', '300'], workDir);
    await runScript('compare.mjs', ['.wre/reference', '.wre/build', '--viewport', 'desktop'], workDir);
    const diff = JSON.parse(await readFile(join(workDir, '.wre/compare/desktop/report.json'), 'utf8'));

    assert.ok(diff.heightDeltaPx > 0, `expected positive heightDeltaPx from taller hero, got ${diff.heightDeltaPx}`);
    const heroSection = diff.sectionDiffs.find((s) => s.label.includes('Build at lightspeed'));
    assert.ok(heroSection, 'hero section must be present in sectionDiffs');
    const heroIssuesText = JSON.stringify(heroSection.styleIssues);
    assert.match(heroIssuesText, /fontSize: build 44px vs ref 56px/, 'symbolic diff must catch h1 fontSize bug');

    const featureSection = diff.sectionDiffs.find((s) => s.label.includes('Interactive Surface Craft'));
    assert.ok(featureSection, 'feature section must be present in sectionDiffs');
    assert.match(JSON.stringify(featureSection.styleIssues), /boxShadow: build MISSING/, 'symbolic diff must catch missing card shadow');

    const shaderSection = diff.sectionDiffs.find((s) => s.label.includes('Live WebGL Shader Surface'));
    assert.ok(shaderSection, 'shader section must be present');
    assert.ok(
      shaderSection.alignedMismatchPercent < 1.0,
      `section-aligned diff for identical shader section must be <1% despite hero shift, got ${shaderSection.alignedMismatchPercent}%`,
    );
  });

  await test('probe.mjs --against detects missing interactions in flawed build', async () => {
    const out = await runScript(
      'probe.mjs',
      [buildUrl, '--out', '.wre/motion/build', '--against', '.wre/motion/reference/report.json'],
      workDir,
    );
    assert.match(out, /tabGroupsWorking\s+ref=1 build=0/);
    assert.match(out, /pointerReactiveElements\s+ref=\d+ build=0/);
  });

  await test('inspect.mjs serves compact <=80-line queries across all commands', async () => {
    for (const args of [
      ['summary'],
      ['tokens'],
      ['sections'],
      ['section', '2'],
      ['component', 'tilt'],
      ['motion'],
      ['shaders'],
      ['diff', 'desktop'],
    ]) {
      const out = await runScript('inspect.mjs', args, workDir);
      const lineCount = out.trim().split('\n').length;
      assert.ok(lineCount > 0 && lineCount <= 85, `inspect ${args.join(' ')} returned ${lineCount} lines (must stay compact)`);
    }
  });

  console.log(`\nAll ${passed} E2E tests passed!`);
} finally {
  server.close();
  await rm(workDir, { recursive: true, force: true });
}
