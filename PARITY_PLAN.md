# RailOS Parity Plan

Goal: everything a player or railway author can do in the released RailOS, **v2.23.4**, can be done here.

**Agreed 2026-12-23.** Checked against our code at `0c30bbc`, the RailOS source, and its v2.23.3 manual. § numbers refer to [docs/railos/OPERATE-MODE.md](docs/railos/OPERATE-MODE.md). "Manual" numbers refer to the RailOS manual.

[PARTIAL_MILESTONES_PLAN.md](PARTIAL_MILESTONES_PLAN.md) is finished. This takes over its two open items, 10c and 10d, and covers M25, M26 and M30.

## What it covers

**Every PR in the table below had merged by 2026-12-24.** What is left is the side-by-side session under [Done when](#done-when), and the follow-ups under [What still differs](#what-still-differs).

Routes, signals, crossings, calling-on, timetabled running and signaller control already matched, apart from small differences listed in the older plan. Four areas were left:

| Phase | Gap | PRs |
|---|---|---|
| A | **Feedback while operating.** Warnings, reminders, score, clock | 8 |
| B | **Disruptions.** Delays, failures, speed restrictions | 8 |
| C | **Timetable tools.** Copy, shift, sort, expand, print, analyse | 11 |
| D | **Building tools.** Area editing, home view, heatmaps, pictures | 18 |

**Playing a session matches RailOS after A and B.** C and D are for people making railways and timetables. They don't depend on A or B, so they can go alongside.

## Status

Size is an estimate of production code, without tests. **S** is under 100 lines, **M** is 100 to 250.

| PR | What | Size | Depends on | Status |
|---|---|---|---|---|
| A1 | Keep the RailOS notes in this repo (docs only) | S | – | Merged |
| A2 | `W` warnings: tick them in the editor, log them in the engine | S | – | Merged |
| A3 | Warnings on the screen, with sound | M | A2 | Merged |
| A4 | Reminders on a chosen action | S | A3 | Merged |
| A5 | Lights for trains that need attention | S | – | Merged |
| A6 | Overall score and rating | M | – | Merged |
| A7 | Save the performance log to a file | S | A6 | Merged |
| A8 | Slower clock speeds, and jumping the clock forward | S | – | Merged |
| B1a | Seeded random numbers, and messages that stop the clock | M | A3, A6 | Merged |
| B1b | Random delays | M | B1a | Merged |
| B2a | Train failures and repair | M | A5, B1a | Merged |
| B2b | Rescue, and failures in the score | S | B1b, B2a | Merged |
| B3a | Points failures in the engine | M | B1a | Merged |
| B3b | Points failures on the map, and the failure setting | M | B3a | Merged |
| B4 | Signal failures | M | B3b | Merged |
| B5 | Temporary speed restrictions | S | B3b | Merged |
| C1 | Cut, copy, paste and move services | M | – | Merged |
| C2 | Shift a service's times | S | – | Merged |
| C3 | Sort the list by reference or by time | S | C1 | Merged |
| C4a | Reverse a service | M | C1 | Merged |
| C4b | Expand repeats | M | C1, C5 | Merged |
| C5 | Keep timetable comments | M | C1 | Merged |
| C6a | Export a text list in time order | M | – | Merged |
| C6b | Export a spreadsheet, one column for each train | S | C6a | Merged |
| C7a | Analysis: more trains than platforms | M | C6a | Merged |
| C7b | Analysis: arrivals and departures close together | M | C6b, C7a | Merged |
| C8 | Analysis: directions | M | C7a | Merged |
| D0 | Fix four split points that join the wrong rails | S | – | Merged |
| D1 | Select an area, and delete it | M | – | Merged |
| D2a | Copy and place an area in `shared`, with nothing on screen yet | M | D1 | Merged |
| D2b | Cut, copy and paste on the map | M | D2a | Merged |
| D2c | Paste into a railway in another tab | S | D2b | Merged |
| D3a | The table of which piece becomes which | M | D0 | Merged |
| D3b | Mirror, flip and rotate an area | M | D2b, D3a | Merged |
| D4a | Fill an area | S | D1 | Merged |
| D4b | Set an area's speed, length and directions | M | D1 | Merged |
| D5a | Fit to view frames the railway | S | – | Merged |
| D5b | Home view | M | D5a | Merged |
| D6 | Speed and length heatmaps | M | – | Merged |
| D7 | Save the map as an image | M | D5a | Merged |
| D8a | Pictures in the railway file and on the map | M | – | Merged |
| D8b | Place, move and remove pictures | M | D8a | Merged |
| D8c | Import pictures from RailOS, and move them with an area | S | D8b, D3b | Merged |
| D9a | Right-hand signals | S | – | Merged |
| D9b | Long service references | S | – | Merged |

---

## Phase A: Feedback while operating

### A1: Keep the RailOS notes in this repo

Our plans cited `ts-port/OPERATE-MODE.md` in the `railway-dot-exe` checkout, where it survived only in a checkpoint commit. It and `TIMETABLE-FORMAT.md` are now in [docs/railos](docs/railos/README.md).

### A2: `W` warnings (manual 5.5)

`warning` is in our timetable type, and is imported and exported. Nothing reads it, and the editor has no way to set it.

- A tick box on each action in the editor. RailOS doesn't allow it on `Fjo`, so neither do we.
- When the action happens, its log line starts `WARNING:` and has the level `warning`. A stop warns on arrival only.
- Each repeat warns again.

**Look at:** RailOS changes the normal line. It doesn't add a second one.

### A3: Warnings on the screen, with sound (§10.1, §12)

- The newest ten warnings show over the map, newest first and in red. Right-click removes one.
- Three short beeps for each, with a sound switch in the settings menu.
- What counts is what RailOS sends there: `W` actions, blocked entries, trains that cannot split or are waiting to join, locked routes, and everything in phase B.

**Look at:** the sound is made on the page, not in the worker. Browsers block sound until the player has clicked something, and pressing Run is enough.

### A4: Reminders on a chosen action (manual 6.14)

Our reminder is a note on the train. RailOS ties one to a later action, and raises it like a warning when the train gets there.

- Pick a later action from the train menu. A `REMINDER:` line and a warning follow when it happens.
- A reminder belongs to that train, not to later repeats. It is refused where the action already has a `W`.
- Our free-text note stays as it is.

### A5: Lights for trains that need attention (§12)

One icon each for crash, derailment, SPAD, failed train, waiting to be called on, stopped at a signal and stopped at buffers. Each shows while any train is in that state, and a switch stops the flashing. The icon for a hand-lowered crossing becomes one of these.

The failed-train icon stays unused until B2.

### A6: Overall score and rating (§10.4)

Was PR 10c. The formula from `SendPerformanceSummary` in `TrainUnit.cpp`:

- A crash scores 0. A SPAD or derailment scores 5. Otherwise:
- `score = 100 × exp(−0.1732 × late ÷ events) × exp(−17.33 × faults ÷ events)`
- `late` is the minutes late at arrivals, departures and exits, plus 15 for each other missed event, skipped event, unexpected exit and excess minute of crossing time.
- `faults` is missed stops, SPAD risks and incorrect exits.
- `events` is arrivals, departures and exits. Passes don't count.
- Ratings run from "Perfect!" at 100 to "Excellent" at 95, and down from there.

Three numbers it needs are missing today:

- Trains that are late but have not arrived, both running and not yet started. Without these, stopping a bad session early scores well.
- Skipped events. `skipActions` logs a skip but doesn't count it.
- The greatest lateness, for the summary.

### A7: Save the performance log to a file (manual 6.7)

A text file with the whole log, then the summary, score and rating.

**Look at:** the page and the snapshot keep only the last 2,000 lines, so a long session's file would lose its start. Keep the full log for the file, or say in the file that it is cut short.

### A8: Clock (manual 6.9)

- Add ×⅛ and ×1/16 to `SPEEDS`.
- Jump forward 1, 10 or 60 minutes while paused. Only the clock moves. Trains stay where they are and run late, as in RailOS.

**Look at:** everything stored as a time, such as locks, crossings, departures and pending routes. A jump must let each one finish as normal.

---

## Phase B: Disruptions

**The rules, design and tests are in [DISRUPTIONS_PLAN.md](DISRUPTIONS_PLAN.md).** In short:

- Everything is off by default. Delays and failures are separate settings, each none, minor, moderate or major, and both can change while running. The train failure rate is set before the clock starts.
- Each failure, and each repair of points, signals or track, stops the clock with a message, as RailOS does.
- **B1:** a random source that a saved session resumes exactly, then random delays at stations.
- **B2:** trains that lose power and coast, to be repaired or rescued by another train.
- **B3:** points that stick as they lie, with a 10 km/h limit. This adds what B4 and B5 share.
- **B4:** signals that stay red.
- **B5:** 10 km/h limits that appear on plain track.

This closes M25 and M26 as RailOS does them. The parts of those milestones that go further are dropped.

---

## Phase C: Timetable tools

The detail is in [TIMETABLE_TOOLS_PLAN.md](TIMETABLE_TOOLS_PLAN.md). In short:

- **C1 to C3:** cut, copy, paste and move services, shift their times, and sort the list without changing the stored order.
- **C4a and C4b:** reverse a service for its return working, and turn repeats into separate services.
- **C5:** keep comments, which removes one of the three import warnings.
- **C6a and C6b:** a text list in time order, and a spreadsheet with a column for each train.
- **C7a to C8:** find too many trains for the platforms, trains close together, and trains facing the wrong way. The results are listed beside the timetable and can be saved.

---

## Phase D: Building tools

The detail is in [BUILDING_TOOLS_PLAN.md](BUILDING_TOOLS_PLAN.md). In short:

- **D0:** fix four split points that join the wrong rails today. The RailOS import also leaves them out.
- **D1 to D2c:** select an area, delete it, and cut, copy and paste it, also between tabs. Station names come with a cut but not with a copy.
- **D3a and D3b:** mirror, flip and rotate. The table of which piece becomes which agrees with RailOS's own.
- **D4a and D4b:** fill an area, and set its speed, length and directions.
- **D5a and D5b:** make fit to view frame the railway, and save a home view with it. This removes the second import warning.
- **D6 and D7:** speed and length heatmaps on RailOS's fixed scale, and the map as a PNG.
- **D8a to D8c:** pictures behind the track, kept in our file. This removes the last import warning.
- **D9a and D9b:** signals on the right of the track, and long service references above trains. Both are display settings.

---

## Order

Keep at most three open at once.

1. **A1**, then **A2 → A3 → A4**. Warnings are how the player hears about everything in B. A5, A6 and A8 are independent and fill the gaps.
2. **B1a → B1b → B2a → B2b → B3a → B3b**, then **B4** and **B5**. This is the biggest gap in how the game plays.
3. **C1, C2, C3**. They save authors the most time.
4. **D0** and **D5a**, which fix faults, then **D1 → D2a → D2b → D3a → D3b**, then D4a and D4b.
5. **The rest:** A7, C4a to C8 (in the order its plan gives), and the rest of D.

Update the tutorials when a PR changes something they teach. A3, A5 and D1 might.

## What still differs

Reviewed 2026-12-24 against both codebases. E1, E2 and E4 were agreed the same day. E3, `.rly` export, is left out for now.

### Worth changing

| | What | RailOS | Here | Proposal | Size |
|---|---|---|---|---|---|
| E1 | Acceleration | Constant power, no cap | Was capped at 1 m/s² | **Done.** The cap is gone | S |
| E2 | Problems with the track | Marks each one on the map | Counted them, and gave the grid position of the first | **Done.** Click the status bar to go to a problem, then the next | S |
| E4 | A service that joins another with no stop first | Its timetable check refuses it | Was accepted, and the join might never happen | **Done.** An error in the validator | S |

- **E1:** the cap cost about 2.5 s for each start at Llandudno and 3.6 s at Lea Valley, worked out from the power and mass in their timetables, for reaching 80 km/h. A Lea Valley train with many stops lost up to a minute. Those timetables were written for RailOS, so its trains keep them and ours might not. The speed is now worked out from energy, `v² + 2Pt ÷ m`, because power divided by a speed near zero would make a train jump.
- **E2:** the status bar goes through the problems in the order it counts them, with each cell once, and zooms in when the map is zoomed out. After a problem is fixed, the next click goes to the first one left. We still don't mark them all on the map at once, as RailOS does.
- **E4:** the train must stop at a named place first, or start at rest at one. In a test before this, such a train stood where it started and waited to join for good. A moving one can run into the other, as [PARTIAL_MILESTONES_PLAN.md](PARTIAL_MILESTONES_PLAN.md) says under PR 10b.

### Right as it is

- **No `.rly` export (E3):** only worth the work if people want to share railways with RailOS players. Until then an exported `.ttb` only fits a railway that came from RailOS.
- **Opening `.ssn` files, the config file and `session.ini`:** see "Not in this plan".
- **Safer than RailOS:** a route down to one cell stays on a level crossing, and a service waits for a train on the diagonal across its first cell. Neither makes a session harder.
- **Unique service references:** the importer adds a prefix, and the headcode doesn't change.
- **Trains under 10 kW:** RailOS raises them to 10 kW. No train in the two real railways is that weak.
- **Disruptions and building tools:** the tables in [DISRUPTIONS_PLAN.md](DISRUPTIONS_PLAN.md) and [BUILDING_TOOLS_PLAN.md](BUILDING_TOOLS_PLAN.md) mostly avoid RailOS faults or make use of undo.

---

## Done when

- Every row in the status table is merged, or moved to "Not in this plan" with a reason.
- Importing a real RailOS railway and timetable gives no warning about something we have nowhere to keep.
- The same railway and timetable has been played for two timetable hours in both, with disruptions off, and any difference is fixed or written down. We have never compared the two side by side.

## Rules for every PR

The rules in [PARTIAL_MILESTONES_PLAN.md](PARTIAL_MILESTONES_PLAN.md) still apply. The two that matter most here:

- **Saved sessions keep working.** Every new field in `SimState` gets a default in `snapshot.ts`. Nearly all of A and B add one.
- **The interlocking stays safe with failures on.** From B3 on, the property tests run with failures switched on too.

## Decided

**2026-12-23: match RailOS, and add nothing it doesn't have.** So:

- A failure stops the clock, with no setting to turn that off.
- The player cannot cause a failure or place a speed restriction.
- Partial power, track circuit faults and dark signals, sketched in M25, are dropped.
- `.rly` export waits until after parity. Left out for now on 2026-12-24.

## Not in this plan

**In RailOS, but not needed:**

- Opening RailOS session files (`.ssn`). We have our own saves, and the format changes with each version.
- The config file, folders and other Windows features. `session.ini`, the status feed for companion tools, only makes sense on a desktop.

**In RailOS's development branch, but not released:** each of these needs its own plan.

- Multiplayer, merged in July 2026. Each player runs a separate map, and trains pass between them. Our design is one shared engine for each room. Choose between them before starting.
- Mods, in Lua.
- Movable train labels, and trains coloured by lateness. The second would be a cheap extra.

**Ours, beyond RailOS:** the train graph (M24), recording and replay (M32), a restart button, keeping a session when switching modes, and going to a problem from the status bar.
