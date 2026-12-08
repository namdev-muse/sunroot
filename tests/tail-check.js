// Sunroot v0.3.0 — tail check: the short deep-link / a11y /
// portrait / HUD-overflow tail of render-check.js, split out so it
// runs in ~2 minutes on its own. (Long swiftshader sessions stall on
// fresh-page boots / repeat navigations, so the tail proves in
// isolation what it covers: deep links, a11y toggles, portrait fit,
// HUD overflow at 1280x720.)
// Run: node tests/tail-check.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'sunroot-tail-check');

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../copperdeep/node_modules/playwright-core',
    '../../neon-pivot/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in sunroot, copperdeep and neon-pivot node_modules)');
}

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
async function shot(page, name) {
  await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, name) });
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'firefox';
const errors = [];
let browser;
try {
  if (PW_BROWSER === 'firefox') {
    browser = await firefox.launch({ args: ['--no-sandbox'] });
  } else {
    const executablePath = findHeadlessShell();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    });
  }
  fs.mkdirSync(SHOTS_DIR, { recursive: true });

  // Deep links (fresh page, URL param only — NOT in the player UI).
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const plot2 = await context.newPage();
  plot2.on('console', (msg) => { if (msg.type() === 'error') errors.push(`plot2 console: ${msg.text()}`); });
  plot2.on('pageerror', (err) => errors.push(`plot2 pageerror: ${String(err)}`));
  await plot2.goto(`http://127.0.0.1:${port}/?plot=2&unlock=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await plot2.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await plot2.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('deep link ?plot=2&unlock=1 opens plot 2 from a fresh save', await plot2.evaluate(() => window.__sunroot.info().plotId === 2));
  check('plot 2 shows 2 orders and 3 seed packets', await plot2.evaluate(() => {
    const i = window.__sunroot.info();
    return i.orders.length === 2 && i.seeds.radish === 1 && i.seeds.carrot === 1 && i.seeds.pumpkin === 1;
  }));
  const click2 = await plot2.evaluate(() => window.__sunroot.cellScreen(0, 1));
  await plot2.mouse.click(click2.x, click2.y);
  await plot2.waitForFunction(() => window.__sunroot.info().turns === 1, null, { timeout: 5000 });
  check('real click plants the radish on plot 2 (turn spent)', await plot2.evaluate(() => {
    const p = window.__sunroot.info().plots.find((q) => q.x === 0 && q.y === 1);
    return p && p.crop === 'radish';
  }));
  await shot(plot2, 'plot2-1280x720.png');
  await plot2.close();

  const unlock = await context.newPage();
  unlock.on('console', (msg) => { if (msg.type() === 'error') errors.push(`unlock console: ${msg.text()}`); });
  unlock.on('pageerror', (err) => errors.push(`unlock pageerror: ${String(err)}`));
  await unlock.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await unlock.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  check('deep link ?unlock=1 unlocks all 12 plots', await unlock.evaluate(() => window.__sunroot.save.unlocked === 12));
  await unlock.evaluate(() => window.__sunroot.startPlot(3));
  check('plot 3 shows 2 orders (radish + pumpkin)', await unlock.evaluate(() => {
    const i = window.__sunroot.info();
    return i.orders.length === 2 && i.orders[0].crop === 'radish' && i.orders[1].crop === 'pumpkin';
  }));
  await shot(unlock, 'plot3-1280x720.png');
  await unlock.close();

  // Accessibility toggles: apply + persist (via the menu settings).
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`a11y console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`a11y pageerror: ${String(err)}`));
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page.click('#btn-settings');
  await page.waitForFunction(() => !document.getElementById('settings').classList.contains('hidden'), null, { timeout: 5000 });
  await page.evaluate(() => { document.getElementById('set-flash').click(); });
  check('flash toggle applies to the body', await page.evaluate(() => window.__sunroot.feel().flashEnabled === false));
  await page.evaluate(() => { document.getElementById('set-textlarge').click(); });
  check('text size applies to the body', await page.evaluate(() => document.body.classList.contains('text-large')));
  check('a11y toggles persist in the save', await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('sunroot-save-v1') || '{}');
    return saved.settings && saved.settings.flash === false && saved.settings.textSize === 'large';
  }));
  await page.evaluate(() => { document.getElementById('set-flash').click(); document.getElementById('set-textlarge').click(); });
  await page.close();

  // Portrait: the garden frames and the HUD fits the viewport.
  const portrait = await context.newPage();
  portrait.on('console', (msg) => { if (msg.type() === 'error') errors.push(`portrait console: ${msg.text()}`); });
  portrait.on('pageerror', (err) => errors.push(`portrait pageerror: ${String(err)}`));
  await portrait.setViewportSize({ width: 500, height: 900 });
  await portrait.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await portrait.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await portrait.waitForTimeout(1500);
  check('portrait menu fits (no horizontal scroll)', await portrait.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check('portrait menu is legible at 500px wide (title visible)', await portrait.evaluate(() => {
    const el = document.querySelector('h1');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width <= window.innerWidth && r.height > 0;
  }));
  await portrait.evaluate(() => window.__sunroot.startPlot(1));
  await portrait.waitForTimeout(1200);
  check('portrait HUD fits (no horizontal scroll while playing)', await portrait.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check('portrait market board clears the tool bar (no overlap)', await portrait.evaluate(() => {
    const board = document.getElementById('market-board').getBoundingClientRect();
    const bar = document.getElementById('tool-bar').getBoundingClientRect();
    return board.bottom <= bar.top + 1;
  }), await portrait.evaluate(() => {
    const board = document.getElementById('market-board').getBoundingClientRect();
    const bar = document.getElementById('tool-bar').getBoundingClientRect();
    return JSON.stringify({ boardBottom: board.bottom, barTop: bar.top });
  }));
  await shot(portrait, 'gameplay-portrait.png');
  await portrait.close();

  // Desktop HUD overflow: with a two-order board the header wraps
  // inside the viewport (eye-inspection finds).
  const wide = await context.newPage();
  wide.on('console', (msg) => { if (msg.type() === 'error') errors.push(`wide console: ${msg.text()}`); });
  wide.on('pageerror', (err) => errors.push(`wide pageerror: ${String(err)}`));
  await wide.setViewportSize({ width: 1280, height: 720 });
  await wide.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await wide.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await wide.evaluate(() => window.__sunroot.startPlot(3));
  await wide.waitForTimeout(1200);
  check('1280x720 HUD overflows inside the viewport (2-order board wraps)', await wide.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check('HUD tracks crops + water (M3 readout)', await wide.evaluate(() =>
    document.getElementById('hud-crops').textContent.includes('Crops') &&
    document.getElementById('hud-water').textContent.includes('Water')));
  check('market board does not cover the Pause button', await wide.evaluate(() => {
    const board = document.getElementById('market-board').getBoundingClientRect();
    const pause = document.getElementById('btn-pause').getBoundingClientRect();
    return board.top >= pause.bottom - 1;
  }), await wide.evaluate(() => {
    const board = document.getElementById('market-board').getBoundingClientRect();
    const pause = document.getElementById('btn-pause').getBoundingClientRect();
    return JSON.stringify({ boardTop: board.top, pauseBottom: pause.bottom });
  }));
  await shot(wide, 'hud-1280x720.png');
  await wide.close();
  await context.close();

  console.log(`\ntail-check: ${passed} passed, ${failed} failed; ${errors.length} console/page errors`);
  if (errors.length) console.error(errors.join('\n'));
  if (failed > 0 || errors.length > 0) process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.close();
}
