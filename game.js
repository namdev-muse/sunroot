// Sunroot v0.5.0 — game shell (Canvas 2D rendering, screens, feel).
// Pure sim lives in physics.js; this file owns presentation + input.
// M4 depth systems live in the world now: channel watering, shade,
// scorch and frost — all wired into the sim, the HUD, the garden
// canvas and the feedback bundle.
import {
  VERSION, LEVELS, TOTAL_PLOTS, CROPS, CROP_ORDER, levelById,
  startRun, act, solveFromRun, rankFor, ordersDone, parseLevel,
  channelFlow, shadeAt,
} from './physics.js';

const SAVE_KEY = 'sunroot-save-v1';
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function defaultSave() {
  return {
    version: 1,
    best: {},
    unlocked: 1,
    settings: { volume: 0.8, shake: 1, music: true, sfx: true, flash: true, muted: false, textSize: 'normal', contrast: false },
  };
}
function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const s = JSON.parse(raw);
    const d = defaultSave();
    return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
  } catch { return defaultSave(); }
}
const save = loadSave();
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}

// ------------------------------------------------------------------ audio
let audioCtx = null;
let masterGain = null;
let musicTimer = null;
let musicStep = 0;
const audioState = { hasAudio: false, musicOn: false, musicPlaying: false };

function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') {
      // A resume can stay pending under autoplay policy (headless
      // Firefox) and rejects when the page navigates — an uncaught
      // rejection surfaces as a console error, so swallow it: the
      // next gesture retries the resume.
      const p = audioCtx.resume();
      if (p && p.catch) p.catch(() => {});
    }
    return;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = save.settings.muted ? 0 : save.settings.volume;
    masterGain.connect(audioCtx.destination);
    audioState.hasAudio = true;
  } catch { audioCtx = null; }
}
function tone(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo = null) {
  if (!audioCtx || !save.settings.sfx || save.settings.muted) return;
  const t = audioCtx.currentTime + when;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + dur + 0.05);
}
const sfx = {
  tick() { tone(1200, 0.05, 'square', 0.06); },
  plant() { tone(180, 0.12, 'sine', 0.22, 0, 90); tone(660, 0.1, 'sine', 0.12, 0.05, 990); },
  water(stage = 0) {
    // Pitch rises with the crop's growth stage, so a long watering
    // run on one pumpkin does not repeat the same sound each turn.
    const base = 880 + stage * 70;
    tone(base, 0.09, 'sine', 0.14, 0, base * 0.75);
    tone(base + 220, 0.09, 'sine', 0.12, 0.07, base * 0.8);
    tone(base + 440, 0.1, 'sine', 0.1, 0.14, base * 0.75);
  },
  grow() { tone(520, 0.1, 'triangle', 0.1, 0, 780); },
  harvest() { tone(784, 0.14, 'triangle', 0.2); tone(1047, 0.18, 'triangle', 0.16, 0.07); },
  denied() { tone(160, 0.16, 'sawtooth', 0.16); },
  wait() { tone(440, 0.07, 'sine', 0.08); },
  scorch() { tone(392, 0.22, 'sawtooth', 0.14, 0, 196); tone(330, 0.28, 'sawtooth', 0.12, 0.1, 165); },
  restart() { tone(392, 0.1, 'sine', 0.12); tone(523, 0.14, 'sine', 0.12, 0.08); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.22, 'triangle', 0.2, i * 0.09)); },
  lose() { tone(220, 0.3, 'sawtooth', 0.18); tone(147, 0.4, 'sawtooth', 0.16, 0.12); },
};
const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [146.8, 220, 293.7]];
function musicLift() {
  // Generative music lifts with crops harvested: base octave, +1
  // with one crop in the basket, +2 with two or more.
  const run = state.run || state.demoRun;
  const harvested = run ? run.harvested : 0;
  return harvested === 0 ? 1 : harvested === 1 ? 2 : 3;
}
function musicTick() {
  if (!audioCtx || !save.settings.music || save.settings.muted) return;
  const chord = CHORDS[Math.floor(musicStep / 4) % CHORDS.length];
  const lift = musicLift();
  const note = chord[musicStep % chord.length] * lift;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.value = note;
  g.gain.setValueAtTime(0.05, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + 0.55);
  musicStep++;
}
function setMusic(on) {
  save.settings.music = on;
  audioState.musicOn = on;
  if (on && audioCtx && !musicTimer) {
    musicTimer = setInterval(musicTick, 300);
    audioState.musicPlaying = true;
  } else if (!on && musicTimer) {
    clearInterval(musicTimer);
    musicTimer = null;
    audioState.musicPlaying = false;
  }
  persist();
}

// ------------------------------------------------------------------ state
const state = {
  phase: 'menu', // menu | plots | howto | settings | playing | pause | complete | gameover
  plotId: 1,
  run: null,
  demoRun: null,
  demoPlot: 1,
  demoTimer: 0,
  autopilot: false,
  autopilotTimer: 0,
  autopilotPath: [],
  done: false,
  won: false,
  sessionUnlock: false,
  elapsed: 0,
  tool: 'plant', // 'plant' | 'water' | 'harvest' | null
  plantCrop: 'radish',
  cursor: { x: 0, y: 0 },
  hover: null, // {x, y} cell under the mouse, or null
};
const feel = {
  trauma: 0, timeScale: 1, slowMoT: 0, hitStopT: 0,
  flashT: 0, flashMax: 0, flashColor: '255,255,255', zoomT: 0,
  particles: [], pops: [], shockwaves: [],
  growPops: [], // {x, y, t} — leaf burst anchors for crops that just grew
  denials: [], // {x, y, t} — red X markers on the cell a denial named
  wateredFx: [], // {x, y, t, life} — crops drinking right now (the sim's
  // watered flag is consumed by advanceTurn inside the same act, so
  // the visible water state lives here, not on the plot)
  lastWaterPop: '', // text of the last water pop (GROWING / RIPENING) — asserted in render-check
  fxCounts: { plant: 0, water: 0, harvest: 0, wait: 0, denied: 0, win: 0, fail: 0, late: 0, frost: 0, grow: 0, restart: 0, scorch: 0, channel: 0 },
};
let dprCap = 2;
let fpsLowT = 0;
let fpsFrames = 0;
let fpsTime = 0;
let fpsShown = 0;

const $ = (id) => document.getElementById(id);
const screens = ['menu', 'plots', 'howto', 'settings', 'pause', 'complete', 'gameover'];
function showScreen(name) {
  for (const s of screens) $(s).classList.toggle('hidden', s !== name);
  $('hud').classList.toggle('hidden', !(name === null || state.phase === 'playing' || state.phase === 'pause'));
  $('market-board').classList.toggle('hidden', !(name === null || state.phase === 'playing' || state.phase === 'pause'));
  $('tool-bar').classList.toggle('hidden', !(name === null || state.phase === 'playing'));
  if (name === 'menu') refreshMenu();
  if (name === 'plots') refreshPlots();
  const focusMap = { menu: 'btn-play', plots: null, howto: 'btn-howto-back', settings: 'btn-settings-back', pause: 'btn-resume', complete: 'btn-next', gameover: 'btn-retry' };
  const f = focusMap[name];
  if (f) { const el = $(f); if (el) el.focus(); }
  if (name === 'plots') {
    const first = document.querySelector('#plot-grid .level-card:not(:disabled)');
    if (first) first.focus();
    const panel = document.querySelector('#plots .panel');
    if (panel) panel.scrollTop = 0;
  }
}

