// Shared CLI, URL, SSRF, security, path, JSON, and formatting utilities for unmake-web v4.0 (by Pranav / @pranavk429).
import { lookup } from 'node:dns/promises';
import { mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { isIPv4, isIPv6 } from 'node:net';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export function fail(message, code = 1) {
  console.error(`error: ${message}`);
  process.exit(code);
}

export function parseSize(value, label = '--viewport') {
  const match = /^(\d{1,5})x(\d{1,5})$/.exec(String(value).trim());
  if (!match) fail(`${label} must look like 1440x900, got "${value}"`);
  const rawW = Number(match[1]);
  const rawH = Number(match[2]);
  if (rawW <= 0 || rawH <= 0) fail(`${label} dimensions must be positive, got "${value}"`);
  return {
    width: Math.min(4096, Math.max(64, rawW)),
    height: Math.min(4096, Math.max(64, rawH)),
  };
}

export function parseHttpUrl(value, label = 'URL') {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${label} is not a valid URL: "${value}". Include http:// or https://`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    fail(`${label} must start with http:// or https://`);
  }
  return url;
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && (b === 168 || (b === 0 && c === 0))) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

function stripHost(hostname) {
  let host = String(hostname || '').trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  return host.replace(/\.+$/, '');
}

export function isPrivateHost(hostname) {
  const host = stripHost(hostname);
  if (!host) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain')
  ) {
    return true;
  }
  if (isIPv4(host)) return isPrivateIpv4(host);
  if (isIPv6(host.split('%')[0])) {
    const clean = host.split('%')[0];
    if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) {
      return true;
    }
    if (clean.startsWith('::ffff:')) {
      const tail = clean.slice(7);
      if (isIPv4(tail)) return isPrivateIpv4(tail);
    }
  }
  return false;
}

export async function assertSafeUrl(urlStr, { allowLocal = false } = {}) {
  const url = parseHttpUrl(urlStr, 'URL');
  if (allowLocal) return url;
  if (isPrivateHost(url.hostname)) {
    throw new Error(`Blocked private/local host "${url.hostname}". Pass --allow-local to explicitly allow local URLs.`);
  }
  const bare = stripHost(url.hostname);
  if (!isIPv4(bare) && !isIPv6(bare.split('%')[0])) {
    let records;
    try {
      records = await lookup(bare, { all: true, verbatim: true });
    } catch (err) {
      throw new Error(`DNS resolution failed for "${url.hostname}": ${err.message}`);
    }
    for (const rec of records || []) {
      if (isPrivateHost(rec.address)) {
        throw new Error(`Blocked "${url.hostname}" (resolves to private IP ${rec.address}). Pass --allow-local to override.`);
      }
    }
  }
  return url;
}

export async function writeJson(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true });
  const payload = `${JSON.stringify(data, null, 2)}\n`;
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  try {
    await writeFile(tmpPath, payload, 'utf8');
    await rename(tmpPath, filePath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

export async function readJson(filePath, label = filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (err) {
    fail(`cannot read ${label}: ${err.message}`);
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function round(value, decimals = 2, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const factor = 10 ** Math.max(0, Math.min(12, Math.trunc(decimals)));
  const res = Math.round(n * factor) / factor;
  return Object.is(res, -0) ? 0 : res;
}

export function slugify(text, maxLen = 40) {
  return (
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, maxLen) || 'item'
  );
}

export function isPathContained(rootDir, targetPath) {
  if (!rootDir || !targetPath) return false;
  const resolvedRoot = resolve(String(rootDir));
  const resolvedTarget = resolve(resolvedRoot, String(targetPath));
  const rel = relative(resolvedRoot, resolvedTarget);
  if (rel === '') return true;
  if (rel === '..' || rel.startsWith(`..${sep}`) || rel.startsWith('../') || isAbsolute(rel)) return false;
  return true;
}

export async function assertContainedRealpath(rootDir, targetPath) {
  const realRoot = await realpath(resolve(String(rootDir)));
  const realTarget = await realpath(resolve(realRoot, String(targetPath)));
  if (!isPathContained(realRoot, realTarget)) {
    throw new Error(`Path "${targetPath}" escapes root "${rootDir}"`);
  }
  return realTarget;
}
