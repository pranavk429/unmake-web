#!/usr/bin/env node
// Fast deterministic unit tests for unmake-web v2.0 inverse-graphics core modules.
import assert from 'node:assert/strict';
import { debloatGlsl } from '../lib/glsl-debloat.mjs';
import { analyzeZoneDiagnostics, buildNextFixes } from '../lib/image.mjs';
import {
  buildIrFromCandidate,
  classifyOpticalMaterial,
  createDefaultIr,
  formatIrSummary,
  validateIr,
} from '../lib/ir.mjs';
import {
  ARCHETYPES,
  buildArchetypeFragmentShader,
  transpileShader,
  upgradeGlsl1FragmentTo300,
} from '../lib/shader-kernels.mjs';

let passed = 0;
function test(name, fn) {
  process.stdout.write(`  [unit] ${name} ... `);
  fn();
  passed += 1;
  console.log('ok');
}

console.log('unmake-web v2.0 Unit Test Suite\n');

test('debloatGlsl strips dead Three.js #ifdef branches & tags optical features', () => {
  const raw = `#version 300 es
precision highp float;
#define USE_CUSTOM 1
uniform float uTime;
uniform sampler2D uEnvMap;
#ifdef USE_SHADOWMAP
  vec3 deadShadowCode() { return vec3(1.0); }
#endif
#ifdef USE_FOG
  float deadFog() { return 0.5; }
#endif
#ifdef USE_CUSTOM
float sdSquircle(vec2 p) { return length(p) - 0.5; }
#endif
void main() {
  float f = fresnel(0.5) + fbm(vec2(uTime));
  vec3 r = refract(vec3(0.0,0.0,1.0), vec3(0.0,0.0,1.0), 1.45);
}`;
  const res = debloatGlsl(raw);
  assert.ok(!res.cleanSource.includes('deadShadowCode'), 'must strip USE_SHADOWMAP branch');
  assert.ok(!res.cleanSource.includes('deadFog'), 'must strip USE_FOG branch');
  assert.ok(res.cleanSource.includes('sdSquircle'), 'must keep active USE_CUSTOM branch');
  assert.ok(res.uniforms.includes('uTime') && res.samplers.includes('uEnvMap'));
  assert.equal(res.features.hasSdf, true);
  assert.equal(res.features.hasRefraction, true);
  assert.equal(res.features.hasFresnel, true);
  assert.equal(res.features.hasNoise, true);
});

test('upgradeGlsl1FragmentTo300 upgrades GLSL 1.00 fragment shaders cleanly', () => {
  const glsl1 = `precision mediump float;
uniform float uTime;
uniform sampler2D uTex;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(uTex, vUv) * (0.5 + 0.5 * sin(uTime));
}`;
  const up = upgradeGlsl1FragmentTo300(glsl1);
  assert.match(up, /^#version 300 es/);
  assert.match(up, /\bout vec4 fragColor;/);
  assert.match(up, /\bin vec2 vUv;/);
  assert.match(up, /\btexture\(/);
  assert.match(up, /\bfragColor =/);
  assert.ok(!up.includes('gl_FragColor'));
  assert.ok(!up.includes('texture2D'));
});

test('shader-kernels builds & transpiles all archetypes to SkSL, Flutter, Metal, WGSL', () => {
  for (const arch of ARCHETYPES.filter((a) => a !== 'kinetic-dom')) {
    const ir = createDefaultIr({ archetype: arch });
    const glsl = buildArchetypeFragmentShader(arch, ir);
    assert.match(glsl, /^#version 300 es/);
    assert.match(transpileShader(glsl, 'sksl'), /half4 main\(float2 fragCoord\)/);
    assert.match(transpileShader(glsl, 'flutter'), /FlutterFragCoord\(\)/);
    assert.match(transpileShader(glsl, 'metal', { fnName: 'fx' }), /\[\[ stitchable \]\] half4 fx/);
    assert.match(transpileShader(glsl, 'wgsl'), /@fragment/);
  }
});

test('classifyOpticalMaterial & buildIrFromCandidate handle glass, metal, fluid, custom-shader', () => {
  const glass = classifyOpticalMaterial({
    svgFilters: [{ id: 'lg', primitives: [{ tag: 'feDisplacementMap', attrs: { scale: '34' } }] }],
    styles: { backdropFilter: 'url(#lg)' },
  });
  assert.equal(glass.archetype, 'liquid-glass');
  assert.equal(glass.hasSvgDisplacement, true);

  const metal = classifyOpticalMaterial({
    hasWebGL: true,
    shaderSources: ['float fbm(vec2 p){}; vec3 chrome = reflect(-V, N); float iridescence = 0.6; float band = smoothstep(0.1,0.5,R.y);'],
  });
  assert.equal(metal.archetype, 'liquid-metal');
  assert.equal(metal.materialHint, 'liquid-metal-iridescent');

  const ir = buildIrFromCandidate({
    candidate: {
      slug: 'hero-shader',
      suggestedName: 'HeroShader',
      kind: 'optical-shader',
      sectionIndex: 2,
      selector: '#hero-canvas',
      hasWebGL: true,
      rect: { width: 1200, height: 500 },
      styles: { borderRadius: '20px' },
    },
    url: 'https://example.com',
    forensics: {
      shaders: [{ index: 2, kind: 'fragment', cleanFile: 'shaders/shader-02.clean.frag.glsl' }],
      uniformCausality: { uTime: { binding: 'clock', rate: 1 }, uScroll: { binding: 'scroll_reactive', from: 0, to: 1 } },
    },
  });
  const check = validateIr(ir);
  assert.equal(check.valid, true, check.errors.join('; '));
  assert.equal(ir.source.mountMode, 'section-bg');
  assert.equal(ir.geometry.responsive, true);
  assert.equal(ir.kinematics.scrollReactive, true);
  const summary = formatIrSummary(ir);
  assert.ok(summary.split('\n').length <= 60);
});

test('analyzeZoneDiagnostics & buildNextFixes detect contrast & rim bias deltas', () => {
  const w = 48;
  const h = 48;
  const ref = Buffer.alloc(w * h * 4);
  const bld = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = x >= 8 && x < 40 && y >= 8 && y < 40;
      const valRef = inside ? 230 : 12;
      const valBld = inside ? 90 : 12;
      ref[i] = valRef; ref[i + 1] = valRef; ref[i + 2] = valRef; ref[i + 3] = 255;
      bld[i] = valBld; bld[i + 1] = valBld; bld[i + 2] = valBld; bld[i + 3] = 255;
    }
  }
  const diag = analyzeZoneDiagnostics(ref, bld, w, h);
  assert.ok(diag.meanMae > 40, `expected high MAE, got ${diag.meanMae}`);
  assert.ok(diag.contrastDelta < -50, `expected negative contrastDelta, got ${diag.contrastDelta}`);
  const fixes = buildNextFixes(diag);
  assert.ok(fixes.length >= 1, 'must generate actionable nextFixes');
});

console.log(`\nAll ${passed} unit tests passed!`);
