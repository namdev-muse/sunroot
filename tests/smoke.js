// Sunroot v1.0.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, LEVELS, TOTAL_PLOTS, CROPS, levelById, parseLevel,
  createRun, startRun, act, solve, solveFromRun, rankFor,
  ordersDone, channelFlow, shadeAt, frostKill, scorchAt,
  channelFanout, watersLeft, mulberry32,
} from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Sunroot ' + VERSION);
check('version is 1.0.0', VERSION === '1.0.0', VERSION);
check('12 levels defined', LEVELS.length === 12);
check('12 terrace plates (all 12 playable)', TOTAL_PLOTS === 12);

// --- crop data --------------------------------------------------------------
check('radish needs 2 watered turns', CROPS.radish.need === 2);
check('carrot needs 3 watered turns', CROPS.carrot.need === 3);
check('pumpkin needs 4 watered turns', CROPS.pumpkin.need === 4);

// --- level data sanity + solver pars ----------------------------------------
const pars = [];
for (const level of LEVELS) {
  const grid = parseLevel(level);
  check(`L${level.id} ${level.name}: grid within 8x6`, grid.cols <= 8 && grid.rows <= 6, `${grid.cols}x${grid.rows}`);
  check(`L${level.id}: budget is par+3`, level.budget === level.par + 3, `budget=${level.budget} par=${level.par}`);
  const run = startRun(level.id);
  check(`L${level.id}: starting state is NOT won (no-input loses)`, run.phase === 'playing');
  check(`L${level.id}: no orders done at start`, ordersDone(run) === 0);
  const sol = solve(level);
  check(`L${level.id}: solver finds a solution`, sol !== null);
  if (sol) {
    pars.push(sol.turns);
    check(`L${level.id}: solver turns match par ${level.par}`, sol.turns === level.par, `solver=${sol.turns} par=${level.par}`);
    check(`L${level.id}: solver turns within budget`, sol.turns <= level.budget);
    const replay = startRun(level.id);
    for (const a of sol.path) act(replay, a);
    check(`L${level.id}: replaying the solver path wins`, replay.phase === 'won', `phase=${replay.phase} turn=${replay.turn}`);
    check(`L${level.id}: replay wins in exactly par turns`, replay.turn === level.par, `turn=${replay.turn}`);
    check(`L${level.id}: optimal play ranks S`, rankFor(replay) === 'S', `rank=${rankFor(replay)}`);
    check(`L${level.id}: won run has a positive score`, replay.score > 1000, `score=${replay.score}`);
    check(`L${level.id}: score parts sum to the score`,
      replay.scoreParts.clear + replay.scoreParts.crops + replay.scoreParts.spare === replay.score,
      JSON.stringify(replay.scoreParts) + ' vs ' + replay.score);
  }
}
check('solver pars strictly increasing (4 < 7 < 8 < 9 < 10 < 11 < 12 < 13 < 14 < 15 < 16 < 18)',
  pars.length === 12 && pars.every((p, i) => i === 0 || p > pars[i - 1]), pars.join(','));
check('solver pars are the recorded pars 4,7,8,9,10,11,12,13,14,15,16,18',
  pars.join(',') === '4,7,8,9,10,11,12,13,14,15,16,18', pars.join(','));

// --- L1: the tutorial line, step by step ------------------------------------
{
  const run = startRun(1);
  const soil = [...run.plots.values()][0];
  const ok1 = act(run, { type: 'plant', crop: 'radish', x: soil.x, y: soil.y });
  check('L1: planting a radish costs a turn', ok1 && run.turn === 1 && run.seeds.radish === 0, `turn=${run.turn} seeds=${JSON.stringify(run.seeds)}`);
  check('L1: planted radish is stage 0, unwatered', run.plots.get(soil.x + ',' + soil.y).stage === 0);
  const ok2 = act(run, { type: 'water', x: soil.x, y: soil.y });
  check('L1: watering grows the radish one stage', ok2 && run.plots.get(soil.x + ',' + soil.y).stage === 1, `stage=${run.plots.get(soil.x + ',' + soil.y).stage}`);
  act(run, { type: 'water', x: soil.x, y: soil.y });
  check('L1: second watering ripens the radish (stage 2)', run.plots.get(soil.x + ',' + soil.y).stage === 2);
  const ok4 = act(run, { type: 'harvest', x: soil.x, y: soil.y });
  check('L1: harvesting the ripe radish wins', ok4 && run.phase === 'won', `phase=${run.phase}`);
  check('L1: win score is 1000 + 300 + 50*3 = 1450', run.score === 1450, `score=${run.score}`);
  check('L1: score parts named', run.scoreParts && run.scoreParts.clear === 1000 && run.scoreParts.crops === 300 && run.scoreParts.spare === 150);
  const after = act(run, { type: 'wait' });
  check('L1: acting after the run ends is denied (named reason)', after === false && run.deniedReason === 'none');
}

