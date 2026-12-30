#!/usr/bin/env node
// Deterministic Zero-Token Project Bootstrapper for unmake-web v4.2 (by Pranav / @pranavk429).
// Defaults to Vite + React + TypeScript + Tailwind (preserves existing Next.js/Astro/Vite projects).
// Vendors exact .woff2 fonts, self-contained SVGs, images, textures, emits modal-safe SmoothScroll.tsx &
// dev-only DevCompareOverlay.tsx (?compare=1 live Split-Wipe / 50% Onion-Skin / 60fps pill),
// and writes .wre/build-plan.json with Clean-Room Architecture strategy for bounded-context assembly.
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { classifyArchitecture } from './lib/adaptive.mjs';
import { fail, readJson, writeJson } from './lib/common.mjs';

const HELP = `Usage: node scaffold.mjs [options]

Zero-token bootstrapper for unmake-web v4.2:
  - Vendors captured fonts, self-contained SVGs, images, and textures into <out>/public/
  - Copies src/styles/fonts.css and src/styles/tokens.css
  - Bootstraps a clean Vite + React + TS + Tailwind starter if <out>/package.json does not exist
  - Emits SmoothScroll.tsx (when Lenis/wheel inertia is detected) & DevCompareOverlay.tsx
  - Writes .wre/build-plan.json

Options:
  --dir <dir>    WRE capture directory (default: .wre)
  --out <dir>    Target project directory (default: .)
  -h, --help     Show this help
`;

