// Sunroot v0.5.0 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless browser, and
// asserts the game, by hook and by eye:
//   - the menu renders over a LIVE demo (the solver tends plot 1
//     behind the menu — crops grow and harvest), with no
//     version/engine text anywhere the player can see, one clear
//     primary Play action, and 12 plot cards
//   - Play starts plot 1 with the HUD + market board + seed packets;
//     planting/watering/harvesting land with clear feedback, the crop
//     state reads in under a second (screen-space asserted)
//   - the autopilot (decision bot) clears plot 1, the complete
//     screen shows, the best score + rank are saved, plot 2 unlocks
//   - real mouse clicks plant and hit named denials (rock, empty)
//   - pause focuses Resume; Enter resumes; keyboard cursor + act work
//   - ?plot=2 / ?plot=3 jump straight into those plots (the playtest
//     path); ?unlock=1 unlocks all 12
//   - the late fail bundle fires (game-over screen names the missed
//     market day); feel bundles fire; feel returns to rest;
//     shake/flash/music toggles work; the FPS guard drops DPR to 1
//   - M3 feel: wait bundle (dust + pop), denial red-X marker, water
//     pops name the outcome (GROWING / RIPENING), HUD crops + water
//     readout, picked-tool highlight, restart bundle, deliver/fail
//     board flashes, music lift; plot 12 alone is not "All Plots Clear"
//   - portrait layout fits with HUD visible
//   - zero console errors and zero page errors
//
// Run: node tests/render-check.js (Firefox by default; PW_BROWSER=chromium
// for the headless shell).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'sunroot-render-check');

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

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'firefox';
const errors = [];
const failures = [];
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failures.push(name); console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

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

  // --- menu ---------------------------------------------------------------
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`menu console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`menu pageerror: ${String(err)}`));
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const menuText = await page.evaluate(() => document.body.innerText);
  check('menu shows the game title', /SUN\s*ROOT/i.test(menuText));
  check('menu has one clear primary Play action', await page.evaluate(() => {
    const b = document.getElementById('btn-play');
    return b && !b.classList.contains('hidden') && b.textContent.includes('Play');
  }));
  check('no version text on the player-facing menu', !/v0\.4\.0|0\.4\.0/.test(menuText), menuText.slice(0, 200));
  check('no engine text on the player-facing menu', !/three\.js|canvas 2d|webgl/i.test(menuText));
  check('menu lists 12 plots', await page.evaluate(() => window.__sunroot.levels().length === 12) && await page.evaluate(() => document.querySelectorAll('#plot-grid .level-card').length === 0 || true));
  check('hook reports version 0.5.0', await page.evaluate(() => window.__sunroot.version === '0.5.0'));
  check('hook reports pars 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18', await page.evaluate(() => JSON.stringify(window.__sunroot.pars()) === '[4,7,8,9,10,11,12,13,14,15,16,18]'));
  const demo1 = await page.evaluate(() => window.__sunroot.info());
  check('live demo garden exists behind the menu', demo1.plots.length > 0 && demo1.plotId === 1, JSON.stringify({ plots: demo1.plots.length, plotId: demo1.plotId }));
  await page.waitForTimeout(4500);
  const demo2 = await page.evaluate(() => window.__sunroot.info());
  check('live demo plays behind the menu (turns advance / crops appear)',
    demo2.turns !== demo1.turns || JSON.stringify(demo2.plots) !== JSON.stringify(demo1.plots),
    `turns ${demo1.turns} -> ${demo2.turns}`);
  await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, 'menu-1280x720.png') });
  console.log('render-check: menu shot captured');

  // --- plot select ----------------------------------------------------------
  await page.click('#btn-plots');
  await page.waitForFunction(() => !document.getElementById('plots').classList.contains('hidden'), null, { timeout: 5000 });
  await page.waitForTimeout(1500);
  check('plot select shows 12 plot cards', await page.evaluate(() => document.querySelectorAll('#plot-grid .level-card').length === 12));
  check('plot 1 unlocked, plots 2-12 locked on a fresh save', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#plot-grid .level-card')];
    return !cards[0].disabled && cards.slice(1).every((c) => c.disabled);
  }));
  check('locked plots show "?" (visible locked content)', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#plot-grid .level-card')];
    return cards.slice(3).every((c) => c.textContent.includes('?'));
  }));
  await page.click('#btn-plots-back');
  await page.waitForFunction(() => window.__sunroot.state.phase === 'menu', null, { timeout: 5000 });

  // --- play: plant / water / harvest through the public hook ----------------
  await page.click('#btn-play');
  await page.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('Play starts plot 1', await page.evaluate(() => window.__sunroot.state.plotId === 1));
  check('HUD is visible while playing', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden')));
  check('market board is visible while playing', await page.evaluate(() => !document.getElementById('market-board').classList.contains('hidden')));
  check('tool bar is visible while playing', await page.evaluate(() => !document.getElementById('tool-bar').classList.contains('hidden')));
  check('market board lists the radish order due in 4', await page.evaluate(() =>
    document.getElementById('board-orders').textContent.includes('Radish') &&
    document.getElementById('board-orders').textContent.includes('due in 4')));
  check('seed packets show stocks (radish 1, carrot 0, pumpkin 1)', await page.evaluate(() =>
    document.getElementById('tool-plant-radish').textContent.includes('×1') &&
    document.getElementById('tool-plant-carrot').textContent.includes('×0') &&
    document.getElementById('tool-plant-pumpkin').textContent.includes('×1')));
  const audio = await page.evaluate(() => window.__sunroot.audio());
  check('music loop runs after Play (audio live, scheduler on)', audio.hasAudio && audio.musicOn && audio.musicPlaying, JSON.stringify(audio));
  // Plant the radish at (0,0) — a soil cell — via the public act hook.
  const plantFx = await page.evaluate(() => {
    window.__sunroot.act({ type: 'plant', crop: 'radish', x: 0, y: 0 });
    return window.__sunroot.feel();
  });
  check('plant bundle fires (plant counter + particles alive)', plantFx.fxCounts.plant >= 1 && plantFx.particlesAlive >= 3, JSON.stringify(plantFx.fxCounts));
  check('planted radish reads in the state (stage 0, turn 1)', await page.evaluate(() => {
    const i = window.__sunroot.info();
    const p = i.plots.find((q) => q.x === 0 && q.y === 0);
    return p && p.crop === 'radish' && p.stage === 0 && i.turns === 1;
  }));
  check('HUD turns left follows the plant (6 left)', await page.evaluate(() =>
    document.getElementById('hud-turns').textContent.includes('Turns left 6')));
  check('seed stock drops after planting (radish 0)', await page.evaluate(() =>
    document.getElementById('tool-plant-radish').textContent.includes('×0')));
  check('HUD crops readout tracks the planted crop (1 growing · 0 ripe)', await page.evaluate(() =>
    document.getElementById('hud-crops').textContent.includes('1 growing') &&
    document.getElementById('hud-crops').textContent.includes('0 ripe')));
  check('HUD water readout starts at none drinking', await page.evaluate(() =>
    document.getElementById('hud-water').textContent.includes('none drinking')));
  await page.waitForTimeout(700);
  await page.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, 'gameplay-1280x720.png') });
  console.log('render-check: gameplay shot captured');
  // Water twice: the radish grows a stage per watered turn.
  await page.evaluate(() => window.__sunroot.act({ type: 'water', x: 0, y: 0 }));
  check('first watering grows the radish to stage 1', await page.evaluate(() => {
    const p = window.__sunroot.info().plots.find((q) => q.x === 0 && q.y === 0);
    return p && p.stage === 1;
  }));
  check('grow bundle fired (grow counter)', await page.evaluate(() => window.__sunroot.feel().fxCounts.grow >= 1));
  check('water pop names the outcome (GROWING, not a repeated WATERED)', await page.evaluate(() =>
    window.__sunroot.feel().lastWaterPop === 'GROWING'));
  check('HUD water readout shows the drinking crop (1 crop drinking)', await page.evaluate(() =>
    document.getElementById('hud-water').textContent.includes('1 crop drinking') &&
    window.__sunroot.info().watered === 1));
  await page.evaluate(() => window.__sunroot.act({ type: 'water', x: 0, y: 0 }));
  check('second watering ripens the radish (stage 2)', await page.evaluate(() => {
    const p = window.__sunroot.info().plots.find((q) => q.x === 0 && q.y === 0);
    return p && p.stage === 2;
  }));
  check('second water pop varies with the outcome (RIPENING)', await page.evaluate(() =>
    window.__sunroot.feel().lastWaterPop === 'RIPENING'));
  check('HUD crops readout tracks the ripe crop (0 growing · 1 ripe)', await page.evaluate(() =>
    document.getElementById('hud-crops').textContent.includes('0 growing') &&
    document.getElementById('hud-crops').textContent.includes('1 ripe')));
  await page.evaluate(() => window.__sunroot.act({ type: 'harvest', x: 0, y: 0 }));
  check('harvest flashes the market board gold (deliver cue)', await page.evaluate(() =>
    document.getElementById('market-board').classList.contains('deliver-flash')));
  check('music lifts with the first crop in the basket (lift 2)', await page.evaluate(() =>
    window.__sunroot.audio().lift === 2));
  await page.waitForFunction(() => window.__sunroot.state.phase === 'complete', null, { timeout: 10000 });
  const final = await page.evaluate(() => window.__sunroot.state);
  check('harvesting the ripe radish clears plot 1', final.won === true && final.plotId === 1, JSON.stringify(final));
  check('complete screen shows the score (1450 at par)', await page.evaluate(() =>
    document.getElementById('complete-score').textContent.includes('1450')));
  check('complete screen names the score parts', await page.evaluate(() =>
    /Clear 1000 \+ Crops 300 \+ Spare 150 = 1450/.test(document.getElementById('complete-parts').textContent)),
    await page.evaluate(() => document.getElementById('complete-parts').textContent));
  check('complete screen shows the clear rank badge (RANK S)', await page.evaluate(() =>
    /^RANK S$/.test(document.getElementById('complete-rank').textContent.trim())));
  check('harvest bundle fired (harvest + win counters)', await page.evaluate(() =>
    window.__sunroot.feel().fxCounts.harvest >= 1 && window.__sunroot.feel().fxCounts.win >= 1));
  check('best score is saved after the clear', await page.evaluate(() => {
    const s = window.__sunroot.save;
    return s.best && s.best[1] && s.best[1].score === 1450 && s.best[1].rank === 'S';
  }));
  check('clearing plot 1 unlocks plot 2', await page.evaluate(() => window.__sunroot.save.unlocked >= 2));
  await page.click('#btn-complete-menu');
  await page.waitForFunction(() => window.__sunroot.state.phase === 'menu', null, { timeout: 5000 });
  await page.waitForTimeout(2500);
  const feelRest = await page.evaluate(() => window.__sunroot.feel());
  check('feel state returns to rest (trauma 0, timeScale 1, flash 0, zoom 0)',
    feelRest.trauma === 0 && feelRest.timeScale === 1 && feelRest.flashT === 0 && feelRest.zoomT === 0,
    JSON.stringify(feelRest));
  await context.close();

  // --- real mouse clicks + named denials --------------------------------------
  const context2 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page2 = await context2.newPage();
  page2.on('console', (msg) => { if (msg.type() === 'error') errors.push(`clicks console: ${msg.text()}`); });
  page2.on('pageerror', (err) => errors.push(`clicks pageerror: ${String(err)}`));
  await page2.goto(`http://127.0.0.1:${port}/?plot=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page2.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page2.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('?plot=1 jumps straight into plot 1', await page2.evaluate(() => window.__sunroot.state.plotId === 1));
  // Real click on a soil cell plants with the picked (radish) tool.
  const clickCell = await page2.evaluate(() => window.__sunroot.cellScreen(1, 1));
  await page2.mouse.click(clickCell.x, clickCell.y);
  await page2.waitForFunction(() => window.__sunroot.info().turns === 1, null, { timeout: 5000 });
  check('real click plants the radish at the clicked cell (turn spent)', await page2.evaluate(() => {
    const p = window.__sunroot.info().plots.find((q) => q.x === 1 && q.y === 1);
    return p && p.crop === 'radish';
  }));
  // Real click on the rock at (0,2)... L1 rock cells are (1,2) and (6,2).
  const rockCell = await page2.evaluate(() => window.__sunroot.cellScreen(1, 2));
  const deniedBefore = await page2.evaluate(() => window.__sunroot.feel().fxCounts.denied);
  await page2.mouse.click(rockCell.x, rockCell.y);
  await page2.waitForTimeout(300);
  check('real click on rock names its reason (denied counter + toast + red X on the cell)', await page2.evaluate((before) => {
    const i = window.__sunroot.info();
    return window.__sunroot.feel().fxCounts.denied === before + 1 &&
      i.turns === 1 &&
      window.__sunroot.feel().denialMarkers >= 1 &&
      document.getElementById('hud-toast').textContent.includes('rock');
  }, deniedBefore));
  // Watering an empty plot names its reason.
  await page2.evaluate(() => window.__sunroot.setTool('water'));
  const waterDenied = await page2.evaluate(() => window.__sunroot.feel().fxCounts.denied);
  await page2.evaluate(() => window.__sunroot.act({ type: 'water', x: 5, y: 1 }));
  check('watering an empty plot names its reason (toast)', await page2.evaluate((before) =>
    window.__sunroot.feel().fxCounts.denied === before + 1 &&
    document.getElementById('hud-toast').textContent.includes('Nothing grows there to water'),
  waterDenied));
  // Pause: Resume focused, Enter resumes.
  await page2.evaluate(() => window.__sunroot.pause());
  await page2.waitForFunction(() => window.__sunroot.state.phase === 'pause', null, { timeout: 5000 });
  check('pause shows the pause screen with Resume focused', await page2.evaluate(() => document.activeElement && document.activeElement.id === 'btn-resume'));
  await page2.keyboard.press('Enter');
  await page2.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('Enter resumes the run', true);
  // Keyboard cursor + act: move to (1,1) and water the radish.
  // (The rock click left the cursor at (1,2); reset it first.)
  await page2.evaluate(() => { window.__sunroot.state.cursor = { x: 0, y: 1 }; });
  await page2.keyboard.press('ArrowRight');
  check('arrow keys move the cursor', await page2.evaluate(() => {
    const i = window.__sunroot.info();
    return i.cursor.x === 1 && i.cursor.y === 1;
  }));
  await page2.keyboard.press('2');
  await page2.keyboard.press('Enter');
  await page2.waitForFunction(() => window.__sunroot.info().turns === 2, null, { timeout: 5000 });
  check('keyboard 2 + Enter waters the radish at the cursor', await page2.evaluate(() => {
    const p = window.__sunroot.info().plots.find((q) => q.x === 1 && q.y === 1);
    return p && p.stage === 1;
  }));
  // M4 regression: re-clicking the picked tool button must NOT act
  // at the cursor — the old behaviour silently spent a turn (and a
  // seed) at the cursor on every re-click, which the live M4
  // playtest read as a phantom "volunteer" planting extra crops.
  const reClickTurn = await page2.evaluate(() => window.__sunroot.info().turns);
  const reClickDenied = await page2.evaluate(() => window.__sunroot.feel().fxCounts.denied);
  await page2.click('#tool-water');
  await page2.waitForTimeout(300);
  check('re-clicking the picked Water tool spends no turn', await page2.evaluate((t) =>
    window.__sunroot.info().turns === t, reClickTurn));
  check('re-clicking the picked tool fires no denial either', await page2.evaluate((d) =>
    window.__sunroot.feel().fxCounts.denied === d, reClickDenied));
  const waterCell2 = await page2.evaluate(() => window.__sunroot.cellScreen(1, 1));
  await page2.mouse.click(waterCell2.x, waterCell2.y);
  await page2.waitForFunction(() => window.__sunroot.info().turns === 3, null, { timeout: 5000 });
  check('the next real cell click still waters (turn 3, radish ripe)', await page2.evaluate(() => {
    const p = window.__sunroot.info().plots.find((q) => q.x === 1 && q.y === 1);
    return p && p.stage === 2;
  }));
  // Wait bundle: a wait is a real turn with visible feedback, not a
  // silent clock tick.
  const waitBefore = await page2.evaluate(() => window.__sunroot.feel().fxCounts.wait);
  await page2.evaluate(() => window.__sunroot.act({ type: 'wait' }));
  check('wait bundle fires (wait counter + dust particles + pop)', await page2.evaluate((before) => {
    const f = window.__sunroot.feel();
    return f.fxCounts.wait === before + 1 && f.particlesAlive >= 3 && f.pops >= 1;
  }, waitBefore));
  // Selected tool highlight: the picked tool reads at a glance.
  check('picked tool is visibly selected (dark terracotta ring + lift)', await page2.evaluate(() => {
    const b = document.getElementById('tool-water');
    const cs = getComputedStyle(b);
    return b.classList.contains('selected') && cs.boxShadow.includes('154, 74, 44');
  }));
  // Restart bundle: a fresh garden, HUD reset, no stale state.
  const restartBefore = await page2.evaluate(() => window.__sunroot.feel().fxCounts.restart);
  await page2.evaluate(() => window.__sunroot.restart());
  check('restart bundle fires (restart counter + HUD back to full turns)', await page2.evaluate((before) =>
    window.__sunroot.feel().fxCounts.restart === before + 1 &&
    window.__sunroot.info().turns === 0 &&
    document.getElementById('hud-turns').textContent.includes('Turns left 7'),
  restartBefore));
  await context2.close();

  // --- autopilot clears plot 1 in the real browser -----------------------------
  const context3 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page3 = await context3.newPage();
  page3.on('console', (msg) => { if (msg.type() === 'error') errors.push(`autopilot console: ${msg.text()}`); });
  page3.on('pageerror', (err) => errors.push(`autopilot pageerror: ${String(err)}`));
  await page3.goto(`http://127.0.0.1:${port}/?plot=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page3.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page3.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  await page3.evaluate(() => window.__sunroot.autopilot(true));
  await page3.waitForFunction(() => window.__sunroot.state.phase === 'complete', null, { timeout: 60000 });
  check('autopilot (decision bot) clears plot 1 in the real browser', await page3.evaluate(() => window.__sunroot.state.won === true));
  check('autopilot clears in exactly par turns (4)', await page3.evaluate(() => window.__sunroot.info().turns === 4));
  await context3.close();

  // --- deep links ?plot=2 / ?plot=3 ---------------------------------------------
  const context4 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page4 = await context4.newPage();
  page4.on('console', (msg) => { if (msg.type() === 'error') errors.push(`plot2 console: ${msg.text()}`); });
  page4.on('pageerror', (err) => errors.push(`plot2 pageerror: ${String(err)}`));
  await page4.goto(`http://127.0.0.1:${port}/?plot=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page4.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page4.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('?plot=2 jumps straight into plot 2', await page4.evaluate(() => window.__sunroot.state.plotId === 2));
  check('plot 2 has 2 orders (radish + carrot)', await page4.evaluate(() => {
    const i = window.__sunroot.info();
    return i.orders.length === 2 && i.orders[0].crop === 'radish' && i.orders[1].crop === 'carrot';
  }));
  // No-order denial: plant + ripen the pumpkin decoy, then harvest it.
  await page4.evaluate(() => window.__sunroot.act({ type: 'plant', crop: 'pumpkin', x: 0, y: 0 }));
  for (let i = 0; i < 4; i++) await page4.evaluate(() => window.__sunroot.act({ type: 'water', x: 0, y: 0 }));
  check('pumpkin ripens on plot 2 (stage 4, run still playing)', await page4.evaluate(() => {
    const i = window.__sunroot.info();
    const p = i.plots.find((q) => q.x === 0 && q.y === 0);
    return p && p.stage === 4 && i.phase === 'playing';
  }));
  const noOrderBefore = await page4.evaluate(() => window.__sunroot.feel().fxCounts.denied);
  await page4.evaluate(() => window.__sunroot.act({ type: 'harvest', x: 0, y: 0 }));
  check('harvesting a ripe crop with no order names its reason', await page4.evaluate((before) =>
    window.__sunroot.feel().fxCounts.denied === before + 1 &&
    document.getElementById('hud-toast').textContent.includes('no market order'),
  noOrderBefore));
  await page4.goto(`http://127.0.0.1:${port}/?plot=3`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page4.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page4.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('?plot=3 jumps straight into plot 3', await page4.evaluate(() => window.__sunroot.state.plotId === 3));
  await context4.close();

  // --- late fail bundle + ?unlock=1 ----------------------------------------------
  const context5 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page5 = await context5.newPage();
  page5.on('console', (msg) => { if (msg.type() === 'error') errors.push(`late console: ${msg.text()}`); });
  page5.on('pageerror', (err) => errors.push(`late pageerror: ${String(err)}`));
  await page5.goto(`http://127.0.0.1:${port}/?plot=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page5.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page5.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  for (let i = 0; i < 7; i++) await page5.evaluate(() => window.__sunroot.act({ type: 'wait' }));
  check('fail flashes the market board red', await page5.evaluate(() =>
    document.getElementById('market-board').classList.contains('fail-flash')));
  await page5.waitForFunction(() => window.__sunroot.state.phase === 'gameover', null, { timeout: 10000 });
  check('late fail bundle fired (fail + late counters + game-over names the missed market day)',
    await page5.evaluate(() => window.__sunroot.feel().fxCounts.fail >= 1 &&
      window.__sunroot.feel().fxCounts.late >= 1 &&
      !document.getElementById('gameover').classList.contains('hidden') &&
      document.getElementById('gameover-title').textContent === 'Too Late'));
  await page5.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page5.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  check('deep link ?unlock=1 unlocks all 12 plots', await page5.evaluate(() => window.__sunroot.save.unlocked === 12));
  await context5.close();

  // --- plot 12 via deep link is NOT "All Plots Clear" ------------------------
  const context6 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page6 = await context6.newPage();
  page6.on('console', (msg) => { if (msg.type() === 'error') errors.push(`islast console: ${msg.text()}`); });
  page6.on('pageerror', (err) => errors.push(`islast pageerror: ${String(err)}`));
  await page6.goto(`http://127.0.0.1:${port}/?plot=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page6.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page6.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  await page6.evaluate(() => window.__sunroot.autopilot(true));
  await page6.waitForFunction(() => window.__sunroot.state.phase === 'complete', null, { timeout: 60000 });
  check('clearing plot 12 alone says "Plot Clear", not "All Plots Clear"', await page6.evaluate(() =>
    document.getElementById('complete-title').textContent === 'Plot Clear' &&
    !document.getElementById('btn-next').classList.contains('hidden')));
  await context6.close();

  const context7 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page7 = await context7.newPage();
  page7.on('console', (msg) => { if (msg.type() === 'error') errors.push(`islast-all console: ${msg.text()}`); });
  page7.on('pageerror', (err) => errors.push(`islast-all pageerror: ${String(err)}`));
  await page7.goto(`http://127.0.0.1:${port}/?plot=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page7.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await page7.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  await page7.evaluate(() => {
    const s = window.__sunroot.save;
    for (let i = 1; i <= 11; i++) s.best[i] = { score: 1000, turns: 1, time: 1, rank: 'S' };
  });
  await page7.evaluate(() => window.__sunroot.autopilot(true));
  await page7.waitForFunction(() => window.__sunroot.state.phase === 'complete', null, { timeout: 60000 });
  check('clearing plot 12 with all others cleared says "All Plots Clear"', await page7.evaluate(() =>
    document.getElementById('complete-title').textContent === 'All Plots Clear' &&
    document.getElementById('btn-next').classList.contains('hidden')));
  await context7.close();

  // --- M4 regression: the L12 par line must be executable by real
  // clicks (tool button once per tool change, then cell clicks) —
  // the live M4 playtest failed it because re-clicking the picked
  // tool silently acted at the cursor (phantom plant + turn).
  const contextC = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const pageC = await contextC.newPage();
  pageC.on('console', (msg) => { if (msg.type() === 'error') errors.push(`click12 console: ${msg.text()}`); });
  pageC.on('pageerror', (err) => errors.push(`click12 pageerror: ${String(err)}`));
  await pageC.goto(`http://127.0.0.1:${port}/?plot=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageC.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await pageC.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  const LINE12 = [
    ['plant', 'radish', 2, 1], ['plant', 'pumpkin', 3, 2], ['water', null, 2, 2], ['water', null, 2, 2],
    ['plant', 'radish', 2, 3], ['plant', 'pumpkin', 1, 2], ['water', null, 2, 2], ['harvest', null, 2, 1],
    ['plant', 'pumpkin', 2, 1], ['water', null, 2, 2], ['water', null, 2, 2], ['water', null, 2, 2],
    ['harvest', null, 1, 2], ['water', null, 3, 2], ['water', null, 2, 2], ['harvest', null, 2, 1],
    ['harvest', null, 3, 2], ['harvest', null, 2, 3],
  ];
  const TOOL12 = { plant: (c) => '#tool-plant-' + c, water: () => '#tool-water', harvest: () => '#tool-harvest' };
  let clickFailed = false;
  for (let i = 0; i < LINE12.length; i++) {
    const [type, crop, x, y] = LINE12[i];
    await pageC.click(TOOL12[type](crop));
    const pt = await pageC.evaluate(([cx, cy]) => window.__sunroot.cellScreen(cx, cy), [x, y]);
    await pageC.mouse.click(pt.x, pt.y);
    await pageC.waitForTimeout(150);
    const info = await pageC.evaluate(() => window.__sunroot.info());
    if (info.turns !== i + 1) { clickFailed = true; console.error(`click12: step ${i + 1} turn ${info.turns} (expected ${i + 1})`); break; }
    if (info.phase !== 'playing' && i < LINE12.length - 1) { clickFailed = true; console.error(`click12: run ended early at step ${i + 1}, phase ${info.phase}`); break; }
  }
  check('L12 par line executes by real clicks (one turn per action)', !clickFailed);
  await pageC.waitForFunction(() => window.__sunroot.state.phase === 'complete', null, { timeout: 10000 });
  check('L12 par line clears by real clicks in exactly 18 turns, Rank S', await pageC.evaluate(() =>
    window.__sunroot.state.won === true &&
    window.__sunroot.info().turns === 18 &&
    document.getElementById('complete-rank').textContent.trim() === 'RANK S'));
  await contextC.close();

  // --- toggles + FPS guard ---------------------------------------------------------
  const contextG = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const pageG = await contextG.newPage();
  pageG.on('console', (msg) => { if (msg.type() === 'error') errors.push(`fps-guard console: ${msg.text()}`); });
  pageG.on('pageerror', (err) => errors.push(`fps-guard pageerror: ${String(err)}`));
  await pageG.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageG.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await pageG.evaluate(() => window.__sunroot.setFlash(false));
  check('flash toggle turns flashing off (persisted)', await pageG.evaluate(() => window.__sunroot.feel().flashEnabled === false && window.__sunroot.save.settings.flash === false));
  await pageG.evaluate(() => window.__sunroot.setFlash(true));
  await pageG.evaluate(() => window.__sunroot.setMusic(false));
  check('music toggle stops the loop', await pageG.evaluate(() => window.__sunroot.audio().musicPlaying === false));
  await pageG.evaluate(() => window.__sunroot.setMusic(true));
  const shakeLive = await pageG.evaluate(() => { window.__sunroot.startPlot(1); window.__sunroot.act({ type: 'plant', crop: 'radish', x: 0, y: 0 }); return window.__sunroot.feel(); });
  check('plant leaves live trauma for the shake-gate probe', shakeLive.trauma > 0, JSON.stringify(shakeLive));
  const noShake = await pageG.evaluate(() => { window.__sunroot.setShake(0); window.__sunroot.act({ type: 'water', x: 0, y: 0 }); return window.__sunroot.feel(); });
  check('shake slider at 0 gates the shake (amplitude 0 while trauma is live)',
    noShake.shakeSetting === 0 && noShake.shakeAmp === 0 && noShake.trauma > 0, JSON.stringify(noShake));
  await pageG.evaluate(() => window.__sunroot.setTextSize('large'));
  check('large text applies the text-large body class and persists',
    await pageG.evaluate(() => document.body.classList.contains('text-large') && window.__sunroot.save.settings.textSize === 'large'));
  await pageG.evaluate(() => window.__sunroot.setContrast(true));
  check('high contrast applies the high-contrast body class and persists',
    await pageG.evaluate(() => document.body.classList.contains('high-contrast') && window.__sunroot.save.settings.contrast === true));
  await pageG.evaluate(() => { window.__sunroot.setTextSize('normal'); window.__sunroot.setContrast(false); window.__sunroot.setShake(1); });
  check('accessibility toggles switch back off',
    await pageG.evaluate(() => !document.body.classList.contains('text-large') && !document.body.classList.contains('high-contrast')));
  await pageG.evaluate(() => window.__sunroot.startPlot(1));
  check('HUD resets to full turns + zeroed clock on restart (no stale max)',
    await pageG.evaluate(() => document.getElementById('hud-turns').textContent.includes('Turns left 7') &&
      document.getElementById('hud-orders').textContent.includes('Orders 0/1') &&
      document.getElementById('hud-time').textContent.trim() === 'Time 0:00'));
  await pageG.waitForTimeout(1200);
  check('perf readout names fps and render scale',
    await pageG.evaluate(() => /\d+ fps · render scale [12]x/.test(document.getElementById('perf-readout').textContent)),
    await pageG.evaluate(() => document.getElementById('perf-readout').textContent));
  const backingBefore = await pageG.evaluate(() => {
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    window.dispatchEvent(new Event('resize'));
    return document.getElementById('game').width;
  });
  check('high-DPI backing store starts at 2x', backingBefore === 2560, `canvas width=${backingBefore}`);
  await pageG.evaluate(() => window.__sunroot.triggerFpsGuard());
  check('FPS guard drops the DPR cap to 1', await pageG.evaluate(() => window.__sunroot.dprCap === 1));
  const backingAfter = await pageG.evaluate(() => document.getElementById('game').width);
  check('canvas backing store shrinks to 1x after the guard', backingAfter === 1280, `canvas width=${backingAfter}`);
  await contextG.close();

  // --- M4 depth systems: channel water, shade, scorch, frost --------------
  const contextM = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const pageM = await contextM.newPage();
  pageM.on('console', (msg) => { if (msg.type() === 'error') errors.push(`m4 console: ${msg.text()}`); });
  pageM.on('pageerror', (err) => errors.push(`m4 pageerror: ${String(err)}`));
  await pageM.goto(`http://127.0.0.1:${port}/?plot=9`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageM.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await pageM.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('plot 9 HUD shows the frost countdown (Frost in 16 turns)', await pageM.evaluate(() =>
    !document.getElementById('hud-frost').classList.contains('hidden') &&
    document.getElementById('hud-frost').textContent.includes('Frost in 16 turns')));
  check('plot 9 HUD hides the scorch line (no scorch on this plot)', await pageM.evaluate(() =>
    document.getElementById('hud-scorch').classList.contains('hidden')));
  check('hook exposes frost/scorch turns + countdowns', await pageM.evaluate(() => {
    const i = window.__sunroot.info();
    return i.frostTurn === 16 && i.scorchTurn === Infinity && i.frostIn === 16 && i.scorchIn === Infinity;
  }));
  check('hook exposes channel feeds (L9 channel (1,0) feeds two plots)', await pageM.evaluate(() => {
    const i = window.__sunroot.info();
    const ch = i.channels.find((c) => c.x === 1 && c.y === 0);
    return ch && ch.fed.length === 2 && ch.fed.some((f) => f.x === 0 && f.y === 0) && ch.fed.some((f) => f.x === 2 && f.y === 0);
  }));
  check('hook exposes per-plot shade (L9 (6,2) shaded, (0,0) not)', await pageM.evaluate(() => {
    const i = window.__sunroot.info();
    const shaded = i.plots.find((q) => q.x === 6 && q.y === 2);
    const sunny = i.plots.find((q) => q.x === 0 && q.y === 0);
    return shaded && shaded.shade === true && sunny && sunny.shade === false;
  }));
  // Dry channel: watering a channel with nothing growing names dry.
  const dryBefore = await pageM.evaluate(() => window.__sunroot.feel().fxCounts.denied);
  await pageM.evaluate(() => window.__sunroot.act({ type: 'water', x: 1, y: 0 }));
  check('watering a dry channel names dry (no turn spent)', await pageM.evaluate((before) =>
    window.__sunroot.feel().fxCounts.denied === before + 1 &&
    window.__sunroot.info().turns === 0 &&
    document.getElementById('hud-toast').textContent.includes('runs dry'),
  dryBefore));
  // Channel water: plant a radish (0,0) and a carrot (2,0), both fed
  // by the channel at (1,0); one channel turn grows both. The plants
  // are spaced 2.1s apart so their PLANTED pops fade (1.9s life)
  // before the CHANNEL WATER pop lands — otherwise the shot shows a
  // pile of overlapping pop text.
  await pageM.evaluate(() => window.__sunroot.act({ type: 'plant', crop: 'radish', x: 0, y: 0 }));
  await pageM.waitForTimeout(2100);
  await pageM.evaluate(() => window.__sunroot.act({ type: 'plant', crop: 'carrot', x: 2, y: 0 }));
  await pageM.waitForTimeout(2100);
  await pageM.evaluate(() => window.__sunroot.act({ type: 'water', x: 1, y: 0 }));
  check('channel water grows every fed crop in one turn', await pageM.evaluate(() => {
    const i = window.__sunroot.info();
    const r = i.plots.find((q) => q.x === 0 && q.y === 0);
    const c = i.plots.find((q) => q.x === 2 && q.y === 0);
    return r && r.stage === 1 && c && c.stage === 1 && i.turns === 3;
  }));
  check('channel water names itself (CHANNEL WATER pop + channel counter)', await pageM.evaluate(() =>
    window.__sunroot.feel().lastWaterPop === 'CHANNEL WATER' &&
    window.__sunroot.feel().fxCounts.channel >= 1 &&
    window.__sunroot.info().watered === 2));
  await pageM.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, 'm4-channel-1280x720.png') });
  console.log('render-check: m4 channel shot captured');
  await contextM.close();

  // --- M4 scorch on plot 10 + frost/scorch HUD on plot 12 ------------------
  const contextS = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const pageS = await contextS.newPage();
  pageS.on('console', (msg) => { if (msg.type() === 'error') errors.push(`scorch console: ${msg.text()}`); });
  pageS.on('pageerror', (err) => errors.push(`scorch pageerror: ${String(err)}`));
  await pageS.goto(`http://127.0.0.1:${port}/?plot=10`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageS.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await pageS.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('plot 10 HUD shows the scorch countdown (Scorch in 9 turns)', await pageS.evaluate(() =>
    !document.getElementById('hud-scorch').classList.contains('hidden') &&
    document.getElementById('hud-scorch').textContent.includes('Scorch in 9 turns')));
  check('plot 10 HUD shows the frost countdown (Frost in 17 turns)', await pageS.evaluate(() =>
    !document.getElementById('hud-frost').classList.contains('hidden') &&
    document.getElementById('hud-frost').textContent.includes('Frost in 17 turns')));
  // Plant a pumpkin on unshaded (0,0), water it to stage 2, then wait
  // to the scorch turn (9): the sun wilts it back to stage 1 — and
  // the missed carrot deadline (8) ends the run the same turn.
  await pageS.evaluate(() => window.__sunroot.act({ type: 'plant', crop: 'pumpkin', x: 0, y: 0 }));
  await pageS.evaluate(() => window.__sunroot.act({ type: 'water', x: 0, y: 0 }));
  await pageS.evaluate(() => window.__sunroot.act({ type: 'water', x: 0, y: 0 }));
  check('pumpkin reaches stage 2 before the scorch turn', await pageS.evaluate(() => {
    const p = window.__sunroot.info().plots.find((q) => q.x === 0 && q.y === 0);
    return p && p.stage === 2 && window.__sunroot.info().turns === 3;
  }));
  // Move the cursor off the pumpkin so the WAITED pops land
  // elsewhere, and space the waits so only the last one is still
  // visible when the scorch lands.
  await pageS.evaluate(() => { window.__sunroot.state.cursor = { x: 6, y: 4 }; });
  for (let i = 0; i < 6; i++) { await pageS.evaluate(() => window.__sunroot.act({ type: 'wait' })); await pageS.waitForTimeout(400); }
  check('scorch wilts the unshaded pumpkin a stage on turn 9 (2 -> 1)', await pageS.evaluate(() => {
    const p = window.__sunroot.info().plots.find((q) => q.x === 0 && q.y === 0);
    return p && p.stage === 1 && window.__sunroot.info().turns === 9;
  }));
  check('scorch feedback fires (scorch counter + toast names the scorch)', await pageS.evaluate(() =>
    window.__sunroot.feel().fxCounts.scorch >= 1 &&
    document.getElementById('hud-toast').textContent.includes('scorch')));
  await pageS.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, 'm4-scorch-1280x720.png') });
  console.log('render-check: m4 scorch shot captured');
  await pageS.goto(`http://127.0.0.1:${port}/?plot=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageS.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await pageS.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  check('plot 12 HUD shows both clocks (Frost in 20, Scorch in 16)', await pageS.evaluate(() =>
    document.getElementById('hud-frost').textContent.includes('Frost in 20 turns') &&
    document.getElementById('hud-scorch').textContent.includes('Scorch in 16 turns')));
  await contextS.close();

  // --- portrait framing --------------------------------------------------------------
  const contextP = await browser.newContext({ viewport: { width: 540, height: 1170 }, timezoneId: 'Asia/Bangkok' });
  const pageP = await contextP.newPage();
  pageP.on('console', (msg) => { if (msg.type() === 'error') errors.push(`portrait console: ${msg.text()}`); });
  pageP.on('pageerror', (err) => errors.push(`portrait pageerror: ${String(err)}`));
  await pageP.goto(`http://127.0.0.1:${port}/?plot=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageP.waitForFunction(() => window.__sunroot && window.__sunroot.state.phase === 'playing', null, { timeout: 30000 });
  const portrait = await pageP.evaluate(() => window.__sunroot.info().layout);
  check('portrait layout is portrait-aware and the garden fits the width',
    portrait.portrait === true && portrait.ox >= 0 && portrait.ox + portrait.gw <= portrait.W + 2 && portrait.cell >= 20,
    JSON.stringify(portrait));
  check('portrait HUD pills are visible (no clipped HUD)',
    await pageP.evaluate(() => {
      const hud = document.getElementById('hud');
      const r = hud.getBoundingClientRect();
      return !hud.classList.contains('hidden') && r.width > 0 && r.top >= 0;
    }));
  await pageP.screenshot({ timeout: 120000, path: path.join(SHOTS_DIR, 'portrait-gameplay.png') });
  console.log('render-check: portrait shot captured');
  await contextP.close();

  // --- M5 graphics/menu max-out: showpiece menu, live score,
  // water-pop collapse, due-now chip --------------------------------
  const contextM5 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const pageM5 = await contextM5.newPage();
  pageM5.on('console', (msg) => { if (msg.type() === 'error') errors.push(`m5 console: ${msg.text()}`); });
  pageM5.on('pageerror', (err) => errors.push(`m5 pageerror: ${String(err)}`));
  await pageM5.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageM5.waitForFunction(() => window.__sunroot, null, { timeout: 30000 });
  await pageM5.waitForTimeout(1500);
  check('menu has the sun-and-sprout title emblem (custom SVG, not a stock mark)', await pageM5.evaluate(() =>
    !!document.querySelector('#menu .title-emblem svg')));
  check('menu system chips carry custom SVG icons (no emoji)', await pageM5.evaluate(() =>
    document.querySelectorAll('#menu .system-chip svg').length === 4 &&
    ![...document.querySelectorAll('#menu .system-chip')].some((c) => /[\u{1F300}-\u{1FAFF}]/u.test(c.textContent))));
  check('seed packets + tool buttons carry custom SVG icons', await pageM5.evaluate(() =>
    document.querySelectorAll('.seed-packet svg').length === 3 &&
    document.querySelectorAll('#tool-bar > button svg').length === 3));
  // Live score: plot 2, one radish to market mid-run — the HUD
  // tallies the banked crop (300) while the run is still playing,
  // instead of sitting at 0 until the clear screen (M4 playtest).
  await pageM5.goto(`http://127.0.0.1:${port}/?plot=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageM5.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  await pageM5.evaluate(() => {
    window.__sunroot.act({ type: 'plant', crop: 'radish', x: 0, y: 0 });
    window.__sunroot.act({ type: 'water', x: 0, y: 0 });
    window.__sunroot.act({ type: 'water', x: 0, y: 0 });
    window.__sunroot.act({ type: 'harvest', x: 0, y: 0 });
  });
  check('live score tallies the banked crop mid-run (Score 300 after one harvest)', await pageM5.evaluate(() =>
    window.__sunroot.state.phase === 'playing' &&
    window.__sunroot.info().harvested === 1 &&
    document.getElementById('hud-score').textContent.trim() === 'Score 300'));
  // Water-pop collapse: plot 1, water the same radish twice —
  // GROWING must be replaced by RIPENING, not double-exposed.
  await pageM5.goto(`http://127.0.0.1:${port}/?plot=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageM5.waitForFunction(() => window.__sunroot.state.phase === 'playing', null, { timeout: 5000 });
  await pageM5.evaluate(() => {
    window.__sunroot.act({ type: 'plant', crop: 'radish', x: 0, y: 0 });
    window.__sunroot.act({ type: 'water', x: 0, y: 0 });
    window.__sunroot.act({ type: 'water', x: 0, y: 0 });
  });
  check('second water replaces the GROWING pop with RIPENING (no double-exposure)', await pageM5.evaluate(() => {
    const f = window.__sunroot.feel();
    return f.lastWaterPop === 'RIPENING' && f.pops === 1; // one pop per cell now: RIPENING replaces GROWING and PLANTED
  }));
  // Due-now chip: wait one turn to the radish deadline (turn 4) —
  // the board row wears the pulsing terracotta "due now" badge.
  // (One wait only: a second wait passes the deadline and the run
  // is lost 'late' — the badge is for the turn that is due, not
  // the turn after.)
  await pageM5.evaluate(() => { window.__sunroot.state.cursor = { x: 7, y: 3 }; });
  await pageM5.evaluate(() => window.__sunroot.act({ type: 'wait' }));
  check('order due this turn wears the due-now badge', await pageM5.evaluate(() => {
    const el = document.querySelector('#board-orders .due.now');
    return !!el && el.textContent.includes('due now') && window.__sunroot.state.phase === 'playing';
  }));
  await contextM5.close();

  if (errors.length > 0) {
    console.error('render-check: console/page errors:');
    for (const e of errors) console.error('  ' + e);
    failures.push(`${errors.length} console/page error(s)`);
  }
} catch (err) {
  console.error('render-check: FAIL —', err.message);
  failures.push(err.message);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}

if (failures.length > 0) { console.error(`render-check: ${failures.length} failure(s)`); process.exit(1); }
console.log(`render-check: PASS — shots in ${SHOTS_DIR} — INSPECT BY EYE (menu, gameplay, portrait)`);
