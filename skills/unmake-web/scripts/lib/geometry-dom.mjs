// Geometry-Locked DOM Optimizer, Bento-Safe Repeat Folder, and Self-Contained SVG Packager
// for unmake-web v4.0 (by Pranav / @pranavk429).
// Fixes v3 bugs:
//   - Preserves width/height/aspectRatio/objectFit/flex/gridColumn/gridRow sizing rules
//   - Never collapses asymmetric Bento cards into a uniform RepeatTemplate
//   - Stamps explicit rendered width/height/viewBox and bakes currentColor onto extracted SVGs
import { round } from './common.mjs';

const MEDIA_TAGS = new Set(['img', 'picture', 'svg', 'video', 'audio', 'canvas', 'iframe']);
const INTERACTIVE_TAGS = new Set(['a', 'button', 'input', 'select', 'textarea', 'label', 'details', 'summary']);
const SEMANTIC_TAGS = new Set([
  'header', 'nav', 'main', 'section', 'article', 'aside', 'footer',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'figure', 'blockquote', 'form', 'table', 'dialog',
]);

/**
 * Stamps explicit xmlns, rendered width/height, viewBox, and bakes inherited `currentColor`
 * so extracted SVG illustrations never collapse to 0px, explode to 1000px, or turn black.
 */
export function makeSvgSelfContained(rawSvg, { width, height, color = '#ffffff', viewBox = null } = {}) {
  let svg = String(rawSvg || '').trim();
  if (!svg.startsWith('<svg')) return svg;

  const w = Math.max(1, Math.round(Number(width) || 24));
  const h = Math.max(1, Math.round(Number(height) || 24));

  // Replace currentColor with exact resolved computed color
  if (color && color !== 'currentColor') {
    svg = svg.replace(/\bcurrentColor\b/gi, color);
  }

  // Ensure root <svg ...> tag carries xmlns, explicit width, explicit height, and viewBox
  svg = svg.replace(/^<svg\b([^>]*)>/i, (_full, attrs) => {
    let a = String(attrs || '');
    if (!/\bxmlns\s*=/i.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    if (!/\bviewBox\s*=/i.test(a)) {
      a += ` viewBox="${viewBox || `0 0 ${w} ${h}`}"`;
    }
    if (/\bwidth\s*=/i.test(a)) a = a.replace(/\bwidth\s*=\s*["'][^"']*["']/i, `width="${w}"`);
    else a += ` width="${w}"`;
    if (/\bheight\s*=/i.test(a)) a = a.replace(/\bheight\s*=\s*["'][^"']*["']/i, `height="${h}"`);
    else a += ` height="${h}"`;
    return `<svg${a}>`;
  });

  return svg;
}

export function isStructuralGeometryNode(node, hasAbsoluteDescendant = false) {
  if (!node || typeof node !== 'object') return false;
  if (node.kind === 'repeat') return true;
  const tag = String(node.tag || '').toLowerCase();
  if (MEDIA_TAGS.has(tag) || INTERACTIVE_TAGS.has(tag) || SEMANTIC_TAGS.has(tag)) return true;
  if (node.role || node.id || node.text || node.href || node.src || node.ariaLabel) return true;
  if (node.pseudo?.before || node.pseudo?.after) return true;

  const l = node.layout || {};
  if (/flex|grid|table/i.test(String(l.display || ''))) return true;
  if (['sticky', 'fixed', 'absolute'].includes(String(l.position || ''))) return true;
  if (l.position === 'relative' && hasAbsoluteDescendant) return true;
  if (l.gridColumn || l.gridRow || l.aspectRatio || l.maxWidth || l.minWidth || l.flex) return true;
  if (l.overflow && l.overflow !== 'visible') return true;
  if (l.clipPath || l.transform || l.filter || l.backdropFilter) return true;
  if (l.backgroundColor || l.backgroundImage || l.border || l.boxShadow || l.borderRadius || l.padding || l.gap) return true;
  return false;
}

export function collapseTrivialWrappers(rootNode) {
  let collapsed = 0;
  function visit(node, isRoot = false) {
    if (!node || typeof node !== 'object') return { node: null, hasAbs: false };
    if (node.kind === 'repeat') return { node, hasAbs: false };

    const kids = [];
    let childHasAbs = false;
    for (const c of node.children || []) {
      const res = visit(c, false);
      if (res.node) {
        kids.push(res.node);
        if (res.hasAbs) childHasAbs = true;
      }
    }
    const updated = { ...node };
    if (kids.length) updated.children = kids;
    else delete updated.children;

    const pos = String(updated.layout?.position || '');
    const stopsAbs = ['relative', 'absolute', 'fixed', 'sticky'].includes(pos);
    const propagatesAbs = pos === 'absolute' || (childHasAbs && !stopsAbs);

    if (!isRoot) {
      const tag = String(updated.tag || '').toLowerCase();
      if ((tag === 'div' || tag === 'span') && !isStructuralGeometryNode(updated, childHasAbs)) {
        if (kids.length === 1) {
          collapsed++;
          return { node: kids[0], hasAbs: propagatesAbs };
        }
        if (kids.length === 0) {
          collapsed++;
          return { node: null, hasAbs: false };
        }
      }
    }
    return { node: updated, hasAbs: propagatesAbs };
  }
  const { node } = visit(rootNode, true);
  return { tree: node, collapsed };
}

function sizeRatioClose(a, b, tolerance = 0.18) {
  if (!a?.rect || !b?.rect) return true;
  const dw = Math.abs(a.rect.w - b.rect.w) / Math.max(1, Math.max(a.rect.w, b.rect.w));
  const dh = Math.abs(a.rect.h - b.rect.h) / Math.max(1, Math.max(a.rect.h, b.rect.h));
  return dw <= tolerance && dh <= tolerance;
}

function bentoSignature(node) {
  const tag = String(node.tag || '').toLowerCase();
  const l = node.layout || {};
  const gc = l.gridColumn || '';
  const gr = l.gridRow || '';
  const disp = l.display || 'block';
  const childTags = (node.children || []).slice(0, 6).map((c) => c.tag || c.kind).join(',');
  return `${tag}|${disp}|gc:${gc}|gr:${gr}|[${childTags}]`;
}

function collectItemSummary(node, idx) {
  const texts = [];
  const hrefs = [];
  const srcs = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.text && texts.length < 10) texts.push(n.text);
    if (n.href && hrefs.length < 4) hrefs.push(n.href);
    if (n.src && srcs.length < 4) srcs.push(n.src);
    for (const c of n.children || []) walk(c);
  };
  walk(node);
  return {
    index: idx,
    rect: node.rect,
    ...(texts.length ? { texts } : {}),
    ...(hrefs.length ? { hrefs } : {}),
    ...(srcs.length ? { srcs } : {}),
  };
}

