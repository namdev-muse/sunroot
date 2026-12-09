// Sunroot v0.4.0 — bot harness (anti-slop gates).
// Run: node tests/bot.js
//
// Gates:
//  - Decision bot (real A* search over plots + seeds + orders,
//    replayed through act()) clears every level within budget,
//    in exactly par turns.
//  - No-input bot (wait every turn) loses every level.
//  - Greedy bot (harvest when ripe, else water the crop with the
//    most growth left, else plant the longest-growing seed —
//    deadline-blind, biggest-first) loses every level: it plants
//    the pumpkin decoy on L1/L2 and misses the radish deadline on
//    L3, so tending by the biggest crop is not tending.
//  - Random-act bot (uniform random plant/water/harvest/wait, 100
//    seeds per level) wins 0/100 on every level: the market board
//    is the skill, flailing is not.
//  - M4 one-strategy bots (each must FAIL the late levels L9–L12,
//    where the depth systems decide the game):
//    * plant-only / water-only / harvest-only — one verb, no plan.
//    * deadline-blind — works the latest-deadline order first, so
//      the tight first order is already lost when it comes back.
//    * water-wasteful — pours water on the latest-deadline crop
//      (and channel-waters indiscriminately) while the urgent crop
//      thirsts; the market clock is the skill, not the watering can.
//    * channel-blind — the solver with channel watering disabled:
//      it must fail L9–L12 (serial play cannot fit the budgets
//      there), proving the channels are required late. It still
//      clears L1–L3, where channels are a convenience, not a need.
import { LEVELS, CROPS, CROP_ORDER, startRun, act, solve, mulberry32 } from '../physics.js';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

// Greedy bot: returns its candidate actions in priority order; the
// harness tries them until one succeeds (a denial costs no turn, so
// the bot falls through to the next candidate), else it waits.
function greedyCandidates(run) {
  const out = [];
  const plots = [...run.plots.values()];
  for (const p of plots) {
    if (p.crop && p.stage >= CROPS[p.crop].need && run.orders.some((o) => !o.done && o.crop === p.crop)) {
      out.push({ type: 'harvest', x: p.x, y: p.y });
    }
  }
  let thirstiest = null;
  for (const p of plots) {
    if (p.crop && p.stage < CROPS[p.crop].need) {
      const left = CROPS[p.crop].need - p.stage;
      if (!thirstiest || left > thirstiest.left) thirstiest = { p, left };
    }
  }
  if (thirstiest) out.push({ type: 'water', x: thirstiest.p.x, y: thirstiest.p.y });
  for (const crop of [...CROP_ORDER].reverse()) {
    if ((run.seeds[crop] || 0) > 0) {
      const empty = plots.find((p) => !p.crop);
      if (empty) out.push({ type: 'plant', crop, x: empty.x, y: empty.y });
      break;
    }
  }
  return out;
}
function playGreedy(run) {
  while (run.phase === 'playing') {
    let acted = false;
    for (const a of greedyCandidates(run)) {
      if (act(run, a)) { acted = true; break; }
    }
    if (!acted) act(run, { type: 'wait' });
  }
  return run;
}

// One-verb bots: a single action type, then wait.
function playOneVerb(run, verb) {
  while (run.phase === 'playing') {
    const plots = [...run.plots.values()];
    let a = null;
    if (verb === 'plant') {
      const crop = CROP_ORDER.find((c) => (run.seeds[c] || 0) > 0);
      const empty = plots.find((p) => !p.crop);
      if (crop && empty) a = { type: 'plant', crop, x: empty.x, y: empty.y };
    } else if (verb === 'water') {
      const g = plots.find((p) => p.crop && p.stage < CROPS[p.crop].need);
      if (g) a = { type: 'water', x: g.x, y: g.y };
    } else if (verb === 'harvest') {
      const r = plots.find((p) => p.crop && p.stage >= CROPS[p.crop].need && run.orders.some((o) => !o.done && o.crop === p.crop));
      if (r) a = { type: 'harvest', x: r.x, y: r.y };
    }
    if (a) act(run, a);
    else act(run, { type: 'wait' });
  }
  return run;
}

// Deadline-blind bot: works the orders latest-deadline-first —
// plants, waters and harvests the crop whose unfulfilled order is
// furthest away, so the tight first order is lost by the time it
// comes back to it. Candidates are tried in priority order.
function deadlineBlindCandidates(run) {
  const out = [];
  const plots = [...run.plots.values()];
  const pending = run.orders.filter((o) => !o.done).sort((a, b) => b.deadline - a.deadline);
  for (const o of pending) {
    const ripe = plots.find((p) => p.crop === o.crop && p.stage >= CROPS[p.crop].need);
    if (ripe) out.push({ type: 'harvest', x: ripe.x, y: ripe.y });
  }
  for (const o of pending) {
    const growing = plots.find((p) => p.crop === o.crop && p.stage < CROPS[p.crop].need);
    if (growing) out.push({ type: 'water', x: growing.x, y: growing.y });
  }
  for (const o of pending) {
    if ((run.seeds[o.crop] || 0) > 0) {
      const empty = plots.find((p) => !p.crop);
      if (empty) { out.push({ type: 'plant', crop: o.crop, x: empty.x, y: empty.y }); break; }
    }
  }
  return out;
}
function playDeadlineBlind(run) {
  while (run.phase === 'playing') {
    let acted = false;
    for (const a of deadlineBlindCandidates(run)) {
      if (act(run, a)) { acted = true; break; }
    }
    if (!acted) act(run, { type: 'wait' });
  }
  return run;
}

