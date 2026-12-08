// Sunroot v0.2.0 — pure simulation core (no DOM, no Canvas).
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
// Depth systems (M4) are seeded here — defined + unit-tested, locked
// in the UI as "?" slots until M4 wires them in:
//   (a) water flow & shade: channelFlow() — watering a '~' cell waters
//       the soil plots it feeds; shadeAt() — a tree-adjacent plot grows
//       slower but resists scorch.
//   (b) market orders & frost: frostKill() — crops unharvested at
//       frostTurn are lost; frostTurn is Infinity in every M1 level.

export const VERSION = '0.2.0';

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
// frostTurn: Infinity in M1 (frost is an M4 system; see frostKill).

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
    budget: 7, par: 4, frostTurn: Infinity,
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
    orders: [{ crop: 'radish', deadline: 5 }, { crop: 'carrot', deadline: 8 }],
    budget: 12, par: 9, frostTurn: Infinity,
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
    orders: [{ crop: 'radish', deadline: 6 }, { crop: 'pumpkin', deadline: 11 }],
    budget: 13, par: 10, frostTurn: Infinity,
  },
  // --- M2: the terrace grows to 12 plots. Pars are the sum of the
  // per-order costs (radish 4, carrot 5, pumpkin 6 — plant + waters +
  // harvest, serial by the one-action rule), so each level's par is
  // fixed by its order multiset; the deadlines are the design. The
  // first order of every level carries slack 1 (deadline = its
  // par-line harvest turn), which forces that crop first: any other
  // opening loses it late. That is also what breaks the greedy bot —
  // biggest-first plants the pumpkin (or the pumpkin/carrot decoy)
  // and the tight first deadline is already gone by the time it
  // comes back. Budgets stay par+3.
  {
    id: 4,
    name: 'Pumpkin Row',
    hint: 'A carrot for the early market, a pumpkin for the late — the carrot will not wait.',
    rows: [
      '..~.....',
      '....#...',
      '.#..~..T',
      '...T....',
    ],
    seeds: { radish: 1, carrot: 1, pumpkin: 1 },
    // Carrot first (harvest turn 5, deadline 5), pumpkin after
    // (turn 11, deadline 11). The radish seed is a decoy.
    orders: [{ crop: 'carrot', deadline: 5 }, { crop: 'pumpkin', deadline: 11 }],
    budget: 14, par: 11, frostTurn: Infinity,
  },
  {
    id: 5,
    name: 'The Radish Bed',
    hint: 'Three radishes, three market days — plant the first before the sun moves.',
    rows: [
      '.T...~.',
      '.......',
      '.#...#.',
      '....T..',
    ],
    seeds: { radish: 3, carrot: 1 },
    // Radish, radish, radish (harvest turns 4/8/12; deadlines
    // 4/9/13). The carrot seed is the decoy greedy plants first.
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'radish', deadline: 9 }, { crop: 'radish', deadline: 13 }],
    budget: 15, par: 12, frostTurn: Infinity,
  },
  {
    id: 6,
    name: 'Second Sowing',
    hint: 'Two radishes and a carrot — the carrot ripens slowest, so mind the order.',
    rows: [
      '..~.T...',
      '....#...',
      '.#....~.',
      '..T.....',
    ],
    seeds: { radish: 2, carrot: 1, pumpkin: 1 },
    // Radish, radish, carrot (harvest turns 4/8/13; deadlines
    // 4/9/14). The pumpkin seed is the decoy greedy plants first.
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'radish', deadline: 9 }, { crop: 'carrot', deadline: 14 }],
    budget: 16, par: 13, frostTurn: Infinity,
  },
  {
    id: 7,
    name: 'The Carrot Patch',
    hint: 'A radish first, then two carrots — the market clock is the real crop.',
    rows: [
      '..T....',
      '...~...',
      '.#...#.',
      '....T..',
      '..~....',
    ],
    seeds: { radish: 1, carrot: 2, pumpkin: 1 },
    // Radish, carrot, carrot (harvest turns 4/9/14; deadlines
    // 4/10/15). A tall 7x5 bed; the pumpkin seed is the decoy.
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'carrot', deadline: 10 }, { crop: 'carrot', deadline: 15 }],
    budget: 17, par: 14, frostTurn: Infinity,
  },
  {
    id: 8,
    name: 'Three Carrots',
    hint: 'Three carrots, three market days — plant only what the board asks for.',
    rows: [
      '....T.~.',
      '........',
      '.#..~.#.',
      '..T.....',
    ],
    seeds: { carrot: 3, pumpkin: 1 },
    // Carrot, carrot, carrot (harvest turns 5/10/15; deadlines
    // 5/11/16). The pumpkin seed is the decoy greedy plants first.
    orders: [{ crop: 'carrot', deadline: 5 }, { crop: 'carrot', deadline: 11 }, { crop: 'carrot', deadline: 16 }],
    budget: 18, par: 15, frostTurn: Infinity,
  },
  {
    id: 9,
    name: 'Gourd Terrace',
    hint: 'A radish to open, two pumpkins to close — the pumpkin seed is no shortcut.',
    rows: [
      '.~......',
      '.~..#...',
      '.#..~..T',
      '....T...',
      '..~.....',
    ],
    seeds: { radish: 1, pumpkin: 2, carrot: 1 },
    // Radish, pumpkin, pumpkin (harvest turns 4/10/16; deadlines
    // 4/11/17). A channel run down the left edge — the M4 seed:
    // every channel cell here feeds two or more soil plots.
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'pumpkin', deadline: 11 }, { crop: 'pumpkin', deadline: 17 }],
    budget: 19, par: 16, frostTurn: Infinity,
  },
  {
    id: 10,
    name: 'Market Rush',
    hint: 'Carrot first, pumpkins after — the late market pays for patience.',
    rows: [
      '..~.T..',
      '.......',
      '.#..~..',
      '....T..',
      '..#....',
    ],
    seeds: { carrot: 1, pumpkin: 2, radish: 1 },
    // Carrot, pumpkin, pumpkin (harvest turns 5/11/17; deadlines
    // 5/12/18). The radish seed is a decoy.
    orders: [{ crop: 'carrot', deadline: 5 }, { crop: 'pumpkin', deadline: 12 }, { crop: 'pumpkin', deadline: 18 }],
    budget: 20, par: 17, frostTurn: Infinity,
  },
  {
    id: 11,
    name: 'The Full Basket',
    hint: 'Four orders, one pair of hands — radishes first, carrots last.',
    rows: [
      '..T..~..',
      '........',
      '.#..#..T',
      '..~..T..',
    ],
    seeds: { radish: 2, carrot: 2, pumpkin: 1 },
    // Radish, radish, carrot, carrot (harvest turns 4/8/13/18;
    // deadlines 4/9/14/19). First four-order plot; the pumpkin
    // seed is the decoy greedy plants first.
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'radish', deadline: 9 }, { crop: 'carrot', deadline: 14 }, { crop: 'carrot', deadline: 19 }],
    budget: 21, par: 18, frostTurn: Infinity,
  },
  {
    id: 12,
    name: 'The Grand Terrace',
    hint: 'Radish, carrot, pumpkin, radish — the board sets the order.',
    rows: [
      '.T..~...',
      '....#.#.',
      '..~..#..',
      '...T..T.',
      '....~..#',
    ],
    seeds: { radish: 2, carrot: 2, pumpkin: 1 },
    // Radish, carrot, pumpkin, radish (harvest turns 4/9/15/19;
    // deadlines 4/10/16/20). The deadlines force exactly one
    // sequence — any other opening loses an order late. The second
    // carrot seed is a decoy: only one carrot is on the board.
    orders: [{ crop: 'radish', deadline: 4 }, { crop: 'carrot', deadline: 10 }, { crop: 'pumpkin', deadline: 16 }, { crop: 'radish', deadline: 20 }],
    budget: 22, par: 19, frostTurn: Infinity,
  },
];

