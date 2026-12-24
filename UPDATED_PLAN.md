# Rail Ops Sim — Status and Next Steps

> **Last checked against the code: 2026-12-24**, after all four parity phases (A to D).
>
> This file says what is built, what is not, and what comes next. [PLAN.md](PLAN.md) keeps the architecture decisions and the detailed task list for each milestone. Where a checkbox there disagrees with this file, this file is newer.
>
> **[PARITY_PLAN.md](PARITY_PLAN.md) has the PRs that reached parity with RailOS, and what still differs.** [PARTIAL_MILESTONES_PLAN.md](PARTIAL_MILESTONES_PLAN.md) is finished. It says why some of what was sketched for earlier milestones is dropped.
>
> It replaces the June 2026 version, which covered only the railway builder and deferred the simulation. The simulation has since been built.

The target is feature parity with the released RailOS (v2.23.4), single-player first. § numbers below refer to [docs/railos/OPERATE-MODE.md](docs/railos/OPERATE-MODE.md), a write-up of RailOS's operate mode.

---

## 1. At a glance

| Area | State |
|---|---|
| Railway builder | Usable end to end, with area editing, heatmaps, pictures and map images |
| Timetable editor | All 21 action kinds, live validation, undo, tools for copying, retiming and expanding services, printed exports and conflict analysis |
| Operate mode | Timetabled running with routes, signals, crossings, calling-on, splits, joins, shuttles, warnings, reminders, attention lights, score, log export, clock jump, random delays, failures and speed restrictions |
| Files | JSON/YAML save and load, RailOS import, one autosave and any number of named saves. RailOS `.ttb` export, but no `.rly` |
| Multiplayer | Transport interface only |

### Milestones

Numbers are PLAN.md's. M2–M19 were sketched for a vertex/edge graph; what was built uses the grid model (section 5), so "done" means the deliverable exists, not that every sketched file does.

| # | Milestone | Status | What is missing or different |
|---|---|---|---|
| 1 | PixiJS on screen | ✅ Done | |
| 2 | Track data model | ✅ Done | Grid of cells, not a graph. The engine derives its graph on entry (`sim/graph.ts`) |
| 3 | Track rendering | ✅ Done | |
| 4 | Track building tools | ✅ Done | |
| 5 | Selection and properties | ✅ Done | One element at a time, or an area (M30) |
| 6 | Save and load | ✅ Done | Files, one autosave and named saves |
| 7 | Transport and worker | ✅ Done | |
| 8 | Simulation loop | ✅ Done | |
| 9 | Train physics | ✅ Done | Acceleration is capped at 1 m/s², which RailOS does not do |
| 10 | Trains on the map | ✅ Done | |
| 11 | Train control | ✅ Done | Context menu and tooltip instead of a HUD |
| 12 | Occupancy | ✅ Done | Per rail in each cell, not per block |
| 13–14 | Signal placement and rendering | ✅ Done | |
| 15 | Signal aspects | ✅ Done | |
| 16 | Trains respond to signals | ✅ Done | |
| 17–18 | Interlocking and pathfinding | ✅ Done | |
| 19 | Route UI | ✅ Done | Set and cancelled on the map; there is no list of set routes |
| 20 | Timetable editor | ✅ Done | |
| 21 | Basic dispatch | ✅ Done | |
| 22 | Stops and dwell | ✅ Done | |
| 23 | Splits, joins, shuttles, repeats | ✅ Done | |
| 24 | Train graph | ❌ Not started | Not in RailOS |
| 25 | Failures | ✅ Done | As RailOS does it. The player cannot cause one |
| 26 | Temporary speed restrictions | ✅ Done | As RailOS does it. The player cannot place one |
| 27 | Unrouted operation | ✅ Done | As RailOS does it: under signaller control, a train that passes a red runs on without a route |
| 28 | Direction management | ✅ Done | Unrestricted routes run against the preferred direction. Setting by area moved to M30 |
| 29 | Undo/redo | ✅ Done | Railway and timetable, 100 steps each |
| 30 | Copy/paste and area operations | ✅ Done | |
| 31 | Labels and text | ✅ Done | |
| 32 | Recording and replay | ❌ Not started | Not in RailOS. The groundwork exists: a deterministic engine and snapshots |
| 33 | Performance | ✅ Done | See [PERFORMANCE_PLAN.md](PERFORMANCE_PLAN.md), including why off-screen hiding and low-zoom detail were left out |
| 34 | Production polish | ✅ Done | |

