// Warm Persistent Chromium Daemon (connectOverCDP + --use-mock-keychain)
// and isolated BrowserContext lifecycle for unmake-web v4.0 (by Pranav / @pranavk429).
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { fail, sleep } from './common.mjs';

const UID = typeof process.getuid === 'function' ? process.getuid() : 'user';
const DAEMON_STATE_PATH = join(tmpdir(), `unmake-web-daemon-${UID}.json`);
const DAEMON_IDLE_MS = Number(process.env.UNMAKE_DAEMON_IDLE_MS) || 10 * 60 * 1000;

export const DAEMON_BASE_ARGS = [
  '--headless=new',
  '--hide-scrollbars',
  '--remote-debugging-address=127.0.0.1',
  '--no-first-run',
  '--no-default-browser-check',
  '--use-mock-keychain',
  '--password-store=basic',
  '--disable-background-networking',
  '--disable-renderer-backgrounding',
  '--use-gl=angle',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
];

function getPlatformCacheRoots(platform) {
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH];
  if (platform === 'darwin') roots.push(join(homedir(), 'Library', 'Caches', 'ms-playwright'));
  else if (platform === 'win32') roots.push(join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ms-playwright'));
  else roots.push(join(homedir(), '.cache', 'ms-playwright'));
  return [...new Set(roots.filter(Boolean))];
}

function getPlatformRelPaths(platform, arch) {
  if (platform === 'darwin') {
    const arm = [
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      'chrome-headless-shell-mac-arm64/chrome-headless-shell',
    ];
    const x64 = [
      'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      'chrome-headless-shell-mac-x64/chrome-headless-shell',
    ];
    return arch === 'arm64' ? [...new Set([...arm, ...x64])] : x64;
  }
  if (platform === 'win32') {
    return ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-headless-shell-win64/chrome-headless-shell.exe'];
  }
  return arch === 'arm64'
    ? ['chrome-linux-arm64/chrome', 'chrome-headless-shell-linux-arm64/chrome-headless-shell']
    : ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell'];
}

function findCachedPlaywrightChromium(platform = process.platform, arch = process.arch) {
  const rels = getPlatformRelPaths(platform, arch);
  const out = [];
  for (const root of getPlatformCacheRoots(platform)) {
    if (!existsSync(root)) continue;
    let entries = [];
    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }
    const sorted = entries
      .filter((e) => /^chromium(?:_headless_shell)?-\d+$/.test(e))
      .sort((a, b) => {
        const aS = a.includes('headless_shell') ? 1 : 0;
        const bS = b.includes('headless_shell') ? 1 : 0;
        if (aS !== bS) return aS - bS;
        return (Number(b.split('-').pop()) || 0) - (Number(a.split('-').pop()) || 0);
      });
    for (const dir of sorted) {
      for (const rel of rels) {
        const full = join(root, dir, rel);
        if (existsSync(full)) out.push({ label: `ms-playwright (${dir})`, executablePath: full });
      }
    }
  }
  return out;
}

function findSystemBrowsers(platform = process.platform) {
  let paths = [];
  if (platform === 'darwin') {
    paths = [
      ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'macOS Google Chrome'],
      ['/Applications/Chromium.app/Contents/MacOS/Chromium', 'macOS Chromium'],
      ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', 'macOS Brave'],
    ];
  } else if (platform === 'win32') {
    const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
    paths = [
      [join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), 'Windows Chrome'],
      [join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), 'Windows Edge'],
    ];
  } else {
    paths = [
      ['/usr/bin/chromium', 'Linux Chromium'],
      ['/usr/bin/google-chrome', 'Linux Google Chrome'],
    ];
  }
  return paths.filter(([p]) => existsSync(p)).map(([executablePath, label]) => ({ label, executablePath }));
}

