// Image tiling, banded stitching, side-by-side panels, contact sheets,
// PBR channel stats, AND Semantic Zone-Decomposed Diagnostic Attribution for unmake-web v2.0.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { fail, round } from './common.mjs';

const OPEN = { limitInputPixels: false };
export const FILLER_RGBA = [255, 0, 255, 255];

export function openImage(file) {
  return sharp(file, OPEN);
}

export function fromRawRgba(buffer, width, height) {
  return sharp(buffer, { raw: { width, height, channels: 4 }, ...OPEN });
}

export async function describeImage(file) {
  try {
    const meta = await openImage(file).metadata();
    return { file, width: meta.width, height: meta.height, channels: meta.channels };
  } catch (error) {
    fail(`cannot read image ${file}: ${error.message}`);
  }
}

export async function readRgbaBand(image, y, height) {
  const { width } = image;
  const band = Buffer.alloc(width * height * 4);
  for (let i = 0; i < band.length; i += 4) {
    band[i] = FILLER_RGBA[0];
    band[i + 1] = FILLER_RGBA[1];
    band[i + 2] = FILLER_RGBA[2];
    band[i + 3] = FILLER_RGBA[3];
  }
  const top = Math.max(0, y);
  const dstOffsetRows = Math.max(0, -y);
  const available = Math.min(height - dstOffsetRows, image.height - top);
  if (available > 0 && top < image.height) {
    const pixels = await openImage(image.file)
      .flatten({ background: '#ffffff' })
      .ensureAlpha()
      .extract({ left: 0, top, width, height: available })
      .raw()
      .toBuffer();
    pixels.copy(band, dstOffsetRows * width * 4);
  }
  return band;
}