const { values } = parseArgs({
  options: {
    dir: { type: 'string', default: '.wre' },
    out: { type: 'string', default: '.' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const wreDir = resolve(values.dir);
const outDir = resolve(values.out);
const sitePath = join(wreDir, 'site.json');
if (!existsSync(sitePath)) fail(`site.json not found in ${wreDir}. Run capture-site.mjs first.`);

const site = await readJson(sitePath, 'site.json');
await mkdir(join(outDir, 'public', 'assets'), { recursive: true });
await mkdir(join(outDir, 'src', 'styles'), { recursive: true });
await mkdir(join(outDir, 'src', 'components'), { recursive: true });
await mkdir(join(outDir, 'src', 'sections'), { recursive: true });

// 1. Vendor fonts, self-contained SVGs, images, textures, and dev reference overlay PNGs
async function copyIfExists(src, dst) {
  if (!existsSync(src)) return false;
  await cp(src, dst, { recursive: true });
  return true;
}

await copyIfExists(join(wreDir, 'assets', 'fonts'), join(outDir, 'public', 'fonts'));
await copyIfExists(join(wreDir, 'assets', 'svgs'), join(outDir, 'public', 'assets', 'svgs'));
await copyIfExists(join(wreDir, 'assets', 'images'), join(outDir, 'public', 'assets', 'images'));
await copyIfExists(join(wreDir, 'assets', 'textures'), join(outDir, 'public', 'assets', 'textures'));

// Copy reference screenshots strictly for dev-only DevCompareOverlay (?compare=1)
await mkdir(join(outDir, 'public', '__wre_ref'), { recursive: true });
if (existsSync(join(wreDir, 'reference', 'desktop.png'))) {
  await copyFile(join(wreDir, 'reference', 'desktop.png'), join(outDir, 'public', '__wre_ref', 'desktop.png'));
}
if (existsSync(join(wreDir, 'reference', 'mobile.png'))) {
  await copyFile(join(wreDir, 'reference', 'mobile.png'), join(outDir, 'public', '__wre_ref', 'mobile.png'));
}
await copyIfExists(join(wreDir, 'reference', 'sections'), join(outDir, 'public', '__wre_ref', 'sections'));

// Copy exact harvested fonts.css & tokens.css
if (existsSync(join(wreDir, 'styles', 'fonts.css'))) {
  await copyFile(join(wreDir, 'styles', 'fonts.css'), join(outDir, 'src', 'styles', 'fonts.css'));
} else {
  await writeFile(join(outDir, 'src', 'styles', 'fonts.css'), '/* Local fonts */\n', 'utf8');
}
if (existsSync(join(wreDir, 'styles', 'tokens.css'))) {
  await copyFile(join(wreDir, 'styles', 'tokens.css'), join(outDir, 'src', 'styles', 'tokens.css'));
} else {
  await writeFile(join(outDir, 'src', 'styles', 'tokens.css'), ':root {}\n', 'utf8');
}

// 2. Emit SmoothScroll.tsx if Lenis/wheel inertia detected
if (site.scroll?.hasLenis) {
  const smoothTsx = `import { type ReactNode, useEffect } from 'react';

export function SmoothScroll({ lerp = 0.1, children }: { lerp?: number; children?: ReactNode }) {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let currentY = window.scrollY;
    let targetY = window.scrollY;
    let raf = 0;
    let active = false;
    let last = performance.now();

    const maxY = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      currentY += (targetY - currentY) * (1 - Math.pow(1 - lerp, dt * 60));
      if (Math.abs(targetY - currentY) < 0.35) {
        window.scrollTo(window.scrollX, Math.round(targetY));
        active = false;
        return;
      }
      window.scrollTo(window.scrollX, currentY);
      raf = requestAnimationFrame(tick);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.defaultPrevented) return;
      let el = e.target instanceof Element ? e.target : null;
      while (el && el !== document.body && el !== document.documentElement) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 1) {
          const canScrollUp = e.deltaY < 0 && el.scrollTop > 0;
          const canScrollDown = e.deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1;
          if (canScrollUp || canScrollDown) return;
        }
        el = el.parentElement;
      }
      e.preventDefault();
      if (!active) {
        currentY = window.scrollY;
        targetY = window.scrollY;
      }
      targetY = Math.max(0, Math.min(maxY(), targetY + e.deltaY));
      if (!active) {
        active = true;
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('wheel', onWheel);
    };
  }, [lerp]);
  return <>{children}</>;
}
`;
  await writeFile(join(outDir, 'src', 'components', 'SmoothScroll.tsx'), smoothTsx, 'utf8');
}

// 3. Emit Dev-Only Live Compare Overlay (?compare=1 — stripped in production builds!)
const isFullPageRef = site.references?.desktopFullPage !== false;
const sectionPlates = (site.sections || []).map((s) => ({
  index: s.index,
  label: String(s.label || `Section ${s.index}`).slice(0, 28),
  src: `/__wre_ref/sections/section-${String(s.index).padStart(2, '0')}.png`,
}));

const devOverlayTsx = `import { useEffect, useState } from 'react';

const IS_FULL_PAGE = ${isFullPageRef};
const SECTION_PLATES: { index: number; label: string; src: string }[] = ${JSON.stringify(sectionPlates)};

/**
 * Dev-only floating Compare Pill for unmake-web v4.2.
 * Enable via ?compare=1 or click the unobtrusive bottom-right pill to toggle
 * Scroll-Synced 50% Onion-Skin or Split-Wipe against the original reference screenshot.
 * Automatically renders nothing in production builds.
 */
export function DevCompareOverlay() {
  const isProd = typeof import.meta !== 'undefined' && Boolean((import.meta as { env?: { PROD?: boolean } }).env?.PROD);
  const [mode, setMode] = useState<'off' | 'onion' | 'wipe'>(() => {
    if (typeof window === 'undefined') return 'off';
    return new URLSearchParams(window.location.search).get('compare') === '1' ? 'onion' : 'off';
  });
  const [wipePct, setWipePct] = useState(50);
  const [plate, setPlate] = useState<string>('/__wre_ref/desktop.png');
  const [fps, setFps] = useState(60);

  useEffect(() => {
    if (isProd) return;
    let raf = 0;
    let frames = 0;
    let last = performance.now();
    const tick = (now: number) => {
      frames++;
      if (now - last >= 600) {
        setFps(Math.min(120, Math.round((frames * 1000) / (now - last))));
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isProd]);

  if (isProd) return null;

  return (
    <>
      {mode !== 'off' && (
        <img
          src={IS_FULL_PAGE ? '/__wre_ref/desktop.png' : plate}
          alt="Reference Overlay"
          style={{
            position: IS_FULL_PAGE ? 'absolute' : 'fixed',
            top: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 1440,
            maxWidth: '100vw',
            height: 'auto',
            pointerEvents: 'none',
            zIndex: 99990,
            opacity: mode === 'onion' ? 0.45 : 1,
            clipPath: mode === 'wipe' ? \`inset(0 \${100 - wipePct}% 0 0)\` : undefined,
          }}
        />
      )}
      <div
        style={{
          position: 'fixed',
          right: 16,
          bottom: 16,
          zIndex: 99999,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 12px',
          borderRadius: 999,
          background: 'rgba(12, 16, 26, 0.82)',
          backdropFilter: 'blur(16px)',
          border: '1px solid rgba(255,255,255,0.14)',
          color: '#f1f5f9',
          font: '500 12px/1 system-ui, sans-serif',
          boxShadow: '0 12px 32px rgba(0,0,0,0.4)',
        }}
      >
        <span style={{ color: '#6ee7b7', fontFamily: 'ui-monospace, monospace' }}>{fps} fps</span>
        {!IS_FULL_PAGE && mode !== 'off' && SECTION_PLATES.length > 0 && (
          <select
            value={plate}
            onChange={(e) => setPlate(e.target.value)}
            style={{
              background: 'rgba(255,255,255,0.08)',
              color: '#e2e8f0',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: 999,
              padding: '3px 8px',
              fontSize: 11,
            }}
          >
            <option value="/__wre_ref/desktop.png">Top plate</option>
            {SECTION_PLATES.map((p) => (
              <option key={p.index} value={p.src}>Sec {p.index}: {p.label}</option>
            ))}
          </select>
        )}
        {mode === 'wipe' && (
          <input
            type="range"
            min={0}
            max={100}
            value={wipePct}
            onChange={(e) => setWipePct(Number(e.target.value))}
            style={{ width: 90, accentColor: '#38bdf8' }}
          />
        )}
        <button
          type="button"
          onClick={() => setMode((m) => (m === 'off' ? 'onion' : m === 'onion' ? 'wipe' : 'off'))}
          style={{
            border: 0,
            background: mode === 'off' ? 'rgba(255,255,255,0.1)' : 'rgba(56,189,248,0.25)',
            color: mode === 'off' ? '#e2e8f0' : '#7dd3fc',
            padding: '4px 10px',
            borderRadius: 999,
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          {mode === 'off' ? 'Compare' : \`Compare: \${mode}\`}
        </button>
      </div>
    </>
  );
}
`;
await writeFile(join(outDir, 'src', 'components', 'DevCompareOverlay.tsx'), devOverlayTsx, 'utf8');

// 4. Bootstrap Vite + React + TypeScript + Tailwind starter if no host package.json exists
const hasHostProject = existsSync(join(outDir, 'package.json'));
if (!hasHostProject) {
  await writeJson(join(outDir, 'package.json'), {
    name: 'unmade-site',
    private: true,
    version: '0.1.0',
    type: 'module',
    scripts: {
      dev: 'vite --host 127.0.0.1',
      build: 'tsc --noEmit && vite build',
      preview: 'vite preview --host 127.0.0.1',
    },
    dependencies: {
      react: '^19.0.0',
      'react-dom': '^19.0.0',
    },
    devDependencies: {
      '@tailwindcss/vite': '^4.1.0',
      '@types/react': '^19.0.0',
      '@types/react-dom': '^19.0.0',
      '@vitejs/plugin-react': '^4.4.0',
      tailwindcss: '^4.1.0',
      typescript: '^5.8.0',
      vite: '^6.3.0',
    },
  });

  await writeFile(
    join(outDir, 'vite.config.ts'),
    `import tailwindcss from '@tailwindcss/vite';\nimport react from '@vitejs/plugin-react';\nimport { defineConfig } from 'vite';\n\nexport default defineConfig({\n  plugins: [react(), tailwindcss()],\n});\n`,
    'utf8',
  );

  await writeJson(join(outDir, 'tsconfig.json'), {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      jsx: 'react-jsx',
      strict: true,
      noEmit: true,
      skipLibCheck: true,
    },
    include: ['src'],
  });

  await writeFile(
    join(outDir, 'index.html'),
    `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>${String(site.title || 'Rebuilt Site').replace(/</g, '&lt;')}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n`,
    'utf8',
  );

  await writeFile(
    join(outDir, 'src', 'styles', 'globals.css'),
    `@import "tailwindcss";\n@import "./fonts.css";\n@import "./tokens.css";\n\nhtml, body {\n  margin: 0;\n  padding: 0;\n  background: ${site.pageBackground || '#080b12'};\n  overflow-x: clip;\n}\n`,
    'utf8',
  );

  await writeFile(
    join(outDir, 'src', 'main.tsx'),
    `import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport './styles/globals.css';\nimport App from './App';\n\ncreateRoot(document.getElementById('root')!).render(\n  <StrictMode>\n    <App />\n  </StrictMode>,\n);\n`,
    'utf8',
  );

  await writeFile(
    join(outDir, 'src', 'App.tsx'),
    `import { DevCompareOverlay } from './components/DevCompareOverlay';\n\nexport default function App() {\n  return (\n    <div style={{ position: 'relative' }}>\n      {/* Mount assembled sections in .wre/build-plan.json order */}\n      <DevCompareOverlay />\n    </div>\n  );\n}\n`,
    'utf8',
  );
}

// 5. Write .wre/build-plan.json for bounded-context section-by-section assembly
const arch = site.architecture || classifyArchitecture(site);
const dynamicByIdx = new Map((site.scroll?.dynamicSections || []).map((d) => [d.sectionIndex, d]));
const buildPlan = {
  version: '4.2',
  sourceUrl: site.sourceUrl,
  title: site.title,
  stack: hasHostProject ? 'host-preserved' : 'vite-react-ts-tailwind',
  architecture: {
    strategy: arch.strategy,
    stageFirst: arch.stageFirst,
    independentSectionRebuild: arch.independentSectionRebuild,
    guidance: arch.guidance,
    risks: arch.risks,
  },
  hasSmoothScroll: Boolean(site.scroll?.hasLenis),
  fontsCss: 'src/styles/fonts.css',
  tokensCss: 'src/styles/tokens.css',
  sections: (site.sections || []).map((sec) => {
    const dyn = dynamicByIdx.get(sec.index);
    return {
      index: sec.index,
      label: sec.label,
      selector: sec.selector,
      rect: sec.rect,
      domFile: sec.domFile,
      screenshotFile: sec.screenshotFile,
      dynamicScroll: dyn
        ? {
            storyboardFile: dyn.storyboardFile,
            scrollRange: dyn.scrollRange,
            hasSticky: dyn.hasSticky,
            trackCount: dyn.tracks?.length || 0,
          }
        : null,
      hasCanvas: sec.hasCanvas,
    };
  }),
};

await writeJson(join(wreDir, 'build-plan.json'), buildPlan);
console.log(
  `SCAFFOLDED (${buildPlan.stack}) -> ${outDir} | ${buildPlan.sections.length} section(s) in ${join(wreDir, 'build-plan.json')}`,
);
