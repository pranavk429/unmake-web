#!/usr/bin/env node
// Next-Gen Kinematics, Scroll-Scrub, Pointer-Sweep & ARIA/Non-ARIA Widget Probe
// for unmake-web (by Pranav / @pranavk429).
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { launchBrowser } from './lib/browser.mjs';
import { fail, parseHttpUrl, parseSize, readJson, sleep, toInt, writeJson } from './lib/common.mjs';
import { contactSheet } from './lib/image.mjs';

const HELP = `Usage: node probe.mjs <url> [options]

Observes load/loop/scroll animations, smooth scroll-scrub curves, hover/press states,
pointer-sweep / 3D-tilt / canvas interactivity, and ARIA + non-ARIA interactive widgets.
Read-only: blocks non-GET requests after load and never submits forms.

Options:
  --out <dir>          Output directory (default: .wre/motion/reference)
  --viewport <WxH>     Viewport (default: 1440x900)
  --selector <css>     Focus pointer-sweep and widgets on a single component
  --max-hover <n>      Max interactive element groups to hover (default: 30)
  --no-interact        Observe animations only without clicking widgets
  --reduced-motion     Emulate prefers-reduced-motion: reduce
  --against <file>     Reference report.json to compare counts side by side
  -h, --help           Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: '.wre/motion/reference' },
    viewport: { type: 'string', default: '1440x900' },
    selector: { type: 'string' },
    'max-hover': { type: 'string', default: '30' },
    'no-interact': { type: 'boolean', default: false },
    'reduced-motion': { type: 'boolean', default: false },
    against: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const target = parseHttpUrl(positionals[0], 'Page URL');
const viewport = parseSize(values.viewport, '--viewport');
const maxHover = toInt(values['max-hover'], '--max-hover', 0, 150);
const outDir = values.out;
const baseline = values.against ? await readJson(values.against, '--against') : null;

function installProbe() {
  if (window.__unmakeProbe) return;
  const STYLE_KEYS = [
    'color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'boxShadow',
    'transform', 'translate', 'scale', 'rotate', 'opacity', 'filter', 'backdropFilter',
    'clipPath', 'textDecorationLine', 'letterSpacing',
  ];
  const nodes = [];
  const styleWrites = new Map();
  const round = (v) => Math.round(v * 10) / 10;

  new MutationObserver((records) => {
    for (const r of records) {
      const st = r.target.getAttribute('style') || '';
      if (/transform|opacity|clip-path|translate|scale|rotate|--/.test(st)) {
        styleWrites.set(r.target, (styleWrites.get(r.target) || 0) + 1);
      }
    }
  }).observe(document, { attributes: true, attributeFilter: ['style'], subtree: true });

  const selectorOf = (el) => {
    if (!(el instanceof Element)) return null;
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 5; n = n.parentElement) {
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id)) {
        parts.unshift(`#${n.id}`);
        break;
      }
      const tag = n.tagName.toLowerCase();
      const parent = n.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const twins = [...parent.children].filter((c) => c.tagName === n.tagName);
      parts.unshift(twins.length > 1 ? `${tag}:nth-of-type(${twins.indexOf(n) + 1})` : tag);
    }
    return parts.join(' > ');
  };

  const labelOf = (el) =>
    (el.getAttribute('aria-label') || el.innerText || el.textContent || el.getAttribute('alt') || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);

  const isVisible = (el) => {
    if (!(el instanceof Element)) return false;
    const box = el.getBoundingClientRect();
    if (box.width < 8 || box.height < 8) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
  };

  const describe = (el) => {
    const box = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role'),
      label: labelOf(el),
      selector: selectorOf(el),
      rect: { x: round(box.left + window.scrollX), y: round(box.top + window.scrollY), width: round(box.width), height: round(box.height) },
    };
  };

  const register = (el) => {
    const idx = nodes.indexOf(el);
    if (idx >= 0) return idx;
    nodes.push(el);
    return nodes.length - 1;
  };

  const styleOf = (el) => {
    const c = getComputedStyle(el);
    const out = {};
    for (const k of STYLE_KEYS) out[k] = c[k];
    // Capture any inline CSS custom properties (--mouse-x, --rx, etc.)
    const inline = el.getAttribute('style') || '';
    const vars = {};
    for (const m of inline.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) vars[m[1]] = m[2].trim();
    if (Object.keys(vars).length) out.__cssVars = JSON.stringify(vars);
    return out;
  };

  const splitList = (v) => {
    const items = [];
    let d = 0;
    let cur = '';
    for (const ch of String(v)) {
      if (ch === '(') d += 1;
      if (ch === ')') d -= 1;
      if (ch === ',' && d === 0) {
        items.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    if (cur.trim()) items.push(cur.trim());
    return items;
  };

  const authoredEasing = (anim, effect, fallback) => {
    try {
      const st = getComputedStyle(effect.target, effect.pseudoElement || undefined);
      const pick = (names, easings, name) => {
        const list = splitList(names);
        const curves = splitList(easings);
        const i = Math.max(0, list.indexOf(name) >= 0 ? list.indexOf(name) : list.indexOf('all'));
        return curves[i % curves.length] || fallback;
      };
      if (anim.transitionProperty) return pick(st.transitionProperty, st.transitionTimingFunction, anim.transitionProperty);
      if (anim.animationName) return pick(st.animationName, st.animationTimingFunction, anim.animationName);
    } catch {}
    return fallback;
  };

  const animations = () =>
    document
      .getAnimations()
      .map((anim) => {
        const eff = anim.effect;
        if (!eff || !(eff.target instanceof Element)) return null;
        const timing = eff.getComputedTiming();
        let keyframes = [];
        try {
          keyframes = eff.getKeyframes().slice(0, 6).map((kf) => {
            const e = {};
            for (const [k, v] of Object.entries(kf)) {
              if (k === 'composite' || k === 'offset') continue;
              if (k === 'computedOffset') e.offset = v;
              else e[k] = String(v).slice(0, 140);
            }
            return e;
          });
        } catch {}
        const kind = anim.constructor.name;
        const name = anim.animationName || anim.transitionProperty || anim.id || 'script';
        return {
          kind,
          name,
          target: describe(eff.target),
          durationMs: typeof timing.duration === 'number' ? round(timing.duration) : String(timing.duration),
          delayMs: round(timing.delay),
          iterations: timing.iterations === Infinity ? 'infinite' : timing.iterations,
          easing: authoredEasing(anim, eff, timing.easing),
          keyframes,
          key: `${kind}|${name}|${selectorOf(eff.target)}`,
        };
      })
      .filter(Boolean);

  const rootOf = (sel) => (sel ? document.querySelector(sel) || document.body : document.body);

  const stickyBars = () =>
    [...document.querySelectorAll('header, nav, [class*="header" i], [class*="navbar" i]')]
      .filter((el) => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return (st.position === 'fixed' || st.position === 'sticky') && r.top < 200 && r.height < 260 && isVisible(el);
      })
      .slice(0, 3)
      .map((el) => ({ index: register(el), target: describe(el), styles: styleOf(el) }));

  const hoverCandidates = (limit, sel) => {
    const root = rootOf(sel);
    const groups = new Map();
    const query = 'a[href], button, [role="button"], [role="tab"], summary, [class*="card" i], [class*="btn" i], [data-interactive]';
    for (const el of root.querySelectorAll(query)) {
      if (!isVisible(el)) continue;
      const cls = typeof el.className === 'string' ? el.className : '';
      const key = `${el.tagName}|${cls}`;
      if (!groups.has(key)) groups.set(key, el);
    }
    return [...groups.values()].slice(0, limit).map((el) => {
      const st = getComputedStyle(el);
      return {
        index: register(el),
        ...describe(el),
        cursor: st.cursor,
        transition: { property: st.transitionProperty, duration: st.transitionDuration, easing: st.transitionTimingFunction },
      };
    });
  };

  const pointerSweepTargets = (sel) => {
    const root = rootOf(sel);
    const candidates = [
      ...root.querySelectorAll('canvas, [class*="card" i], [class*="tilt" i], [class*="magnetic" i], [class*="spotlight" i], [data-interactive]'),
    ].filter((el) => {
      if (!isVisible(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 60 && r.height >= 40;
    });
    const deduped = [];
    const seenCls = new Set();
    for (const el of candidates) {
      const k = el.tagName === 'CANVAS' ? `canvas-${deduped.length}` : `${el.tagName}|${el.className}`;
      if (!seenCls.has(k)) {
        seenCls.add(k);
        deduped.push(el);
      }
    }
    return deduped.slice(0, 8).map((el) => ({
      index: register(el),
      isCanvas: el.tagName === 'CANVAS',
      ...describe(el),
    }));
  };

  const signature = (index) => {
    const el = nodes[index];
    const active = [...el.querySelectorAll('[aria-selected="true"], [aria-expanded="true"], [open], [data-state="active"], .is-active, .active')]
      .map((n) => selectorOf(n));
    const visibleText = [...el.querySelectorAll('*')]
      .slice(0, 500)
      .filter((n) => n.children.length === 0 && isVisible(n))
      .map((n) => (n.textContent || '').trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .slice(0, 800);
    return JSON.stringify([visibleText, active, Math.round(el.getBoundingClientRect().height)]);
  };

  const widgets = (sel) => {
    const root = rootOf(sel);
    const claimedButtons = new Set();

    // 1. Standard ARIA tablists
    const tablists = [...root.querySelectorAll('[role="tablist"]')]
      .filter(isVisible)
      .map((list) => {
        const tabs = [...list.querySelectorAll('[role="tab"]')].filter(isVisible);
        if (tabs.length < 2) return null;
        tabs.forEach((t) => claimedButtons.add(t));
        const region = list.parentElement || list;
        return {
          kind: 'aria-tablist',
          index: register(list),
          regionIndex: register(region),
          target: describe(list),
          tabs: tabs.map((t) => ({ index: register(t), label: labelOf(t) })),
        };
      })
      .filter(Boolean);

    // 2. Non-ARIA heuristic button/tab groups (plain <button> siblings inside a non-nav container)
    const nonAriaGroups = [];
    const seenParents = new Set();
    for (const btn of root.querySelectorAll('button, [role="button"]')) {
      if (!isVisible(btn) || claimedButtons.has(btn) || btn.closest('header, nav, footer, form')) continue;
      const parent = btn.parentElement;
      if (!parent || seenParents.has(parent)) continue;
      const siblingButtons = [...parent.children].filter(
        (c) => (c.tagName === 'BUTTON' || c.getAttribute('role') === 'button') && isVisible(c) && !claimedButtons.has(c),
      );
      if (siblingButtons.length >= 2 && siblingButtons.length <= 8) {
        seenParents.add(parent);
        siblingButtons.forEach((b) => claimedButtons.add(b));
        const region = parent.parentElement || parent;
        nonAriaGroups.push({
          kind: 'non-aria-group',
          index: register(parent),
          regionIndex: register(region),
          target: describe(parent),
          tabs: siblingButtons.map((b) => ({ index: register(b), label: labelOf(b) })),
        });
      }
    }

    // 3. Disclosures / Accordions (ARIA + <details>)
    const ariaDisclosures = [...root.querySelectorAll('button[aria-expanded][aria-controls], [role="button"][aria-expanded][aria-controls]')]
      .filter((b) => isVisible(b) && !b.closest('header, nav') && !b.hasAttribute('aria-haspopup'))
      .map((b) => ({
        kind: 'aria',
        index: register(b),
        regionIndex: register(b.parentElement?.parentElement || b.parentElement || b),
        label: labelOf(b),
        expanded: b.getAttribute('aria-expanded') === 'true',
      }));
    const detailsItems = [...root.querySelectorAll('details > summary')]
      .filter(isVisible)
      .map((s) => ({
        kind: 'details',
        index: register(s),
        regionIndex: register(s.parentElement),
        label: labelOf(s),
        expanded: s.parentElement.open,
      }));

    // 4. Carousels
    const carouselSel = '[aria-roledescription="carousel"], .swiper, .embla, .splide, .slick-slider, [data-carousel]';
    const snapScrollers = [...root.querySelectorAll('div, ul, section')].filter(
      (el) => el.scrollWidth > el.clientWidth + 40 && getComputedStyle(el).scrollSnapType !== 'none' && isVisible(el),
    );
    const carouselRoots = [...new Set([...root.querySelectorAll(carouselSel), ...snapScrollers])].filter(isVisible);
    const carousels = carouselRoots.slice(0, 4).map((c) => {
      const scope = c.matches(carouselSel) ? c : c.parentElement || c;
      const btns = [...scope.querySelectorAll('button, [role="button"]')].filter(isVisible);
      const next = btns.find((b) => /next|forward|right/i.test(`${b.getAttribute('aria-label') || ''} ${b.className} ${b.textContent}`));
      return {
        index: register(scope),
        target: describe(scope),
        nextIndex: next ? register(next) : null,
      };
    });

    return {
      tablists: [...tablists, ...nonAriaGroups.slice(0, 4)],
      disclosures: [...ariaDisclosures, ...detailsItems],
      carousels,
      canvases: [...root.querySelectorAll('canvas')].filter(isVisible).map((c) => describe(c)),
      videos: [...root.querySelectorAll('video')].map((v) => describe(v)),
    };
  };

  window.__unmakeProbe = {
    animations,
    stickyBars,
    hoverCandidates,
    pointerSweepTargets,
    widgets,
    signature,
    node: (i) => nodes[i],
    styleOfIndex: (i) => styleOf(nodes[i]),
    stylesOf: (ids) => ids.map((i) => styleOf(nodes[i])),
    center: (i) => {
      const el = nodes[i];
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        x: r.left,
        y: r.top,
        width: r.width,
        height: r.height,
        reachable: !!hit && (hit === el || el.contains(hit) || hit.contains(el)),
      };
    },
    isOpen: (i) => {
      const el = nodes[i];
      return el.tagName === 'SUMMARY' ? el.parentElement.open : el.getAttribute('aria-expanded') === 'true';
    },
    scriptDriven: (min = 5) =>
      [...styleWrites]
        .filter(([el, count]) => count >= min && el.isConnected)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([el, count]) => ({
          target: describe(el),
          writes: count,
          inlineStyle: (el.getAttribute('style') || '').slice(0, 160),
        })),
    snapshotScrollableTargets: () => {
      const els = [...document.querySelectorAll('[style*="transform"], [style*="opacity"], [data-scroll], [data-parallax], section, header')].filter(isVisible);
      return els.slice(0, 25).map((el) => ({
        selector: selectorOf(el),
        transform: getComputedStyle(el).transform,
        opacity: getComputedStyle(el).opacity,
        clipPath: getComputedStyle(el).clipPath,
      }));
    },
  };
}

function diffStyles(before, after) {
  const out = {};
  for (const k of Object.keys(after)) {
    if (before[k] !== after[k]) out[k] = { from: before[k], to: after[k] };
  }
  return out;
}

const hasKeys = (o) => o && Object.keys(o).length > 0;
const hashBuf = (buf) => (buf ? createHash('sha1').update(buf).digest('hex').slice(0, 12) : null);

await mkdir(outDir, { recursive: true });
const browser = await launchBrowser();
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: 1,
  reducedMotion: values['reduced-motion'] ? 'reduce' : 'no-preference',
});
await context.addInitScript(installProbe);
const page = await context.newPage();
page.on('popup', (p) => p.close().catch(() => {}));
page.on('dialog', (d) => d.dismiss().catch(() => {}));

