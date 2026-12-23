# RailOS Parity Plan

Goal: everything a player or railway author can do in the released RailOS, **v2.23.4**, can be done here.

**Agreed 2026-12-23.** Checked against our code at `0c30bbc`, the RailOS source, and its v2.23.3 manual. § numbers refer to [docs/railos/OPERATE-MODE.md](docs/railos/OPERATE-MODE.md). "Manual" numbers refer to the RailOS manual.

[PARTIAL_MILESTONES_PLAN.md](PARTIAL_MILESTONES_PLAN.md) is finished. This takes over its two open items, 10c and 10d, and covers M25, M26 and M30.

## What is left

Routes, signals, crossings, calling-on, timetabled running and signaller control already match, apart from small differences listed in the older plan. Four areas are left:

| Phase | Gap | PRs |
|---|---|---|
| A | **Feedback while operating.** Warnings, reminders, score, clock | 8 |
| B | **Disruptions.** Delays, failures, speed restrictions | 5 |
| C | **Timetable tools.** Copy, shift, sort, expand, print, analyse | 8 |
| D | **Building tools.** Area editing, home view, heatmaps, pictures | 9 |

**Playing a session matches RailOS after A and B.** C and D are for people making railways and timetables. They don't depend on A or B, so they can go alongside.

## Status

Size is an estimate of production code, without tests. **S** is under 100 lines, **M** is 100 to 250.

| PR | What | Size | Depends on | Status |
|---|---|---|---|---|
| A1 | Keep the RailOS notes in this repo (docs only) | S | – | In review |
| A2 | `W` warnings: tick them in the editor, log them in the engine | S | – | In review |
| A3 | Warnings on the screen, with sound | M | A2 | In review |
| A4 | Reminders on a chosen action | S | A3 | In review |
| A5 | Lights for trains that need attention | S | – | In review |
| A6 | Overall score and rating | M | – | In review |
| A7 | Save the performance log to a file | S | A6 | In review |
| A8 | Slower clock speeds, and jumping the clock forward | S | – | In review |
| B1 | Seeded random numbers, and random delays | M | A3, A6 | Proposed |
| B2 | Train failures, repair and rescue | M | A5, B1 | Proposed |
| B3 | Points failures | M | B1 | Proposed |
| B4 | Signal failures | M | B3 | Proposed |
| B5 | Temporary speed restrictions | M | B3 | Proposed |
| C1 | Copy, paste, duplicate and reorder services | M | – | Proposed |
| C2 | Shift a service's times | S | – | Proposed |
| C3 | View services by headcode or by time | S | – | Proposed |
| C4 | Reverse a service, and expand its repeats | M | C1 | Proposed |
| C5 | Keep timetable comments | M | C1 | Proposed |
| C6 | Export a readable timetable | M | – | Proposed |
| C7 | Conflict analysis: arrivals, departures and platforms | M | – | Proposed |
| C8 | Conflict analysis: directions | M | C7 | Proposed |
| D1 | Select an area, and delete it | M | – | Proposed |
| D2 | Cut, copy and paste an area | M | D1 | Proposed |
| D3 | Mirror, flip and rotate an area | M | D2 | Proposed |
| D4 | Fill an area, and set its speed, length and directions | M | D1 | Proposed |
| D5 | Home view | M | – | Proposed |
| D6 | Speed and length heatmaps | S | – | Proposed |
| D7 | Save the map as an image | S | D5 | Proposed |
| D8 | Pictures on the map | M | D2, D5 | Proposed |
| D9 | Right-hand signals, and long service references | S | – | Proposed |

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

Everything here is off by default, and is chosen as none, minor, moderate or major. **Delays and failures are separate settings.** Both can be changed while running. The train failure rate is set before the clock starts.

Each failure adds a warning and a log line, and stops the clock with a message, as RailOS does.

### B1: Seeded random numbers, and random delays (§9.1)

The engine has no random source. It needs one that a saved session resumes exactly.

- A small generator whose state is a field in `SimState`. The host passes in the seed, so the engine stays free of `Math.random`.
- One function that every chance goes through.
- Delays, drawn as a train's departure time is worked out: `factor × ln(cutoff ÷ r)` minutes, with `r` from 0 to 9,999.

