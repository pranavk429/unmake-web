#!/usr/bin/env node
// Anti-Context-Rot Query CLI for unmake-web (by Pranav / @pranavk429).
// Serves compact, targeted <=80-line slices from .wre/ so the agent NEVER dumps megabytes into context.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './lib/common.mjs';
import { normalizeFontFamily, rgbToHex } from './lib/style-utils.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'help';
const wreDir = (() => {
  const idx = args.indexOf('--dir');
  return idx >= 0 ? args[idx + 1] : '.wre';
})();

const HELP = `Usage: node inspect.mjs <command> [args] [--dir .wre]

Anti-Context-Rot Query CLI — pull only the exact slice you need (<80 lines per call).

Commands:
  summary                 Compact project overview, track, sections, and tech flags
  tokens                  Design tokens: palette, typography scale, radii, shadows, CSS vars, fonts
  sections                Section index with desktop/mobile heights, tech flags, responsive summary
  section <N> [viewport]  Pruned layout + typography + surface tree for ONLY section N (1-based)
  component <query>       Filter elements, handlers, and hover/pointer traces matching selector/text
  motion                  Compact motion spec: load, loops, scroll-scrub, hover, pointer, widgets
  shaders                 Captured WebGL/GLSL shaders, uniforms, canvases, and CDP handler paths
  diff [viewport] [--section N]  Symbolic CSS deltas + section-aligned visual mismatch report
`;

if (cmd === 'help' || cmd === '-h' || cmd === '--help') {
  console.log(HELP);
  process.exit(0);
}

const refDir = join(wreDir, 'reference');
const forensicsFile = join(wreDir, 'forensics', 'forensics.json');
const motionFile = join(wreDir, 'motion', 'reference', 'report.json');

if (cmd === 'summary') {
  const manifest = await readJson(join(refDir, 'manifest.json'));
  const bp = await readJson(join(refDir, 'blueprint-desktop.json'));
  console.log(`# unmake-web Summary — ${manifest.finalUrl}`);
  console.log(`Mode: ${manifest.mode} | Track: ${manifest.detectedTrack} | Theme: ${manifest.theme}`);
  console.log(`Page: ${bp.page.scrollWidth}x${bp.page.scrollHeight} | bg=${rgbToHex(bp.page.backgroundColor) || bp.page.backgroundColor} | fonts=${bp.fonts.map((f) => f.family).filter((v, i, a) => a.indexOf(v) === i).join(', ') || 'system'}`);
  console.log(`Tech: canvases=${manifest.techSummary.canvases}, webgl=${manifest.techSummary.hasWebGL}, videos=${manifest.techSummary.videos}, interactive=${manifest.techSummary.interactiveElements}, cssVars=${manifest.techSummary.cssVariables}`);
  console.log('\nSections:');
  for (const s of bp.sections) {
    const flags = [];
    if (s.techFlags.hasWebGL) flags.push('WEBGL');
    else if (s.techFlags.canvasCount) flags.push(`CANVAS(${s.techFlags.canvasCount})`);
    if (s.techFlags.videoCount) flags.push('VIDEO');
    if (s.techFlags.isSticky) flags.push('STICKY');
    console.log(`  [${s.index}] ${s.label.padEnd(36)} y=${Math.round(s.rect.y)}..${Math.round(s.rect.y + s.rect.height)} (${Math.round(s.rect.height)}px) ${flags.join(' ')}`);
  }
  console.log('\nQuery next: inspect.mjs tokens | section <N> | motion | shaders | diff');
  process.exit(0);
}

if (cmd === 'tokens') {
  const tokens = await readJson(join(refDir, 'tokens.json'));
  console.log(`# Design Tokens (page bg: ${tokens.pageBackground})`);
  console.log('\nBackgrounds:', tokens.palette.backgrounds.slice(0, 8).map((c) => `${c.value}(${c.count})`).join(', '));
  console.log('Text colors:', tokens.palette.textColors.slice(0, 8).map((c) => `${c.value}(${c.count})`).join(', '));
  console.log('Borders:', tokens.palette.borders.slice(0, 5).map((c) => c.value).join(' | '));
  console.log('Radii:', tokens.radii.slice(0, 6).map((c) => c.value).join(', '));
  console.log('Gaps:', tokens.gaps.slice(0, 6).map((c) => c.value).join(', '));
  console.log('\nShadows:');
  for (const sh of tokens.shadows.slice(0, 5)) console.log(`  - ${sh.value} (${sh.count}x)`);
  console.log('\nTypography scale:');
  for (const t of tokens.typographyScale.slice(0, 12)) {
    console.log(`  - ${t.role.padEnd(7)} ${t.fontFamily} ${t.fontSize}/${t.lineHeight} w${t.fontWeight} ls=${t.letterSpacing || '0'} ("${t.sample}")`);
  }
  const vars = Object.entries(tokens.cssVariables || {});
  if (vars.length) {
    console.log(`\n:root CSS variables (${vars.length} total, showing first 18):`);
    for (const [k, v] of vars.slice(0, 18)) console.log(`  ${k}: ${v}`);
  }
  process.exit(0);
}

