# Sunroot

A 2D terraced-garden puzzle built with vanilla Canvas 2D. Tend a hillside garden: plant, water and harvest each crop to its market order before the frost — without wasting a turn or a drop. Reading the garden is the skill.

**Status: v0.3.0 — M3 feel & juice** (12 plots, solver pars 4, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, budgets par+3; ranks S ≤ par+1 / A ≤ par+4. Every event now carries its feedback bundle — plant / water (pops name the outcome: GROWING / RIPENING) / harvest (gold board flash) / wait (dust + WAITED) / named-denial red-X marker / restart / win / fail — with a crops + water HUD readout and a picked-tool highlight that reads at a glance. Water-flow/shade + market-orders/frost depth systems are defined and unit-tested in `physics.js` but locked in the UI as "?" slots — M4 wires them in. Every plot's first order carries a deadline with one turn of slack, so the market board sets the order and biggest-first play loses it late on every plot.) Local play: `npm run serve` (port 8943), then open the printed URL.

![Sunroot menu — the demo garden at work behind the panels](docs/screenshots/menu-1280x720.png)

![Sunroot gameplay — watering the radish on Plot 1](docs/screenshots/gameplay-1280x720.png)

12 hand-crafted plots with solver-certified pars, a live animated menu (the demo garden replays the solver route behind the panels), full feedback bundles for every event (plant / water / grow / harvest / wait / named denials / late / clear bell / fail / restart — sprout bursts, droplet particles, gold harvest bursts, shockwave rings, trauma shake, hit-stop), Web Audio SFX + generative music that lifts as crops reach the basket, per-plot best scores with S/A/B clear ranks, accessibility toggles, and bot-verified sim rules. **Depth systems (SEEDED, M4):** water runs downhill through channels and feeds their plots; trees cast shade that slows growth but shields crops from scorch; orders arrive with crop + deadline and the frost takes unharvested crops. The systems interact: water decides which crops grow when; shade/scorch changes which plots are safe; deadlines change which crop gets watered first. One-strategy play fails late plots — a biggest-first plan plants the pumpkin (or the decoy) and the tight first deadline is gone by the time it comes back.

## How to play

- **One action per turn.** Pick a tool — **PLANT** a seed packet (radish, carrot or pumpkin), **WATER** a growing crop, **HARVEST** a ripe crop — then click a plot, or move the cursor with arrow keys / WASD and press Enter. Clicking a picked tool again acts at the cursor. **WAIT** spends the turn. After your action the garden advances one turn: watered crops grow one stage, the sun moves, the market clock ticks. Discrete taps only, never holds.
- **Harvest every ordered crop** — each order on the market board names a crop and a deadline ("due in N", urgent inside 2 turns, "due now" on the deadline turn) — inside the turn budget. A crop only grows on a turn it was watered, so every turn is a tradeoff. Radishes need 2 watered turns, carrots 3, pumpkins 4. A crop harvested after its deadline is lost.
- Denied actions cost nothing and always name the reason ("Solid rock — nothing grows there.", "Nothing grows there to water.", "Not ripe yet — water it more.", "No pumpkin seeds left.", "Radish has no market order today."). There is **no suggested plot**: reading the garden is the skill. Restart is instant with a fresh garden — failure is cheap.
- Score: 1000 for clearing + 300 per crop harvested + 50 per turn spare. Best score and rank (S within 1 turn of par · A within 4 · B any other clear) are saved per plot; clearing unlocks the next.
- **The market clock:** orders are due on their deadline turn — harvest on the deadline turn still wins; the turn after, the order is lost (`late`). Win beats the budget on the last turn.

## Plots (12)

| # | Plot | Size | Crops | Par turns | Budget (turns) | Identity |
|---|------|------|-------|-----------|----------------|----------|
| 1 | First Furrow | 8×4 | 1 radish | 4 | 7 | Teaching plot — one radish, one order, one channel, one tree: plant → water → water → harvest; the pumpkin seed is a decoy |
| 2 | Two Rows | 7×4 | radish + carrot | 9 | 12 | Two crops, staggered deadlines — the radish is due first; the pumpkin decoy again |
| 3 | Market Day | 8×4 | radish + pumpkin | 10 | 13 | Three crops in the ground, two on the board — the radish will not wait; the carrot is the decoy |
| 4 | Pumpkin Row | 8×4 | carrot + pumpkin | 11 | 14 | Carrot for the early market, pumpkin for the late — the carrot will not wait; the radish seed is a decoy |
| 5 | The Radish Bed | 7×4 | radish ×3 | 12 | 15 | Three radishes, three market days — the carrot seed is the decoy greedy plants first |
| 6 | Second Sowing | 8×4 | radish ×2 + carrot | 13 | 16 | Two radishes and a carrot; the pumpkin seed is the decoy |
| 7 | The Carrot Patch | 7×5 | radish + carrot ×2 | 14 | 17 | A tall bed — a radish first, then two carrots; the pumpkin seed is the decoy |
| 8 | Three Carrots | 8×4 | carrot ×3 | 15 | 18 | Three carrots, three market days; the pumpkin seed is the decoy |
| 9 | Gourd Terrace | 8×5 | radish + pumpkin ×2 | 16 | 19 | A radish to open, two pumpkins to close — a channel run down the left edge feeds two or more plots per cell (M4 seed) |
| 10 | Market Rush | 7×5 | carrot + pumpkin ×2 | 17 | 20 | Carrot first, pumpkins after; the radish seed is a decoy |
| 11 | The Full Basket | 8×4 | radish ×2 + carrot ×2 | 18 | 21 | First four-order plot — radishes first, carrots last; the pumpkin seed is the decoy |
| 12 | The Grand Terrace | 8×5 | radish ×2 + carrot + pumpkin | 19 | 22 | The whole terrace in one morning — the deadlines force exactly one sequence; the second carrot seed is a decoy |

Par is solver-certified (exact A* over plots + seeds + orders, admissible heuristic, deadline + budget prunes) and strictly increasing (4 < 9 < 10 < 11 < 12 < 13 < 14 < 15 < 16 < 17 < 18 < 19). Budgets sit at par+3, tuned so a random-act bot cannot flail into wins (0/100 per plot in the harness, 0/2000 per plot on the probe — see DEVLOG).

## Design rules

- **One verb: tend the terrace.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No oracle:** no suggested plot, no preview of uncommitted moves, no next-step hint. The HUD shows state only (turns, market board, seed stocks, cursor readout). Feedback shows where things *are* (plot states, growth stages, water drops, seed stocks), never where they should go.
- **Every denied act names its reason** (rock / channel / tree / off / occupied / seeds / empty / unripe / ripe / no-order) — never silence.
- Budgets sit at solver par + 3, so flailing spends the turns before luck can harvest every order (random-act bot: 0/100 per plot; greedy biggest-first: loses everywhere; no-input wait: loses everywhere).
- **Depth systems SEEDED (M4):** water flow + shade and market orders + frost are sim-complete and unit-tested (`channelFlow`, `shadeAt`, `frostKill` in `physics.js`, `frostTurn: Infinity` in every M1/M2 level) and locked in the UI as "?" slots (menu chips + How to Play). The greedy bot proves the seeds bind already: biggest-first plants the pumpkin (or the decoy) and loses the tight first order `late` on every plot. M2 planted the M4 seeds in the layouts: channel cells that feed two or more soil plots (Gourd Terrace's left-edge channel run), trees shading plots.

## Tech

- Vanilla Canvas 2D, no build step, static files on GitHub Pages. No dependencies at runtime; `playwright-core` is a devDependency for the headless checks (Firefox by default — headless Chromium throttles rAF in this VM).
- Sim in `physics.js` (pure, deterministic, no DOM/Canvas/`Math.random`); presentation + input in `game.js`; screens in `index.html`; the gardener's-almanac UI kit (seed packets, hand-lettered market board, terracotta tally) in `style.css`.
- Tests: `npm test` runs the smoke suite (sim rules, denials, solver pars, depth-seed helpers, score/rank) and the bot harness (decision bot clears all 12 at par; random/greedy/no-input fail everywhere). `npm run render-check` loads the game in headless Firefox and asserts the menu, live demo, real-click acts, named denials, autopilot clears, deep links and a11y toggles with zero console errors. `npm run screenshots` captures the size sweep. `npm run tail-check` covers deep links + a11y + portrait in isolation.
- Deep links (playtest path, not in the player-facing UI): `?plot=N` jumps straight into plot N, `?unlock=1` unlocks all 12 plots.
