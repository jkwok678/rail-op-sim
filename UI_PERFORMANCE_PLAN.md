# UI Performance Plan

Goal: fix the two problems a player can see in the React UI, and tidy the needless re-rendering that is cheap to remove. This follows PERFORMANCE_PLAN.md, which covered loading, the canvas and the engine.

## Status

| PR | What | Size | Status |
|---|---|---|---|
| 1 | Performance log keeps your place, and keeps following | S | Done |
| 2 | Palette tiles without the blank flash | S | Done |
| 3 | Re-render tidy-up | S | Not started |

The PRs are independent and can land in any order.

## Measurements

Taken on 2026-12-31 at `ce7673f`, on one Mac: production React with React Compiler, in jsdom, fed 600 Lea Valley updates. This is script time only, without layout or paint, so slower machines and a real browser will cost more. PERFORMANCE_PLAN.md measured the whole main thread at about 57 ms/s with Lea Valley running at ×1.

| | Cost | Per second |
|---|---:|---:|
| Whole operate panel, 40 trains, log hidden | 0.09–0.11 ms per update | 0.9–1.1 ms |
| Whole operate panel, 100 trains, log hidden | 0.18–0.19 ms per update | 1.8–1.9 ms |
| Attention lights | 0.010 ms per update | 0.1 ms |
| Closed train menu and dialogs, together | 0.003 ms per update | 0.03 ms |
| Open performance summary, extra | 0.02 ms per update | 0.2 ms |
| Adding a line to a log of 2,000 (200) | 0.63 ms (0.11 ms) | only when a line arrives |
| Counting the track in an area, Lea Valley's 1,557 pieces | 0.009 ms per scan | only while the pointer moves or the map zooms |
| Error counts in the service list, 564 services, 2,000 issues (100) | 2.5 ms (0.11 ms) per render | only when the list renders |

So re-rendering ten times a second is real, but it takes about 1–2% of the main thread. No PR here is expected to change the frame rate.

## React Compiler changes two obvious fixes

The compiler is on (`vite.config.ts`). Both of these were tried and failed:

- **`useMemo(() => countTrackIn(area), [area, historyRevision])` shows a stale count.** The callback never reads `historyRevision`, so the compiler drops it from the dependencies, and the count stays wrong after an edit. Biome's `useExhaustiveDependencies` rejects the line as well.
- **Passing plain values to a list row does not stop it rendering.** The compiler does not cache elements made inside `.map()`, so every row still rendered on every update. The row has to subscribe to its own data, or be wrapped in `memo`.

---

## PR 1: Performance log keeps your place, and keeps following

**Problem.** `PerformanceLog` in `OperatePanel.tsx` scrolls to the end whenever `log.length` changes. Both faults below were reproduced in a test:
- Scroll up to read an older line, and the next line pulls you back to the end.
- At 2,000 lines (`LOG_LIMIT`) the length stops changing, so the log stops following for the rest of the session.

**Design.**
- Keep `following` in a ref, true at first, as nothing on screen shows it. As state, reaching the last line would scroll the rest of the way by itself. `onScroll` sets it to whether the box is within one line of its end.
- The ref callback depends on the last line's `seq` instead of the length, and scrolls only while `following`. Read `seq` inside the callback, as `lines` is today, so the compiler and Biome both keep the dependency.
- Scrolling back to the end starts following again. No effect is needed.
- Restarting a session empties the log without closing the panel, so an empty log also starts following again.

**Tests.** A line added while scrolled up leaves `scrollTop` alone; scrolling back to the end follows again; a line added at the limit still scrolls; a restarted session is followed. The existing "scrolls only the performance log's own box" test stays as it is.

**Done when** both faults have a test that fails on today's code.

## PR 2: Palette tiles without the blank flash

**Problem.** `useRecoloredSvg` starts each tile empty and fills it from an async effect, so every tile is blank for a moment each time a category opens, although the art is already in memory.

**Design.**
- `lib/trackArt.ts` holds the art once it has loaded, `ReadonlyMap | null`, with a way to subscribe. It starts the same dynamic import when the module loads in the browser, as `usePixiApp.ts` does for the canvas. It does not try again after a failed load: the canvas needs the same file, so it would not have started either.
- `useRecoloredSvg` reads it with `useSyncExternalStore` and works out the markup during render. `InlineSvg` already inserts the SVG in a ref callback, before the browser paints.
- Keep the import dynamic. PERFORMANCE_PLAN.md PR 1 left the art out of the page's own code on purpose.
- `loadRawSvg` and `loadRawSvgByFilename` go away: a tile looks its file up in the art. While the art is loading, or if it fails to load, a tile is blank, as now.

**Why not `use()` and Suspense?** It would need a boundary around the tiles, an error boundary for a failed load, and could still show the fallback on first use.

**Tests.** With the art loaded, the first render already contains the `<svg>`. Art that arrives later fills the tiles, and a failed load leaves them blank. Changing the signal side redraws them. `trackArt.test.ts` covers loading, and a failed load.

**Done when** no tile is blank on opening a category in a production build, the art is still in its own file, and the `useEffect` ceiling in `baseline.json` is down from 5 to 4.

## PR 3: Re-render tidy-up

Small changes that leave the code as simple or simpler. The gain is small, so drop any that turns out to need more than this.

| Where | Change |
|---|---|
| `TrainContextMenu`, `TrainDialogs` | Return null in a thin outer component, and subscribe to trains in an inner one. The menu's `pointerdown` effect then exists only while it is open. |
| `ClockControls`, `OperateClock` | Select `formatSimTime(view.time, true)`, `run` and `speed`, not the whole view. Do not use `Math.floor`: the clock rounds. At ×16 the text changes on every update anyway. |
| `AttentionLights` | `attentionLights` returns the lit lights in order, read through `useShallow`. Select `run` separately. A bitmask would be harder to read for no measurable gain. |
| `editor-store.ts` | The four `setHovered…Info` setters return the same state when the value has not changed. This stops every pointer move over empty ground from waking all subscribers, `AreaPanel`'s scan included. The matching check in `updateFailureHoverTooltip` can then go. |
| `ServiceList` | Count errors per service once, in a `Map`, and pass each row its number. This is the one item here with a cost worth naming. |

**Tests.** Setting a hover to null twice notifies nobody. The lights keep RailOS order. The menu still takes focus, closes on an outside click, and moves when opened for another train. Existing tests cover the rest.

**Done when** a render count shows the closed menu, closed dialogs and unchanged lights idle while the clock runs.

---

## Rules for every PR

As in PERFORMANCE_PLAN.md: `pnpm test`, `pnpm typecheck`, `pnpm check` and `pnpm guardrails` pass, with no new escape hatches, effects or raw timers. Update the status table.

## Not doing

| Idea | Why not |
|---|---|
| Rows of the train list that render only when their text changes | A prototype saved about 0.3 ms/s with 40 trains. If a browser profile ever shows the list matters, select the ids with `useShallow` and let each row subscribe by id, allowing for a train that has just left. |
| Sending `counters` only when they change, and limiting how often the summary is worked out | Saves about 0.2 ms/s with the summary open, and 528 bytes of a 5–8 KB message. Limiting it to whole minutes would also make the live score disagree with a saved log. |
| Showing only part of the log | 0.6 ms per line at the 2,000 limit, and find-in-page would miss hidden lines |
| Remembering the area's track count or the picture list between edits | 0.009 ms per area scan, and the simple version goes stale (see above). The PR 3 store change removes most of the calls. |
| Remembering parsed preview SVGs | The flash came from the async load, not the parsing |