export function escapeXml(value) {
  return String(value).replace(/[<>&"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

export async function captionStrip(width, height, labels) {
  const texts = labels
    .map(
      ({ x, text }) =>
        `<text x="${x + 10}" y="${Math.round(height * 0.68)}" font-family="Helvetica, Arial, sans-serif" font-size="13" font-weight="600" fill="#f4f4f5">${escapeXml(text)}</text>`,
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#111114"/>${texts}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function sliceIntoTiles(sourcePng, outDir, { tileHeight = 900, overlap = 80, overviewWidth = 480 } = {}) {
  const image = await describeImage(sourcePng);
  await mkdir(outDir, { recursive: true });
  const tiles = [];
  const step = tileHeight - overlap;
  for (let y = 0, index = 1; y < image.height; y += step, index += 1) {
    const height = Math.min(tileHeight, image.height - y);
    const file = `tile-${String(index).padStart(2, '0')}.png`;
    await openImage(sourcePng)
      .extract({ left: 0, top: y, width: image.width, height })
      .png()
      .toFile(join(outDir, file));
    tiles.push({ index, file, y, height });
    if (y + height >= image.height) break;
  }
  const overview = await openImage(sourcePng)
    .resize({ width: Math.min(overviewWidth, image.width) })
    .png()
    .toFile(join(outDir, 'overview.png'));

  const manifest = {
    source: sourcePng,
    width: image.width,
    height: image.height,
    tileHeight,
    overlap,
    overview: 'overview.png',
    overviewSize: { width: overview.width, height: overview.height },
    tiles,
  };
  await writeFile(join(outDir, 'tiles.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

export async function contactSheet(items, outFile, { columns = 3, cellWidth = 460, gap = 12 } = {}) {
  const usable = items.filter((item) => item?.buffer);
  if (usable.length === 0) return null;
  const captionHeight = 24;
  const cells = await Promise.all(
    usable.map(async ({ label, buffer }) => {
      const { data, info } = await sharp(buffer, OPEN)
        .resize({ width: cellWidth, withoutEnlargement: true })
        .png()
        .toBuffer({ resolveWithObject: true });
      return { label, data, width: info.width, height: info.height };
    }),
  );
  const composites = [];
  let top = gap;
  for (let start = 0; start < cells.length; start += columns) {
    const row = cells.slice(start, start + columns);
    for (const [col, cell] of row.entries()) {
      const left = gap + col * (cellWidth + gap);
      composites.push({ input: await captionStrip(cellWidth, captionHeight, [{ x: 0, text: cell.label }]), left, top });
      composites.push({ input: cell.data, left, top: top + captionHeight });
    }
    top += captionHeight + Math.max(...row.map((c) => c.height)) + gap;
  }
  const usedCols = Math.min(columns, cells.length);
  await sharp({
    create: { width: gap + usedCols * (cellWidth + gap), height: top, channels: 4, background: '#18181b' },
    limitInputPixels: false,
  })
    .composite(composites)
    .png()
    .toFile(outFile);
  return outFile;
}

/** Captures a full-page screenshot in 4000px bands to avoid Chromium max-texture truncation. */
export async function captureFullPageBanded(page, viewport, { animations = 'disabled', bandHeight = 4000 } = {}) {
  const pageHeight = await page.evaluate(() =>
    Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0),
  );
  const height = Math.max(pageHeight, viewport.height);
  const bands = [];
  for (let y = 0; y < height; y += bandHeight) {
    const h = Math.min(bandHeight, height - y);
    const input = await page.screenshot({
      fullPage: true,
      clip: { x: 0, y, width: viewport.width, height: h },
      animations,
      caret: 'hide',
      scale: 'css',
      type: 'png',
    });
    bands.push({ input, left: 0, top: y });
  }
  if (bands.length === 1) return { buffer: bands[0].input, width: viewport.width, height };
  const buffer = await sharp({
    create: { width: viewport.width, height, channels: 4, background: '#ffffff' },
    limitInputPixels: false,
  })
    .composite(bands)
    .png()
    .toBuffer();
  return { buffer, width: viewport.width, height };
}

/** Inspects R/G/B/A channel statistics for PBR channel-packed texture forensics. */
export async function analyzeTextureChannels(filePath) {
  const { data, info } = await openImage(filePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const totalPixels = info.width * info.height;
  const stats = [0, 1, 2, 3].map(() => ({ min: 255, max: 0, sum: 0, sumSq: 0, seen: new Set() }));
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 4; c += 1) {
      const v = data[i + c];
      const s = stats[c];
      if (v < s.min) s.min = v;
      if (v > s.max) s.max = v;
      s.sum += v;
      s.sumSq += v * v;
      if (s.seen.size <= 256) s.seen.add(v);
    }
  }
  const names = ['R', 'G', 'B', 'A'];
  const channels = stats.map((s, idx) => {
    const mean = s.sum / totalPixels;
    const std = Math.sqrt(Math.max(0, s.sumSq / totalPixels - mean * mean));
    return {
      channel: names[idx],
      min: s.min,
      max: s.max,
      mean: Number(mean.toFixed(1)),
      std: Number(std.toFixed(1)),
      uniqueValues: s.seen.size,
    };
  });
  const rgbDiverges =
    Math.abs(channels[0].mean - channels[1].mean) > 15 ||
    Math.abs(channels[1].mean - channels[2].mean) > 15 ||
    Math.abs(channels[0].std - channels[1].std) > 12 ||
    Math.abs(channels[1].std - channels[2].std) > 12;

  return {
    file: filePath,
    width: info.width,
    height: info.height,
    channels,
    likelyChannelPacked: rgbDiverges && channels[1].uniqueValues > 4,
  };
}

/**
 * Computes spatial-zone diff diagnostics ("x-ray vision" for shader/optical sections & components):
 * meanMAE, silhouette IoU, centroid shift, zone-split MAE (bg/interior/bevel/rim),
 * directional rim luma bias, chromatic fringe delta, and contrast/brightness deltas.
 */
export function analyzeZoneDiagnostics(refRaw, buildRaw, width, height) {
  const n = width * height;
  if (n < 16) return null;
  const refL = new Float32Array(n);
  const bldL = new Float32Array(n);
  const absErr = new Float32Array(n);

  const cornerIdx = [0, width - 1, (height - 1) * width, n - 1];
  let refBgSum = 0;
  let bldBgSum = 0;
  for (const ci of cornerIdx) {
    const o = ci * 4;
    refBgSum += 0.2126 * refRaw[o] + 0.7152 * refRaw[o + 1] + 0.0722 * refRaw[o + 2];
    bldBgSum += 0.2126 * buildRaw[o] + 0.7152 * buildRaw[o + 1] + 0.0722 * buildRaw[o + 2];
  }
  const refBgL = refBgSum / cornerIdx.length;
  const bldBgL = bldBgSum / cornerIdx.length;

  let refMeanL = 0;
  let bldMeanL = 0;
  let totalAbsErr = 0;
  let refInter = 0;
  let refUnion = 0;
  let refCx = 0, refCy = 0, refMass = 0;
  let bldCx = 0, bldCy = 0, bldMass = 0;

  const refLumaSample = [];
  const bldLumaSample = [];
  const stride = Math.max(1, Math.floor(n / 4096));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const i = p * 4;
      const rl = 0.2126 * refRaw[i] + 0.7152 * refRaw[i + 1] + 0.0722 * refRaw[i + 2];
      const bl = 0.2126 * buildRaw[i] + 0.7152 * buildRaw[i + 1] + 0.0722 * buildRaw[i + 2];
      refL[p] = rl;
      bldL[p] = bl;
      const err = (Math.abs(refRaw[i] - buildRaw[i]) + Math.abs(refRaw[i + 1] - buildRaw[i + 1]) + Math.abs(refRaw[i + 2] - buildRaw[i + 2])) / 3;
      absErr[p] = err;
      totalAbsErr += err;
      refMeanL += rl;
      bldMeanL += bl;
      if (p % stride === 0) {
        refLumaSample.push(rl);
        bldLumaSample.push(bl);
      }
      const rFg = Math.abs(rl - refBgL) > 14;
      const bFg = Math.abs(bl - bldBgL) > 14;
      if (rFg && bFg) refInter += 1;
      if (rFg || bFg) refUnion += 1;
      if (rFg) { refCx += x; refCy += y; refMass += 1; }
      if (bFg) { bldCx += x; bldCy += y; bldMass += 1; }
    }
  }

  refLumaSample.sort((a, b) => a - b);
  bldLumaSample.sort((a, b) => a - b);
  const pct = (arr, q) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * q)))] ?? 0;
  const refContrast = pct(refLumaSample, 0.95) - pct(refLumaSample, 0.05);
  const bldContrast = pct(bldLumaSample, 0.95) - pct(bldLumaSample, 0.05);

  let bgErr = 0, bgCnt = 0;
  let intErr = 0, intCnt = 0;
  let bevErr = 0, bevCnt = 0;
  let rimErr = 0, rimCnt = 0;
  let refRimRb = 0, bldRimRb = 0;
  const rimQuad = { tl: [0, 0], tr: [0, 0], bl: [0, 0], br: [0, 0] };

  const hx = width / 2;
  const hy = height / 2;
  const marginX = Math.max(4, width * 0.08);
  const marginY = Math.max(4, height * 0.08);
  const bevelX = Math.max(8, width * 0.2);
  const bevelY = Math.max(8, height * 0.2);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      const grad = Math.hypot(refL[p + 1] - refL[p - 1], refL[p + width] - refL[p - width]);
      const dxEdge = Math.min(x, width - 1 - x);
      const dyEdge = Math.min(y, height - 1 - y);
      const nearOuter = dxEdge < marginX || dyEdge < marginY;
      const inBevel = !nearOuter && (dxEdge < bevelX || dyEdge < bevelY);

      if (grad > 28) {
        rimErr += absErr[p];
        rimCnt += 1;
        const i = p * 4;
        refRimRb += Math.abs(refRaw[i] - refRaw[i + 2]);
        bldRimRb += Math.abs(buildRaw[i] - buildRaw[i + 2]);
        const bias = bldL[p] - refL[p];
        const qKey = y < hy ? (x < hx ? 'tl' : 'tr') : (x < hx ? 'bl' : 'br');
        rimQuad[qKey][0] += bias;
        rimQuad[qKey][1] += 1;
      } else if (nearOuter) {
        bgErr += absErr[p];
        bgCnt += 1;
      } else if (inBevel) {
        bevErr += absErr[p];
        bevCnt += 1;
      } else {
        intErr += absErr[p];
        intCnt += 1;
      }
    }
  }

  const qAvg = ([sum, cnt]) => (cnt > 0 ? round(sum / cnt, 1) : 0);
  return {
    meanMae: round(totalAbsErr / n, 2),
    silhouetteIoU: refUnion > 16 ? round(refInter / refUnion, 3) : 1.0,
    boxShift: {
      dx: refMass > 16 && bldMass > 16 ? round(bldCx / bldMass - refCx / refMass, 1) : 0,
      dy: refMass > 16 && bldMass > 16 ? round(bldCy / bldMass - refCy / refMass, 1) : 0,
    },
    zones: {
      backgroundMae: bgCnt > 0 ? round(bgErr / bgCnt, 2) : 0,
      interiorMae: intCnt > 0 ? round(intErr / intCnt, 2) : 0,
      bevelMae: bevCnt > 0 ? round(bevErr / bevCnt, 2) : 0,
      rimMae: rimCnt > 0 ? round(rimErr / rimCnt, 2) : 0,
    },
    rimLumaBias: {
      topLeft: qAvg(rimQuad.tl),
      topRight: qAvg(rimQuad.tr),
      bottomLeft: qAvg(rimQuad.bl),
      bottomRight: qAvg(rimQuad.br),
    },
    lumaBias: round((bldMeanL - refMeanL) / Math.max(1, n), 2),
    contrastDelta: round(bldContrast - refContrast, 2),
    chromaticFringeDelta: rimCnt > 0 ? round((bldRimRb - refRimRb) / rimCnt, 2) : 0,
  };
}

