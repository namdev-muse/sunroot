// Sunroot v0.4.0 — size sweep screenshots.
// Serves the game dir over local HTTP and captures the menu + gameplay at
// 1280x720, 2560x1080 and 1080x2340 (portrait), plus the complete screen
// and plot select at 1280x720. At 1280x720 it also captures a late-game
// state (plot 12 mid-play), fail states (plot 2 lost late; plot 9 lost
// to the frost), and a three-frame harvest motion sequence (impact ->
// aftermath). Inspect
// every shot by eye: no clipped or overlapping elements, no cut-off
// text, HUD fits. The 1280x720 menu + gameplay shots are also copied
// to docs/screenshots/ for the README.
//
// Run: node tests/screenshots.js (Firefox by default; PW_BROWSER=chromium
// for the headless shell).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'sunroot-size-sweep');
const DOCS_DIR = path.join(GAME_DIR, 'docs', 'screenshots');
const SIZES = [
  { name: '1280x720', width: 1280, height: 720, deviceScaleFactor: 1 },
  { name: '2560x1080', width: 2560, height: 1080, deviceScaleFactor: 0.5 },
  { name: '1080x2340', width: 1080, height: 2340, deviceScaleFactor: 0.5 },
];

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json',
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
  fs.mkdirSync(DOCS_DIR, { recursive: true });
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.deviceScaleFactor,
      timezoneId: 'Asia/Bangkok',
    });
    await context.addInitScript(() => {
      localStorage.setItem('sunroot-save-v1', JSON.stringify({
        version: 1,
        best: {
          1: { score: 1450, turns: 4, time: 21.4, rank: 'S' },
          2: { score: 1750, turns: 9, time: 38.9, rank: 'A' },
        },
        unlocked: 3,
        settings: { volume: 0.8, shake: 1, music: true, sfx: true, flash: true, muted: false, textSize: 'normal', contrast: false },
      }));
    });
    const page = await context.newPage();
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`${size.name} console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`${size.name} pageerror: ${String(err)}`));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
    await page.waitForTimeout(5000); // menu pop-in + demo running
    await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `menu-${size.name}.png`) });
    // Let the capture settle before navigating: a goto racing a
    // Firefox screenshot aborts the capture and logs
    // "Navigated away from page" on the page console (flaky without this).
    await page.waitForTimeout(600);
    // Mid-play gameplay shot: deep-link plot 1, plant + water once so
    // a sprout stands with the HUD up.
    await page.goto(`http://127.0.0.1:${port}/?plot=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
    await page.evaluate(() => {
      window.__sunroot.act({ type: 'plant', crop: 'radish', x: 0, y: 0 });
      window.__sunroot.act({ type: 'water', x: 0, y: 0 });
    });
    await page.waitForTimeout(900);
    await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `gameplay-${size.name}.png`) });
    if (size.name === '1280x720') {
      // Complete screen: autopilot the rest of the par line.
      await page.evaluate(() => window.__sunroot.autopilot(true));
      await page.waitForFunction(() => window.__sunroot.state.phase === 'complete', null, { timeout: 60000 });
      await page.waitForTimeout(800);
      await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `complete-${size.name}.png`) });
      await page.evaluate(() => window.__sunroot.quitToMenu());
      await page.waitForFunction(() => window.__sunroot.state.phase === 'menu', null, { timeout: 5000 });
      await page.click('#btn-plots');
      await page.waitForFunction(() => !document.getElementById('plots').classList.contains('hidden'), null, { timeout: 5000 });
      await page.waitForTimeout(1500);
      await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `plots-${size.name}.png`) });
      // Let the capture settle before navigating: a goto racing a
      // Firefox screenshot aborts the capture and logs
      // "Navigated away from page" on the page console.
      await page.waitForTimeout(600);
      // Late game: plot 12 mid-play — replay the first 10 actions
      // of the solver par line (deterministic; the in-browser
      // autopilot solve on L12 takes seconds per step, so it would
      // still be on turn 1 at capture time). Turn 10, 1/5 orders,
      // frost in 10, scorch in 6.
      await page.goto(`http://127.0.0.1:${port}/?plot=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
      await page.evaluate(() => {
        const path = [
          { type: 'plant', crop: 'radish', x: 2, y: 1 },
          { type: 'plant', crop: 'pumpkin', x: 3, y: 2 },
          { type: 'water', x: 2, y: 2 },
          { type: 'water', x: 2, y: 2 },
          { type: 'plant', crop: 'radish', x: 2, y: 3 },
          { type: 'plant', crop: 'pumpkin', x: 1, y: 2 },
          { type: 'water', x: 2, y: 2 },
          { type: 'harvest', x: 2, y: 1 },
          { type: 'plant', crop: 'pumpkin', x: 2, y: 1 },
          { type: 'water', x: 2, y: 2 },
        ];
        for (const a of path) window.__sunroot.act(a);
      });
      // Let the replay's pops fade (1.9s life) so the shot shows the
      // garden state, not a pile of overlapping pop text.
      await page.waitForTimeout(2100);
      await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `late-game-${size.name}.png`) });
      await page.waitForTimeout(600);
      // Fail state: plot 2 waited out past its first deadline.
      await page.goto(`http://127.0.0.1:${port}/?plot=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
      for (let i = 0; i < 7; i++) await page.evaluate(() => window.__sunroot.act({ type: 'wait' }));
      await page.waitForFunction(() => window.__sunroot.state.phase === 'gameover', null, { timeout: 10000 });
      await page.waitForTimeout(500);
      await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `fail-${size.name}.png`) });
      await page.waitForTimeout(600);
      // Frost fail: plot 9, solver par line reordered — the
      // pumpkin is harvested at turn 13, then the last radish is
      // left standing and the run waits out to turn 16, the frost
      // turn (win beats frost, so the radish must stay unharvested;
      // frost beats late, so the R(15) order does not kill it first).
      await page.goto(`http://127.0.0.1:${port}/?plot=9`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
      await page.evaluate(() => {
        const path = [
          { type: 'plant', crop: 'radish', x: 2, y: 3 },
          { type: 'plant', crop: 'radish', x: 1, y: 4 },
          { type: 'water', x: 1, y: 4 },
          { type: 'water', x: 1, y: 4 },
          { type: 'harvest', x: 1, y: 4 },
          { type: 'plant', crop: 'pumpkin', x: 1, y: 4 },
          { type: 'plant', crop: 'pumpkin', x: 3, y: 4 },
          { type: 'water', x: 2, y: 4 },
          { type: 'water', x: 2, y: 4 },
          { type: 'water', x: 2, y: 4 },
          { type: 'water', x: 2, y: 4 },
          { type: 'harvest', x: 1, y: 4 },
          { type: 'harvest', x: 3, y: 4 },
          { type: 'wait' },
          { type: 'wait' },
          { type: 'wait' },
        ];
        for (const a of path) window.__sunroot.act(a);
      });
      await page.waitForFunction(() => window.__sunroot.state.phase === 'gameover', null, { timeout: 10000 });
      await page.waitForTimeout(500);
      await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `frost-fail-${size.name}.png`) });
      await page.waitForTimeout(600);
      // Harvest motion sequence: impact -> aftermath, 3 frames.
      await page.goto(`http://127.0.0.1:${port}/?plot=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
      await page.evaluate(() => {
        window.__sunroot.act({ type: 'plant', crop: 'radish', x: 0, y: 0 });
        window.__sunroot.act({ type: 'water', x: 0, y: 0 });
        window.__sunroot.act({ type: 'water', x: 0, y: 0 });
        window.__sunroot.act({ type: 'harvest', x: 0, y: 0 });
      });
      await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `motion-harvest-1-${size.name}.png`) });
      await page.waitForTimeout(200);
      await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `motion-harvest-2-${size.name}.png`) });
      await page.waitForTimeout(300);
      await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, `motion-harvest-3-${size.name}.png`) });
      await page.waitForTimeout(600);
    }
    console.log(`size-sweep: ${size.name} captured`);
    await context.close();
  }
  for (const name of ['menu-1280x720.png', 'gameplay-1280x720.png']) {
    fs.copyFileSync(path.join(SHOTS_DIR, name), path.join(DOCS_DIR, name));
  }
  console.log(`size-sweep: docs copies written to ${DOCS_DIR}`);
  if (errors.length > 0) {
    console.error('size-sweep: console/page errors:');
    for (const e of errors) console.error('  ' + e);
    throw new Error(`${errors.length} console/page error(s)`);
  }
  console.log(`size-sweep: PASS — shots in ${SHOTS_DIR} — INSPECT BY EYE at all 3 sizes (no clipped/overlapping elements)`);
} catch (err) {
  console.error('size-sweep: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
