# Sunroot

A 2D terraced-garden puzzle built with vanilla Canvas 2D. Tend a hillside garden: plant, water and harvest each crop to its market order before the frost — without wasting a turn or a drop. Reading the garden is the skill.

**Status: v1.0.0 — RELEASE** (12 plots, solver pars 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, budgets par+3; ranks S ≤ par+1 / A ≤ par+4. Channel watering, shade, scorch and frost are live in the sim, the HUD and the garden: watering a channel waters every fed plot in one turn; tree-shaded plots drink twice as slow but the scorch cannot wilt them; the scorch wilts unshaded crops one stage on its turn; the frost takes unharvested crops on its turn (win beats frost beats late beats budget). One-strategy bots fail the late plots — deadline-blind, water-wasteful and channel-blind play all lose L9–L12. The presentation is maxed: authored crop silhouettes (sprouts, veined leaves, root tails, tendrils), layered backgrounds (drifting clouds, distant market stalls, fence, hedgerow, potting bench + market stall on wide screens), procedural texture (soil speckle, terracotta wear, channel sparkle, mossy rocks, layered tree crowns), a showpiece menu (sun-and-sprout emblem, custom SVG icons, stitched almanac panels), a live score HUD, bigger two-row water pips, a deeper shade wash, and a pulsing "due now" badge. Every event carries its feedback bundle — plant / water (pops name the outcome: GROWING / RIPENING / CHANNEL WATER, the latest state replacing the last) / harvest (gold board flash) / wait (dust + WAITED) / scorch (sun flare + WILTED pops + toast) / named-denial red-X marker / restart / win / fail — with a crops + water + frost/scorch HUD readout and per-plot water-gauge droplet pips. Visual scorecard avg 2.8, no category below 2 — PEAK bar met.) Local play: `npm run serve` (port 8943), then open the printed URL.

![Sunroot menu — the demo garden at work behind the panels](docs/screenshots/menu-1280x720.png)

![Sunroot gameplay — watering the radish on Plot 1](docs/screenshots/gameplay-1280x720.png)

12 hand-crafted plots with solver-certified pars, a live animated menu (the demo garden replays the solver route behind the panels, plots 1–3), full feedback bundles for every event (plant / water / grow / harvest / wait / scorch / named denials / late / frost / clear bell / fail / restart — sprout bursts, droplet particles, gold harvest bursts, shockwave rings, trauma shake, hit-stop), Web Audio SFX + generative music that lifts as crops reach the basket, per-plot best scores with S/A/B clear ranks, accessibility toggles, and bot-verified sim rules. **Depth systems (LIVE, M4):** water runs downhill through channels and feeds their plots; trees cast shade that slows growth but shields crops from scorch; the scorch wilts unshaded crops on its turn; the frost takes unharvested crops on its turn. The systems interact: water decides which crops grow when; shade/scorch changes which plots are safe; deadlines change which crop gets watered first. One-strategy play fails late plots — deadline-blind, water-wasteful and channel-blind bots all lose L9–L12, and a biggest-first plan plants the pumpkin (or the decoy) and the tight first deadline is gone by the time it comes back.

## How to play

- **One action per turn.** Pick a tool — **PLANT** a seed packet (radish, carrot or pumpkin), **WATER** a growing crop, **HARVEST** a ripe crop — then click a plot, or move the cursor with arrow keys / WASD and press Enter to act at the cursor. Clicking a tool button only picks the tool — it never acts (a re-click acting at the cursor silently spent turns and seeds in v0.4.0, fixed the same version). **WAIT** spends the turn. After your action the garden advances one turn: watered crops grow one stage, the sun moves, the market clock ticks. Discrete taps only, never holds.
- **Harvest every ordered crop** — each order on the market board names a crop and a deadline ("due in N", urgent inside 2 turns, "due now" on the deadline turn) — inside the turn budget. A crop only grows on a turn it was watered, so every turn is a tradeoff. Radishes need 2 watered turns, carrots 3, pumpkins 4. A crop harvested after its deadline is lost.
- Denied actions cost nothing and always name the reason ("Solid rock — nothing grows there.", "Nothing grows there to water.", "Not ripe yet — water it more.", "No pumpkin seeds left.", "Radish has no market order today.", "The channel runs dry — no crop there drinks."). There is **no suggested plot**: reading the garden is the skill. Restart is instant with a fresh garden — failure is cheap.
- **Water, shade, scorch, frost (M4):** watering a channel cell waters every fed plot in one turn — one turn, many crops; a channel with nothing growing runs dry and costs no turn. Plots beside a tree grow half as fast (two watered turns per stage — droplet pips under each crop show how many watered turns it still owes) but the scorch cannot wilt them. On the scorch turn the sun wilts every unshaded growing crop one stage. On the frost turn unharvested crops are lost — the HUD counts both clocks down, urgent inside two turns.
- Score: 1000 for clearing + 300 per crop harvested + 50 per turn spare. Best score and rank (S within 1 turn of par · A within 4 · B any other clear) are saved per plot; clearing unlocks the next.
- **The market clock:** orders are due on their deadline turn — harvest on the deadline turn still wins; the turn after, the order is lost (`late`). Win beats frost beats late beats budget on the same turn — harvest the last order on the frost turn and the frost still takes it; leave an order standing on the frost turn and the frost takes the run.

