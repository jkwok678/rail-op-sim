# Rail Ops Sim — Status and Next Steps

> **Last checked against the code: 2026-12-21**, at `a30f680` plus the six commits then on `origin/master` (up to `992dd06`).
>
> This file says what is built, what is not, and what comes next. [PLAN.md](PLAN.md) keeps the architecture decisions and the detailed task list for each milestone. Where a checkbox there disagrees with this file, this file is newer.
>
> It replaces the June 2026 version, which covered only the railway builder and deferred the simulation. The simulation has since been built.

The target is feature parity with RailOS, single-player first. RailOS's operate-mode behaviour is written up in `ts-port/OPERATE-MODE.md` in the `railway-dot-exe` repo; § numbers below refer to it.

---

## 1. At a glance

| Area | State |
|---|---|
| Railway builder | Usable end to end. No area selection, copy/paste or transforms |
| Timetable editor | All 21 action kinds, live validation. No undo or bulk editing tools |
| Operate mode | Timetabled running with routes, signals, crossings, calling-on, splits, joins and shuttles. No disruptions |
| Files | JSON/YAML save and load, RailOS import, one autosave. No named sessions or RailOS export |
| Multiplayer | Transport interface only |

### Milestones

Numbers are PLAN.md's. M2–M19 were sketched for a vertex/edge graph; what was built uses the grid model (section 5), so "done" means the deliverable exists, not that every sketched file does.

| # | Milestone | Status | What is missing or different |
|---|---|---|---|
| 1 | PixiJS on screen | ✅ Done | |
| 2 | Track data model | ✅ Done | Grid of cells, not a graph. The engine derives its graph on entry (`sim/graph.ts`) |
| 3 | Track rendering | ✅ Done | |
| 4 | Track building tools | ✅ Done | |
| 5 | Selection and properties | 🟡 Partial | Speed, length, names and text are edited through their own tools. The Select tool edits nothing, and there is no properties panel |
| 6 | Save and load | 🟡 Partial | Files and one autosave work. No list of named saves |
| 7 | Transport and worker | ✅ Done | |
| 8 | Simulation loop | ✅ Done | |
| 9 | Train physics | ✅ Done | Fine differences from RailOS remain (section 3) |
| 10 | Trains on the map | 🟡 Partial | Movement is not interpolated between the 10 Hz updates. Trains come from the timetable, not a placement tool |
| 11 | Train control | ✅ Done | Context menu and tooltip instead of a HUD |
| 12 | Occupancy | ✅ Done | Per rail in each cell, not per block |
| 13–14 | Signal placement and rendering | ✅ Done | |
| 15 | Signal aspects | ✅ Done | One gap: ground signals (section 3) |
| 16 | Trains respond to signals | ✅ Done | |
| 17–18 | Interlocking and pathfinding | ✅ Done | |
| 19 | Route UI | ✅ Done | Set and cancelled on the map; there is no list of set routes |
| 20 | Timetable editor | 🟡 Partial | `.ttb` import done, export not |
| 21 | Basic dispatch | 🟡 Partial | Only interpolation is left (see M10) |
| 22 | Stops and dwell | 🟡 Partial | Its "Next" list is the bulk of section 3 |
| 23 | Splits, joins, shuttles, repeats | 🟡 Partial | Weekday/weekend repeat rules |
| 24 | Train graph | ❌ Not started | |
| 25 | Failures | ❌ Not started | |
| 26 | Temporary speed restrictions | ❌ Not started | |
| 27 | Unrouted operation | 🟡 Partial | Calling-on and passing a red under signaller control work. Running with no route does not |
| 28 | Direction management | 🟡 Partial | Set, erase, arrows and direction-aware routing work. Setting by area and wrong-line authority do not |
| 29 | Undo/redo | 🟡 Partial | Railway builder only, 100 steps. Not the timetable |
| 30 | Copy/paste and area operations | ❌ Not started | |
| 31 | Labels and text | 🟡 Partial | Place, drag, font, size, colour and styles work. No alignment or preset label types |
| 32 | Recording and replay | ❌ Not started | The groundwork exists: a deterministic engine and snapshots |
| 33 | Performance | 🟡 Partial | 10 Hz updates that carry only what changed, and per-cell sprite reuse. No culling, low-zoom detail or performance overlay |
| 34 | Production polish | 🟡 Partial | See section 3 |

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
- [x] Points locked by routes, or thrown by hand when free
- [x] Signal aspects worked out from routes, trains and crossings
- [x] Automatic level crossings
- [x] Calling-on. The whole path to the platform is locked since `f241d44`
- [x] Entry, stops, passes, dwell, turnarounds, splits, joins, shuttles, exits
- [x] SPADs, train collisions and level crossing collisions
- [x] Signaller control: take and restore, move, stop, step, reverse, pass a red, join, skip actions, start the follow-on early, remove
- [x] A free-text reminder on a train
- [x] Train list, train and exit tooltips, performance log and summary