| | Cutoff | Factor |
|---|---|---|
| Minor | 2,000 | 1.5 |
| Moderate | 3,000 | 3 |
| Major | 3,500 | 6 |

- Under a minute is dropped, and no new delay comes within five minutes of the last.
- Actions Due shows `+` after the headcode. The score takes the lost minutes off the lateness.

**Tests:** the determinism property covers all of B: same seed and same commands, same session, including across a save. With everything off, no numbers are drawn and today's sessions play out unchanged.

### B2: Train failures, repair and rescue (§9.2, manual 6.11)

- The mean number of hours between failures for each train, from 0 (never) to 9,999.
- A failed train loses power and coasts. It still obeys signals and brakes. The coasting is already built.
- Not for trains that have no power, are at an exit, are finished or wrecked, or are stopped under signaller control.
- **Repair** in the train menu, once it has stopped and is under signaller control.
- **Rescue** by joining it with another train. The joint train has the rescuer's power. A failed train cannot finish by joining another on its timetable.

**Look at:** the original power has to be kept, as `powerW` is what gets lost.

### B3: Points failures (§9.3, manual 6.13)

- A chance of 1 in 1,000, 400 or 200 each time points move, by hand or for a route.
- Failed points stay as they lie, with a 10 km/h limit. If they fail while a route is being set, the route is refused. Later routes may use them as they lie, and otherwise look for another way.
- Repaired after 10 to 180 minutes. The expected time shows when hovering over them.
- Marked on the map with a square.

This PR adds what B4 and B5 share: the list of failed elements, their repair times, the square and the message.

**Look at:** both ends of a crossover move together. In RailOS each end has its own chance of failing, and if either does, neither moves.

### B4: Signal failures (§9.3)

- A chance of 1 in 2,000, 1,000 or 500, when a route is set from the signal or a timetabled train passes it.
- A failed signal stays red. Routes can still be set through it, but only a train under signaller control can pass it.
- The artwork is already in the repo (`signal<Dir>Failed.svg` and `shunt<Dir>Failed.svg`).

**Look at:** we work out every signal again on each step, where RailOS changes them one at a time. Draw the chance at those two events, never inside `computeAspects`. The signal behind must also treat it as red.

### B5: Temporary speed restrictions (§9.4)

- Appear at random on plain track, about once in 200, 100 or 50 days for each element. On a railway with 1,000 of them, that is one about every 5 hours at minor and every 1.2 hours at major.
- A 10 km/h limit until lifted, after 10 to 180 minutes.
- `speedLimit` in `trains.ts` takes the lower of the two limits. The railway itself isn't changed. Failed points use the same rule, and Actions Due already reads it.

**Look at:** one can appear just in front of a fast train. It must slow as well as it can, not stop dead.

This closes M25 and M26 as RailOS does them. The parts of those milestones that go further are dropped.

---

## Phase C: Timetable tools

All of these go through `commit()` in `timetable-store.ts`, so each is one undo step.

### C1: Copy, paste, duplicate and reorder services

- Copy, cut and paste a whole service, and duplicate it in one click. A copy gets the next free reference.
- Move a service up or down the list. Order matters: when several trains are waiting to come on, they are tried in list order.

### C2: Shift a service's times

Add or take off a number of minutes from every time in the service, in one step. Nothing may go below 00:00.

### C3: View services by headcode or by time

A choice of view. The stored order doesn't change, unlike RailOS, where sorting and then editing can lose work. A separate action saves the sorted order for people who want it.

### C4: Reverse a service, and expand its repeats

- Reverse the order of a service's stops for its return working, for the author to retime.
- Turn a repeating service into separate ones, along with every service linked to it by a split, join or new service.

**Look at:** the links. Each expanded service needs its own reference, and its partners must point to the matching one.

### C5: Keep timetable comments

A comment is an entry in the list with no train. It is kept when importing and exporting `.ttb`, and in our own files. This removes one of the three import warnings.

**Look at:** the timetable format is `version: 1`. An optional field keeps old files loading.

### C6: Export a readable timetable (manual 5.10)

Two files: a CSV with a column for each train, and a text list in time order. The second is close to what a perfect session's log would say. Repeats are written out.