// --- named denials (cheap failure: no turn spent, reason named) -------------
{
  const run = startRun(1);
  const rock = run.grid.cells.find((c) => c.kind === '#');
  const chan = run.grid.cells.find((c) => c.kind === '~');
  const tree = run.grid.cells.find((c) => c.kind === 'T');
  const soil = [...run.plots.values()][0];
  const t0 = run.turn;
  check('denial: planting on rock names rock', act(run, { type: 'plant', crop: 'radish', x: rock.x, y: rock.y }) === false && run.deniedReason === 'rock');
  check('denial: planting on a channel names channel', act(run, { type: 'plant', crop: 'radish', x: chan.x, y: chan.y }) === false && run.deniedReason === 'channel');
  check('denial: planting on a tree names tree', act(run, { type: 'plant', crop: 'radish', x: tree.x, y: tree.y }) === false && run.deniedReason === 'tree');
  check('denial: planting off the garden names off', act(run, { type: 'plant', crop: 'radish', x: -1, y: -1 }) === false && run.deniedReason === 'off');
  check('denial: watering an empty plot names empty', act(run, { type: 'water', x: soil.x, y: soil.y }) === false && run.deniedReason === 'empty');
  check('denial: harvesting an empty plot names empty', act(run, { type: 'harvest', x: soil.x, y: soil.y }) === false && run.deniedReason === 'empty');
  check('denials cost no turns', run.turn === t0, `turn=${run.turn}`);
  act(run, { type: 'plant', crop: 'radish', x: soil.x, y: soil.y });
  check('denial: planting on an occupied plot names occupied', act(run, { type: 'plant', crop: 'pumpkin', x: soil.x, y: soil.y }) === false && run.deniedReason === 'occupied');
  check('denial: harvesting an unripe crop names unripe', act(run, { type: 'harvest', x: soil.x, y: soil.y }) === false && run.deniedReason === 'unripe');
  check('denial: watering a ripe crop names ripe', (() => {
    act(run, { type: 'water', x: soil.x, y: soil.y });
    act(run, { type: 'water', x: soil.x, y: soil.y });
    return act(run, { type: 'water', x: soil.x, y: soil.y }) === false && run.deniedReason === 'ripe';
  })());
  check('denial: planting with no seeds names seeds', (() => {
    const r2 = startRun(1);
    const s2 = [...r2.plots.values()][1];
    act(r2, { type: 'plant', crop: 'radish', x: s2.x, y: s2.y });
    return act(r2, { type: 'plant', crop: 'radish', x: [...r2.plots.values()][2].x, y: [...r2.plots.values()][2].y }) === false && r2.deniedReason === 'seeds';
  })());
  check('denial: harvesting a ripe crop with no pending order names no-order', (() => {
    // L2: the pumpkin is a decoy there (no pumpkin order), and the
    // radish deadline (6) still holds after four waters (turn 5).
    const r3 = startRun(2);
    const s3 = [...r3.plots.values()][0];
    act(r3, { type: 'plant', crop: 'pumpkin', x: s3.x, y: s3.y });
    for (let i = 0; i < 4; i++) act(r3, { type: 'water', x: s3.x, y: s3.y });
    return act(r3, { type: 'harvest', x: s3.x, y: s3.y }) === false && r3.deniedReason === 'no-order';
  })());
  check('denial: unknown crop names none', act(run, { type: 'plant', crop: 'turnip', x: soil.x, y: soil.y }) === false && run.deniedReason === 'none');
  check('denial: unknown action names none', act(run, { type: 'dance' }) === false && run.deniedReason === 'none');
  check('startRun rejects unknown level', startRun(999) === null);
}

// --- wait is a real turn -----------------------------------------------------
{
  const run = startRun(1);
  check('wait consumes a turn and changes nothing else', act(run, { type: 'wait' }) === true && run.turn === 1 && ordersDone(run) === 0);
}

