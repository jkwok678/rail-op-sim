# Partial Milestones Plan

> **Finished 2026-12-23.** Every PR here has merged except 10c and 10d, which moved to [PARITY_PLAN.md](PARITY_PLAN.md).

Goal: finish the 13 milestones that [UPDATED_PLAN.md](UPDATED_PLAN.md) marks 🟡 Partial, and close one safety gap in the interlocking, in 17 PRs that are each quick to review. PRs 10a to 10d were added later, to match RailOS more closely.

**Agreed 2026-12-22.** Checked against the code at `69077ad`. § numbers refer to [docs/railos/OPERATE-MODE.md](docs/railos/OPERATE-MODE.md).

## Status

Size is an estimate of production code, without tests. **S** is under 100 lines, **M** is 100 to 250.

| PR | What | Finishes | Size | Depends on | Status |
|---|---|---|---|---|---|
| 1 | Close what is already done or dropped (docs only) | M23, M27, M28, M31, M33 | S | – | Merged |
| 2 | Timetable undo and redo | M29 | M | – | Merged |
| 3 | Smooth train movement | M10, M21 | M | – | Merged |
| 4 | Icons, installing, remembered display settings | part of M34 | S | – | Merged |
| 5 | Diagonal fouling | safety gap | M | – | Merged |
| 6 | Signals clear in stages behind a train that leaves | part of M22 | S | – | Merged |
| 7 | Route truncation | part of M22 | M | 5 | Merged |
| 8 | Approach locking: engine | part of M22 | M | 6, 7 | Merged |
| 9 | Approach locking: dialog and map | part of M22 | S | 8 | Merged |
| 10 | Manual level crossings | part of M22 | M | – | Merged |
| 10a | Match RailOS on routes, locks, crossings and import | part of M22 | L | 5–10 | Merged |
| 10b | Match RailOS on how trains run | part of M9, M21 | M | 10a | Merged |
| 10c | Overall score | – | S | 10a | Moved to PARITY_PLAN.md (A6) |
| 10d | Warnings, sound and `W` alerts | – | M | – | Moved to PARITY_PLAN.md (A2, A3) |
| 11 | Actions Due panel | part of M22 | M | – | Merged |
| 12 | Named saves | M6, M22 | M | 6, 8, 10 | Merged |
| 13 | Select an element, see and edit it | part of M5 | M | – | Merged |
| 14 | Change a signal's aspects; Delete key | M5 | S | 13 | Merged |
| 15 | `.ttb` export | M20 | M | – | Merged |
| 16 | Side panels on narrow screens | part of M34 | S | – | Merged |
| 17 | Step-by-step tutorial | M34 | M | 16 | Merged |

---

## PR 1: Close what is already done or dropped

Five milestones (M23, M27, M28, M31, M33) are partial only because of leftovers from the original sketch. M10, M22 and M34 have some too. Each was checked against the code and RailOS, and these decisions are agreed:

| Milestone | Leftover | Outcome |
|---|---|---|
| M10 | A tool for placing trains | **Drop.** Trains come from the timetable. A service that starts under signaller control puts one anywhere |
| M22 | Train length in the timetable | **Drop.** RailOS draws every train as two track elements, and we copy that on purpose (`TRAIN_CELLS` in `sim/trains.ts`). The 200 m figure is only used for look-ahead. `UPDATED_PLAN.md` was wrong to list this as a gap |
| M22 | Delays, failures, speed restrictions | **Move** to M25 and M26, which own them. Add random delays (§9.1) to M25, which doesn't mention them |
| M23 | Weekday and weekend repeats | **Drop.** RailOS has none, and a timetable has a start time but no date |
| M27 | Running without a route | **Done** as RailOS does it: under signaller control, a train that passes a red runs on without a route. A per-train switch and random derailments go beyond RailOS |
| M28 | Wrong-line running | **Done.** Unrestricted routes ignore preferred directions |
| M28 | Setting directions by area | **Move** to M30, which adds area selection |
| M31 | Text alignment and preset label types | **Drop.** RailOS has no alignment, and font, size, colour and style already work |
| M33 | Culling, low-zoom detail, overlay | **Close.** All seven performance PRs merged, and `PERFORMANCE_PLAN.md` explains why the first two aren't worth doing. The benchmark and browser profiler cover the third |
| M34 | Custom train graphics | **Drop** |
| M34 | Canvas follows the theme | **Done.** The canvas is transparent over the page's themed background |
| M34 | Offline use | **Drop.** Icons and installing stay (PR 4). A service worker can leave people on an old version after a release, which isn't worth it for an app that is normally online |

