// Sunroot v1.0.0 — pure simulation core (no DOM, no Canvas).
//
// A 2D terraced-garden puzzle: a hillside garden of soil plots, rocks,
// water channels and shade trees. The ONE mechanic: tend the terrace —
// one discrete tap per turn: plant a seed in an empty soil plot, water
// a crop, harvest a ripe crop, or wait. After the action the garden
// advances one turn: watered crops grow one stage, the sun moves, the
// market clock ticks. Win by harvesting every ordered crop (the market
// board lists crop + deadline) inside the turn budget, before the frost.
//
// A crop only grows on a turn it was watered; watering is the turn's
// one action, so every turn is a tradeoff. Crops: radish (2 watered
// turns), carrot (3), pumpkin (4). Cells: '.' soil, '#' rock,
// '~' channel, 'T' tree.
//
// Deterministic: levels are hand-built from fixed numbers; the sim and
// the solver give identical results for identical inputs. No DOM, no
// Canvas, no Math.random in the sim.
//
// Depth systems (M4 — WIRED, no longer locked):
//   (a) water flow & shade: watering a '~' cell waters the soil plots
//       it feeds (channelFlow) — one turn grows several crops at once,
//       but only the plots that channel feeds, and only growing crops
//       drink. A tree-adjacent (shaded) plot grows one stage per TWO
//       watered turns (banked in plot.shade) but resists scorch.
//   (b) market orders & frost: orders arrive with crop + deadline; a
//       crop harvested after its deadline is lost. At scorchTurn the
//       sun scorches every unshaded crop (loses one stage); at
//       frostTurn the frost takes the standing crops and the run is
//       lost. Late levels carry finite frostTurn / scorchTurn so
//       wasteful watering and deadline-blind play lose there.

export const VERSION = '1.0.0';

export const CROPS = {
  radish: { key: 'radish', name: 'Radish', need: 2, color: '#c94f5e', leaf: '#7ba05b', seedCost: 1 },
  carrot: { key: 'carrot', name: 'Carrot', need: 3, color: '#e07b39', leaf: '#5f8f4a', seedCost: 1 },
  pumpkin: { key: 'pumpkin', name: 'Pumpkin', need: 4, color: '#e09a2b', leaf: '#6d9a4e', seedCost: 1 },
};
export const CROP_ORDER = ['radish', 'carrot', 'pumpkin'];

// ------------------------------------------------------------------ levels
// rows: ASCII garden — '.' soil, '#' rock, '~' channel, 'T' tree.
// orders: [{ crop, deadline }] — the crop must be harvested by an
// action taken while run.turn <= deadline. budget = par + 3.
// frostTurn: Infinity on early levels (no frost); finite on late
// levels (L9–L12) so slow play dies to frost before the budget.
// scorchTurn: Infinity on most levels; finite on L10–L12, where the
// sun scorches unshaded crops one stage at that turn.