### Files, app and quality
- [x] RailOS `.rly` and `.ttb` import, fuzz-tested ([RAILOS_FUZZING_PLAN.md](RAILOS_FUZZING_PLAN.md))
- [x] One autosave covering the railway, timetable and a session part way through, with Resume on the welcome screen
- [x] Llandudno Junction as a ready-made railway, with eight timetables
- [x] Error boundaries, loading and empty states, shortcut reference
- [x] Property tests for determinism and interlocking safety
- [x] Security headers and a nonce-based content security policy (`ce5e7ec`)

---

## 3. Not done

Items marked **(new)** come from the December 2026 comparison with RailOS and are not in PLAN.md.

### Signalling and routes
- [ ] Route truncation (§5.7). Only whole routes can be cancelled
- [ ] Approach locking with a 2 minute release (§5.8). Cancelling is refused instead when a train is too close to stop
- [ ] Timed signals behind a train that leaves at an exit (§5.10). The world beyond an exit is always clear today
- [ ] Manual level crossings, with a warning while one is left down (§5.12)
- [ ] **(new)** Diagonal fouling: nothing stops routes or trains on two diagonals that cross between cells
- [ ] **(new)** Ground signals should not step up the aspect of the signal behind (§5.5)
- [ ] **(new)** Moving both ends of a crossover together when points are thrown by hand (§5.11)

### Trains
- [ ] Train length in the timetable. Every train is 200 m today
- [ ] Smooth movement between updates
- [ ] **(new)** Custom mass and power shares when splitting. Always 50-50 today
- [ ] **(new)** Derailment on points set the wrong way (§6.4.1). Trains stop short of them today
- [ ] **(new)** Physics detail: 80% power at the rail, and coasting without power

### Disruptions
- [ ] Random delays (§9.1)
- [ ] Train failures and repair (§9.2)
- [ ] Points and signal failures (§9.3)
- [ ] Temporary speed restrictions (§9.4)

These need a seeded random source held in the engine's state, so that runs stay deterministic and snapshots still resume exactly.

### Operating tools
- [ ] Actions Due panel (§11)
- [ ] Named saved sessions (§14). `lib/db.ts` can already store and list several, but only the autosave is used
- [ ] **(new)** Overall score and rating (§10.4), counting trains that are late but have not arrived
- [ ] **(new)** On-screen warnings and sound (§12)
- [ ] **(new)** Alerts from the timetable's `W` flag. It is imported and stored but nothing reads it
- [ ] **(new)** Reminders tied to a particular timetable action
- [ ] **(new)** Jumping the clock forward, ×⅛ and ×1/16 speeds
- [ ] **(new)** A restart button. It only appears after the simulation fails; otherwise you leave Operate and come back, which starts over
- [ ] **(new)** Keeping a session when switching modes. Leaving Operate discards it, after a confirmation
- [ ] **(new)** Downloading the performance log
- [ ] Train graph (M24)
- [ ] Recording and replay (M32)