// Water-wasteful bot: the deadline-blind bot, plus it pours water
// indiscriminately — it channel-waters whenever any channel feeds a
// growing crop, even when the water belongs to the urgent crop.
// The market clock is the skill, not the watering can.
function waterWastefulCandidates(run) {
  const out = [];
  const plots = [...run.plots.values()];
  for (const p of plots) {
    if (p.crop && p.stage >= CROPS[p.crop].need && run.orders.some((o) => !o.done && o.crop === p.crop)) {
      out.push({ type: 'harvest', x: p.x, y: p.y });
    }
  }
  // Channel-water first, whatever it feeds: water on the wrong crop
  // is still a turn spent.
  for (const c of run.grid.cells) {
    if (c.kind !== '~') continue;
    out.push({ type: 'water', x: c.x, y: c.y });
  }
  for (const a of deadlineBlindCandidates(run)) {
    if (a.type !== 'harvest') out.push(a);
  }
  return out;
}
function playWaterWasteful(run) {
  while (run.phase === 'playing') {
    let acted = false;
    for (const a of waterWastefulCandidates(run)) {
      if (act(run, a)) { acted = true; break; }
    }
    if (!acted) act(run, { type: 'wait' });
  }
  return run;
}

const LATE = [9, 10, 11, 12];
for (const level of LEVELS) {
  const sol = solve(level);
  check(`L${level.id} ${level.name}: solver finds a solution`, sol !== null);
  if (sol) {
    const run = startRun(level.id);
    for (const a of sol.path) act(run, a);
    check(`L${level.id}: decision bot clears within budget`, run.phase === 'won' && run.turn <= level.budget,
      `phase=${run.phase} turn=${run.turn}/${level.budget}`);
    check(`L${level.id}: decision bot turns == par (${level.par})`, sol.turns === level.par, `solver=${sol.turns}`);
  }

  const idle = startRun(level.id);
  while (idle.phase === 'playing') act(idle, { type: 'wait' });
  check(`L${level.id}: no-input bot loses`, idle.phase === 'lost', `phase=${idle.phase} fail=${idle.failReason}`);

  const greedy = playGreedy(startRun(level.id));
  check(`L${level.id}: greedy biggest-first bot loses`, greedy.phase === 'lost', `phase=${greedy.phase} fail=${greedy.failReason} turn=${greedy.turn}`);

  for (const verb of ['plant', 'water', 'harvest']) {
    const one = playOneVerb(startRun(level.id), verb);
    check(`L${level.id}: ${verb}-only bot loses`, one.phase === 'lost', `phase=${one.phase} fail=${one.failReason}`);
  }

  let wins = 0;
  const SEEDS = 100;
  const soil = [...startRun(level.id).plots.values()];
  for (let s = 0; s < SEEDS; s++) {
    const rng = mulberry32(2000 + level.id * 317 + s);
    const run = startRun(level.id);
    while (run.phase === 'playing') {
      let acted = false;
      for (let tries = 0; tries < 30 && !acted; tries++) {
        const pick = rng();
        if (pick < 0.4) {
          const cell = soil[Math.floor(rng() * soil.length)];
          const crop = CROP_ORDER[Math.floor(rng() * CROP_ORDER.length)];
          acted = act(run, { type: 'plant', crop, x: cell.x, y: cell.y });
        } else if (pick < 0.7) {
          const cell = soil[Math.floor(rng() * soil.length)];
          acted = act(run, { type: 'water', x: cell.x, y: cell.y });
        } else if (pick < 0.9) {
          const cell = soil[Math.floor(rng() * soil.length)];
          acted = act(run, { type: 'harvest', x: cell.x, y: cell.y });
        } else {
          acted = act(run, { type: 'wait' });
        }
      }
      if (!acted) act(run, { type: 'wait' });
    }
    if (run.phase === 'won') wins++;
  }
  console.log(`  L${level.id}: random-act bot won ${wins}/${SEEDS}`);
  check(`L${level.id}: random-act bot wins 0/${SEEDS}`, wins === 0, `wins=${wins}`);

  // --- M4 depth gates: one-strategy bots fail the late levels -------
  if (LATE.includes(level.id)) {
    const blind = playDeadlineBlind(startRun(level.id));
    check(`L${level.id}: deadline-blind bot loses (late level)`, blind.phase === 'lost',
      `phase=${blind.phase} fail=${blind.failReason} turn=${blind.turn}`);
    const wasteful = playWaterWasteful(startRun(level.id));
    check(`L${level.id}: water-wasteful bot loses (late level)`, wasteful.phase === 'lost',
      `phase=${wasteful.phase} fail=${wasteful.failReason} turn=${wasteful.turn}`);
    const noCh = solve(level, { noChannel: true });
    check(`L${level.id}: channel-blind bot loses (late level — serial cannot fit the budget)`,
      noCh === null || noCh.turns > level.budget,
      noCh ? `serial=${noCh.turns} budget=${level.budget}` : 'no serial solution');
  }
}

// Channel-blind still clears the tutorial levels, where channels
// are a convenience rather than a need (L1–L3 serial pars fit).
for (const id of [1, 2, 3]) {
  const level = LEVELS.find((l) => l.id === id);
  const noCh = solve(level, { noChannel: true });
  check(`L${id}: channel-blind bot clears the tutorial level`, noCh !== null && noCh.turns <= level.budget,
    noCh ? `serial=${noCh.turns} budget=${level.budget}` : 'null');
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');