/** Generate ranked, concrete optical repair hints from semantic zone diagnostics. */
export function buildNextFixes(diag) {
  if (!diag || diag.meanMae <= 8) return [];
  const fixes = [];
  if (diag.silhouetteIoU < 0.85) {
    fixes.push(`Silhouette IoU is ${diag.silhouetteIoU} (shift dx=${diag.boxShift.dx}px, dy=${diag.boxShift.dy}px): align bounding size, corner radius, and squircleN first.`);
  }
  if (diag.zones.rimMae > Math.max(12, diag.zones.interiorMae * 1.4)) {
    const worst = Object.entries(diag.rimLumaBias).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    const dir = worst && worst[1] < 0 ? 'darker' : 'brighter';
    fixes.push(`Rim MAE (${diag.zones.rimMae}) dominates interior (${diag.zones.interiorMae}); ${worst?.[0] || 'rim'} is ${dir} by ${worst?.[1] ?? 0} luma — adjust rimIntensity/fresnelPower/keyAngle.`);
  }
  if (Math.abs(diag.chromaticFringeDelta) > 8) {
    fixes.push(`Chromatic R-B rim delta is ${diag.chromaticFringeDelta}: ${diag.chromaticFringeDelta < 0 ? 'increase' : 'decrease'} uDispersion / iridescence.`);
  }
  if (Math.abs(diag.contrastDelta) > 25) {
    fixes.push(`Contrast delta (p95-p5) is ${diag.contrastDelta}: ${diag.contrastDelta < 0 ? 'increase contrast / deepen darkHorizon' : 'soften contrast / lift shadows'}.`);
  }
  if (Math.abs(diag.lumaBias) > 18) {
    fixes.push(`Overall mean luma bias is ${diag.lumaBias}: ${diag.lumaBias < 0 ? 'brighten tint / exposure' : 'darken tint / background'}.`);
  }
  if (diag.zones.bevelMae > 14) {
    fixes.push(`Bevel zone MAE is ${diag.zones.bevelMae}: tune bevelWidth/refraction or run autotune.mjs.`);
  }
  return fixes.slice(0, 3);
}