function toast(msg, ms = 2200) {
  const el = $('hud-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}
// A successful act supersedes any stale toast (e.g. a denial from a
// tool re-click at a hover-moved cursor) — never let a denial message
// linger past the act that followed it (live L1 playtest, M1 deploy).
function hideToast() {
  $('hud-toast').classList.add('hidden');
  clearTimeout(toast._t);
}
// One pop per cell: a new pop replaces whatever was already
// there, so the words always name the LATEST event at that cell.
// (M5 motion capture caught "RIP+300NG": the harvest's +300
// landed on the still-fading RIPENING pop from the water that
// ripened the crop — identical-text refresh alone cannot fix
// different events colliding at one cell.)
function pushPop(x, y, text, color) {
  for (let i = feel.pops.length - 1; i >= 0; i--) {
    const p = feel.pops[i];
    if (p.x === x && p.y === y) {
      if (p.text === text) { p.t = 0; if (color) p.color = color; return; }
      feel.pops.splice(i, 1);
    }
  }
  feel.pops.push({ x, y, text, color, t: 0 });
}

function clearTransient() {
  $('hud-toast').classList.add('hidden');
  clearTimeout(toast._t);
  feel.pops.length = 0;
  feel.wateredFx.length = 0;
  feel.denials.length = 0;
}

function refreshMenu() {
  const cleared = Object.keys(save.best).length;
  $('menu-best').textContent = cleared > 0 ? `${cleared} plot${cleared === 1 ? '' : 's'} cleared` : 'No plots cleared yet — Play starts Plot 1.';
}
function refreshPlots() {
  const grid = $('plot-grid');
  grid.innerHTML = '';
  for (let id = 1; id <= TOTAL_PLOTS; id++) {
    const level = levelById(id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'level-card';
    const locked = !level || (id > save.unlocked && !state.sessionUnlock);
    b.disabled = locked;
    if (locked) {
      b.classList.add('locked');
      b.innerHTML = `<span class="card-name">Plot ${id} — ?</span><span class="card-best">Locked</span>`;
    } else {
      const best = save.best[id];
      b.innerHTML = `<span class="card-name">${id}. ${level.name}</span>` +
        (best ? `<span class="card-best">Best ${best.score}</span><span class="card-rank rank-${best.rank}">RANK ${best.rank}</span>` :
          '<span class="card-best">Not cleared</span>');
      b.addEventListener('click', () => { sfx.tick(); startPlot(id); });
      b.addEventListener('mouseenter', () => sfx.tick());
    }
    grid.appendChild(b);
  }
}

// ------------------------------------------------------------------ run control
function beginRun(run) {
  state.run = run;
  state.plotId = run.level.id;
  state.phase = 'playing';
  state.done = false;
  state.won = false;
  state.elapsed = 0;
  state.autopilotPath = [];
  state.autopilotTimer = 0;
  state.cursor = { x: 0, y: 0 };
  state.hover = null;
  state.tool = 'plant';
  state.plantCrop = firstCropWithSeeds(run) || 'radish';
  clearTransient();
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('market-board').classList.remove('hidden');
  $('tool-bar').classList.remove('hidden');
  updateHud();
  setTool(state.tool, state.plantCrop, true);
  toast(run.level.hint, 3400);
  if (save.settings.music) setMusic(true);
}

function firstCropWithSeeds(run) {
  for (const c of CROP_ORDER) if ((run.seeds[c] || 0) > 0) return c;
  return null;
}

function startPlot(id) {
  ensureAudio();
  if (!levelById(id)) return;
  if (id > save.unlocked && !state.sessionUnlock) return;
  const run = startRun(id);
  if (!run) return;
  beginRun(run);
}

function restartCurrent() {
  const wasPlaying = state.phase === 'playing';
  startPlot(state.plotId);
  if (!wasPlaying || !state.run) return;
  // Restart bundle: a fresh garden reads at a glance, not as a
  // silent reset — soft chime + flash + a pop at the garden centre.
  feel.fxCounts.restart++;
  sfx.restart();
  feel.flashColor = '255,255,255';
  feel.flashT = save.settings.flash ? 0.15 : 0;
  feel.flashMax = 0.15;
  pushPop(state.run.grid.cols / 2, state.run.grid.rows / 2, 'FRESH GARDEN');
}

const FAIL_TITLES = { late: 'Too Late', budget: 'Out of Turns', frost: 'Frost Took Them' };
function endRun() {
  const run = state.run;
  if (!run) return;
  state.done = true;
  state.won = run.phase === 'won';
  if (run.phase === 'won') {
    const rank = rankFor(run);
    const prev = save.best[run.level.id];
    if (!prev || run.score > prev.score) {
      save.best[run.level.id] = { score: run.score, turns: run.turn, time: Math.round(state.elapsed * 10) / 10, rank };
    }
    if (run.level.id >= save.unlocked) save.unlocked = Math.min(TOTAL_PLOTS, run.level.id + 1);
    persist();
    // Win bundle: hit-stop + slow-mo + flash + zoom + shockwave ring
    // + gold bursts on every harvested order + the score as a pop.
    // The score pop is labelled SCORE: a bare "+2650" beside the
    // harvest's "+300" read as if the last action were worth 2650
    // (live M5 playtest).
    feel.fxCounts.win++;
    sfx.win();
    feel.hitStopT = 0.12;
    feel.slowMoT = 0.5;
    feel.flashColor = '255,240,200';
    feel.flashT = save.settings.flash ? 0.4 : 0;
    feel.flashMax = 0.4;
    feel.zoomT = 0.4;
    for (const p of run.plots.values()) {
      if (p.crop) burst(p.x + 0.5, p.y + 0.5, '#e3c878', 6);
    }
    pushPop(run.grid.cols / 2, 0.8, 'SCORE +' + run.score);
    setTimeout(() => {
      if (state.phase !== 'playing' || state.run !== run) return;
      state.phase = 'complete';
      // "All Plots Clear" only when every plot actually has a best
      // score — clearing plot 12 via a deep link is not the whole
      // terrace (M2 wart: isLast used to check the id alone).
      const isLast = Object.keys(save.best).length >= LEVELS.length;
      $('complete-title').textContent = isLast ? 'All Plots Clear' : 'Plot Clear';
      $('complete-rank').textContent = 'RANK ' + rank;
      $('complete-rank').className = 'rank-' + rank;
      $('complete-score').textContent = 'Score ' + run.score;
      $('complete-detail').textContent = `${run.level.name} cleared in ${run.turn} turns (par ${run.level.par})`;
      const parts = run.scoreParts;
      $('complete-parts').textContent = parts
        ? `Clear ${parts.clear} + Crops ${parts.crops} + Spare ${parts.spare} = ${run.score}`
        : '';
      $('btn-next').classList.toggle('hidden', isLast);
      $('btn-next').disabled = isLast;
      $('btn-next').textContent = 'Next Plot';
      showScreen('complete');
      if (isLast) $('btn-complete-menu').focus();
    }, 1500);
  } else {
    // Fail bundle (late / budget / frost tiers).
    feel.fxCounts.fail++;
    if (run.failReason === 'late') feel.fxCounts.late++;
    if (run.failReason === 'frost') feel.fxCounts.frost++;
    sfx.lose();
    feel.trauma = Math.min(1, feel.trauma + 0.6);
    feel.flashColor = '201,79,94';
    feel.flashT = save.settings.flash ? 0.35 : 0;
    feel.flashMax = 0.35;
    // The market board flashes red: the failed order is the story.
    const board = $('market-board');
    board.classList.add('fail-flash');
    setTimeout(() => board.classList.remove('fail-flash'), 1200);
    setTimeout(() => {
      if (state.phase !== 'playing' || state.run !== run) return;
      state.phase = 'gameover';
      $('gameover-title').textContent = FAIL_TITLES[run.failReason] || 'Plot Failed';
      const why = run.failReason === 'late' ? 'An order missed its market day.'
        : run.failReason === 'frost' ? 'The frost took the standing crops.'
        : 'No turns left.';
      $('gameover-detail').textContent = `${run.level.name}: ${why} ${ordersDone(run)}/${run.level.orders.length} orders in ${run.turn} turns. Score ${run.score}.`;
      $('btn-retry').textContent = 'Try Again';
      showScreen('gameover');
    }, 1200);
  }
}

function quitToMenu() {
  state.phase = 'menu';
  state.run = null;
  state.autopilot = false;
  clearTransient();
  showScreen('menu');
}

function formatTime(t) {
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function updateHud() {
  const run = state.run;
  if (!run) return;
  $('hud-plot').textContent = `Plot ${run.level.id}: ${run.level.name}`;
  $('hud-orders').textContent = `Orders ${ordersDone(run)}/${run.level.orders.length}`;
  // Crops + water readout (M3): what is growing, what is ripe, and
  // what is drinking this turn — the water state, not just the soil.
  let growing = 0;
  let ripe = 0;
  for (const p of run.plots.values()) {
    if (!p.crop) continue;
    if (p.stage >= CROPS[p.crop].need) ripe++;
    else growing++;
  }
  // Water readout: the crops visibly drinking right now (see
  // wateredFx — the sim flag is gone by the time a frame draws).
  const watered = feel.wateredFx.length;
  $('hud-crops').textContent = (growing + ripe) === 0
    ? 'Crops: none planted'
    : `Crops ${growing} growing · ${ripe} ripe`;
  $('hud-water').textContent = watered === 0
    ? 'Water: none drinking'
    : `Water: ${watered} crop${watered === 1 ? '' : 's'} drinking`;
  // Frost + scorch countdowns (M4): the season clock, in the HUD
  // where the turn budget already lives — hidden while they do not
  // apply, urgent in the last two turns.
  const frostEl = $('hud-frost');
  const frostIn = run.level.frostTurn - run.turn;
  if (run.level.frostTurn === Infinity) {
    frostEl.classList.add('hidden');
  } else {
    frostEl.classList.remove('hidden');
    frostEl.textContent = frostIn > 0 ? `Frost in ${frostIn} turn${frostIn === 1 ? '' : 's'}` : 'Frost now';
    frostEl.classList.toggle('urgent', frostIn <= 2);
  }
  const scorchEl = $('hud-scorch');
  const scorchIn = run.level.scorchTurn - run.turn;
  if (run.level.scorchTurn === Infinity) {
    scorchEl.classList.add('hidden');
  } else {
    scorchEl.classList.remove('hidden');
    scorchEl.textContent = scorchIn > 0 ? `Scorch in ${scorchIn} turn${scorchIn === 1 ? '' : 's'}` : 'Scorch now';
    scorchEl.classList.toggle('urgent', scorchIn <= 2);
  }
  const left = run.level.budget - run.turn;
  $('hud-turns').textContent = `Turns left ${left}`;
  const fill = $('hud-turns-fill');
  fill.style.width = `${Math.max(0, (left / run.level.budget) * 100)}%`;
  fill.classList.toggle('low', left <= 2);
  $('hud-time').textContent = `Time ${formatTime(state.elapsed)}`;
  // Live score (M5): the HUD tallies the crops banked so far (300
  // each — the same crop value the clear screen totals), so the
  // number moves with every harvest instead of sitting at 0 all
  // run (M4 playtest). The clear bonus + spare turns join at win.
  $('hud-score').textContent = `Score ${run.phase === 'playing' ? run.harvested * 300 : run.score}`;
  // Seed packets.
  for (const crop of CROP_ORDER) {
    const el = $('tool-plant-' + crop);
    const n = run.seeds[crop] || 0;
    el.querySelector('.packet-count').textContent = '×' + n;
    el.classList.toggle('empty', n === 0);
  }
  // Market board.
  const board = $('board-orders');
  board.innerHTML = '';
  for (const o of run.orders) {
    const row = document.createElement('div');
    row.className = 'board-order' + (o.done ? ' done' : '');
    const dueIn = o.deadline - run.turn;
    const dueText = o.done ? '✓ done'
      : dueIn <= 0 ? '⚠ due now'
      : `due in ${dueIn}`;
    const dueClass = o.done ? '' : dueIn <= 0 ? 'due now' : dueIn <= 2 ? 'due urgent' : 'due';
    row.innerHTML = `<span class="order-crop"><span class="crop-dot" style="background:${CROPS[o.crop].color}"></span>${CROPS[o.crop].name}</span>` +
      `<span class="${dueClass}">${dueText}</span>`;
    board.appendChild(row);
  }
  const basket = run.orders.filter((o) => o.done).map((o) => CROPS[o.crop].name);
  $('board-basket').textContent = basket.length === 0 ? 'Basket: empty' : `Basket: ${basket.join(', ')}`;
}

// ------------------------------------------------------------------ input
const DENIAL_TEXT = {
  rock: 'Solid rock — nothing grows there.',
  channel: 'That is the water channel — plant in soil.',
  tree: 'The old tree stands there — plant in soil.',
  off: 'Outside the garden.',
  occupied: 'Something already grows there.',
  seeds: (a) => `No ${CROPS[a.crop].name.toLowerCase()} seeds left.`,
  empty: (a) => a.type === 'water' ? 'Nothing grows there to water.' : 'Nothing grows there to harvest.',
  unripe: 'Not ripe yet — water it more.',
  ripe: 'Already ripe — harvest it instead.',
  dry: 'The channel runs dry — no crop there drinks.',
  'no-order': (a) => {
    const run = state.run;
    const plot = run && run.plots.get(a.x + ',' + a.y);
    const name = plot && plot.crop ? CROPS[plot.crop].name : 'That crop';
    return `${name} has no market order today.`;
  },
  none: 'Nothing to do.',
};

function denialMessage(reason, action) {
  const m = DENIAL_TEXT[reason];
  if (typeof m === 'function') return m(action);
  return m || 'Nothing to do.';
}

function setTool(tool, crop, quiet) {
  if (tool === 'plant' && crop) state.plantCrop = crop;
  state.tool = tool;
  $('tool-plant-radish').classList.toggle('selected', tool === 'plant' && state.plantCrop === 'radish');
  $('tool-plant-carrot').classList.toggle('selected', tool === 'plant' && state.plantCrop === 'carrot');
  $('tool-plant-pumpkin').classList.toggle('selected', tool === 'plant' && state.plantCrop === 'pumpkin');
  $('tool-water').classList.toggle('selected', tool === 'water');
  $('tool-harvest').classList.toggle('selected', tool === 'harvest');
  const readout = $('tool-readout');
  if (tool === 'plant') readout.textContent = `Planting ${CROPS[state.plantCrop].name} — click a soil plot. Q changes seed.`;
  else if (tool === 'water') readout.textContent = 'Watering — click a growing crop, or a channel to water every fed plot.';
  else if (tool === 'harvest') readout.textContent = 'Harvesting — click a ripe crop with a market order.';
  else readout.textContent = 'Pick a tool, then click a plot — or press Enter to act at the cursor.';
  if (!quiet) sfx.tick();
}

function cycleCrop() {
  const run = state.run;
  if (!run) return;
  const idx = CROP_ORDER.indexOf(state.plantCrop);
  for (let i = 1; i <= CROP_ORDER.length; i++) {
    const next = CROP_ORDER[(idx + i) % CROP_ORDER.length];
    if ((run.seeds[next] || 0) > 0) { setTool('plant', next); return; }
  }
  toast('No seeds left to plant.');
}

function actionAtCursor() {
  const { x, y } = state.cursor;
  if (state.tool === 'plant') return { type: 'plant', crop: state.plantCrop, x, y };
  if (state.tool === 'water') return { type: 'water', x, y };
  if (state.tool === 'harvest') return { type: 'harvest', x, y };
  return null;
}

function tryAct(action) {
  const run = state.run;
  if (!run || state.phase !== 'playing') return false;
  const ok = act(run, action);
  if (!ok) {
    feel.fxCounts.denied++;
    sfx.denied();
    feel.trauma = Math.min(1, feel.trauma + 0.05);
    // A red X marks the cell the denial named, so the reason is
    // visible in the garden as well as in the toast.
    if (typeof action.x === 'number' && typeof action.y === 'number') {
      feel.denials.push({ x: action.x, y: action.y, t: 0 });
    }
    toast(denialMessage(run.deniedReason, action));
    return false;
  }
  const ev = run.lastEvent;
  hideToast();
  if (ev && ev.type === 'plant') {
    feel.fxCounts.plant++;
    sfx.plant();
    feel.trauma = Math.min(1, feel.trauma + 0.08);
    burst(ev.x + 0.5, ev.y + 0.5, '#6b4a2f', 8);
    burst(ev.x + 0.5, ev.y + 0.5, '#7ba05b', 6);
    pushPop(ev.x + 0.5, ev.y, 'PLANTED');
  } else if (ev && ev.type === 'water') {
    // Water feedback varies with the crop's growth, so a long
    // watering run on one pumpkin does not repeat the same cell and
    // text each turn (M2 wart): the pop names the outcome — the crop
    // grows, and when the last water lands it ripens.
    feel.fxCounts.water++;
    if (ev.channel) {
      // Channel water (M4): one turn, every fed plot drinks — the
      // burst lands on each fed plot and the channel names itself.
      feel.fxCounts.channel++;
      sfx.water(0);
      feel.trauma = Math.min(1, feel.trauma + 0.05);
      for (const f of ev.fed) {
        feel.wateredFx = feel.wateredFx.filter((w) => !(w.x === f.x && w.y === f.y));
        feel.wateredFx.push({ x: f.x, y: f.y, t: 0, life: 1.5 });
        burst(f.x + 0.5, f.y + 0.5, '#6fb7d9', 8);
      }
      burst(ev.x + 0.5, ev.y + 0.5, '#6fb7d9', 10);
      feel.lastWaterPop = 'CHANNEL WATER';
      pushPop(ev.x + 0.5, ev.y, 'CHANNEL WATER', '#3a6a8a');
    } else {
      const plot = run.plots.get(ev.x + ',' + ev.y);
      const stageBefore = plot ? plot.stage - 1 : 0;
      const ripening = plot ? plot.stage >= CROPS[plot.crop].need : false;
      sfx.water(Math.max(0, stageBefore));
      feel.trauma = Math.min(1, feel.trauma + 0.05);
      // The drinking state is visible for ~1.5s: the soil darkens, a
      // drop marks the plot, droplets bob above the crop, and the HUD
      // water line counts it (one entry per cell).
      feel.wateredFx = feel.wateredFx.filter((f) => !(f.x === ev.x && f.y === ev.y));
      feel.wateredFx.push({ x: ev.x, y: ev.y, t: 0, life: 1.5 });
      burst(ev.x + 0.5, ev.y + 0.5, '#6fb7d9', 6 + Math.max(0, stageBefore) * 4);
      if (ripening) burst(ev.x + 0.5, ev.y + 0.3, '#e3c878', 6);
      const waterText = ripening ? 'RIPENING' : 'GROWING';
      feel.lastWaterPop = waterText;
      pushPop(ev.x + 0.5, ev.y, waterText, ripening ? '#b8860b' : '#4f7038');
    }
  } else if (ev && ev.type === 'harvest') {
    feel.fxCounts.harvest++;
    sfx.harvest();
    feel.trauma = Math.min(1, feel.trauma + 0.12);
    // The harvested crop stops drinking: its water state goes with it.
    feel.wateredFx = feel.wateredFx.filter((f) => !(f.x === ev.x && f.y === ev.y));
    burst(ev.x + 0.5, ev.y + 0.5, '#e3c878', 18);
    burst(ev.x + 0.5, ev.y + 0.5, CROPS[ev.crop].color, 10);
    feel.shockwaves.push({ x: ev.x + 0.5, y: ev.y + 0.5, t: 0, life: 0.5 });
    pushPop(ev.x + 0.5, ev.y, '+300');
    // The market board flashes gold: the delivery lands there.
    const board = $('market-board');
    board.classList.add('deliver-flash');
    setTimeout(() => board.classList.remove('deliver-flash'), 700);
    toast(`${CROPS[ev.crop].name} to market — ${ordersDone(run)}/${run.level.orders.length} orders`);
  } else if (ev && ev.type === 'wait') {
    // A wait is a real turn: straw dust drifts across the garden
    // and the turn is named, so the turn advance reads even when
    // nothing grows.
    feel.fxCounts.wait++;
    sfx.wait();
    feel.trauma = Math.min(1, feel.trauma + 0.03);
    for (let i = 0; i < 6; i++) {
      feel.particles.push({
        x: 0.5 + Math.random() * run.grid.cols, y: 0.5 + Math.random() * run.grid.rows,
        vx: 0.4 + Math.random() * 0.6, vy: -0.2 - Math.random() * 0.3,
        t: 0, life: 0.6 + Math.random() * 0.4, color: '#d9a441', size: 7,
      });
    }
    pushPop(state.cursor.x + 0.5, state.cursor.y, 'WAITED', '#7a6a55');
  }
  // Growth feedback: every crop that grew this turn pops a leaf
  // burst where it stands, so the turn advance reads at a glance.
  if (ev && ev.grew && ev.grew.length > 0) {
    feel.fxCounts.grow += ev.grew.length;
    sfx.grow();
    for (const g of ev.grew) {
      burst(g.x + 0.5, g.y + 0.5, '#7ba05b', 5);
      feel.growPops.push({ x: g.x + 0.5, y: g.y + 0.5, t: 0 });
    }
  }
  // Scorch feedback (M4): the sun wilts unshaded crops on the
  // scorch turn — a warm flare, a toast, and a WILTED pop on each
  // scorched cell, so the loss reads in under a second.
  if (ev && ev.scorched && ev.scorched.length > 0) {
    feel.fxCounts.scorch++;
    sfx.scorch();
    feel.flashColor = '255,190,80';
    feel.flashT = save.settings.flash ? 0.25 : 0;
    feel.flashMax = 0.25;
    for (const sc of ev.scorched) {
      pushPop(sc.x + 0.5, sc.y, 'WILTED', '#c0653f');
      burst(sc.x + 0.5, sc.y + 0.5, '#e07b39', 8);
    }
    toast(`The scorch wilts ${ev.scorched.length} crop${ev.scorched.length === 1 ? '' : 's'} — shade protects.`);
  }
  updateHud();
  if (run.phase !== 'playing') endRun();
  return true;
}

function tryActAtCursor() {
  const a = actionAtCursor();
  if (!a) { toast('Pick a tool first.'); return false; }
  return tryAct(a);
}

window.addEventListener('keydown', (ev) => {
  ensureAudio();
  const k = ev.key;
  if (k === 'm' || k === 'M') {
    save.settings.muted = !save.settings.muted;
    if (masterGain) masterGain.gain.value = save.settings.muted ? 0 : save.settings.volume;
    persist();
    return;
  }
  if (state.phase === 'playing') {
    if (k === 'p' || k === 'P' || k === 'Escape') { pauseGame(); return; }
    if (k === 'r' || k === 'R') { restartCurrent(); return; }
    if (k === ' ') { ev.preventDefault(); if (!ev.repeat) tryAct({ type: 'wait' }); return; }
    if (k === '1') { if (!ev.repeat) setTool('plant', state.plantCrop); return; }
    if (k === '2') { if (!ev.repeat) setTool('water'); return; }
    if (k === '3') { if (!ev.repeat) setTool('harvest'); return; }
    if (k === 'q' || k === 'Q') { if (!ev.repeat) cycleCrop(); return; }
    if (k === 'Enter') { ev.preventDefault(); if (!ev.repeat) tryActAtCursor(); return; }
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1], A: [-1, 0], D: [1, 0], W: [0, -1], S: [0, 1] };
    const d = dirs[k];
    if (d) {
      ev.preventDefault();
      const run = state.run;
      if (run) {
        state.cursor.x = Math.max(0, Math.min(run.grid.cols - 1, state.cursor.x + d[0]));
        state.cursor.y = Math.max(0, Math.min(run.grid.rows - 1, state.cursor.y + d[1]));
      }
    }
  } else if (state.phase === 'pause' && (k === 'p' || k === 'P' || k === 'Escape' || k === 'Enter')) {
    resumeGame();
  } else if ((state.phase === 'plots' || state.phase === 'howto' || state.phase === 'settings') && k === 'Escape') {
    state.phase = 'menu';
    showScreen('menu');
  }
});

function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'pause';
  showScreen('pause');
}
function resumeGame() {
  if (state.phase !== 'pause') return;
  state.phase = 'playing';
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('market-board').classList.remove('hidden');
  $('tool-bar').classList.remove('hidden');
}

// Buttons (hover tick + press feedback via CSS).
function bind(id, fn) {
  const el = $(id);
  el.addEventListener('click', () => { ensureAudio(); sfx.tick(); fn(); });
  el.addEventListener('mouseenter', () => sfx.tick());
}
bind('btn-play', () => startPlot(Math.min(save.unlocked, LEVELS.length)));
bind('btn-plots', () => { state.phase = 'plots'; showScreen('plots'); });
bind('btn-howto', () => { state.phase = 'howto'; showScreen('howto'); });
bind('btn-settings', () => { state.phase = 'settings'; showScreen('settings'); });
bind('btn-plots-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-howto-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-settings-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-pause', () => pauseGame());
bind('btn-resume', () => resumeGame());
bind('btn-restart', () => restartCurrent());
bind('btn-quit', () => quitToMenu());
bind('btn-next', () => startPlot(Math.min(state.plotId + 1, LEVELS.length)));
bind('btn-complete-menu', () => quitToMenu());
bind('btn-retry', () => startPlot(state.plotId));
bind('btn-gameover-menu', () => quitToMenu());
// Tool buttons: pick the tool, nothing else. An earlier build let
// clicking the picked tool again act at the cursor (a Copperdeep
// lesson) — in a one-action-per-turn game that is a footgun: the
// natural pattern is click-tool, click-cell, repeat, and every
// re-click silently spent a turn (and a seed) at the cursor — the
// live M4 playtest's "volunteer" was exactly this phantom action.
// Keyboard Enter still acts at the cursor (explicit, and it is the
// only way to act without the mouse).
function toolButton(id, tool, crop) {
  const el = $(id);
  el.addEventListener('click', () => {
    ensureAudio();
    if (state.phase !== 'playing') return;
    setTool(tool, crop);
  });
  el.addEventListener('mouseenter', () => sfx.tick());
}
toolButton('tool-plant-radish', 'plant', 'radish');
toolButton('tool-plant-carrot', 'plant', 'carrot');
toolButton('tool-plant-pumpkin', 'plant', 'pumpkin');
toolButton('tool-water', 'water');
toolButton('tool-harvest', 'harvest');
$('tool-wait').addEventListener('click', () => {
  ensureAudio();
  if (state.phase !== 'playing') return;
  tryAct({ type: 'wait' });
});
$('tool-wait').addEventListener('mouseenter', () => sfx.tick());

// Canvas pointer: hover moves the cursor; click acts with the
// selected tool at the clicked cell.
function canvasCell(ev) {
  const rect = canvas.getBoundingClientRect();
  const cx = (ev.clientX - rect.left) * (canvas.width / rect.width);
  const cy = (ev.clientY - rect.top) * (canvas.height / rect.height);
  const run = state.run || state.demoRun;
  if (!run) return null;
  const layout = computeLayout(run.level);
  const gx = Math.floor((cx - layout.ox) / layout.cell);
  const gy = Math.floor((cy - layout.oy) / layout.cell);
  if (gx < 0 || gx >= run.grid.cols || gy < 0 || gy >= run.grid.rows) return null;
  return { x: gx, y: gy };
}
canvas.addEventListener('mousemove', (ev) => {
  const cell = canvasCell(ev);
  if (cell) { state.hover = cell; state.cursor = { ...cell }; }
});
canvas.addEventListener('click', (ev) => {
  ensureAudio();
  if (state.phase !== 'playing') return;
  const cell = canvasCell(ev);
  if (!cell) return;
  state.cursor = { ...cell };
  const a = actionAtCursor();
  if (a) tryAct(a);
});

// Settings wiring.
function applySettings() {
  const s = save.settings;
  $('set-volume').value = Math.round(s.volume * 100);
  $('set-shake').value = Math.round(s.shake * 100);
  $('set-music').checked = s.music;
  $('set-sfx').checked = s.sfx;
  $('set-flash').checked = s.flash;
  $('set-textlarge').checked = s.textSize === 'large';
  $('set-contrast').checked = s.contrast;
  document.body.classList.toggle('text-large', s.textSize === 'large');
  document.body.classList.toggle('high-contrast', s.contrast);
  if (masterGain) masterGain.gain.value = s.muted ? 0 : s.volume;
}
$('set-volume').addEventListener('input', (e) => { save.settings.volume = e.target.value / 100; applySettings(); persist(); });
$('set-shake').addEventListener('input', (e) => { save.settings.shake = e.target.value / 100; persist(); });
$('set-music').addEventListener('change', (e) => setMusic(e.target.checked));
$('set-sfx').addEventListener('change', (e) => { save.settings.sfx = e.target.checked; persist(); });
$('set-flash').addEventListener('change', (e) => { save.settings.flash = e.target.checked; persist(); });
$('set-textlarge').addEventListener('change', (e) => { save.settings.textSize = e.target.checked ? 'large' : 'normal'; applySettings(); persist(); });
$('set-contrast').addEventListener('change', (e) => { save.settings.contrast = !!e.target.checked; applySettings(); persist(); });

// ------------------------------------------------------------------ particles
function burst(gx, gy, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 0.5 + Math.random() * 2.5;
    feel.particles.push({
      x: gx, y: gy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      t: 0, life: 0.4 + Math.random() * 0.4, color, size: 4,
    });
  }
  if (feel.particles.length > 400) feel.particles.splice(0, feel.particles.length - 400);
}

