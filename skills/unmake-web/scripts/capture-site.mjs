#!/usr/bin/env node
// Single-Pass Warm-Daemon Website Extractor with 4-Sensor Scroll Choreography Engine,
// Exact .woff2 Font Harvest, Geometry-Locked DOM/SVG Extraction, Multi-Pass GPU Causality,
// and Clean-Room Adaptive Engine for unmake-web v4.2 (by Pranav / @pranavk429).
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { buildScrollTimeline, classifyArchitecture, waitForSettledFrame } from './lib/adaptive.mjs';
import { acquireBrowserContext } from './lib/browser.mjs';
import { assertSafeUrl, fail, isPrivateHost, parseSize, round, slugify, writeJson } from './lib/common.mjs';
import { annotateContainerProportions, makeSvgSelfContained, optimizeGeometryTree } from './lib/geometry-dom.mjs';
import { debloatGlsl } from './lib/glsl-debloat.mjs';

const HELP = `Usage: node capture-site.mjs <url> [options]

Single-pass warm-daemon full-site extractor (~5-10s):
  - Desktop & mobile screenshots + section tiles
  - Exact .woff2 font harvest (assets/fonts/ + styles/fonts.css) + live phrase metrics
  - Geometry-locked DOM trees (width/height/aspectRatio/objectFit/flex/gridColumn/gridRow)
  - Self-contained SVG illustrations (baked viewBox, rendered width/height, currentColor)
  - 4-Sensor Scroll Choreography Engine (Lenis/native/wheel + GSAP ScrollTrigger + full-spectrum deltas + 5-frame visual scroll storyboards)
  - Multi-pass WebGL/WebGPU DAG + uniform causality (time/pointer/scroll/resolution/const)
  - 0ms CSS.forcePseudoState (:hover/:active/:focus-visible) on interactive components

Options:
  --out <dir>          Output directory (default: .wre)
  --desktop <WxH>      Desktop viewport (default: 1440x900)
  --mobile <WxH>       Mobile viewport (default: 390x844)
  --theme <light|dark> Emulate color scheme
  --allow-local        Allow localhost / private network URLs (blocked by default)
  --no-mobile          Skip mobile reference screenshot
  --no-assets          Skip downloading raster images
  -h, --help           Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: '.wre' },
    desktop: { type: 'string', default: '1440x900' },
    mobile: { type: 'string', default: '390x844' },
    theme: { type: 'string' },
    'allow-local': { type: 'boolean', default: false },
    'no-mobile': { type: 'boolean', default: false },
    'no-assets': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

let target;
try {
  target = await assertSafeUrl(positionals[0], { allowLocal: values['allow-local'] });
} catch (err) {
  fail(err.message);
}

const desktopVp = parseSize(values.desktop, '--desktop');
const mobileVp = parseSize(values.mobile, '--mobile');
if (values.theme && !['light', 'dark'].includes(values.theme)) fail('--theme must be light or dark');

const outDir = resolve(values.out);
const pad2 = (n) => String(n).padStart(2, '0');

/** Pre-load WebGL/WebGPU + GSAP/Lenis observer hook. */
function installPreloadHooks() {
  if (window.__wreV4Hook) return;

  const shaders = [];
  const webgpuShaders = [];
  const textures = [];
  const uniformValues = {};
  const shaderMeta = new WeakMap();
  const programMeta = new WeakMap();
  const fboMeta = new WeakMap();
  const texMeta = new WeakMap();
  const uniformLocMeta = new WeakMap();
  let progSeq = 0;
  let fboSeq = 0;
  let texSeq = 0;
  let capturingPasses = false;
  const passes = [];

  function hookGl(proto, api) {
    if (!proto || proto.__wreV4) return;
    proto.__wreV4 = true;
    const states = new WeakMap();
    const getSt = (gl) => {
      let s = states.get(gl);
      if (!s) {
        s = { prog: null, fbo: null, unit: 0, tex: {} };
        states.set(gl, s);
      }
      return s;
    };

    const origCS = proto.createShader;
    proto.createShader = function (type) {
      const sh = origCS.call(this, type);
      if (sh) shaderMeta.set(sh, { api, kind: type === this.VERTEX_SHADER ? 'vertex' : 'fragment', index: null });
      return sh;
    };
    const origSS = proto.shaderSource;
    proto.shaderSource = function (sh, src) {
      const m = shaderMeta.get(sh) || { api, kind: 'fragment', index: null };
      const text = String(src || '');
      if (text) {
        let ex = shaders.find((s) => s.source === text && s.kind === m.kind);
        if (!ex) {
          ex = { index: shaders.length + 1, api, kind: m.kind, source: text };
          shaders.push(ex);
        }
        m.index = ex.index;
        shaderMeta.set(sh, m);
      }
      return origSS.call(this, sh, src);
    };
    const origCP = proto.createProgram;
    proto.createProgram = function () {
      const p = origCP.call(this);
      if (p) programMeta.set(p, { id: ++progSeq, v: null, f: null, vIdx: null, fIdx: null });
      return p;
    };
    const origAS = proto.attachShader;
    proto.attachShader = function (p, sh) {
      const pm = programMeta.get(p);
      const sm = shaderMeta.get(sh);
      if (pm && sm) {
        if (sm.kind === 'vertex') {
          pm.v = sh;
          pm.vIdx = sm.index;
        } else {
          pm.f = sh;
          pm.fIdx = sm.index;
        }
      }
      return origAS.call(this, p, sh);
    };
    const origLP = proto.linkProgram;
    if (origLP) {
      proto.linkProgram = function (p) {
        const pm = programMeta.get(p);
        if (pm) {
          if (pm.v) pm.vIdx = shaderMeta.get(pm.v)?.index ?? pm.vIdx;
          if (pm.f) pm.fIdx = shaderMeta.get(pm.f)?.index ?? pm.fIdx;
        }
        return origLP.call(this, p);
      };
    }
    const origUP = proto.useProgram;
    proto.useProgram = function (p) {
      getSt(this).prog = p;
      return origUP.call(this, p);
    };
    const origCF = proto.createFramebuffer;
    proto.createFramebuffer = function () {
      const f = origCF.call(this);
      if (f) fboMeta.set(f, `FBO#${++fboSeq}`);
      return f;
    };
    const origBF = proto.bindFramebuffer;
    proto.bindFramebuffer = function (t, f) {
      getSt(this).fbo = f;
      return origBF.call(this, t, f);
    };
    const origCT = proto.createTexture;
    proto.createTexture = function () {
      const t = origCT.call(this);
      if (t) texMeta.set(t, `TEX#${++texSeq}`);
      return t;
    };
    const origAT = proto.activeTexture;
    proto.activeTexture = function (u) {
      getSt(this).unit = u - this.TEXTURE0;
      return origAT.call(this, u);
    };
    const origBT = proto.bindTexture;
    proto.bindTexture = function (tgt, t) {
      const st = getSt(this);
      st.tex[st.unit] = t;
      return origBT.call(this, tgt, t);
    };
    const origTI = proto.texImage2D;
    proto.texImage2D = function (...args) {
      const st = getSt(this);
      const tid = st.tex[st.unit] ? texMeta.get(st.tex[st.unit]) : null;
      const src = args.length === 6 ? args[5] : args[8];
      if (tid && src && (src instanceof HTMLImageElement || src instanceof HTMLCanvasElement) && textures.length < 10 && !textures.some((x) => x.id === tid)) {
        const w = src.naturalWidth || src.width || 0;
        const h = src.naturalHeight || src.height || 0;
        if (w > 0 && h > 0) {
          try {
            const c = document.createElement('canvas');
            const sc = Math.min(1, 512 / Math.max(w, h));
            c.width = Math.max(1, Math.round(w * sc));
            c.height = Math.max(1, Math.round(h * sc));
            c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
            textures.push({ id: tid, width: c.width, height: c.height, dataUrl: c.toDataURL('image/png') });
          } catch {}
        }
      }
      return origTI.apply(this, args);
    };

    const origGUL = proto.getUniformLocation;
    proto.getUniformLocation = function (p, name) {
      const loc = origGUL.call(this, p, name);
      if (loc) uniformLocMeta.set(loc, String(name));
      return loc;
    };
    const setU = (loc, val) => {
      const n = uniformLocMeta.get(loc);
      if (n) uniformValues[n] = val;
    };
    for (const [fn, ar] of [['uniform1f', 1], ['uniform1i', 1], ['uniform2f', 2], ['uniform3f', 3], ['uniform4f', 4]]) {
      const orig = proto[fn];
      if (!orig) continue;
      proto[fn] = function (loc, ...vals) {
        try {
          setU(loc, ar === 1 ? vals[0] : vals.slice(0, ar));
        } catch {}
        return orig.call(this, loc, ...vals);
      };
    }
    for (const fn of ['uniform1fv', 'uniform2fv', 'uniform3fv', 'uniform4fv', 'uniformMatrix3fv', 'uniformMatrix4fv']) {
      const orig = proto[fn];
      if (!orig) continue;
      const isMat = fn.includes('Matrix');
      proto[fn] = function (loc, ...args) {
        try {
          const v = isMat ? args[1] : args[0];
          setU(loc, Array.isArray(v) || ArrayBuffer.isView(v) ? Array.from(v).slice(0, 16) : v);
        } catch {}
        return orig.call(this, loc, ...args);
      };
    }
    for (const dfn of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const orig = proto[dfn];
      if (!orig) continue;
      proto[dfn] = function (...args) {
        if (capturingPasses && passes.length < 64) {
          const st = getSt(this);
          const pm = st.prog ? programMeta.get(st.prog) : null;
          passes.push({
            programId: pm?.id ?? null,
            vertexIndex: pm?.vIdx ?? null,
            fragmentIndex: pm?.fIdx ?? null,
            fboTarget: st.fbo ? fboMeta.get(st.fbo) : 'SCREEN',
            call: dfn,
            count: args[1] ?? 0,
          });
        }
        return orig.apply(this, args);
      };
    }
  }

  hookGl(window.WebGLRenderingContext?.prototype, 'webgl');
  hookGl(window.WebGL2RenderingContext?.prototype, 'webgl2');
  if (window.GPUDevice?.prototype?.createShaderModule) {
    const origW = window.GPUDevice.prototype.createShaderModule;
    window.GPUDevice.prototype.createShaderModule = function (desc) {
      if (desc?.code) webgpuShaders.push({ index: webgpuShaders.length + 1, label: desc.label || null, code: String(desc.code) });
      return origW.call(this, desc);
    };
  }

  window.__wreV4Hook = {
    startPasses() {
      passes.length = 0;
      capturingPasses = true;
    },
    stopPasses() {
      capturingPasses = false;
      return passes.slice();
    },
    snapshotUniforms() {
      return JSON.parse(JSON.stringify(uniformValues));
    },
    getData() {
      return { shaders, webgpuShaders, textures };
    },
  };
}