### Railway builder
- [ ] Area selection, cut, copy, paste, mirror, flip and rotate (M30)
- [ ] Clicking an element to see and edit its properties (M5)
- [ ] **(new)** Changing a signal's aspects without replacing it
- [ ] **(new)** Fit to view should frame the railway. It uses a fixed area around the origin
- [ ] **(new)** A saved home view
- [ ] **(new)** Clicking a problem in the status bar to go to it
- [ ] **(new)** Speed and length heatmaps
- [ ] **(new)** Background images
- [ ] **(new)** Exporting the map as an image

### Timetable editor
- [ ] `.ttb` export
- [ ] Weekday and weekend repeat rules (M23)
- [ ] **(new)** Undo/redo
- [ ] **(new)** Duplicating, copying and pasting a service
- [ ] **(new)** Shifting a service's times
- [ ] **(new)** Sorting by headcode or time
- [ ] **(new)** Reversing a service for its return working, and expanding repeats into separate services
- [ ] **(new)** Conflict analysis of platform use

### RailOS import
These are **dropped without a warning**. The fuzzing plan's promise of no silent drops covers track elements only.

- [ ] **(new)** Text colour and style, both of which our own text supports
- [ ] **(new)** Which track is on top at a flyover, where two pieces share the same links
- [ ] **(new)** Split mass and power shares
- [ ] **(new)** The home view, user graphics and timetable comments

At the least, each should add a warning.

### Polish
- [ ] Step-by-step tutorial
- [ ] Offline use and installing. `manifest.json` exists but no page links to it, and there is no service worker
- [ ] Home-screen icons. The logo files exist, but only `favicon.ico` is picked up
- [ ] Layout for small screens
- [ ] Custom train graphics
- [ ] **(new)** Remembering display settings after a reload

### Later
- [ ] Multiplayer: a server host and a WebSocket transport behind the existing `SimTransport`
- [ ] **(new)** A status feed for companion tools, like RailOS's `session.ini`

---

## 4. Suggested order

1. **Finish route setting.** Truncation, approach locking, diagonal fouling and the ground signal fix. They touch the same code, and fouling is a safety gap in the interlocking.
2. **Stop silent import losses.** Add the warnings first, then import text colour and style.
3. **Operating feedback.** Actions Due, warnings, the `W` flag, the score, and restart. These make existing sessions easier to play without changing the engine much.
4. **Named sessions.** The storage layer is ready.
5. **Disruptions.** The seeded random source first, then delays, failures and speed restrictions. The warnings from step 3 are how the player hears about them.
6. **Editing speed.** Timetable undo, duplicate and time shift, then area selection and copy/paste in the builder.

Manual crossings, timed exit signals and train length fit in wherever convenient.

### To decide
- **Derailments.** Trains stopping short of wrongly set points is a deliberate choice in PLAN.md M21. RailOS derails them. Do we want parity here?
- **Block-style features in M25–M27.** Track circuit faults and unrouted running were designed for the old block model and go beyond RailOS. Keep, redesign or drop?

---

## 5. How it fits together

- **Grid, not graph.** Track sits on integer cells and joins by link masks to its eight neighbours (+Y is up). PLAN.md's early milestones assumed a vertex/edge graph; that was not built.
- **Three modes over one document.** Railway and Timetable edit; Operate runs a copy in a worker. Operate needs a complete railway and a timetable with no errors.
- **The engine is plain TypeScript** in `packages/shared/src/sim`, with no DOM, React or Pixi. It takes commands and publishes views through `SimTransport`.
- **Signals are recomputed every step** from routes, trains and crossings, rather than updated piece by piece as RailOS does.
- **Outside data is parsed with Zod** where it enters.

## 6. Keeping this current

When a feature lands, tick it in section 3, move it to section 2, and update the milestone's row and the date at the top. Checks to run: `pnpm test`, `pnpm typecheck`, `pnpm check` and `pnpm guardrails`.