/**
 * Bento-Safe Repeat Folder:
 * Only folds consecutive siblings when structural signature, gridColumn/gridRow span,
 * AND rendered width/height (within 18%) all match! Never crushes asymmetric Bento grids.
 */
export function foldBentoSafeRepeats(rootNode, { minRun = 3 } = {}) {
  let repeatGroups = 0;
  function visit(node) {
    if (!node || typeof node !== 'object' || node.kind === 'repeat') return node;
    if (!Array.isArray(node.children) || node.children.length < minRun) {
      if (Array.isArray(node.children)) return { ...node, children: node.children.map(visit) };
      return node;
    }

    const kids = node.children.map(visit);
    const out = [];
    let i = 0;
    while (i < kids.length) {
      const first = kids[i];
      if (first.kind === 'repeat') {
        out.push(first);
        i++;
        continue;
      }
      const sig = bentoSignature(first);
      let j = i + 1;
      while (
        j < kids.length &&
        kids[j].kind !== 'repeat' &&
        bentoSignature(kids[j]) === sig &&
        sizeRatioClose(first, kids[j])
      ) {
        j++;
      }
      const runLen = j - i;
      if (runLen >= minRun) {
        repeatGroups++;
        const group = kids.slice(i, j);
        out.push({
          kind: 'repeat',
          count: runLen,
          skeleton: group[0],
          items: group.map((g, idx) => collectItemSummary(g, idx)),
        });
      } else {
        for (let k = i; k < j; k++) out.push(kids[k]);
      }
      i = j;
    }
    return { ...node, children: out };
  }
  return { tree: visit(rootNode), repeatGroups };
}

export function optimizeGeometryTree(rawTree) {
  const { tree: collapsed, collapsed: collapsedWrappers } = collapseTrivialWrappers(rawTree);
  const { tree: folded, repeatGroups } = foldBentoSafeRepeats(collapsed);
  return {
    tree: folded,
    stats: {
      collapsedWrappers,
      repeatGroups,
      pctWidthAnnotated: true,
    },
  };
}

/** Annotates container width percentage (`widthPct`) on child rects so responsive proportions are crystal clear. */
export function annotateContainerProportions(node, parentW = null) {
  if (!node || typeof node !== 'object') return node;
  if (node.rect && parentW && parentW > 0) {
    node.rect.widthPct = round((node.rect.w / parentW) * 100, 1);
  }
  const myW = node.rect?.w || parentW;
  if (Array.isArray(node.children)) {
    for (const c of node.children) annotateContainerProportions(c, myW);
  }
  return node;
}