export const LEVELS = [
  {
    id: 1,
    name: 'First Furrow',
    hint: 'Plant a radish, water it twice, harvest it for the market.',
    rows: [
      '..~T....',
      '........',
      '.#....#.',
      '....T...',
    ],
    seeds: { radish: 1, carrot: 0, pumpkin: 1 },
    // The radish is due in 4: the par line harvests on turn 3, so a
    // human has one wasted turn of slack — but a flailing bot has
    // none. Retuned from deadline 6 after the random-act bot won
    // 19/2000 on the first 6x3 garden (the wider garden alone only
    // cut it to 6/2000); deadline 4 + 27 soil plots measures 0/5000.
    orders: [{ crop: 'radish', deadline: 4 }],
    budget: 7, par: 4, frostTurn: Infinity, scorchTurn: Infinity,
  },
  {
    id: 2,
    name: 'Two Rows',
    hint: 'Two orders, one pair of hands — the radish is due first.',
    rows: [
      '..~T...',
      '.......',
      '.#...#.',
      '....T..',
    ],
    seeds: { radish: 1, carrot: 1, pumpkin: 1 },
    // Radish, carrot (harvest turns 6/7; deadlines 6/8). M4:
    // channel watering drops the par from 9 to 7 — the two crops
    // share one channel. The pumpkin seed is the decoy.
    orders: [{ crop: 'radish', deadline: 6 }, { crop: 'carrot', deadline: 8 }],
    budget: 10, par: 7, frostTurn: Infinity, scorchTurn: Infinity,
  },
  {
    id: 3,
    name: 'Market Day',
    hint: 'Three crops in the ground, two on the board — the radish will not wait.',
    rows: [
      '..~T....',
      '........',
      '.#..~.#.',
      '....T...',
    ],
    seeds: { radish: 1, carrot: 1, pumpkin: 1 },
    // Radish, pumpkin (harvest turns 7/8; deadlines 7/9). M4:
    // channel watering drops the par from 10 to 8.
    orders: [{ crop: 'radish', deadline: 7 }, { crop: 'pumpkin', deadline: 9 }],
    budget: 11, par: 8, frostTurn: Infinity, scorchTurn: Infinity,
  },
  // --- M2: the terrace grows to 12 plots. M4 re-cut the ladder:
  // channel watering parallelizes growth, so pars are NO LONGER the
  // sum of serial per-order costs — they are what the A* solver
  // measures with channels, shade and scorch in play (see the probe
  // notes in hidden_files/milestone-M4.md). The ladder is
  // 4,7,8,9,10,11,12,13,14,15,16,18, strictly increasing; budgets
  // stay par+3. The first order of every level still carries slack
  // 1 where the floor allows it (deadline = its par-line harvest
  // turn); on the late levels the binding deadline is exact (slack
  // 0) — the ordering IS the skill there, and the budget still
  // leaves three spare turns overall. That is also what breaks the
  // greedy bot — biggest-first plants the pumpkin (or the
  // pumpkin/carrot decoy) and the tight first deadline is already
  // gone by the time it comes back.
  {
    id: 4,
    name: 'Three Sprouts',
    hint: 'Two radishes and a carrot — one channel waters three plots at once.',
    rows: [
      '..~.....',
      '....#...',
      '.#..~..T',
      '...T....',
    ],
    seeds: { radish: 2, carrot: 1, pumpkin: 1 },
    // Radish, radish, carrot (harvest turns 7/8/9; deadlines
    // 7/9/10). The pumpkin seed is the decoy greedy plants first.
    // M4: two orders parallelize to a floor of 8, so L4 takes a
    // third order — the ladder climbs by composition, and the one
    // channel must feed all three crops at once.
    orders: [{ crop: 'radish', deadline: 7 }, { crop: 'radish', deadline: 9 }, { crop: 'carrot', deadline: 10 }],
    budget: 12, par: 9, frostTurn: Infinity, scorchTurn: Infinity,
  },
  {
    id: 5,
    name: 'Radish & Gourd',
    hint: 'Two radishes and a pumpkin — the pumpkin takes its time, the radishes will not wait.',
    rows: [
      '.T...~.',
      '.......',
      '.#...#.',
      '....T..',
    ],
    seeds: { radish: 2, pumpkin: 1, carrot: 1 },
    // Radish, radish, pumpkin (harvest turns 8/9/10; deadlines
    // 8/10/11). The carrot seed is the decoy greedy plants first.
    // M4: the third radish became a pumpkin — the ladder climbs by
    // crop slowness, and the channel must feed all three crops.
    orders: [{ crop: 'radish', deadline: 8 }, { crop: 'radish', deadline: 10 }, { crop: 'pumpkin', deadline: 11 }],
    budget: 13, par: 10, frostTurn: Infinity, scorchTurn: Infinity,
  },
  {
    id: 6,
    name: 'Second Sowing',
    hint: 'A radish to open, two carrots to close — the carrot ripens slowest.',
    rows: [
      '..~.T...',
      '....#...',
      '.#....~.',
      '..T.....',
    ],
    seeds: { radish: 1, carrot: 2, pumpkin: 1 },
    // Radish, carrot, carrot (harvest turns 5/9/11; deadlines
    // 4/10/15). The pumpkin seed is the decoy greedy plants first.
    // The first deadline is exact (slack 0) — the fast line
    // harvests the first radish a turn too late.
    // M4: the second radish became a carrot — the ladder climbs by
    // crop slowness, not by bigger numbers.
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'carrot', deadline: 10 }, { crop: 'carrot', deadline: 15 }],
    budget: 14, par: 11, frostTurn: Infinity, scorchTurn: Infinity,
  },
  {
    id: 7,
    name: 'The Carrot Patch',
    hint: 'A radish first, then two pumpkins — the market clock is the real crop.',
    rows: [
      '..T....',
      '...~...',
      '.#...#.',
      '....T..',
      '..~....',
    ],
    seeds: { radish: 1, carrot: 1, pumpkin: 2 },
    // Radish, pumpkin, pumpkin (harvest turns 5/11/12; deadlines
    // 4/11/17). A tall 7x5 bed; the carrot seed is the decoy.
    // The first deadline is exact (slack 0).
    // M4: both carrots became pumpkins — the ladder climbs by crop
    // slowness, and the channel must feed two pumpkins at once.
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'pumpkin', deadline: 11 }, { crop: 'pumpkin', deadline: 17 }],
    budget: 15, par: 12, frostTurn: Infinity, scorchTurn: Infinity,
  },
  {
    id: 8,
    name: 'Three Carrots',
    hint: 'A carrot and two pumpkins, three market days — plant only what the board asks for.',
    rows: [
      '....T.~.',
      '........',
      '.#..~.#.',
      '..T.....',
    ],
    seeds: { carrot: 1, pumpkin: 2, radish: 1 },
    // Carrot, pumpkin, pumpkin (harvest turns 5/12/13; deadlines
    // 5/12/18). The radish seed is the decoy greedy plants first.
    // M4: the second carrot became a pumpkin.
    orders: [{ crop: 'carrot', deadline: 5 }, { crop: 'pumpkin', deadline: 12 }, { crop: 'pumpkin', deadline: 18 }],
    budget: 16, par: 13, frostTurn: Infinity, scorchTurn: Infinity,
  },
  {
    id: 9,
    name: 'Gourd Terrace',
    hint: 'A radish to open, two pumpkins to close, a radish for the last market — and the frost is coming.',
    rows: [
      '.~......',
      '.~..#...',
      '.#..~..T',
      '....T...',
      '..~.....',
    ],
    seeds: { radish: 2, pumpkin: 2, carrot: 1 },
    // Radish, pumpkin, pumpkin, radish (harvest turns 5/12/13/14;
    // deadlines 4/13/14/15). A channel run down the left edge —
    // every channel cell here feeds two or more soil plots. The
    // first deadline is exact (slack 0) — the fast line harvests
    // the first radish a turn too late.
    // M4: a fourth order — the frost comes to this terrace
    // (frostTurn 16, two turns past par).
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'pumpkin', deadline: 13 }, { crop: 'pumpkin', deadline: 14 }, { crop: 'radish', deadline: 15 }],
    budget: 17, par: 14, frostTurn: 16, scorchTurn: Infinity,
  },
  {
    id: 10,
    name: 'Market Rush',
    hint: 'Carrot first, pumpkins after, a radish last — and the midday sun scorches.',
    rows: [
      '..~.T..',
      '.......',
      '.#..~..',
      '....T..',
      '..#....',
    ],
    seeds: { carrot: 1, pumpkin: 2, radish: 1 },
    // Carrot, pumpkin, pumpkin, radish (harvest turns 5/8/14/15;
    // deadlines 8/14/15/16). The radish seed is no longer a decoy
    // — it is the last order. M4: a fourth order; the scorch comes
    // here (scorchTurn 9, live but not par-raising) and the frost
    // (frostTurn 17).
    orders: [{ crop: 'carrot', deadline: 8 }, { crop: 'pumpkin', deadline: 14 }, { crop: 'pumpkin', deadline: 15 }, { crop: 'radish', deadline: 16 }],
    budget: 18, par: 15, frostTurn: 17, scorchTurn: 9,
  },
  {
    id: 11,
    name: 'The Full Basket',
    hint: 'Five orders, one pair of hands — radishes first, pumpkins last, frost on the way.',
    rows: [
      '..T..~..',
      '........',
      '.#..#..T',
      '.....T..',
    ],
    seeds: { radish: 3, pumpkin: 2, carrot: 1 },
    // Radish, radish, pumpkin, pumpkin, radish — FIVE orders
    // (harvest turns 6/7/14/15/16; deadlines 6/10/15/16/17). The
    // carrot seed is the decoy greedy plants first. M4: a fifth
    // order lifts the par to 16; the lower channel is gone, so
    // one channel feeds three plots and the rest is hand-watered.
    // Frost (18) and scorch (7) both come here.
    orders: [{ crop: 'radish', deadline: 6 }, { crop: 'radish', deadline: 10 }, { crop: 'pumpkin', deadline: 15 }, { crop: 'pumpkin', deadline: 16 }, { crop: 'radish', deadline: 17 }],
    budget: 19, par: 16, frostTurn: 18, scorchTurn: 7,
  },
  {
    id: 12,
    name: 'The Grand Terrace',
    hint: 'Radish, pumpkin, pumpkin, radish, pumpkin — the board sets the order, frost and scorch set the clock.',
    rows: [
      '.T..~...',
      '....#.#.',
      '..~..#..',
      '...T..T.',
      '.......#',
    ],
    seeds: { radish: 2, pumpkin: 3, carrot: 1 },
    // Radish, pumpkin, pumpkin, radish, pumpkin — FIVE orders
    // (harvest turns 8/13/16/17/18; deadlines 7/12/16/17/19).
    // The deadlines force exactly one sequence — any other
    // opening loses an order late. The carrot seed is a decoy:
    // no carrot is on the board. M4: a fifth order lifts the par
    // to 18; frost (20) and scorch (16) both come here.
    orders: [{ crop: 'radish', deadline: 7 }, { crop: 'pumpkin', deadline: 12 }, { crop: 'pumpkin', deadline: 16 }, { crop: 'radish', deadline: 17 }, { crop: 'pumpkin', deadline: 19 }],
    budget: 21, par: 18, frostTurn: 20, scorchTurn: 16,
  },
];

