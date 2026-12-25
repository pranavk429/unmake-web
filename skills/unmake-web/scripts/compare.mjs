#!/usr/bin/env node
// Vision-Optional Dual-Mode Comparator v2.0 for unmake-web (by Pranav / @pranavk429).
// 1. Full-page tiled side-by-side + red pixel-diff heatmaps + --crop zoom
// 2. Section-Aligned Visual Diff (immune to cascading height shifts from earlier sections!)
// 3. Symbolic Computed-Style & Geometry Diff (exact CSS deltas!)
// 4. Semantic Zone-Decomposed Optical Diagnostics (silhouetteIoU, bg/interior/bevel/rim MAE,
//    rimLumaBias, contrastDelta, chromaticFringeDelta, ranked nextFixes[]) on WebGL/canvas/optical
//    sections AND single-component mode!
// 5. Visual Hotspot -> Build DOM Selector mapping.
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import pixelmatch from 'pixelmatch';
import sharp from 'sharp';
import { fail, readJson, writeJson } from './lib/common.mjs';
import {
  analyzeZoneDiagnostics,
  buildNextFixes,
  captionStrip,
  describeImage,
  fromRawRgba,
  openImage,
  readRgbaBand,
} from './lib/image.mjs';
import { normalizeFontFamily, parsePx, rgbToHex } from './lib/style-utils.mjs';

