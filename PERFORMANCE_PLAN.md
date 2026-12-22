# Performance Plan

Goal: load faster, stop working when nothing is happening, and run large railways at ×16 with room to spare. One reviewable PR at a time, each with its own measurement.

This covers the performance half of PLAN.md's Milestone 33. It adds no features and changes no simulation results.

## Status

| PR | What | Size | Depends on | Status |
|---|---|---|---|---|
| 1 | Track art in one file, compressed assets | S | – | Merged |
| 2 | One entry point for Pixi, UI separated from it | M | – | Merged |
| 3 | Draw only when something changed | S | 2 | Merged |
| 4 | Engine: service index and settled aspects | S | – | Merged |
| 5 | Send and draw only what changed | M | 3 | Merged |
| 6 | Autosave: documents and session stored apart | M | 2 | Merged |
| 7 | YAML loaded on demand (optional) | M | 2 | Merged |

## Measurements

Taken on 2026-12-22 at `4a3a2a0`, on one Mac. "Prototype" is a throwaway build of the PRs below, not finished code.

**Starting up** (production build, empty profile, local server)

| | Now | Prototype | From |
|---|---:|---:|---|
| Requests to the welcome screen | 357 | 19 | PR 1, 2 |
| Transferred | 2,757 KB | 577 KB | PR 1, 2, 7 |
| JS and CSS before the page is interactive (gzip) | 651 KB | 381 KB | PR 2 |
| The same, with YAML on demand | – | 352 KB | PR 7 |

The local server sends files uncompressed today. If Railway's edge already compresses them, the live saving in bytes is smaller. The saving in requests is not affected.

**Canvas and main thread** (headless Chrome, 1400×900)

| | Now | Prototype | From |
|---|---:|---:|---|
| Frames drawn per second, idle or paused | 60 | 0 | PR 3 |
| Frames drawn per second, running | 60 | 9 | PR 3 |
| Main thread, welcome screen idle | 43 ms/s | 8 ms/s | PR 3 |
| Main thread, Lea Valley paused | 66 ms/s | 13 ms/s | PR 3 |
| Main thread, Lea Valley running ×1 | 91–100 ms/s | 57–58 ms/s | PR 3, 5 |
| Main thread, Lea Valley running ×16 | 46–48 ms/s | 48–51 ms/s | no gain |
| Average view message, Lea Valley ×1 | 88 KB | 4.5 KB | PR 5 |

At ×16 the main thread did not get cheaper, although it drew far fewer frames. The cause is not known. Headless timings also vary with CPU clock speed, so treat small differences as noise.

**Engine step** (median of 72,000 steps, 120 simulated minutes, three runs)

| Railway | Now | Prototype | |
|---|---:|---:|---|
| Llandudno Junction (bundled) | 0.027 ms | 0.009 ms | 3× |
| Lea Valley | 0.66 ms | 0.13 ms | 5× |
| Midland Main Line South | 0.53 ms | 0.23 ms | 2.3× |

The prototype engine's state matched the original at every 10-second check on all three railways, and all 918 `packages/shared` tests passed.

---

## PR 1: Track art in one file, compressed assets

**Problem.** The canvas fetches 314 SVGs one by one. They have no cache header, so a returning browser may check each of them again. Nothing is compressed by our own server.

**Design.**
- Move `packages/app/public/graphics/*.svg` to `packages/app/src/assets/graphics/`.
- Add `src/assets/art.ts`: an eager `import.meta.glob` with `?raw`, exposed as `art: ReadonlyMap<filename, markup>`. Vite gives it a hashed name, so it is cached for good like the other assets. It is 10.6 KB with brotli.
- `textureCache.ts` imports `art` directly. `preload`, `preloadFiles` and the second layer sync in `usePixiApp.ts` go away, because the art is there before the canvas is ready.
- The palette previews keep `loadRawSvg` and `loadRawSvgByFilename`, now backed by a dynamic import of the same file.
- `vite.config.ts`: `nitro({ compressPublicAssets: { gzip: true, brotli: true }, … })`.
- Point the default output folder in `scripts/import-railos-graphics.mjs` at the new location.

**Behaviour change.** Today one missing SVG leaves a blank tile and a console warning. After this the art loads with the canvas code or not at all, and a failure shows the existing "canvas failed to start" state.

**Tests.** `svgMap.test.ts` and `operateArt.test.ts` check names against `art` instead of the folder. `TrackColorLayer.test.ts` has a case for art arriving after a restore, which can no longer happen.

**Done when** the welcome screen makes no `.svg` requests, and `/assets/*.js` comes back with `content-encoding: br` and `vary: Accept-Encoding`.

## PR 2: One entry point for Pixi, UI separated from it

**Problem.** `usePixiApp.ts` says Pixi is loaded dynamically to keep it out of the page's own code. It isn't: 13 UI and lib files import `PlacementController` for its static `instance`, and that pulls Pixi in. `import("pixi.js")` also takes the whole library, so unused parts are never dropped, and the WebGPU and Canvas renderers are preloaded for everyone.

