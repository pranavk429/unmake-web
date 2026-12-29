// Fast Perceptual Comparison Engine (OKLab + Sobel Edge + Silhouette IoU + Zone MAE)
// and 3-Panel Heatmap Strip Generator for unmake-web v4.0 (by Pranav / @pranavk429).
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import sharp from 'sharp';
import { round } from './common.mjs';

const LIN_LUT = Float32Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});

function rgbToOklab(r, g, b) {
  const lr = LIN_LUT[r];
  const lg = LIN_LUT[g];
  const lb = LIN_LUT[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function estimateBorderRgb(rgba, w, h) {
  const samples = [];
  const sx = Math.max(1, Math.floor(w / 24));
  const sy = Math.max(1, Math.floor(h / 24));
  const add = (x, y) => {
    const i = (y * w + x) * 4;
    samples.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
  };
  for (let x = 0; x < w; x += sx) {
    add(x, 0);
    add(x, h - 1);
  }
  for (let y = 0; y < h; y += sy) {
    add(0, y);
    add(w - 1, y);
  }
  const med = (ch) => {
    const arr = samples.map((s) => s[ch]).sort((a, b) => a - b);
    return arr[Math.floor(arr.length / 2)] ?? 0;
  };
  return [med(0), med(1), med(2)];
}

async function decodeResized(input, w, h) {
  const { data } = await sharp(input, { limitInputPixels: false })
    .flatten({ background: '#000000' })
    .resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 1 } })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data;
}

export async function comparePerceptual(refInput, buildInput, { maxSide = 480 } = {}) {
  const [rm, bm] = await Promise.all([
    sharp(refInput, { limitInputPixels: false }).metadata(),
    sharp(buildInput, { limitInputPixels: false }).metadata(),
  ]);
  const refW = rm.width || 1;
  const refH = rm.height || 1;
  const buildW = bm.width || 1;
  const buildH = bm.height || 1;
  const sizeMismatch = Math.max(refW, buildW) / Math.max(1, Math.min(refW, buildW)) > 1.15 || Math.max(refH, buildH) / Math.max(1, Math.min(refH, buildH)) > 1.2;

  const scale = Math.min(1, maxSide / Math.max(refW, refH));
  const W = Math.max(8, Math.round(refW * scale));
  const H = Math.max(8, Math.round(refH * scale));
  const [rData, bData] = await Promise.all([decodeResized(refInput, W, H), decodeResized(buildInput, W, H)]);

  const N = W * H;
  const refBg = estimateBorderRgb(rData, W, H);
  const buildBg = estimateBorderRgb(bData, W, H);
  const rLuma = new Float32Array(N);
  const bLuma = new Float32Array(N);

  let sumLab = 0;
  let sumRgb = 0;
  let inter = 0;
  let union = 0;
  let mismatch = 0;

  for (let p = 0, i = 0; p < N; p++, i += 4) {
    const rr = rData[i];
    const rg = rData[i + 1];
    const rb = rData[i + 2];
    const br = bData[i];
    const bg = bData[i + 1];
    const bb = bData[i + 2];
    const [rL, ra, rbb] = rgbToOklab(rr, rg, rb);
    const [bL, ba, bbb] = rgbToOklab(br, bg, bb);
    const dLab = Math.hypot(rL - bL, ra - ba, rbb - bbb);
    sumLab += dLab;
    const pxMae = (Math.abs(rr - br) + Math.abs(rg - bg) + Math.abs(rb - bb)) / 3;
    sumRgb += pxMae;
    if (dLab > 0.045 || pxMae > 12) mismatch++;

    rLuma[p] = 0.2126 * rr + 0.7152 * rg + 0.0722 * rb;
    bLuma[p] = 0.2126 * br + 0.7152 * bg + 0.0722 * bb;

    const rf = Math.hypot(rr - refBg[0], rg - refBg[1], rb - refBg[2]) > 22;
    const bf = Math.hypot(br - buildBg[0], bg - buildBg[1], bb - buildBg[2]) > 22;
    if (rf || bf) {
      union++;
      if (rf && bf) inter++;
    }
  }

  let edgeDiff = 0;
  let edgeEnergy = 0;
  const innerN = Math.max(1, (W - 2) * (H - 2));
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = y * W + x;
      const re = Math.hypot(rLuma[idx + 1] - rLuma[idx - 1], rLuma[idx + W] - rLuma[idx - W]);
      const be = Math.hypot(bLuma[idx + 1] - bLuma[idx - 1], bLuma[idx + W] - bLuma[idx - W]);
      edgeDiff += Math.abs(re - be);
      edgeEnergy += Math.max(re, be);
    }
  }

  const oklabDelta = sumLab / N;
  const meanMAE = sumRgb / N;
  const colorScore = Math.max(0, 1 - oklabDelta / 0.35);
  const silhouetteIoU = union > 0 ? inter / union : colorScore;
  const edgeAlignment = edgeEnergy > 1e-3 ? Math.max(0, 1 - edgeDiff / (edgeEnergy + innerN * 2)) : colorScore;
  const rawScore = 100 * (0.45 * colorScore + 0.25 * edgeAlignment + 0.2 * silhouetteIoU + 0.1 * Math.max(0, 1 - meanMAE / 120));
  const matchScore = oklabDelta === 0 && !sizeMismatch ? 100 : round(Math.max(0, Math.min(100, sizeMismatch ? rawScore * 0.75 : rawScore)), 1);

  return {
    matchScore,
    oklabDelta: round(oklabDelta, 4),
    edgeAlignment: round(edgeAlignment, 3),
    silhouetteIoU: round(silhouetteIoU, 3),
    meanMAE: round(meanMAE, 2),
    mismatchPercent: round((mismatch / N) * 100, 2),
    sizeMismatch,
    refSize: { width: refW, height: refH },
    buildSize: { width: buildW, height: buildH },
  };
}

