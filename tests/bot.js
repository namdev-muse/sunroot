// Sunroot v0.1.0 — bot harness (anti-slop gates).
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
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');
