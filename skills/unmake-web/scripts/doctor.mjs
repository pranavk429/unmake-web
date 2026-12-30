#!/usr/bin/env node
// Runtime prerequisite check for unmake-web v4.2 (by Pranav / @pranavk429).
import { acquireBrowserContext, shutdownDaemon } from './lib/browser.mjs';

console.log('unmake-web v4.2 doctor — by Pranav (@pranavk429)');
console.log(`- Node.js: ${process.versions.node}`);

for (const pkg of ['playwright-core', 'sharp', 'pixelmatch']) {
  try {
    await import(pkg);
    console.log(`- ${pkg}: installed (ok)`);
  } catch (err) {
    console.error(`- ${pkg}: MISSING (${err.message})`);
    process.exit(1);
  }
}

const session = await acquireBrowserContext({ viewport: { width: 320, height: 240 } });
try {
  const gl = await session.page.evaluate(() => {
    const c = document.createElement('canvas');
    const ctx = c.getContext('webgl2');
    if (!ctx) return null;
    const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
    return dbg ? ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER);
  });
  console.log(`- Warm Chromium Daemon: ${session.isDaemon ? 'connected (ok)' : 'ephemeral fallback (WARN)'}`);
  console.log(`- Headless WebGL2: ${gl || 'unavailable'} (${gl ? 'ok' : 'WARN'})`);
} finally {
  await session.release();
  await shutdownDaemon();
}

console.log('\nAll checks passed.');