// All 12 terrace plots are planted. The select screen shows all 12
// plates; a plot unlocks when the previous one is cleared.
export const TOTAL_PLOTS = 12;

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) || null;
}

// parseLevel is pure per level object (cells are never mutated), so
// cache it — shadeAt / channelFlow / cellKind call it on every
// solver expansion, and the M4 heuristic leans on shade heavily.
const parseCache = new WeakMap();
export function parseLevel(level) {
  const cached = parseCache.get(level);
  if (cached) return cached;
  const rows = level.rows;
  const height = rows.length;
  const width = Math.max(...rows.map((r) => r.length));
  const cells = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ch = rows[y][x] || '.';
      cells.push({ x, y, kind: ch });
    }
  }
  const out = { cols: width, rows: height, cells };
  parseCache.set(level, out);
  return out;
}

export function cellKind(level, x, y) {
  const grid = parseLevel(level);
  if (x < 0 || x >= grid.cols || y < 0 || y >= grid.rows) return null;
  return grid.cells[y * grid.cols + x].kind;
}

// ------------------------------------------------------------------ depth systems (M4 — WIRED)
// (a) Water flow: watering a channel cell waters the soil plots it
// feeds — the orthogonally adjacent soil cells. act() routes the
// water; a channel that feeds no growing crop denies 'dry'.
// (b) Shade + scorch: shadeAt() — a tree-adjacent plot grows one
// stage per TWO watered turns (banked in plot.shade) but resists
// scorch. At scorchTurn the sun scorches every unshaded crop one
// stage (advancePlots, shared by act() and the solver).
export function channelFlow(level, x, y) {
  const grid = parseLevel(level);
  if (x < 0 || x >= grid.cols || y < 0 || y >= grid.rows) return [];
  if (grid.cells[y * grid.cols + x].kind !== '~') return [];
  const out = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= grid.cols || ny < 0 || ny >= grid.rows) continue;
    if (grid.cells[ny * grid.cols + nx].kind === '.') out.push({ x: nx, y: ny });
  }
  return out;
}

