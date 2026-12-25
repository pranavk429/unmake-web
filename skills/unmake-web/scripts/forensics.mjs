#!/usr/bin/env node
// Deep White-Box GPU/Shader/DOM Forensics Engine v2.0 for unmake-web (by Pranav / @pranavk429).
// Full unmake-ui v2.0 parity PLUS full-site scroll-driven uniform causality:
// 1. Live WebGL1/2 Render-Pass DAG, FBO topology, small static texImage2D capture, WebGPU WGSL shaders
// 2. GLSL Preprocessor De-bloater (*.clean.glsl) + Optical Feature Tagging
// 3. Uniform Value Sampler + Uniform Causality Table (clock, scroll_reactive, pointer_reactive, hover, press, const)
// 4. CDP DOMDebugger.getEventListeners -> exact 100-line JS handler slices
// 5. Full SVG <filter> chains + PBR channel-packed texture analysis
// 6. Auto-enriches .wre/components/*.ir.json with exact shaders, render passes, and uniform causality!
import { existsSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { launchBrowser } from './lib/browser.mjs';
import { parseHttpUrl, parseSize, readJson, round, sleep, slugify, writeJson } from './lib/common.mjs';
import { debloatGlsl } from './lib/glsl-debloat.mjs';
import { analyzeTextureChannels } from './lib/image.mjs';
import { buildIrFromCandidate } from './lib/ir.mjs';

const HELP = `Usage: node forensics.mjs <url> [options]

Extracts WebGL1/2 Render-Pass DAG, de-bloated GLSL/WGSL shaders, live uniform samples &
Uniform Causality Table (clock/scroll/pointer/hover/press), static textures, SVG <filter> chains,
CDP event-listener JS handler slices, PBR texture stats, and enriches .wre/components/*.ir.json!

Options:
  --out <dir>           Output directory (default: .wre/forensics)
  --selector <css>      Focus event-listener & uniform probing on this component/element subtree
  --viewport <WxH>      Viewport (default: 1440x900)
  --assets-dir <dir>    Inspect downloaded images for channel-packed PBR maps (default: .wre/reference/assets)
  --wait <ms>           Wait after load for WebGL/shaders to compile (default: 1500)
  -h, --help            Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: '.wre/forensics' },
    selector: { type: 'string' },
    viewport: { type: 'string', default: '1440x900' },
    'assets-dir': { type: 'string', default: '.wre/reference/assets' },
    wait: { type: 'string', default: '1500' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const target = parseHttpUrl(positionals[0], 'Target URL');
const viewport = parseSize(values.viewport, '--viewport');
const waitMs = Math.min(15000, Math.max(200, Number(values.wait) || 1500));
const outDir = values.out;
const wreRoot = dirname(outDir);

/** Pre-load hook capturing WebGL1/2 Render-Pass DAG, FBOs, uniform values, static textures, and WebGPU WGSL. */
function installForensicsHook() {
  if (window.__unmakeForensics) return;
  const shaders = [];
  const webgpuShaders = [];
  const uniforms = new Set();
  const uniformSamples = {};
  const clearColors = [];
  const contexts = [];
  const textures = [];
  const shaderMeta = new WeakMap();
  const programMeta = new WeakMap();
  const fboMeta = new WeakMap();
  const texMeta = new WeakMap();
  const uniformLocNames = new WeakMap();

  let programSeq = 0;
  let fboSeq = 0;
  let texSeq = 0;
  let recordingPasses = false;
  const bootPasses = [];
  const recordedPasses = [];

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

    const stateMap = new WeakMap();
    const getState = (gl) => {
      let s = stateMap.get(gl);
      if (!s) {
        s = { program: null, fbo: null, activeUnit: 0, boundTextures: {} };
        stateMap.set(gl, s);
      }
      return s;
    };

    const origCreateShader = proto.createShader;
    proto.createShader = function patchedCreateShader(type) {
      const shader = origCreateShader.call(this, type);
      if (shader) {
        const kind = type === this.VERTEX_SHADER ? 'vertex' : type === this.FRAGMENT_SHADER ? 'fragment' : String(type);
        shaderMeta.set(shader, { api: apiName, kind, index: null });
      }
      return shader;
    };

    const origShaderSource = proto.shaderSource;
    proto.shaderSource = function patchedShaderSource(shader, source) {
      const meta = shaderMeta.get(shader) || { api: apiName, kind: 'unknown', index: null };
      const text = String(source || '');
      if (text) {
        let existing = shaders.find((s) => s.source === text);
        if (!existing) {
          existing = { index: shaders.length + 1, api: meta.api, kind: meta.kind, source: text };
          shaders.push(existing);
        }
        meta.index = existing.index;
        shaderMeta.set(shader, meta);
      }
      return origShaderSource.call(this, shader, source);
    };

    const origCreateProgram = proto.createProgram;
    proto.createProgram = function patchedCreateProgram() {
      const prog = origCreateProgram.call(this);
      if (prog) programMeta.set(prog, { id: ++programSeq, vertexIndex: null, fragmentIndex: null });
      return prog;
    };

    const origAttachShader = proto.attachShader;
    proto.attachShader = function patchedAttachShader(prog, sh) {
      const pm = programMeta.get(prog);
      const sm = shaderMeta.get(sh);
      if (pm && sm) {
        if (sm.kind === 'vertex') pm.vertexIndex = sm.index;
        if (sm.kind === 'fragment') pm.fragmentIndex = sm.index;
      }
      return origAttachShader.call(this, prog, sh);
    };

    const origUseProgram = proto.useProgram;
    proto.useProgram = function patchedUseProgram(prog) {
      getState(this).program = prog;
      return origUseProgram.call(this, prog);
    };

    const origCreateFramebuffer = proto.createFramebuffer;
    proto.createFramebuffer = function patchedCreateFbo() {
      const fbo = origCreateFramebuffer.call(this);
      if (fbo) fboMeta.set(fbo, { id: `FBO#${++fboSeq}`, attachments: [] });
      return fbo;
    };

    const origBindFramebuffer = proto.bindFramebuffer;
    proto.bindFramebuffer = function patchedBindFbo(targetEnum, fbo) {
      getState(this).fbo = fbo;
      return origBindFramebuffer.call(this, targetEnum, fbo);
    };

    const origCreateTexture = proto.createTexture;
    proto.createTexture = function patchedCreateTex() {
      const tex = origCreateTexture.call(this);
      if (tex) texMeta.set(tex, { id: `TEX#${++texSeq}`, width: 0, height: 0, isFboAttachment: false });
      return tex;
    };

    const origActiveTexture = proto.activeTexture;
    proto.activeTexture = function patchedActiveTex(unit) {
      getState(this).activeUnit = unit - this.TEXTURE0;
      return origActiveTexture.call(this, unit);
    };

    const origBindTexture = proto.bindTexture;
    proto.bindTexture = function patchedBindTex(targetEnum, tex) {
      const st = getState(this);
      st.boundTextures[st.activeUnit] = tex;
      return origBindTexture.call(this, targetEnum, tex);
    };

    const origFboTex = proto.framebufferTexture2D;
    proto.framebufferTexture2D = function patchedFboTex(targetEnum, attachment, textarget, tex, level) {
      const st = getState(this);
      const fm = st.fbo ? fboMeta.get(st.fbo) : null;
      const tm = tex ? texMeta.get(tex) : null;
      if (tm) tm.isFboAttachment = true;
      if (fm && tm && !fm.attachments.includes(tm.id)) fm.attachments.push(tm.id);
      return origFboTex.call(this, targetEnum, attachment, textarget, tex, level);
    };

    const origTexImage2D = proto.texImage2D;
    proto.texImage2D = function patchedTexImage2D(...args) {
      try {
        const st = getState(this);
        const tex = st.boundTextures[st.activeUnit];
        const tm = tex ? texMeta.get(tex) : null;
        if (args.length === 6) {
          const src = args[5];
          const w = src?.naturalWidth || src?.width || 0;
          const h = src?.naturalHeight || src?.height || 0;
          if (tm) {
            tm.width = w;
            tm.height = h;
          }
          if (w > 0 && h > 0 && w <= 512 && h <= 512 && textures.length < 6 && !textures.some((t) => t.texId === tm?.id)) {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx2 = c.getContext('2d');
            if (ctx2) {
              if (src instanceof ImageData) ctx2.putImageData(src, 0, 0);
              else ctx2.drawImage(src, 0, 0, w, h);
              textures.push({ texId: tm?.id || `TEX#${textures.length + 1}`, width: w, height: h, dataUrl: c.toDataURL('image/png') });
            }
          }
        } else if (args.length >= 9) {
          if (tm) {
            tm.width = Number(args[3]) || 0;
            tm.height = Number(args[4]) || 0;
          }
        }
      } catch {}
      return origTexImage2D.apply(this, args);
    };

    const recordDraw = (gl, mode, count, callName) => {
      if (!recordingPasses && bootPasses.length >= 24) return;
      if (recordingPasses && recordedPasses.length >= 24) return;
      const st = getState(gl);
      const pm = st.program ? programMeta.get(st.program) : null;
      const fm = st.fbo ? fboMeta.get(st.fbo) : null;
      const boundIds = Object.entries(st.boundTextures)
        .filter(([, t]) => Boolean(t))
        .map(([unit, t]) => ({ unit: Number(unit), id: texMeta.get(t)?.id || 'TEX' }));
      const entry = {
        index: (recordingPasses ? recordedPasses.length : bootPasses.length) + 1,
        call: callName,
        mode,
        count,
        programId: pm?.id || null,
        vertexIndex: pm?.vertexIndex || null,
        fragmentIndex: pm?.fragmentIndex || null,
        target: fm ? fm.id : 'screen',
        textures: boundIds,
      };
      if (recordingPasses) recordedPasses.push(entry);
      else bootPasses.push(entry);
    };

    const origDrawArrays = proto.drawArrays;
    proto.drawArrays = function patchedDrawArrays(mode, first, count) {
      recordDraw(this, mode, count, 'drawArrays');
      return origDrawArrays.call(this, mode, first, count);
    };

    const origDrawElements = proto.drawElements;
    proto.drawElements = function patchedDrawElements(mode, count, type, offset) {
      recordDraw(this, mode, count, 'drawElements');
      return origDrawElements.call(this, mode, count, type, offset);
    };

    const origGetUniform = proto.getUniformLocation;
    proto.getUniformLocation = function patchedGetUniform(program, name) {
      const loc = origGetUniform.call(this, program, name);
      if (name) uniforms.add(String(name));
      if (loc && name) {
        try {
          uniformLocNames.set(loc, String(name));
        } catch {}
      }
      return loc;
    };

    const recordUniform = (loc, val) => {
      if (!loc) return;
      const name = uniformLocNames.get(loc);
      if (name && (name in uniformSamples || Object.keys(uniformSamples).length < 64)) {
        uniformSamples[name] = val;
      }
    };

    for (const [fn, arity] of [
      ['uniform1f', 1],
      ['uniform2f', 2],
      ['uniform3f', 3],
      ['uniform4f', 4],
      ['uniform1i', 1],
    ]) {
      const orig = proto[fn];
      if (!orig) continue;
      proto[fn] = function patchedUniform(loc, ...rest) {
        const vals = rest.slice(0, arity).map((n) => (typeof n === 'number' ? Math.round(n * 10000) / 10000 : n));
        recordUniform(loc, arity === 1 ? vals[0] : vals);
        return orig.call(this, loc, ...rest);
      };
    }

    for (const [fn, maxLen] of [
      ['uniform1fv', 4],
      ['uniform2fv', 4],
      ['uniform3fv', 6],
      ['uniform4fv', 8],
    ]) {
      const orig = proto[fn];
      if (!orig) continue;
      proto[fn] = function patchedUniformV(loc, arr, ...rest) {
        if (arr && typeof arr.length === 'number') {
          const slice = Array.from(arr).slice(0, maxLen).map((n) => Math.round(Number(n) * 10000) / 10000);
          recordUniform(loc, slice.length === 1 ? slice[0] : slice);
        }
        return orig.call(this, loc, arr, ...rest);
      };
    }

    const origClearColor = proto.clearColor;
    proto.clearColor = function patchedClearColor(r, g, b, a) {
      const key = `${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)},${a.toFixed(3)}`;
      if (!clearColors.includes(key) && clearColors.length < 10) clearColors.push(key);
      return origClearColor.call(this, r, g, b, a);
    };
  }

  if (typeof WebGLRenderingContext !== 'undefined') hookWebGLProto(WebGLRenderingContext.prototype, 'webgl');
  if (typeof WebGL2RenderingContext !== 'undefined') hookWebGLProto(WebGL2RenderingContext.prototype, 'webgl2');

  // WebGPU WGSL shader capture hook
  if (typeof GPUDevice !== 'undefined' && GPUDevice.prototype && !GPUDevice.prototype.__unmakeHooked) {
    GPUDevice.prototype.__unmakeHooked = true;
    const origCreateMod = GPUDevice.prototype.createShaderModule;
    if (origCreateMod) {
      GPUDevice.prototype.createShaderModule = function patchedWgsl(desc) {
        if (desc?.code && !webgpuShaders.some((s) => s.source === desc.code)) {
          webgpuShaders.push({
            index: webgpuShaders.length + 1,
            api: 'webgpu',
            kind: 'wgsl',
            label: desc.label || null,
            source: String(desc.code),
          });
        }
        return origCreateMod.call(this, desc);
      };
    }
  }

  window.__unmakeForensics = {
    snapshotUniforms() {
      return JSON.parse(JSON.stringify(uniformSamples));
    },
    async captureRenderGraph() {
      recordedPasses.length = 0;
      recordingPasses = true;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      recordingPasses = false;
      const list = recordedPasses.length > 0 ? recordedPasses : bootPasses;
      return { passes: list.slice(0, 24) };
    },
    dump() {
      const canvases = [...document.querySelectorAll('canvas')].map((c) => {
        const r = c.getBoundingClientRect();
        const st = getComputedStyle(c);
        const topEl = r.width > 4 && r.height > 4 ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
        const occludedByDom = Boolean(topEl && topEl !== c && !c.contains(topEl) && !topEl.contains(c));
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
          occludedByDom,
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

      const svgFilters = [...document.querySelectorAll('filter')].map((f) => ({
        id: f.id || null,
        primitives: [...f.children].map((c) => {
          const attrs = {};
          for (const a of [...c.attributes]) {
            attrs[a.name] = a.value.length > 140 ? `${a.value.slice(0, 120)}...` : a.value;
          }
          return { tag: c.tagName, attrs };
        }),
        outerHTML: f.outerHTML.slice(0, 12000),
      }));

      const bodyBgImg = getComputedStyle(document.body).backgroundImage;
      const hasInlineSvgNoise = /feTurbulence|data:image\/svg\+xml/i.test(bodyBgImg);

      return {
        canvases,
        contexts,
        shaders,
        webgpuShaders,
        uniforms: [...uniforms],
        uniformSamples: JSON.parse(JSON.stringify(uniformSamples)),
        textures,
        clearColors,
        libraries: libs,
        svgFilters,
        hasInlineSvgNoise,
      };
    },
  };
}

/** Infer uniform causality across idle, scroll, hover, press, and pointer sweep! */
function analyzeUniformCausality(trace) {
  const names = new Set();
  for (const snap of Object.values(trace)) {
    if (Array.isArray(snap)) {
      for (const item of snap) Object.keys(item.uniforms || {}).forEach((k) => names.add(k));
    } else if (snap?.uniforms) {
      Object.keys(snap.uniforms).forEach((k) => names.add(k));
    }
  }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const causality = {};

  for (const name of names) {
    const idle0 = trace.idle0?.uniforms?.[name];
    const idle1 = trace.idle1?.uniforms?.[name];
    const scrollSnap = trace.scroll?.uniforms?.[name];
    const hover = trace.hover?.uniforms?.[name];
    const press = trace.press?.uniforms?.[name];
    const sweep = (trace.sweep || []).map((s) => s.uniforms?.[name]).filter((v) => v !== undefined);
    const firstVal = idle0 ?? idle1 ?? hover ?? sweep[0];

    if (/res(olution)?|size|viewport|dpr/i.test(name)) {
      causality[name] = { binding: 'resolution', value: firstVal };
      continue;
    }

    if (typeof idle0 === 'number' && typeof idle1 === 'number' && trace.idle1.t > trace.idle0.t) {
      const dt = (trace.idle1.t - trace.idle0.t) / 1000;
      const diff = idle1 - idle0;
      if (Math.abs(diff) > 0.01 && /time|tick|frame|clock|phase/i.test(name)) {
        causality[name] = { binding: 'clock', rate: round(diff / dt, 3), sample: idle1 };
        continue;
      }
      if (/time|tick|frame|clock|phase/i.test(name) && sweep.length >= 1 && !eq(idle1, sweep[sweep.length - 1])) {
        causality[name] = { binding: 'event_driven_clock', sample: sweep[sweep.length - 1] };
        continue;
      }
    }

    if (scrollSnap !== undefined && idle1 !== undefined && !eq(scrollSnap, idle1) && (eq(idle0, idle1) || /scroll|progress|offset/i.test(name))) {
      causality[name] = { binding: 'scroll_reactive', from: idle1, to: scrollSnap };
      continue;
    }

    const uniqueSweep = new Set(sweep.map((v) => JSON.stringify(v)));
    if (uniqueSweep.size >= 2 && (Array.isArray(firstVal) || /mouse|pointer|cursor|vel|tilt/i.test(name))) {
      causality[name] = { binding: /vel/i.test(name) ? 'pointer_velocity' : 'pointer_reactive', sample: sweep[0] };
      continue;
    }

    if (press !== undefined && hover !== undefined && !eq(press, hover) && /press|down|active|click/i.test(name)) {
      causality[name] = { binding: 'press_reactive', from: hover, to: press };
      continue;
    }

    if (hover !== undefined && idle1 !== undefined && !eq(hover, idle1) && /hover|focus|enter/i.test(name)) {
      causality[name] = { binding: 'hover_reactive', from: idle1, to: hover };
      continue;
    }

    if (typeof idle0 === 'number' && typeof idle1 === 'number' && trace.idle1.t > trace.idle0.t) {
      const dt = (trace.idle1.t - trace.idle0.t) / 1000;
      const diff = idle1 - idle0;
      if (Math.abs(diff) > 0.02 && uniqueSweep.size >= 2) {
        causality[name] = { binding: 'clock', rate: round(diff / dt, 3), sample: idle1 };
        continue;
      }
    }

    causality[name] = { binding: 'const', value: firstVal };
  }
  return causality;
}

function sliceScriptSource(source, lineNumber, columnNumber, maxChars = 2400) {
  const lines = source.split(/\r?\n/);
  const targetLine = lines[lineNumber] ?? '';
  let snippet;
  if (targetLine.length > 400) {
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

const cdp = await context.newCDPSession(page);
const scriptsById = new Map();
cdp.on('Debugger.scriptParsed', (event) => {
  scriptsById.set(event.scriptId, { url: event.url || '(inline)', length: event.length || 0 });
});
await cdp.send('Debugger.enable');
await cdp.send('DOM.enable');

let runtimeData;
let renderGraph = { passes: [] };
const uniformTrace = { idle0: null, idle1: null, scroll: null, hover: null, press: null, sweep: [] };
const extractedHandlers = [];

try {
  process.stdout.write(`Running white-box v2 forensics on ${target.href} ... `);
  await page.goto(target.href, { waitUntil: 'load', timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await sleep(waitMs);

  // 1. Capture Render-Pass DAG + idle uniform drift.
  uniformTrace.idle0 = { t: Date.now(), uniforms: await page.evaluate(() => window.__unmakeForensics?.snapshotUniforms() ?? {}) };
  renderGraph = await page.evaluate(() => window.__unmakeForensics?.captureRenderGraph?.() ?? { passes: [] });
  await sleep(220);
  uniformTrace.idle1 = { t: Date.now(), uniforms: await page.evaluate(() => window.__unmakeForensics?.snapshotUniforms() ?? {}) };

  // 2. Capture scroll-driven uniform changes (key for full websites!).
  await page.evaluate(() => window.scrollTo({ top: Math.min(500, Math.max(200, document.documentElement.scrollHeight * 0.35)), behavior: 'instant' }));
  await sleep(140);
  uniformTrace.scroll = { t: Date.now(), uniforms: await page.evaluate(() => window.__unmakeForensics?.snapshotUniforms() ?? {}) };
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await sleep(120);

  // 3. Probe pointer/hover/press on primary canvas or target selector to determine uniform causality!
  const probeTargetSel = values.selector || 'canvas';
  const targetBox = await page
    .evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      return r.width >= 12 && r.height >= 12 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
    }, probeTargetSel)
    .catch(() => null);

  if (targetBox) {
    await sleep(100);
    const cx = targetBox.x + targetBox.w / 2;
    const cy = targetBox.y + targetBox.h / 2;
    await page.mouse.move(cx, cy, { steps: 4 });
    await sleep(120);
    uniformTrace.hover = { t: Date.now(), uniforms: await page.evaluate(() => window.__unmakeForensics?.snapshotUniforms() ?? {}) };
    await page.mouse.down();
    await sleep(90);
    uniformTrace.press = { t: Date.now(), uniforms: await page.evaluate(() => window.__unmakeForensics?.snapshotUniforms() ?? {}) };
    await page.mouse.up();
    for (const [fx, fy] of [[0.18, 0.25], [0.82, 0.25], [0.5, 0.78]]) {
      await page.mouse.move(targetBox.x + targetBox.w * fx, targetBox.y + targetBox.h * fy, { steps: 4 });
      await sleep(90);
      uniformTrace.sweep.push({ t: Date.now(), uniforms: await page.evaluate(() => window.__unmakeForensics?.snapshotUniforms() ?? {}) });
    }
  }

  runtimeData = await page.evaluate(() => window.__unmakeForensics?.dump() ?? null);

  // 4. Extract targeted event listeners via CDP DOMDebugger.getEventListeners.
  const targetExpr = values.selector
    ? `(() => {
        const root = document.querySelector(${JSON.stringify(values.selector)});
        if (!root) return [];
        return [root, ...root.querySelectorAll('canvas, button, a, [role="tab"], [role="button"], input')].slice(0, 12);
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
      'pointermove', 'pointerdown', 'pointerup', 'pointerenter', 'pointerleave',
      'mousemove', 'mousedown', 'touchstart', 'touchmove',
      'wheel', 'scroll', 'click', 'keydown', 'dragstart',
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
        } catch {}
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

// Write raw + de-bloated GLSL shaders & WGSL shaders.
const shadersDir = join(outDir, 'shaders');
const savedShaders = [];
const cleanShaderSources = [];
const shaderFileByIndex = new Map();
if ((runtimeData?.shaders?.length || 0) > 0 || (runtimeData?.webgpuShaders?.length || 0) > 0) {
  await mkdir(shadersDir, { recursive: true });
}
for (const sh of runtimeData?.shaders || []) {
  const ext = sh.kind === 'vertex' ? 'vert.glsl' : sh.kind === 'fragment' ? 'frag.glsl' : 'glsl';
  const rawFile = `shader-${String(sh.index).padStart(2, '0')}.${ext}`;
  const cleanFile = `shader-${String(sh.index).padStart(2, '0')}.clean.${ext}`;
  const debloated = debloatGlsl(sh.source);
  await writeFile(join(shadersDir, rawFile), `${sh.source.trim()}\n`, 'utf8');
  await writeFile(join(shadersDir, cleanFile), debloated.cleanSource, 'utf8');
  cleanShaderSources.push(debloated.cleanSource);
  shaderFileByIndex.set(sh.index, `shaders/${cleanFile}`);
  savedShaders.push({
    index: sh.index,
    api: sh.api,
    kind: sh.kind,
    file: `shaders/${rawFile}`,
    cleanFile: `shaders/${cleanFile}`,
    lines: debloated.lineCountRaw,
    cleanLines: debloated.lineCountClean,
    uniforms: debloated.uniforms,
    uniformTypes: debloated.uniformTypes,
    samplers: debloated.samplers,
    functions: debloated.functions,
    features: debloated.features,
  });
}

const savedWebgpuShaders = [];
for (const sh of runtimeData?.webgpuShaders || []) {
  const file = `webgpu-${String(sh.index).padStart(2, '0')}.wgsl`;
  const debloated = debloatGlsl(sh.source);
  await writeFile(join(shadersDir, file), `${sh.source.trim()}\n`, 'utf8');
  cleanShaderSources.push(sh.source);
  savedWebgpuShaders.push({
    index: sh.index,
    api: 'webgpu',
    kind: 'wgsl',
    label: sh.label,
    file: `shaders/${file}`,
    lines: debloated.lineCountRaw,
    uniforms: debloated.uniforms,
    features: debloated.features,
  });
}

// Resolve Render-Pass DAG file links
const resolvedPasses = (renderGraph.passes || []).map((p) => ({
  ...p,
  vertexFile: p.vertexIndex ? shaderFileByIndex.get(p.vertexIndex) || null : null,
  fragmentFile: p.fragmentIndex ? shaderFileByIndex.get(p.fragmentIndex) || null : null,
}));

// Save captured small static textures
const savedTextures = [];
if ((runtimeData?.textures || []).length > 0) {
  const texDir = join(outDir, 'textures');
  await mkdir(texDir, { recursive: true });
  for (let i = 0; i < runtimeData.textures.length; i += 1) {
    const t = runtimeData.textures[i];
    const b64 = String(t.dataUrl || '').split(',')[1];
    if (!b64) continue;
    const fname = `tex-${String(i + 1).padStart(2, '0')}-${slugify(t.texId, 16)}.png`;
    await writeFile(join(texDir, fname), Buffer.from(b64, 'base64'));
    savedTextures.push({ texId: t.texId, width: t.width, height: t.height, file: `textures/${fname}` });
  }
}

// Save SVG <filter> chains
const savedSvgFilters = [];
if ((runtimeData?.svgFilters || []).length > 0) {
  const fltDir = join(outDir, 'svg-filters');
  await mkdir(fltDir, { recursive: true });
  for (let i = 0; i < runtimeData.svgFilters.length; i += 1) {
    const f = runtimeData.svgFilters[i];
    const fname = `filter-${String(i + 1).padStart(2, '0')}-${slugify(f.id || 'svg', 24)}.svg`;
    await writeFile(join(fltDir, fname), `<svg xmlns="http://www.w3.org/2000/svg"><defs>\n${f.outerHTML}\n</defs></svg>\n`, 'utf8');
    savedSvgFilters.push({ id: f.id, primitives: f.primitives, file: `svg-filters/${fname}` });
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
} catch {}

const uniformCausality = analyzeUniformCausality(uniformTrace);

const report = {
  url: target.href,
  selector: values.selector ?? null,
  extractedAt: new Date().toISOString(),
  libraries: runtimeData?.libraries ?? [],
  canvases: runtimeData?.canvases ?? [],
  webglContexts: (runtimeData?.contexts ?? []).filter((c) => /webgl/i.test(c.type)),
  shaders: savedShaders,
  webgpuShaders: savedWebgpuShaders,
  renderGraph: { passes: resolvedPasses },
  uniforms: runtimeData?.uniforms ?? [],
  uniformSamples: runtimeData?.uniformSamples ?? {},
  uniformCausality,
  textures: savedTextures,
  clearColors: runtimeData?.clearColors ?? [],
  svgFilters: savedSvgFilters,
  hasInlineSvgNoise: runtimeData?.hasInlineSvgNoise ?? false,
  eventHandlers: extractedHandlers,
  channelPackedTextures: pbrTextures,
};

await writeJson(join(outDir, 'forensics.json'), report);

// Enrich / auto-draft .wre/components/*.ir.json with full GPU forensics!
const refDir = join(wreRoot, 'reference');
const tokensPath = join(refDir, 'tokens.json');
const catalogPath = join(refDir, 'components.json');
const tokens = existsSync(tokensPath) ? await readJson(tokensPath) : null;
const catalog = existsSync(catalogPath) ? await readJson(catalogPath) : [];
const opticalCands = catalog.filter((c) => c.pipeline === 'ir-autotune-emit');

// If forensics ran standalone without capture.mjs, still create an IR for the primary WebGL canvas!
if (opticalCands.length === 0 && (savedShaders.length > 0 || savedWebgpuShaders.length > 0)) {
  const c0 = report.canvases[0] || { cssW: 640, cssH: 360, id: 'shader-canvas' };
  opticalCands.push({
    slug: slugify(c0.id || 'shader-surface', 36),
    suggestedName: c0.id || 'ShaderSurface',
    kind: 'optical-shader',
    pipeline: 'ir-autotune-emit',
    selector: values.selector || (c0.id ? `#${c0.id}` : 'canvas'),
    hasWebGL: true,
    pointerReactive: Object.values(uniformCausality).some((u) => String(u.binding).startsWith('pointer')),
    rect: { width: c0.cssW || 640, height: c0.cssH || 360 },
    styles: {},
  });
}

const enrichedIrs = [];
if (opticalCands.length > 0) {
  const irDir = join(wreRoot, 'components');
  await mkdir(irDir, { recursive: true });
  for (const cand of opticalCands.slice(0, 6)) {
    const ir = buildIrFromCandidate({
      candidate: cand,
      url: target.href,
      tokens,
      forensics: {
        ...report,
        renderGraph: {
          passes: resolvedPasses.map((p) => ({
            ...p,
            vertexFile: p.vertexFile ? `../forensics/${p.vertexFile}` : null,
            fragmentFile: p.fragmentFile ? `../forensics/${p.fragmentFile}` : null,
          })),
        },
      },
      shaderSources: cand.hasWebGL ? cleanShaderSources : [],
      refImage: cand.refImage || null,
    });
    await writeJson(join(irDir, `${ir.slug}.ir.json`), ir);
    enrichedIrs.push({
      slug: ir.slug,
      name: ir.name,
      archetype: ir.archetype,
      sectionIndex: ir.source.sectionIndex,
      selector: ir.source.selector,
      mountMode: ir.source.mountMode,
      irFile: `${ir.slug}.ir.json`,
      refImage: ir.source.refImage,
    });
  }
  await writeJson(join(irDir, 'index.json'), {
    sourceUrl: target.href,
    generatedAt: new Date().toISOString(),
    components: enrichedIrs,
  });
}

console.log(`Forensics v2 saved to ${outDir}/forensics.json`);
console.log(`- Libraries: ${report.libraries.length ? report.libraries.join(', ') : 'none detected'}`);
console.log(`- Canvases: ${report.canvases.length} | GLSL: ${savedShaders.length} (de-bloated) | WGSL: ${savedWebgpuShaders.length} | Passes: ${resolvedPasses.length} | Uniforms: ${report.uniforms.length}`);
console.log(`- CDP handlers: ${extractedHandlers.length} | SVG filters: ${savedSvgFilters.length} | Static tex: ${savedTextures.length} | PBR tex: ${pbrTextures.length}`);
if (enrichedIrs.length > 0) {
  console.log(`- Enriched ${enrichedIrs.length} Component IR(s): ${enrichedIrs.map((e) => `${e.name}[${e.archetype}]`).join(', ')}`);
}
console.log(`Next: node inspect.mjs graph && node inspect.mjs shaders && node inspect.mjs components`);