**Design.**
- `src/editor/placement.ts`: a small handle, `placement.current: PlacementController | null`, using a type-only import. The controller sets it on creation and clears it in `detach()`. It replaces `PlacementController.instance` everywhere.
- `src/editor/scene.ts`: the only door to Pixi. It re-exports what `usePixiApp` needs through normal named imports, so unused Pixi code is dropped. `loadPixiModules` becomes `import("#/editor/scene")`.
- Start that import when the module loads in the browser, not inside the effect, so the canvas downloads while React starts.
- A test loads the whole page with `pixi.js` replaced by a module that throws, so any import that reaches Pixi fails it. A Biome rule can't do this: `noRestrictedImports` rejects type imports too, and `usePixiApp` and `NameElementDialog` need those.

**Tests.** Seven test files swap `PlacementController.instance = …` for `placement.current = …`. In the prototype no other test needed changing.

**Risk.** Dropping unused Pixi code could drop something needed only at run time. The prototype drew track, text, trains, routes and both themes correctly, but tests can't catch this, so check a production build by eye.

**Done when** the files the page loads up front contain no Pixi, and total about 380 KB gzipped.

## PR 3: Draw only when something changed

**Problem.** Pixi draws 60 times a second even when paused or sitting on the welcome screen.

**Design.** `src/editor/drawOnChange.ts` replaces Pixi's own draw callback on the ticker with one that first asks whether the scene changed.
- **How it knows.** Pixi already records changes on the stage's render group: `structureDidChange`, `childrenToUpdate` and `childrenRenderablesToUpdate`. Read those, including nested render groups, which PR 5 adds.
- **What Pixi can't see.** A resize or a restored graphics context leaves the canvas blank. `drawOnChange` listens for both itself, so no caller has to ask for a redraw. The first frame always draws.
- The ticker keeps running, so arrow-key panning works as it does now. An idle tick costs almost nothing.

**Why not have each layer ask for a redraw?** There are nine layers, the ghost, the gesture overlay and the viewport. One forgotten call leaves a stale canvas, and every new layer would have to remember it. Reading the scene covers them all.

**Risk.** Pixi marks these fields `@advanced`, so an upgrade could change them. Keep them in this one file, with a test on real Pixi containers that moves, scales, hides, tints, redraws, retextures, adds and removes, and expects a draw each time, and none when nothing or the same value is set. I ran those cases against Pixi 8.22 and they behave.

**Check by hand.** Drag, wheel, arrow and button panning; ghost preview; theme switch; window resize; flashing routes and crossings; pausing for more than two minutes and then panning.

**Done when** a paused session draws 0 frames per second.

## PR 4: Engine: service index and settled aspects

**Problem.** Two functions take about 70% of a step on Lea Valley.
- `dispatchDue` searches the whole service list for every pending run, on every step.
- `computeAspects` runs twice per step and always makes four full passes over every route, checking the same trains and crossings each time.

**Design.**
- `sim/serviceIndex.ts`: `indexServices(timetable)` returns a `ReadonlyMap<ref, Service>`, built once in `createEngine`. The first of a repeated ref wins, as `find` does now.
- `RunnerContext.timetable` becomes `services`. Both copies of `serviceByRef` (`timetable.ts`, `callingOn.ts`) are deleted.
- `computeAspects` walks each route once, noting its signals and whether anything blocks the way to the next one. It then repeats only the stepping-up, and stops when a pass changes nothing. Four passes stays the limit.
- Aspects are still worked out from scratch every step. That is a deliberate choice in `UPDATED_PLAN.md`, and this keeps it.

**Tests.**
- Keep today's four-pass version in the test folder as a reference, and compare the two over the sessions `arbitraries.ts` already generates.
- A chain of more than four signals, and a repeated service ref.
- Add a Vitest benchmark for Llandudno Junction and Lea Valley (`test-data/`), run by hand. CI machines are too noisy to gate on it.

**Done when** the reference comparison passes and Lea Valley's median step is under 0.2 ms on the machine that measures 0.66 ms today.

## PR 5: Send and draw only what changed

**Problem.** Ten times a second the worker sends every signal, point and route, and the page redraws every route. On Lea Valley at ×1, routes change in about 1–3% of updates and signals in under 1%. Moving trains also force Pixi to rebuild the whole track.

**Design.**
- **Engine.** Add `drainChanges()` beside `drainLog()` and `drainTimetables()`, which already work this way. Time, clock state, trains and counters always go. Signals, points, crossings, routes, the pending route and exit arrivals go only when they differ from the last send. `view()` stays, for the first message and for any client that joins later.
- **Detecting change.** Compare against small copies: aspects, lies, barrier states, and each route's id and length. Length is enough because a set route only ever shrinks from the rear.
- **Transport.** Keep `state_update` for a full view, sent on load. Add `state_changes` for the rest.
- **Store.** Merge changes into the current view. A section that wasn't sent keeps its object identity, which is how the layers know to skip it.
- **Layers.** `RouteLayer` draws set routes, the pending route and the rings separately, so flashing only toggles visibility. Signal and point art is recalculated only when those sections change. Trains and routes each become a Pixi render group, so moving a train no longer rebuilds the track.