// --- deadlines: late loss ----------------------------------------------------
{
  const run = startRun(2);
  // Burn turns doing nothing useful: the radish order (deadline 6)
  // must be lost once the turn passes 6.
  for (let i = 0; i < 7; i++) act(run, { type: 'wait' });
  check('L2: passing an order deadline loses as late', run.phase === 'lost' && run.failReason === 'late', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
  check('L2: lost run scores harvested crops only', run.scoreParts && run.scoreParts.crops === run.score);
}

// --- budget exhaustion -------------------------------------------------------
{
  const run = startRun(1);
  // Plant the decoy pumpkin and water it: the radish order (deadline
  // 4) is lost the turn after its deadline passes — late beats budget
  // on the same turn by design.
  const soil = [...run.plots.values()][0];
  act(run, { type: 'plant', crop: 'pumpkin', x: soil.x, y: soil.y });
  for (let i = 0; i < 4; i++) act(run, { type: 'water', x: soil.x, y: soil.y });
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  check('L1: wasting turns loses the radish order as late', run.phase === 'lost' && run.failReason === 'late', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
}
{
  // Budget exhaustion on its own: a synthetic level whose deadline
  // sits past the budget, so the budget — not the deadline — ends it.
  const level = {
    id: 90, name: 'Budget Test', hint: '', rows: ['...', '...'],
    seeds: { radish: 1, carrot: 0, pumpkin: 0 },
    orders: [{ crop: 'radish', deadline: 99 }],
    budget: 3, par: 4, frostTurn: Infinity,
  };
  const run = createRun(level);
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  check('budget exhaustion loses with named reason', run.phase === 'lost' && run.failReason === 'budget', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
}

{
  // Frost: a synthetic level whose frost comes before any deadline,
  // so the frost — not the deadline or the budget — ends it.
  const level = {
    id: 91, name: 'Frost Test', hint: '', rows: ['...', '...'],
    seeds: { radish: 1, carrot: 0, pumpkin: 0 },
    orders: [{ crop: 'radish', deadline: 99 }],
    budget: 9, par: 4, frostTurn: 3,
  };
  const run = createRun(level);
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  check('frost loses with named reason', run.phase === 'lost' && run.failReason === 'frost', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
}

// --- ranks -------------------------------------------------------------------
{
  const base = startRun(1);
  const sol = solve(base.level);
  const mk = (extraTurns) => {
    const run = startRun(1);
    for (const a of sol.path) act(run, a);
    run.turn = run.level.par + extraTurns;
    return run;
  };
  check('rank S: par turns', rankFor(mk(0)) === 'S');
  check('rank S: par+1 turns', rankFor(mk(1)) === 'S');
  check('rank A: par+2 turns', rankFor(mk(2)) === 'A');
  check('rank A: par+4 turns', rankFor(mk(4)) === 'A');
  check('rank B: par+5 turns', rankFor(mk(5)) === 'B');
  check('rank null when not won', rankFor(startRun(1)) === null);
}

// --- determinism ---------------------------------------------------------------
{
  const a = startRun(2);
  const b = startRun(2);
  const sol = solve(a.level);
  for (const actn of sol.path) { act(a, actn); act(b, actn); }
  check('same inputs, same outcome', a.phase === b.phase && a.turn === b.turn && a.score === b.score);
  const r1 = mulberry32(42);
  const r2 = mulberry32(42);
  check('mulberry32 is deterministic', r1() === r2() && r1() === r2());
}

// --- depth systems (M4 — WIRED into act(), not locked) ----------------------
{
  const l1 = levelById(1);
  // L1 channel at (2,0): feeds the soil plots orthogonally adjacent
  // ((1,0) and (2,1) — (3,0) is the tree, (-, -1) is off-garden).
  const fed = channelFlow(l1, 2, 0);
  check('channelFlow: a channel cell feeds adjacent soil plots',
    fed.length === 2 && fed.some((c) => c.x === 1 && c.y === 0) && fed.some((c) => c.x === 2 && c.y === 1),
    JSON.stringify(fed));
  check('channelFlow: a non-channel cell feeds nothing', channelFlow(l1, 0, 0).length === 0);
  check('channelFlow: off-garden feeds nothing', channelFlow(l1, -1, 0).length === 0);
  // L1 tree at (3,0): shades (2,0), (4,0) and (3,1).
  check('shadeAt: tree-adjacent plot is shaded', shadeAt(l1, 2, 0) === true && shadeAt(l1, 4, 0) === true && shadeAt(l1, 3, 1) === true);
  check('shadeAt: far plot is not shaded', shadeAt(l1, 0, 0) === false && shadeAt(l1, 0, 2) === false);
  // Frost: never on early levels (frostTurn Infinity), but the rule is live.
  check('frostKill: Infinity frost never strikes', frostKill(999, Infinity) === false);
  check('frostKill: frost strikes on its turn', frostKill(5, 5) === true && frostKill(4, 5) === false);
  check('scorchAt: scorch strikes on its turn only', scorchAt(7, 7) === true && scorchAt(6, 7) === false && scorchAt(8, 7) === false);
  check('early levels set frostTurn + scorchTurn Infinity', LEVELS.slice(0, 8).every((l) => l.frostTurn === Infinity && l.scorchTurn === Infinity));
  check('late levels carry finite frost (par+2)', LEVELS.slice(8).every((l) => l.frostTurn === l.par + 2),
    LEVELS.slice(8).map((l) => `L${l.id}:${l.frostTurn}`).join(' '));
  check('scorch is set on L10–L12 only', LEVELS.filter((l) => l.scorchTurn !== Infinity).map((l) => l.id).join(',') === '10,11,12',
    LEVELS.filter((l) => l.scorchTurn !== Infinity).map((l) => l.id).join(','));
  check('channelFanout: L12 biggest channel feeds 4 plots', channelFanout(levelById(12)) === 4);
  check('channelFanout: at least 1 everywhere', LEVELS.every((l) => channelFanout(l) >= 1));
}

// --- channel watering: one turn waters every fed growing crop ------------
{
  // L2: plant a radish at (1,0) and a carrot at (2,1) — both fed by
  // the channel at (2,0) — then water the channel once.
  const run = startRun(2);
  act(run, { type: 'plant', crop: 'radish', x: 1, y: 0 });
  act(run, { type: 'plant', crop: 'carrot', x: 2, y: 1 });
  const t0 = run.turn;
  const ok = act(run, { type: 'water', x: 2, y: 0 });
  check('channel watering waters every fed growing crop in one turn',
    ok && run.turn === t0 + 1 &&
    run.plots.get('1,0').stage === 1 && run.plots.get('2,1').stage === 1,
    `turn=${run.turn} stages=${run.plots.get('1,0').stage},${run.plots.get('2,1').stage}`);
  check('channel watering names its event (channel + fed list)',
    run.lastEvent && run.lastEvent.type === 'water' && run.lastEvent.channel === true && run.lastEvent.fed.length === 2,
    JSON.stringify(run.lastEvent));
  check('channel watering a dry channel names dry (no turn spent)', (() => {
    const r2 = startRun(2);
    const t = r2.turn;
    return act(r2, { type: 'water', x: 2, y: 0 }) === false && r2.deniedReason === 'dry' && r2.turn === t;
  })());
  check('channel watering never waters a ripe fed crop', (() => {
    // Ripen the radish (2 waters), then channel-water: the carrot
    // grows, the ripe radish does not re-water (its stage stays 2).
    const r3 = startRun(2);
    act(r3, { type: 'plant', crop: 'radish', x: 1, y: 0 });
    act(r3, { type: 'plant', crop: 'carrot', x: 2, y: 1 });
    act(r3, { type: 'water', x: 2, y: 0 });
    act(r3, { type: 'water', x: 2, y: 0 });
    const before = r3.plots.get('1,0').stage;
    act(r3, { type: 'water', x: 2, y: 0 });
    return before === 2 && r3.plots.get('1,0').stage === 2 && r3.plots.get('2,1').stage === 3;
  })());
}

// --- shade: two watered turns per stage, but scorch-proof -----------------
{
  // L1 plot (4,0) is shaded soil (tree at (3,0)). Plant a radish
  // there: one water banks a tick, the second grows a stage.
  const run = startRun(1);
  act(run, { type: 'plant', crop: 'radish', x: 4, y: 0 });
  check('watersLeft: a shaded radish owes 4 watered turns', watersLeft(run.level, run.plots.get('4,0')) === 4);
  act(run, { type: 'water', x: 4, y: 0 });
  check('shade: first water banks a tick, no stage yet',
    run.plots.get('4,0').stage === 0 && run.plots.get('4,0').shade === 1, JSON.stringify(run.plots.get('4,0')));
  act(run, { type: 'water', x: 4, y: 0 });
  check('shade: second water grows one stage and clears the tick',
    run.plots.get('4,0').stage === 1 && run.plots.get('4,0').shade === 0, JSON.stringify(run.plots.get('4,0')));
  check('watersLeft: after one stage, a shaded radish owes 2 more watered turns',
    watersLeft(run.level, run.plots.get('4,0')) === 2);
}

// --- scorch: unshaded crops lose a stage on the scorch turn --------------
{
  // Synthetic level with scorchTurn 3: plant (turn 1), water
  // (turn 2, stage 1), water (turn 3 = scorch: grows to stage 2,
  // then the scorch wilts it back to stage 1).
  const level = {
    id: 92, name: 'Scorch Test', hint: '', rows: ['...', '...'],
    seeds: { radish: 1, carrot: 0, pumpkin: 0 },
    orders: [{ crop: 'radish', deadline: 99 }],
    budget: 9, par: 4, frostTurn: Infinity, scorchTurn: 3,
  };
  const run = createRun(level);
  act(run, { type: 'plant', crop: 'radish', x: 0, y: 0 });
  act(run, { type: 'water', x: 0, y: 0 });
  check('scorch: crop grows to stage 1 before the scorch turn', run.plots.get('0,0').stage === 1);
  act(run, { type: 'water', x: 0, y: 0 });
  check('scorch: the scorch turn grows then wilts a stage (2 -> 1)',
    run.plots.get('0,0').stage === 1 && run.turn === 3, `stage=${run.plots.get('0,0').stage} turn=${run.turn}`);
  check('scorch: the event names the scorched cells',
    run.lastEvent && run.lastEvent.scorched && run.lastEvent.scorched.length === 1, JSON.stringify(run.lastEvent && run.lastEvent.scorched));
  // Shaded crops are shielded: a tree next to the plot.
  const level2 = {
    id: 93, name: 'Scorch Shade Test', hint: '', rows: ['.T.', '...'],
    seeds: { radish: 1, carrot: 0, pumpkin: 0 },
    orders: [{ crop: 'radish', deadline: 99 }],
    budget: 9, par: 4, frostTurn: Infinity, scorchTurn: 3,
  };
  const run2 = createRun(level2);
  act(run2, { type: 'plant', crop: 'radish', x: 0, y: 0 }); // (0,0) is shaded by the tree at (1,0)
  act(run2, { type: 'water', x: 0, y: 0 }); // banks a tick, no growth
  act(run2, { type: 'water', x: 0, y: 0 }); // grows to stage 1 on the scorch turn — shielded
  check('scorch: a shaded crop keeps its stage through the scorch turn',
    run2.plots.get('0,0').stage === 1 && run2.lastEvent.scorched.length === 0,
    `stage=${run2.plots.get('0,0').stage} scorched=${JSON.stringify(run2.lastEvent && run2.lastEvent.scorched)}`);
}

// --- channels are required late: serial play cannot fit L9–L12 -----------
{
  for (const id of [9, 10, 11, 12]) {
    const level = levelById(id);
    const noCh = solve(level, { noChannel: true });
    check(`L${id}: no serial solution within budget ${level.budget} (channels required late)`,
      noCh === null || noCh.turns > level.budget, noCh ? `serial=${noCh.turns}` : 'null');
  }
  for (const id of [1, 2, 3]) {
    const level = levelById(id);
    const noCh = solve(level, { noChannel: true });
    check(`L${id}: serial play still clears the tutorial level`,
      noCh !== null && noCh.turns <= level.budget, noCh ? `serial=${noCh.turns}` : 'null');
  }
}

// --- solveFromRun recovers mid-run --------------------------------------------
{
  const run = startRun(2);
  act(run, { type: 'plant', crop: 'radish', x: 0, y: 0 });
  const sol = solveFromRun(run);
  check('solveFromRun finds a path from a mid-run state', sol !== null);
  if (sol) {
    for (const a of sol.path) act(run, a);
    check('solveFromRun path wins from the mid-run state', run.phase === 'won', `phase=${run.phase}`);
  }
  check('solveFromRun returns null once the run is over', (() => {
    const r2 = startRun(1);
    for (let i = 0; i < 7; i++) act(r2, { type: 'wait' });
    return solveFromRun(r2) === null;
  })());
}

console.log(`smoke: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