if (cmd === 'sections') {
  const bp = await readJson(join(refDir, 'blueprint-desktop.json'));
  const respPath = join(refDir, 'responsive-diff.json');
  const resp = existsSync(respPath) ? await readJson(respPath) : [];
  console.log('| # | Label | Selector | Desktop (y, h) | Mobile h | Responsive changes |');
  console.log('|---|---|---|---|---|---|');
  for (const s of bp.sections) {
    const r = resp.find((x) => x.sectionIndex === s.index);
    const ch = r?.changes?.slice(0, 3).join('; ') || r?.change || '-';
    console.log(`| ${s.index} | ${s.label} | \`${s.selector}\` | y=${Math.round(s.rect.y)}, h=${Math.round(s.rect.height)} | ${r?.mobileHeight ? Math.round(r.mobileHeight) : '-'} | ${ch} |`);
  }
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
  console.log(`# Section ${sec.index}: ${sec.label} (${vp})`);
  console.log(`Selector: ${sec.selector} | Box: x=${sec.rect.x} y=${sec.rect.y} ${sec.rect.width}x${sec.rect.height}`);
  console.log(`Container: display=${sec.styles.display} padding="${sec.styles.padding || '0'}" bg=${rgbToHex(sec.styles.backgroundColor) || 'transparent'} maxW=${sec.styles.maxWidth || 'none'}`);
  if (sec.styles.backgroundImage) console.log(`BgImage: ${sec.styles.backgroundImage}`);
  console.log('\nElements:');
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
      el.lines > 1 ? `${el.lines}L` : null,
    ].filter(Boolean);
    console.log(`  - ${parts.join(' | ')}${el.text ? ` — "${el.text.slice(0, 52)}"` : ''}`);
  }
  const respPath = join(refDir, 'responsive-diff.json');
  if (existsSync(respPath)) {
    const resp = await readJson(respPath);
    const r = resp.find((x) => x.sectionIndex === n);
    if (r?.changes?.length) console.log(`\nDesktop -> Mobile: ${r.changes.join('; ')}`);
  }
  process.exit(0);
}