This file is committed in the same PR. Other edits: `UPDATED_PLAN.md` (table, section 3, and the "To decide" note on M25–M27, where only track circuit faults are still open), `PLAN.md` (a status line under each milestone that is finished or changed; the sketched boxes stay unticked, because much of that sketch was built another way), and the status column in `PERFORMANCE_PLAN.md`, which still said "In review".

## PR 2: Timetable undo and redo

Every timetable edit already goes through one `commit()` in `timetable-store.ts` and makes a new object, so history is a list of earlier timetables.

- Keep 100 steps, as the railway does. Loading a file or starting a new timetable clears them.
- `Mod+Z` and `Mod+Shift+Z` act on whichever document the mode shows. They stay off while typing in a field, as now.
- Undo and redo buttons in the timetable editor.
- Undo puts the selection back on a service that still exists.

**Look at:** typing in one field should be one step, not one per keystroke.
**Tests:** undoing any generated run of edits returns the starting timetable; issues are recalculated each time.

## PR 3: Smooth train movement

Trains jump ten times a second. Draw them sliding between updates instead, slightly behind.

- `renderer/trainMotion.ts`: a pure function from two views and a fraction to train positions. It joins the old and new cells into one path and slides both ends along it.
- `TrainLayer` calls it from Pixi's ticker, only while the clock runs.
- Updates arrive unevenly, and each covers a whole number of engine steps, so they are played back by the session's own clock from a queue of at most three. That puts trains about two updates (0.2 s) behind at ×1.
- Where two updates don't join up (a reversal, a split, a new train), the train jumps, as now.

**Look at:** no messages or engine code change. This redraws every frame while running, which `PERFORMANCE_PLAN.md` allows for.
**Tests:** sliding fully to the new view gives exactly that view; no train is drawn off the track; a paused session still draws 0 frames.
**Measure:** main thread on Lea Valley at ×1, before and after.

## PR 4: Icons, installing, remembered display settings

- Link `manifest.json` and the icons from `__root.tsx`, and correct the theme colour. The existing logo files were React's, from the starter template, so a new icon replaces them.
- Keep the grid, track info, train info, timetable and direction toggles in `localStorage`, read back through Zod.

**Look at:** the page must still render on the server without `localStorage`.

## PR 5: Diagonal fouling

Two diagonals can cross at the corner between four cells without sharing a cell. Our track locking is per cell, so neither one sees the other: both routes can be set, and two trains can pass through each other.

Tried on real railways, by setting both conflicting routes at every corner like this:

| Railway | Crossed corners | Both routes could be set |
|---|---:|---:|
| Llandudno Junction | 0 | – |
| Lea Valley | 3 | 3 |
| Midland Main Line South | 2 | 2 |

- `buildGraph` marks each corner where two connected diagonals cross. Buffers, exits and portals pointing at a corner don't count, as in RailOS.
- A route or train holds a corner when it is on track that touches it. Nothing else may use the other diagonal.
- One check in `occupancy.ts` (`holderOf`), used wherever a cell is checked today: setting a route, committing it after the delay, calling on, trains coming on, and trains looking ahead.
- A train stops short of a held corner, as it does for a train ahead. If two still meet there, they crash. **Changed in 10a:** it no longer stops for a train there.
- "Set all automatic routes" skips sections with a crossed corner, as it already skips points and crossings.
- A train that runs through a corner held by a route cancels that route, as entering from the wrong end does.

**Behaviour change:** some pairs of routes that can be set today will be refused, with a message saying why.
**Look at:** the same diagonal continuing across the corner must not foul itself.
**Tests:** a new invariant that no two routes, and no two trains, hold crossing diagonals. At least one generated railway needs a crossed corner, or the property tests can't find a break. Then the three Lea Valley corners.

## PR 6: Signals clear in stages behind a train that leaves (§5.10)

The world beyond an exit is always clear today, so the last signal goes straight to green.

- When a train leaves on an automatic route, store the exit and the three times its signals clear, worked out from its speed.
- `routeEnd` in `signalling.ts` reads that for automatic routes instead of always returning green. Preferred and unrestricted routes still clear at once, as in RailOS.

**Look at:** this is the first PR to add to the saved session, so it sets the saved-session rule below, with a test.
**Tests:** red, yellow, double yellow and green at the right times; 60, 120 and 180 seconds at 20 km/h or less.

## PR 7: Route truncation (§5.7)

With Cancel armed, a right-click removes part of a route:

| Right-click on | Removes |
|---|---|
| The start of the route | All of it |
| A signal part way along | From that signal up to the next signal, leaving two routes. To the end if there is no later signal |
| The cell just before a signal | From the start up to there. What is left starts on that signal |
| The cell just after a signal | From that signal to the end (not from the cell, see below) |
| Any other cell, automatic or preferred route | Refused: what is left must end at a signal |
| Any other cell, unrestricted route | From there to the end, unless that would leave points or a crossing last |

A route of ours stops short of its end signal, where RailOS includes it. So the signal at the cut turns red and the next route can start on it.

- **Just after a signal.** RailOS keeps the signal as the last element of what is left. Ours would then end on a signal, which no route does. So the cut starts at the signal, and what is left stops short of it. The cell next to the first signal of a route is refused, because that would cancel all of it. Right-click the start for that.
- **Which row wins** when a cell fits two: the start, then a signal, then the cell before a signal, then the cell after one, then any other cell.
- **Ids.** The part at the rear keeps the old id. A part left beyond a middle cut gets a new one from `nextRouteId`. Only the view reads ids.
- The existing refusals stay, but look only at the part being removed. "Too close" measures to the first removed cell, not the start of the route. **Changed in 10a.**
- `view.ts` said a route only loses segments from its rear, and compared lengths. It now also compares the first and last segment, so any cut reaches clients.
- Cancelling moved out of `routes.ts` into `sim/routeCancel.ts` as its own commit, so the diff shows only what is new.

**Behaviour change:** right-clicking anywhere on a route cancels all of it today. After this, only its start does.
**Look at:** the "just after a signal" reading above, and that every piece left is a valid route, which a new invariant checks.
**Tests:** one table test with a row for each row above, plus truncation added to the interlocking property tests.

## PR 8: Approach locking, engine (§5.8)

- `cancelRoute` gains `lock: true`. Without it, a cancel too close to a train is refused exactly as now, so nothing visible changes yet.
- With it, the signals go red at once, and the track is released after 120 seconds of timetable time. The route moves out of `state.routes` into `state.lockedRoutes`, so no signal can clear along it.
- Locked track refuses new routes, points changes, calling on, and trains brought on at an exit over it. A route that would cross a locked diagonal is refused too. "Set all automatic routes" skips it. Cancelling under a train is still refused, not locked. Cancelling locked track again is refused. Cutting part of a route locks only the part removed.
- A train that runs onto locked track changes nothing. The lock is held for its whole 120 seconds, and its points stay fixed. This differs from RailOS, which drops a lock when a train enters from the wrong end. **Changed in 10a.**
- Barriers on a locked route stay down until the lock ends.
- "Too close" stays our braking-distance check, not RailOS's three signals. Our trains can always stop from further away. **Changed in 10a.**

**Tests:** new invariants: no points move and no signal clears on locked track. A save part way through a lock resumes with the right time left.

## PR 9: Approach locking, dialog and map

- When a cancel is refused because a train is too close, offer to lock the route instead. The dialog says what locking does, and keeping the route is the default. Confirming sends the same cancel again with `lock: true`.
- The refusal carries `canLock: true`, so the app never reads the message. No other refusal has it.
- Locked track is on the map as a violet band with a cross on each cell, so it is not told apart by colour alone. The view has a steady `lockedRoutes` section, sent only when a lock is added or released.
- A session closed or restarted while the dialog is open closes it. If the train has passed by the time the lock is confirmed, the engine's answer to the second command stands. **Changed in 10a:** the clock stops while the dialog is open.
- The time left on a lock is not shown. Track has no hover tooltip in operate mode to put it in.

## PR 10: Manual level crossings (§5.12)

- Left-click a crossing to lower or raise it. Clicking one does nothing useful today.
- One lowered by hand never rises by itself, and shows the manual art, which is already in the repo.
- A warning goes in the performance log, once, when one is down with no route or train. It comes again if that happens again. **10a** adds an icon.
- As in RailOS, clicking a crossing that a route lowered does nothing useful: it says that crossing rises by itself. A route cannot be set over a crossing while it is being lowered or raised by hand. **10a** makes that any moving crossing.

**Tests:** a route over a crossing already down by hand doesn't raise it afterwards; raising is refused under a route or train.

## PR 10a: Match RailOS on routes, locks, crossings and import

PRs 5 to 10 were compared with the RailOS source once they had merged. This closes the differences. It is bigger than the rules below allow, on request, so it is one commit per part.