export function findExecutablePath() {
  const envBin = process.env.UNMAKE_CHROMIUM || process.env.PW_CHROMIUM;
  if (envBin && existsSync(envBin)) return envBin;
  try {
    const pwExec = chromium.executablePath();
    if (pwExec && existsSync(pwExec)) return pwExec;
  } catch {}
  const cached = findCachedPlaywrightChromium();
  if (cached.length > 0) return cached[0].executablePath;
  const sys = findSystemBrowsers();
  if (sys.length > 0) return sys[0].executablePath;
  return null;
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address()?.port || 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function probeCdpPort(port, timeoutMs = 300) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: ac.signal });
    if (!r.ok) return null;
    const data = await r.json();
    return data?.webSocketDebuggerUrl ? { wsEndpoint: data.webSocketDebuggerUrl, browser: data.Browser } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function readDaemonState() {
  if (!existsSync(DAEMON_STATE_PATH)) return null;
  try {
    const s = JSON.parse(await readFile(DAEMON_STATE_PATH, 'utf8'));
    return s && typeof s.port === 'number' && typeof s.pid === 'number' ? s : null;
  } catch {
    return null;
  }
}

export async function getDaemonStatus() {
  const st = await readDaemonState();
  if (!st) return { running: false, port: null, pid: null, wsEndpoint: null };
  const probe = await probeCdpPort(st.port, 300);
  if (!probe) return { running: false, port: st.port, pid: st.pid, wsEndpoint: null };
  return { running: true, port: st.port, pid: st.pid, wsEndpoint: probe.wsEndpoint, browser: probe.browser };
}

export async function shutdownDaemon() {
  const st = await readDaemonState();
  if (st) {
    for (const pid of [st.watchdogPid, st.pid]) {
      if (typeof pid === 'number' && pid > 1) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {}
      }
    }
    if (st.port) {
      const end = Date.now() + 2000;
      while (Date.now() < end) {
        if (!(await probeCdpPort(st.port, 150))) break;
        await sleep(50);
      }
      if (typeof st.pid === 'number' && st.pid > 1) {
        try {
          process.kill(st.pid, 'SIGKILL');
        } catch {}
      }
    }
    if (st.profileDir && st.profileDir.startsWith(tmpdir())) {
      await rm(st.profileDir, { recursive: true, force: true }).catch(() => {});
    }
  }
  await unlink(DAEMON_STATE_PATH).catch(() => {});
}

function spawnIdleWatchdog(chromePid, port, profileDir, statePath, idleMs) {
  const code = `
    const fs = require('node:fs');
    let lastActive = Date.now();
    function stop() {
      try { process.kill(${chromePid}, 'SIGTERM'); } catch {}
      try { fs.rmSync(${JSON.stringify(profileDir)}, { recursive: true, force: true }); } catch {}
      try { fs.unlinkSync(${JSON.stringify(statePath)}); } catch {}
      process.exit(0);
    }
    setInterval(async () => {
      try { process.kill(${chromePid}, 0); } catch { return stop(); }
      try {
        const r = await fetch('http://127.0.0.1:${port}/json/list');
        if (!r.ok) return stop();
        const list = await r.json();
        if (list.some((t) => t.type === 'page' && t.url && t.url !== 'about:blank')) lastActive = Date.now();
        else if (Date.now() - lastActive > ${Math.max(15000, idleMs)}) return stop();
      } catch { return stop(); }
    }, 20000);
  `;
  const child = spawn(process.execPath, ['-e', code], { detached: true, stdio: 'ignore' });
  child.unref();
  return child.pid;
}

