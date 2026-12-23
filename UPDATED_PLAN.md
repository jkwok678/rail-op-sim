# Rail Ops Sim — Status and Next Steps

> **Last checked against the code: 2026-12-23**, at `0c30bbc`.
>
> This file says what is built, what is not, and what comes next. [PLAN.md](PLAN.md) keeps the architecture decisions and the detailed task list for each milestone. Where a checkbox there disagrees with this file, this file is newer.
>
> **[PARITY_PLAN.md](PARITY_PLAN.md) has the PRs that reach parity with RailOS.** [PARTIAL_MILESTONES_PLAN.md](PARTIAL_MILESTONES_PLAN.md) is finished. It says why some of what was sketched for earlier milestones is dropped.
>
> It replaces the June 2026 version, which covered only the railway builder and deferred the simulation. The simulation has since been built.

The target is feature parity with the released RailOS (v2.23.4), single-player first. § numbers below refer to [docs/railos/OPERATE-MODE.md](docs/railos/OPERATE-MODE.md), a write-up of RailOS's operate mode.

---

## 1. At a glance

| Area | State |
|---|---|
| Railway builder | Usable end to end. No area selection, copy/paste or transforms |
| Timetable editor | All 21 action kinds, live validation, undo. No bulk editing tools |
| Operate mode | Timetabled running with routes, signals, crossings, calling-on, splits, joins and shuttles. No disruptions, on-screen warnings or score |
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
| 5 | Selection and properties | ✅ Done | One element at a time. Selecting several belongs to M30 |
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
| 25 | Failures | ❌ Not started | PARITY_PLAN.md B1 to B4 |
| 26 | Temporary speed restrictions | ❌ Not started | PARITY_PLAN.md B5 |
| 27 | Unrouted operation | ✅ Done | As RailOS does it: under signaller control, a train that passes a red runs on without a route |
| 28 | Direction management | ✅ Done | Unrestricted routes run against the preferred direction. Setting by area moved to M30 |
| 29 | Undo/redo | ✅ Done | Railway and timetable, 100 steps each |
| 30 | Copy/paste and area operations | ❌ Not started | PARITY_PLAN.md D1 to D4 |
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

### Timetable editor
- [x] All 21 RailOS action kinds, service repeats and shuttles
- [x] Picking cells from the map
- [x] Live validation, with stepping from problem to problem
- [x] JSON and YAML files

### Operate mode
- [x] Clock from ×¼ to ×16, run and pause, in a Web Worker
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
- [x] A free-text reminder on a train
- [x] Train list, train and exit tooltips, performance log and summary
- [x] Actions Due panel: the trains that will next need the signaller, soonest first (§11)

### Files, app and quality
- [x] RailOS `.rly` and `.ttb` import, fuzz-tested ([RAILOS_FUZZING_PLAN.md](RAILOS_FUZZING_PLAN.md)). Label colours and styles, the track on top at a flyover and split shares are kept. The home view, pictures and timetable comments are left out with a warning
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

**Feedback while operating**
- [ ] Warnings from the timetable's `W` flag. It is imported and stored, but nothing reads it and the editor cannot set it (A2)
- [ ] On-screen warnings and sound (A3), and lights for trains that need attention (A5) (§12)
- [ ] Reminders tied to a particular timetable action (A4)
- [ ] Overall score and rating, counting skipped events and trains that are late but have not arrived (A6) (§10.4)
- [ ] Saving the performance log to a file (A7)
- [ ] ×⅛ and ×1/16 speeds, and jumping the clock forward (A8)

**Disruptions**
- [ ] A seeded random source held in the engine's state, and random delays (B1) (§9.1)
- [ ] Train failures, repair and rescue (B2) (§9.2)
- [ ] Points failures (B3) and signal failures (B4) (§9.3)
- [ ] Temporary speed restrictions (B5) (§9.4)

**Timetable editor**
- [ ] Copying, pasting, duplicating and reordering services (C1)
- [ ] Shifting a service's times (C2)
- [ ] Viewing services by headcode or time (C3)
- [ ] Reversing a service for its return working, and expanding repeats into separate services (C4)
- [ ] Keeping comments, which the RailOS import leaves out with a warning (C5)
- [ ] Exporting a readable timetable (C6)
- [ ] Conflict analysis (C7, C8)

**Railway builder**
- [ ] Area selection, cut, copy, paste, mirror, flip and rotate (D1 to D3)
- [ ] Filling an area, and setting its speed, length and directions (D4)
- [ ] A saved home view, which the RailOS import leaves out with a warning. Fit to view should frame the railway, and uses a fixed area around the origin today (D5)
- [ ] Speed and length heatmaps (D6)
- [ ] Saving the map as an image (D7)
- [ ] Background images, which the RailOS import leaves out with a warning (D8)
- [ ] Right-hand signals, and long service references on the map (D9)

### Beyond the released RailOS
- [ ] Train graph (M24)
- [ ] Recording and replay (M32)
- [ ] A restart button. It only appears after the simulation fails; otherwise you leave Operate and come back, which starts over
- [ ] Keeping a session when switching modes. Leaving Operate discards it, after a confirmation
- [ ] Clicking a problem in the status bar to go to it
- [ ] `.rly` export
- [ ] Multiplayer: a server host and a WebSocket transport behind the existing `SimTransport`. RailOS merged its own into its development branch in July 2026, with a separate map for each player

---

## 4. Suggested order

1. **Operating feedback** (A). Warnings come first, because they are how the player hears about disruptions.
2. **Disruptions** (B). The biggest gap in how the game plays.
3. **Timetable and building tools** (C, D). Independent of A and B, so they can go alongside.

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