| | Before | Now, as RailOS |
|---|---|---|
| Cancelling a route with a train on it | Refused | What is left ahead of the train can be cancelled, or locked if the train is moving |
| Locking a route | Free | Logged as a SPAD risk and counted |
| When a lock is asked for | The train is within braking distance | A moving train is on the part removed, or coming towards it within three running signals |
| Cancelling only up to the next signal when that needs a lock | Allowed | Refused |
| A train running onto a lock | Changes nothing | A preferred or unrestricted one gives way behind the train. Any lock ends if entered from the wrong end |
| An automatic route cancelled and set again after a departure | The signals still step up | Straight to green |
| A route over a crossing that is rising by itself | Set, and the barriers turn round | Refused, like any moving crossing |
| A train nearing a crossed corner another train is on | Stops short | Runs into it. Signals still protect the corner |
| The clock while asking whether to lock | Runs on | Stops |
| A hand-lowered crossing nobody uses | A line in the log | Also a flashing icon, and the crossing blinks at half size or less |

A train that reverses now loses only the stub of its route up to the next signal.

The first version left some small differences. They were then asked for too, along with what the RailOS import was losing:

| | Before | Now, as RailOS |
|---|---|---|
| Cancelling what is left of a route after part of it was locked | Allowed | Refused until the lock ends |
| Cancelling from a flyover | Refused only with a route on each level | Always refused |
| Cancelling from a cell that is both a signal and just before one | The signal's rule | The rule for the cell before a signal |
| An unrestricted cut that leaves a level crossing last | Refused | Allowed, but not one that leaves a single cell |
| Cancelling a route a train has been called on over | Refused | Allowed. The train keeps its authority |
| A route down to its last cell | Stays until the train takes it | Dropped, unless it leads to a signal or another route |
| The signal behind a clear ground signal | One aspect better | The same aspect |
| Throwing one end of a crossover by hand | Moves that end | Moves both, if both are free and lie the same way |
| Splitting a train | Always in half | Mass and power shares from the timetable, also in the editor |
| Importing labels | Plain | Colour, bold, italic, underline and strikeout kept |
| Importing a flyover | Either track on top | The one RailOS has on top |
| Importing a home view, pictures or timetable comments | Dropped silently | Dropped with a warning |

**Still different, on purpose or because it is small:**

- A route down to one cell on a level crossing stays. RailOS drops it, which would raise the barriers in front of the train.
- Calling a train on still locks its whole path to the platform.
- RailOS ends a session with an overall score, which SPAD risks lower. That is PR 10c.

## PR 10b: Match RailOS on how trains run

Our trains used to protect themselves in ways RailOS trains do not. A train on its timetable now obeys signals and little else.

| | Before | Now, as RailOS |
|---|---|---|
| Trailing points set the other way | Stops short | Runs on and derails once its front leaves them (§6.4.1) |
| A train ahead, on the timetable | Stops short | Runs into it, unless it is due to stop at the location they are both at |
| A train ahead, under signaller control | Stops short | The same |
| Leaving a stop with a train directly in front | Leaves and stops again | Waits until the line is clear to the next signal, and says so once in the log |
| Buffers at more than 1 km/h | Always stops in time | Crashes, if it cannot stop |
| A service whose way in is blocked | Held only by a train there | Also held by a lock, or by points set against it |
| Power | All of it reaches the rail | 80% does |
| A train with no power | Not allowed in a timetable | Allowed. It coasts, slowing by 0.03 m/s², and cannot set off |

Derailments are counted, and shown in the performance summary. A wrecked train stays where it is until it is removed.

**A train coming on can now crash with no signaller to blame.** With only "set all automatic routes" and nobody at the controls, two hours of the real railways gave four collisions at Llandudno and two at Lea Valley. Each was a train coming on behind one held at a signal further along. The RailOS manual describes the same thing.

**Still different, on purpose or because it is small:**

- Acceleration is still capped at 1 m/s². RailOS has no cap. **Removed 2026-12-24** as E1 in [PARITY_PLAN.md](PARITY_PLAN.md).
- RailOS gives every train at least 8 kW. Ours can have none.
- A service is also held while a train is on the diagonal that crosses its first cell.
- A service told to join another, with no stop booked first, runs into it. RailOS cannot express that timetable. **An error since 2026-12-24**, as E4 in [PARITY_PLAN.md](PARITY_PLAN.md).
- In a session saved before this, a train waiting at points set against it runs on and derails.

**Look at:** `stopReason` and `isHeldBehindTrain` in `trains.ts`, which decide when a train still stops for another.
**Tests:** the safe property still finds no crash, SPAD or derailment to a train that a signal let on. Its runs end early when a train that no signal let on is wrecked, and a test keeps those a small share.