export function buildDaemonArgs(execPath, port, profileDir, { platform = process.platform, swiftshader = false } = {}) {
  const isHeadlessShell = /headless[_-]shell/i.test(String(execPath || ''));
  const args = DAEMON_BASE_ARGS.map((flag) => (flag === '--headless=new' && isHeadlessShell ? '--headless' : flag));
  if (platform === 'linux') {
    args.push('--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader');
    if (swiftshader || process.env.CI || !existsSync('/dev/dri')) {
      args.push('--use-angle=swiftshader');
    }
  } else if (swiftshader) {
    args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  }
  args.push(`--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, 'about:blank');
  return args;
}

async function spawnAndProbeDaemon(execPath, port, profileDir, swiftshader) {
  const args = buildDaemonArgs(execPath, port, profileDir, { swiftshader });
  const child = spawn(execPath, args, { detached: true, stdio: 'ignore' });
  let exited = false;
  child.once('exit', () => {
    exited = true;
  });
  child.unref();

  const end = Date.now() + 8000;
  let probe = null;
  while (Date.now() < end) {
    if (exited) break;
    probe = await probeCdpPort(port, 250);
    if (probe) break;
    await sleep(60);
  }
  if (!probe) {
    try {
      process.kill(child.pid, 'SIGKILL');
    } catch {}
    return null;
  }
  return { child, probe };
}

async function startDaemon() {
  const execPath = findExecutablePath();
  if (!execPath) return null;
  const port = await getFreePort();
  const profileDir = join(tmpdir(), `unmake-web-profile-${UID}-${process.pid}-${Date.now()}`);
  await mkdir(profileDir, { recursive: true });

  let launched = await spawnAndProbeDaemon(execPath, port, profileDir, false);
  if (!launched) {
    launched = await spawnAndProbeDaemon(execPath, port, profileDir, true);
  }
  if (!launched) {
    rmSync(profileDir, { recursive: true, force: true });
    return null;
  }

  const { child, probe } = launched;
  const watchdogPid = spawnIdleWatchdog(child.pid, port, profileDir, DAEMON_STATE_PATH, DAEMON_IDLE_MS);
  const state = { pid: child.pid, watchdogPid, port, wsEndpoint: probe.wsEndpoint, profileDir, startedAt: Date.now() };
  await writeFile(DAEMON_STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return state;
}

export async function launchBrowser(extraArgs = []) {
  const execPath = findExecutablePath();
  const baseArgs = [
    '--hide-scrollbars',
    '--use-mock-keychain',
    '--password-store=basic',
    '--use-gl=angle',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    ...extraArgs,
  ];
  try {
    return await chromium.launch({ headless: true, args: baseArgs, ...(execPath ? { executablePath: execPath } : {}) });
  } catch (err) {
    try {
      return await chromium.launch({
        headless: true,
        args: [...baseArgs, '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        ...(execPath ? { executablePath: execPath } : {}),
      });
    } catch {
      fail(`Could not launch Chromium: ${err.message}`);
    }
  }
}

export async function acquireBrowserContext({
  viewport = { width: 1440, height: 900 },
  deviceScaleFactor = 1,
  colorScheme,
  ephemeral = false,
} = {}) {
  const disableDaemon = Boolean(ephemeral || process.env.UNMAKE_NO_DAEMON === '1');
  const ctxOpts = { viewport, deviceScaleFactor, ...(colorScheme ? { colorScheme } : {}) };

  if (!disableDaemon) {
    let st = await getDaemonStatus();
    if (!st.running) {
      const started = await startDaemon();
      if (started) st = { running: true, wsEndpoint: started.wsEndpoint };
    }
    if (st.running && st.wsEndpoint) {
      try {
        const browser = await chromium.connectOverCDP(st.wsEndpoint, { timeout: 3000 });
        const context = await browser.newContext(ctxOpts);
        const page = await context.newPage();
        let released = false;
        return {
          browser,
          context,
          page,
          isDaemon: true,
          async release() {
            if (released) return;
            released = true;
            await context.close().catch(() => {});
            await browser.close().catch(() => {});
          },
        };
      } catch {}
    }
  }

  const browser = await launchBrowser();
  const context = await browser.newContext(ctxOpts);
  const page = await context.newPage();
  let released = false;
  return {
    browser,
    context,
    page,
    isDaemon: false,
    async release() {
      if (released) return;
      released = true;
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
    },
  };
}