**Tests.** A property test that applying every change in order always equals `view()`, at every step of a generated session. This also guards the route-length shortcut. Then layer tests that an unchanged section is not redrawn, and a host test that reloading sends a full view first.

**Why whole sections, not single signals and routes?** Going finer would cut the Lea Valley average only from 4.5 KB to 3.5 KB, for a more complicated protocol.

**Also** correct "20 Hz" to 10 Hz in `UPDATED_PLAN.md` (M10, M33) and `PLAN.md`. `VIEW_MS` is 100.

**Done when** the property test passes and the average Lea Valley message at ×1 is under 6 KB.

## PR 6: Autosave: documents and session stored apart

**Problem.** The railway and timetable can't change in operate mode, but they are rewritten with every session save: about every 5 seconds and after every command. On Lea Valley that is roughly 930 KB each time, or 11 MB a minute. Each save also reads the whole old record just to keep its `createdAt`.

The CPU cost is small. The reason to do this is disk writes, and doing it **before named sessions**, while there is only one record to migrate.

**Design.** Three new Dexie tables, written in one transaction:

| Table | Holds | Written when |
|---|---|---|
| `saves` | id, name, dates, mode, `documentsAt` | every save |
| `documents` | railway, timetable, file format | either document changes |
| `operate` | the engine snapshot, `documentsAt` | the session changes |

- `useAutoSave` tracks which part is dirty, and serialises the map only when a document changed.
- `documentsAt` ties a session to its documents. If two tabs save over each other, the stamps disagree. A tab that finds another's stamp rewrites everything, and a restore that finds a mismatch drops the session and keeps the railway and timetable.
- Leaving operate mode deletes the `operate` row.

**Migration.** Dexie version 2 only adds the new tables. Each load then looks for a record in `sessions`, moves it into the new tables if it is newer than what they hold, and deletes it. Doing this on every load, not once in the upgrade, covers work that an old build saves later: a tab left open across a deploy, or a rollback.

New table names matter: today's code deletes an autosave it can't read, so reusing `sessions` would lose work if we rolled back. After a rollback the old build finds no autosave, and the new tables are left alone.

**Tests.** Migrating a version 1 and a version 2 session, a mismatched stamp, two tabs, and a check that a session save never touches `documents`.

**Done when** a running session on Lea Valley writes no more than its snapshot (up to 135 KB) per save.

## PR 7 (optional): YAML loaded on demand

Import `yaml` only when a YAML file is read or written. This saves 29 KB gzipped at start-up, but `encodeDocument`, `decodeDocument` and everything that calls them become async.

Loading it can fail: the connection drops, or a release replaces the file while a tab is open. So:

- Choosing YAML as the file format, or opening a document saved that way, fetches it at once. A later save then doesn't need the connection.
- A save that wrote nothing says so. Reading a YAML file blames the connection, not the file.

---

## Order

PRs 1, 2 and 4 are independent and can run in parallel. PR 6 edits files that PR 2 changes, so it follows it. PR 3 follows 2, because it lives behind the new entry point. PR 5 follows 3, because its render groups need the nested check.

If time is short, do 1 to 4. They hold most of the gain and none of them changes the worker messages or saved data.

**Fits with smooth train movement (M10).** Moving trains between updates will need a draw every frame while the clock runs. PR 3 allows that, and PR 5 makes those frames cheap. Paused and editing stay at zero. Measured with six trains moving on Lea Valley at ×1: 60 frames a second and 92 ms/s of main thread, up from 9 and 46 (a different session from the tables above, so compare only these two).

## Rules for every PR

- `pnpm test`, `pnpm typecheck`, `pnpm check` and `pnpm guardrails` pass, with no new escape hatches, effects or raw timers.
- Put before and after numbers in the PR, measured the same way on the same machine.
- Update the status table above. When PR 3 or 5 lands, update the M33 row in `UPDATED_PLAN.md`.

## Not doing

| Idea | Why not |
|---|---|
| Hiding off-screen track, simpler track when zoomed out (M33) | Lea Valley already draws in about 20 calls a frame |
| Loading the timetable editor and operate panel on demand | Saves 15 KB gzipped and adds a loading state to every mode switch |
| Loading Dexie on demand | Every start needs it to look for an autosave |
| Faster validation after an edit | Under 3 ms on the largest map |
| Binary worker messages | PR 5 leaves about 4.5 KB to send |
| Skipping aspect updates when nothing moved | Gives up "correct by construction" for a step that is already cheap after PR 4 |