if (cmd === 'component') {
  const query = (args[1] || '').toLowerCase();
  if (!query) {
    console.error('error: provide a selector or text query (e.g. inspect.mjs component card)');
    process.exit(1);
  }
  const bp = await readJson(join(refDir, 'blueprint-desktop.json'));
  console.log(`# Component Query: "${query}"`);
  let hits = 0;
  for (const s of bp.sections) {
    for (const el of s.elements) {
      if ((el.selector || '').toLowerCase().includes(query) || (el.text || '').toLowerCase().includes(query)) {
        hits += 1;
        if (hits <= 15) {
          console.log(`  [S${s.index}] ${el.selector} (${el.rect.width}x${el.rect.height}) bg=${rgbToHex(el.styles.backgroundColor) || 'none'} r=${el.styles.borderRadius || '0'} font=${el.styles.fontSize}/${el.styles.lineHeight} "${(el.text || '').slice(0, 40)}"`);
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
      console.log('\nMatching CDP event handler slices:');
      for (const h of matchedHandlers.slice(0, 8)) {
        console.log(`  - ${h.event} on <${h.element.tag}> -> ${wreDir}/forensics/${h.file}`);
      }
    }
  }
  process.exit(0);
}

if (cmd === 'motion') {
  if (!existsSync(motionFile)) {
    console.log('No motion probe found yet. Run probe.mjs first.');
    process.exit(0);
  }
  const m = await readJson(motionFile);
  console.log(`# Motion & Kinematics (${m.finalUrl})`);
  console.log('Counts:', Object.entries(m.counts).map(([k, v]) => `${k}=${v}`).join(', '));
  if (m.onLoad?.length) {
    console.log('\nOn-load animations:');
    for (const a of m.onLoad.slice(0, 8)) console.log(`  - ${a.name} (${a.durationMs}ms, delay ${a.delayMs}ms, ${a.easing}) on ${a.target?.selector}`);
  }
  if (m.scrollScrub?.length) {
    console.log('\nScroll-scrubbed curves:');
    for (const sc of m.scrollScrub.slice(0, 6)) {
      const first = sc.keyframes[0];
      const last = sc.keyframes[sc.keyframes.length - 1];
      console.log(`  - ${sc.selector}: y=${first.scrollY}..${last.scrollY} transform "${first.transform}" -> "${last.transform}"`);
    }
  }
  if (m.pointerSweep?.length) {
    console.log('\nPointer-reactive elements:');
    for (const p of m.pointerSweep) {
      console.log(`  - ${p.selector}: transformVaries=${p.transformVaries}, cssVarsVary=${p.cssVarsVary}, canvasReacts=${p.canvasReacts}`);
    }
  }
  if (m.widgets?.tablists?.length) {
    console.log('\nTab / Switch groups:');
    for (const t of m.widgets.tablists) console.log(`  - [${t.kind}] ${t.tabs.map((x) => x.label).join(' | ')} (works=${t.works})`);
  }
  process.exit(0);
}

if (cmd === 'shaders') {
  if (!existsSync(forensicsFile)) {
    console.log('No forensics report found yet. Run forensics.mjs first.');
    process.exit(0);
  }
  const f = await readJson(forensicsFile);
  console.log(`# White-Box Forensics (${f.url})`);
  console.log(`Libraries: ${f.libraries.join(', ') || 'none'}`);
  console.log(`Canvases: ${f.canvases.length} | Shaders: ${f.shaders.length} | ClearColors: ${f.clearColors.join('; ') || 'none'}`);
  console.log(`Uniforms: ${f.uniforms.slice(0, 20).join(', ') || 'none'}`);
  for (const sh of f.shaders) console.log(`  - [${sh.api}/${sh.kind}] ${wreDir}/forensics/${sh.file} (${sh.lines} lines)`);
  if (f.eventHandlers.length) {
    console.log('\nCDP Event Handler Slices:');
    for (const h of f.eventHandlers.slice(0, 12)) {
      console.log(`  - ${h.event} on <${h.element.tag}${h.element.id ? '#' + h.element.id : ''}> -> ${wreDir}/forensics/${h.file}`);
    }
  }
  if (f.channelPackedTextures.length) {
    console.log('\nChannel-Packed PBR Textures:');
    for (const t of f.channelPackedTextures) {
      console.log(`  - ${t.file} (${t.width}x${t.height}): ${t.channels.map((c) => `${c.channel}[mean=${c.mean},std=${c.std}]`).join(' ')}`);
    }
  }
  process.exit(0);
}

if (cmd === 'diff') {
  const vp = args[1] && !args[1].startsWith('--') ? args[1] : 'desktop';
  const secFlag = args.indexOf('--section');
  const secFilter = secFlag >= 0 ? Number(args[secFlag + 1]) : null;
  const rep = await readJson(join(wreDir, 'compare', vp, 'report.json'));
  console.log(`# Diff (${vp}) — overall ${rep.overallMismatchPercent}% | heightDelta ${rep.heightDeltaPx >= 0 ? '+' : ''}${rep.heightDeltaPx}px | firstDivergingTile=${rep.firstDivergingTile ?? 'none'}`);
  const sections = secFilter ? rep.sectionDiffs.filter((s) => s.sectionIndex === secFilter) : rep.sectionDiffs;
  for (const s of sections) {
    console.log(`\n[Section ${s.sectionIndex}] ${s.label} — aligned=${s.alignedMismatchPercent}% | heightDelta=${s.heightDeltaPx >= 0 ? '+' : ''}${s.heightDeltaPx ?? 0}px`);
    if (s.hotspotElement) console.log(`  hotspot: ${s.hotspotElement.selector} (${s.hotspot.width}x${s.hotspot.height} @ y=${s.hotspot.y})`);
    for (const issue of s.styleIssues || []) {
      if (typeof issue === 'string') console.log(`  • ${issue}`);
      else console.log(`  • ${issue.target}: ${issue.deltas.join('; ')}`);
    }
  }
  process.exit(0);
}

console.error(`unknown command "${cmd}". Run: node inspect.mjs --help`);
process.exit(1);
