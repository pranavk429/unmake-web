#!/usr/bin/env node
// Compact <=80-Line Forensics, Build-Plan & Verification Inspector for unmake-web v4.1 (by Pranav / @pranavk429).
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fail, readJson } from './lib/common.mjs';

const HELP = `Usage: node inspect.mjs <slice> [arg] [--dir <path>]

Prints compact <=80-line slices for bounded-context assembly:
  plan          Ordered section build plan with scroll storyboards
  summary       High-level site overview (sections, fonts, scroll, GPU)
  section <N>   Detailed geometry, assets, and scroll tracks for section N
  scroll        4-sensor scroll choreography, GSAP triggers, and storyboards
  fonts         Harvested .woff2 fonts, families, and phrase line-count targets
  shaders       Multi-pass WebGL/WebGPU shaders and uniform causality
  components    Embedded high-craft UI components & 0ms hover/active diffs
  diff          3-Gate verification verdict, sizing drift, scroll parity, and fixes
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    dir: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const slice = positionals[0].toLowerCase();
const arg = positionals[1];
const lines = [];
const push = (s = '') => {
  if (lines.length < 78) lines.push(String(s));
};

const baseDir = resolve(values.dir || (slice === 'diff' ? '.wre/verify' : '.wre'));

if (slice === 'diff') {
  const rp = join(baseDir, 'report.json');
  if (!existsSync(rp)) fail(`Verify report not found: ${rp}`);
  const r = await readJson(rp);
  const g1 = r.gates.visualAndSizing;
  const g2 = r.gates.scrollChoreography;
  const g3 = r.gates.interactivityAndPerf;
  push(`Verdict: ${r.verdict} | Match: ${g1.avgSectionMatch}% | FPS: ${g3.medianFps}`);
  push(`Gate 1 (Visual/Sizing/Fonts): ${g1.passed ? 'PASS' : 'FAIL'} | overflow=${g1.overflowPx}px | mediaDrift=${g1.mediaSizeMismatches.length} | phraseDrift=${g1.phraseMismatches.length} | errors=${g1.consoleErrors.length}`);
  push(`Gate 2 (Scroll Choreography): ${g2.passed ? 'PASS' : 'FAIL'} (${g2.checks.length} dynamic section(s) audited)`);
  push(`Gate 3 (60fps & GPU): ${g3.passed ? 'PASS' : 'FAIL'} | webglDraws=${g3.webglDraws}`);
  for (const s of (g1.sections || []).slice(0, 10)) {
    push(`  Section #${s.index} (${s.label}): ${s.matchScore}% (oklab=${s.oklabDelta}, edge=${s.edgeAlignment}, IoU=${s.silhouetteIoU})`);
  }
  if (r.nextFixes?.length) {
    push('Top Fixes:');
    for (const f of r.nextFixes) push(`  - ${f}`);
  }
} else if (slice === 'plan') {
  const pp = join(baseDir, 'build-plan.json');
  const sp = join(baseDir, 'site.json');
  const data = existsSync(pp) ? await readJson(pp) : await readJson(sp);
  push(`Build Plan (${data.stack || 'v4'}): ${data.title || data.sourceUrl}`);
  for (const s of data.sections || []) {
    const dyn = s.dynamicScroll ? ` [DYNAMIC SCROLL -> ${s.dynamicScroll.storyboardFile}]` : '';
    push(`  Section ${s.index}: "${s.label}" ${s.rect.width}x${s.rect.height}px (${s.selector})${dyn}`);
  }
} else {
  const site = await readJson(join(baseDir, 'site.json'));
  if (slice === 'summary') {
    const fixed = site.fixedLayers || [];
    const rich = site.assets?.richMedia || [];
    const fpTag = site.references?.desktopFullPage === false ? ' [ultra-tall plate mode]' : '';
    push(`Site v${site.version}: ${site.title} (${site.sourceUrl})`);
    push(`DocHeight: ${site.docHeight}px${fpTag} | Bg: ${site.pageBackground} | Sections: ${site.sections.length} | FixedLayers: ${fixed.length}`);
    push(`Fonts: ${site.typography.usedFamilies.join(', ')} (${site.typography.harvestedFonts.length} .woff2 harvested)`);
    push(`Assets: ${site.assets.svgs.length} self-contained SVG(s), ${site.assets.images.length} image(s), ${rich.length} richMedia`);
    push(`Scroll: driver=${site.scroll.driver} lenis=${site.scroll.hasLenis} gsap=${site.scroll.gsapTriggers.length} dynamic=${site.scroll.dynamicSections.length}`);
    push(`GPU: ${site.gpu.shaders.length} shader(s), ${site.gpu.passes.length} pass(es)`);
  } else if (slice === 'section') {
    const idx = Number(arg) || 1;
    const sec = site.sections.find((s) => s.index === idx);
    if (!sec) fail(`Section ${idx} not found`);
    push(`Section #${sec.index}: ${sec.label} (${sec.selector}) ${sec.rect.width}x${sec.rect.height}px`);
    push(`DOM: ${sec.domFile} | Screenshot: ${sec.screenshotFile}`);
    const dyn = (site.scroll.dynamicSections || []).find((d) => d.sectionIndex === idx);
    if (dyn) {
      push(`Scroll Storyboard: ${dyn.storyboardFile} (scrollY ${dyn.scrollRange.yStart}..${dyn.scrollRange.yEnd})`);
      for (const t of dyn.tracks.slice(0, 8)) push(`  Track ${t.selector}: [${t.channels.join(', ')}]`);
    }
  } else if (slice === 'scroll') {
    const fixed = site.fixedLayers || [];
    const rich = site.assets?.richMedia || [];
    push(`Scroll Driver: ${site.scroll.driver} | Lenis: ${site.scroll.hasLenis} | maxScroll: ${site.scroll.maxScroll}px | FixedLayers: ${fixed.length} | RichMedia: ${rich.length}`);
    for (const f of fixed.slice(0, 6)) {
      push(`  Fixed [${f.tag}] ${f.selector} (${f.rect.width}x${f.rect.height}px z=${f.zIndex}${f.hasCanvas ? ' CANVAS' : ''})`);
    }
    if (rich.length > 0) {
      const counts = rich.reduce((acc, r) => ((acc[r.kind] = (acc[r.kind] || 0) + 1), acc), {});
      push(`  RichMedia kinds: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(', ')}`);
    }
    for (const g of site.scroll.gsapTriggers || []) {
      push(`  GSAP Trigger #${g.triggerId || g.triggerTag}: start=${g.start} end=${g.end} pin=${g.pin} scrub=${g.scrub}`);
    }
    for (const d of site.scroll.dynamicSections || []) {
      push(`  Dynamic Section #${d.sectionIndex} (${d.label}) -> ${d.storyboardFile}`);
      for (const t of d.tracks.slice(0, 5)) push(`    ${t.selector}: [${t.channels.join(', ')}]`);
    }
  } else if (slice === 'fonts') {
    push(`Families: ${site.typography.usedFamilies.join(', ')}`);
    for (const f of site.typography.harvestedFonts || []) push(`  Harvested: ${f.file} (${f.bytes}B)`);
    push('Phrase Line-Count Targets:');
    for (const p of (site.typography.phrases || []).slice(0, 10)) {
      push(`  <${p.tag}> ${p.fontSize}/${p.fontWeight} ${p.lines} line(s) ${p.widthPx}px: "${p.text.slice(0, 50)}"`);
    }
  } else if (slice === 'shaders') {
    push(`GPU Passes: ${site.gpu.passes.length} | Shaders: ${site.gpu.shaders.length}`);
    for (const s of site.gpu.shaders || []) push(`  ${s.file} (${s.kind}, ${s.lines} lines)`);
    for (const [k, v] of Object.entries(site.gpu.uniformCausality || {}).slice(0, 20)) {
      push(`  uniform ${k}: ${v.role} = ${JSON.stringify(v.value)}`);
    }
  } else if (slice === 'components') {
    push(`Embedded Components (${site.embeddedComponents.length}):`);
    for (const c of site.embeddedComponents) push(`  [${c.kind}] ${c.selector} (${c.width}x${c.height}px)`);
    push('0ms Pseudo-State Diffs:');
    for (const st of site.interactiveStates.slice(0, 10)) {
      push(`  ${st.selector}: hover=${JSON.stringify(st.hover)} active=${JSON.stringify(st.active)}`);
    }
  } else {
    fail(`Unknown slice "${slice}"`);
  }
}

console.log(lines.join('\n'));
