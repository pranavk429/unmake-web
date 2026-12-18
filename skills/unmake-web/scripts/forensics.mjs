#!/usr/bin/env node
// Deep White-Box Forensics Engine for unmake-web (by Pranav / @pranavk429).
// 1. Live WebGL/GLSL shader & uniform interceptor (injected before page scripts run)
// 2. CDP DOMDebugger.getEventListeners -> exact 100-line JS handler slicer (no 3MB bundle dumps!)
// 3. PBR R/G/B/A channel-packed texture analyzer (pure Node + sharp)
// 4. Graphics/motion library & canvas architecture inventory.
import { readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { launchBrowser } from './lib/browser.mjs';
import { fail, parseHttpUrl, parseSize, sleep, slugify, writeJson } from './lib/common.mjs';
import { analyzeTextureChannels } from './lib/image.mjs';

const HELP = `Usage: node forensics.mjs <url> [options]

Extracts WebGL/GLSL shaders, CDP event-listener JS handler slices, canvas architecture,
libraries, and PBR texture channel statistics — keeping every output compact on disk.

Options:
  --out <dir>           Output directory (default: .wre/forensics)
  --selector <css>      Focus event-listener extraction on this component/element subtree
  --viewport <WxH>      Viewport (default: 1440x900)
  --assets-dir <dir>    Inspect downloaded images for channel-packed PBR maps (default: .wre/reference/assets)
  --wait <ms>           Wait after load for WebGL/shaders to compile (default: 2000)
  -h, --help            Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: '.wre/forensics' },
    selector: { type: 'string' },
    viewport: { type: 'string', default: '1440x900' },
    'assets-dir': { type: 'string', default: '.wre/reference/assets' },
    wait: { type: 'string', default: '2000' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const target = parseHttpUrl(positionals[0], 'Target URL');
const viewport = parseSize(values.viewport, '--viewport');
const waitMs = Math.min(15000, Math.max(200, Number(values.wait) || 2000));
const outDir = values.out;

/** Pre-load hook capturing WebGL/GLSL shaders, uniforms, clearColor, and canvas contexts. */
function installForensicsHook() {
  if (window.__unmakeForensics) return;
  const shaders = [];
  const uniforms = new Set();
  const clearColors = [];
  const contexts = [];
  const shaderMeta = new WeakMap();

  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function patchedGetContext(type, attrs) {
    const ctx = origGetContext.call(this, type, attrs);
    if (ctx) {
      contexts.push({
        type: String(type),
        id: this.id || null,
        className: typeof this.className === 'string' ? this.className : '',
        width: this.width,
        height: this.height,
        attrs: attrs || null,
      });
    }
    return ctx;
  };

  function hookWebGLProto(proto, apiName) {
    if (!proto || proto.__unmakeHooked) return;
    proto.__unmakeHooked = true;

    const origCreateShader = proto.createShader;
    proto.createShader = function patchedCreateShader(type) {
      const shader = origCreateShader.call(this, type);
      if (shader) {
        const kind = type === this.VERTEX_SHADER ? 'vertex' : type === this.FRAGMENT_SHADER ? 'fragment' : String(type);
        shaderMeta.set(shader, { api: apiName, kind });
      }
      return shader;
    };

    const origShaderSource = proto.shaderSource;
    proto.shaderSource = function patchedShaderSource(shader, source) {
      const meta = shaderMeta.get(shader) || { api: apiName, kind: 'unknown' };
      const text = String(source || '');
      if (text && !shaders.some((s) => s.source === text)) {
        shaders.push({ index: shaders.length + 1, api: meta.api, kind: meta.kind, source: text });
      }
      return origShaderSource.call(this, shader, source);
    };

    const origGetUniform = proto.getUniformLocation;
    proto.getUniformLocation = function patchedGetUniform(program, name) {
      if (name) uniforms.add(String(name));
      return origGetUniform.call(this, program, name);
    };

    const origClearColor = proto.clearColor;
    proto.clearColor = function patchedClearColor(r, g, b, a) {
      const key = `${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)},${a.toFixed(3)}`;
      if (!clearColors.includes(key) && clearColors.length < 10) clearColors.push(key);
      return origClearColor.call(this, r, g, b, a);
    };
  }

  if (typeof WebGLRenderingContext !== 'undefined') hookWebGLProto(WebGLRenderingContext.prototype, 'webgl');
  if (typeof WebGL2RenderingContext !== 'undefined') hookWebGLProto(WebGL2RenderingContext.prototype, 'webgl2');

  window.__unmakeForensics = {
    dump() {
      const canvases = [...document.querySelectorAll('canvas')].map((c) => {
        const r = c.getBoundingClientRect();
        const st = getComputedStyle(c);
        return {
          id: c.id || null,
          className: typeof c.className === 'string' ? c.className : '',
          cssW: Math.round(r.width),
          cssH: Math.round(r.height),
          bufW: c.width,
          bufH: c.height,
          dprRatio: r.width > 0 ? Number((c.width / r.width).toFixed(2)) : 1,
          position: st.position,
          zIndex: st.zIndex,
          pointerEvents: st.pointerEvents,
          subFrustumCandidate: r.width > 20 && r.width < window.innerWidth * 0.7 && st.transform !== 'none',
        };
      });

      const libs = [];
      const check = (name, fn) => {
        try {
          if (fn()) libs.push(name);
        } catch {}
      };
      const has = (sel) => !!document.querySelector(sel);
      check('Three.js', () => !!window.THREE);
      check('GSAP', () => !!window.gsap || !!window.TweenMax);
      check('GSAP ScrollTrigger', () => !!window.ScrollTrigger);
      check('Lenis', () => !!window.lenis || document.documentElement.classList.contains('lenis'));
      check('Motion (Framer Motion)', () => has('[data-projection-id], [data-framer-appear-id], [data-framer-name]'));
      check('PixiJS', () => !!window.PIXI);
      check('Matter.js', () => !!window.Matter);
      check('anime.js', () => !!window.anime);
      check('Lottie', () => !!window.lottie || has('lottie-player, dotlottie-player'));
      check('Rive', () => !!window.rive);
      check('Spline', () => has('spline-viewer'));
      check('Swiper', () => has('.swiper, .swiper-container'));
      check('Embla', () => has('.embla, [class*="embla__"]'));
      check('Webflow', () => !!window.Webflow);

      // Check SVG procedural filters (feTurbulence, feDisplacementMap, feColorMatrix)
      const svgFilters = [...document.querySelectorAll('filter')].map((f) => ({
        id: f.id || null,
        primitives: [...f.children].map((c) => c.tagName),
      }));

      // Check inline SVG noise backgrounds
      const bodyBgImg = getComputedStyle(document.body).backgroundImage;
      const hasInlineSvgNoise = /feTurbulence|data:image\/svg\+xml/i.test(bodyBgImg);

      return {
        canvases,
        contexts,
        shaders,
        uniforms: [...uniforms],
        clearColors,
        libraries: libs,
        svgFilters,
        hasInlineSvgNoise,
      };
    },
  };
}

/** Lightweight pretty-slicer around a (line, col) in a minified or normal JS script. */
function sliceScriptSource(source, lineNumber, columnNumber, maxChars = 2400) {
  const lines = source.split(/\r?\n/);
  const targetLine = lines[lineNumber] ?? '';
  let snippet;
  if (targetLine.length > 400) {
    // Minified single-line bundle: slice centered around columnNumber and add readable newlines.
    const start = Math.max(0, columnNumber - 400);
    const end = Math.min(targetLine.length, columnNumber + maxChars - 400);
    snippet = targetLine
      .slice(start, end)
      .replace(/([;{}])/g, '$1\n')
      .replace(/\n{2,}/g, '\n');
  } else {
    const from = Math.max(0, lineNumber - 15);
    const to = Math.min(lines.length, lineNumber + 65);
    snippet = lines
      .slice(from, to)
      .map((l, idx) => `${String(from + idx + 1).padStart(4)} | ${l}`)
      .join('\n');
  }
  return snippet.slice(0, maxChars);
}

await mkdir(outDir, { recursive: true });
const browser = await launchBrowser();
const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
await context.addInitScript(installForensicsHook);
const page = await context.newPage();

// Enable CDP Debugger BEFORE navigation to index scriptIds -> URLs.
const cdp = await context.newCDPSession(page);
const scriptsById = new Map();
cdp.on('Debugger.scriptParsed', (event) => {
  scriptsById.set(event.scriptId, {
    url: event.url || '(inline)',
    length: event.length || 0,
  });
});
await cdp.send('Debugger.enable');
await cdp.send('DOM.enable');

let runtimeData;
const extractedHandlers = [];

try {
  process.stdout.write(`Running white-box forensics on ${target.href} ... `);
  await page.goto(target.href, { waitUntil: 'load', timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await sleep(waitMs);

  runtimeData = await page.evaluate(() => window.__unmakeForensics?.dump() ?? null);

  // Extract targeted event listeners via CDP DOMDebugger.getEventListeners.
  const targetExpr = values.selector
    ? `(() => {
        const root = document.querySelector(${JSON.stringify(values.selector)});
        if (!root) return [];
        return [root, ...root.querySelectorAll('canvas, button, a, [role="tab"], [role="button"], input')].slice(0, 10);
      })()`
    : `(() => {
        const els = [...document.querySelectorAll('canvas, [role="tablist"], [role="tab"], button, [class*="card" i], [data-interactive]')];
        return els.filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width >= 12 && r.height >= 12;
        }).slice(0, 12);
      })()`;

  const evalRes = await cdp.send('Runtime.evaluate', { expression: targetExpr, returnByValue: false });
  if (evalRes.result?.objectId) {
    const props = await cdp.send('Runtime.getProperties', {
      objectId: evalRes.result.objectId,
      ownProperties: true,
    });
    const seenLoc = new Set();
    const handlersDir = join(outDir, 'handlers');
    await mkdir(handlersDir, { recursive: true });

    const interestingEvents = new Set([
      'pointermove', 'pointerdown', 'pointerup', 'mousemove', 'mousedown',
      'touchstart', 'touchmove', 'wheel', 'scroll', 'click', 'keydown', 'dragstart',
    ]);

    for (const prop of props.result) {
      if (!/^\d+$/.test(prop.name) || !prop.value?.objectId) continue;
      const objId = prop.value.objectId;
      const desc = await cdp
        .send('Runtime.callFunctionOn', {
          objectId: objId,
          functionDeclaration: `function() { return { tag: this.tagName?.toLowerCase(), id: this.id || null, cls: String(this.className || '').slice(0, 60), text: (this.innerText || '').trim().slice(0, 40) }; }`,
          returnByValue: true,
        })
        .catch(() => null);
      const nodeLabel = desc?.result?.value || { tag: 'element' };

      const listenersRes = await cdp.send('DOMDebugger.getEventListeners', { objectId: objId, depth: 1 }).catch(() => ({ listeners: [] }));
      for (const listener of listenersRes.listeners || []) {
        if (!interestingEvents.has(listener.type)) continue;
        const locKey = `${listener.type}|${listener.scriptId}|${listener.lineNumber}|${listener.columnNumber}`;
        if (seenLoc.has(locKey)) continue;
        seenLoc.add(locKey);

        const scriptInfo = scriptsById.get(listener.scriptId) || { url: '(unknown)' };
        let file = null;
        try {
          const srcRes = await cdp.send('Debugger.getScriptSource', { scriptId: listener.scriptId });
          if (srcRes?.scriptSource) {
            const snippet = sliceScriptSource(srcRes.scriptSource, listener.lineNumber, listener.columnNumber);
            const fname = `${String(extractedHandlers.length + 1).padStart(2, '0')}-${listener.type}-${slugify(nodeLabel.id || nodeLabel.tag, 24)}.js`;
            await writeFile(
              join(handlersDir, fname),
              `// Event: ${listener.type} on <${nodeLabel.tag}${nodeLabel.id ? '#' + nodeLabel.id : ''}> (${nodeLabel.text || nodeLabel.cls})\n// Source: ${scriptInfo.url}:${listener.lineNumber + 1}:${listener.columnNumber + 1}\n\n${snippet}\n`,
              'utf8',
            );
            file = `handlers/${fname}`;
          }
        } catch {
          // Script source unavailable for native bindings.
        }
        extractedHandlers.push({
          event: listener.type,
          element: nodeLabel,
          scriptUrl: scriptInfo.url,
          line: listener.lineNumber + 1,
          column: listener.columnNumber + 1,
          file,
        });
      }
    }
  }
  console.log('done');
} finally {
  await browser.close();
}

