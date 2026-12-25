#!/usr/bin/env node
// Anti-Context-Rot Query CLI v2.0 for unmake-web (by Pranav / @pranavk429).
// Serves compact <=80-line slices from .wre/ covering full-site blueprints, tokens,
// Component Architecture Catalog, typed Component IRs, GPU Render-Pass DAG, Uniform Causality,
// de-bloated GLSL/WGSL shaders, SVG filters, motion probes, and dual symbolic + optical zone diffs.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './lib/common.mjs';
import { formatIrSummary } from './lib/ir.mjs';
import { normalizeFontFamily, rgbToHex } from './lib/style-utils.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'help';
const wreDir = (() => {
  const idx = args.indexOf('--dir');
  return idx >= 0 ? args[idx + 1] : '.wre';
})();

const HELP = `Usage: node inspect.mjs <command> [args] [--dir .wre]

Anti-Context-Rot Query CLI v2.0 — pull only the exact slice you need (<=80 lines per call).

Commands:
  summary                 Compact project overview, track, sections, optical components, and tech flags
  tokens                  Design tokens: palette, typography scale, radii, shadows, CSS vars, @keyframes, @property
  sections                Section index with desktop/mobile heights, tech flags, responsive summary
  section <N> [viewport]  Pruned layout + typography + surface tree for ONLY section N (1-based)
  components              Component Architecture Catalog: optical/shader IRs + repeated UI/React components + widgets
  ir [<slug>]             Unified Component IR v2.0 summary (geometry, optics, kinematics, uniforms, autotune)
  component <query>       Filter elements, handlers, and catalog hits matching selector/text
  graph                   GPU Render-Pass DAG, Uniform Causality Table (clock/scroll/pointer), WGSL, static textures
  shaders                 Captured de-bloated GLSL/WGSL shaders, live uniform samples, and CDP handler paths
  svg-filters             Captured SVG <filter> chains (feDisplacementMap, feTurbulence, feColorMatrix)
  motion                  Compact motion spec: load, loops, scroll-scrub, hover, pointer, widgets
  diff [viewport] [--section N]  Symbolic CSS deltas + section-aligned + optical zone diagnostics
`;

if (cmd === 'help' || cmd === '-h' || cmd === '--help') {
  console.log(HELP);
  process.exit(0);
}

const refDir = join(wreDir, 'reference');
const compIrDir = join(wreDir, 'components');
const forensicsFile = join(wreDir, 'forensics', 'forensics.json');
const motionFile = join(wreDir, 'motion', 'reference', 'report.json');

const emitLines = (lines) => {
  const clipped = lines.slice(0, 78);
  if (lines.length > 78) clipped.push(`... (${lines.length - 78} more lines in ${wreDir}/)`);
  console.log(clipped.join('\n'));
};

if (cmd === 'summary') {
  const manifest = await readJson(join(refDir, 'manifest.json'));
  const bp = await readJson(join(refDir, 'blueprint-desktop.json'));
  const out = [
    `# unmake-web v2.0 Summary — ${manifest.finalUrl}`,
    `Mode: ${manifest.mode} | Track: ${manifest.detectedTrack} | Theme: ${manifest.theme}`,
    `Page: ${bp.page.scrollWidth}x${bp.page.scrollHeight} | bg=${rgbToHex(bp.page.backgroundColor) || bp.page.backgroundColor} | fonts=${bp.fonts.map((f) => f.family).filter((v, i, a) => a.indexOf(v) === i).join(', ') || 'system'}`,
    `Tech: canvases=${manifest.techSummary.canvases}, webgl=${manifest.techSummary.hasWebGL}, opticalIRs=${manifest.techSummary.opticalComponents ?? 0}, repeatedUI=${manifest.techSummary.repeatedUiComponents ?? 0}, svgFilters=${manifest.techSummary.svgFilters ?? 0}, keyframes=${manifest.techSummary.cssKeyframes ?? 0}`,
    '\nSections:',
  ];
  for (const s of bp.sections) {
    const flags = [];
    if (s.techFlags.hasWebGL) flags.push('WEBGL');
    else if (s.techFlags.canvasCount) flags.push(`CANVAS(${s.techFlags.canvasCount})`);
    if (s.techFlags.hasOptical && !s.techFlags.hasWebGL) flags.push('OPTICAL');
    if (s.techFlags.videoCount) flags.push('VIDEO');
    if (s.techFlags.isSticky) flags.push('STICKY');
    out.push(`  [${s.index}] ${s.label.padEnd(36)} y=${Math.round(s.rect.y)}..${Math.round(s.rect.y + s.rect.height)} (${Math.round(s.rect.height)}px) ${flags.join(' ')}`);
  }
  out.push('\nQuery next: inspect.mjs tokens | components | ir | graph | shaders | section <N> | motion | diff');
  emitLines(out);
  process.exit(0);
}

