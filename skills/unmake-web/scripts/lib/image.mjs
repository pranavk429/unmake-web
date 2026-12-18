// Image tiling, banded stitching, side-by-side panels, and contact sheets via sharp.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { fail } from './common.mjs';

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
  // Heuristic: likely channel-packed PBR if R/G/B means or stds diverge significantly.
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