---

## 2. Done

### Railway builder
- [x] All 11 track kinds, plus platforms, concourses, parapets, named locations and level crossings
- [x] Placement with a ghost preview; right-click to delete
- [x] 2-, 3- and 4-aspect and shunt signals
- [x] Linking portals, with highlights
- [x] Setting speed and length over a section, with a colour overlay and a unit converter (km/h ↔ mph, metres ↔ imperial)
- [x] Preferred directions: set, erase, arrows
- [x] Naming elements; styled, draggable free text
- [x] Clicking an element with Select to see it and edit its name, speed and length, and a signal's aspects. Delete removes it
- [x] Undo/redo
- [x] Completeness checks: open ends, unpaired portals, unnamed or undirected track, broken directions
- [x] Pan, zoom, grid, theme, track info on hover
- [x] Selecting an area to delete, cut, copy, paste, mirror, flip or rotate, also between tabs (D1 to D3)
- [x] Filling an area, and setting its speed, length and directions (D4)
- [x] Fit to view, and a home view saved with the railway (D5)
- [x] Speed and length heatmaps, with red at either end (D6)
- [x] Saving the map as an image (D7)
- [x] Pictures behind the track (D8)
- [x] Right-hand signals, and long service references on the map (D9)

### Timetable editor
- [x] All 21 RailOS action kinds, service repeats and shuttles
- [x] Picking cells from the map
- [x] Live validation, with stepping from problem to problem
- [x] Cutting, copying, pasting and moving services, shifting their times, and viewing them by reference or time (C1 to C3)
- [x] Reversing a service for its return working, and expanding repeats into separate services (C4)
- [x] Comments (C5)
- [x] Exporting a text list and a spreadsheet (C6)
- [x] Analysis of platforms, trains close together and directions (C7, C8)
- [x] JSON and YAML files

### Operate mode
- [x] Clock from ×1/16 to ×16, run and pause, in a Web Worker, with jumping the clock forward while paused or before the start (A8)
- [x] Automatic, preferred and unrestricted routes, through intermediate signals and via chosen points
- [x] Setting every automatic route at once
- [x] Cutting a route with Cancel armed: all of it from its start, or from or up to a signal, as RailOS does it (§5.7). A route with a train on it can be cancelled ahead of the train
- [x] Points locked by routes, or thrown by hand when free. Both ends of a crossover move together (§5.11)
- [x] Approach locking: cancelling in front of a moving train stops the clock and asks to lock the route for two minutes. Locked track shows on the map, and each lock counts as a SPAD risk (§5.8)
- [x] Routes kept apart where two diagonals cross between cells, and trains that meet there crash
- [x] Signal aspects worked out from routes, trains and crossings. A clear ground signal gives no step up to the signal behind (§5.5)
- [x] Automatic signals that clear in stages behind a train that leaves at an exit
- [x] Automatic level crossings
- [x] Manual level crossings: left-click to lower or raise one, which then rises only when clicked, with a log warning and a flashing icon while one is left down
- [x] Calling-on. The whole path to the platform is locked since `f241d44`
- [x] Entry, stops, passes, dwell, turnarounds, splits with their own shares of mass and power, joins, shuttles, exits
- [x] SPADs, train collisions and level crossing collisions
- [x] Signaller control: take and restore, move, stop, step, reverse, pass a red, join, skip actions, start the follow-on early, remove
- [x] A free-text note on a train, and reminders tied to a particular timetable action (A4)
- [x] Timetable `W` warnings in the editor and engine (A2), on-screen warning lines with sound (A3), and attention lights for trains and crossings (A5) (§12)
- [x] Train list, train and exit tooltips, performance log with file export (A7), and summary with overall score and rating (A6) (§10.4)
- [x] Random delays, from a seeded source that a saved session resumes exactly (B1) (§9.1)
- [x] Train failures, repair and rescue (B2) (§9.2), and points and signal failures (B3, B4) (§9.3)
- [x] Temporary speed restrictions (B5) (§9.4)
- [x] Actions Due panel: the trains that will next need the signaller, soonest first (§11)