// Shade: a plot is shaded when a tree stands orthogonally adjacent.
// M4: shaded plots grow one stage per TWO watered turns (the second
// water banks in plot.shade) but resist scorch.
export function shadeAt(level, x, y) {
  const grid = parseLevel(level);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= grid.cols || ny < 0 || ny >= grid.rows) continue;
    if (grid.cells[ny * grid.cols + nx].kind === 'T') return true;
  }
  return false;
}

// (b) Frost: crops still standing when the turn reaches frostTurn are
// lost — the run ends (advanceTurn). Scorch: at scorchTurn the sun
// scorches every unshaded crop one stage (advancePlots); shaded
// crops are shielded. Infinity means the event never comes.
export function frostKill(turn, frostTurn) {
  return turn >= frostTurn;
}
export function scorchAt(turn, scorchTurn) {
  return turn === scorchTurn;
}

// How many growing crops one water action can feed at most on this
// level — the biggest channel fanout (direct watering feeds 1). The
// solver's shared-water lower bound divides by this; it is a true
// upper bound on instances watered per action.
export function channelFanout(level) {
  const grid = parseLevel(level);
  let k = 1;
  for (const c of grid.cells) {
    if (c.kind !== '~') continue;
    k = Math.max(k, channelFlow(level, c.x, c.y).length);
  }
  return k;
}

// Watered turns still owed for one planted instance (shade-aware):
// an unshaded crop needs (need - stage) more waters; a shaded crop
// needs two waters per stage left, minus the banked shade tick.
export function watersLeft(level, plot) {
  if (!plot.crop) return 0;
  const need = CROPS[plot.crop].need;
  const stagesLeft = need - plot.stage;
  if (stagesLeft <= 0) return 0;
  if (shadeAt(level, plot.x, plot.y)) return 2 * stagesLeft - (plot.shade || 0);
  return stagesLeft;
}

// ------------------------------------------------------------------ run state

export function createRun(level) {
  const grid = parseLevel(level);
  const plots = new Map();
  for (const c of grid.cells) {
    if (c.kind === '.') plots.set(c.x + ',' + c.y, { x: c.x, y: c.y, crop: null, stage: 0, watered: false, shade: 0 });
  }
  return {
    level,
    grid,
    plots,
    seeds: { ...level.seeds },
    orders: level.orders.map((o) => ({ crop: o.crop, deadline: o.deadline, done: false })),
    turn: 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    deniedReason: null,
    lastEvent: null, // { type, x, y, crop?, grew?: [{x,y}], harvested? } — the game animates + announces this
    harvested: 0,
    failReason: null, // 'late' | 'budget' | 'frost' on a loss
    score: 0,
    scoreParts: null,
  };
}

export function startRun(levelId) {
  const level = levelById(levelId);
  if (!level) return null;
  return createRun(level);
}

export function ordersDone(run) {
  return run.orders.filter((o) => o.done).length;
}

export function finishScore(run) {
  if (run.phase === 'won') {
    const spare = Math.max(0, run.level.budget - run.turn);
    run.scoreParts = { clear: 1000, crops: run.harvested * 300, spare: spare * 50 };
    run.score = 1000 + run.harvested * 300 + spare * 50;
  } else {
    run.scoreParts = { crops: run.harvested * 100 };
    run.score = run.harvested * 100;
  }
  return run.score;
}

// Clear ranks: S within 1 turn of par, A within 4, B any other clear.
export function rankFor(run) {
  if (run.phase !== 'won') return null;
  if (run.turn <= run.level.par + 1) return 'S';
  if (run.turn <= run.level.par + 4) return 'A';
  return 'B';
}