### C7 and C8: Conflict analysis (manual 5.12)

- **C7:** services that arrive or depart within a chosen number of minutes of each other at the same place, and places with more trains than platforms. Likely problems come first.
- **C8:** trains that start facing the wrong way, and changes of direction that are missing or look unnecessary, followed through splits, joins and new services.

RailOS writes a spreadsheet. We should list these beside the timetable, where clicking one opens the service, as validation problems do now.

---

## Phase D: Building tools

### D1: Select an area, and delete it

Drag a rectangle with the Select tool. Everything inside is outlined, and Delete removes it in one undo step. This is the base for D2 to D4.

### D2: Cut, copy and paste an area (manual 3.5)

- A paste follows the pointer until it is placed, and replaces what is under it. Say how much it will replace.
- Speeds, lengths, directions and labels come along. Location names come with a cut but not with a copy, as two places cannot share a name.
- Portals whose partner is outside the area come unpaired.

**Look at:** the timetable refers to cells. Moving an entry or exit breaks those references, so the validator must say so.

### D3: Mirror, flip and rotate an area

- Mirror, flip, and rotate by 90° and 180°. Track, signals, points, platforms and directions turn with it.
- Text stays horizontal.
- RailOS only rotates squares by 90°. With a floating paste we can turn any rectangle.

**Look at:** the table of which piece becomes which. **Tests:** mirroring twice, flipping twice and rotating four times each give back the original, for every kind of piece.

### D4: Fill an area, and set its speed, length and directions

- Fill the empty cells of an area with the chosen piece.
- Set speed and length for every track in it, or allow both directions.
- Put every track in the railway back to the default speed and length.

### D5: Home view

- Save the current view as home, with the railway. Home returns to it, and a railway opens there.
- With none saved, frame the whole railway. Today it always frames a fixed area around the origin.
- Import it from `.rly`, which removes the second import warning.

### D6: Speed and length heatmaps

Shade all track from lowest to highest, for speed or for length, with a key. A setting swaps the ends of the scale. Today's colours show only what differs from the default, and stay as they are.

### D7: Save the map as an image

A PNG of the whole railway: plain, with the grid, with preferred directions, or as it looks while operating.

**Look at:** a large railway is bigger than a browser allows in one image. Draw it in tiles or scale it down.

### D8: Pictures on the map

Place, move and remove an image behind the track. This removes the last import warning.

**Look at:** where the image goes. RailOS keeps only its file name, so sharing a railway loses the pictures. Keep the image in our file, with a size limit. A RailOS import can only name the missing pictures and ask for them. This may need two PRs.

### D9: Right-hand signals, and long service references

- Show signals to the right of the track. In RailOS this is a display choice that isn't stored with the railway, and it reuses the same artwork.
- Show the full reference above a train when it is longer than four characters. The train itself keeps showing the last four.

---

## Order

Keep at most three open at once.

1. **A1**, then **A2 → A3 → A4**. Warnings are how the player hears about everything in B. A5, A6 and A8 are independent and fill the gaps.
2. **B1**, then **B2** and **B3**, then **B4** and **B5**. This is the biggest gap in how the game plays.
3. **C1, C2, C3**. Small, and they save authors the most time.
4. **D1 → D2 → D3**, then D4.
5. **The rest:** A7, C4 to C8, D5 to D9, in any order. D5 is worth doing early, as it fixes a fault as well.

Update the tutorials when a PR changes something they teach. A3, A5 and D1 might.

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
- `.rly` export waits until after parity.

## Not in this plan

**In RailOS, but not needed:**

- Opening RailOS session files (`.ssn`). We have our own saves, and the format changes with each version.
- The config file, folders and other Windows features. `session.ini`, the status feed for companion tools, only makes sense on a desktop.

**In RailOS's development branch, but not released:** each of these needs its own plan.

- Multiplayer, merged in July 2026. Each player runs a separate map, and trains pass between them. Our design is one shared engine for each room. Choose between them before starting.
- Mods, in Lua.
- Movable train labels, and trains coloured by lateness. The second would be a cheap extra.

**Ours, beyond RailOS:** the train graph (M24), recording and replay (M32), a restart button, keeping a session when switching modes, and going to a problem from the status bar.
