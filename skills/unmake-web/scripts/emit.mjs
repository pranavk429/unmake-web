#!/usr/bin/env node
// Deterministic Multi-Target Component Compiler for unmake-web v2.0 (by Pranav / @pranavk429).
// Compiles one OR all .wre/components/*.ir.json files into zero-boilerplate, plug-and-play code:
//   react | html | framer | vue | svelte | swiftui | rn-skia | flutter
// Supports Next.js App Router (--use-client), responsive full-site section mounts,
// automatic GLSL 1.00 -> 3.00 upgrade for captured shaders, IntersectionObserver pause,
// prefers-reduced-motion, AND standalone preview.html with window.renderAt(t, params)!
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fail, readJson, slugify } from './lib/common.mjs';
import { createDefaultIr, rgbNormToHex, validateIr } from './lib/ir.mjs';
import {
  buildArchetypeFragmentShader,
  FULLSCREEN_VERTEX_GLSL,
  transpileShader,
  upgradeGlsl1FragmentTo300,
} from './lib/shader-kernels.mjs';

const HELP = `Usage: node emit.mjs [options]

Compiles one or all typed .wre/components/*.ir.json files into plug-and-play component code +
standalone preview.html with window.renderAt(t, params) and prefers-reduced-motion pre-wired.

Options:
  --ir <path>       Path to one Component IR JSON
  --all             Compile all Component IRs listed in .wre/components/index.json (default if --ir omitted)
  --dir <dir>       WRE root directory (default: .wre)
  --target <fmt>    react | html | framer | vue | svelte | swiftui | rn-skia | flutter (default: react)
  --out <dir>       Output directory (default: ./src/components/unmade)
  --name <Name>     Optional PascalCase override for single-IR component name
  --use-client      Prepend 'use client' for Next.js App Router React components
  --no-preview      Skip writing standalone preview.html (e.g. when emitting into src/components/)
  -h, --help        Show this help
`;