### Files, app and quality
- [x] RailOS `.rly` and `.ttb` import, fuzz-tested ([RAILOS_FUZZING_PLAN.md](RAILOS_FUZZING_PLAN.md)). Label colours and styles, the track on top at a flyover, split shares, the home view, pictures and timetable comments are kept
- [x] RailOS `.ttb` export, for railways that came from RailOS, with a warning for anything the file cannot hold
- [x] One autosave covering the railway, timetable and a session part way through, with Resume on the welcome screen
- [x] Named saves in the browser: save as, open, rename and delete, from every mode and the welcome screen (§14)
- [x] Llandudno Junction as a ready-made railway, with eight timetables
- [x] Error boundaries, loading and empty states, shortcut reference
- [x] A step-by-step tutorial on a small ready-made railway, from the welcome screen
- [x] Side panels open over the map below 1024px, with a button to hide them
- [x] Property tests for determinism and interlocking safety
- [x] Security headers and a nonce-based content security policy (`ce5e7ec`)

---

## 3. Not done

Codes such as A2 are PRs in [PARITY_PLAN.md](PARITY_PLAN.md).

### Needed for parity

Every planned feature is in. What is left:

- [ ] Playing the same railway and timetable for two hours in RailOS and here, and fixing or writing down each difference
- [ ] Playing two timetable hours with disruptions at major, on a busy railway

Follow-ups. PARITY_PLAN.md says why:

- [ ] Accelerating as RailOS does, without a cap (E1)
- [ ] Clicking a problem in the status bar to go to it (E2)
- [ ] Reporting a service that joins another with no stop first (E4)

### Beyond the released RailOS
- [ ] Train graph (M24)
- [ ] Recording and replay (M32)
- [ ] A restart button. It only appears after the simulation fails; otherwise you leave Operate and come back, which starts over
- [ ] `.rly` export (E3), left out for now
- [ ] Keeping a session when switching modes. Leaving Operate discards it, after a confirmation
- [ ] Multiplayer: a server host and a WebSocket transport behind the existing `SimTransport`. RailOS merged its own into its development branch in July 2026, with a separate map for each player

---

## 4. Suggested order

1. **E1**, so that a side-by-side session doesn't only find the difference we know about.
2. **The two long sessions**, side by side and at major.
3. **E4**, then **E2**, which is proposed but not agreed.

PARITY_PLAN.md has the detail.

---

## 5. How it fits together

- **Grid, not graph.** Track sits on integer cells and joins by link masks to its eight neighbours (+Y is up). PLAN.md's early milestones assumed a vertex/edge graph; that was not built.
- **Three modes over one document.** Railway and Timetable edit; Operate runs a copy in a worker. Operate needs a complete railway and a timetable with no errors.
- **The engine is plain TypeScript** in `packages/shared/src/sim`, with no DOM, React or Pixi. It takes commands and publishes views through `SimTransport`.
- **Signals are recomputed every step** from routes, trains and crossings, rather than updated piece by piece as RailOS does.
- **Outside data is parsed with Zod** where it enters.

## 6. Keeping this current

When a feature lands, move it from section 3 to section 2, update its status in PARITY_PLAN.md, and update the milestone's row and the date at the top. Checks to run: `pnpm test`, `pnpm typecheck`, `pnpm check` and `pnpm guardrails`.
