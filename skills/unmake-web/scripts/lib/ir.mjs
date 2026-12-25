// Unified Component IR v2.0 Schema, Optical Material Classifier, Multi-Component Site Builders
// & Compact Formatter for unmake-web v2.0 (by Pranav / @pranavk429).
import { round, slugify } from './common.mjs';
import { parsePx, rgbToHex } from './style-utils.mjs';

export const IR_ARCHETYPES = [
  'liquid-glass',
  'liquid-metal',
  'fluid-sim',
  'aurora-mesh',
  'holo-card-3d',
  'kinetic-dom',
  'custom-shader',
];

const clamp = (v, lo, hi, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
};

export function pascalCase(raw, fallback = 'UnmadeComponent') {
  const cleaned = String(raw || '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `U${cleaned}` : cleaned;
}

export function hexToRgbNorm(hex, fallback = [0.92, 0.96, 1.0]) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [
    round(((n >> 16) & 255) / 255, 3),
    round(((n >> 8) & 255) / 255, 3),
    round((n & 255) / 255, 3),
  ];
}

export function rgbNormToHex(rgb, fallback = '#ebf5ff') {
  if (!Array.isArray(rgb) || rgb.length < 3) return fallback;
  const toByte = (v) => Math.max(0, Math.min(255, Math.round(Number(v) * 255)));
  return `#${[toByte(rgb[0]), toByte(rgb[1]), toByte(rgb[2])]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function defaultPropsForArchetype(archetype) {
  switch (archetype) {
    case 'liquid-glass':
      return ['refraction', 'dispersion', 'bevelWidth', 'radius', 'tint', 'interactive', 'className', 'children'];
    case 'liquid-metal':
      return ['metalness', 'iridescence', 'speed', 'rippleScale', 'tint', 'interactive', 'className', 'children'];
    case 'fluid-sim':
      return ['speed', 'viscosity', 'curl', 'palette', 'interactive', 'className', 'children'];
    case 'aurora-mesh':
      return ['speed', 'bloom', 'grain', 'palette', 'interactive', 'className', 'children'];
    case 'holo-card-3d':
      return ['tiltDegrees', 'iridescence', 'glitter', 'radius', 'interactive', 'className', 'children'];
    case 'kinetic-dom':
      return ['stiffness', 'damping', 'tiltDegrees', 'magnetStrength', 'className', 'children'];
    default:
      return ['speed', 'tint', 'interactive', 'className', 'children'];
  }
}

export function createDefaultIr(partial = {}) {
  const archetype = IR_ARCHETYPES.includes(partial.archetype) ? partial.archetype : 'liquid-glass';
  const width = Math.round(clamp(partial.geometry?.width, 32, 2400, 320));
  const height = Math.round(clamp(partial.geometry?.height, 32, 2400, 200));
  const minDim = Math.min(width, height);
  const radius = round(clamp(partial.geometry?.radius, 0, minDim / 2, Math.min(24, minDim * 0.16)), 1);

  return {
    version: '2.0',
    slug: slugify(partial.slug || partial.name || archetype, 36),
    name: pascalCase(
      partial.name,
      archetype === 'liquid-metal' ? 'LiquidMetalSurface' : archetype === 'liquid-glass' ? 'LiquidGlassCard' : 'UnmadeComponent',
    ),
    source: {
      kind: 'url',
      ref: String(partial.source?.ref || ''),
      selector: partial.source?.selector || null,
      sectionIndex: partial.source?.sectionIndex ?? null,
      mountMode: partial.source?.mountMode || 'standalone', // 'standalone' | 'section-bg' | 'embedded-card'
      refImage: partial.source?.refImage || null,
    },
    archetype,
    geometry: {
      width,
      height,
      responsive: Boolean(partial.geometry?.responsive),
      radius,
      squircleN: round(clamp(partial.geometry?.squircleN, 2.0, 8.0, 2.0), 2),
      bevelWidth: round(clamp(partial.geometry?.bevelWidth, 2, minDim * 0.45, Math.min(22, minDim * 0.14)), 1),
      aspect: round(width / Math.max(1, height), 3),
      metaball: Boolean(partial.geometry?.metaball),
    },
    optics: {
      refraction: round(clamp(partial.optics?.refraction, 0.0, 0.25, 0.045), 4),
      dispersion: round(clamp(partial.optics?.dispersion, 0.0, 0.6, 0.18), 4),
      bevelExponent: round(clamp(partial.optics?.bevelExponent, 0.5, 4.0, 1.6), 3),
      fresnelPower: round(clamp(partial.optics?.fresnelPower, 1.0, 6.0, 3.0), 3),
      rimIntensity: round(clamp(partial.optics?.rimIntensity, 0.0, 1.5, 0.45), 3),
      tint:
        Array.isArray(partial.optics?.tint) && partial.optics.tint.length >= 3
          ? partial.optics.tint.slice(0, 3).map((v) => round(clamp(v, 0, 1, 0.95), 3))
          : [0.92, 0.96, 1.0],
      metalness: round(clamp(partial.optics?.metalness, 0.0, 1.5, 1.0), 3),
      iridescence: round(clamp(partial.optics?.iridescence, 0.0, 1.2, 0.0), 3),
      rippleScale: round(clamp(partial.optics?.rippleScale, 0.5, 24.0, 4.5), 3),
      speed: round(clamp(partial.optics?.speed, 0.0, 6.0, 1.0), 3),
      darkHorizon: round(clamp(partial.optics?.darkHorizon, 0.0, 1.0, 0.82), 3),
      keyAngle: round(clamp(partial.optics?.keyAngle, -3.14, 3.14, 0.72), 3),
      keySharpness: round(clamp(partial.optics?.keySharpness, 1.0, 24.0, 7.5), 3),
      contrast: round(clamp(partial.optics?.contrast, 0.3, 2.5, 1.0), 3),
      bloom: round(clamp(partial.optics?.bloom, 0.0, 1.5, 0.22), 3),
      grain: round(clamp(partial.optics?.grain, 0.0, 0.2, 0.03), 3),
      glitter: round(clamp(partial.optics?.glitter, 0.0, 1.5, 0.35), 3),
      curl: round(clamp(partial.optics?.curl, 0.1, 4.0, 1.35), 3),
      viscosity: round(clamp(partial.optics?.viscosity, 0.1, 10.0, 3.5), 3),
      palette:
        Array.isArray(partial.optics?.palette) && partial.optics.palette.length >= 2
          ? partial.optics.palette.slice(0, 4)
          : ['#0b1020', '#38bdf8', '#a855f7', '#f472b6'],
      svgDisplacementScale: round(clamp(partial.optics?.svgDisplacementScale, 0, 120, 28), 1),
      renderMode: partial.optics?.renderMode || (archetype === 'kinetic-dom' ? 'dom' : 'webgl2'),
    },
    kinematics: {
      motionType: partial.kinematics?.motionType || 'underdamped',
      stiffness: round(clamp(partial.kinematics?.stiffness, 20, 1800, 260), 2),
      damping: round(clamp(partial.kinematics?.damping, 1, 200, 22), 2),
      mass: round(clamp(partial.kinematics?.mass, 0.1, 10, 1.0), 2),
      bezier:
        Array.isArray(partial.kinematics?.bezier) && partial.kinematics.bezier.length === 4
          ? partial.kinematics.bezier.map((v) => round(clamp(v, -2, 3, 0.25), 3))
          : [0.22, 1.0, 0.36, 1.0],
      durationS: round(clamp(partial.kinematics?.durationS, 0.05, 10.0, 0.45), 3),
      pointerReactive: partial.kinematics?.pointerReactive !== undefined ? Boolean(partial.kinematics.pointerReactive) : true,
      scrollReactive: Boolean(partial.kinematics?.scrollReactive),
      draggable: Boolean(partial.kinematics?.draggable),
      tiltDegrees: round(clamp(partial.kinematics?.tiltDegrees, 0, 35, 8), 1),
      magnetStrength: round(clamp(partial.kinematics?.magnetStrength, 0, 1, 0.25), 2),
    },
    passes:
      Array.isArray(partial.passes) && partial.passes.length > 0
        ? partial.passes
        : [
            {
              id: 'main',
              kind: archetype === 'kinetic-dom' ? 'dom-css' : 'archetype',
              fragmentFile: null,
              vertexFile: null,
              inputs: [],
              output: 'screen',
            },
          ],
    uniforms:
      partial.uniforms && typeof partial.uniforms === 'object'
        ? partial.uniforms
        : {
            uTime: { binding: 'clock', rate: 1.0 },
            uPointer: { binding: 'pointer_spring', stiffness: 240, damping: 22 },
          },
    domSlots: {
      title: String(partial.domSlots?.title || ''),
      subtitle: String(partial.domSlots?.subtitle || ''),
      background: String(partial.domSlots?.background || '#09090b'),
      surfaceBg: String(partial.domSlots?.surfaceBg || 'rgba(255,255,255,0.06)'),
      textColor: String(partial.domSlots?.textColor || '#f8fafc'),
      fontFamily: String(partial.domSlots?.fontFamily || 'Inter, system-ui, -apple-system, sans-serif'),
      border: partial.domSlots?.border || '1px solid rgba(255,255,255,0.12)',
      boxShadow: partial.domSlots?.boxShadow || '0 18px 50px rgba(0,0,0,0.35)',
    },
    props: Array.isArray(partial.props) && partial.props.length > 0 ? partial.props : defaultPropsForArchetype(archetype),
    autotune: {
      ran: Boolean(partial.autotune?.ran),
      lossBefore: partial.autotune?.lossBefore ?? null,
      lossAfter: partial.autotune?.lossAfter ?? null,
      evals: Number(partial.autotune?.evals || 0),
      elapsedMs: Number(partial.autotune?.elapsedMs || 0),
    },
  };
}

export function validateIr(ir) {
  const errors = [];
  if (!ir || typeof ir !== 'object') return { valid: false, errors: ['IR must be an object'] };
  if (ir.version !== '2.0') errors.push(`unsupported version "${ir.version}"`);
  if (!IR_ARCHETYPES.includes(ir.archetype)) errors.push(`invalid archetype "${ir.archetype}"`);
  if (!ir.geometry || !Number.isFinite(ir.geometry.width) || ir.geometry.width < 16) errors.push('invalid geometry.width');
  if (!ir.geometry || !Number.isFinite(ir.geometry.height) || ir.geometry.height < 16) errors.push('invalid geometry.height');
  if (!ir.optics || typeof ir.optics !== 'object') errors.push('missing optics');
  if (!ir.kinematics || typeof ir.kinematics !== 'object') errors.push('missing kinematics');
  if (!Array.isArray(ir.passes) || ir.passes.length === 0) errors.push('passes must be a non-empty array');
  return { valid: errors.length === 0, errors };
}

/** Classifies optical material mechanism from shader source + DOM styles + SVG filters. */
export function classifyOpticalMaterial({
  shaderSources = [],
  svgFilters = [],
  styles = {},
  childStyles = [],
  hasWebGL = false,
  hasWebGPU = false,
  pointerReactive = false,
} = {}) {
  const allShaders = shaderSources.join('\n').toLowerCase();
  const hasDisplacement = svgFilters.some((f) =>
    (f.primitives || []).some((p) => String(p.tag || p).toLowerCase() === 'fedisplacementmap'),
  );
  const displacementScales = svgFilters
    .flatMap((f) => f.primitives || [])
    .filter((p) => String(p.tag || p).toLowerCase() === 'fedisplacementmap')
    .map((p) => Number(p.attrs?.scale))
    .filter((n) => Number.isFinite(n));

  const allStyles = [styles, ...childStyles];
  const hasBackdropFilter = allStyles.some((s) => Boolean(s?.backdropFilter));
  const hasUrlFilter = allStyles.some(
    (s) => /url\(#/i.test(s?.filter || '') || /url\(#/i.test(s?.backdropFilter || ''),
  );
  const has3dPreserve = allStyles.some(
    (s) => s?.transformStyle === 'preserve-3d' || Boolean(s?.perspective),
  );

  const glassScore =
    (/refract|ior|dispersion|chromatic|snell/.test(allShaders) ? 2 : 0) +
    (/fresnel/.test(allShaders) ? 1 : 0) +
    (/smin|sdround|sdf|squircle/.test(allShaders) ? 1 : 0);
  const metalScore =
    (/metal|chrome|silver|iridesc|thin.?film|studio.?band|reflect/.test(allShaders) ? 2 : 0) +
    (/fbm|domain|warp|ripple|height|normal/.test(allShaders) ? 2 : 0) +
    (/smoothstep|stripe|band|env/.test(allShaders) ? 1 : 0);
  const fluidScore = /advect|vortic|curl|divergence|pressure|navier|splat/.test(allShaders) ? 3 : 0;
  const auroraScore = /aurora|mesh.?grad|nebula|volumetric|metaball/.test(allShaders) ? 2 : 0;

  const hasGpu = hasWebGL || hasWebGPU || shaderSources.length > 0;
  let archetype = 'kinetic-dom';
  let materialHint = 'interactive-ui';

  if (hasDisplacement || hasUrlFilter || (hasBackdropFilter && glassScore > 0) || glassScore >= 2) {
    archetype = 'liquid-glass';
    materialHint = 'liquid-glass';
  } else if (hasGpu && metalScore >= 3) {
    archetype = 'liquid-metal';
    materialHint = /iridesc|thin.?film|rainbow|holo/.test(allShaders) ? 'liquid-metal-iridescent' : 'liquid-metal';
  } else if (hasGpu && fluidScore >= 3) {
    archetype = 'fluid-sim';
    materialHint = 'fluid-sim';
  } else if (hasGpu && auroraScore >= 2) {
    archetype = 'aurora-mesh';
    materialHint = 'aurora-mesh';
  } else if (hasGpu) {
    archetype = 'custom-shader';
    materialHint = 'shader-surface';
  } else if (has3dPreserve && pointerReactive) {
    archetype = 'holo-card-3d';
    materialHint = 'holo-card-3d';
  } else if (hasBackdropFilter) {
    archetype = 'liquid-glass';
    materialHint = 'frosted-glass';
  }

  return {
    archetype,
    materialHint,
    hasGpu,
    hasSvgDisplacement: hasDisplacement,
    displacementScales,
    hasBackdropFilter,
    has3dPreserve,
  };
}

/** Builds a Component IR v2.0 from a site component candidate + optional forensics/tokens. */
export function buildIrFromCandidate({
  candidate,
  url = '',
  tokens = null,
  forensics = null,
  shaderSources = [],
  refImage = null,
} = {}) {
  const styles = candidate?.styles || {};
  const rect = candidate?.rect || { width: 320, height: 200 };
  const svgFilters = candidate?.hasSvgFilter
    ? (forensics?.svgFilters || []).length
      ? forensics.svgFilters
      : candidate?.svgFilters || []
    : [];
  const hasWebGL = Boolean(candidate?.hasWebGL);
  const hasWebGPU = Boolean(candidate?.hasCanvas && (forensics?.webgpuShaders || []).length > 0);

  const cls = classifyOpticalMaterial({
    shaderSources,
    svgFilters,
    styles,
    childStyles: candidate?.childStyles || [],
    hasWebGL,
    hasWebGPU,
    pointerReactive: Boolean(candidate?.pointerReactive),
  });

  const archetype = candidate?.archetypeOverride || cls.archetype;
  const parsedRadius = parsePx(String(styles.borderRadius || '').split(' ')[0]);
  const paletteRaw = [
    tokens?.pageBackground,
    ...(tokens?.palette?.backgrounds || []).map((b) => b.value),
    ...(tokens?.palette?.textColors || []).map((c) => c.value),
  ]
    .map((c) => rgbToHex(c))
    .filter((c) => c && /^#[0-9a-f]{6}$/i.test(c));
  const palette = [...new Set(paletteRaw)].slice(0, 4);
  while (palette.length < 4) palette.push(['#09090b', '#3b82f6', '#8b5cf6', '#ec4899'][palette.length]);

  const samples = forensics?.uniformSamples || {};
  const passes = [];
  if (hasWebGL && forensics?.renderGraph?.passes?.length) {
    for (const p of forensics.renderGraph.passes.slice(0, 6)) {
      passes.push({
        id: `pass-${p.index}`,
        kind: p.fragmentFile ? 'captured-glsl' : 'archetype',
        fragmentFile: p.fragmentFile || null,
        vertexFile: p.vertexFile || null,
        inputs: p.textures || [],
        output: p.target || 'screen',
      });
    }
  } else if (cls.hasSvgDisplacement && !hasWebGL) {
    passes.push({ id: 'svg-refract', kind: 'svg-displacement', fragmentFile: null, vertexFile: null, inputs: [], output: 'screen' });
  } else if (hasWebGL && forensics?.shaders?.some((s) => s.kind === 'fragment')) {
    const frag = forensics.shaders.find((s) => s.kind === 'fragment');
    const vert = forensics.shaders.find((s) => s.kind === 'vertex');
    passes.push({
      id: 'main',
      kind: archetype === 'custom-shader' ? 'captured-glsl' : 'archetype',
      fragmentFile: frag?.cleanFile ? `../forensics/${frag.cleanFile}` : frag?.file ? `../forensics/${frag.file}` : null,
      vertexFile: vert?.cleanFile ? `../forensics/${vert.cleanFile}` : vert?.file ? `../forensics/${vert.file}` : null,
      inputs: [],
      output: 'screen',
    });
  } else {
    passes.push({
      id: 'main',
      kind: archetype === 'kinetic-dom' ? 'dom-css' : 'archetype',
      fragmentFile: null,
      vertexFile: null,
      inputs: [],
      output: 'screen',
    });
  }

  const uniforms = {};
  const causality = hasWebGL ? forensics?.uniformCausality || {} : {};
  for (const [k, v] of Object.entries(causality)) uniforms[k] = v;
  const scrollReactive =
    Boolean(candidate?.scrollReactive) ||
    Object.values(uniforms).some((u) => u?.binding === 'scroll_reactive');
  if (Object.keys(uniforms).length === 0) {
    uniforms.uTime = { binding: 'clock', rate: 1.0 };
    if (candidate?.pointerReactive) uniforms.uPointer = { binding: 'pointer_spring', stiffness: 240, damping: 22 };
  }

  const mountMode =
    candidate?.mountMode ||
    (rect.width >= 720 ? 'section-bg' : candidate?.sectionIndex ? 'embedded-card' : 'standalone');

  return createDefaultIr({
    slug: candidate?.slug || slugify(candidate?.suggestedName || candidate?.selector || archetype, 36),
    name: pascalCase(candidate?.suggestedName || candidate?.selector || archetype),
    source: {
      kind: 'url',
      ref: url,
      selector: candidate?.selector || null,
      sectionIndex: candidate?.sectionIndex ?? null,
      mountMode,
      refImage: refImage || candidate?.refImage || null,
    },
    archetype,
    geometry: {
      width: Math.round(rect.width || 320),
      height: Math.round(rect.height || 200),
      responsive: mountMode === 'section-bg',
      radius: parsedRadius ?? Math.min(20, Math.min(rect.width || 320, rect.height || 200) * 0.12),
      squircleN: 2.0,
      bevelWidth: Math.min(24, Math.min(rect.width || 320, rect.height || 200) * 0.14),
    },
    optics: {
      renderMode: cls.hasSvgDisplacement && !hasWebGL ? 'svg-displacement' : archetype === 'kinetic-dom' ? 'dom' : 'webgl2',
      refraction: typeof samples.uRefraction === 'number' ? samples.uRefraction : 0.045,
      dispersion: typeof samples.uDispersion === 'number' ? samples.uDispersion : 0.18,
      iridescence: typeof samples.uIridescence === 'number' ? samples.uIridescence : cls.materialHint === 'liquid-metal-iridescent' ? 0.5 : 0.0,
      speed: typeof samples.uSpeed === 'number' ? samples.uSpeed : 1.0,
      rippleScale: typeof samples.uRippleScale === 'number' ? samples.uRippleScale : 4.5,
      svgDisplacementScale: cls.displacementScales[0] ?? 28,
      palette,
    },
    kinematics: {
      pointerReactive: Boolean(candidate?.pointerReactive || Object.values(uniforms).some((u) => String(u?.binding).startsWith('pointer'))),
      scrollReactive,
      draggable: Boolean(candidate?.draggable),
      tiltDegrees: cls.has3dPreserve ? 10 : 6,
    },
    passes,
    uniforms,
    domSlots: {
      title: candidate?.title || '',
      subtitle: candidate?.subtitle || '',
      background: tokens?.pageBackground || '#09090b',
      surfaceBg: rgbToHex(styles.backgroundColor) || 'rgba(255,255,255,0.06)',
      textColor: rgbToHex(styles.color) || tokens?.palette?.textColors?.[0]?.value || '#f8fafc',
      fontFamily: tokens?.typographyScale?.[0]?.fontFamily || 'Inter, system-ui, sans-serif',
      border: styles.borderTopWidth ? `${styles.borderTopWidth} ${styles.borderTopStyle || 'solid'} ${styles.borderTopColor || 'rgba(255,255,255,0.12)'}` : '1px solid rgba(255,255,255,0.12)',
      boxShadow: styles.boxShadow || '0 18px 50px rgba(0,0,0,0.35)',
    },
    props: candidate?.inferredProps?.length ? [...new Set([...candidate.inferredProps, ...defaultPropsForArchetype(archetype)])] : undefined,
  });
}

export function formatIrSummary(ir) {
  const g = ir.geometry || {};
  const o = ir.optics || {};
  const k = ir.kinematics || {};
  const lines = [
    `# Component IR v${ir.version} — ${ir.name} (${ir.archetype})`,
    `Slug: ${ir.slug} | Mount: ${ir.source?.mountMode || 'standalone'} | Section: ${ir.source?.sectionIndex ?? 'isolated'} | Selector: ${ir.source?.selector || 'n/a'}`,
    `Geometry: ${g.width}x${g.height}px${g.responsive ? ' (responsive 100%)' : ''} | radius=${g.radius}px | squircleN=${g.squircleN} | bevel=${g.bevelWidth}px`,
    `RenderMode: ${o.renderMode || 'webgl2'} | Passes: ${(ir.passes || []).map((p) => `${p.id}[${p.kind}]->${p.output}`).join(' -> ')}`,
    `Optics: refract=${o.refraction} disp=${o.dispersion} fresnel=${o.fresnelPower} rim=${o.rimIntensity} metal=${o.metalness} irid=${o.iridescence} ripple=${o.rippleScale} speed=${o.speed}`,
    `  palette=${(o.palette || []).join(', ')} | tint=${rgbNormToHex(o.tint)} | svgScale=${o.svgDisplacementScale}`,
    `Kinematics: stiffness=${k.stiffness} damping=${k.damping} pointer=${k.pointerReactive} scroll=${k.scrollReactive} drag=${k.draggable} tiltDeg=${k.tiltDegrees}`,
  ];
  const uEntries = Object.entries(ir.uniforms || {});
  if (uEntries.length) {
    lines.push(`Uniforms (${uEntries.length}):`);
    for (const [name, u] of uEntries.slice(0, 10)) {
      lines.push(
        `  - ${name}: ${u.binding}${u.rate !== undefined ? ` rate=${u.rate}` : ''}${u.value !== undefined ? ` val=${JSON.stringify(u.value)}` : ''}`,
      );
    }
  }
  if (ir.source?.refImage) lines.push(`RefCrop: ${ir.source.refImage}`);
  if (ir.autotune?.ran) {
    lines.push(`Autotune: loss ${ir.autotune.lossBefore} -> ${ir.autotune.lossAfter} (${ir.autotune.evals} evals in ${ir.autotune.elapsedMs}ms)`);
  } else {
    lines.push(`Autotune: pending (run: node autotune.mjs --ir .wre/components/${ir.slug}.ir.json)`);
  }
  lines.push(`Props: ${(ir.props || []).join(', ')}`);
  return lines.slice(0, 58).join('\n');
}