const HELP = `Usage: node compare.mjs <ref-dir-or-png> <build-dir-or-png> [options]

Compares reference vs build using pixel heatmaps, section-aligned diffs, symbolic computed-style diffs,
AND semantic zone-decomposed optical diagnostics (for shader/canvas/optical sections & components)!

Options:
  --viewport <name>     Viewport name when comparing dirs (default: desktop)
  --out <dir>           Output directory (default: .wre/compare/<viewport>)
  --tile <px>           Tile height in px (default: 900)
  --panel <px>          Panel width in side-by-side PNGs (default: 720)
  --threshold <0-1>     pixelmatch color tolerance (default: 0.1)
  --crop <x,y,w,h>      Write one full-resolution side-by-side crop of a region
  --fail-above <pct>    Exit 1 if overall mismatch exceeds this percentage
  -h, --help            Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    viewport: { type: 'string', default: 'desktop' },
    out: { type: 'string' },
    tile: { type: 'string', default: '900' },
    panel: { type: 'string', default: '720' },
    threshold: { type: 'string', default: '0.1' },
    crop: { type: 'string' },
    'fail-above': { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || positionals.length < 2) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const vp = values.viewport;
const outDir = values.out ?? join('.wre', 'compare', vp);
const tileHeight = Number(values.tile);
const panelWidth = Number(values.panel);
const threshold = Number(values.threshold);
const failAbove = values['fail-above'] === undefined ? null : Number(values['fail-above']);

const resolveInput = (arg) => {
  if (arg.endsWith('.png')) {
    const bpPath = join(dirname(arg), `blueprint-${vp}.json`);
    return { png: arg, blueprint: existsSync(bpPath) ? bpPath : null };
  }
  const png = join(arg, `${vp}.png`);
  const bp = join(arg, `blueprint-${vp}.json`);
  return { png, blueprint: existsSync(bp) ? bp : null };
};

const refIn = resolveInput(positionals[0]);
const buildIn = resolveInput(positionals[1]);
if (!existsSync(refIn.png)) fail(`reference PNG not found: ${refIn.png}`);
if (!existsSync(buildIn.png)) fail(`build PNG not found: ${buildIn.png}`);

const GUTTER = 16;
const CAPTION = 28;
await mkdir(outDir, { recursive: true });

const reference = await describeImage(refIn.png);
const originalBuild = await describeImage(buildIn.png);
let build = originalBuild;
const normalizedPath = join(outDir, '.build-normalized.png');
if (originalBuild.width !== reference.width) {
  const info = await openImage(originalBuild.file).resize({ width: reference.width }).png().toFile(normalizedPath);
  build = { file: normalizedPath, width: info.width, height: info.height };
}

const width = reference.width;
const height = Math.max(reference.height, build.height);

async function writeSideBySide(left, right, bandW, bandH, scaledW, labels, destFile) {
  const scaledH = Math.max(1, Math.round((bandH * scaledW) / bandW));
  const resize = (band) =>
    fromRawRgba(band, bandW, bandH).resize({ width: scaledW, height: scaledH, fit: 'fill' }).png().toBuffer();
  const [lBuf, rBuf] = await Promise.all([resize(left), resize(right)]);
  const canvasW = scaledW * 2 + GUTTER;
  const strip = await captionStrip(canvasW, CAPTION, [
    { x: 0, text: labels[0] },
    { x: scaledW + GUTTER, text: labels[1] },
  ]);
  await sharp({
    create: { width: canvasW, height: CAPTION + scaledH, channels: 4, background: '#111114' },
    limitInputPixels: false,
  })
    .composite([
      { input: strip, left: 0, top: 0 },
      { input: lBuf, left: 0, top: CAPTION },
      { input: rBuf, left: scaledW + GUTTER, top: CAPTION },
    ])
    .png()
    .toFile(destFile);
}

// Single high-res crop mode
if (values.crop) {
  const parts = values.crop.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0)) {
    fail('--crop must be x,y,w,h (e.g. 0,0,1440,600)');
  }
  const [x, y, w, h] = parts;
  if (w === 0 || h === 0 || x + w > width || y + h > height) fail(`--crop exceeds ${width}x${height}`);
  const cut = async (img) => {
    const band = await readRgbaBand(img, y, h);
    return fromRawRgba(band, width, h).extract({ left: x, top: 0, width: w, height: h }).raw().toBuffer();
  };
  const [l, r] = await Promise.all([cut(reference), cut(build)]);
  const dest = join(outDir, `crop-${x}-${y}-${w}-${h}.png`);
  await writeSideBySide(l, r, w, h, w, [`REF (${x},${y})`, `BUILD (${w}x${h})`], dest);
  await rm(normalizedPath, { force: true });
  console.log(`Wrote ${dest}`);
  process.exit(0);
}

// 1. Full-page tiled pixelmatch
const tiles = [];
let mismatchedTotal = 0;
for (let y = 0, idx = 1; y < height; y += tileHeight, idx += 1) {
  const bandH = Math.min(tileHeight, height - y);
  const [left, right] = await Promise.all([readRgbaBand(reference, y, bandH), readRgbaBand(build, y, bandH)]);
  const diff = Buffer.alloc(width * bandH * 4);
  const mismatched = pixelmatch(left, right, diff, width, bandH, {
    threshold,
    includeAA: false,
    alpha: 0.25,
    diffColor: [255, 40, 90],
  });
  mismatchedTotal += mismatched;
  const name = `tile-${String(idx).padStart(2, '0')}`;
  await writeSideBySide(left, right, width, bandH, Math.min(panelWidth, width), [
    `REFERENCE y ${y}-${y + bandH}`,
    `BUILD y ${y}-${y + bandH}`,
  ], join(outDir, `${name}.png`));
  await fromRawRgba(diff, width, bandH).png().toFile(join(outDir, `${name}-diff.png`));
  tiles.push({
    index: idx,
    y,
    height: bandH,
    mismatchPercent: Number(((mismatched / (width * bandH)) * 100).toFixed(2)),
    sideBySide: `${name}.png`,
    diff: `${name}-diff.png`,
  });
}

// Overview side-by-side
const ovW = Math.min(360, width);
const ovScale = ovW / width;
const fitOv = async (img) => ({
  input: await openImage(img.file).flatten({ background: '#ffffff' }).resize({ width: ovW }).png().toBuffer(),
  height: Math.round(img.height * ovScale),
});
const [ovL, ovR] = await Promise.all([fitOv(reference), fitOv(build)]);
const ovStrip = await captionStrip(ovW * 2 + GUTTER, CAPTION, [
  { x: 0, text: `REF ${reference.width}x${reference.height}` },
  { x: ovW + GUTTER, text: `BUILD ${build.width}x${build.height}` },
]);
await sharp({
  create: { width: ovW * 2 + GUTTER, height: CAPTION + Math.max(ovL.height, ovR.height), channels: 4, background: '#ff00ff' },
  limitInputPixels: false,
})
  .composite([
    { input: ovStrip, left: 0, top: 0 },
    { input: ovL.input, left: 0, top: CAPTION },
    { input: ovR.input, left: ovW + GUTTER, top: CAPTION },
  ])
  .png()
  .toFile(join(outDir, 'overview.png'));

// 2. Section-Aligned Visual Diff + Symbolic CSS Diff + Semantic Optical Zone Diagnostics
function diffElementPair(refEl, buildEl) {
  const issues = [];
  const rs = refEl.styles || {};
  const bs = buildEl.styles || {};
  const pxDiff = (label, rv, bv, tol = 1.5) => {
    const a = parsePx(rv);
    const b = parsePx(bv);
    if (a !== null && b !== null && Math.abs(a - b) > tol) {
      issues.push(`${label}: build ${bv} vs ref ${rv} (${b - a > 0 ? '+' : ''}${Math.round(b - a)}px)`);
    }
  };
  const strDiff = (label, rv, bv) => {
    if ((rv || 'none') !== (bv || 'none')) issues.push(`${label}: build "${bv || 'none'}" vs ref "${rv || 'none'}"`);
  };

  pxDiff('fontSize', rs.fontSize, bs.fontSize, 1);
  pxDiff('lineHeight', rs.lineHeight, bs.lineHeight, 2);
  pxDiff('letterSpacing', rs.letterSpacing || '0px', bs.letterSpacing || '0px', 0.35);
  if (rs.fontWeight && bs.fontWeight && String(rs.fontWeight) !== String(bs.fontWeight)) {
    issues.push(`fontWeight: build ${bs.fontWeight} vs ref ${rs.fontWeight}`);
  }
  const rFont = normalizeFontFamily(rs.fontFamily);
  const bFont = normalizeFontFamily(bs.fontFamily);
  if (rFont && bFont && rFont.toLowerCase() !== bFont.toLowerCase()) {
    issues.push(`fontFamily: build "${bFont}" vs ref "${rFont}"`);
  }
  const rColor = rgbToHex(rs.color);
  const bColor = rgbToHex(bs.color);
  if (rColor && bColor && rColor !== bColor) issues.push(`color: build ${bColor} vs ref ${rColor}`);
  const rBg = rgbToHex(rs.backgroundColor);
  const bBg = rgbToHex(bs.backgroundColor);
  if ((rBg || null) !== (bBg || null)) issues.push(`bg: build ${bBg || 'transparent'} vs ref ${rBg || 'transparent'}`);
  if ((rs.borderRadius || '0px') !== (bs.borderRadius || '0px')) {
    strDiff('borderRadius', rs.borderRadius || '0px', bs.borderRadius || '0px');
  }
  if (Boolean(rs.boxShadow) !== Boolean(bs.boxShadow)) {
    issues.push(`boxShadow: build ${bs.boxShadow ? 'present' : 'MISSING'} vs ref "${rs.boxShadow || 'none'}"`);
  }
  if (Boolean(rs.backdropFilter) !== Boolean(bs.backdropFilter)) {
    issues.push(`backdropFilter: build "${bs.backdropFilter || 'none'}" vs ref "${rs.backdropFilter || 'none'}"`);
  }
  if (rs.gap !== bs.gap && (rs.gap || bs.gap)) strDiff('gap', rs.gap, bs.gap);
  if (refEl.lines && buildEl.lines && refEl.lines !== buildEl.lines) {
    issues.push(`lineWrap: build ${buildEl.lines} lines vs ref ${refEl.lines} lines`);
  }
  if (refEl.tag === 'img' && refEl.rect.height > 0 && buildEl.rect.height > 0) {
    const rAsp = refEl.rect.width / refEl.rect.height;
    const bAsp = buildEl.rect.width / buildEl.rect.height;
    if (Math.abs(rAsp - bAsp) > 0.12) {
      issues.push(`aspectRatio: build ${bAsp.toFixed(2)} vs ref ${rAsp.toFixed(2)}`);
    }
  }
  return issues;
}

function findHotspotBbox(diffRgba, w, h, baseY) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, count = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (diffRgba[i] === 255 && diffRgba[i + 1] === 40 && diffRgba[i + 2] === 90) {
        count += 1;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (count === 0) return null;
  return { x: x0, y: Math.round(baseY + y0), width: x1 - x0 + 1, height: y1 - y0 + 1, pixels: count };
}

function mapHotspotToElement(hotspot, buildSection) {
  if (!hotspot || !buildSection?.elements?.length) return null;
  const hx1 = hotspot.x, hy1 = hotspot.y, hx2 = hotspot.x + hotspot.width, hy2 = hotspot.y + hotspot.height;
  let best = null;
  let bestArea = 0;
  for (const el of buildSection.elements) {
    const r = el.rect;
    const ox = Math.max(0, Math.min(hx2, r.x + r.width) - Math.max(hx1, r.x));
    const oy = Math.max(0, Math.min(hy2, r.y + r.height) - Math.max(hy1, r.y));
    const area = ox * oy;
    if (area > bestArea) {
      bestArea = area;
      best = el;
    }
  }
  return best ? { selector: best.selector, tag: best.tag, text: best.text?.slice(0, 40) } : null;
}

const sectionDiffs = [];
let componentDiagnostics = null;
let componentNextFixes = [];

if (refIn.blueprint && buildIn.blueprint) {
  const refBp = await readJson(refIn.blueprint);
  const buildBp = await readJson(buildIn.blueprint);
  const count = Math.max(refBp.sections.length, buildBp.sections.length);
  const isSingleComponent = count === 1;

  for (let i = 0; i < count; i += 1) {
    const rSec = refBp.sections[i];
    const bSec = buildBp.sections[i];
    if (!rSec || !bSec) {
      sectionDiffs.push({
        sectionIndex: i + 1,
        label: (rSec || bSec).label,
        status: !bSec ? 'MISSING_IN_BUILD' : 'EXTRA_IN_BUILD',
        alignedMismatchPercent: 100,
        styleIssues: [!bSec ? 'Entire section missing in build' : 'Extra section not in reference'],
      });
      continue;
    }

    const secH = Math.max(1, Math.min(2000, Math.round(Math.max(rSec.rect.height, bSec.rect.height))));
    const [rBand, bBand] = await Promise.all([
      readRgbaBand(reference, Math.max(0, Math.round(isSingleComponent ? 0 : rSec.rect.y)), secH),
      readRgbaBand(build, Math.max(0, Math.round(isSingleComponent ? 0 : bSec.rect.y)), secH),
    ]);
    const diffBuf = Buffer.alloc(width * secH * 4);
    const secMismatch = pixelmatch(rBand, bBand, diffBuf, width, secH, {
      threshold,
      includeAA: false,
      diffColor: [255, 40, 90],
    });
    const alignedPct = Number(((secMismatch / (width * secH)) * 100).toFixed(2));
    const hotspot = findHotspotBbox(diffBuf, width, secH, bSec.rect.y);
    const hotspotElement = mapHotspotToElement(hotspot, bSec);

    // Semantic Zone Diagnostics for optical / WebGL / canvas sections OR single-component mode!
    let zoneDiagnostics = null;
    let nextFixes = [];
    const needsOpticalDiag =
      isSingleComponent ||
      Boolean(rSec.techFlags?.hasWebGL || rSec.techFlags?.canvasCount > 0 || rSec.techFlags?.hasOptical);
    if (needsOpticalDiag) {
      zoneDiagnostics = analyzeZoneDiagnostics(rBand, bBand, width, secH);
      nextFixes = buildNextFixes(zoneDiagnostics);
      if (isSingleComponent) {
        componentDiagnostics = zoneDiagnostics;
        componentNextFixes = nextFixes;
      }
    }

    const styleIssues = [];
    const hDelta = Math.round(bSec.rect.height - rSec.rect.height);
    if (Math.abs(hDelta) >= 4) {
      styleIssues.push({
        target: rSec.selector,
        deltas: [`section height: build ${Math.round(bSec.rect.height)}px vs ref ${Math.round(rSec.rect.height)}px (${hDelta > 0 ? '+' : ''}${hDelta}px)`],
      });
    }
    const rBg = rgbToHex(rSec.styles.backgroundColor);
    const bBg = rgbToHex(bSec.styles.backgroundColor);
    if ((rBg || null) !== (bBg || null)) {
      styleIssues.push({ target: rSec.selector, deltas: [`section bg: build ${bBg || 'transparent'} vs ref ${rBg || 'transparent'}`] });
    }
    if (rSec.styles.padding !== bSec.styles.padding) {
      styleIssues.push({ target: rSec.selector, deltas: [`section padding: build "${bSec.styles.padding || '0px'}" vs ref "${rSec.styles.padding || '0px'}"`] });
    }

    const usedBuild = new Set();
    for (const rEl of rSec.elements.slice(0, 25)) {
      let matchIdx = -1;
      if (rEl.text) {
        const needle = rEl.text.slice(0, 24).toLowerCase();
        matchIdx = bSec.elements.findIndex(
          (bEl, idx) => !usedBuild.has(idx) && bEl.tag === rEl.tag && (bEl.text || '').toLowerCase().includes(needle),
        );
      }
      if (matchIdx === -1) {
        matchIdx = bSec.elements.findIndex((bEl, idx) => !usedBuild.has(idx) && bEl.tag === rEl.tag);
      }
      if (matchIdx === -1) continue;
      usedBuild.add(matchIdx);
      const deltas = diffElementPair(rEl, bSec.elements[matchIdx]);
      if (deltas.length > 0) {
        styleIssues.push({
          target: `${rEl.tag}${rEl.text ? ` "${rEl.text.slice(0, 32)}"` : ''} (${bSec.elements[matchIdx].selector})`,
          deltas,
        });
      }
    }

    sectionDiffs.push({
      sectionIndex: i + 1,
      label: rSec.label,
      refY: Math.round(rSec.rect.y),
      buildY: Math.round(bSec.rect.y),
      heightDeltaPx: hDelta,
      alignedMismatchPercent: alignedPct,
      hotspot,
      hotspotElement,
      zoneDiagnostics,
      nextFixes,
      styleIssues: styleIssues.slice(0, 12),
    });
  }
} else if (height <= 1200) {
  // Raw PNG-to-PNG component compare without blueprints -> still compute semantic zone diagnostics!
  const [rBand, bBand] = await Promise.all([readRgbaBand(reference, 0, height), readRgbaBand(build, 0, height)]);
  componentDiagnostics = analyzeZoneDiagnostics(rBand, bBand, width, height);
  componentNextFixes = buildNextFixes(componentDiagnostics);
}

await rm(normalizedPath, { force: true });

const overall = Number(((mismatchedTotal / (width * height)) * 100).toFixed(2));
const firstDiverging = tiles.find((t) => t.mismatchPercent >= 1) ?? null;
const report = {
  comparedAt: new Date().toISOString(),
  viewport: vp,
  reference: { file: reference.file, width: reference.width, height: reference.height },
  build: { file: originalBuild.file, width: originalBuild.width, height: originalBuild.height },
  heightDeltaPx: build.height - reference.height,
  overallMismatchPercent: overall,
  firstDivergingTile: firstDiverging?.index ?? null,
  worstTiles: [...tiles].sort((a, b) => b.mismatchPercent - a.mismatchPercent).slice(0, 5).map((t) => t.index),
  overview: 'overview.png',
  tiles,
  sectionDiffs,
  componentDiagnostics,
  componentNextFixes,
};

await writeJson(join(outDir, 'report.json'), report);

console.log(`Viewport: ${vp} | Ref ${reference.width}x${reference.height} vs Build ${originalBuild.width}x${originalBuild.height}`);
console.log(`Height delta: ${report.heightDeltaPx > 0 ? '+' : ''}${report.heightDeltaPx}px | Overall mismatch: ${overall}% | First diverging tile: ${report.firstDivergingTile ?? 'none'}`);
if (sectionDiffs.length > 0) {
  console.log('\nSection-aligned diff + symbolic CSS + optical zone diagnostics:');
  for (const s of sectionDiffs) {
    console.log(`  [${s.sectionIndex}] ${s.label} — aligned mismatch ${s.alignedMismatchPercent}% | heightDelta ${s.heightDeltaPx >= 0 ? '+' : ''}${s.heightDeltaPx ?? 0}px`);
    if (s.zoneDiagnostics) {
      const z = s.zoneDiagnostics;
      console.log(`      optical zones: MAE=${z.meanMae} IoU=${z.silhouetteIoU} bg=${z.zones.backgroundMae} interior=${z.zones.interiorMae} bevel=${z.zones.bevelMae} rim=${z.zones.rimMae} contrastDelta=${z.contrastDelta}`);
    }
    if (s.nextFixes?.length) {
      console.log(`      optical fix: ${s.nextFixes[0]}`);
    }
    if (s.hotspotElement) {
      console.log(`      hotspot -> ${s.hotspotElement.selector} (${s.hotspot.width}x${s.hotspot.height} at y=${s.hotspot.y})`);
    }
    for (const issue of (s.styleIssues || []).slice(0, 4)) {
      if (typeof issue === 'string') console.log(`      • ${issue}`);
      else console.log(`      • ${issue.target}: ${issue.deltas.join('; ')}`);
    }
  }
} else if (componentDiagnostics) {
  const z = componentDiagnostics;
  console.log(`Optical zones: MAE=${z.meanMae} IoU=${z.silhouetteIoU} bg=${z.zones.backgroundMae} interior=${z.zones.interiorMae} bevel=${z.zones.bevelMae} rim=${z.zones.rimMae} contrastDelta=${z.contrastDelta}`);
  for (const fix of componentNextFixes) console.log(`  • ${fix}`);
}
console.log(`\nDiff images & report: ${outDir}`);

if (failAbove !== null && overall > failAbove) {
  console.error(`error: overall mismatch ${overall}% exceeds --fail-above ${failAbove}%`);
  process.exit(1);
}