if (cmd === 'components') {
  const catPath = join(refDir, 'components.json');
  const irIdxPath = join(compIrDir, 'index.json');
  const catalog = existsSync(catPath) ? await readJson(catPath) : [];
  const irIdx = existsSync(irIdxPath) ? await readJson(irIdxPath) : { components: [] };
  const out = ['# Component Architecture Catalog'];

  if ((irIdx.components || []).length > 0) {
    out.push(`\nOptical / Shader Component IRs (${irIdx.components.length}) — pipeline: autotune.mjs -> emit.mjs:`);
    for (const c of irIdx.components) {
      const fullPath = join(compIrDir, c.irFile);
      const ir = existsSync(fullPath) ? await readJson(fullPath) : null;
      const tuned = ir?.autotune?.ran ? `tuned(${ir.autotune.lossBefore}->${ir.autotune.lossAfter})` : 'untuned';
      out.push(`  - ${c.name} [${c.archetype}] slug=${c.slug} S${c.sectionIndex ?? '?'} mount=${c.mountMode} ${tuned} (${c.selector})`);
    }
  } else {
    out.push('\nOptical / Shader Component IRs: none detected');
  }

  const repeated = catalog.filter((c) => c.kind === 'repeated-ui');
  if (repeated.length > 0) {
    out.push(`\nRepeated UI / React Component Patterns (${repeated.length}) — build reusable props-driven components:`);
    for (const c of repeated.slice(0, 14)) {
      const fw = c.frameworkName ? ` react=${c.frameworkName}` : '';
      out.push(`  - ${c.suggestedName} x${c.count} [S${c.sectionIndex}]${fw} props=(${(c.inferredProps || []).join(', ')}) ${c.selector}`);
    }
  }

  const widgets = catalog.filter((c) => c.kind === 'interactive-widget');
  if (widgets.length > 0) {
    out.push(`\nInteractive Widgets (${widgets.length}):`);
    for (const w of widgets.slice(0, 10)) {
      out.push(`  - ${w.suggestedName} x${w.count || 1} [S${w.sectionIndex}] props=(${(w.inferredProps || []).join(', ')}) ${w.selector}`);
    }
  }
  out.push('\nNext: inspect.mjs ir <slug> | node autotune.mjs | node emit.mjs --all --target react --out ./src/components/unmade');
  emitLines(out);
  process.exit(0);
}

if (cmd === 'ir') {
  const slugArg = args[1] && !args[1].startsWith('--') ? args[1] : null;
  const irIdxPath = join(compIrDir, 'index.json');
  if (slugArg) {
    const file = join(compIrDir, slugArg.endsWith('.json') ? slugArg : `${slugArg}.ir.json`);
    if (!existsSync(file)) {
      console.error(`error: IR not found at ${file}`);
      process.exit(1);
    }
    const ir = await readJson(file);
    emitLines(formatIrSummary(ir).split('\n'));
    process.exit(0);
  }
  if (!existsSync(irIdxPath)) {
    console.log('No Component IRs found yet. Run capture.mjs and/or forensics.mjs first.');
    process.exit(0);
  }
  const idx = await readJson(irIdxPath);
  if (!idx.components?.length) {
    console.log('Component IR index is empty.');
    process.exit(0);
  }
  if (idx.components.length === 1) {
    const ir = await readJson(join(compIrDir, idx.components[0].irFile));
    emitLines(formatIrSummary(ir).split('\n'));
    process.exit(0);
  }
  const out = [`# Component IRs (${idx.components.length}) — pass a slug: inspect.mjs ir <slug>`];
  for (const c of idx.components) {
    const ir = await readJson(join(compIrDir, c.irFile));
    out.push(`\n${formatIrSummary(ir).split('\n').slice(0, 9).join('\n')}`);
  }
  emitLines(out);
  process.exit(0);
}