// All 12 terrace plots are planted. The select screen shows all 12
// plates; a plot unlocks when the previous one is cleared.
export const TOTAL_PLOTS = 12;

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) || null;
}

export function parseLevel(level) {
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
  return { cols: width, rows: height, cells };
}

export function cellKind(level, x, y) {
  const grid = parseLevel(level);
  if (x < 0 || x >= grid.cols || y < 0 || y >= grid.rows) return null;
  return grid.cells[y * grid.cols + x].kind;
}

// ------------------------------------------------------------------ depth seeds (M4)
// (a) Water flow: watering a channel cell waters the soil plots it
// feeds — the orthogonally adjacent soil cells. M1: defined +
// unit-tested only; act() does NOT route water through channels yet.
// M4 wires this into the water action.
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
// M4: shaded plots grow one stage per TWO watered turns but resist
// scorch. M1: defined + unit-tested only; growth is unshaded.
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
// lost. M1 levels set frostTurn Infinity — the frost never comes —
// but the rule is defined + unit-tested here so M4 only has to wire
// real frostTurn values into the levels.
export function frostKill(turn, frostTurn) {
  return turn >= frostTurn;
}

// ------------------------------------------------------------------ run state

export function createRun(level) {
  const grid = parseLevel(level);
  const plots = new Map();
  for (const c of grid.cells) {
    if (c.kind === '.') plots.set(c.x + ',' + c.y, { x: c.x, y: c.y, crop: null, stage: 0, watered: false });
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

function advanceTurn(run) {
  const grew = [];
  for (const p of run.plots.values()) {
    if (p.crop && p.watered) {
      const need = CROPS[p.crop].need;
      if (p.stage < need) {
        p.stage++;
        grew.push({ x: p.x, y: p.y });
      }
    }
    p.watered = false;
  }
  run.turn++;
  if (run.lastEvent) run.lastEvent.grew = grew;
  // Win beats late beats budget on the same turn.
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
    if (kind !== '.') {
      run.deniedReason = kind === '#' ? 'rock' : kind === '~' ? 'channel' : 'tree';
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
// A* over (plot crops + stages, seeds, fulfilled orders). Every action
// costs exactly one turn, so g == turn. Heuristic: for each unfulfilled
// order, the actions still owed for that crop (plant + waters left +
// harvest) — a lower bound, since one action advances at most one
// crop. Deadline + budget prunes keep the search small on these
// hand-sized gardens. Returns { turns, path } (path = public act()
// inputs) or null if unsolvable.

function solverStateKey(plots, seeds, doneMask) {
  let s = '';
  for (const p of plots.values()) s += p.crop ? p.crop[0] + p.stage : '.';
  return s + '|' + (seeds.radish || 0) + ',' + (seeds.carrot || 0) + ',' + (seeds.pumpkin || 0) + '|' + doneMask;
}

function remainingForOrder(plotList, seeds, order) {
  const crop = order.crop;
  const need = CROPS[crop].need;
  let best = Infinity;
  for (const p of plotList) {
    if (p.crop !== crop) continue;
    if (p.stage >= need) best = Math.min(best, 1); // harvest
    else best = Math.min(best, (need - p.stage) + 1); // waters + harvest
  }
  if (best === Infinity) {
    if ((seeds[crop] || 0) > 0) best = 1 + need + 1; // plant + waters + harvest
  }
  return best;
}

function solveFromState(level, plots, seeds, ordersDone, turn) {
  const grid = parseLevel(level);
  const soilCells = grid.cells.filter((c) => c.kind === '.');
  const startPlots = new Map();
  for (const p of plots.values()) startPlots.set(p.x + ',' + p.y, { ...p });
  const startSeeds = { ...seeds };
  const startDone = ordersDone.slice();

  const heuristic = (pls, sds, done) => {
    // Joint per-crop lower bound: each unfulfilled order needs its
    // OWN crop instance — a planted crop can serve at most one
    // order, so the old per-order min (which priced two orders of
    // the same crop off the same planted crop) underestimated badly
    // on duplicate orders and the search exploded (L9/L11/L12
    // hit the expansion cap in M2). Group unfulfilled orders by
    // crop; price the planted instances (waters left + harvest) and
    // fresh plants (plant + waters + harvest) separately and take
    // the cheapest instances per crop. Still a true lower bound:
    // every order needs a distinct instance, and each instance
    // costs at least its cheapest price.
    let h = 0;
    const byCrop = {};
    for (let i = 0; i < level.orders.length; i++) {
      if (done[i]) continue;
      (byCrop[level.orders[i].crop] = byCrop[level.orders[i].crop] || []).push(i);
    }
    for (const crop of Object.keys(byCrop)) {
      const need = CROPS[crop].need;
      const k = byCrop[crop].length;
      const planted = [];
      for (const p of pls.values()) {
        if (p.crop === crop) planted.push((need - p.stage) + 1);
      }
      const seedsLeft = sds[crop] || 0;
      if (planted.length + seedsLeft < k) return Infinity;
      planted.sort((a, b) => a - b);
      const fresh = need + 2;
      for (let i = 0; i < k; i++) h += i < planted.length ? planted[i] : fresh;
    }
    return h;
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
  heapPush({ plots: startPlots, seeds: startSeeds, done: startDone, g: turn, f: turn + h0, path: [] });
  const closed = new Map();
  closed.set(solverStateKey(startPlots, startSeeds, startDone.map((d) => (d ? 1 : 0)).join('')), turn);
  let expansions = 0;

  while (open.length > 0) {
    const cur = heapPop();
    expansions++;
    if (expansions > 200000) return null;
    if (cur.done.every(Boolean)) return { turns: cur.g, path: cur.path };

    // Deadline prune: an order whose earliest finish is past its
    // deadline can never be saved from this state. The last action
    // (the harvest) is taken at turn g + r - 1, so the prune bites
    // only when g + r > deadline + 1 — a harvest ON the deadline
    // turn still wins.
    let doomed = false;
    for (let i = 0; i < level.orders.length; i++) {
      if (cur.done[i]) continue;
      const r = remainingForOrder([...cur.plots.values()], cur.seeds, level.orders[i]);
      if (r === Infinity || cur.g + r > level.orders[i].deadline + 1) { doomed = true; break; }
    }
    if (doomed) continue;
    if (cur.g + heuristic(cur.plots, cur.seeds, cur.done) > level.budget) continue;

    const candidates = [];
    for (const cell of soilCells) {
      const key = cell.x + ',' + cell.y;
      const plot = cur.plots.get(key);
      if (plot.crop) {
        if (plot.stage < CROPS[plot.crop].need) candidates.push({ type: 'water', x: cell.x, y: cell.y });
        else if (level.orders.some((o, i) => !cur.done[i] && o.crop === plot.crop)) {
          candidates.push({ type: 'harvest', x: cell.x, y: cell.y });
        }
      } else {
        for (const crop of CROP_ORDER) {
          if ((cur.seeds[crop] || 0) > 0) candidates.push({ type: 'plant', crop, x: cell.x, y: cell.y });
        }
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
        p.crop = a.crop; p.stage = 0; p.watered = false;
      } else if (a.type === 'water') {
        np.get(a.x + ',' + a.y).watered = true;
      } else if (a.type === 'harvest') {
        const p = np.get(a.x + ',' + a.y);
        const idx = level.orders.findIndex((o, i) => !nd[i] && o.crop === p.crop);
        if (idx < 0) { ok = false; }
        else { nd[idx] = true; p.crop = null; p.stage = 0; p.watered = false; }
      }
      if (!ok) continue;
      for (const p of np.values()) {
        if (p.crop && p.watered) {
          if (p.stage < CROPS[p.crop].need) p.stage++;
        }
        p.watered = false;
      }
      const g2 = cur.g + 1;
      const h2 = heuristic(np, ns, nd);
      if (h2 === Infinity) continue;
      if (g2 + h2 > level.budget) continue;
      const key = solverStateKey(np, ns, nd.map((d) => (d ? 1 : 0)).join(''));
      if (closed.has(key) && closed.get(key) <= g2) continue;
      closed.set(key, g2);
      heapPush({ plots: np, seeds: ns, done: nd, g: g2, f: g2 + h2, path: [...cur.path, a] });
    }
  }
  return null;
}

export function solve(level) {
  const run = createRun(level);
  return solveFromState(level, run.plots, run.seeds, run.orders.map((o) => o.done), run.turn);
}

export function solveFromRun(run) {
  if (run.phase !== 'playing') return null;
  return solveFromState(run.level, run.plots, run.seeds, run.orders.map((o) => o.done), run.turn);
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
