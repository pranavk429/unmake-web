// Design-IR token extraction, CSS normalization, and responsive/build diff helpers.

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

  const bump = (map, value) => {
    if (!value || value === 'none' || value === '0px' || value === 'normal') return;
    map.set(value, (map.get(value) || 0) + 1);
  };

  for (const section of blueprint.sections ?? []) {
    const s = section.styles ?? {};
    bump(bgCounts, rgbToHex(s.backgroundColor));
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

    // Compare heading / primary element typography changes.
    const dHeading = d.elements.find((e) => /^h[1-3]$/.test(e.tag));
    const mHeading = m.elements.find((e) => /^h[1-3]$/.test(e.tag));
    if (dHeading && mHeading) {
      checkProp(`${dHeading.tag}.fontSize`, dHeading.styles.fontSize, mHeading.styles.fontSize);
      checkProp(`${dHeading.tag}.lineHeight`, dHeading.styles.lineHeight, mHeading.styles.lineHeight);
    }

    // Compare grid containers inside section.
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
 * Shared browser-side Blueprint Extractor function (serialized into page.evaluate).
 * Extracts pruned sections, exact computed geometry, typography, surfaces, CSS vars, and tech flags.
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
      backdropFilter: s.backdropFilter && s.backdropFilter !== 'none' ? s.backdropFilter : undefined,
      mixBlendMode: s.mixBlendMode !== 'normal' ? s.mixBlendMode : undefined,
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

  // Extract :root CSS custom properties.
  const cssVariables = {};
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules || []) {
        if (rule.selectorText === ':root' || rule.selectorText === 'html') {
          for (const prop of rule.style) {
            if (prop.startsWith('--')) {
              cssVariables[prop] = rule.style.getPropertyValue(prop).trim();
            }
          }
        }
      }
    } catch {
      // Cross-origin stylesheets are skipped; computed styles still capture final values.
    }
  }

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
    // Unwrap single-child framework shells (#__next > div > ...).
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

    // Deduplicate & sort by document Y.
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
    'h1, h2, h3, h4, p, a, button, [role="button"], [role="tab"], [role="tablist"], nav, ul, ol, img, svg, video, canvas, iframe, input, form, article, [class*="card" i], [class*="grid" i], [class*="badge" i]';

  const sections = sectionNodes.map((sec, idx) => {
    const box = sec.getBoundingClientRect();
    const heading = sec.querySelector('h1, h2, h3');
    const tag = sec.tagName.toLowerCase();
    const label =
      sec.getAttribute('aria-label') ||
      (heading ? fullText(heading).slice(0, 48) : '') ||
      (tag === 'header' || tag === 'nav' ? 'Header / Navigation' : tag === 'footer' ? 'Footer' : `Section ${idx + 1}`);

    const rawEls = [...sec.querySelectorAll(SIGNIFICANT)].filter((el) => {
      if (!isVisible(el)) return false;
      if (el.tagName === 'SVG' && el.closest('button, a')) return false; // icon inside button already captured
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6) return false;
      return true;
    });

    const elements = rawEls.slice(0, maxElementsPerSection).map((el) => {
      const r = el.getBoundingClientRect();
      const t = el.tagName.toLowerCase();
      const txt =
        ['h1', 'h2', 'h3', 'h4', 'p', 'a', 'button'].includes(t) || el.getAttribute('role') === 'tab'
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

    return {
      index: idx + 1,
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
    fonts: uniqueFonts,
    sections,
  };
}