function valsDiffer(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) > 1e-4;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return true;
    return a.some((v, i) => Math.abs(Number(v) - Number(b[i])) > 1e-4);
  }
  return JSON.stringify(a) !== JSON.stringify(b);
}

function classifyGpuUniforms(idle0, idle1, scrolled, pointer) {
  const names = new Set([
    ...Object.keys(idle0 || {}),
    ...Object.keys(idle1 || {}),
    ...Object.keys(scrolled || {}),
    ...Object.keys(pointer || {}),
  ]);
  const out = {};
  for (const name of names) {
    const v0 = idle0?.[name];
    const v1 = idle1?.[name];
    const vs = scrolled?.[name];
    const vp = pointer?.[name];
    const chIdle = v0 !== undefined && v1 !== undefined && valsDiffer(v0, v1);
    const chScroll = v1 !== undefined && vs !== undefined && valsDiffer(v1, vs);
    const chPtr = v1 !== undefined && vp !== undefined && valsDiffer(v1, vp);
    const low = name.toLowerCase();

    let role = 'constant';
    if (/scroll|progress|offset/.test(low) || (!chIdle && chScroll)) role = 'scroll';
    else if (/mouse|pointer|cursor|hover/.test(low) || (!chIdle && chPtr)) role = 'pointer';
    else if (/res|size|viewport|aspect|dpr/.test(low) && Array.isArray(v0) && v0.length === 2) role = 'resolution';
    else if (chIdle || /time|clock|tick/.test(low)) role = 'time';
    out[name] = { role, value: vs ?? v1 ?? v0 ?? null };
  }
  return out;
}

const PSEUDO_PROPS = [
  'background-color', 'background-image', 'color', 'border-color', 'border-radius',
  'box-shadow', 'transform', 'opacity', 'filter', 'backdrop-filter', 'outline',
];