const report = {
  url: target.href,
  selector: values.selector ?? null,
  probedAt: new Date().toISOString(),
  viewport,
  reducedMotion: values['reduced-motion'],
  warnings: [],
};
const sheets = {};

async function clipShot(rect, pad = 12) {
  const x = Math.max(0, Math.floor(rect.x - pad));
  const y = Math.max(0, Math.floor(rect.y - pad));
  const width = Math.min(viewport.width - x, Math.ceil(rect.width + pad * 2));
  const height = Math.min(viewport.height - y, Math.ceil(rect.height + pad * 2));
  if (width < 8 || height < 8) return null;
  return page.screenshot({ clip: { x, y, width, height }, type: 'png', caret: 'hide' }).catch(() => null);
}

try {
  // 1. Load & Filmstrip
  process.stdout.write('- load & filmstrip ... ');
  const resp = await page.goto(target.href, { waitUntil: 'commit', timeout: 60000 }).catch((e) => {
    fail(`could not open ${target.href}: ${e.message.split('\n')[0]}`);
  });
  if (resp && resp.status() >= 400) fail(`${target.href} returned HTTP ${resp.status()}`);

  const t0 = Date.now();
  const loadFrames = [];
  const onLoadMap = new Map();
  for (const ms of [120, 450, 950, 1650, 2500]) {
    await sleep(Math.max(0, ms - (Date.now() - t0)));
    const buf = await page.screenshot({ type: 'png', caret: 'hide' }).catch(() => null);
    loadFrames.push({ label: `${Date.now() - t0}ms`, buffer: buf });
    const anims = await page.evaluate(() => window.__unmakeProbe?.animations() ?? []).catch(() => []);
    for (const a of anims) if (!onLoadMap.has(a.key)) onLoadMap.set(a.key, a);
  }
  await page.waitForLoadState('load', { timeout: 25000 }).catch(() => {});
  report.finalUrl = page.url();
  if (await contactSheet(loadFrames, join(outDir, 'load-filmstrip.png'), { columns: 3, cellWidth: 440 })) {
    sheets.loadFilmstrip = 'load-filmstrip.png';
  }

  // Enforce read-only network after initial load.
  await context.route('**/*', (route) =>
    ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort(),
  );

  const settled = await page.evaluate(() => window.__unmakeProbe.animations());
  report.onLoad = [...onLoadMap.values()].filter((a) => a.iterations !== 'infinite');
  report.loops = [...new Map([...onLoadMap.values(), ...settled].map((a) => [a.key, a])).values()].filter(
    (a) => a.iterations === 'infinite',
  );
  console.log(`${report.onLoad.length} load, ${report.loops.length} loop(s)`);

  // 2. Smooth Scroll-Scrub & Reveal Pass
  process.stdout.write('- scroll-scrub & reveals ... ');
  const seenAnim = new Set([...onLoadMap.keys(), ...settled.map((a) => a.key)]);
  const pageHeight = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0));
  const bars = await page.evaluate(() => window.__unmakeProbe.stickyBars());
  const scrollTriggered = [];
  const scrubHistory = new Map(); // selector -> [{ scrollY, transform, opacity, clipPath }]
  const step = Math.max(180, Math.round(viewport.height * 0.35));

  for (let y = 0, steps = 0; y <= pageHeight && steps < 45; y += step, steps += 1) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
    await sleep(110);
    const anims = await page.evaluate(() => window.__unmakeProbe.animations());
    const fresh = anims.filter((a) => !seenAnim.has(a.key));
    for (const a of fresh) seenAnim.add(a.key);
    if (fresh.length) scrollTriggered.push({ scrollY: y, total: fresh.length, animations: fresh.slice(0, 20) });

    // Track scroll-scrubbed transforms/opacities
    const snap = await page.evaluate(() => window.__unmakeProbe.snapshotScrollableTargets());
    for (const item of snap) {
      const list = scrubHistory.get(item.selector) ?? [];
      list.push({ scrollY: y, transform: item.transform, opacity: item.opacity, clipPath: item.clipPath });
      scrubHistory.set(item.selector, list);
    }
  }

  // Filter scrub tracks that actually vary across >=3 scroll positions
  const scrollScrub = [];
  for (const [selector, samples] of scrubHistory.entries()) {
    const distinct = new Set(samples.map((s) => `${s.transform}|${s.opacity}|${s.clipPath}`));
    if (distinct.size >= 3) {
      scrollScrub.push({ selector, distinctStates: distinct.size, keyframes: samples.slice(0, 10) });
    }
  }

  // Sticky bar comparison after scroll
  const stickyResults = [];
  if (bars.length > 0 && pageHeight > viewport.height) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), Math.min(600, pageHeight - viewport.height));
    await sleep(200);
    const afterStyles = await page.evaluate((ids) => window.__unmakeProbe.stylesOf(ids), bars.map((b) => b.index));
    for (let i = 0; i < bars.length; i += 1) {
      stickyResults.push({ target: bars[i].target, changesOnScroll: diffStyles(bars[i].styles, afterStyles[i]) });
    }
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await sleep(250);

  report.scrollTriggered = scrollTriggered;
  report.scrollScrub = scrollScrub;
  report.stickyBars = stickyResults;
  report.scriptDriven = await page.evaluate(() => window.__unmakeProbe.scriptDriven(5));
  console.log(`${scrollTriggered.reduce((s, e) => s + e.total, 0)} reveal(s), ${scrollScrub.length} scrub curve(s)`);

  // 3. Hover & Press Pass
  process.stdout.write('- hover, press & pointer-sweep ... ');
  const hoverTargets = maxHover > 0
    ? await page.evaluate(([lim, sel]) => window.__unmakeProbe.hoverCandidates(lim, sel), [maxHover, values.selector ?? null])
    : [];
  const hoverItems = [];
  const hoverFrames = [];
  let pressTested = 0;

  for (const item of hoverTargets) {
    const box = await page.evaluate((i) => window.__unmakeProbe.center(i), item.index);
    await sleep(120);
    const entry = { ...item, index: undefined, hover: {}, press: null };
    if (!box.reachable) {
      entry.skipped = 'covered';
      hoverItems.push(entry);
      continue;
    }
    await page.mouse.move(1, 1);
    await sleep(50);
    const before = await page.evaluate((i) => window.__unmakeProbe.styleOfIndex(i), item.index);
    const beforeShot = await clipShot(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
    await sleep(280);
    const after = await page.evaluate((i) => window.__unmakeProbe.styleOfIndex(i), item.index);
    entry.hover = diffStyles(before, after);
    if (hasKeys(entry.hover) && hoverFrames.length < 24) {
      hoverFrames.push({ label: `${item.label || item.selector}: rest`, buffer: beforeShot });
      hoverFrames.push({ label: `${item.label || item.selector}: hover`, buffer: await clipShot(box) });
    }
    if (pressTested < 10 && ['a', 'button'].includes(item.tag)) {
      pressTested += 1;
      await page.mouse.down();
      await sleep(130);
      const pressed = await page.evaluate((i) => window.__unmakeProbe.styleOfIndex(i), item.index);
      await page.mouse.move(1, 1);
      await page.mouse.up();
      entry.press = diffStyles(after, pressed);
    } else {
      await page.mouse.move(1, 1);
    }
    hoverItems.push(entry);
  }
  report.hover = hoverItems;
  if (await contactSheet(hoverFrames, join(outDir, 'hover-states.png'), { columns: 4, cellWidth: 300 })) {
    sheets.hoverStates = 'hover-states.png';
  }

  // Pointer-Sweep Matrix (3D tilt, magnetic buttons, spotlight CSS vars, reactive canvases)
  const sweepTargets = await page.evaluate((sel) => window.__unmakeProbe.pointerSweepTargets(sel), values.selector ?? null);
  const pointerSweep = [];
  for (const t of sweepTargets) {
    const box = await page.evaluate((i) => window.__unmakeProbe.center(i), t.index);
    await sleep(120);
    if (!box.reachable) continue;
    const points = [
      { name: 'top-left', x: box.x + box.width * 0.2, y: box.y + box.height * 0.2 },
      { name: 'center', x: box.x + box.width * 0.5, y: box.y + box.height * 0.5 },
      { name: 'bottom-right', x: box.x + box.width * 0.8, y: box.y + box.height * 0.8 },
    ];
    const samples = [];
    for (const pt of points) {
      await page.mouse.move(pt.x, pt.y, { steps: 4 });
      await sleep(160);
      const st = await page.evaluate((i) => window.__unmakeProbe.styleOfIndex(i), t.index);
      const shotHash = t.isCanvas ? hashBuf(await clipShot(box, 0)) : null;
      samples.push({ point: pt.name, transform: st.transform, cssVars: st.__cssVars || null, canvasHash: shotHash });
    }
    await page.mouse.move(1, 1);
    const transformVaries = new Set(samples.map((s) => s.transform)).size > 1;
    const cssVarsVary = new Set(samples.map((s) => s.cssVars)).size > 1;
    const canvasReacts = t.isCanvas && new Set(samples.map((s) => s.canvasHash).filter(Boolean)).size > 1;
    if (transformVaries || cssVarsVary || canvasReacts) {
      pointerSweep.push({
        selector: t.selector,
        tag: t.tag,
        transformVaries,
        cssVarsVary,
        canvasReacts,
        samples,
      });
    }
  }
  report.pointerSweep = pointerSweep;
  const hoverResponding = hoverItems.filter((h) => hasKeys(h.hover)).length;
  console.log(`${hoverResponding}/${hoverItems.length} hover, ${pointerSweep.length} pointer-reactive`);

  // 4. Widgets (ARIA + Non-ARIA)
  process.stdout.write('- widgets (ARIA + non-ARIA) ... ');
  const foundWidgets = await page.evaluate((sel) => window.__unmakeProbe.widgets(sel), values.selector ?? null);
  const clickIdx = async (idx) => {
    const h = await page.evaluateHandle((i) => window.__unmakeProbe.node(i), idx);
    try {
      await h.asElement().click({ timeout: 2500 });
      return null;
    } catch (e) {
      return e.message.split('\n')[0];
    } finally {
      await h.dispose();
    }
  };

  if (!values['no-interact']) {
    for (const [n, group] of foundWidgets.tablists.entries()) {
      let prevSig = await page.evaluate((i) => window.__unmakeProbe.signature(i), group.regionIndex);
      let changes = 0;
      const frames = [];
      for (const tab of group.tabs.slice(0, 6)) {
        const box = await page.evaluate((i) => window.__unmakeProbe.center(i), group.regionIndex);
        tab.clickError = await clickIdx(tab.index);
        await sleep(300);
        const curSig = await page.evaluate((i) => window.__unmakeProbe.signature(i), group.regionIndex);
        tab.changedContent = curSig !== prevSig;
        if (tab.changedContent) changes += 1;
        prevSig = curSig;
        frames.push({ label: `${tab.label || 'tab'}${tab.changedContent ? '' : ' (same)'}`, buffer: await clipShot(box, 0) });
      }
      group.tested = true;
      group.works = changes >= 1;
      if (group.works) {
        const fname = `tabs-${n + 1}.png`;
        if (await contactSheet(frames, join(outDir, fname), { columns: 2, cellWidth: 560 })) sheets[`tabs${n + 1}`] = fname;
      }
    }

    for (const item of foundWidgets.disclosures.slice(0, 6)) {
      if (item.expanded) continue;
      await page.evaluate((i) => window.__unmakeProbe.center(i), item.regionIndex);
      item.clickError = await clickIdx(item.index);
      await sleep(300);
      item.opens = await page.evaluate((i) => window.__unmakeProbe.isOpen(i), item.index);
      await clickIdx(item.index);
      await sleep(250);
      item.closesAgain = !(await page.evaluate((i) => window.__unmakeProbe.isOpen(i), item.index));
      item.tested = true;
    }

    for (const carousel of foundWidgets.carousels) {
      if (carousel.nextIndex === null) continue;
      await page.evaluate((i) => window.__unmakeProbe.center(i), carousel.index);
      const before = await page.evaluate((i) => window.__unmakeProbe.signature(i), carousel.index);
      await clickIdx(carousel.nextIndex);
      await sleep(450);
      const after = await page.evaluate((i) => window.__unmakeProbe.signature(i), carousel.index);
      carousel.nextButtonWorks = after !== before;
      carousel.tested = true;
    }
  }

  // Strip internal handles before saving
  for (const arr of [foundWidgets.tablists, foundWidgets.disclosures, foundWidgets.carousels]) {
    for (const x of arr) {
      delete x.index;
      delete x.regionIndex;
      delete x.nextIndex;
      for (const t of x.tabs || []) delete t.index;
    }
  }
  // Keep only non-ARIA groups that actually switched content (plus all ARIA tablists)
  foundWidgets.tablists = foundWidgets.tablists.filter((g) => g.kind === 'aria-tablist' || g.works);
  report.widgets = foundWidgets;
  console.log(`${foundWidgets.tablists.length} tab/switch group(s), ${foundWidgets.disclosures.length} accordion(s), ${foundWidgets.carousels.length} carousel(s)`);
} finally {
  await browser.close();
}