if (cmd === 'graph') {
  if (!existsSync(forensicsFile)) {
    console.log('No forensics report found yet. Run forensics.mjs first.');
    process.exit(0);
  }
  const f = await readJson(forensicsFile);
  const passes = f.renderGraph?.passes || [];
  const causality = Object.entries(f.uniformCausality || {});
  const out = [
    `# GPU Render-Pass DAG & Uniform Causality (${f.url})`,
    `Passes: ${passes.length} | GLSL: ${f.shaders.length} | WGSL: ${(f.webgpuShaders || []).length} | Static Textures: ${(f.textures || []).length}`,
  ];
  if (passes.length) {
    out.push('\nRender Passes (2-frame capture):');
    for (const p of passes.slice(0, 12)) {
      const texList = (p.textures || []).map((t) => `u${t.unit}:${t.id}`).join(',');
      out.push(`  - #${p.index} ${p.call}(${p.count}) prog=${p.programId} frag=${p.fragmentFile || 'n/a'} -> ${p.target}${texList ? ` [${texList}]` : ''}`);
    }
  }
  if (causality.length) {
    out.push('\nUniform Causality Table:');
    for (const [name, info] of causality.slice(0, 22)) {
      const detail =
        info.binding === 'clock'
          ? `rate=${info.rate}/s`
          : info.value !== undefined
            ? `val=${JSON.stringify(info.value)}`
            : info.from !== undefined
              ? `${JSON.stringify(info.from)}->${JSON.stringify(info.to)}`
              : info.sample !== undefined
                ? `sample=${JSON.stringify(info.sample)}`
                : '';
      out.push(`  - ${name.padEnd(20)} ${info.binding.padEnd(18)} ${detail}`);
    }
  }
  if ((f.textures || []).length) {
    out.push('\nCaptured Small Textures:');
    for (const t of f.textures) out.push(`  - ${t.texId} (${t.width}x${t.height}) -> ${wreDir}/forensics/${t.file}`);
  }
  emitLines(out);
  process.exit(0);
}

if (cmd === 'svg-filters') {
  let filters = [];
  let base = `${wreDir}/forensics`;
  if (existsSync(forensicsFile)) {
    const f = await readJson(forensicsFile);
    filters = f.svgFilters || [];
  }
  if (filters.length === 0 && existsSync(join(refDir, 'blueprint-desktop.json'))) {
    const bp = await readJson(join(refDir, 'blueprint-desktop.json'));
    filters = bp.svgFilters || [];
    base = `${wreDir}/reference`;
  }
  const out = [`# SVG Filter Chains (${filters.length})`];
  for (const flt of filters) {
    out.push(`\nFilter #${flt.id || '(anonymous)'}${flt.file ? ` -> ${base}/${flt.file}` : ''}`);
    for (const p of flt.primitives || []) {
      const attrs = Object.entries(p.attrs || {})
        .slice(0, 8)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ');
      out.push(`  - <${p.tag || p}> ${attrs}`);
    }
  }
  if (filters.length === 0) out.push('None detected in DOM.');
  emitLines(out);
  process.exit(0);
}

if (cmd === 'tokens') {
  const tokens = await readJson(join(refDir, 'tokens.json'));
  const out = [
    `# Design Tokens (page bg: ${tokens.pageBackground})`,
    `\nBackgrounds: ${tokens.palette.backgrounds.slice(0, 8).map((c) => `${c.value}(${c.count})`).join(', ')}`,
    `Text colors: ${tokens.palette.textColors.slice(0, 8).map((c) => `${c.value}(${c.count})`).join(', ')}`,
    `Borders: ${tokens.palette.borders.slice(0, 5).map((c) => c.value).join(' | ')}`,
    `Radii: ${tokens.radii.slice(0, 6).map((c) => c.value).join(', ')}`,
    `Gaps: ${tokens.gaps.slice(0, 6).map((c) => c.value).join(', ')}`,
  ];
  if (tokens.backdropFilters?.length) out.push(`BackdropFilters: ${tokens.backdropFilters.slice(0, 4).join(' | ')}`);
  if (tokens.cssKeyframes?.length) out.push(`@keyframes: ${tokens.cssKeyframes.map((k) => k.name).join(', ')}`);
  if (tokens.cssProperties?.length) out.push(`@property: ${tokens.cssProperties.map((p) => `${p.name}(${p.syntax})`).join(', ')}`);
  out.push('\nShadows:');
  for (const sh of tokens.shadows.slice(0, 5)) out.push(`  - ${sh.value} (${sh.count}x)`);
  out.push('\nTypography scale:');
  for (const t of tokens.typographyScale.slice(0, 12)) {
    out.push(`  - ${t.role.padEnd(7)} ${t.fontFamily} ${t.fontSize}/${t.lineHeight} w${t.fontWeight} ls=${t.letterSpacing || '0'} ("${t.sample}")`);
  }
  const vars = Object.entries(tokens.cssVariables || {});
  if (vars.length) {
    out.push(`\n:root CSS variables (${vars.length} total, showing first 14):`);
    for (const [k, v] of vars.slice(0, 14)) out.push(`  ${k}: ${v}`);
  }
  emitLines(out);
  process.exit(0);
}