## PR 10c: Overall score (§10.4)

Moved to [PARITY_PLAN.md](PARITY_PLAN.md) as A6. A score and rating at the end of a session, with SPADs, SPAD risks, crashes and trains that are late but have not arrived counted against it.

## PR 10d: Warnings, sound and `W` alerts (§12)

Moved to [PARITY_PLAN.md](PARITY_PLAN.md) as A2 and A3. On-screen warnings with a sound, and an alert for an action the timetable marks with `W`, which is imported but not used. It should land before failures (M25), because the warnings are how the signaller hears about them. The Actions Due panel stays PR 11.

## PR 11: Actions Due panel (§11)

- `sim/actionsDue.ts` works out how long until each train needs the signaller: the distance to its next red signal at the average speed RailOS expects of it, plus any stops on the way, with trains about to enter added.
- The panel lists up to 20, soonest first. Clicking one centres the map on it.
- The key is `K`, next to `J` for the log. RailOS uses `D`, which already toggles directions here.

**Look at:** the RailOS rules for which trains to hide. Work it out when the view is sent, not on every step.

## PR 12: Named saves

`lib/db.ts` can already store, list and delete saves. This adds the way to use them.

- A Saves dialog: save as, open, rename, delete. Reached from the status bar in every mode, including Operate, and from the welcome screen.
- A named save is a copy. Work carries on in the autosave, so opening one never changes it.
- Opening one asks before replacing current work, through the existing prompt.

**Look at:** it comes after PRs 6, 8 and 10 so that most changes to the saved session land before people keep long-lived saves.

## PR 13: Select an element, see and edit it

- With the Select tool, a click outlines an element and opens a panel with its type, position, name, speed, length and direction.
- Name, speed and length can be edited there, through the code the Text and Section tools already use, so undo works.
- Outside railway mode, Select still does nothing.

Gradient and electrification from the original sketch are dropped. RailOS has neither.

## PR 14: Change a signal's aspects; Delete key

- Choose 2, 3, 4 or shunt in the panel without replacing the signal, as one undo step. Its name, speed, length and directions stay.
- Delete removes the selected element.

Selecting several elements belongs to M30.

## PR 15: `.ttb` export

- `railway/railos/timetableWriter.ts`, the reverse of the importer, and an option when saving a timetable.
- Anything `.ttb` can't hold gives a warning, never a silent drop.

**Look at:** cell positions match the original `.rly`, so this is for railways that came from RailOS. We have no `.rly` export.
**Tests:** import, export and import again gives the same timetable, for the Lea Valley file and for generated ones. Then open one in RailOS by hand.

## PR 16: Side panels on narrow screens

The timetable editor (34rem) and operate panel (24rem) have fixed widths and squeeze the map. Below a set width they open over it, with a button to hide them.

## PR 17: Step-by-step tutorial

A short guided session on a small ready-made railway: set a route, start the clock, watch a train call, cancel a route. Each step waits for the real action. Reached from the welcome screen.

It comes last so that it teaches the finished controls.

---

## Order

Keep at most three open at once.

1. **Quick wins:** 1, 2, 3, 4. All independent.
2. **Routes and crossings:** 5 first, because it is a live bug. Then 6 and 7, then 8, then 9. 10 can go alongside. Then 10a, then 10b.
3. **Running a session:** 11, 12.
4. **Editing:** 13 then 14. 15 can go alongside.
5. **Finish:** 16, 17.

8 and 9 are the only pair worth stacking. Everything else can branch from `master` once what it depends on has merged.

## Rules for every PR

- One idea, about 250 lines of production code at most, and roughly 10 files. If it grows past that, split it.
- Code that only moves goes in its own commit.
- The description says what to look at first and how to try it, with a screenshot if the screen changes.
- `pnpm test`, `pnpm typecheck`, `pnpm check` and `pnpm guardrails` pass, with no new escape hatches, effects or raw timers.
- **Saved sessions keep working.** A new field in `SimState` gets a default in `snapshot.ts`. PR 6 is the first to add one, so it also adds a session saved by today's build as a test file, and every later PR must still open it.
- Engine PRs extend the interlocking and determinism property tests.
- Update the status table here. When a milestone finishes, update `UPDATED_PLAN.md`.

## Not in this plan

- **The five milestones not started:** train graph, failures, speed restrictions, copy/paste and replay. [PARITY_PLAN.md](PARITY_PLAN.md) covers failures, speed restrictions and copy/paste.
- **The other (new) items** in `UPDATED_PLAN.md` section 3.