report.counts = {
  onLoadAnimations: report.onLoad.length,
  loopingAnimations: report.loops.length,
  scrollTriggeredAnimations: report.scrollTriggered.reduce((s, e) => s + e.total, 0),
  scrollScrubElements: report.scrollScrub.length,
  stickyBarsThatChange: report.stickyBars.filter((b) => hasKeys(b.changesOnScroll)).length,
  hoverResponding: report.hover.filter((h) => hasKeys(h.hover)).length,
  pressResponding: report.hover.filter((h) => h.press && hasKeys(h.press)).length,
  pointerReactiveElements: report.pointerSweep.length,
  tabGroupsWorking: report.widgets.tablists.filter((t) => t.works).length,
  accordionsWorking: report.widgets.disclosures.filter((d) => d.opens).length,
  carouselsWorking: report.widgets.carousels.filter((c) => c.nextButtonWorks).length,
};
report.sheets = sheets;
await writeJson(join(outDir, 'report.json'), report);

// Write concise summary.md
const md = [
  `# Motion & Kinematics Probe`,
  `- URL: ${report.finalUrl} (${viewport.width}x${viewport.height}, reducedMotion=${report.reducedMotion})`,
  '',
  '| Measure | Value |',
  '|---|---|',
  ...Object.entries(report.counts).map(([k, v]) => `| ${k} | ${v} |`),
  '',
];
if (baseline?.counts) {
  md.push(`## Parity vs ${values.against}`, '', '| Measure | Reference | Build | Delta |', '|---|---|---|---|');
  console.log(`\nMotion parity vs ${values.against}:`);
  for (const [k, v] of Object.entries(report.counts)) {
    const refVal = baseline.counts[k] ?? 0;
    const d = v - refVal;
    md.push(`| ${k} | ${refVal} | ${v} | ${d === 0 ? 'match' : d > 0 ? `+${d}` : d} |`);
    if (d !== 0) console.log(`  ${k.padEnd(26)} ref=${refVal} build=${v} (${d > 0 ? '+' : ''}${d})`);
  }
}
await writeFile(join(outDir, 'summary.md'), `${md.join('\n')}\n`, 'utf8');
console.log(`Motion report saved to ${outDir}/report.json`);