// ------------------------------------------------------------------ layout + render
function computeLayout(level) {
  const W = canvas.width;
  const H = canvas.height;
  const portrait = H > W;
  const dpr = canvas.width / Math.max(1, window.innerWidth);
  const menuMode = state.phase === 'menu' || state.phase === 'plots' || state.phase === 'howto' || state.phase === 'settings';
  const grid = parseLevel(level);
  const topReserve = menuMode ? Math.round(H * 0.04)
    : portrait ? Math.round(300 * dpr)
    : Math.round(130 * dpr);
  const bottomReserve = menuMode ? Math.round(H * 0.04)
    : portrait ? Math.round(240 * dpr)
    : Math.round(120 * dpr);
  const rightReserve = (!menuMode && !portrait && W > 900 * dpr) ? Math.round(280 * dpr) : 0;
  const cell = Math.max(20, Math.floor(Math.min(
    (W - rightReserve) / (grid.cols + 1),
    (H - topReserve - bottomReserve) / (grid.rows + 1.2),
  )));
  const gw = cell * grid.cols;
  const gh = cell * grid.rows;
  const ox = (W - rightReserve - gw) / 2;
  const oy = topReserve + (H - topReserve - bottomReserve - gh) / 2;
  return { cell, ox, oy, gw, gh, portrait, dpr };
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);