function camel(k) {
  return k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function classifyRichMedia(url, mimeType = '') {
  const u = String(url || '').toLowerCase();
  const m = String(mimeType || '').toLowerCase();
  const path = u.split(/[?#]/)[0];
  if (path.endsWith('.glb') || m.includes('gltf-binary')) return 'glb';
  if (path.endsWith('.gltf') || m.includes('gltf+json')) return 'gltf';
  if (path.endsWith('.ktx2') || m.includes('ktx2')) return 'ktx2';
  if (path.endsWith('.hdr') || path.endsWith('.exr')) return 'hdr';
  if (path.endsWith('.riv')) return 'rive';
  if (path.endsWith('.mp4') || m.includes('video/mp4')) return 'video-mp4';
  if (path.endsWith('.webm') || m.includes('video/webm')) return 'video-webm';
  if (path.endsWith('.lottie') || (/lottie/.test(path) && path.endsWith('.json'))) return 'lottie';
  if (/(?:draco|basis|rive).*(?:\.wasm|\.js)$|(?:draco_decoder|basis_transcoder)/.test(path)) return 'decoder';
  return null;
}

async function stitchStoryboard(frameBuffers, outPath) {
  if (frameBuffers.length === 0) return null;
  const tileW = 320;
  const meta0 = await sharp(frameBuffers[0]).metadata();
  const tileH = Math.max(80, Math.round(tileW * ((meta0.height || 900) / Math.max(1, meta0.width || 1440))));
  const gap = 8;
  const resized = await Promise.all(
    frameBuffers.map((buf) => sharp(buf).resize(tileW, tileH, { fit: 'cover' }).png().toBuffer()),
  );
  const totalW = resized.length * tileW + (resized.length - 1) * gap;
  await mkdir(resolve(outPath, '..'), { recursive: true });
  await sharp({ create: { width: totalW, height: tileH, channels: 4, background: { r: 10, g: 13, b: 20, alpha: 1 } } })
    .composite(resized.map((input, i) => ({ input, left: i * (tileW + gap), top: 0 })))
    .png()
    .toFile(outPath);
  return outPath;
}

async function run() {
  await mkdir(join(outDir, 'reference', 'sections'), { recursive: true });
  await mkdir(join(outDir, 'dom'), { recursive: true });
  await mkdir(join(outDir, 'assets', 'svgs'), { recursive: true });
  await mkdir(join(outDir, 'assets', 'images'), { recursive: true });
  await mkdir(join(outDir, 'styles'), { recursive: true });
  await mkdir(join(outDir, 'scroll'), { recursive: true });

  const session = await acquireBrowserContext({
    viewport: desktopVp,
    deviceScaleFactor: 1,
    colorScheme: values.theme,
  });
  const { page, context } = session;
  const cdp = await context.newCDPSession(page);

  const fontRequests = new Map();
  const richMediaMap = new Map();
  await cdp.send('Network.enable');
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  await cdp.send('Page.enable');

  cdp.on('Network.responseReceived', (ev) => {
    const { requestId, response, type } = ev;
    if (type === 'Font' || /font\/|\.woff2?(?:$|\?)|\.ttf(?:$|\?)/i.test(`${response.mimeType} ${response.url}`)) {
      fontRequests.set(requestId, { url: response.url, mimeType: response.mimeType, done: false });
    }
    const kind = classifyRichMedia(response.url, response.mimeType);
    if (kind && richMediaMap.size < 40 && !richMediaMap.has(response.url)) {
      richMediaMap.set(response.url, { kind, url: response.url, mimeType: response.mimeType || '' });
    }
  });
  cdp.on('Network.loadingFinished', (ev) => {
    const rec = fontRequests.get(ev.requestId);
    if (rec) rec.done = true;
  });

  await page.addInitScript(installPreloadHooks);

  try {
    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('load', { timeout: 4000 }).catch(() => {});
    await page.evaluate(async () => {
      try {
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1000))]);
      } catch {}
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });

    // Wait for intro fade-in / preloader / first frame stability before DOM & visual capture
    const settleRes = await waitForSettledFrame(page, { maxWaitMs: 1800 });
    const captureTiming = {
      settledAtMs: settleRes.settledAtMs,
      stable: settleRes.stable,
      blankDetected: settleRes.blankDetected,
    };

    // 1. Discover ordered sections, extract geometry-locked DOM trees, SVG list, images, tokens & phrase truth
    const extracted = await page.evaluate(() => {
      const round1 = (v) => Math.round(v * 10) / 10;
      const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta']);

      const selectorOf = (el) => {
        if (!(el instanceof Element)) return '';
        if (el.id && /^[A-Za-z_][\w-]*$/.test(el.id) && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) {
          return `#${CSS.escape(el.id)}`;
        }
        const parts = [];
        let cur = el;
        while (cur && cur.nodeType === 1 && cur !== document.body && parts.length < 16) {
          if (cur.id && /^[A-Za-z_][\w-]*$/.test(cur.id) && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
            parts.unshift(`#${CSS.escape(cur.id)}`);
            break;
          }
          const tag = cur.tagName.toLowerCase();
          const p = cur.parentElement;
          if (!p) {
            parts.unshift(tag);
            break;
          }
          const same = [...p.children].filter((c) => c.tagName === cur.tagName);
          parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
          cur = p;
          if (parts.length >= 5) {
            try {
              if (document.querySelectorAll(parts.join(' > ')).length === 1) break;
            } catch {}
          }
        }
        if (cur === document.body && parts.length > 0 && !parts[0].startsWith('#')) {
          parts.unshift('body');
        }
        return parts.join(' > ');
      };

      const srcStemOf = (rawUrl) => {
        try {
          const path = new URL(rawUrl, location.href).pathname;
          const base = (path.split('/').pop() || '').replace(/\.[^.]+$/, '');
          return base.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || null;
        } catch {
          return null;
        }
      };

      const isVis = (el) => {
        if (!(el instanceof Element)) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        const cs = getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden';
      };

      // Ordered top-level sections with recursive unwrapping for giant wrappers
      const vh = window.innerHeight || 900;
      const isFixed = (el) => getComputedStyle(el).position === 'fixed';
      const main = document.querySelector('main') || document.body;
      const secEls = [];
      const hdr = document.querySelector('body > header, #__next header, #root header, header');
      if (hdr && isVis(hdr) && !isFixed(hdr) && !main.contains(hdr)) secEls.push(hdr);
      const kidsOf = (c) =>
        [...c.children].filter((el) => {
          if (!isVis(el) || isFixed(el) || SKIP_TAGS.has(el.tagName.toLowerCase())) return false;
          const r = el.getBoundingClientRect();
          return r.height >= 24 && r.width >= 100;
        });
      let root = main;
      for (let d = 0; d < 4; d++) {
        const k = kidsOf(root);
        if (k.length === 1 && !['SECTION', 'ARTICLE', 'HEADER', 'FOOTER'].includes(k[0].tagName)) root = k[0];
        else break;
      }
      secEls.push(...kidsOf(root));
      const ftr = document.querySelector('body > footer, footer');
      if (ftr && isVis(ftr) && !isFixed(ftr) && !secEls.some((n) => n === ftr || n.contains(ftr))) secEls.push(ftr);

      const unwrapSection = (el, depth = 0) => {
        if (depth >= 4) return [el];
        const r = el.getBoundingClientRect();
        if (r.height <= vh * 3) return [el];
        const kids = [...el.children].filter((c) => {
          if (!isVis(c) || isFixed(c) || SKIP_TAGS.has(c.tagName.toLowerCase())) return false;
          const cr = c.getBoundingClientRect();
          if (cr.width < 100) return false;
          const t = c.tagName.toLowerCase();
          return t === 'section' || t === 'article' || cr.height >= 180;
        });
        if (kids.length >= 3) return kids.flatMap((c) => unwrapSection(c, depth + 1));
        if (kids.length === 1 && !['SECTION', 'ARTICLE', 'HEADER', 'FOOTER'].includes(kids[0].tagName)) {
          const inner = unwrapSection(kids[0], depth + 1);
          if (inner.length >= 3) return inner;
        }
        return [el];
      };
      const uniqueSecs = [...new Set(secEls.flatMap((el) => unwrapSection(el, 0)))].slice(0, 32);

      // Catalog visible position: fixed layers (persistent 3D stages, floating nav HUDs)
      const fixedLayers = [];
      const seenFixed = new Set();
      for (const el of document.querySelectorAll('body *')) {
        if (fixedLayers.length >= 24) break;
        const tag = el.tagName.toLowerCase();
        if (SKIP_TAGS.has(tag) || !isVis(el)) continue;
        const cs = getComputedStyle(el);
        if (cs.position !== 'fixed') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 16 || r.height < 16) continue;
        const sel = selectorOf(el);
        if (!sel || seenFixed.has(sel)) continue;
        seenFixed.add(sel);
        const label = (el.getAttribute('aria-label') || el.id || el.querySelector('h1,h2,h3,a,button')?.innerText || tag)
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 48);
        fixedLayers.push({
          selector: sel,
          tag,
          rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
          hasCanvas: tag === 'canvas' || Boolean(el.querySelector('canvas')),
          zIndex: cs.zIndex,
          label,
        });
      }

      const svgs = [];
      const images = [];
      const initialLoadedImageUrls = new Set();
      const mediaSizes = [];
      const usedFonts = new Set();

      const captureNode = (el, depth, counter, sectionIndex = 0) => {
        if (!(el instanceof Element) || depth > 14 || counter.n >= 900) return null;
        const tag = el.tagName.toLowerCase();
        if (SKIP_TAGS.has(tag)) return null;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' && el.getAttribute('role') !== 'tabpanel') return null;

        counter.n++;
        const r = el.getBoundingClientRect();
        if (cs.fontFamily) {
          const fam = cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
          if (fam) usedFonts.add(fam);
        }

        // Complete sizing, placement & surface geometry (fixes v3 missing width/height/gridColumn/objectFit!)
        const layout = {};
        if (cs.display !== 'block') layout.display = cs.display;
        if (cs.position !== 'static') {
          layout.position = cs.position;
          if (cs.top !== 'auto') layout.top = cs.top;
          if (cs.left !== 'auto') layout.left = cs.left;
          if (cs.right !== 'auto') layout.right = cs.right;
          if (cs.bottom !== 'auto') layout.bottom = cs.bottom;
        }
        if (cs.zIndex !== 'auto') layout.zIndex = cs.zIndex;
        if (cs.width && cs.width !== 'auto') layout.width = cs.width;
        if (cs.height && cs.height !== 'auto') layout.height = cs.height;
        if (cs.minWidth && cs.minWidth !== '0px' && cs.minWidth !== 'auto') layout.minWidth = cs.minWidth;
        if (cs.maxWidth && cs.maxWidth !== 'none') layout.maxWidth = cs.maxWidth;
        if (cs.minHeight && cs.minHeight !== '0px' && cs.minHeight !== 'auto') layout.minHeight = cs.minHeight;
        if (cs.aspectRatio && cs.aspectRatio !== 'auto') layout.aspectRatio = cs.aspectRatio;
        if (cs.objectFit && cs.objectFit !== 'fill') layout.objectFit = cs.objectFit;
        if (cs.objectPosition && cs.objectPosition !== '50% 50%') layout.objectPosition = cs.objectPosition;
        if (cs.flex && cs.flex !== '0 1 auto') layout.flex = cs.flex;
        if (cs.gridColumn && cs.gridColumn !== 'auto') layout.gridColumn = cs.gridColumn;
        if (cs.gridRow && cs.gridRow !== 'auto') layout.gridRow = cs.gridRow;
        if (cs.display.includes('flex')) {
          layout.flexDirection = cs.flexDirection;
          if (cs.justifyContent !== 'normal') layout.justifyContent = cs.justifyContent;
          if (cs.alignItems !== 'normal') layout.alignItems = cs.alignItems;
        }
        if (cs.display.includes('grid')) {
          if (cs.gridTemplateColumns !== 'none') layout.gridTemplateColumns = cs.gridTemplateColumns;
          if (cs.gridTemplateRows !== 'none') layout.gridTemplateRows = cs.gridTemplateRows;
        }
        if (cs.gap && cs.gap !== 'normal' && cs.gap !== '0px') layout.gap = cs.gap;
        if (cs.padding && cs.padding !== '0px') layout.padding = cs.padding;
        if (cs.margin && cs.margin !== '0px') layout.margin = cs.margin;
        if (cs.overflow && cs.overflow !== 'visible') layout.overflow = cs.overflow;
        if (cs.borderRadius && cs.borderRadius !== '0px') layout.borderRadius = cs.borderRadius;
        if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') layout.backgroundColor = cs.backgroundColor;
        if (cs.backgroundImage && cs.backgroundImage !== 'none') layout.backgroundImage = cs.backgroundImage.slice(0, 180);
        if (cs.borderTopWidth && cs.borderTopWidth !== '0px') layout.border = `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`;
        if (cs.boxShadow && cs.boxShadow !== 'none') layout.boxShadow = cs.boxShadow.slice(0, 180);
        if (cs.backdropFilter && cs.backdropFilter !== 'none') layout.backdropFilter = cs.backdropFilter;
        if (cs.transform && cs.transform !== 'none') layout.transform = cs.transform;
        if (cs.opacity && cs.opacity !== '1') layout.opacity = cs.opacity;

        let directText = '';
        for (const n of el.childNodes) {
          if (n.nodeType === 3) directText += n.textContent;
        }
        directText = directText.replace(/\s+/g, ' ').trim().slice(0, 240);

        const sel = selectorOf(el);
        const rect = {
          x: round1(r.left + window.scrollX),
          y: round1(r.top + window.scrollY),
          w: round1(r.width),
          h: round1(r.height),
        };

        if (tag === 'svg' && r.width >= 8 && r.height >= 8 && svgs.length < 48) {
          const svgAlt = (el.getAttribute('aria-label') || el.id || '').trim().slice(0, 64) || null;
          svgs.push({
            index: svgs.length + 1,
            id: el.id || null,
            selector: sel,
            ariaLabel: el.getAttribute('aria-label') || null,
            width: Math.round(r.width),
            height: Math.round(r.height),
            viewBox: el.getAttribute('viewBox') || null,
            color: cs.color || '#ffffff',
            kind: Math.max(r.width, r.height) > 48 ? 'illustration' : 'icon',
            outerHTML: el.outerHTML.slice(0, 40000),
          });
          mediaSizes.push({
            tag: 'svg',
            selector: sel,
            sectionIndex,
            width: Math.round(r.width),
            height: Math.round(r.height),
            srcStem: null,
            alt: svgAlt,
          });
        }

        if (tag === 'img' && (el.currentSrc || el.getAttribute('src')) && r.width >= 8 && r.height >= 8) {
          const src = el.currentSrc || el.getAttribute('src');
          if (el.naturalWidth > 0) initialLoadedImageUrls.add(src);
          if (images.length < 96 && !images.some((x) => x.url === src)) {
            images.push({ url: src, alt: el.alt || '', width: Math.round(r.width), height: Math.round(r.height), selector: sel });
          }
          mediaSizes.push({
            tag: 'img',
            selector: sel,
            sectionIndex,
            width: Math.round(r.width),
            height: Math.round(r.height),
            srcStem: srcStemOf(src),
            alt: (el.alt || '').trim().slice(0, 64) || null,
          });
        }

        const node = {
          tag,
          ...(el.id ? { id: el.id } : {}),
          ...(el.getAttribute('role') ? { role: el.getAttribute('role') } : {}),
          ...(tag === 'a' && el.getAttribute('href') ? { href: el.getAttribute('href') } : {}),
          ...(tag === 'img' ? { src: el.currentSrc || el.getAttribute('src') || undefined, alt: el.alt || undefined } : {}),
          ...(tag === 'svg' ? { viewBox: el.getAttribute('viewBox') || undefined, svgIndex: svgs.length } : {}),
          ...(tag === 'canvas' ? { canvasWidth: el.width, canvasHeight: el.height } : {}),
          ...(directText ? { text: directText } : {}),
          selector: sel,
          rect,
          ...(Object.keys(layout).length ? { layout } : {}),
        };

        if (directText) {
          node.typography = {
            fontFamily: cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim(),
            fontSize: cs.fontSize,
            lineHeight: cs.lineHeight,
            letterSpacing: cs.letterSpacing !== 'normal' ? cs.letterSpacing : undefined,
            fontWeight: cs.fontWeight,
            fontVariationSettings: cs.fontVariationSettings !== 'normal' ? cs.fontVariationSettings : undefined,
            fontFeatureSettings: cs.fontFeatureSettings !== 'normal' ? cs.fontFeatureSettings : undefined,
            color: cs.color,
          };
        }

        if (tag !== 'svg' && el.children.length > 0) {
          const kids = [];
          for (const ch of el.children) {
            const cNode = captureNode(ch, depth + 1, counter, sectionIndex);
            if (cNode) kids.push(cNode);
          }
          if (kids.length) node.children = kids;
        }
        return node;
      };

      const sections = uniqueSecs.map((sec, i) => {
        const r = sec.getBoundingClientRect();
        const heading = (sec.querySelector('h1,h2,h3')?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 48);
        const sel = selectorOf(sec);
        const tree = captureNode(sec, 0, { n: 0 }, i + 1);
        return {
          index: i + 1,
          label: heading || sec.id || sec.tagName.toLowerCase(),
          tag: sec.tagName.toLowerCase(),
          selector: sel,
          hasCanvas: Boolean(sec.querySelector('canvas')),
          hasSticky: [...sec.querySelectorAll('*')].some((el) => getComputedStyle(el).position === 'sticky'),
          rect: {
            x: Math.round(r.left + window.scrollX),
            y: Math.round(r.top + window.scrollY),
            width: Math.round(r.width),
            height: Math.round(r.height),
          },
          tree,
        };
      });

      // Typography phrase ground truth (H1..H3 + body)
      const phrases = [];
      for (const el of document.querySelectorAll('h1, h2, h3, p')) {
        if (phrases.length >= 10 || !isVis(el)) continue;
        const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (txt.length < 6 || txt.length > 180) continue;
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = [...range.getClientRects()].filter((rc) => rc.width > 1 && rc.height > 1);
        const cs = getComputedStyle(el);
        const tol = Math.max(4, (parseFloat(cs.fontSize) || 16) * 0.25);
        const tops = [];
        for (const rc of rects) {
          if (!tops.some((t) => Math.abs(t - rc.top) < tol)) tops.push(rc.top);
        }
        const box = range.getBoundingClientRect();
        phrases.push({
          tag: el.tagName.toLowerCase(),
          selector: selectorOf(el),
          text: txt,
          fontFamily: cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim(),
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          widthPx: round1(box.width),
          lines: Math.max(1, tops.length),
        });
      }

      // Root CSS custom properties
      const rootVars = {};
      for (const sheet of [...document.styleSheets]) {
        try {
          for (const rule of sheet.cssRules || []) {
            if (rule.selectorText === ':root' && rule.style) {
              for (let i = 0; i < rule.style.length; i++) {
                const prop = rule.style[i];
                if (prop.startsWith('--')) rootVars[prop] = rule.style.getPropertyValue(prop).trim();
              }
            }
          }
        } catch {}
      }

      // Interactive candidates for 0ms pseudo-state diffing & component tagging
      const interactiveSelectors = [];
      const seenSel = new Set();
      for (const el of document.querySelectorAll('button, a[href], [role="tab"], [role="switch"], [class*="btn" i]')) {
        if (!isVis(el) || interactiveSelectors.length >= 12) continue;
        const sel = selectorOf(el);
        if (sel && !seenSel.has(sel)) {
          seenSel.add(sel);
          interactiveSelectors.push({
            selector: sel,
            tag: el.tagName.toLowerCase(),
            role: el.getAttribute('role') || null,
            label: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40),
          });
        }
      }

      // Embedded high-craft components
      const embeddedComponents = [];
      for (const c of document.querySelectorAll('canvas')) {
        if (!isVis(c)) continue;
        const r = c.getBoundingClientRect();
        embeddedComponents.push({ kind: 'webgl-canvas', selector: selectorOf(c), width: Math.round(r.width), height: Math.round(r.height) });
      }
      for (const tl of document.querySelectorAll('[role="tablist"]')) {
        if (!isVis(tl)) continue;
        const r = tl.getBoundingClientRect();
        embeddedComponents.push({ kind: 'tablist', selector: selectorOf(tl), width: Math.round(r.width), height: Math.round(r.height) });
      }

      return {
        title: document.title,
        pageBackground: getComputedStyle(document.body).backgroundColor || '#080b12',
        docHeight: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0),
        sections,
        fixedLayers,
        svgs,
        images,
        initialLoadedImageUrls: [...initialLoadedImageUrls],
        mediaSizes,
        usedFonts: [...usedFonts],
        phrases,
        rootVars,
        interactiveSelectors,
        embeddedComponents,
      };
    });

    // Save tokens.css
    const tokenLines = [':root {'];
    for (const [k, v] of Object.entries(extracted.rootVars || {})) tokenLines.push(`  ${k}: ${v};`);
    tokenLines.push('}');
    await writeFile(join(outDir, 'styles', 'tokens.css'), `${tokenLines.join('\n')}\n`, 'utf8');

    // 2. Harvest exact .woff2 font binaries via CDP Network.getResponseBody
    const harvestedFonts = [];
    const completedFonts = [...fontRequests.entries()].filter(([, v]) => v.done).slice(0, 12);
    if (completedFonts.length > 0) {
      await mkdir(join(outDir, 'assets', 'fonts'), { recursive: true });
      const cssRules = [];
      let fi = 0;
      for (const [reqId, info] of completedFonts) {
        try {
          const body = await cdp.send('Network.getResponseBody', { requestId: reqId });
          if (!body?.body) continue;
          const buf = body.base64Encoded ? Buffer.from(body.body, 'base64') : Buffer.from(body.body, 'utf8');
          const ext = info.url.includes('.woff2') ? 'woff2' : info.url.includes('.woff') ? 'woff' : 'ttf';
          const fname = `font-${pad2(++fi)}.${ext}`;
          await writeFile(join(outDir, 'assets', 'fonts', fname), buf);
          const fam = extracted.usedFonts[0] || `SiteFont${fi}`;
          harvestedFonts.push({ file: `assets/fonts/${fname}`, family: fam, sourceUrl: info.url, bytes: buf.length });
          cssRules.push(`@font-face { font-family: ${JSON.stringify(fam)}; src: url('/fonts/${fname}') format('${ext === 'ttf' ? 'truetype' : ext}'); font-display: swap; }`);
        } catch {}
      }
      await writeFile(join(outDir, 'styles', 'fonts.css'), `${cssRules.join('\n')}\n`, 'utf8');
    } else {
      await writeFile(join(outDir, 'styles', 'fonts.css'), '/* System fonts detected — no external webfont binaries required */\n', 'utf8');
    }

    // 3. 0ms CSS.forcePseudoState on top interactive elements (resilient to SPA hydration DOM swaps)
    const interactiveStates = [];
    const docRes = await cdp.send('DOM.getDocument', { depth: 1 }).catch(() => null);
    const docRoot = docRes?.root;
    if (docRoot?.nodeId) {
      await page.evaluate(() => {
        const s = document.createElement('style');
        s.id = '__wre_zero_t';
        s.textContent = '*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; }';
        document.head.appendChild(s);
      }).catch(() => {});
      try {
        for (const item of extracted.interactiveSelectors.slice(0, 10)) {
          try {
            const q = await cdp.send('DOM.querySelector', { nodeId: docRoot.nodeId, selector: item.selector }).catch(() => null);
            if (!q?.nodeId) continue;
            const readMap = async () => {
              const res = await cdp.send('CSS.getComputedStyleForNode', { nodeId: q.nodeId }).catch(() => null);
              if (!res?.computedStyle) return null;
              const m = {};
              for (const p of res.computedStyle) if (PSEUDO_PROPS.includes(p.name)) m[p.name] = p.value;
              return m;
            };
            const base = await readMap();
            if (!base) continue;
            const entry = { ...item, hover: {}, active: {}, focusVisible: {} };
            for (const [key, list] of [['hover', ['hover']], ['active', ['active']], ['focusVisible', ['focus-visible']]]) {
              const ok = await cdp.send('CSS.forcePseudoState', { nodeId: q.nodeId, forcedPseudoClasses: list }).then(() => true).catch(() => false);
              if (!ok) break;
              const forced = await readMap();
              if (!forced) break;
              for (const p of PSEUDO_PROPS) {
                if (forced[p] !== undefined && forced[p] !== base[p]) entry[key][camel(p)] = forced[p];
              }
            }
            await cdp.send('CSS.forcePseudoState', { nodeId: q.nodeId, forcedPseudoClasses: [] }).catch(() => {});
            if (Object.keys(entry.hover).length || Object.keys(entry.active).length || Object.keys(entry.focusVisible).length) {
              interactiveStates.push(entry);
            }
          } catch {}
        }
      } finally {
        await page.evaluate(() => document.getElementById('__wre_zero_t')?.remove()).catch(() => {});
      }
    }

    // 4. 4-SENSOR SCROLL CHOREOGRAPHY ENGINE + GPU UNIFORM CAUSALITY
    // GPU idle frame 0 & 1 + pass DAG
    const { gpuSnap0, gpuPasses, gpuSnap1 } = await page.evaluate(async () => {
      const h = window.__wreV4Hook;
      if (!h) return { gpuSnap0: {}, gpuPasses: [], gpuSnap1: {} };
      const s0 = h.snapshotUniforms();
      h.startPasses();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const p = h.stopPasses();
      const s1 = h.snapshotUniforms();
      return { gpuSnap0: s0, gpuPasses: p, gpuSnap1: s1 };
    });

    // Sensor B: White-Box GSAP ScrollTrigger / Lenis / CSS ScrollTimeline introspection
    const scrollEngineInfo = await page.evaluate(() => {
      const hasLenis = Boolean(window.lenis || window.__lenis || document.documentElement.classList.contains('lenis'));
      const gsapTriggers = [];
      if (window.ScrollTrigger && typeof window.ScrollTrigger.getAll === 'function') {
        try {
          for (const st of window.ScrollTrigger.getAll()) {
            gsapTriggers.push({
              triggerId: st.trigger?.id || null,
              triggerTag: st.trigger?.tagName?.toLowerCase() || null,
              start: st.start ?? null,
              end: st.end ?? null,
              pin: Boolean(st.pin),
              scrub: st.vars?.scrub ?? false,
            });
          }
        } catch {}
      }
      const cssScrollTimelines = [];
      try {
        for (const anim of document.getAnimations()) {
          const tlName = anim.timeline?.constructor?.name || '';
          if (tlName.includes('ScrollTimeline') || tlName.includes('ViewTimeline')) {
            cssScrollTimelines.push({ timeline: tlName, id: anim.id || anim.animationName || 'css-scroll' });
          }
        }
      } catch {}
      return { hasLenis, gsapTriggers, cssScrollTimelines };
    });

    // Sensor A & C: Universal Scroll Sweep (Lenis immediate / native scroll / synthetic wheel) tracking FULL spectrum of changes!
    const sweepData = await page.evaluate(async (sectionSpecs) => {
      const docH = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
      const vh = window.innerHeight || 900;
      const maxScroll = Math.max(0, docH - vh);
      const lenis = window.lenis || window.__lenis || null;
      const driver = lenis ? 'lenis' : maxScroll > 20 ? 'native' : 'virtual-wheel';

      const waitRafs = (n) =>
        new Promise((res) => {
          let left = n;
          const step = () => (--left <= 0 ? res() : requestAnimationFrame(step));
          requestAnimationFrame(step);
        });

      const scrollToY = async (y) => {
        if (lenis && typeof lenis.scrollTo === 'function') {
          lenis.scrollTo(y, { immediate: true });
          window.ScrollTrigger?.update?.();
        } else if (maxScroll > 20) {
          window.scrollTo({ top: y, behavior: 'instant' });
          window.dispatchEvent(new Event('scroll'));
          window.ScrollTrigger?.update?.();
        } else {
          window.dispatchEvent(new WheelEvent('wheel', { deltaY: 180, bubbles: true, cancelable: true }));
        }
        await waitRafs(2);
      };

      const selectorOf = (el) => {
        if (!(el instanceof Element)) return '';
        if (el.id && /^[A-Za-z_][\w-]*$/.test(el.id) && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) {
          return `#${CSS.escape(el.id)}`;
        }
        const parts = [];
        let cur = el;
        while (cur && cur.nodeType === 1 && cur !== document.body && parts.length < 16) {
          if (cur.id && /^[A-Za-z_][\w-]*$/.test(cur.id) && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
            parts.unshift(`#${CSS.escape(cur.id)}`);
            break;
          }
          const tag = cur.tagName.toLowerCase();
          const p = cur.parentElement;
          if (!p) {
            parts.unshift(tag);
            break;
          }
          const same = [...p.children].filter((c) => c.tagName === cur.tagName);
          parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
          cur = p;
          if (parts.length >= 5) {
            try {
              if (document.querySelectorAll(parts.join(' > ')).length === 1) break;
            } catch {}
          }
        }
        if (cur === document.body && parts.length > 0 && !parts[0].startsWith('#')) parts.unshift('body');
        return parts.join(' > ');
      };

      const trackedEls = [
        ...new Set([
          ...document.querySelectorAll(
            'section, section [id], [style*="transform"], [style*="opacity"], svg path, svg circle, svg rect, canvas, header',
          ),
        ]),
      ].slice(0, 140);

      const snapshots = [];
      const stride = Math.max(Math.round(vh * 0.8), Math.ceil(maxScroll / 60));
      const nStops = maxScroll > 20 ? Math.max(6, Math.min(64, Math.ceil(maxScroll / stride) + 1)) : 6;
      let midGpuUniforms = {};
      const mutatedSvgSelectors = new Set();
      const discoveredImages = new Map();

      for (let i = 0; i < nStops; i++) {
        const frac = nStops > 1 ? i / (nStops - 1) : 0;
        const y = Math.round(maxScroll * frac);
        await scrollToY(y);
        if (i === Math.floor(nStops / 2) && window.__wreV4Hook) {
          midGpuUniforms = window.__wreV4Hook.snapshotUniforms();
        }
        // Collect newly revealed/loaded lazy below-fold <img> elements
        for (const img of document.querySelectorAll('img')) {
          if (discoveredImages.size >= 96) break;
          const src = img.currentSrc || img.getAttribute('src') || '';
          if (!src || discoveredImages.has(src)) continue;
          if (!(img.naturalWidth > 0)) continue;
          const r = img.getBoundingClientRect();
          if (r.width < 8 || r.height < 8) continue;
          discoveredImages.set(src, {
            url: src,
            alt: img.alt || '',
            width: Math.round(r.width),
            height: Math.round(r.height),
            selector: selectorOf(img),
          });
        }
        const items = {};
        for (const el of trackedEls) {
          if (!el.isConnected) continue;
          const cs = getComputedStyle(el);
          const sel = selectorOf(el);
          items[sel] = {
            transform: cs.transform,
            opacity: cs.opacity,
            borderRadius: cs.borderRadius,
            backgroundColor: cs.backgroundColor,
            clipPath: cs.clipPath,
            strokeDashoffset: cs.strokeDashoffset,
            width: cs.width,
            height: cs.height,
            text: el.childElementCount === 0 ? (el.textContent || '').trim().slice(0, 48) : '',
            ownerSvg: el.ownerSVGElement ? selectorOf(el.ownerSVGElement) : null,
          };
        }
        snapshots.push({ scrollY: Math.round(window.scrollY || y), frac: Number(frac.toFixed(3)), items });
      }

      // Compute which elements changed across scroll and map them to sections
      const channels = ['transform', 'opacity', 'borderRadius', 'backgroundColor', 'clipPath', 'strokeDashoffset', 'width', 'height', 'text'];
      const tracksBySection = {};
      for (const sel of Object.keys(snapshots[0]?.items || {})) {
        const changedCh = [];
        for (const ch of channels) {
          const vals = new Set(snapshots.map((s) => s.items[sel]?.[ch]));
          if (vals.size > 1) changedCh.push(ch);
        }
        if (changedCh.length === 0) continue;
        let el = null;
        try {
          el = document.querySelector(sel);
        } catch {}
        const ownerSvg = snapshots[0]?.items[sel]?.ownerSvg;
        if (ownerSvg && (changedCh.includes('strokeDashoffset') || changedCh.includes('transform'))) {
          mutatedSvgSelectors.add(ownerSvg);
        }
        let secIdx = 0;
        if (el) {
          for (const sp of sectionSpecs) {
            let secNode = null;
            try {
              secNode = document.querySelector(sp.selector);
            } catch {}
            if (secNode && (secNode === el || secNode.contains(el))) {
              secIdx = sp.index;
              break;
            }
          }
        }
        if (!tracksBySection[secIdx]) tracksBySection[secIdx] = [];
        tracksBySection[secIdx].push({
          selector: sel,
          channels: changedCh,
          startSample: snapshots[0].items[sel],
          midSample: snapshots[Math.floor(snapshots.length / 2)].items[sel],
          endSample: snapshots[snapshots.length - 1].items[sel],
        });
      }

      await scrollToY(0);
      return {
        driver,
        maxScroll,
        tracksBySection,
        midGpuUniforms,
        mutatedSvgSelectors: [...mutatedSvgSelectors],
        discoveredImages: [...discoveredImages.values()],
      };
    }, extracted.sections.map((s) => ({ index: s.index, selector: s.selector, rect: s.rect })));

    // Sensor D: Render up to 8 5-frame Visual Scroll Storyboards prioritized by tracks + sticky + canvas
    const dynCandidates = extracted.sections
      .map((sec) => {
        const tracks = sweepData.tracksBySection[sec.index] || [];
        const hasGsap = scrollEngineInfo.gsapTriggers.some((g) => g.triggerId && sec.selector.includes(g.triggerId));
        const isDynamic = tracks.length > 0 || sec.hasSticky || hasGsap || (sec.hasCanvas && sec.rect.height > desktopVp.height * 1.2);
        const score = tracks.length * 2 + (sec.hasSticky ? 4 : 0) + (sec.hasCanvas ? 3 : 0) + (hasGsap ? 3 : 0);
        return { sec, tracks, isDynamic, score };
      })
      .filter((c) => c.isDynamic)
      .sort((a, b) => b.score - a.score || a.sec.index - b.sec.index)
      .slice(0, 8)
      .sort((a, b) => a.sec.index - b.sec.index);

    const dynamicSections = [];
    for (const { sec, tracks } of dynCandidates) {
      const yStart = Math.max(0, sec.rect.y);
      const ySpan = Math.max(desktopVp.height * 0.5, sec.rect.height - desktopVp.height);
      const yEnd = Math.min(sweepData.maxScroll, yStart + ySpan);
      const stops = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(yStart + (yEnd - yStart) * f));
      const frameBufs = [];

      for (const sy of stops) {
        await page.evaluate(async (y) => {
          const lenis = window.lenis || window.__lenis;
          if (lenis?.scrollTo) lenis.scrollTo(y, { immediate: true });
          else {
            window.scrollTo({ top: y, behavior: 'instant' });
            window.dispatchEvent(new Event('scroll'));
          }
          window.ScrollTrigger?.update?.();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }, sy);
        frameBufs.push(await page.screenshot());
      }

      const relStory = `scroll/scroll-story-${pad2(sec.index)}.png`;
      await stitchStoryboard(frameBufs, join(outDir, relStory));
      dynamicSections.push({
        sectionIndex: sec.index,
        label: sec.label,
        selector: sec.selector,
        scrollRange: { yStart, yEnd },
        stops,
        hasSticky: sec.hasSticky,
        storyboardFile: relStory,
        tracks: tracks.slice(0, 12),
      });
    }

    // Reset to top for clean reference screenshot (safe viewport-top plate on ultra-tall >14000px sites)
    await page.evaluate(async () => {
      const lenis = window.lenis || window.__lenis;
      if (lenis?.scrollTo) lenis.scrollTo(0, { immediate: true });
      else window.scrollTo({ top: 0, behavior: 'instant' });
      window.dispatchEvent(new Event('scroll'));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });

    const desktopFullPage = extracted.docHeight <= 14000;
    await page.screenshot({ path: join(outDir, 'reference', 'desktop.png'), fullPage: desktopFullPage });

    // Pointer move for GPU pointer uniform causality
    await page.mouse.move(desktopVp.width * 0.35, desktopVp.height * 0.45);
    await page.mouse.move(desktopVp.width * 0.65, desktopVp.height * 0.55);
    const { gpuSnapPointer, rawGpu } = await page.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const h = window.__wreV4Hook;
      return {
        gpuSnapPointer: h ? h.snapshotUniforms() : {},
        rawGpu: h ? h.getData() : { shaders: [], webgpuShaders: [], textures: [] },
      };
    });

    // Save debloated shaders & textures
    const gpuReport = {
      passes: gpuPasses,
      shaders: [],
      webgpuShaders: rawGpu.webgpuShaders || [],
      textures: [],
      uniformCausality: classifyGpuUniforms(gpuSnap0, gpuSnap1, sweepData.midGpuUniforms, gpuSnapPointer),
    };
    if ((rawGpu.shaders || []).length > 0) {
      await mkdir(join(outDir, 'shaders'), { recursive: true });
      for (const sh of rawGpu.shaders) {
        const ext = sh.kind === 'vertex' ? 'vert' : 'frag';
        const deb = debloatGlsl(sh.source);
        const clean = typeof deb === 'string' ? deb : deb.clean || sh.source;
        const fname = `shader-${sh.index}.${ext}.clean.glsl`;
        await writeFile(join(outDir, 'shaders', fname), `${clean}\n`, 'utf8');
        gpuReport.shaders.push({ index: sh.index, api: sh.api, kind: sh.kind, file: `shaders/${fname}`, lines: clean.split('\n').length });
      }
    }
    if ((rawGpu.textures || []).length > 0) {
      await mkdir(join(outDir, 'assets', 'textures'), { recursive: true });
      for (const tex of rawGpu.textures) {
        const b64 = String(tex.dataUrl || '').split(',')[1];
        if (!b64) continue;
        const fname = `${slugify(tex.id)}.png`;
        await writeFile(join(outDir, 'assets', 'textures', fname), Buffer.from(b64, 'base64'));
        gpuReport.textures.push({ id: tex.id, width: tex.width, height: tex.height, file: `assets/textures/${fname}` });
      }
    }

    // 5. Save self-contained SVGs (with animatedOnScroll flag!) & geometry-locked section trees
    const savedSvgs = [];
    for (const s of extracted.svgs) {
      const animatedOnScroll = sweepData.mutatedSvgSelectors.includes(s.selector);
      const selfContained = makeSvgSelfContained(s.outerHTML, {
        width: s.width,
        height: s.height,
        color: s.color,
        viewBox: s.viewBox,
      });
      const fname = `svg-${pad2(s.index)}-${slugify(s.id || s.kind, 24)}.svg`;
      await writeFile(join(outDir, 'assets', 'svgs', fname), `${selfContained}\n`, 'utf8');
      savedSvgs.push({
        index: s.index,
        id: s.id,
        selector: s.selector,
        kind: s.kind,
        width: s.width,
        height: s.height,
        viewBox: s.viewBox,
        animatedOnScroll,
        file: `assets/svgs/${fname}`,
      });
    }

    // Merge scroll-discovered lazy images (deduped by URL, up to 96) & download with bounded concurrency (8)
    const initialLoadedSet = new Set(extracted.initialLoadedImageUrls || []);
    const mergedImages = [...extracted.images];
    const seenImgUrls = new Set(mergedImages.map((x) => x.url));
    let lazyImagesDiscovered = 0;
    for (const img of sweepData.discoveredImages || []) {
      if (!initialLoadedSet.has(img.url)) lazyImagesDiscovered++;
      if (!seenImgUrls.has(img.url) && mergedImages.length < 96) {
        seenImgUrls.add(img.url);
        mergedImages.push(img);
      }
    }

    const savedImages = [];
    if (!values['no-assets'] && mergedImages.length > 0) {
      const allowPriv = values['allow-local'] || isPrivateHost(target.hostname);
      const targets = mergedImages.slice(0, 96);
      const downloaded = new Array(targets.length).fill(null);
      let cursor = 0;
      const concurrency = Math.min(8, targets.length);
      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          while (cursor < targets.length) {
            const idx = cursor++;
            const img = targets[idx];
            try {
              const u = new URL(img.url);
              if (!['http:', 'https:'].includes(u.protocol)) continue;
              if (!allowPriv && isPrivateHost(u.hostname)) continue;
              const resp = await fetch(u, { signal: AbortSignal.timeout(10000) });
              if (!resp.ok) continue;
              const bytes = Buffer.from(await resp.arrayBuffer());
              const ext = extname(u.pathname).toLowerCase() || '.png';
              const fname = `img-${pad2(idx + 1)}-${slugify(basename(u.pathname, ext), 24)}${ext}`;
              await writeFile(join(outDir, 'assets', 'images', fname), bytes);
              downloaded[idx] = { ...img, file: `assets/images/${fname}`, bytes: bytes.length };
            } catch {}
          }
        }),
      );
      for (const item of downloaded) if (item) savedImages.push(item);
    }

    // Save per-section screenshots & geometry-locked DOM trees
    const sectionsMeta = [];
    for (const sec of extracted.sections) {
      const domFile = `dom/section-${pad2(sec.index)}.tree.json`;
      const shotFile = `reference/sections/section-${pad2(sec.index)}.png`;
      const annotated = annotateContainerProportions(sec.tree, sec.rect.width);
      const optimized = optimizeGeometryTree(annotated);
      await writeJson(join(outDir, domFile), {
        index: sec.index,
        label: sec.label,
        selector: sec.selector,
        rect: sec.rect,
        stats: optimized.stats,
        tree: optimized.tree,
      });

      if (sec.rect.height > 3200) {
        await page.evaluate(async (y) => {
          const lenis = window.lenis || window.__lenis;
          if (lenis?.scrollTo) lenis.scrollTo(y, { immediate: true });
          else {
            window.scrollTo({ top: y, behavior: 'instant' });
            window.dispatchEvent(new Event('scroll'));
          }
          window.ScrollTrigger?.update?.();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }, Math.max(0, sec.rect.y));
        await page.screenshot({ path: join(outDir, shotFile) }).catch(() => {});
      } else {
        const loc = page.locator(sec.selector).first();
        await loc.screenshot({ path: join(outDir, shotFile), timeout: 4000 }).catch(async () => {
          await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), Math.max(0, sec.rect.y)).catch(() => {});
          await page.screenshot({ path: join(outDir, shotFile) }).catch(() => {});
        });
      }

      sectionsMeta.push({
        index: sec.index,
        label: sec.label,
        tag: sec.tag,
        selector: sec.selector,
        rect: sec.rect,
        hasCanvas: sec.hasCanvas,
        hasSticky: sec.hasSticky,
        domFile,
        screenshotFile: shotFile,
      });
    }

    // 6. Quick Mobile Reference Capture on the SAME warm daemon (~0.7s)
    let mobileShot = null;
    if (!values['no-mobile']) {
      const mSession = await acquireBrowserContext({ viewport: mobileVp, deviceScaleFactor: 1, colorScheme: values.theme });
      try {
        await mSession.page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await mSession.page.waitForLoadState('load', { timeout: 3000 }).catch(() => {});
        await mSession.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const mDocH = await mSession.page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0));
        mobileShot = 'reference/mobile.png';
        await mSession.page.screenshot({ path: join(outDir, mobileShot), fullPage: mDocH <= 14000 });
      } finally {
        await mSession.release();
      }
    }

    const richMedia = [...richMediaMap.values()];
    const sitePayload = {
      version: '4.2',
      sourceUrl: target.href,
      title: extracted.title,
      capturedAt: new Date().toISOString(),
      captureTiming,
      viewports: { desktop: desktopVp, mobile: mobileVp },
      pageBackground: extracted.pageBackground,
      docHeight: extracted.docHeight,
      sections: sectionsMeta,
      fixedLayers: extracted.fixedLayers,
      typography: {
        usedFamilies: extracted.usedFonts,
        harvestedFonts,
        fontsCss: 'styles/fonts.css',
        phrases: extracted.phrases,
      },
      assets: {
        tokensCss: 'styles/tokens.css',
        svgs: savedSvgs,
        images: savedImages,
        lazyImagesDiscovered,
        richMedia,
        mediaSizes: extracted.mediaSizes,
      },
      scroll: {
        driver: sweepData.driver,
        hasLenis: scrollEngineInfo.hasLenis,
        maxScroll: sweepData.maxScroll,
        gsapTriggers: scrollEngineInfo.gsapTriggers,
        cssScrollTimelines: scrollEngineInfo.cssScrollTimelines,
        dynamicSections,
        timeline: [],
      },
      gpu: gpuReport,
      interactiveStates,
      embeddedComponents: extracted.embeddedComponents,
      references: {
        desktop: 'reference/desktop.png',
        desktopFullPage,
        mobile: mobileShot,
      },
    };
    sitePayload.architecture = classifyArchitecture(sitePayload);
    sitePayload.scroll.timeline = buildScrollTimeline(sitePayload);

    await writeJson(join(outDir, 'site.json'), sitePayload);
    console.log(
      `CAPTURED SITE "${extracted.title}" [strategy=${sitePayload.architecture.strategy}] (${sectionsMeta.length} sections, ${extracted.fixedLayers.length} fixed, ${dynamicSections.length} storyboards, ${harvestedFonts.length} font(s), ${savedSvgs.length} SVG(s), ${savedImages.length} img(s), ${richMedia.length} richMedia, ${gpuReport.shaders.length} shader(s)) -> ${join(outDir, 'site.json')}`,
    );
  } finally {
    await session.release();
  }
}

run().catch((err) => fail(err?.message || String(err)));
