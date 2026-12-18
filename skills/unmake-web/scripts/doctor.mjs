#!/usr/bin/env node
// Checks runtime prerequisites for unmake-web (by Pranav / @pranavk429).
import { launchBrowser } from './lib/browser.mjs';

const major = Number(process.versions.node.split('.')[0]);
console.log(`unmake-web doctor — by Pranav (@pranavk429)`);
console.log(`- Node.js: ${process.versions.node} ${major >= 20 ? '(ok)' : '(requires >=20)'}`);
if (major < 20) process.exit(1);

for (const pkg of ['playwright-core', 'sharp', 'pixelmatch']) {
  try {
    await import(pkg);
    console.log(`- ${pkg}: ok`);
  } catch (error) {
    console.error(`- ${pkg}: MISSING (${error.message})`);
    process.exit(1);
  }
}

const browser = await launchBrowser();
const version = browser.version();
const source = browser.__unmakeSource || 'unknown';
await browser.close();
console.log(`- Chromium: ${version} via ${source} (ok)`);
console.log('All checks passed.');