if (cmd === 'sections') {
  const bp = await readJson(join(refDir, 'blueprint-desktop.json'));
  const respPath = join(refDir, 'responsive-diff.json');
  const resp = existsSync(respPath) ? await readJson(respPath) : [];
  const out = [
    '| # | Label | Selector | Desktop (y, h) | Mobile h | Responsive changes |',
    '|---|---|---|---|---|---|',
  ];
  for (const s of bp.sections) {
    const r = resp.find((x) => x.sectionIndex === s.index);
    const ch = r?.changes?.slice(0, 3).join('; ') || r?.change || '-';
    out.push(`| ${s.index} | ${s.label} | \`${s.selector}\` | y=${Math.round(s.rect.y)}, h=${Math.round(s.rect.height)} | ${r?.mobileHeight ? Math.round(r.mobileHeight) : '-'} | ${ch} |`);
  }
  emitLines(out);
  process.exit(0);
}

if (cmd === 'section') {
  const n = Number(args[1]);
  const vp = args[2] && !args[2].startsWith('--') ? args[2] : 'desktop';
  const bp = await readJson(join(refDir, `blueprint-${vp}.json`));
  const sec = bp.sections.find((s) => s.index === n);
  if (!sec) {
    console.error(`error: section ${n} not found (1..${bp.sections.length})`);
    process.exit(1);
  }
  const out = [
    `# Section ${sec.index}: ${sec.label} (${vp})`,
    `Selector: ${sec.selector} | Box: x=${sec.rect.x} y=${sec.rect.y} ${sec.rect.width}x${sec.rect.height}`,
    `Container: display=${sec.styles.display} padding="${sec.styles.padding || '0'}" bg=${rgbToHex(sec.styles.backgroundColor) || 'transparent'} maxW=${sec.styles.maxWidth || 'none'}`,
  ];
  if (sec.styles.backgroundImage) out.push(`BgImage: ${sec.styles.backgroundImage}`);
  out.push('\nElements:');
  for (const el of sec.elements.slice(0, 35)) {
    const st = el.styles;
    const parts = [
      `${el.tag}`,
      `${Math.round(el.rect.width)}x${Math.round(el.rect.height)}`,
      st.display === 'grid' ? `grid(${st.gridTemplateColumns})` : st.display === 'flex' ? `flex(${st.flexDirection})` : null,
      st.gap ? `gap=${st.gap}` : null,
      el.text ? `${normalizeFontFamily(st.fontFamily)} ${st.fontSize}/${st.lineHeight} w${st.fontWeight}` : null,
      st.letterSpacing ? `ls=${st.letterSpacing}` : null,
      rgbToHex(st.color) && el.text ? `fg=${rgbToHex(st.color)}` : null,
      rgbToHex(st.backgroundColor) ? `bg=${rgbToHex(st.backgroundColor)}` : null,
      st.borderRadius ? `r=${st.borderRadius}` : null,
      st.boxShadow ? `shadow` : null,
      st.backdropFilter ? `backdrop` : null,
      el.lines > 1 ? `${el.lines}L` : null,
    ].filter(Boolean);
    out.push(`  - ${parts.join(' | ')}${el.text ? ` — "${el.text.slice(0, 52)}"` : ''}`);
  }
  const respPath = join(refDir, 'responsive-diff.json');
  if (existsSync(respPath)) {
    const resp = await readJson(respPath);
    const r = resp.find((x) => x.sectionIndex === n);
    if (r?.changes?.length) out.push(`\nDesktop -> Mobile: ${r.changes.join('; ')}`);
  }
  emitLines(out);
  process.exit(0);
}