## Plots (12)

| # | Plot | Size | Crops | Par turns | Budget (turns) | Identity |
|---|------|------|-------|-----------|----------------|----------|
| 1 | First Furrow | 8×4 | 1 radish | 4 | 7 | Teaching plot — one radish, one order, one channel, one tree: plant → water → water → harvest; the pumpkin seed is a decoy |
| 2 | Two Rows | 7×4 | radish + carrot | 9 | 12 | Two crops, staggered deadlines — the radish is due first; the pumpkin decoy again |
| 3 | Market Day | 8×4 | radish + pumpkin | 10 | 13 | Three crops in the ground, two on the board — the radish will not wait; the carrot is the decoy |
| 4 | Three Sprouts | 8×4 | radish ×2 + carrot | 9 | 12 | Three sprouts on one channel — the channel must feed all three, or the par does not fit |
| 5 | Radish & Gourd | 7×4 | radish ×2 + pumpkin | 10 | 13 | Two radishes and a pumpkin — the carrot seed is the decoy greedy plants first |
| 6 | Second Sowing | 8×4 | radish + carrot ×2 | 11 | 14 | A radish and two carrots; the pumpkin seed is the decoy |
| 7 | The Carrot Patch | 7×5 | radish + pumpkin ×2 | 12 | 15 | A tall 7×5 bed — a radish first, then two pumpkins; the carrot seed is the decoy |
| 8 | Three Carrots | 8×4 | carrot + pumpkin ×2 | 13 | 16 | A carrot and two pumpkins; the radish seed is the decoy greedy plants first |
| 9 | Gourd Terrace | 8×5 | radish + pumpkin ×2 + radish | 14 | 17 | Four orders now — a channel run down the left edge, and the frost comes to this terrace (frost 16) |
| 10 | Market Rush | 7×5 | carrot + pumpkin ×2 + radish | 15 | 18 | Four orders — the radish is no longer a decoy, it is the last order; the scorch comes here (scorch 9, frost 17) |
| 11 | The Full Basket | 8×4 | radish ×2 + pumpkin ×2 + radish | 16 | 19 | Five orders — the lower channel is gone, so one channel feeds three plots and the rest is hand-watered; frost 18, scorch 7 |
| 12 | The Grand Terrace | 8×5 | radish + pumpkin ×2 + radish + pumpkin | 18 | 21 | Five orders — the whole terrace in one morning; frost 20, scorch 16; the carrot seed is a decoy |

Par is solver-certified (exact A* over plots + seeds + orders, admissible heuristic, deadline + budget prunes) and strictly increasing (4 < 7 < 8 < 9 < 10 < 11 < 12 < 13 < 14 < 15 < 16 < 18). Budgets sit at par+3, tuned so a random-act bot cannot flail into wins (0/100 per plot in the harness — see DEVLOG). Channel watering compressed the pars from the M2 serial ladder; late plots have exact (slack-0) binding deadlines, so ordering is the skill there.

## Design rules

- **One verb: tend the terrace.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No oracle:** no suggested plot, no preview of uncommitted moves, no next-step hint. The HUD shows state only (turns, market board, seed stocks, cursor readout). Feedback shows where things *are* (plot states, growth stages, water drops, seed stocks), never where they should go.
- **Every denied act names its reason** (rock / channel / tree / off / occupied / seeds / empty / unripe / ripe / no-order) — never silence.
- Budgets sit at solver par + 3, so flailing spends the turns before luck can harvest every order (random-act bot: 0/100 per plot; greedy biggest-first: loses everywhere; no-input wait: loses everywhere).
- **Depth systems LIVE (M4):** water flow + shade + scorch + frost are wired into the sim, the HUD and the garden — channel watering (`channelFlow`), shade (`shadeAt`, two watered turns per stage, scorch-proof), scorch (`scorchAt`, one stage lost on its turn), frost (`frostKill`, the run is lost at the frost turn unless every order is already in — win beats frost beats late beats budget). The one-strategy bots prove the systems bind: plant-only / water-only / harvest-only lose everywhere; deadline-blind, water-wasteful and channel-blind all lose L9–L12; the greedy bot loses everywhere.

## Tech

- Vanilla Canvas 2D, no build step, static files on GitHub Pages. No dependencies at runtime; `playwright-core` is a devDependency for the headless checks (Firefox by default — headless Chromium throttles rAF in this VM).
- Sim in `physics.js` (pure, deterministic, no DOM/Canvas/`Math.random`); presentation + input in `game.js`; screens in `index.html`; the gardener's-almanac UI kit (seed packets, hand-lettered market board, terracotta tally) in `style.css`.
- Tests: `npm test` runs the smoke suite (sim rules, denials, solver pars, depth-seed helpers, score/rank) and the bot harness (decision bot clears all 12 at par; random/greedy/no-input fail everywhere). `npm run render-check` loads the game in headless Firefox and asserts the menu, live demo, real-click acts, named denials, autopilot clears, deep links and a11y toggles with zero console errors. `npm run screenshots` captures the size sweep. `npm run tail-check` covers deep links + a11y + portrait in isolation.
- Deep links (playtest path, not in the player-facing UI): `?plot=N` jumps straight into plot N, `?unlock=1` unlocks all 12 plots.
