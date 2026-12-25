// Design-IR token extraction, CSS @keyframes/@property, SVG filters,
// Component Architecture Catalog, and responsive/build diff helpers for unmake-web v2.0.

export function rgbToHex(color) {
  if (!color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)') return null;
  const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(color.trim());
  if (!match) return color.trim();
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const a = match[4] === undefined ? 1 : Number(match[4]);
  if (a === 0) return null;
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return a < 0.995 ? `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(2))})` : hex;
}

export function parsePx(value) {
  if (typeof value === 'number') return value;
  const match = /^(-?[\d.]+)px$/.exec(String(value || '').trim());
  return match ? Number(match[1]) : null;
}

export function normalizeFontFamily(family) {
  if (!family) return '';
  return family
    .split(',')[0]
    .replace(/['"]/g, '')
    .trim();
}

export function extractTokensFromBlueprint(blueprint) {
  const bgCounts = new Map();
  const textCounts = new Map();
  const borderCounts = new Map();
  const shadowCounts = new Map();
  const radiusCounts = new Map();
  const typeStyles = new Map();
  const gapCounts = new Map();
  const filters = new Set();
  const backdropFilters = new Set();

  const bump = (map, value) => {
    if (!value || value === 'none' || value === '0px' || value === 'normal') return;
    map.set(value, (map.get(value) || 0) + 1);
  };

  for (const section of blueprint.sections ?? []) {
    const s = section.styles ?? {};
    bump(bgCounts, rgbToHex(s.backgroundColor));
    if (s.filter) filters.add(s.filter);
    if (s.backdropFilter) backdropFilters.add(s.backdropFilter);
    for (const el of section.elements ?? []) {
      const st = el.styles ?? {};
      bump(bgCounts, rgbToHex(st.backgroundColor));
      bump(textCounts, rgbToHex(st.color));
      if (st.borderTopWidth && st.borderTopWidth !== '0px') {
        bump(borderCounts, `${st.borderTopWidth} ${st.borderTopStyle} ${rgbToHex(st.borderTopColor) || st.borderTopColor}`);
      }
      bump(shadowCounts, st.boxShadow);
      bump(radiusCounts, st.borderRadius);
      bump(gapCounts, st.gap);
      if (st.filter) filters.add(st.filter);
      if (st.backdropFilter) backdropFilters.add(st.backdropFilter);
      if (el.text && st.fontSize) {
        const key = `${el.role || el.tag}|${normalizeFontFamily(st.fontFamily)}|${st.fontSize}|${st.fontWeight}|${st.lineHeight}|${st.letterSpacing}`;
        const existing = typeStyles.get(key) ?? {
          role: el.role || el.tag,
          fontFamily: normalizeFontFamily(st.fontFamily),
          fontSize: st.fontSize,
          fontWeight: st.fontWeight,
          lineHeight: st.lineHeight,
          letterSpacing: st.letterSpacing,
          count: 0,
          sample: el.text.slice(0, 48),
        };
        existing.count += 1;
        typeStyles.set(key, existing);
      }
    }
  }

  const top = (map, limit = 12) =>
    [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([value, count]) => ({ value, count }));

  return {
    pageBackground: rgbToHex(blueprint.page?.backgroundColor) || blueprint.page?.backgroundColor,
    cssVariables: blueprint.cssVariables ?? {},
    cssKeyframes: blueprint.cssKeyframes ?? [],
    cssProperties: blueprint.cssProperties ?? [],
    fontsLoaded: blueprint.fonts ?? [],
    palette: {
      backgrounds: top(bgCounts, 12),
      textColors: top(textCounts, 12),
      borders: top(borderCounts, 8),
    },
    typographyScale: [...typeStyles.values()]
      .sort((a, b) => (parsePx(b.fontSize) || 0) - (parsePx(a.fontSize) || 0))
      .slice(0, 18),
    radii: top(radiusCounts, 8),
    shadows: top(shadowCounts, 8),
    gaps: top(gapCounts, 10),
    filters: [...filters].slice(0, 10),
    backdropFilters: [...backdropFilters].slice(0, 10),
  };
}

/** Computes responsive transformations between desktop and mobile blueprints. */
export function computeResponsiveDiff(desktopBp, mobileBp) {
  if (!desktopBp || !mobileBp) return [];
  const diffs = [];
  const maxLen = Math.max(desktopBp.sections.length, mobileBp.sections.length);
  for (let i = 0; i < maxLen; i += 1) {
    const d = desktopBp.sections[i];
    const m = mobileBp.sections[i];
    if (!d || !m) {
      diffs.push({
        sectionIndex: i + 1,
        label: (d || m).label,
        change: !m ? 'hidden-on-mobile' : 'mobile-only',
      });
      continue;
    }
    const changes = [];
    const checkProp = (prop, dv, mv) => {
      if (dv && mv && dv !== mv) changes.push(`${prop}: ${dv} -> ${mv}`);
    };
    checkProp('padding', d.styles.padding, m.styles.padding);
    checkProp('display', d.styles.display, m.styles.display);
    checkProp('flexDirection', d.styles.flexDirection, m.styles.flexDirection);
    checkProp('gridTemplateColumns', d.styles.gridTemplateColumns, m.styles.gridTemplateColumns);

    const dHeading = d.elements.find((e) => /^h[1-3]$/.test(e.tag));
    const mHeading = m.elements.find((e) => /^h[1-3]$/.test(e.tag));
    if (dHeading && mHeading) {
      checkProp(`${dHeading.tag}.fontSize`, dHeading.styles.fontSize, mHeading.styles.fontSize);
      checkProp(`${dHeading.tag}.lineHeight`, dHeading.styles.lineHeight, mHeading.styles.lineHeight);
    }

    const dGrid = d.elements.find((e) => e.styles.display === 'grid' && e.styles.gridTemplateColumns !== 'none');
    const mGrid = m.elements.find((e) => e.styles.display === 'grid' && e.styles.gridTemplateColumns !== 'none');
    if (dGrid && mGrid) {
      const dCols = dGrid.styles.gridTemplateColumns.split(/\s+/).length;
      const mCols = mGrid.styles.gridTemplateColumns.split(/\s+/).length;
      if (dCols !== mCols) changes.push(`grid columns: ${dCols} -> ${mCols}`);
      checkProp('grid.gap', dGrid.styles.gap, mGrid.styles.gap);
    }

    diffs.push({
      sectionIndex: i + 1,
      label: d.label,
      desktopHeight: d.rect.height,
      mobileHeight: m.rect.height,
      changes,
    });
  }
  return diffs;
}

/**
 * Shared browser-side Blueprint + Component Architecture Catalog Extractor (serialized into page.evaluate).
 * Extracts pruned sections, exact computed geometry, typography, optical filters, CSS vars/@keyframes/@property,
 * SVG <filter> chains, tech flags, and a Component Architecture Catalog (repeating UI + optical/shader + widgets).
 */
export function browserExtractBlueprint({ selector = null, maxSections = 30, maxElementsPerSection = 60 } = {}) {
  const round1 = (v) => Math.round(v * 10) / 10;
  const isVisible = (el) => {
    if (!(el instanceof Element)) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.02) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2;
  };

  const toPascal = (raw, fallback = 'UiComponent') => {
    const cleaned = String(raw || '')
      .replace(/[^A-Za-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((w) => w && !/^(div|span|section|article|js|is|has|u|c|p|m|px|py|mt|mb|flex|grid|w|h)$/i.test(w))
      .slice(0, 3)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join('');
    if (!cleaned) return fallback;
    return /^[0-9]/.test(cleaned) ? `C${cleaned}` : cleaned;
  };

  const toSlug = (raw, fallback = 'component') =>
    String(raw || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || fallback;

  const detectFrameworkName = (el) => {
    try {
      const keys = Object.keys(el);
      const fiberKey = keys.find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      if (fiberKey) {
        let cur = el[fiberKey];
        for (let i = 0; i < 6 && cur; i += 1, cur = cur.return) {
          const t = cur.type;
          const name = typeof t === 'function' ? t.displayName || t.name : t?.displayName || t?.render?.name;
          if (name && /^[A-Z][A-Za-z0-9_]{2,}$/.test(name) && !/^(Provider|Consumer|Context|Fragment|Suspense|Router|Layout)$/.test(name)) {
            return name;
          }
        }
      }
      const vue = el.__vueParentComponent;
      const vName = vue?.type?.name || vue?.type?.__name;
      if (vName && /^[A-Z][A-Za-z0-9_]{2,}$/.test(vName)) return vName;
    } catch {}
    return null;
  };

  const selectorOf = (el) => {
    if (!(el instanceof Element)) return '';
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && parts.length < 4; node = node.parentElement) {
      if (node.id && /^[A-Za-z][\w-]*$/.test(node.id)) {
        parts.unshift(`#${node.id}`);
        break;
      }
      const tag = node.tagName.toLowerCase();
      const cls =
        typeof node.className === 'string'
          ? node.className
              .trim()
              .split(/\s+/)
              .filter((c) => c && !/^(hover:|focus:|md:|lg:|sm:|xl:|css-|sc-)/.test(c))
              .slice(0, 2)
              .map((c) => `.${c.replace(/[^A-Za-z0-9_-]/g, '')}`)
              .join('')
          : '';
      const parent = node.parentElement;
      if (!parent) {
        parts.unshift(tag + cls);
        break;
      }
      const twins = [...parent.children].filter((c) => c.tagName === node.tagName);
      const nth = twins.length > 1 ? `:nth-of-type(${twins.indexOf(node) + 1})` : '';
      parts.unshift(`${tag}${cls || nth}`);
    }
    return parts.join(' > ');
  };

  const pickStyles = (el) => {
    const s = getComputedStyle(el);
    const bgImg = s.backgroundImage && s.backgroundImage !== 'none' ? s.backgroundImage.slice(0, 220) : 'none';
    const bf = s.backdropFilter || s.webkitBackdropFilter;
    return {
      display: s.display,
      position: s.position,
      zIndex: s.zIndex,
      flexDirection: s.display.includes('flex') ? s.flexDirection : undefined,
      justifyContent: s.display.includes('flex') || s.display.includes('grid') ? s.justifyContent : undefined,
      alignItems: s.display.includes('flex') || s.display.includes('grid') ? s.alignItems : undefined,
      gridTemplateColumns: s.display.includes('grid') ? s.gridTemplateColumns : undefined,
      gap: s.gap !== 'normal' && s.gap !== '0px' ? s.gap : undefined,
      padding: s.padding !== '0px' ? s.padding : undefined,
      margin: s.margin !== '0px' ? s.margin : undefined,
      maxWidth: s.maxWidth !== 'none' ? s.maxWidth : undefined,
      color: s.color,
      backgroundColor: s.backgroundColor,
      backgroundImage: bgImg !== 'none' ? bgImg : undefined,
      borderTopWidth: s.borderTopWidth !== '0px' ? s.borderTopWidth : undefined,
      borderTopStyle: s.borderTopWidth !== '0px' ? s.borderTopStyle : undefined,
      borderTopColor: s.borderTopWidth !== '0px' ? s.borderTopColor : undefined,
      borderRadius: s.borderRadius !== '0px' ? s.borderRadius : undefined,
      boxShadow: s.boxShadow !== 'none' ? s.boxShadow : undefined,
      filter: s.filter && s.filter !== 'none' ? s.filter : undefined,
      backdropFilter: bf && bf !== 'none' ? bf : undefined,
      clipPath: s.clipPath && s.clipPath !== 'none' ? s.clipPath : undefined,
      mixBlendMode: s.mixBlendMode !== 'normal' ? s.mixBlendMode : undefined,
      transformStyle: s.transformStyle && s.transformStyle !== 'flat' ? s.transformStyle : undefined,
      perspective: s.perspective && s.perspective !== 'none' ? s.perspective : undefined,
      opacity: s.opacity !== '1' ? s.opacity : undefined,
      fontFamily: s.fontFamily,
      fontSize: s.fontSize,
      fontWeight: s.fontWeight,
      lineHeight: s.lineHeight,
      letterSpacing: s.letterSpacing !== 'normal' ? s.letterSpacing : undefined,
      textTransform: s.textTransform !== 'none' ? s.textTransform : undefined,
      textAlign: s.textAlign,
      overflow: s.overflow !== 'visible' ? s.overflow : undefined,
      transform: s.transform !== 'none' ? s.transform : undefined,
      transition: s.transitionDuration && s.transitionDuration !== '0s' ? `${s.transitionProperty} ${s.transitionDuration} ${s.transitionTimingFunction}` : undefined,
      animation: s.animationName && s.animationName !== 'none' ? `${s.animationName} ${s.animationDuration} ${s.animationTimingFunction}` : undefined,
    };
  };

  const countLines = (el) => {
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
      if (rects.length <= 1) return rects.length;
      const tops = [];
      for (const r of rects) {
        if (!tops.some((t) => Math.abs(t - r.top) < 4)) tops.push(r.top);
      }
      return tops.length;
    } catch {
      return 1;
    }
  };

  const directText = (el) => {
    let text = '';
    for (const node of el.childNodes) {
      if (node.nodeType === 3) text += node.textContent;
    }
    return text.replace(/\s+/g, ' ').trim();
  };

  const fullText = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();

  // Extract :root CSS variables, @keyframes, and Houdini @property rules.
  const cssVariables = {};
  const cssKeyframes = [];
  const cssProperties = [];
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules || []) {
        if (rule.type === CSSRule.KEYFRAMES_RULE) {
          if (cssKeyframes.length < 24) {
            cssKeyframes.push({
              name: rule.name,
              stops: [...rule.cssRules].slice(0, 8).map((kf) => ({
                keyText: kf.keyText,
                cssText: kf.style.cssText.slice(0, 240),
              })),
            });
          }
          continue;
        }
        if (typeof CSSPropertyRule !== 'undefined' && rule instanceof CSSPropertyRule) {
          if (cssProperties.length < 24) {
            cssProperties.push({
              name: rule.name,
              syntax: rule.syntax,
              initialValue: rule.initialValue,
              inherits: rule.inherits,
            });
          }
          continue;
        }
        if (rule.selectorText === ':root' || rule.selectorText === 'html') {
          for (const prop of rule.style) {
            if (prop.startsWith('--')) {
              cssVariables[prop] = rule.style.getPropertyValue(prop).trim();
            }
          }
        }
      }
    } catch {
      // Cross-origin stylesheets skipped; computed styles still capture final values.
    }
  }

  // Extract all SVG <filter> chains in the document.
  const svgFilters = [...document.querySelectorAll('filter')].map((f) => {
    const primitives = [...f.children].map((child) => {
      const attrs = {};
      for (const a of [...child.attributes]) {
        attrs[a.name] = a.value.length > 160 ? `${a.value.slice(0, 140)}...(${a.value.length} chars)` : a.value;
      }
      return { tag: child.tagName, attrs };
    });
    return {
      id: f.id || null,
      x: f.getAttribute('x'),
      y: f.getAttribute('y'),
      width: f.getAttribute('width'),
      height: f.getAttribute('height'),
      colorInterpolationFilters: f.getAttribute('color-interpolation-filters'),
      primitives,
      outerHTML: f.outerHTML.slice(0, 12000),
    };
  });

  // Pick top-level sections or isolated target selector.
  let sectionNodes = [];
  if (selector) {
    const target = document.querySelector(selector);
    if (target) sectionNodes = [target];
  } else {
    const main = document.querySelector('main') || document.body;
    const topCandidates = [];
    const header = document.querySelector('body > header, #__next header, #root header, header');
    if (header && isVisible(header) && !main.contains(header)) topCandidates.push(header);

    const childrenOf = (container) =>
      [...container.children].filter((el) => {
        if (!isVisible(el)) return false;
        const tag = el.tagName.toLowerCase();
        if (['script', 'style', 'noscript', 'template', 'link', 'meta'].includes(tag)) return false;
        const r = el.getBoundingClientRect();
        return r.height >= 24 && r.width >= 100;
      });

    let root = main;
    for (let depth = 0; depth < 4; depth += 1) {
      const kids = childrenOf(root);
      if (kids.length === 1 && !['SECTION', 'ARTICLE', 'HEADER', 'FOOTER'].includes(kids[0].tagName)) {
        root = kids[0];
      } else break;
    }
    topCandidates.push(...childrenOf(root));

    const footer = document.querySelector('body > footer, footer');
    if (footer && isVisible(footer) && !topCandidates.some((n) => n === footer || n.contains(footer))) {
      topCandidates.push(footer);
    }

    const seen = new Set();
    sectionNodes = topCandidates
      .filter((el) => {
        if (seen.has(el)) return false;
        seen.add(el);
        return true;
      })
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .slice(0, maxSections);
  }

  const SIGNIFICANT =
    'h1, h2, h3, h4, p, a, button, [role="button"], [role="tab"], [role="tablist"], nav, ul, ol, img, svg, video, canvas, iframe, input, form, article, details, [class*="card" i], [class*="grid" i], [class*="badge" i]';

  const componentCatalog = [];
  const seenCompSlugs = new Set();
  const allocSlug = (base) => {
    let s = toSlug(base);
    if (!seenCompSlugs.has(s)) {
      seenCompSlugs.add(s);
      return s;
    }
    let idx = 2;
    while (seenCompSlugs.has(`${s}-${idx}`)) idx += 1;
    seenCompSlugs.add(`${s}-${idx}`);
    return `${s}-${idx}`;
  };

  const inferPropsFromEl = (el) => {
    const props = [];
    if (el.querySelector('h1, h2, h3, h4, strong')) props.push('title');
    if (el.querySelector('p')) props.push('description');
    if (el.querySelector('img')) props.push('image');
    if (el.querySelector('svg')) props.push('icon');
    if (el.querySelector('a[href]')) props.push('href');
    if (el.querySelector('button')) props.push('actionLabel');
    if (el.tagName === 'BUTTON' || el.tagName === 'A') props.push('label');
    if (props.length === 0) props.push('children');
    return props;
  };

  const sections = sectionNodes.map((sec, idx) => {
    const sectionIndex = idx + 1;
    const box = sec.getBoundingClientRect();
    const heading = sec.querySelector('h1, h2, h3');
    const tag = sec.tagName.toLowerCase();
    const label =
      sec.getAttribute('aria-label') ||
      (heading ? fullText(heading).slice(0, 48) : '') ||
      (tag === 'header' || tag === 'nav' ? 'Header / Navigation' : tag === 'footer' ? 'Footer' : `Section ${sectionIndex}`);

    const rawEls = [...sec.querySelectorAll(SIGNIFICANT)].filter((el) => {
      if (!isVisible(el)) return false;
      if (el.tagName === 'SVG' && el.closest('button, a')) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6) return false;
      return true;
    });

    const elements = rawEls.slice(0, maxElementsPerSection).map((el) => {
      const r = el.getBoundingClientRect();
      const t = el.tagName.toLowerCase();
      const txt =
        ['h1', 'h2', 'h3', 'h4', 'p', 'a', 'button', 'summary'].includes(t) || el.getAttribute('role') === 'tab'
          ? fullText(el).slice(0, 120)
          : directText(el).slice(0, 100);
      return {
        tag: t,
        role: el.getAttribute('role') || undefined,
        selector: selectorOf(el),
        text: txt || undefined,
        lines: txt && ['h1', 'h2', 'h3', 'h4', 'p'].includes(t) ? countLines(el) : undefined,
        href: t === 'a' ? el.getAttribute('href') || undefined : undefined,
        src: t === 'img' ? el.currentSrc || el.getAttribute('src') || undefined : undefined,
        naturalSize: t === 'img' ? { w: el.naturalWidth, h: el.naturalHeight } : undefined,
        rect: {
          x: round1(r.left + window.scrollX),
          y: round1(r.top + window.scrollY),
          width: round1(r.width),
          height: round1(r.height),
        },
        styles: pickStyles(el),
      };
    });

    const canvases = [...sec.querySelectorAll('canvas')].filter(isVisible);
    const hasWebGL = canvases.some((c) => {
      try {
        return !!(c.getContext('webgl2') || c.getContext('webgl'));
      } catch {
        return false;
      }
    });

    // 1. Discover optical / shader / 3D / SVG-displacement components inside this section
    const opticalEls = [];
    const seenOptical = new Set();
    const pushOptical = (el, reason) => {
      if (!el || !isVisible(el) || seenOptical.has(el)) return;
      seenOptical.add(el);
      const r = el.getBoundingClientRect();
      if (r.width < 32 || r.height < 32) return;
      const st = pickStyles(el);
      const fwName = detectFrameworkName(el);
      const baseName = fwName || el.id || (typeof el.className === 'string' ? el.className.split(/\s+/)[0] : '') || `${label} ${reason}`;
      const isCanvas = el.tagName === 'CANVAS';
      let elWebGL = false;
      if (isCanvas) {
        try {
          elWebGL = !!(el.getContext('webgl2') || el.getContext('webgl'));
        } catch {}
      }
      const hasUrlFilter = /url\(#/i.test(st.filter || '') || /url\(#/i.test(st.backdropFilter || '');
      const hasBackdrop = Boolean(st.backdropFilter);
      const has3d = st.transformStyle === 'preserve-3d' || Boolean(st.perspective);
      const hEl = el.querySelector?.('h1, h2, h3, h4');
      const pEl = el.querySelector?.('p');
      const suggestedName = toPascal(baseName, isCanvas ? 'ShaderSurface' : 'OpticalComponent');
      opticalEls.push({
        slug: allocSlug(suggestedName),
        suggestedName,
        frameworkName: fwName,
        kind: 'optical-shader',
        pipeline: 'ir-autotune-emit',
        reason,
        sectionIndex,
        selector: selectorOf(el),
        tag: el.tagName.toLowerCase(),
        hasWebGL: elWebGL || (isCanvas && hasWebGL),
        hasCanvas: isCanvas,
        hasSvgFilter: hasUrlFilter,
        hasBackdropFilter: hasBackdrop,
        has3dPreserve: has3d,
        pointerReactive: Boolean(el.dataset?.interactive || has3d || isCanvas),
        scrollReactive: Boolean(el.dataset?.scroll),
        title: hEl ? fullText(hEl).slice(0, 56) : '',
        subtitle: pEl ? fullText(pEl).slice(0, 88) : '',
        rect: {
          x: round1(r.left + window.scrollX),
          y: round1(r.top + window.scrollY),
          width: round1(r.width),
          height: round1(r.height),
        },
        styles: st,
        inferredProps: inferPropsFromEl(el),
      });
    };

    for (const c of canvases) pushOptical(c, 'webgl-canvas');
    for (const el of [sec, ...sec.querySelectorAll('*')]) {
      if (!isVisible(el) || el.tagName === 'CANVAS') continue;
      const s = getComputedStyle(el);
      const bf = s.backdropFilter || s.webkitBackdropFilter || '';
      const flt = s.filter || '';
      const hasUrlFlt = /url\(#/i.test(bf) || /url\(#/i.test(flt);
      const hasRichBackdrop = /blur\(/i.test(bf) && el.tagName !== 'HEADER' && el.getBoundingClientRect().height >= 48;
      const is3dInteractive = (s.transformStyle === 'preserve-3d' || Boolean(el.dataset?.interactive)) && el.getBoundingClientRect().width >= 80;
      if (hasUrlFlt) pushOptical(el, 'svg-displacement');
      else if (is3dInteractive) pushOptical(el, '3d-interactive');
      else if (hasRichBackdrop) pushOptical(el, 'glass-surface');
      if (opticalEls.length >= 4) break;
    }

    // In isolated --selector mode, guarantee the target root itself is cataloged as a component!
    if (selector && opticalEls.length === 0) {
      pushOptical(sec, 'isolated-component');
    }
    componentCatalog.push(...opticalEls);

    // 2. Discover Repeating UI Component Patterns (e.g., 3x FeatureCard, 4x PricingCard)
    const containers = [sec, ...sec.querySelectorAll('div, ul, ol, section')].filter((c) => {
      if (!isVisible(c)) return false;
      return c.children.length >= 2 && c.children.length <= 24;
    });
    const seenGroups = new Set();
    for (const container of containers) {
      const visKids = [...container.children].filter((k) => {
        if (!isVisible(k)) return false;
        const r = k.getBoundingClientRect();
        return r.width >= 60 && r.height >= 28;
      });
      if (visKids.length < 2) continue;
      const bySig = new Map();
      for (const k of visKids) {
        const childTags = [...k.children].map((c) => c.tagName.toLowerCase()).slice(0, 6).join(',');
        const cls0 = typeof k.className === 'string' ? k.className.trim().split(/\s+/)[0] || '' : '';
        const sig = `${k.tagName.toLowerCase()}|${cls0}|${childTags}`;
        if (!bySig.has(sig)) bySig.set(sig, []);
        bySig.get(sig).push(k);
      }
      for (const [sig, group] of bySig.entries()) {
        if (group.length < 2) continue;
        const sample = group[0];
        // Skip trivial plain text/link lists without visual framing unless styled buttons/tabs
        const st = getComputedStyle(sample);
        const hasSurface =
          (st.backgroundColor && st.backgroundColor !== 'rgba(0, 0, 0, 0)') ||
          (st.borderTopWidth && st.borderTopWidth !== '0px') ||
          (st.boxShadow && st.boxShadow !== 'none') ||
          sample.children.length >= 2;
        if (!hasSurface) continue;
        const dedupKey = `${sectionIndex}|${sig}`;
        if (seenGroups.has(dedupKey)) continue;
        seenGroups.add(dedupKey);

        const fwName = detectFrameworkName(sample);
        const cls0 = typeof sample.className === 'string' ? sample.className.trim().split(/\s+/)[0] || '' : '';
        const isTabGroup = sample.tagName === 'BUTTON' || sample.getAttribute('role') === 'tab';
        const suggestedName = toPascal(fwName || cls0 || (isTabGroup ? 'TabButton' : `${label} Card`), 'RepeatedCard');
        const r = sample.getBoundingClientRect();
        componentCatalog.push({
          slug: allocSlug(suggestedName),
          suggestedName,
          frameworkName: fwName,
          kind: isTabGroup ? 'interactive-widget' : 'repeated-ui',
          pipeline: 'react-token-component',
          count: group.length,
          sectionIndex,
          selector: selectorOf(sample),
          containerSelector: selectorOf(container),
          tag: sample.tagName.toLowerCase(),
          rect: { x: round1(r.left + window.scrollX), y: round1(r.top + window.scrollY), width: round1(r.width), height: round1(r.height) },
          inferredProps: inferPropsFromEl(sample),
        });
      }
    }

    // 3. Discover <details> accordions / forms as interactive widgets
    const detailsList = [...sec.querySelectorAll('details')].filter(isVisible);
    if (detailsList.length > 0) {
      const sample = detailsList[0];
      const r = sample.getBoundingClientRect();
      componentCatalog.push({
        slug: allocSlug('AccordionItem'),
        suggestedName: 'AccordionItem',
        frameworkName: detectFrameworkName(sample),
        kind: 'interactive-widget',
        pipeline: 'react-token-component',
        count: detailsList.length,
        sectionIndex,
        selector: selectorOf(sample),
        tag: 'details',
        rect: { x: round1(r.left + window.scrollX), y: round1(r.top + window.scrollY), width: round1(r.width), height: round1(r.height) },
        inferredProps: ['summary', 'content', 'defaultOpen'],
      });
    }

    const hasOptical =
      hasWebGL ||
      canvases.length > 0 ||
      opticalEls.some((o) => o.hasSvgFilter || o.hasBackdropFilter || o.has3dPreserve);

    return {
      index: sectionIndex,
      tag,
      label,
      selector: selectorOf(sec),
      rect: {
        x: round1(box.left + window.scrollX),
        y: round1(box.top + window.scrollY),
        width: round1(box.width),
        height: round1(box.height),
      },
      styles: pickStyles(sec),
      techFlags: {
        canvasCount: canvases.length,
        hasWebGL,
        hasOptical,
        svgCount: sec.querySelectorAll('svg').length,
        videoCount: sec.querySelectorAll('video').length,
        iframeCount: sec.querySelectorAll('iframe').length,
        interactiveCount: sec.querySelectorAll('a, button, input, select, [role="tab"], [role="button"]').length,
        isSticky: ['fixed', 'sticky'].includes(getComputedStyle(sec).position),
      },
      elementCount: rawEls.length,
      elements,
    };
  });

  const bodyStyle = getComputedStyle(document.body);
  const htmlStyle = getComputedStyle(document.documentElement);
  const fonts = [...document.fonts]
    .filter((f) => f.status === 'loaded')
    .map((f) => ({
      family: f.family.replace(/['"]/g, ''),
      weight: f.weight,
      style: f.style,
    }));
  const uniqueFonts = [];
  const seenFont = new Set();
  for (const f of fonts) {
    const k = `${f.family}|${f.weight}|${f.style}`;
    if (!seenFont.has(k)) {
      seenFont.add(k);
      uniqueFonts.push(f);
    }
  }

  return {
    viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
    page: {
      title: document.title,
      url: location.href,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0),
      horizontalOverflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      backgroundColor:
        bodyStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' ? bodyStyle.backgroundColor : htmlStyle.backgroundColor,
      color: bodyStyle.color,
      fontFamily: bodyStyle.fontFamily,
      fontSize: bodyStyle.fontSize,
    },
    cssVariables,
    cssKeyframes,
    cssProperties,
    svgFilters,
    fonts: uniqueFonts,
    componentCatalog: componentCatalog.slice(0, 32),
    sections,
  };
}