// Write captured GLSL shaders to disk.
const shadersDir = join(outDir, 'shaders');
const savedShaders = [];
if (runtimeData?.shaders?.length) {
  await mkdir(shadersDir, { recursive: true });
  for (const sh of runtimeData.shaders) {
    const ext = sh.kind === 'vertex' ? 'vert.glsl' : sh.kind === 'fragment' ? 'frag.glsl' : 'glsl';
    const file = `shader-${String(sh.index).padStart(2, '0')}.${ext}`;
    await writeFile(join(shadersDir, file), `${sh.source.trim()}\n`, 'utf8');
    savedShaders.push({ index: sh.index, api: sh.api, kind: sh.kind, file: `shaders/${file}`, lines: sh.source.split('\n').length });
  }
}

// Inspect downloaded textures for PBR channel packing (R/G/B/A).
const pbrTextures = [];
try {
  const entries = await readdir(values['assets-dir']);
  for (const name of entries) {
    const ext = extname(name).toLowerCase();
    if (!['.png', '.webp', '.jpg', '.jpeg'].includes(ext)) continue;
    const stats = await analyzeTextureChannels(join(values['assets-dir'], name)).catch(() => null);
    if (stats && stats.likelyChannelPacked) {
      pbrTextures.push({ file: name, width: stats.width, height: stats.height, channels: stats.channels });
    }
  }
} catch {
  // No assets directory yet — skip PBR texture scan silently.
}