// Shared turn advance (act() and the solver step through the same
// code, so the solver can never disagree with the game): grow every
// watered crop — a shaded crop banks a tick and grows only on the
// second watered turn — then, if this is the scorch turn, every
// unshaded crop loses one stage (shaded crops are shielded).
// Returns { grew, scorched }.
export function advancePlots(plots, level, turn) {
  const grew = [];
  const scorched = [];
  for (const p of plots.values()) {
    if (p.crop && p.watered) {
      const need = CROPS[p.crop].need;
      if (p.stage < need) {
        if (shadeAt(level, p.x, p.y)) {
          p.shade = (p.shade || 0) + 1;
          if (p.shade >= 2) { p.shade = 0; p.stage++; grew.push({ x: p.x, y: p.y }); }
        } else {
          p.stage++;
          grew.push({ x: p.x, y: p.y });
        }
      }
    }
    p.watered = false;
  }
  if (scorchAt(turn, level.scorchTurn ?? Infinity)) {
    for (const p of plots.values()) {
      if (p.crop && p.stage > 0 && !shadeAt(level, p.x, p.y)) {
        p.stage--;
        p.shade = 0;
        scorched.push({ x: p.x, y: p.y });
      }
    }
  }
  return { grew, scorched };
}

function advanceTurn(run) {
  const { grew, scorched } = advancePlots(run.plots, run.level, run.turn + 1);
  run.turn++;
  if (run.lastEvent) {
    run.lastEvent.grew = grew;
    run.lastEvent.scorched = scorched;
  }
  // Win beats frost beats late beats budget on the same turn.
  if (run.orders.every((o) => o.done)) {
    run.phase = 'won';
    finishScore(run);
    return;
  }
  if (frostKill(run.turn, run.level.frostTurn)) {
    run.phase = 'lost';
    run.failReason = 'frost';
    finishScore(run);
    return;
  }
  if (run.orders.some((o) => !o.done && run.turn > o.deadline)) {
    run.phase = 'lost';
    run.failReason = 'late';
    finishScore(run);
    return;
  }
  if (run.turn >= run.level.budget) {
    run.phase = 'lost';
    run.failReason = 'budget';
    finishScore(run);
  }
}

// One action per turn. action: { type: 'plant', crop, x, y }
// | { type: 'water', x, y } | { type: 'harvest', x, y } | { type: 'wait' }.
// Returns true if the action consumed a turn; false if denied — the
// denial names its reason in run.deniedReason and costs no turn.
export function act(run, action) {
  run.deniedReason = null;
  run.lastEvent = null;
  if (run.phase !== 'playing') { run.deniedReason = 'none'; return false; }
  if (!action || typeof action.type !== 'string') { run.deniedReason = 'none'; return false; }
  if (action.type !== 'wait' && action.type !== 'plant' && action.type !== 'water' && action.type !== 'harvest') {
    run.deniedReason = 'none';
    return false;
  }

  if (action.type === 'wait') {
    run.lastEvent = { type: 'wait' };
    advanceTurn(run);
    return true;
  }

  const { x, y } = action;
  const kind = (typeof x === 'number' && typeof y === 'number') ? cellKind(run.level, x, y) : null;
  if (kind === null) { run.deniedReason = 'off'; return false; }

  if (action.type === 'plant') {
    const crop = action.crop;
    if (!CROPS[crop]) { run.deniedReason = 'none'; return false; }
    if (kind === '#') { run.deniedReason = 'rock'; return false; }
    if (kind === '~') { run.deniedReason = 'channel'; return false; }
    if (kind === 'T') { run.deniedReason = 'tree'; return false; }
    const plot = run.plots.get(x + ',' + y);
    if (!plot) { run.deniedReason = 'rock'; return false; }
    if (plot.crop) { run.deniedReason = 'occupied'; return false; }
    if ((run.seeds[crop] || 0) <= 0) { run.deniedReason = 'seeds'; return false; }
    run.seeds[crop]--;
    plot.crop = crop;
    plot.stage = 0;
    plot.watered = false;
    run.lastEvent = { type: 'plant', x, y, crop };
    advanceTurn(run);
    return true;
  }

  if (action.type === 'water') {
    if (kind === '~') {
      // Channel watering (M4): one turn waters every fed plot with
      // a growing crop. A channel that feeds nothing growing runs
      // dry — named, no turn spent.
      const fed = channelFlow(run.level, x, y);
      const drinking = fed.filter((c) => {
        const p = run.plots.get(c.x + ',' + c.y);
        return p && p.crop && p.stage < CROPS[p.crop].need;
      });
      if (drinking.length === 0) { run.deniedReason = 'dry'; return false; }
      for (const c of drinking) run.plots.get(c.x + ',' + c.y).watered = true;
      run.lastEvent = { type: 'water', channel: true, x, y, fed: drinking };
      advanceTurn(run);
      return true;
    }
    if (kind !== '.') {
      run.deniedReason = kind === '#' ? 'rock' : 'tree';
      return false;
    }
    const plot = run.plots.get(x + ',' + y);
    if (!plot || !plot.crop) { run.deniedReason = 'empty'; return false; }
    if (plot.stage >= CROPS[plot.crop].need) { run.deniedReason = 'ripe'; return false; }
    plot.watered = true;
    run.lastEvent = { type: 'water', x, y, crop: plot.crop };
    advanceTurn(run);
    return true;
  }

  if (action.type === 'harvest') {
    if (kind !== '.') {
      run.deniedReason = kind === '#' ? 'rock' : kind === '~' ? 'channel' : 'tree';
      return false;
    }
    const plot = run.plots.get(x + ',' + y);
    if (!plot || !plot.crop) { run.deniedReason = 'empty'; return false; }
    if (plot.stage < CROPS[plot.crop].need) { run.deniedReason = 'unripe'; return false; }
    const order = run.orders.find((o) => !o.done && o.crop === plot.crop);
    if (!order) { run.deniedReason = 'no-order'; return false; }
    const crop = plot.crop;
    plot.crop = null;
    plot.stage = 0;
    plot.watered = false;
    order.done = true;
    run.harvested++;
    run.lastEvent = { type: 'harvest', x, y, crop };
    advanceTurn(run);
    return true;
  }

  run.deniedReason = 'none';
  return false;
}