const { values } = parseArgs({
  options: {
    ir: { type: 'string' },
    all: { type: 'boolean', default: false },
    dir: { type: 'string', default: '.wre' },
    target: { type: 'string', default: 'react' },
    out: { type: 'string', default: './src/components/unmade' },
    name: { type: 'string' },
    'use-client': { type: 'boolean', default: false },
    'no-preview': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const VALID_TARGETS = ['react', 'html', 'framer', 'vue', 'svelte', 'swiftui', 'rn-skia', 'flutter'];
if (!VALID_TARGETS.includes(values.target)) {
  fail(`--target must be one of: ${VALID_TARGETS.join(', ')}`);
}

const wreDir = resolve(values.dir);
const irPaths = [];
if (values.ir) {
  irPaths.push(resolve(values.ir));
} else {
  const indexPath = join(wreDir, 'components', 'index.json');
  if (existsSync(indexPath)) {
    const idx = await readJson(indexPath);
    for (const c of idx.components || []) {
      const p = join(wreDir, 'components', c.irFile);
      if (existsSync(p)) irPaths.push(p);
    }
  }
}

if (irPaths.length === 0) {
  fail(`No Component IRs found. Pass --ir <path> or run capture.mjs / forensics.mjs first.`);
}

const outRoot = resolve(values.out);
await mkdir(outRoot, { recursive: true });

async function resolveFragmentShader(ir, irPath) {
  const irDir = dirname(irPath);
  const fallback = buildArchetypeFragmentShader(
    ir.archetype === 'custom-shader' ? 'aurora-mesh' : ir.archetype,
    ir,
  );
  const customPass = (ir.passes || []).find((p) => p.kind === 'captured-glsl' && p.fragmentFile);
  if (!customPass) return fallback;
  const candidates = [
    resolve(irDir, customPass.fragmentFile),
    resolve(wreDir, 'forensics', customPass.fragmentFile),
    resolve(wreDir, customPass.fragmentFile),
    resolve(customPass.fragmentFile),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) return fallback;
  const raw = await readFile(found, 'utf8');
  if (!raw.includes('main')) return fallback;
  return upgradeGlsl1FragmentTo300(raw);
}

function buildPreviewHtml(ir, fragmentShader, isWebGL, isSvgGlass) {
  const g = ir.geometry;
  const o = ir.optics;
  const k = ir.kinematics;
  const slots = ir.domSlots;
  const title = slots.title || ir.name;
  const subtitle = slots.subtitle || `${ir.archetype} · unmake-web v2.0`;
  const fragEsc = JSON.stringify(fragmentShader);
  const vertEsc = JSON.stringify(FULLSCREEN_VERTEX_GLSL);
  const cfgEsc = JSON.stringify({ geometry: g, optics: o, kinematics: k, archetype: ir.archetype, isWebGL, isSvgGlass });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${ir.name} — unmake-web v2.0 Preview</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: ${slots.background}; color: ${slots.textColor}; font-family: ${slots.fontFamily}; display: grid; place-items: center; overflow: hidden; }
  .uui-stage { position: relative; display: grid; place-items: center; width: 100%; height: 100%; padding: 24px; }
  .uui-backdrop { position: absolute; inset: 0; background: radial-gradient(circle at 30% 25%, ${o.palette[1]}44, transparent 48%), radial-gradient(circle at 75% 70%, ${o.palette[2]}44, transparent 52%), repeating-linear-gradient(45deg, rgba(255,255,255,0.03) 0 18px, transparent 18px 36px), ${slots.background}; }
  [data-uui-target] { position: relative; width: ${g.width}px; max-width: 100%; height: ${g.height}px; border-radius: ${g.radius}px; overflow: hidden; cursor: ${k.draggable ? 'grab' : 'pointer'}; user-select: none; touch-action: none; transform-style: preserve-3d; transition: box-shadow 180ms ease; ${isSvgGlass ? `backdrop-filter: url(#uui-lg-filter); -webkit-backdrop-filter: url(#uui-lg-filter); border: ${slots.border}; box-shadow: inset 0 1px 1px rgba(255,255,255,0.65), ${slots.boxShadow};` : !isWebGL ? `background: ${slots.surfaceBg}; border: ${slots.border}; box-shadow: ${slots.boxShadow};` : ''} }
  [data-uui-target] canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .uui-content { position: relative; z-index: 2; height: 100%; padding: 20px 24px; display: flex; flex-direction: column; justify-content: flex-end; gap: 4px; pointer-events: none; }
  .uui-title { font-size: 18px; font-weight: 600; letter-spacing: -0.02em; text-shadow: 0 2px 12px rgba(0,0,0,0.45); }
  .uui-sub { font-size: 12px; opacity: 0.78; }
</style>
</head>
<body>
<div class="uui-stage">
  ${isSvgGlass ? `<div class="uui-backdrop"></div>
  <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <filter id="uui-lg-filter" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feImage id="uui-lg-map" result="normalMap" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" />
      <feDisplacementMap in="SourceGraphic" in2="normalMap" scale="${o.svgDisplacementScale}" xChannelSelector="R" yChannelSelector="G" result="refracted" />
      <feColorMatrix in="refracted" type="saturate" values="1.22" />
    </filter>
  </defs></svg>` : ''}
  <div data-uui-target tabindex="0" role="region" aria-label="${ir.name}">
    ${isWebGL ? '<canvas id="uui-canvas"></canvas>' : ''}
    ${!isWebGL || slots.title ? `<div class="uui-content"><div class="uui-title">${title}</div><div class="uui-sub">${subtitle}</div></div>` : ''}
  </div>
</div>
<script>
const CFG = ${cfgEsc};
const VERT_SRC = ${vertEsc};
const FRAG_SRC = ${fragEsc};
const target = document.querySelector('[data-uui-target]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = {
  t: 0,
  scroll: 0,
  pointer: [0.5, 0.5],
  pointerVel: [0, 0],
  pressed: false,
  hovered: false,
  paused: false,
  overrides: {},
};

if (CFG.isSvgGlass) {
  const w = Math.max(32, Math.round(CFG.geometry.width));
  const h = Math.max(32, Math.round(CFG.geometry.height));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const hx = w / 2, hy = h / 2, r = Math.min(CFG.geometry.radius, hx, hy), bevel = Math.max(4, CFG.geometry.bevelWidth);
  const sd = (x, y) => {
    const qx = Math.abs(x - hx) - (hx - r), qy = Math.abs(y - hy) - (hy - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = sd(x + 0.5, y + 0.5);
      let dx = 0, dy = 0;
      if (d < 0) {
        const edge = Math.min(1, -d / bevel);
        const slope = Math.pow(1 - edge, CFG.optics.bevelExponent || 1.5);
        const gx = sd(x + 1.5, y + 0.5) - sd(x - 0.5, y + 0.5);
        const gy = sd(x + 0.5, y + 1.5) - sd(x + 0.5, y - 0.5);
        const len = Math.hypot(gx, gy) || 1;
        dx = -(gx / len) * slope; dy = -(gy / len) * slope;
      }
      const i = (y * w + x) * 4;
      img.data[i] = Math.round(128 + dx * 127);
      img.data[i + 1] = Math.round(128 + dy * 127);
      img.data[i + 2] = 128; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const feImg = document.getElementById('uui-lg-map');
  if (feImg) feImg.setAttribute('href', c.toDataURL('image/png'));
}

let gl = null, prog = null, locs = {};
if (CFG.isWebGL) {
  const canvas = document.getElementById('uui-canvas');
  gl = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true });
  if (gl) {
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    for (const u of [
      'uResolution','uTime','uPointer','uMouse','uPointerVel','uScroll','uHasBg','uRefraction','uDispersion',
      'uBevel','uBevelExp','uRadius','uSquircleN','uFresnelPower','uRimIntensity','uMetaball',
      'uTint','uSpeed','uMetalness','uIridescence','uRippleScale','uDarkHorizon','uKeyAngle',
      'uKeySharpness','uContrast','uBloom','uGrain','uGlitter','uCurl'
    ]) {
      locs[u] = gl.getUniformLocation(prog, u);
    }
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = target.getBoundingClientRect();
      canvas.width = Math.max(2, Math.round(r.width * dpr));
      canvas.height = Math.max(2, Math.round(r.height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    new ResizeObserver(resize).observe(target);
  }
}

function drawFrame() {
  const o = { ...CFG.optics, ...state.overrides };
  const g = { ...CFG.geometry, ...state.overrides };
  if (gl && prog) {
    const c = gl.canvas;
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    const set1f = (n, v) => { if (locs[n] !== null && locs[n] !== undefined) gl.uniform1f(locs[n], v); };
    const set2f = (n, x, y) => { if (locs[n] !== null && locs[n] !== undefined) gl.uniform2f(locs[n], x, y); };
    const set3f = (n, arr) => { if (locs[n] !== null && locs[n] !== undefined && Array.isArray(arr)) gl.uniform3f(locs[n], arr[0], arr[1], arr[2]); };
    set2f('uResolution', c.width, c.height);
    set1f('uTime', reducedMotion ? 0 : state.t);
    set2f('uPointer', state.pointer[0], state.pointer[1]);
    set2f('uMouse', state.pointer[0], state.pointer[1]);
    set2f('uPointerVel', state.pointerVel[0], state.pointerVel[1]);
    set1f('uScroll', state.scroll);
    set1f('uHasBg', 0);
    set1f('uRefraction', o.refraction);
    set1f('uDispersion', o.dispersion);
    set1f('uBevel', g.bevelWidth);
    set1f('uBevelExp', o.bevelExponent);
    set1f('uRadius', g.radius);
    set1f('uSquircleN', g.squircleN);
    set1f('uFresnelPower', o.fresnelPower);
    set1f('uRimIntensity', o.rimIntensity + (state.hovered ? 0.14 : 0) + (state.pressed ? 0.2 : 0));
    set1f('uMetaball', g.metaball ? 1 : 0);
    set3f('uTint', o.tint);
    set1f('uSpeed', reducedMotion ? 0 : o.speed);
    set1f('uMetalness', o.metalness);
    set1f('uIridescence', o.iridescence);
    set1f('uRippleScale', o.rippleScale);
    set1f('uDarkHorizon', o.darkHorizon);
    set1f('uKeyAngle', o.keyAngle);
    set1f('uKeySharpness', o.keySharpness);
    set1f('uContrast', o.contrast);
    set1f('uBloom', o.bloom);
    set1f('uGrain', o.grain);
    set1f('uGlitter', o.glitter);
    set1f('uCurl', o.curl);
    for (const [k, v] of Object.entries(state.overrides)) {
      if (typeof v === 'number') {
        const l = gl.getUniformLocation(prog, k);
        if (l) gl.uniform1f(l, v);
      }
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  const tilt = CFG.kinematics.tiltDegrees || 0;
  const nx = state.pointer[0] - 0.5;
  const ny = state.pointer[1] - 0.5;
  const scale = state.pressed ? 0.975 : state.hovered ? 1.015 : 1.0;
  if (!reducedMotion && (tilt > 0 || state.hovered || state.pressed)) {
    target.style.transform = \`perspective(900px) rotateX(\${(-ny * tilt).toFixed(2)}deg) rotateY(\${(nx * tilt).toFixed(2)}deg) scale(\${scale})\`;
  }
}

target.addEventListener('pointerenter', () => { state.hovered = true; drawFrame(); });
target.addEventListener('pointerleave', () => { state.hovered = false; state.pressed = false; state.pointer = [0.5, 0.5]; drawFrame(); });
target.addEventListener('pointermove', (e) => {
  const r = target.getBoundingClientRect();
  const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
  const ny = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / Math.max(1, r.height)));
  state.pointerVel = [(nx - state.pointer[0]) * 8, (ny - state.pointer[1]) * 8];
  state.pointer = [nx, ny];
  drawFrame();
});
target.addEventListener('pointerdown', () => { state.pressed = true; drawFrame(); });
window.addEventListener('pointerup', () => { state.pressed = false; drawFrame(); });

window.renderAt = (t, params = {}) => {
  state.paused = true;
  state.t = Number(t) || 0;
  if (typeof params.scroll === 'number') state.scroll = params.scroll;
  if (Array.isArray(params.pointer)) state.pointer = [Number(params.pointer[0]), Number(params.pointer[1])];
  state.overrides = { ...params };
  drawFrame();
};

let lastTs = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;
  if (!state.paused && !document.hidden) {
    state.t += dt;
    state.pointerVel[0] *= Math.exp(-dt * 6);
    state.pointerVel[1] *= Math.exp(-dt * 6);
    drawFrame();
  }
  requestAnimationFrame(loop);
}
drawFrame();
requestAnimationFrame(loop);
</script>
</body>
</html>
`;
}

function buildReactComponent(ir, fragmentShader, isWebGL, tintHex, { withFramer = false, useClient = false } = {}) {
  const o = ir.optics;
  const g = ir.geometry;
  const k = ir.kinematics;
  const directive = useClient ? `'use client';\n\n` : '';
  const framerImport = withFramer ? `import { addPropertyControls, ControlType } from 'framer';\n` : '';
  const framerFooter = withFramer
    ? `\naddPropertyControls(${ir.name}, {
  refraction: { type: ControlType.Number, title: 'Refraction', defaultValue: ${o.refraction}, min: 0, max: 0.2, step: 0.005 },
  dispersion: { type: ControlType.Number, title: 'Dispersion', defaultValue: ${o.dispersion}, min: 0, max: 0.5, step: 0.01 },
  iridescence: { type: ControlType.Number, title: 'Iridescence', defaultValue: ${o.iridescence}, min: 0, max: 1, step: 0.05 },
  speed: { type: ControlType.Number, title: 'Speed', defaultValue: ${o.speed}, min: 0, max: 4, step: 0.1 },
  radius: { type: ControlType.Number, title: 'Radius', defaultValue: ${g.radius}, min: 0, max: 120, step: 2 },
  tint: { type: ControlType.Color, title: 'Tint', defaultValue: '${tintHex}' },
});\n`
    : '';
  const defaultWidthExpr = g.responsive ? `'100%'` : `${g.width}`;

  return `${directive}import React, { useEffect, useId, useRef, useState } from 'react';
${framerImport}
export interface ${ir.name}Props {
  width?: number | string;
  height?: number | string;
  radius?: number;
  bevelWidth?: number;
  squircleN?: number;
  refraction?: number;
  dispersion?: number;
  metalness?: number;
  iridescence?: number;
  rippleScale?: number;
  speed?: number;
  tint?: string;
  interactive?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

const VERTEX_SHADER = ${JSON.stringify(FULLSCREEN_VERTEX_GLSL)};
const FRAGMENT_SHADER = ${JSON.stringify(fragmentShader)};

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [${o.tint.join(', ')}];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function ${ir.name}({
  width = ${defaultWidthExpr},
  height = ${g.height},
  radius = ${g.radius},
  bevelWidth = ${g.bevelWidth},
  squircleN = ${g.squircleN},
  refraction = ${o.refraction},
  dispersion = ${o.dispersion},
  metalness = ${o.metalness},
  iridescence = ${o.iridescence},
  rippleScale = ${o.rippleScale},
  speed = ${o.speed},
  tint = '${tintHex}',
  interactive = ${k.pointerReactive},
  className = '',
  style,
  children,
}: ${ir.name}Props) {
  const filterId = useId().replace(/:/g, '');
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerRef = useRef<{ x: number; y: number; vx: number; vy: number }>({ x: 0.5, y: 0.5, vx: 0, vy: 0 });
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    ${!isWebGL ? 'return;' : ''}
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
    if (!gl) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const loc = (n: string) => gl.getUniformLocation(prog, n);
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = root.getBoundingClientRect();
      canvas.width = Math.max(2, Math.round(r.width * dpr));
      canvas.height = Math.max(2, Math.round(r.height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(root);

    let visible = true;
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
    });
    io.observe(root);

    let raf = 0;
    const start = performance.now();
    const rgb = hexToRgb(tint);
    const s1 = (n: string, v: number) => { const l = loc(n); if (l) gl.uniform1f(l, v); };
    const s2 = (n: string, x: number, y: number) => { const l = loc(n); if (l) gl.uniform2f(l, x, y); };
    const s3 = (n: string, a: [number, number, number]) => { const l = loc(n); if (l) gl.uniform3f(l, a[0], a[1], a[2]); };

    const render = (now: number) => {
      if (visible && !document.hidden) {
        const t = reducedMotion ? 0 : (now - start) / 1000;
        const ptr = pointerRef.current;
        ptr.vx *= 0.9;
        ptr.vy *= 0.9;
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        s2('uResolution', canvas.width, canvas.height);
        s1('uTime', t);
        s2('uPointer', ptr.x, ptr.y);
        s2('uMouse', ptr.x, ptr.y);
        s2('uPointerVel', ptr.vx, ptr.vy);
        s1('uHasBg', 0);
        s1('uRefraction', refraction);
        s1('uDispersion', dispersion);
        s1('uBevel', bevelWidth);
        s1('uBevelExp', ${o.bevelExponent});
        s1('uRadius', radius);
        s1('uSquircleN', squircleN);
        s1('uFresnelPower', ${o.fresnelPower});
        s1('uRimIntensity', ${o.rimIntensity});
        s3('uTint', rgb);
        s1('uSpeed', reducedMotion ? 0 : speed);
        s1('uMetalness', metalness);
        s1('uIridescence', iridescence);
        s1('uRippleScale', rippleScale);
        s1('uDarkHorizon', ${o.darkHorizon});
        s1('uKeyAngle', ${o.keyAngle});
        s1('uKeySharpness', ${o.keySharpness});
        s1('uContrast', ${o.contrast});
        s1('uBloom', ${o.bloom});
        s1('uGrain', ${o.grain});
        s1('uGlitter', ${o.glitter});
        s1('uCurl', ${o.curl});
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      if (!reducedMotion) raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [bevelWidth, dispersion, iridescence, metalness, radius, refraction, rippleScale, speed, squircleN, tint]);

  return (
    <div
      ref={rootRef}
      data-uui-target=""
      data-filter-id={filterId}
      onPointerEnter={() => interactive && setHovered(true)}
      onPointerLeave={() => {
        setHovered(false);
        pointerRef.current = { x: 0.5, y: 0.5, vx: 0, vy: 0 };
      }}
      onPointerMove={(e) => {
        if (!interactive || !rootRef.current) return;
        const r = rootRef.current.getBoundingClientRect();
        const nx = (e.clientX - r.left) / Math.max(1, r.width);
        const ny = 1 - (e.clientY - r.top) / Math.max(1, r.height);
        pointerRef.current = { x: nx, y: ny, vx: (nx - pointerRef.current.x) * 8, vy: (ny - pointerRef.current.y) * 8 };
      }}
      className={\`relative overflow-hidden select-none \${className}\`}
      style={{
        width,
        height,
        borderRadius: radius,
        transform: hovered && interactive ? 'scale(1.015)' : 'scale(1)',
        transition: 'transform 220ms cubic-bezier(${k.bezier.join(', ')})',
        ...style,
      }}
    >
      ${isWebGL ? '<canvas ref={canvasRef} className="absolute inset-0 h-full w-full block" />' : ''}
      <div className="relative z-10 h-full w-full p-5 flex flex-col justify-end">{children}</div>
    </div>
  );
}

export default ${ir.name};
${framerFooter}`;
}

function buildHtmlModule(ir, fragmentShader) {
  return `// Standalone ESM component generated by unmake-web v2.0
const VERTEX_SHADER = ${JSON.stringify(FULLSCREEN_VERTEX_GLSL)};
const FRAGMENT_SHADER = ${JSON.stringify(fragmentShader)};

export function mount${ir.name}(container, options = {}) {
  const opts = {
    width: ${ir.geometry.width},
    height: ${ir.geometry.height},
    radius: ${ir.geometry.radius},
    refraction: ${ir.optics.refraction},
    dispersion: ${ir.optics.dispersion},
    iridescence: ${ir.optics.iridescence},
    speed: ${ir.optics.speed},
    ...options,
  };
  const root = document.createElement('div');
  root.setAttribute('data-uui-target', '');
  Object.assign(root.style, {
    position: 'relative',
    width: typeof opts.width === 'number' ? \`\${opts.width}px\` : String(opts.width),
    height: typeof opts.height === 'number' ? \`\${opts.height}px\` : String(opts.height),
    borderRadius: \`\${opts.radius}px\`,
    overflow: 'hidden',
  });
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
  root.appendChild(canvas);
  container.appendChild(root);

  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
  let prog = null;
  if (gl) {
    const c = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); return sh; };
    prog = gl.createProgram();
    gl.attachShader(prog, c(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(prog, c(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(prog);
  }
  const renderAt = (t = 0, overrides = {}) => {
    Object.assign(opts, overrides);
    if (!gl || !prog) return;
    const r = root.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.max(2, Math.round((r.width || Number(opts.width) || 320) * dpr));
    canvas.height = Math.max(2, Math.round((r.height || Number(opts.height) || 200) * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog);
    const s1 = (n, v) => { const l = gl.getUniformLocation(prog, n); if (l) gl.uniform1f(l, v); };
    const s2 = (n, x, y) => { const l = gl.getUniformLocation(prog, n); if (l) gl.uniform2f(l, x, y); };
    s2('uResolution', canvas.width, canvas.height);
    s1('uTime', t);
    s2('uPointer', 0.5, 0.5);
    s2('uMouse', 0.5, 0.5);
    s1('uRefraction', opts.refraction);
    s1('uDispersion', opts.dispersion);
    s1('uIridescence', opts.iridescence);
    s1('uSpeed', opts.speed);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  renderAt(0);
  return {
    update(next) { Object.assign(opts, next); renderAt(0); },
    renderAt,
    destroy() { if (gl && prog) gl.deleteProgram(prog); root.remove(); },
  };
}
`;
}

function buildVueSfc(ir, fragmentShader) {
  return `<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
interface Props { width?: number; height?: number; radius?: number; speed?: number; iridescence?: number; refraction?: number; dispersion?: number; }
const props = withDefaults(defineProps<Props>(), {
  width: ${ir.geometry.width}, height: ${ir.geometry.height}, radius: ${ir.geometry.radius},
  speed: ${ir.optics.speed}, iridescence: ${ir.optics.iridescence}, refraction: ${ir.optics.refraction}, dispersion: ${ir.optics.dispersion},
});
const VERT = ${JSON.stringify(FULLSCREEN_VERTEX_GLSL)};
const FRAG = ${JSON.stringify(fragmentShader)};
const canvasRef = ref<HTMLCanvasElement | null>(null);
let raf = 0;
onMounted(() => {
  const canvas = canvasRef.value; if (!canvas) return;
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true }); if (!gl) return;
  const compile = (t: number, s: string) => { const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh); return sh; };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog); gl.useProgram(prog);
  const start = performance.now();
  const loop = (now: number) => {
    canvas.width = props.width * Math.min(2, devicePixelRatio || 1);
    canvas.height = props.height * Math.min(2, devicePixelRatio || 1);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(gl.getUniformLocation(prog, 'uResolution'), canvas.width, canvas.height);
    gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), (now - start) / 1000);
    gl.uniform2f(gl.getUniformLocation(prog, 'uPointer'), 0.5, 0.5);
    gl.uniform2f(gl.getUniformLocation(prog, 'uMouse'), 0.5, 0.5);
    gl.uniform1f(gl.getUniformLocation(prog, 'uSpeed'), props.speed);
    gl.uniform1f(gl.getUniformLocation(prog, 'uIridescence'), props.iridescence);
    gl.uniform1f(gl.getUniformLocation(prog, 'uRefraction'), props.refraction);
    gl.uniform1f(gl.getUniformLocation(prog, 'uDispersion'), props.dispersion);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
});
onBeforeUnmount(() => cancelAnimationFrame(raf));
</script>
<template>
  <div data-uui-target class="uui-root" :style="{ width: width + 'px', height: height + 'px', borderRadius: radius + 'px' }">
    <canvas ref="canvasRef" class="uui-canvas" /><div class="uui-slot"><slot /></div>
  </div>
</template>
<style scoped>
.uui-root { position: relative; overflow: hidden; }
.uui-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.uui-slot { position: relative; z-index: 2; height: 100%; padding: 20px; }
</style>
`;
}

function buildSvelteComponent(ir, fragmentShader) {
  return `<script lang="ts">
  interface Props { width?: number; height?: number; radius?: number; speed?: number; iridescence?: number; refraction?: number; dispersion?: number; children?: import('svelte').Snippet; }
  let { width = ${ir.geometry.width}, height = ${ir.geometry.height}, radius = ${ir.geometry.radius}, speed = ${ir.optics.speed}, iridescence = ${ir.optics.iridescence}, refraction = ${ir.optics.refraction}, dispersion = ${ir.optics.dispersion}, children }: Props = $props();
  const VERT = ${JSON.stringify(FULLSCREEN_VERTEX_GLSL)};
  const FRAG = ${JSON.stringify(fragmentShader)};
  let canvas: HTMLCanvasElement;
  $effect(() => {
    const gl = canvas?.getContext('webgl2', { alpha: true, antialias: true }); if (!gl) return;
    const c = (t: number, s: string) => { const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh); return sh; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, c(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, c(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); gl.useProgram(prog);
    let raf = 0; const start = performance.now();
    const tick = (now: number) => {
      canvas.width = width * Math.min(2, devicePixelRatio || 1); canvas.height = height * Math.min(2, devicePixelRatio || 1);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(gl.getUniformLocation(prog, 'uResolution'), canvas.width, canvas.height);
      gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), (now - start) / 1000);
      gl.uniform2f(gl.getUniformLocation(prog, 'uPointer'), 0.5, 0.5);
      gl.uniform2f(gl.getUniformLocation(prog, 'uMouse'), 0.5, 0.5);
      gl.uniform1f(gl.getUniformLocation(prog, 'uSpeed'), speed);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); gl.deleteProgram(prog); };
  });
</script>
<div data-uui-target class="uui-root" style:width="{width}px" style:height="{height}px" style:border-radius="{radius}px">
  <canvas bind:this={canvas} class="uui-canvas"></canvas>
  <div class="uui-slot">{@render children?.()}</div>
</div>
<style>
  .uui-root { position: relative; overflow: hidden; }
  .uui-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .uui-slot { position: relative; z-index: 2; height: 100%; padding: 20px; }
</style>
`;
}

function buildSwiftUiPair(ir, fragmentShader) {
  const fnName = `${ir.name[0].toLowerCase()}${ir.name.slice(1)}Shader`;
  const metal = transpileShader(fragmentShader, 'metal', { fnName });
  const swift = `import SwiftUI

public struct ${ir.name}View: View {
  @Environment(\\.accessibilityReduceMotion) private var reduceMotion
  public var speed: Double = ${ir.optics.speed}
  public var radius: CGFloat = ${ir.geometry.radius}
  @State private var pointer = CGPoint(x: 0.5, y: 0.5)
  public init() {}
  public var body: some View {
    TimelineView(.animation(paused: reduceMotion)) { timeline in
      let t = reduceMotion ? 0.0 : timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3600)
      RoundedRectangle(cornerRadius: radius, style: .continuous)
        .fill(.clear)
        .frame(width: ${ir.geometry.width}, height: ${ir.geometry.height})
        .layerEffect(ShaderLibrary.${fnName}(.float2(${ir.geometry.width}, ${ir.geometry.height}), .float(t), .float2(pointer.x, pointer.y)), maxSampleOffset: CGSize(width: 48, height: 48))
    }
  }
}
`;
  return { metal, swift };
}

function buildRnSkiaComponent(ir, fragmentShader) {
  const sksl = transpileShader(fragmentShader, 'sksl');
  return `import React from 'react';
import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';

const SHADER = Skia.RuntimeEffect.Make(${JSON.stringify(sksl)})!;
export interface ${ir.name}Props { width?: number; height?: number; speed?: number; }
export function ${ir.name}({ width = ${ir.geometry.width}, height = ${ir.geometry.height}, speed = ${ir.optics.speed} }: ${ir.name}Props) {
  const time = useSharedValue(0);
  const uniforms = useDerivedValue(() => ({ uResolution: [width, height], uTime: time.value, uPointer: [0.5, 0.5], uSpeed: speed }));
  return <Canvas style={{ width, height, borderRadius: ${ir.geometry.radius} }}><Fill><Shader source={SHADER} uniforms={uniforms} /></Fill></Canvas>;
}
`;
}

function buildFlutterPair(ir, fragmentShader, kebabName) {
  const frag = transpileShader(fragmentShader, 'flutter');
  const dart = `import 'dart:ui' as ui;
import 'package:flutter/material.dart';

class ${ir.name}Widget extends StatefulWidget {
  const ${ir.name}Widget({super.key, this.width = ${ir.geometry.width}, this.height = ${ir.geometry.height}});
  final double width;
  final double height;
  @override State<${ir.name}Widget> createState() => _${ir.name}WidgetState();
}
class _${ir.name}WidgetState extends State<${ir.name}Widget> with SingleTickerProviderStateMixin {
  ui.FragmentProgram? _program;
  late final AnimationController _ctrl;
  @override void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(seconds: 60))..repeat();
    ui.FragmentProgram.fromAsset('shaders/${kebabName}.frag').then((p) { if (mounted) setState(() => _program = p); });
  }
  @override void dispose() { _ctrl.dispose(); super.dispose(); }
  @override Widget build(BuildContext context) {
    final program = _program;
    if (program == null) return SizedBox(width: widget.width, height: widget.height);
    return AnimatedBuilder(animation: _ctrl, builder: (_, __) => CustomPaint(size: Size(widget.width, widget.height), painter: _${ir.name}Painter(program.fragmentShader(), _ctrl.value * 60.0)));
  }
}
class _${ir.name}Painter extends CustomPainter {
  _${ir.name}Painter(this.shader, this.time);
  final ui.FragmentShader shader; final double time;
  @override void paint(Canvas canvas, Size size) {
    shader.setFloat(0, size.width); shader.setFloat(1, size.height); shader.setFloat(2, time);
    canvas.drawRect(Offset.zero & size, Paint()..shader = shader);
  }
  @override bool shouldRepaint(covariant _${ir.name}Painter old) => old.time != time;
}
`;
  return { frag, dart };
}

for (const irPath of irPaths) {
  const irRaw = await readJson(irPath, 'Component IR');
  const ir = createDefaultIr({ ...irRaw, name: irPaths.length === 1 && values.name ? values.name : irRaw.name });
  const check = validateIr(ir);
  if (!check.valid) fail(`Invalid IR (${irPath}): ${check.errors.join('; ')}`);

  const fragmentShader = await resolveFragmentShader(ir, irPath);
  const isWebGL = ir.archetype !== 'kinetic-dom' && ir.optics.renderMode !== 'svg-displacement';
  const isSvgGlass = ir.archetype === 'liquid-glass' && ir.optics.renderMode === 'svg-displacement';
  const tintHex = rgbNormToHex(ir.optics.tint);
  const kebabName = slugify(String(ir.name).replace(/([a-z0-9])([A-Z])/g, '$1-$2'), 40);
  const emittedFiles = [];

  if (!values['no-preview']) {
    const previewFile = irPaths.length > 1 ? `preview-${kebabName}.html` : 'preview.html';
    await writeFile(join(outRoot, previewFile), buildPreviewHtml(ir, fragmentShader, isWebGL, isSvgGlass), 'utf8');
    emittedFiles.push(previewFile);
  }

  if (values.target === 'react') {
    await writeFile(join(outRoot, `${ir.name}.tsx`), buildReactComponent(ir, fragmentShader, isWebGL, tintHex, { useClient: values['use-client'] }), 'utf8');
    emittedFiles.push(`${ir.name}.tsx`);
  } else if (values.target === 'framer') {
    await writeFile(join(outRoot, `${ir.name}.tsx`), buildReactComponent(ir, fragmentShader, isWebGL, tintHex, { withFramer: true, useClient: values['use-client'] }), 'utf8');
    emittedFiles.push(`${ir.name}.tsx`);
  } else if (values.target === 'html') {
    await writeFile(join(outRoot, `${kebabName}.mjs`), buildHtmlModule(ir, fragmentShader), 'utf8');
    emittedFiles.push(`${kebabName}.mjs`);
  } else if (values.target === 'vue') {
    await writeFile(join(outRoot, `${ir.name}.vue`), buildVueSfc(ir, fragmentShader), 'utf8');
    emittedFiles.push(`${ir.name}.vue`);
  } else if (values.target === 'svelte') {
    await writeFile(join(outRoot, `${ir.name}.svelte`), buildSvelteComponent(ir, fragmentShader), 'utf8');
    emittedFiles.push(`${ir.name}.svelte`);
  } else if (values.target === 'swiftui') {
    const { metal, swift } = buildSwiftUiPair(ir, fragmentShader);
    await writeFile(join(outRoot, `${ir.name}.metal`), metal, 'utf8');
    await writeFile(join(outRoot, `${ir.name}View.swift`), swift, 'utf8');
    emittedFiles.push(`${ir.name}.metal`, `${ir.name}View.swift`);
  } else if (values.target === 'rn-skia') {
    await writeFile(join(outRoot, `${ir.name}.tsx`), buildRnSkiaComponent(ir, fragmentShader), 'utf8');
    emittedFiles.push(`${ir.name}.tsx`);
  } else if (values.target === 'flutter') {
    const { frag, dart } = buildFlutterPair(ir, fragmentShader, kebabName);
    await mkdir(join(outRoot, 'shaders'), { recursive: true });
    await writeFile(join(outRoot, 'shaders', `${kebabName}.frag`), frag, 'utf8');
    await writeFile(join(outRoot, `${kebabName}.dart`), dart, 'utf8');
    emittedFiles.push(`shaders/${kebabName}.frag`, `${kebabName}.dart`);
  }

  console.log(`Compiled ${ir.name} (${ir.archetype}${ir.geometry.responsive ? ', responsive' : ''}) -> ${values.target} in ${outRoot}/ [${emittedFiles.join(', ')}]`);
}