function drawCrop(gx, gy, crop, stage, cell, now, px, py) {
  const cx = px(gx + 0.5);
  const cy = py(gy + 0.5);
  const s = cell / 60;
  const def = CROPS[crop];
  const ripe = stage >= def.need;
  ctx.save();
  ctx.translate(cx, cy);
  // Ripe crops breathe gold.
  if (ripe) {
    const pulse = 1 + 0.08 * Math.sin(now * 4 + gx * 2 + gy);
    // Soft gold glow behind the ripe crop (M5): the harvestable
    // crop reads as a reward at a glance, not just a ring.
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, cell * 0.55);
    glow.addColorStop(0, 'rgba(217,164,65,0.4)');
    glow.addColorStop(1, 'rgba(217,164,65,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(217,164,65,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.36 * pulse, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Sprout (M5): every crop starts as two leaves shouldering out
  // of the soil — the garden reads as growing, not as empty soil
  // with a dot.
  if (stage === 0) {
    ctx.strokeStyle = def.leaf;
    ctx.lineWidth = 3 * s;
    ctx.lineCap = 'round';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, 0.06 * cell);
      ctx.quadraticCurveTo(dir * cell * 0.12, -cell * 0.16, dir * cell * 0.2, -cell * 0.22);
      ctx.stroke();
    }
    ctx.fillStyle = def.leaf;
    ctx.beginPath();
    ctx.arc(0, 0.06 * cell, cell * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  if (crop === 'radish') {
    // Three leaves, each with a midrib vein, then the red bulb
    // shouldering out of the soil with a root tail.
    const leaves = [[-0.14, 0.3], [0, 0.38], [0.14, 0.3]];
    for (const [dx, len] of leaves) {
      ctx.strokeStyle = def.leaf;
      ctx.lineWidth = 3 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(dx * cell, -0.05 * cell);
      ctx.quadraticCurveTo(dx * cell * 1.4, -len * cell, dx * cell * 1.8, (-len - 0.08) * cell);
      ctx.stroke();
      // Midrib vein: a darker line down the leaf's curve.
      ctx.strokeStyle = 'rgba(46,30,16,0.35)';
      ctx.lineWidth = 1 * s;
      ctx.beginPath();
      ctx.moveTo(dx * cell, -0.06 * cell);
      ctx.quadraticCurveTo(dx * cell * 1.4, (-len * 0.7) * cell, dx * cell * 1.7, (-len - 0.05) * cell);
      ctx.stroke();
    }
    const r = cell * (stage >= 2 ? 0.21 : 0.14);
    // Root tail first, so the bulb sits over it.
    ctx.strokeStyle = '#e8b7a0';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0.12 * cell + r * 0.7);
    ctx.quadraticCurveTo(cell * 0.03, 0.12 * cell + r + cell * 0.1, 0, 0.12 * cell + r + cell * 0.16);
    ctx.stroke();
    ctx.fillStyle = '#c94f5e';
    ctx.beginPath();
    ctx.arc(0, 0.12 * cell, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(-r * 0.35, 0.12 * cell - r * 0.35, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (crop === 'carrot') {
    // Feathery leaves: five fronds, each with side barbs; the
    // orange shoulder shows as it ripens, ringed like a real carrot.
    ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i++) {
      const spread = i * 0.09;
      const len = 0.22 + (stage >= 2 ? 0.12 : 0) + (i === 0 ? 0.08 : 0);
      ctx.strokeStyle = def.leaf;
      ctx.lineWidth = 2.5 * s;
      ctx.beginPath();
      ctx.moveTo(0, -0.02 * cell);
      ctx.quadraticCurveTo(spread * cell, -len * cell * 0.6, spread * cell * 1.6, -len * cell);
      ctx.stroke();
      // Barbs: short strokes off the frond's midrib.
      ctx.strokeStyle = 'rgba(79,112,56,0.8)';
      ctx.lineWidth = 1.2 * s;
      for (const f of [0.35, 0.65]) {
        const bx = spread * cell * f * 1.2;
        const by = -0.02 * cell - len * cell * 0.6 * f;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - cell * 0.05, by - cell * 0.05);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + cell * 0.05, by - cell * 0.05);
        ctx.stroke();
      }
    }
    if (stage >= 2) {
      const depth = stage >= 3 ? 0.3 : 0.18;
      ctx.fillStyle = '#e07b39';
      ctx.beginPath();
      ctx.moveTo(-cell * 0.12, 0.02 * cell);
      ctx.quadraticCurveTo(0, depth * cell, cell * 0.12, 0.02 * cell);
      ctx.closePath();
      ctx.fill();
      // Shoulder rings.
      ctx.strokeStyle = 'rgba(154,74,44,0.55)';
      ctx.lineWidth = 1.2 * s;
      for (const f of [0.4, 0.7]) {
        ctx.beginPath();
        ctx.moveTo(-cell * 0.12 * (1 - f * 0.4), 0.02 * cell + depth * cell * f * 0.7);
        ctx.quadraticCurveTo(0, 0.02 * cell + depth * cell * f, cell * 0.12 * (1 - f * 0.4), 0.02 * cell + depth * cell * f * 0.7);
        ctx.stroke();
      }
    }
  } else if (crop === 'pumpkin') {
    // Broad vine leaves with veins, curling tendrils, and the fruit
    // swelling orange through the stages, ribbed with a woody stem.
    ctx.fillStyle = def.leaf;
    for (const [dx, dy] of [[-0.2, -0.12], [0.2, -0.12], [0, -0.2]]) {
      ctx.beginPath();
      ctx.ellipse(dx * cell, dy * cell, cell * 0.13, cell * 0.09, dx * 0.8, 0, Math.PI * 2);
      ctx.fill();
      // Leaf vein.
      ctx.strokeStyle = 'rgba(46,30,16,0.3)';
      ctx.lineWidth = 1 * s;
      ctx.beginPath();
      ctx.moveTo(dx * cell - cell * 0.08, dy * cell + cell * 0.04);
      ctx.lineTo(dx * cell + cell * 0.08, dy * cell - cell * 0.05);
      ctx.stroke();
    }
    // Tendril curls.
    ctx.strokeStyle = '#8fae6b';
    ctx.lineWidth = 1.8 * s;
    for (const [tx, ty, dir] of [[0.26, -0.05, 1], [-0.26, -0.02, -1]]) {
      ctx.beginPath();
      ctx.arc(tx * cell + dir * cell * 0.04, ty * cell, cell * 0.05, 0, Math.PI * 1.5);
      ctx.stroke();
    }
    if (stage >= 2) {
      const r = cell * (stage === 2 ? 0.1 : stage === 3 ? 0.17 : 0.24);
      ctx.fillStyle = stage === 2 ? '#7ba05b' : '#e09a2b';
      ctx.beginPath();
      ctx.arc(0, 0.1 * cell, r, 0, Math.PI * 2);
      ctx.fill();
      if (stage >= 3) {
        ctx.strokeStyle = 'rgba(154,74,44,0.6)';
        ctx.lineWidth = 1.5 * s;
        for (const off of [-0.5, 0, 0.5]) {
          ctx.beginPath();
          ctx.ellipse(0, 0.1 * cell, r * 0.55, r * (1 - Math.abs(off) * 0.3), 0, -Math.PI / 2 + off, Math.PI / 2 + off);
          ctx.stroke();
        }
        // Woody stem.
        ctx.strokeStyle = '#5d3d24';
        ctx.lineWidth = 2.5 * s;
        ctx.beginPath();
        ctx.moveTo(0, 0.1 * cell - r);
        ctx.quadraticCurveTo(cell * 0.03, 0.1 * cell - r - cell * 0.08, cell * 0.06, 0.1 * cell - r - cell * 0.1);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

// Deterministic 0..1 hash for texture speckle — same cell, same
// speckle every frame (no Math.random in draw: it would shimmer).
function hash01(a, b, i) {
  const h = (a * 73856093) ^ (b * 19349663) ^ (i * 83492791);
  return ((h >>> 0) % 1000) / 1000;
}

function draw(run, dt) {
  const W = canvas.width;
  const H = canvas.height;
  const now = performance.now() / 1000;
  const level = run.level;
  const grid = run.grid;
  const { cell, ox, oy, gw, gh, portrait } = computeLayout(level);
  const px = (gx) => ox + gx * cell;
  const py = (gy) => oy + gy * cell;

  // Sky: pale blue to warm straw horizon.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#a8c8e0');
  sky.addColorStop(0.55, '#cfe3d8');
  sky.addColorStop(1, '#f2e3c0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Drifting clouds (M5): soft white puffs crossing the sky at
  // different speeds — the menu's live garden has weather now.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 5; i++) {
    const span = W + cell * 6;
    const cx = ((i * 0.23 * W + now * cell * 0.12 * (1 + i * 0.2)) % span) - cell * 3;
    const cy = H * (0.05 + i * 0.035);
    const r = cell * (0.5 + (i % 3) * 0.18);
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, r * 0.45, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + r * 0.7, cy + r * 0.08, r * 0.7, r * 0.35, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - r * 0.7, cy + r * 0.1, r * 0.6, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Distant market stalls (M5): striped awnings on the far hill —
  // the market the board sells to, visible at the garden's edges.
  for (const fx of [0.06, 0.9]) {
    const sx = W * fx;
    const sy = oy - cell * 0.42;
    const sw = cell * 1.5;
    const sh = cell * 0.9;
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(sx - sw / 2, sy, cell * 0.06, sh);
    ctx.fillRect(sx + sw / 2 - cell * 0.06, sy, cell * 0.06, sh);
    // Striped awning: terracotta / straw.
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#c0653f' : '#e3c878';
      ctx.beginPath();
      ctx.moveTo(sx - sw / 2 + (sw * i) / 6, sy);
      ctx.lineTo(sx - sw / 2 + (sw * (i + 1)) / 6, sy);
      ctx.lineTo(sx - sw / 2 + (sw * (i + 1)) / 6 + cell * 0.08, sy - cell * 0.28);
      ctx.lineTo(sx - sw / 2 + (sw * i) / 6 + cell * 0.08, sy - cell * 0.28);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#8a6a48';
    ctx.fillRect(sx - sw * 0.4, sy + sh * 0.55, sw * 0.8, cell * 0.1);
    ctx.fillStyle = '#c94f5e';
    ctx.beginPath();
    ctx.arc(sx - sw * 0.15, sy + sh * 0.5, cell * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e09a2b';
    ctx.beginPath();
    ctx.arc(sx + sw * 0.12, sy + sh * 0.5, cell * 0.07, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sun: crosses the sky as the turn budget burns; drifts in the menu.
  const progress = state.phase === 'playing' || state.phase === 'pause'
    ? Math.min(1, run.turn / Math.max(1, level.budget))
    : ((now % 90) / 90);
  const sunX = W * (0.12 + 0.76 * progress);
  const sunY = H * 0.1 + (1 - Math.sin(progress * Math.PI)) * H * 0.06;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, cell * 2.2);
  sunGlow.addColorStop(0, 'rgba(255, 214, 120, 0.85)');
  sunGlow.addColorStop(1, 'rgba(255, 214, 120, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(sunX - cell * 2.2, sunY - cell * 2.2, cell * 4.4, cell * 4.4);
  ctx.fillStyle = '#ffd678';
  ctx.beginPath();
  ctx.arc(sunX, sunY, cell * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(217,164,65,0.9)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + now * 0.1;
    ctx.beginPath();
    ctx.moveTo(sunX + Math.cos(a) * cell * 0.55, sunY + Math.sin(a) * cell * 0.55);
    ctx.lineTo(sunX + Math.cos(a) * cell * 0.75, sunY + Math.sin(a) * cell * 0.75);
    ctx.stroke();
  }

  // Layered hills behind the garden.
  ctx.fillStyle = '#8fae7d';
  ctx.beginPath();
  ctx.moveTo(0, oy - cell * 0.4);
  for (let x = 0; x <= W; x += 40) ctx.lineTo(x, oy - cell * 0.4 - Math.sin(x * 0.004 + 1) * cell * 0.5);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7ba05b';
  ctx.beginPath();
  ctx.moveTo(0, oy + cell * 0.1);
  for (let x = 0; x <= W; x += 40) ctx.lineTo(x, oy + cell * 0.1 - Math.sin(x * 0.006 + 4) * cell * 0.35);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();

  // Shake (trauma-squared, decays in real time).
  const shakeAmp = feel.trauma * feel.trauma * 14 * save.settings.shake;
  const sx = (Math.random() - 0.5) * 2 * shakeAmp;
  const sy = (Math.random() - 0.5) * 2 * shakeAmp;
  ctx.save();
  ctx.translate(W / 2 + sx, H / 2 + sy);
  const zoom = 1 + (feel.zoomT > 0 ? feel.zoomT * 0.05 : 0);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -H / 2);

  // Fence (M5): wooden posts + rails along the terrace top edge —
  // the garden's boundary, drawn with the garden (inside shake).
  ctx.strokeStyle = '#7a5a3a';
  ctx.fillStyle = '#8a6a48';
  const fenceY = oy - cell * 0.18;
  ctx.lineWidth = Math.max(2, cell * 0.045);
  ctx.beginPath();
  ctx.moveTo(ox - cell * 0.3, fenceY - cell * 0.12);
  ctx.lineTo(ox + gw + cell * 0.3, fenceY - cell * 0.12);
  ctx.moveTo(ox - cell * 0.3, fenceY + cell * 0.02);
  ctx.lineTo(ox + gw + cell * 0.3, fenceY + cell * 0.02);
  ctx.stroke();
  for (let fx = ox - cell * 0.3; fx <= ox + gw + cell * 0.3; fx += cell * 0.8) {
    ctx.fillRect(fx - cell * 0.03, fenceY - cell * 0.3, cell * 0.06, cell * 0.36);
    ctx.beginPath();
    ctx.arc(fx, fenceY - cell * 0.3, cell * 0.03, Math.PI, 0);
    ctx.fill();
  }

  // Terrace bands: each row is a soil terrace with a terracotta
  // retaining edge; straw path between rows.
  for (let y = 0; y < grid.rows; y++) {
    const bandY = py(y);
    ctx.fillStyle = y % 2 === 0 ? '#8a6a48' : '#82643f';
    ctx.fillRect(ox - cell * 0.08, bandY, cell * (grid.cols + 0.16), cell);
    ctx.fillStyle = '#c0653f';
    ctx.fillRect(ox - cell * 0.08, bandY + cell - cell * 0.1, cell * (grid.cols + 0.16), cell * 0.1);
    ctx.fillStyle = 'rgba(227,200,120,0.5)';
    ctx.fillRect(ox - cell * 0.08, bandY + cell - cell * 0.13, cell * (grid.cols + 0.16), cell * 0.03);
    // Terracotta wear (M5): darker streaks down the retaining
    // edge, deterministic per row so the wall reads handmade.
    ctx.fillStyle = 'rgba(90,40,20,0.35)';
    for (let i = 0; i < 5; i++) {
      const wx = ox - cell * 0.08 + hash01(y, i, 3) * cell * (grid.cols + 0.16);
      ctx.fillRect(wx, bandY + cell - cell * 0.1, Math.max(1.5, cell * 0.02), cell * (0.04 + hash01(y, i, 7) * 0.06));
    }
  }

  // Hedgerow (M5): a row of berry bushes below the garden, where
  // the terrace meets the path — drawn only when the tool bar
  // leaves room for it.
  const hedgeY = oy + gh + cell * 0.45;
  if (hedgeY < H - cell * 0.9) {
    for (let hx = ox - cell * 0.2; hx <= ox + gw + cell * 0.2; hx += cell * 0.55) {
      const hr = cell * (0.26 + hash01(Math.round(hx), 5, 1) * 0.08);
      ctx.fillStyle = '#4f7038';
      ctx.beginPath();
      ctx.arc(hx, hedgeY, hr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5d8146';
      ctx.beginPath();
      ctx.arc(hx - hr * 0.3, hedgeY - hr * 0.25, hr * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c94f5e';
      for (let b = 0; b < 3; b++) {
        ctx.beginPath();
        ctx.arc(hx + (hash01(Math.round(hx), b, 9) - 0.5) * hr * 1.4, hedgeY + (hash01(Math.round(hx), b, 4) - 0.5) * hr, cell * 0.035, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Foreground hill (M5): in portrait the garden is width-bound
  // and a flat green band sat below it — a low foreground hill
  // with wildflowers gives the bottom of the frame its own layer
  // instead of empty lawn.
  if (portrait) {
    const hillTop = H - cell * 2.2;
    ctx.fillStyle = '#6d8f57';
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, hillTop + cell * 0.4);
    ctx.quadraticCurveTo(W * 0.5, hillTop - cell * 0.6, W, hillTop + cell * 0.3);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < 14; i++) {
      const fx = hash01(i, 13, 2) * W;
      const fy = hillTop + cell * (0.3 + hash01(i, 7, 5) * 1.4);
      ctx.fillStyle = ['#c94f5e', '#e3c878', '#f7efdd'][i % 3];
      ctx.beginPath();
      ctx.arc(fx, fy, cell * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Cells.
  for (const c of grid.cells) {
    const x0 = px(c.x);
    const y0 = py(c.y);
    if (c.kind === '.') {
      const plot = run.plots.get(c.x + ',' + c.y);
      // Drinking plots read dark + wet: the visible water state is
      // wateredFx, not the sim flag (consumed inside the act).
      const drinking = feel.wateredFx.some((f) => f.x === c.x && f.y === c.y);
      const vary = ((c.x * 31 + c.y * 17) % 3);
      ctx.fillStyle = drinking ? '#5d3d24' : ['#6b4a2f', '#755133', '#64452c'][vary];
      ctx.beginPath();
      ctx.roundRect(x0 + 2, y0 + 2, cell - 4, cell - 4, cell * 0.08);
      ctx.fill();
      // Furrows.
      ctx.strokeStyle = 'rgba(46,30,16,0.55)';
      ctx.lineWidth = Math.max(1, cell * 0.03);
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(x0 + cell * 0.12, y0 + (cell * i) / 4);
        ctx.lineTo(x0 + cell * 0.88, y0 + (cell * i) / 4);
        ctx.stroke();
      }
      // Soil speckle (M5): deterministic pebbles + crumbs so no
      // two plots share the same flat fill.
      for (let i = 0; i < 4; i++) {
        const sx = x0 + cell * (0.12 + hash01(c.x, c.y, i) * 0.76);
        const sy = y0 + cell * (0.12 + hash01(c.x, c.y, i + 11) * 0.76);
        ctx.fillStyle = i % 2 === 0 ? 'rgba(46,30,16,0.28)' : 'rgba(247,239,221,0.14)';
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1, cell * 0.025), 0, Math.PI * 2);
        ctx.fill();
      }
      // Shade wash (M4, deepened M5): a shaded plot reads cool and
      // still — the tree's shadow is the reason it drinks twice as
      // slow. M4's wash was too subtle to read as a mechanic, so
      // the wash is darker now and dappled with leaf-shadow blobs.
      if (shadeAt(level, c.x, c.y)) {
        ctx.fillStyle = 'rgba(58,84,120,0.36)';
        ctx.beginPath();
        ctx.roundRect(x0 + 2, y0 + 2, cell - 4, cell - 4, cell * 0.08);
        ctx.fill();
        ctx.fillStyle = 'rgba(40,60,90,0.22)';
        ctx.beginPath();
        ctx.ellipse(x0 + cell * 0.3, y0 + cell * 0.32, cell * 0.2, cell * 0.13, 0.4, 0, Math.PI * 2);
        ctx.ellipse(x0 + cell * 0.68, y0 + cell * 0.68, cell * 0.22, cell * 0.14, -0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      if (drinking) {
        // Water drop mark: this plot drinks this turn.
        ctx.fillStyle = '#6fb7d9';
        ctx.beginPath();
        ctx.arc(x0 + cell * 0.82, y0 + cell * 0.18, cell * 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (c.kind === '#') {
      ctx.fillStyle = '#8d8578';
      ctx.beginPath();
      ctx.moveTo(x0 + cell * 0.15, y0 + cell * 0.8);
      ctx.lineTo(x0 + cell * 0.2, y0 + cell * 0.35);
      ctx.lineTo(x0 + cell * 0.5, y0 + cell * 0.15);
      ctx.lineTo(x0 + cell * 0.82, y0 + cell * 0.4);
      ctx.lineTo(x0 + cell * 0.85, y0 + cell * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.moveTo(x0 + cell * 0.25, y0 + cell * 0.4);
      ctx.lineTo(x0 + cell * 0.5, y0 + cell * 0.2);
      ctx.lineTo(x0 + cell * 0.68, y0 + cell * 0.42);
      ctx.closePath();
      ctx.fill();
      // Moss on the shaded side + a facet line (M5 texture).
      ctx.fillStyle = 'rgba(79,112,56,0.55)';
      ctx.beginPath();
      ctx.ellipse(x0 + cell * 0.62, y0 + cell * 0.62, cell * 0.16, cell * 0.09, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(58,44,30,0.35)';
      ctx.lineWidth = Math.max(1, cell * 0.02);
      ctx.beginPath();
      ctx.moveTo(x0 + cell * 0.5, y0 + cell * 0.15);
      ctx.lineTo(x0 + cell * 0.48, y0 + cell * 0.8);
      ctx.stroke();
    } else if (c.kind === '~') {
      // Sky-blue channel with animated shimmer.
      ctx.fillStyle = '#6fb7d9';
      ctx.beginPath();
      ctx.roundRect(x0 + 2, y0 + 2, cell - 4, cell - 4, cell * 0.08);
      ctx.fill();
      // Stone edging (M5): small stones along the channel's sides.
      ctx.fillStyle = '#a89a86';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(x0 + cell * 0.08, y0 + cell * (0.2 + i * 0.3), cell * 0.05, 0, Math.PI * 2);
        ctx.arc(x0 + cell * 0.92, y0 + cell * (0.35 + i * 0.3), cell * 0.05, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = Math.max(1, cell * 0.04);
      for (let i = 0; i < 2; i++) {
        const yy = y0 + cell * (0.35 + i * 0.3) + Math.sin(now * 2 + c.x + i * 2) * cell * 0.05;
        ctx.beginPath();
        ctx.moveTo(x0 + cell * 0.2, yy);
        ctx.quadraticCurveTo(x0 + cell * 0.5, yy - cell * 0.06, x0 + cell * 0.8, yy);
        ctx.stroke();
      }
      // Sparkle glints riding the flow (M5).
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 2; i++) {
        const glint = 0.5 + 0.5 * Math.sin(now * 3 + c.x * 2 + c.y + i * 2.4);
        ctx.globalAlpha = 0.25 + 0.6 * glint;
        ctx.beginPath();
        ctx.arc(x0 + cell * (0.3 + i * 0.4), y0 + cell * (0.5 + 0.2 * Math.sin(now * 2 + i)), cell * 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (c.kind === 'T') {
      // Old shade tree: barked trunk + layered five-canopy crown
      // (M5: two extra canopy lobes + leaf dots so the crown reads
      // as foliage, not three flat circles).
      ctx.fillStyle = '#5d3d24';
      ctx.fillRect(x0 + cell * 0.44, y0 + cell * 0.5, cell * 0.12, cell * 0.42);
      ctx.strokeStyle = 'rgba(46,30,16,0.5)';
      ctx.lineWidth = Math.max(1, cell * 0.02);
      ctx.beginPath();
      ctx.moveTo(x0 + cell * 0.47, y0 + cell * 0.55);
      ctx.lineTo(x0 + cell * 0.45, y0 + cell * 0.88);
      ctx.moveTo(x0 + cell * 0.53, y0 + cell * 0.55);
      ctx.lineTo(x0 + cell * 0.55, y0 + cell * 0.88);
      ctx.stroke();
      ctx.fillStyle = '#4f7038';
      for (const [dx, dy, r] of [[-0.18, -0.18, 0.22], [0.18, -0.18, 0.22], [0, -0.32, 0.26], [-0.08, -0.08, 0.18], [0.1, -0.06, 0.17]]) {
        ctx.beginPath();
        ctx.arc(x0 + cell * (0.5 + dx), y0 + cell * (0.5 + dy), cell * r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#5d8146';
      for (const [dx, dy] of [[-0.12, -0.3], [0.14, -0.28], [0, -0.4]]) {
        ctx.beginPath();
        ctx.arc(x0 + cell * (0.5 + dx), y0 + cell * (0.5 + dy), cell * 0.07, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(x0 + cell * 0.42, y0 + cell * 0.2, cell * 0.1, 0, Math.PI * 2);
      ctx.fill();
      // Shade pool on the soil beside it.
      ctx.fillStyle = 'rgba(58,44,30,0.18)';
      ctx.beginPath();
      ctx.ellipse(x0 + cell * 0.5, y0 + cell * 0.95, cell * 0.55, cell * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Flanking scenery (M5): on wide screens the garden used to sit
  // small in a large empty hillside (M1/M4 carry). Where a side band
  // is wide enough, it holds the gardener's potting bench (left)
  // and a market stall (right) — the garden's world, not empty sky.
  const leftBand = ox;
  const rightBand = W - (ox + gw);
  const bandNeed = cell * 2.2;
  if (leftBand > bandNeed) {
    const bx = ox / 2;
    const by = oy + gh * 0.45;
    const bw = cell * 1.7;
    // Bench: wooden top + legs + shelf.
    ctx.fillStyle = '#8a6a48';
    ctx.fillRect(bx - bw / 2, by, bw, cell * 0.12);
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(bx - bw / 2 + cell * 0.06, by + cell * 0.12, cell * 0.08, cell * 0.5);
    ctx.fillRect(bx + bw / 2 - cell * 0.14, by + cell * 0.12, cell * 0.08, cell * 0.5);
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(bx - bw / 2 + cell * 0.06, by + cell * 0.38, bw - cell * 0.12, cell * 0.07);
    // Seed packets on the bench (radish / carrot / pumpkin colours).
    const packetCols = ['#c94f5e', '#e07b39', '#e09a2b'];
    for (let i = 0; i < 3; i++) {
      const px0 = bx - bw / 2 + cell * 0.12 + i * cell * 0.5;
      ctx.fillStyle = packetCols[i];
      ctx.beginPath();
      ctx.roundRect(px0, by - cell * 0.42, cell * 0.38, cell * 0.42, cell * 0.04);
      ctx.fill();
      ctx.fillStyle = '#f7efdd';
      ctx.fillRect(px0 + cell * 0.06, by - cell * 0.3, cell * 0.26, cell * 0.05);
      ctx.fillRect(px0 + cell * 0.06, by - cell * 0.18, cell * 0.26, cell * 0.05);
    }
    // Watering can beside the bench.
    ctx.fillStyle = '#6fb7d9';
    ctx.beginPath();
    ctx.roundRect(bx + bw / 2 - cell * 0.5, by - cell * 0.34, cell * 0.5, cell * 0.34, cell * 0.06);
    ctx.fill();
    ctx.strokeStyle = '#6fb7d9';
    ctx.lineWidth = Math.max(2, cell * 0.05);
    ctx.beginPath();
    ctx.moveTo(bx + bw / 2 - cell * 0.5, by - cell * 0.26);
    ctx.lineTo(bx + bw / 2 - cell * 0.78, by - cell * 0.05);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx + bw / 2 - cell * 0.02, by - cell * 0.3, cell * 0.09, 0, Math.PI * 2);
    ctx.stroke();
    // Clay pot under the bench.
    ctx.fillStyle = '#c0653f';
    ctx.beginPath();
    ctx.moveTo(bx - cell * 0.2, by + cell * 0.62);
    ctx.lineTo(bx + cell * 0.2, by + cell * 0.62);
    ctx.lineTo(bx + cell * 0.13, by + cell * 0.92);
    ctx.lineTo(bx - cell * 0.13, by + cell * 0.92);
    ctx.closePath();
    ctx.fill();
  }
  if (rightBand > bandNeed + cell * 1.6) {
    // The market board (DOM) occupies the top-right; the stall
    // stands below it, centred on the garden's middle height.
    const sx = ox + gw + (rightBand - cell * 1.6) / 2 + cell * 0.8;
    const sy = oy + gh * 0.35;
    const sw = cell * 1.9;
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(sx - sw / 2, sy, cell * 0.07, cell * 1.5);
    ctx.fillRect(sx + sw / 2 - cell * 0.07, sy, cell * 0.07, cell * 1.5);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#c0653f' : '#e3c878';
      ctx.beginPath();
      ctx.moveTo(sx - sw / 2 + (sw * i) / 6, sy + cell * 0.1);
      ctx.lineTo(sx - sw / 2 + (sw * (i + 1)) / 6, sy + cell * 0.1);
      ctx.lineTo(sx - sw / 2 + (sw * (i + 1)) / 6 + cell * 0.1, sy - cell * 0.3);
      ctx.lineTo(sx - sw / 2 + (sw * i) / 6 + cell * 0.1, sy - cell * 0.3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#8a6a48';
    ctx.fillRect(sx - sw * 0.45, sy + cell * 0.95, sw * 0.9, cell * 0.14);
    // Basket of crops on the counter.
    ctx.fillStyle = '#a87c4a';
    ctx.beginPath();
    ctx.moveTo(sx - cell * 0.3, sy + cell * 0.95);
    ctx.lineTo(sx + cell * 0.3, sy + cell * 0.95);
    ctx.lineTo(sx + cell * 0.22, sy + cell * 0.72);
    ctx.lineTo(sx - cell * 0.22, sy + cell * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c94f5e';
    ctx.beginPath();
    ctx.arc(sx - cell * 0.14, sy + cell * 0.68, cell * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e09a2b';
    ctx.beginPath();
    ctx.arc(sx + cell * 0.02, sy + cell * 0.66, cell * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e07b39';
    ctx.beginPath();
    ctx.arc(sx + cell * 0.17, sy + cell * 0.68, cell * 0.07, 0, Math.PI * 2);
    ctx.fill();
    // Lantern hanging from the stall.
    ctx.strokeStyle = '#5d3d24';
    ctx.lineWidth = Math.max(1.5, cell * 0.03);
    ctx.beginPath();
    ctx.moveTo(sx + sw * 0.3, sy - cell * 0.28);
    ctx.lineTo(sx + sw * 0.3, sy - cell * 0.05);
    ctx.stroke();
    ctx.fillStyle = '#ffd678';
    ctx.beginPath();
    ctx.arc(sx + sw * 0.3, sy + cell * 0.02, cell * 0.07, 0, Math.PI * 2);
    ctx.fill();
  }

  // Channel-feed highlight (M4): with the water tool picked, the
  // channel under the cursor (or hover) shows the plots it feeds —
  // the water's reach, before the turn is spent.
  if (state.phase === 'playing' && state.tool === 'water') {
    const focus = state.hover || state.cursor;
    if (focus) {
      const focusCell = grid.cells.find((c) => c.x === focus.x && c.y === focus.y);
      if (focusCell && focusCell.kind === '~') {
        const fed = channelFlow(level, focus.x, focus.y);
        ctx.strokeStyle = 'rgba(111,183,217,0.95)';
        ctx.lineWidth = Math.max(2, cell * 0.05);
        ctx.strokeRect(px(focus.x) + 3, py(focus.y) + 3, cell - 6, cell - 6);
        ctx.strokeStyle = 'rgba(111,183,217,0.7)';
        for (const f of fed) ctx.strokeRect(px(f.x) + 4, py(f.y) + 4, cell - 8, cell - 8);
      }
    }
  }

  // Crops.
  for (const p of run.plots.values()) {
    if (!p.crop) continue;
    // Soil shadow (M5): a soft dark ellipse grounds the crop on
    // its plot, so the plant reads as standing in the soil.
    ctx.fillStyle = 'rgba(46,30,16,0.3)';
    ctx.beginPath();
    ctx.ellipse(px(p.x + 0.5), py(p.y + 0.78), cell * 0.3, cell * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    const pop = feel.growPops.find((g) => g.x === p.x + 0.5 && g.y === p.y + 0.5);
    const bounce = pop ? 1 + 0.25 * Math.max(0, 1 - pop.t / 0.4) : 1;
    ctx.save();
    ctx.translate(px(p.x + 0.5), py(p.y + 0.5));
    ctx.scale(bounce, bounce);
    ctx.translate(-px(p.x + 0.5), -py(p.y + 0.5));
    drawCrop(p.x, p.y, p.crop, p.stage, cell, now, px, py);
    ctx.restore();
    if (feel.wateredFx.some((f) => f.x === p.x && f.y === p.y)) {
      // Water shimmer: two droplets bob above a crop that is
      // drinking this turn, so the water state reads in the world.
      ctx.fillStyle = 'rgba(111,183,217,0.9)';
      for (let i = 0; i < 2; i++) {
        const bob = Math.sin(now * 3 + p.x * 2 + i * 2.4) * cell * 0.05;
        ctx.beginPath();
        ctx.arc(px(p.x + 0.5) + (i === 0 ? -cell * 0.14 : cell * 0.14), py(p.y) - cell * 0.08 + bob, cell * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Water gauge (M4): one droplet pip per watered turn the crop
    // still owes — filled as it drinks. A shaded crop owes twice
    // as many, and a banked shade tick fills one pip. M5: bigger
    // pips, and an 8-pip row wraps to two rows of four — the single
    // tight row was unreadable at a glance (M4 playtest).
    if (p.stage < CROPS[p.crop].need) {
      const shaded = shadeAt(level, p.x, p.y);
      const total = shaded ? CROPS[p.crop].need * 2 : CROPS[p.crop].need;
      const filled = shaded ? p.stage * 2 + (p.shade || 0) : p.stage;
      const pipR = Math.max(2.5, cell * 0.062);
      const gap = pipR * 2 + 3;
      const perRow = total > 4 ? Math.ceil(total / 2) : total;
      const rows = total > 4 ? 2 : 1;
      for (let i = 0; i < total; i++) {
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const inRow = row === rows - 1 && rows > 1 && total % perRow !== 0 ? total % perRow : perRow;
        const pipX = px(p.x + 0.5) + (col - (inRow - 1) / 2) * gap;
        const pipY = py(p.y + 1) - cell * 0.08 - (rows - 1 - row) * gap;
        ctx.beginPath();
        ctx.arc(pipX, pipY, pipR, 0, Math.PI * 2);
        if (i < filled) { ctx.fillStyle = '#6fb7d9'; ctx.fill(); }
        else { ctx.strokeStyle = 'rgba(111,183,217,0.9)'; ctx.lineWidth = 1.5; ctx.stroke(); }
      }
    }
  }

  // Cursor: terracotta corner ticks on the cursor cell (playing only).
  if (state.phase === 'playing') {
    const cx = px(state.cursor.x);
    const cy = py(state.cursor.y);
    ctx.strokeStyle = '#c0653f';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const t = cell * 0.22;
    const corners = [
      [[cx, cy + t], [cx, cy], [cx + t, cy]],
      [[cx + cell - t, cy], [cx + cell, cy], [cx + cell, cy + t]],
      [[cx, cy + cell - t], [cx, cy + cell], [cx + t, cy + cell]],
      [[cx + cell - t, cy + cell], [cx + cell, cy + cell], [cx + cell, cy + cell - t]],
    ];
    for (const [[x1, y1], [x2, y2], [x3, y3]] of corners) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
      ctx.stroke();
    }
    // Hover ring (mouse position, fainter).
    if (state.hover && (state.hover.x !== state.cursor.x || state.hover.y !== state.cursor.y)) {
      ctx.strokeStyle = 'rgba(192,101,63,0.4)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px(state.hover.x) + 3, py(state.hover.y) + 3, cell - 6, cell - 6);
    }
  }

  // Shockwave rings (grid space).
  for (const s of feel.shockwaves) {
    const k = s.t / s.life;
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.8;
    ctx.strokeStyle = '#e3c878';
    ctx.lineWidth = Math.max(1, cell * 0.08 * (1 - k));
    ctx.beginPath();
    ctx.arc(px(s.x), py(s.y), k * cell * 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Particles (grid space).
  for (const p of feel.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.color;
    const s = p.size || 4;
    ctx.fillRect(px(p.x) - s / 2, py(p.y) - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  // Denial markers: a fading red X on the cell the denial named.
  // Cream under-stroke + deep red, drawn thick: it must read over
  // grey rock in a still, not just in motion. It lives as long as
  // the toast that names the reason (2.2s), at full opacity for the
  // first second — the live re-check caught the old 0.5s hold faded.
  for (const d of feel.denials) {
    const k = d.t < 1.0 ? 1 : Math.max(0, 1 - (d.t - 1.0) / 1.2);
    if (k <= 0) continue;
    ctx.globalAlpha = k;
    const cx0 = px(d.x);
    const cy0 = py(d.y);
    const m = cell * 0.22;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(247,239,221,0.95)';
    ctx.lineWidth = Math.max(3, cell * 0.08) + 4;
    ctx.beginPath();
    ctx.moveTo(cx0 + m, cy0 + m);
    ctx.lineTo(cx0 + cell - m, cy0 + cell - m);
    ctx.moveTo(cx0 + cell - m, cy0 + m);
    ctx.lineTo(cx0 + m, cy0 + cell - m);
    ctx.stroke();
    ctx.strokeStyle = '#a93242';
    ctx.lineWidth = Math.max(3, cell * 0.08);
    ctx.beginPath();
    ctx.moveTo(cx0 + m, cy0 + m);
    ctx.lineTo(cx0 + cell - m, cy0 + cell - m);
    ctx.moveTo(cx0 + cell - m, cy0 + m);
    ctx.lineTo(cx0 + m, cy0 + cell - m);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Score pops. Cream fill + the event's dark colour as the
  // outline: a dark fill on dark soil (or a green fill on a green
  // hill) leaves only the outline visible — the old halo read as a
  // hollow ghost. Full opacity for the first second, then a 0.9s
  // fade (total life 1.9s), so a still taken a beat after the tap
  // catches the words solid.
  ctx.font = `bold ${Math.max(14, cell * 0.32)}px Georgia, serif`;
  ctx.textAlign = 'center';
  for (const pop of feel.pops) {
    ctx.globalAlpha = pop.t < 1.0 ? 1 : Math.max(0, 1 - (pop.t - 1.0) / 0.9);
    // A long pop ("CHANNEL WATER") must not span the garden and
    // clip the HUD: scale the font down so it fits ~2.2 cells.
    // M5: pops shrank a touch — "PLANTED" read oversized (M4 playtest).
    let size = Math.max(14, cell * 0.32);
    ctx.font = `bold ${size}px Georgia, serif`;
    let w = ctx.measureText(pop.text).width;
    const maxW = cell * 2.2;
    if (w > maxW) {
      size = Math.max(12, size * maxW / w);
      ctx.font = `bold ${size}px Georgia, serif`;
      w = ctx.measureText(pop.text).width;
    }
    // Clamp the pop inside the canvas: a pop on an edge cell must
    // not run off the garden and under the HUD pills.
    const cx = Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, px(pop.x)));
    // Cream fill, dark outline: the words must read over sky,
    // hill and soil alike (live M3 playtest note — the pops were
    // easy to miss; a dark fill on dark soil reads as a hollow
    // ghost, and green-on-green vanishes entirely).
    ctx.lineWidth = Math.max(4, cell * 0.08);
    ctx.strokeStyle = pop.color || '#9a4a2c';
    ctx.strokeText(pop.text, cx, py(pop.y) - pop.t * 30);
    ctx.fillStyle = '#f7efdd';
    ctx.fillText(pop.text, cx, py(pop.y) - pop.t * 30);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // Sunlight wash (M5): a warm glow that follows the sun across
  // the sky, so the light has a direction and the garden warms as
  // the day burns down. Kept faint — the HUD is DOM above this,
  // and the garden must never wash out.
  const wash = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, cell * 5);
  wash.addColorStop(0, 'rgba(255,214,120,0.10)');
  wash.addColorStop(1, 'rgba(255,214,120,0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, W, H);

  // Flash overlay.
  if (feel.flashT > 0 && save.settings.flash) {
    ctx.fillStyle = `rgba(${feel.flashColor},${(feel.flashT / Math.max(0.01, feel.flashMax)) * 0.3})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ------------------------------------------------------------------ main loop
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;

  // FPS guard: sustained <28fps drops the DPR cap.
  fpsFrames++; fpsTime += rawDt;
  if (fpsTime >= 1) {
    fpsShown = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
    if (fpsShown < 28 && dprCap > 1) { fpsLowT++; if (fpsLowT >= 2) triggerFpsGuard(); }
    else fpsLowT = 0;
    const pr = $('perf-readout');
    if (pr) pr.textContent = `${fpsShown} fps · render scale ${dprCap}x${dprCap < 2 ? ' · FPS guard active' : ''}`;
  }

  // Feel timers run on real seconds.
  feel.trauma = Math.max(0, feel.trauma - rawDt * 1.6);
  feel.flashT = Math.max(0, feel.flashT - rawDt);
  feel.zoomT = Math.max(0, feel.zoomT - rawDt);
  feel.slowMoT = Math.max(0, feel.slowMoT - rawDt);
  feel.hitStopT = Math.max(0, feel.hitStopT - rawDt);
  feel.timeScale = feel.hitStopT > 0 ? 0.05 : (feel.slowMoT > 0 ? 0.35 : 1);
  for (let i = feel.particles.length - 1; i >= 0; i--) {
    const p = feel.particles[i];
    p.t += rawDt; p.x += p.vx * rawDt; p.y += p.vy * rawDt;
    if (p.t >= p.life) feel.particles.splice(i, 1);
  }
  for (let i = feel.pops.length - 1; i >= 0; i--) {
    feel.pops[i].t += rawDt;
    if (feel.pops[i].t >= 1.9) feel.pops.splice(i, 1);
  }
  for (let i = feel.shockwaves.length - 1; i >= 0; i--) {
    feel.shockwaves[i].t += rawDt;
    if (feel.shockwaves[i].t >= feel.shockwaves[i].life) feel.shockwaves.splice(i, 1);
  }
  for (let i = feel.growPops.length - 1; i >= 0; i--) {
    feel.growPops[i].t += rawDt;
    if (feel.growPops[i].t >= 0.4) feel.growPops.splice(i, 1);
  }
  for (let i = feel.denials.length - 1; i >= 0; i--) {
    feel.denials[i].t += rawDt;
    if (feel.denials[i].t >= 2.2) feel.denials.splice(i, 1);
  }
  for (let i = feel.wateredFx.length - 1; i >= 0; i--) {
    feel.wateredFx[i].t += rawDt;
    if (feel.wateredFx[i].t >= feel.wateredFx[i].life) feel.wateredFx.splice(i, 1);
  }

  const dt = rawDt * feel.timeScale;

  if (state.phase === 'playing' && state.run) {
    state.elapsed += dt;
    const timeText = `Time ${formatTime(state.elapsed)}`;
    const timeEl = $('hud-time');
    if (timeEl.textContent !== timeText) timeEl.textContent = timeText;
    // The water line follows the drinking state: it clears when the
    // shimmer fades, so the HUD never shows a stale "drinking".
    const w = feel.wateredFx.length;
    const waterText = w === 0 ? 'Water: none drinking' : `Water: ${w} crop${w === 1 ? '' : 's'} drinking`;
    const waterEl = $('hud-water');
    if (waterEl.textContent !== waterText) waterEl.textContent = waterText;
    if (state.autopilot) {
      state.autopilotTimer -= rawDt;
      if (state.autopilotTimer <= 0) {
        if (state.autopilotPath.length === 0 && state.run.phase === 'playing') {
          const sol = solveFromRun(state.run);
          state.autopilotPath = sol ? [...sol.path] : [];
        }
        const next = state.autopilotPath.shift();
        if (next !== undefined) { tryAct(next); state.autopilotTimer = 0.45; }
      }
    }
    draw(state.run, dt);
  } else if (state.phase === 'menu' || state.phase === 'plots' || state.phase === 'howto' || state.phase === 'settings') {
    // Live attract demo: the solver tends each plot behind the menu,
    // cycling 1 -> 2 -> 3 — capped at 3, because a late-plot solve
    // (L12) would freeze the menu for seconds. Each step solves from
    // the CURRENT state, so the demo keeps moving through distinct states.
    if (!state.demoRun) { state.demoRun = startRun(state.demoPlot); state.demoTimer = 0.8; }
    state.demoTimer -= rawDt;
    if (state.demoTimer <= 0) {
      if (state.demoRun.phase === 'won' || state.demoRun.phase === 'lost') {
        state.demoPlot = state.demoPlot >= 3 ? 1 : state.demoPlot + 1;
        state.demoRun = startRun(state.demoPlot);
        state.demoTimer = 1.1;
      } else {
        const sol = solveFromRun(state.demoRun);
        if (sol && sol.path.length > 0) {
          act(state.demoRun, sol.path[0]);
          state.demoTimer = 0.8;
        } else {
          state.demoPlot = state.demoPlot >= 3 ? 1 : state.demoPlot + 1;
          state.demoRun = startRun(state.demoPlot);
          state.demoTimer = 1.1;
        }
      }
    }
    draw(state.demoRun, dt);
  } else if (state.run) {
    draw(state.run, dt);
  }
}

function triggerFpsGuard() {
  if (dprCap <= 1) return;
  dprCap = 1;
  resize();
}

// ------------------------------------------------------------------ hooks (tests + playtests)
function info() {
  const run = state.run || state.demoRun;
  if (!run) return { time: 0, turns: 0, score: 0, harvested: 0, total: 0, plotId: 0 };
  const layout = computeLayout(run.level);
  return {
    time: state.elapsed,
    turns: run.turn,
    turnsLeft: run.level.budget - run.turn,
    score: run.score,
    harvested: run.harvested,
    total: run.level.orders.length,
    ordersDone: ordersDone(run),
    plotId: run.level.id,
    phase: run.phase,
    frostTurn: run.level.frostTurn,
    scorchTurn: run.level.scorchTurn,
    frostIn: run.level.frostTurn - run.turn,
    scorchIn: run.level.scorchTurn - run.turn,
    channels: run.grid.cells.filter((c) => c.kind === '~').map((c) => ({ x: c.x, y: c.y, fed: channelFlow(run.level, c.x, c.y) })),
    cursor: { ...state.cursor },
    cursorScreen: {
      x: (layout.ox + (state.cursor.x + 0.5) * layout.cell) / layout.dpr,
      y: (layout.oy + (state.cursor.y + 0.5) * layout.cell) / layout.dpr,
    },
    plots: [...run.plots.values()].map((p) => ({ x: p.x, y: p.y, crop: p.crop, stage: p.stage, watered: p.watered, shade: shadeAt(run.level, p.x, p.y), shadeTicks: p.shade || 0 })),
    seeds: { ...run.seeds },
    orders: run.orders.map((o) => ({ crop: o.crop, deadline: o.deadline, dueIn: o.deadline - run.turn, done: o.done })),
    deniedReason: run.deniedReason,
    cropsGrowing: [...run.plots.values()].filter((p) => p.crop && p.stage < CROPS[p.crop].need).length,
    cropsRipe: [...run.plots.values()].filter((p) => p.crop && p.stage >= CROPS[p.crop].need).length,
    watered: feel.wateredFx.length,
    layout: { cell: layout.cell, ox: layout.ox, oy: layout.oy, gw: layout.gw, gh: layout.gh, portrait: layout.portrait, W: canvas.width, H: canvas.height },
  };
}

function cellScreen(x, y) {
  const run = state.run || state.demoRun;
  if (!run) return { x: 0, y: 0 };
  const layout = computeLayout(run.level);
  return {
    x: (layout.ox + (x + 0.5) * layout.cell) / layout.dpr,
    y: (layout.oy + (y + 0.5) * layout.cell) / layout.dpr,
  };
}

window.__sunroot = {
  version: VERSION,
  state,
  save,
  get dprCap() { return dprCap; },
  fps: () => ({ fps: fpsShown, dprCap, guardActive: dprCap < 2 }),
  levels: () => LEVELS.map((l) => ({ id: l.id, name: l.name, par: l.par, budget: l.budget })),
  pars: () => LEVELS.map((l) => l.par),
  info,
  cellScreen,
  feel: () => ({
    trauma: feel.trauma, timeScale: feel.timeScale, flashT: feel.flashT, flashMax: feel.flashMax,
    zoomT: feel.zoomT, slowMoT: feel.slowMoT, particlesAlive: feel.particles.length,
    pops: feel.pops.length, shockwaves: feel.shockwaves.length,
    denialMarkers: feel.denials.length, lastWaterPop: feel.lastWaterPop,
    shakeSetting: save.settings.shake,
    shakeAmp: feel.trauma * feel.trauma * 14 * save.settings.shake,
    flashEnabled: save.settings.flash,
    fxCounts: { ...feel.fxCounts },
  }),
  audio: () => ({ ...audioState, musicOn: save.settings.music, lift: musicLift() }),
  startPlot,
  restart: restartCurrent,
  act: (action) => tryAct(action),
  setTool: (tool, crop) => setTool(tool, crop),
  autopilot: (on) => { state.autopilot = !!on; state.autopilotPath = []; state.autopilotTimer = 0; },
  pause: pauseGame,
  resume: resumeGame,
  quitToMenu,
  setShake: (v) => { save.settings.shake = v; persist(); },
  setFlash: (v) => { save.settings.flash = !!v; persist(); },
  setMusic,
  setTextSize: (v) => { save.settings.textSize = v; applySettings(); persist(); },
  setContrast: (v) => { save.settings.contrast = !!v; applySettings(); persist(); },
  triggerFpsGuard,
  debugFlash: () => { feel.flashT = 0.3; feel.flashMax = 0.3; },
  debugToast: (msg, ms) => toast(msg, ms),
};

// ------------------------------------------------------------------ boot
resize();
applySettings();
// Create the attract demo before the first frame so the menu's first
// paint already shows the live garden.
state.demoRun = startRun(state.demoPlot);
state.demoTimer = 0.8;
{ const pr = $('perf-readout'); if (pr) pr.textContent = '— fps · render scale 2x'; }
const params = new URLSearchParams(location.search);
if (params.get('unlock') === '1') {
  state.sessionUnlock = true;
  save.unlocked = TOTAL_PLOTS;
  persist();
}
const deepPlot = parseInt(params.get('plot') || '', 10);
if (deepPlot >= 1 && deepPlot <= LEVELS.length) {
  state.sessionUnlock = true;
  startPlot(deepPlot);
} else {
  state.phase = 'menu';
  showScreen('menu');
}
requestAnimationFrame(frame);