// ------------------------------------------------------------------ solver
// A* over (plot crops + stages + shade ticks, seeds, fulfilled
// orders). Every action costs exactly one turn, so g == turn.
// Heuristic (a true lower bound, channel-aware): plants + harvests
// + shared-water bound. Each unfulfilled order needs its OWN crop
// instance (a planted crop serves at most one order); plants and
// harvests are one action per instance, while one water action can
// water at most K instances (K = the level's biggest channel
// fanout), and each instance needs its own w_i watered turns — so
// the water actions owed are at least max(max w_i, ceil(sum w_i /
// K)). Scorch is ignored by the heuristic (it can only add work),
// deadlines + frost + budget prunes keep the search small on these
// hand-sized gardens. The transition steps through the SAME
// advancePlots() the game uses, so the solver can never disagree
// with the sim. Returns { turns, path } (path = public act()
// inputs) or null if unsolvable. opts.noChannel disables channel
// watering — the channel-blind bot's proof that late levels need it.

function solverStateKey(plots, seeds, doneMask) {
  let s = '';
  for (const p of plots.values()) s += p.crop ? p.crop[0] + p.stage + (p.shade || 0) : '.';
  return s + '|' + (seeds.radish || 0) + ',' + (seeds.carrot || 0) + ',' + (seeds.pumpkin || 0) + '|' + doneMask;
}

function remainingForOrder(level, plotList, seeds, order) {
  const crop = order.crop;
  const need = CROPS[crop].need;
  let best = Infinity;
  for (const p of plotList) {
    if (p.crop !== crop) continue;
    // Shade-aware waters owed + the harvest. Channel sharing cannot
    // help a single instance — it still needs its own w watered turns.
    best = Math.min(best, watersLeft(level, p) + 1);
  }
  if (best === Infinity) {
    if ((seeds[crop] || 0) > 0) best = 1 + need + 1; // plant + waters + harvest (unshaded min)
  }
  return best;
}