const report = {
  url: target.href,
  selector: values.selector ?? null,
  extractedAt: new Date().toISOString(),
  libraries: runtimeData?.libraries ?? [],
  canvases: runtimeData?.canvases ?? [],
  webglContexts: (runtimeData?.contexts ?? []).filter((c) => /webgl/i.test(c.type)),
  shaders: savedShaders,
  uniforms: runtimeData?.uniforms ?? [],
  clearColors: runtimeData?.clearColors ?? [],
  svgFilters: runtimeData?.svgFilters ?? [],
  hasInlineSvgNoise: runtimeData?.hasInlineSvgNoise ?? false,
  eventHandlers: extractedHandlers,
  channelPackedTextures: pbrTextures,
};

await writeJson(join(outDir, 'forensics.json'), report);

console.log(`Forensics saved to ${outDir}/forensics.json`);
console.log(`- Libraries: ${report.libraries.length ? report.libraries.join(', ') : 'none detected'}`);
console.log(`- Canvases: ${report.canvases.length} | GLSL shaders captured: ${savedShaders.length} | Uniforms: ${report.uniforms.length}`);
console.log(`- CDP event handlers sliced: ${extractedHandlers.length} | PBR channel-packed textures: ${pbrTextures.length}`);
console.log(`Next: node inspect.mjs shaders  (or inspect handler slices in ${outDir}/handlers/)`);