export async function renderComparisonStrip(refInput, buildInput, outPath) {
  const rm = await sharp(refInput, { limitInputPixels: false }).metadata();
  const scale = Math.min(1, 480 / Math.max(rm.width || 1, rm.height || 1));
  const W = Math.max(32, Math.round((rm.width || 320) * scale));
  const H = Math.max(32, Math.round((rm.height || 240) * scale));
  const [rData, bData] = await Promise.all([decodeResized(refInput, W, H), decodeResized(buildInput, W, H)]);

  const heat = Buffer.alloc(W * H * 4);
  for (let p = 0, i = 0; p < W * H; p++, i += 4) {
    const [rL, ra, rbb] = rgbToOklab(rData[i], rData[i + 1], rData[i + 2]);
    const [bL, ba, bbb] = rgbToOklab(bData[i], bData[i + 1], bData[i + 2]);
    const d = Math.min(1, Math.hypot(rL - bL, ra - ba, rbb - bbb) / 0.25);
    heat[i] = Math.round(18 + 237 * Math.min(1, d * 1.4));
    heat[i + 1] = Math.round(22 + 190 * Math.sin(d * Math.PI));
    heat[i + 2] = Math.round(40 + 180 * Math.max(0, 1 - d * 1.5));
    heat[i + 3] = 255;
  }

  const gap = 8;
  const [refPng, buildPng, heatPng] = await Promise.all([
    sharp(rData, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer(),
    sharp(bData, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer(),
    sharp(heat, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer(),
  ]);

  await mkdir(dirname(outPath), { recursive: true });
  await sharp({ create: { width: W * 3 + gap * 2, height: H, channels: 4, background: { r: 12, g: 14, b: 20, alpha: 1 } } })
    .composite([
      { input: refPng, left: 0, top: 0 },
      { input: buildPng, left: W + gap, top: 0 },
      { input: heatPng, left: (W + gap) * 2, top: 0 },
    ])
    .png()
    .toFile(outPath);
  return outPath;
}
