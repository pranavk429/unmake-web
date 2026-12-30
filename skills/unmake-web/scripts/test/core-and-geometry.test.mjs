import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import {
  acquireBrowserContext,
  buildDaemonArgs,
  DAEMON_BASE_ARGS,
  shutdownDaemon,
} from '../lib/browser.mjs';
import {
  foldBentoSafeRepeats,
  makeSvgSelfContained,
  optimizeGeometryTree,
} from '../lib/geometry-dom.mjs';
import { comparePerceptual } from '../lib/perceptual.mjs';

test('warm daemon passes macOS keychain flags, Linux sandbox flags, connects fast, and shuts down cleanly', async () => {
  assert.ok(DAEMON_BASE_ARGS.includes('--use-mock-keychain'));
  assert.ok(DAEMON_BASE_ARGS.includes('--password-store=basic'));
  const linuxArgs = buildDaemonArgs('/opt/chrome-headless-shell/chrome-headless-shell', 9222, '/tmp/p', {
    platform: 'linux',
    swiftshader: true,
  });
  assert.ok(linuxArgs.includes('--headless'));
  assert.ok(!linuxArgs.includes('--headless=new'));
  assert.ok(linuxArgs.includes('--no-sandbox'));
  assert.ok(linuxArgs.includes('--disable-dev-shm-usage'));
  assert.ok(linuxArgs.includes('--use-angle=swiftshader'));

  await shutdownDaemon();
  const s1 = await acquireBrowserContext({ viewport: { width: 800, height: 600 } });
  try {
    assert.equal(s1.isDaemon, true);
    await s1.page.setContent('<h1>v4-web</h1>');
    assert.equal(await s1.page.textContent('h1'), 'v4-web');
  } finally {
    await s1.release();
  }

  const t0 = performance.now();
  const s2 = await acquireBrowserContext({ viewport: { width: 800, height: 600 } });
  const attachMs = performance.now() - t0;
  try {
    assert.equal(s2.isDaemon, true);
    assert.ok(attachMs < 1500, `expected fast attach, got ${attachMs.toFixed(0)}ms`);
  } finally {
    await s2.release();
  }
  await shutdownDaemon();
});

test('bento-safe repeat folding preserves asymmetric card spans and sizes while folding uniform items', () => {
  const bentoGrid = {
    tag: 'div',
    layout: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' },
    rect: { x: 0, y: 0, w: 960, h: 400 },
    children: [
      { tag: 'article', classes: ['card'], layout: { gridColumn: 'span 2', backgroundColor: '#111' }, rect: { x: 0, y: 0, w: 620, h: 200 }, children: [{ tag: 'h3', text: 'Hero Card' }, { tag: 'p', text: 'Wide' }] },
      { tag: 'article', classes: ['card'], layout: { gridColumn: 'span 1', backgroundColor: '#111' }, rect: { x: 640, y: 0, w: 300, h: 200 }, children: [{ tag: 'h3', text: 'Small Card' }, { tag: 'p', text: 'Narrow' }] },
      { tag: 'article', classes: ['card'], layout: { gridColumn: 'span 1', backgroundColor: '#111' }, rect: { x: 0, y: 216, w: 300, h: 360 }, children: [{ tag: 'h3', text: 'Tall Card' }, { tag: 'p', text: 'Tall' }] },
    ],
  };

  const resBento = foldBentoSafeRepeats(bentoGrid);
  assert.equal(resBento.tree.children.length, 3, 'asymmetric bento cards must NOT collapse into one uniform RepeatTemplate');
  assert.equal(resBento.tree.children.some((c) => c.kind === 'repeat'), false);

  const uniformList = {
    tag: 'ul',
    layout: { display: 'flex', gap: '12px' },
    rect: { x: 0, y: 0, w: 600, h: 40 },
    children: [
      { tag: 'li', classes: ['nav-item'], rect: { x: 0, y: 0, w: 100, h: 40 }, children: [{ tag: 'a', text: 'Home', href: '/' }] },
      { tag: 'li', classes: ['nav-item'], rect: { x: 112, y: 0, w: 102, h: 40 }, children: [{ tag: 'a', text: 'Work', href: '/work' }] },
      { tag: 'li', classes: ['nav-item'], rect: { x: 226, y: 0, w: 98, h: 40 }, children: [{ tag: 'a', text: 'About', href: '/about' }] },
    ],
  };
  const resUniform = optimizeGeometryTree(uniformList);
  assert.equal(resUniform.tree.children.length, 1);
  assert.equal(resUniform.tree.children[0].kind, 'repeat');
  assert.equal(resUniform.tree.children[0].count, 3);
});

test('makeSvgSelfContained stamps explicit width/height/viewBox and bakes currentColor', () => {
  const raw = '<svg viewBox="0 0 24 24"><path fill="currentColor" stroke="currentColor" d="M2 2h20v20H2z"/></svg>';
  const out = makeSvgSelfContained(raw, { width: 120, height: 120, color: 'rgb(56, 189, 248)' });
  assert.match(out, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(out, /width="120"/);
  assert.match(out, /height="120"/);
  assert.match(out, /viewBox="0 0 24 24"/);
  assert.ok(!out.includes('currentColor'), 'currentColor must be baked to resolved computed color');
  assert.ok(out.includes('rgb(56, 189, 248)'));
});

test('perceptual diff distinguishes exact match from color shift', async () => {
  const mk = (rgb) =>
    sharp({ create: { width: 80, height: 60, channels: 4, background: { r: rgb[0], g: rgb[1], b: rgb[2], alpha: 1 } } })
      .png()
      .toBuffer();
  const a = await mk([16, 24, 48]);
  const b = await mk([240, 80, 90]);
  const same = await comparePerceptual(a, a);
  const diff = await comparePerceptual(a, b);
  assert.equal(same.matchScore, 100);
  assert.ok(diff.matchScore < 40);
});