if (cmd === 'component') {
  const query = (args[1] || '').toLowerCase();
  if (!query) {
    console.error('error: provide a selector or text query (e.g. inspect.mjs component card)');
    process.exit(1);
  }
  const bp = await readJson(join(refDir, 'blueprint-desktop.json'));
  const out = [`# Component Query: "${query}"`];
  let hits = 0;
  for (const s of bp.sections) {
    for (const el of s.elements) {
      if ((el.selector || '').toLowerCase().includes(query) || (el.text || '').toLowerCase().includes(query)) {
        hits += 1;
        if (hits <= 15) {
          out.push(`  [S${s.index}] ${el.selector} (${el.rect.width}x${el.rect.height}) bg=${rgbToHex(el.styles.backgroundColor) || 'none'} r=${el.styles.borderRadius || '0'} font=${el.styles.fontSize}/${el.styles.lineHeight} "${(el.text || '').slice(0, 40)}"`);
        }
      }
    }
  }
  if (existsSync(forensicsFile)) {
    const f = await readJson(forensicsFile);
    const matchedHandlers = (f.eventHandlers || []).filter(
      (h) => `${h.element?.tag} ${h.element?.id} ${h.element?.cls} ${h.element?.text}`.toLowerCase().includes(query),
    );
    if (matchedHandlers.length) {
      out.push('\nMatching CDP event handler slices:');
      for (const h of matchedHandlers.slice(0, 8)) {
        out.push(`  - ${h.event} on <${h.element.tag}> -> ${wreDir}/forensics/${h.file}`);
      }
    }
  }
  emitLines(out);
  process.exit(0);
}

if (cmd === 'motion') {
  if (!existsSync(motionFile)) {
    console.log('No motion probe found yet. Run probe.mjs first.');
    process.exit(0);
  }
  const m = await readJson(motionFile);
  const out = [
    `# Motion & Kinematics (${m.finalUrl})`,
    `Counts: ${Object.entries(m.counts).map(([k, v]) => `${k}=${v}`).join(', ')}`,
  ];
  if (m.onLoad?.length) {
    out.push('\nOn-load animations:');
    for (const a of m.onLoad.slice(0, 8)) out.push(`  - ${a.name} (${a.durationMs}ms, delay ${a.delayMs}ms, ${a.easing}) on ${a.target?.selector}`);
  }
  if (m.scrollScrub?.length) {
    out.push('\nScroll-scrubbed curves:');
    for (const sc of m.scrollScrub.slice(0, 6)) {
      const first = sc.keyframes[0];
      const last = sc.keyframes[sc.keyframes.length - 1];
      out.push(`  - ${sc.selector}: y=${first.scrollY}..${last.scrollY} transform "${first.transform}" -> "${last.transform}"`);
    }
  }
  if (m.pointerSweep?.length) {
    out.push('\nPointer-reactive elements:');
    for (const p of m.pointerSweep) {
      out.push(`  - ${p.selector}: transformVaries=${p.transformVaries}, cssVarsVary=${p.cssVarsVary}, canvasReacts=${p.canvasReacts}`);
    }
  }
  if (m.widgets?.tablists?.length) {
    out.push('\nTab / Switch groups:');
    for (const t of m.widgets.tablists) out.push(`  - [${t.kind}] ${t.tabs.map((x) => x.label).join(' | ')} (works=${t.works})`);
  }
  emitLines(out);
  process.exit(0);
}