function solveFromState(level, plots, seeds, ordersDone, turn, opts = {}) {
  const grid = parseLevel(level);
  const soilCells = grid.cells.filter((c) => c.kind === '.');
  const channelCells = grid.cells.filter((c) => c.kind === '~');
  const channelKeys = new Set(channelCells.map((c) => c.x + ',' + c.y));
  const startPlots = new Map();
  for (const p of plots.values()) startPlots.set(p.x + ',' + p.y, { ...p });
  const startSeeds = { ...seeds };
  const startDone = ordersDone.slice();
  // K = most instances one water action can feed (the biggest
  // channel fanout); with channels disabled every water action
  // feeds exactly one instance, so K = 1 there.
  const K = opts.noChannel ? 1 : channelFanout(level);
  // For each channel, the set of plot keys it feeds (for the
  // per-channel water bounds below).
  const channelFed = channelCells.map((cell) => ({
    key: cell.x + ',' + cell.y,
    fed: new Set(channelFlow(level, cell.x, cell.y).map((c) => c.x + ',' + c.y)),
  }));
  const fedChannelsOf = (p) => {
    const out = new Set();
    for (const ch of channelFed) if (ch.fed.has(p.x + ',' + p.y)) out.add(ch.key);
    return out;
  };
  // Plant symmetry break: a plot's identity in the sim is only
  // (shaded?, which channels feed it) — growth depends on shade,
  // watering on channel feeds, nothing else on position. Two empty
  // plots with the same signature are interchangeable, so planting
  // on the first empty plot of each signature preserves an optimal
  // solution while cutting the plant branching from ~27 plots to a
  // handful of classes. Without this the L9–L12 frontier eats
  // gigabytes before the expansion cap bites (M4 probe OOM).
  const plotSig = new Map();
  for (const cell of soilCells) {
    const fed = [...fedChannelsOf(cell)].sort().join(',');
    plotSig.set(cell.x + ',' + cell.y, (shadeAt(level, cell.x, cell.y) ? 'S' : 'U') + '|' + fed);
  };

  const heuristic = (pls, sds, done) => {
    // Plants + harvests + shared-water bound, each minimized
    // independently per crop — the sum of independent lower bounds
    // is a lower bound. Plants: at most the planted instances can
    // serve orders without a plant action. Harvests: exactly one
    // per unfulfilled order. Waters: per crop take the k cheapest
    // instances (planted by waters owed, fresh at `need` waters —
    // the unshaded minimum); one water action feeds at most K
    // instances and each instance needs its own w_i watered turns,
    // so the waters owed are at least max(max w_i, ceil(sum w_i /
    // K)). Per-channel bounds (planted instances only — fresh
    // instances have no fixed plot): the instances one channel
    // feeds need at least max(max w, ceil(sum w / |S|)) waters
    // among themselves. Admissibility: the chosen set has the k
    // smallest waters per crop, so its max/sum never exceed any
    // other assignment's, and a channel subset's average never
    // exceeds the global max — the bound never exceeds the true
    // remaining cost.
    let plants = 0;
    let harvests = 0;
    const chosen = []; // { w, fed: Set<channel key> | null (fresh) }
    const byCrop = {};
    for (let i = 0; i < level.orders.length; i++) {
      if (done[i]) continue;
      (byCrop[level.orders[i].crop] = byCrop[level.orders[i].crop] || []).push(i);
    }
    for (const crop of Object.keys(byCrop)) {
      const need = CROPS[crop].need;
      const k = byCrop[crop].length;
      harvests += k;
      const planted = [];
      for (const p of pls.values()) {
        if (p.crop === crop) planted.push(p);
      }
      const seedsLeft = sds[crop] || 0;
      if (planted.length + seedsLeft < k) return Infinity;
      plants += Math.max(0, k - planted.length);
      const pool = planted.map((p) => ({ w: watersLeft(level, p), fed: fedChannelsOf(p) }));
      for (let i = 0; i < seedsLeft; i++) pool.push({ w: need, fed: null });
      pool.sort((a, b) => a.w - b.w);
      for (let i = 0; i < k; i++) chosen.push(pool[i]);
    }
    let maxW = 0;
    let sumW = 0;
    for (const c of chosen) { maxW = Math.max(maxW, c.w); sumW += c.w; }
    let waters = Math.max(maxW, Math.ceil(sumW / K));
    if (!opts.noChannel) {
      for (const ch of channelFed) {
        const s = chosen.filter((c) => c.fed && c.fed.has(ch.key));
        if (s.length === 0) continue;
        let m = 0;
        let tot = 0;
        for (const c of s) { m = Math.max(m, c.w); tot += c.w; }
        waters = Math.max(waters, Math.max(m, Math.ceil(tot / s.length)));
      }
    }
    return plants + harvests + waters;
  };

  const h0 = heuristic(startPlots, startSeeds, startDone);
  if (h0 === Infinity) return null;
  // Binary-heap open list (min by f) — the symmetric plant placements
  // make the frontier wide, and a linear scan turned L3 into seconds.
  const open = [];
  const heapPush = (node) => {
    open.push(node);
    let i = open.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (open[p].f <= open[i].f) break;
      [open[p], open[i]] = [open[i], open[p]];
      i = p;
    }
  };
  const heapPop = () => {
    const top = open[0];
    const last = open.pop();
    if (open.length > 0) {
      open[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < open.length && open[l].f < open[m].f) m = l;
        if (r < open.length && open[r].f < open[m].f) m = r;
        if (m === i) break;
        [open[m], open[i]] = [open[i], open[m]];
        i = m;
      }
    }
    return top;
  };
  heapPush({ plots: startPlots, seeds: startSeeds, done: startDone, g: turn, f: turn + h0, parent: null, action: null });
  const closed = new Map();
  closed.set(solverStateKey(startPlots, startSeeds, startDone.map((d) => (d ? 1 : 0)).join('')), turn);
  let expansions = 0;

  while (open.length > 0) {
    const cur = heapPop();
    expansions++;
    if (expansions > 200000) return null;
    // Memory safety valve: the heap can hold many successors per
    // expansion; designed levels stay far below this after the
    // plant symmetry break, and returning null beats OOM-killing
    // the run (or the game tab, via solveFromRun).
    if (open.length > 600000) return null;
    // Nodes carry parent pointers, not copied paths — a copied
    // path per node lets the frontier eat gigabytes on loose
    // deadlines (L9–L12 probe, M4). Reconstruct once, at success.
    if (cur.done.every(Boolean)) {
      const path = [];
      let n = cur;
      while (n.parent) { path.push(n.action); n = n.parent; }
      path.reverse();
      return { turns: cur.g, path };
    }

    // Deadline prune: an order whose earliest finish is past its
    // deadline can never be saved from this state. The last action
    // (the harvest) is taken at turn g + r - 1, so the prune bites
    // only when g + r > deadline + 1 — a harvest ON the deadline
    // turn still wins.
    let doomed = false;
    for (let i = 0; i < level.orders.length; i++) {
      if (cur.done[i]) continue;
      const r = remainingForOrder(level, [...cur.plots.values()], cur.seeds, level.orders[i]);
      if (r === Infinity || cur.g + r > level.orders[i].deadline + 1) { doomed = true; break; }
    }
    if (doomed) continue;
    if (cur.g + heuristic(cur.plots, cur.seeds, cur.done) > level.budget) continue;

    const candidates = [];
    const seenPlantSig = new Set();
    for (const cell of soilCells) {
      const key = cell.x + ',' + cell.y;
      const plot = cur.plots.get(key);
      if (plot.crop) {
        if (plot.stage < CROPS[plot.crop].need) candidates.push({ type: 'water', x: cell.x, y: cell.y });
        else if (level.orders.some((o, i) => !cur.done[i] && o.crop === plot.crop)) {
          candidates.push({ type: 'harvest', x: cell.x, y: cell.y });
        }
      } else {
        // One representative plot per signature class (see above).
        const sig = plotSig.get(key);
        if (seenPlantSig.has(sig)) continue;
        seenPlantSig.add(sig);
        for (const crop of CROP_ORDER) {
          if ((cur.seeds[crop] || 0) > 0) candidates.push({ type: 'plant', crop, x: cell.x, y: cell.y });
        }
      }
    }
    if (!opts.noChannel) {
      // Channel watering: one turn waters every fed growing crop.
      // A channel feeding one growing crop is dominated by watering
      // that crop directly (same effect, same cost) — only the
      // parallel case earns a candidate.
      for (const cell of channelCells) {
        const fed = channelFlow(level, cell.x, cell.y);
        const growing = fed.filter((c) => {
          const p = cur.plots.get(c.x + ',' + c.y);
          return p && p.crop && p.stage < CROPS[p.crop].need;
        });
        if (growing.length >= 2) candidates.push({ type: 'water', x: cell.x, y: cell.y });
      }
    }
    // Wait never helps the optimum in M1 (no time-based benefit), so
    // the solver never waits — but the public wait action stays legal
    // for players and bots.
    for (const a of candidates) {
      const np = new Map();
      for (const [k, v] of cur.plots) np.set(k, { ...v });
      const ns = { ...cur.seeds };
      const nd = cur.done.slice();
      let ok = true;
      if (a.type === 'plant') {
        ns[a.crop]--;
        const p = np.get(a.x + ',' + a.y);
        p.crop = a.crop; p.stage = 0; p.watered = false; p.shade = 0;
      } else if (a.type === 'water') {
        if (channelKeys.has(a.x + ',' + a.y)) {
          for (const c of channelFlow(level, a.x, a.y)) {
            const p = np.get(c.x + ',' + c.y);
            if (p && p.crop && p.stage < CROPS[p.crop].need) p.watered = true;
          }
        } else {
          np.get(a.x + ',' + a.y).watered = true;
        }
      } else if (a.type === 'harvest') {
        const p = np.get(a.x + ',' + a.y);
        const idx = level.orders.findIndex((o, i) => !nd[i] && o.crop === p.crop);
        if (idx < 0) { ok = false; }
        else { nd[idx] = true; p.crop = null; p.stage = 0; p.watered = false; p.shade = 0; }
      }
      if (!ok) continue;
      const g2 = cur.g + 1;
      // The frost takes a run that is not already won on its turn —
      // a state past frostTurn with orders left is dead, not a lead.
      if (g2 >= (level.frostTurn ?? Infinity) && !nd.every(Boolean)) continue;
      // The SAME advance the game uses: shade-aware growth + scorch.
      advancePlots(np, level, g2);
      const h2 = heuristic(np, ns, nd);
      if (h2 === Infinity) continue;
      if (g2 + h2 > level.budget) continue;
      const key = solverStateKey(np, ns, nd.map((d) => (d ? 1 : 0)).join(''));
      if (closed.has(key) && closed.get(key) <= g2) continue;
      closed.set(key, g2);
      heapPush({ plots: np, seeds: ns, done: nd, g: g2, f: g2 + h2, parent: cur, action: a });
    }
  }
  return null;
}

export function solve(level, opts = {}) {
  const run = createRun(level);
  return solveFromState(level, run.plots, run.seeds, run.orders.map((o) => o.done), run.turn, opts);
}

export function solveFromRun(run, opts = {}) {
  if (run.phase !== 'playing') return null;
  return solveFromState(run.level, run.plots, run.seeds, run.orders.map((o) => o.done), run.turn, opts);
}

// Deterministic RNG for bot harnesses.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