if (cmd === 'shaders') {
  if (!existsSync(forensicsFile)) {
    console.log('No forensics report found yet. Run forensics.mjs first.');
    process.exit(0);
  }
  const f = await readJson(forensicsFile);
  const out = [
    `# White-Box Forensics v2 (${f.url})`,
    `Libraries: ${f.libraries.join(', ') || 'none'}`,
    `Canvases: ${f.canvases.length} | GLSL: ${f.shaders.length} | WGSL: ${(f.webgpuShaders || []).length} | Passes: ${f.renderGraph?.passes?.length || 0} | ClearColors: ${f.clearColors.join('; ') || 'none'}`,
    `Uniforms: ${f.uniforms.slice(0, 20).join(', ') || 'none'}`,
  ];
  const samples = Object.entries(f.uniformSamples || {});
  if (samples.length) {
    out.push('\nSampled Uniform Values:');
    for (const [k, v] of samples.slice(0, 10)) out.push(`  - ${k} = ${JSON.stringify(v)}`);
  }
  if (f.shaders.length) {
    out.push('\nCaptured GLSL Shaders (prefer .clean.glsl):');
    for (const sh of f.shaders) {
      const feats = Object.entries(sh.features || {}).filter(([, v]) => v).map(([k]) => k).join(',');
      out.push(`  - [${sh.api}/${sh.kind}] ${wreDir}/forensics/${sh.cleanFile || sh.file} (${sh.cleanLines || sh.lines}/${sh.lines} lines)${feats ? ` [${feats}]` : ''}`);
    }
  }
  if ((f.webgpuShaders || []).length) {
    out.push('\nCaptured WGSL Shaders:');
    for (const sh of f.webgpuShaders) out.push(`  - [webgpu] ${wreDir}/forensics/${sh.file} (${sh.lines} lines)`);
  }
  if (f.eventHandlers.length) {
    out.push('\nCDP Event Handler Slices:');
    for (const h of f.eventHandlers.slice(0, 10)) {
      out.push(`  - ${h.event} on <${h.element.tag}${h.element.id ? '#' + h.element.id : ''}> -> ${wreDir}/forensics/${h.file}`);
    }
  }
  if (f.channelPackedTextures.length) {
    out.push('\nChannel-Packed PBR Textures:');
    for (const t of f.channelPackedTextures) {
      out.push(`  - ${t.file} (${t.width}x${t.height}): ${t.channels.map((c) => `${c.channel}[mean=${c.mean},std=${c.std}]`).join(' ')}`);
    }
  }
  emitLines(out);
  process.exit(0);
}

if (cmd === 'diff') {
  const vp = args[1] && !args[1].startsWith('--') ? args[1] : 'desktop';
  const secFlag = args.indexOf('--section');
  const secFilter = secFlag >= 0 ? Number(args[secFlag + 1]) : null;
  const rep = await readJson(join(wreDir, 'compare', vp, 'report.json'));
  const out = [
    `# Diff (${vp}) — overall ${rep.overallMismatchPercent}% | heightDelta ${rep.heightDeltaPx >= 0 ? '+' : ''}${rep.heightDeltaPx}px | firstDivergingTile=${rep.firstDivergingTile ?? 'none'}`,
  ];
  const sections = secFilter ? rep.sectionDiffs.filter((s) => s.sectionIndex === secFilter) : rep.sectionDiffs;
  for (const s of sections) {
    out.push(`\n[Section ${s.sectionIndex}] ${s.label} — aligned=${s.alignedMismatchPercent}% | heightDelta=${s.heightDeltaPx >= 0 ? '+' : ''}${s.heightDeltaPx ?? 0}px`);
    if (s.zoneDiagnostics) {
      const z = s.zoneDiagnostics;
      out.push(`  zones: MAE=${z.meanMae} IoU=${z.silhouetteIoU} bg=${z.zones.backgroundMae} interior=${z.zones.interiorMae} bevel=${z.zones.bevelMae} rim=${z.zones.rimMae} contrastDelta=${z.contrastDelta} chromaRim=${z.chromaticFringeDelta}`);
    }
    for (const fix of (s.nextFixes || []).slice(0, 2)) out.push(`  fix: ${fix}`);
    if (s.hotspotElement) out.push(`  hotspot: ${s.hotspotElement.selector} (${s.hotspot.width}x${s.hotspot.height} @ y=${s.hotspot.y})`);
    for (const issue of (s.styleIssues || []).slice(0, 6)) {
      if (typeof issue === 'string') out.push(`  • ${issue}`);
      else out.push(`  • ${issue.target}: ${issue.deltas.join('; ')}`);
    }
  }
  if (sections.length === 0 && rep.componentDiagnostics) {
    const z = rep.componentDiagnostics;
    out.push(`Optical zones: MAE=${z.meanMae} IoU=${z.silhouetteIoU} bg=${z.zones.backgroundMae} interior=${z.zones.interiorMae} bevel=${z.zones.bevelMae} rim=${z.zones.rimMae}`);
    for (const fix of rep.componentNextFixes || []) out.push(`  fix: ${fix}`);
  }
  emitLines(out);
  process.exit(0);
}

console.error(`unknown command "${cmd}". Run: node inspect.mjs --help`);
process.exit(1);
