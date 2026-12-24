# RailOS operate mode — behaviour spec for reimplementation

Extracted from the C++ source (`InterfaceUnit.cpp`, `TrainUnit.cpp`, `TrackUnit.cpp` and their headers) at
branch `Post_v2.23.4_Dev`. It covers everything the program does between **Mode → Operate railway** and
**Exit operation**: the clock, the tick loop, route setting, signal aspects, train movement and physics,
timetable execution, signaller control, disruptions, logging and scoring.

It assumes you already have:

* a **railway** (track elements, their connections, lengths, speed limits, location names, preferred
  directions), which is what Track mode and PrefDir mode build, and
* a **timetable** parsed into `TrainDataVector`. See `TIMETABLE-FORMAT.md` for that; this document
  only covers how the parsed timetable is *executed*.

Every non-obvious rule cites the C++ function and line, so the source stays the authority.

Primary source locations:

| Concern | Location |
| --- | --- |
| Mode enums | `InterfaceUnit.h:1016` (`TLevel1Mode`), `:1058` (`TLevel2OperMode`) |
| Enter operate mode | `InterfaceUnit.cpp:2323` `OperateRailwayMenuItemClick` → `:18983` `SetLevel1Mode` case `OperMode` |
| Run / pause | `InterfaceUnit.cpp:2342` `OperateButtonClick`, `:20109` `SetLevel2OperMode` |
| Exit | `InterfaceUnit.cpp:2676` `ExitOperationButtonClick` |
| Master tick (50 ms) | `InterfaceUnit.cpp:10269` `MasterClockTimer` → `:10363` `ClockTimer2` |
| Mouse in operate mode | `InterfaceUnit.cpp:7864` (right button), `:8812` (left button) |
| Train popup commands | `InterfaceUnit.cpp:13847`–`15711` |
| Timed flashes (routes, points, LCs) | `InterfaceUnit.cpp:21412` `FlashingGraphics` |
| Approach locking expiry | `InterfaceUnit.cpp:20295` `ApproachLocking` |
| Train controller tick | `TrainUnit.cpp:10353` `TTrainController::Operate` |
| Per-train tick | `TrainUnit.cpp:687` `TTrain::UpdateTrain` |
| Physics | `TrainUnit.cpp:4112` `TTrain::SetTrainMovementValues` |
| Train spawn | `TrainUnit.cpp:10758` `AddTrain`, `:16694` `CheckStartAllowable`, `:316` `PlotStartPosition` |
| Logging & scoring | `TrainUnit.cpp:5789` `LogAction`, `:17376` `LogActionError`, `:21999` `SendPerformanceSummary` |
| Route building | `TrackUnit.cpp:15581`–`18456` |
| Signal aspects | `TrackUnit.cpp:18595` `FindForwardTargetSignalAttribute`, `:18695` `SetRearwardsSignalsReturnFalseForTrainInRear` |
| Route truncation & locking | `TrackUnit.cpp:18942` `TruncateRoute`, `:21227` `RouteLockingRequired` |
| Train/track data model | `TrainUnit.h:314` `TTrain`, `:750` `TTrainController`, `TrackUnit.h:127` `TTrackElement`, `:1553` `TOneRoute`, `:1685` `TAllRoutes` |
| Tunable constants | `Utilities.h:192`–`212`, `TrackUnit.h:1898`, `GraphicUnit.h:290`–`305` |

---

## 1. Vocabulary

| Term | Meaning |
| --- | --- |
| **Element** | One 16×16 px grid cell of track. Stored in `TrackVector`; indexed by *TV position* (`int`). Has `HLoc`, `VLoc` grid coordinates. |
| **Link / LinkPos** | Each element has up to 4 links (`Link[4]`, values are compass codes 1–9 with 5 unused: 1=NW, 2=N, 3=NE, 4=W, 6=E, 7=SW, 8=S, 9=SE). The *LinkPos* is the array index 0–3. Track `[0]↔[1]` is one path and `[2]↔[3]` is the other (on 2-track elements). |
| **Conn / ConnLinkPos** | `Conn[i]` = TV position of the neighbour through link `i` (−1 if none). `ConnLinkPos[i]` = which LinkPos of the neighbour you arrive at. This is the whole graph. |
| **Config[i]** | Link type: `Connection`, `End` (buffer stop or continuation edge), `Gap`, `Lead`/`Trail` (points), `CrossConn`, `Under`, `Signal`. A signal is a link whose `Config` is `Signal`, so it faces one direction only. |
| **Attribute** | Per-element mutable state. Points: 0 = straight, 1 = diverging. Signals: 0 = red, 1 = yellow, 2 = double yellow, 3 = green. Level crossing: 0 = barriers up (closed to trains), 1 = down (open to trains), 2 = changing. |
| **Points geometry** | LinkPos 0 and 2 are the facing (lead) end, 1 is trailing straight, 3 is trailing diverging. |
| **Continuation** | A railway boundary element where trains enter and leave. |
| **Preferred direction (PrefDir)** | A directed path the railway author marked across elements. Green and blue routes may only follow PrefDirs. |
| **Route** | An ordered list of directed elements (`TPrefDirElement`, each with entry/exit link) that the signaller has set. See §5. |
| **Headcode** | The train's 4-character display label; each character is an 8×8 px tile and the train is drawn as 4 tiles = **2 elements long**. |
| **TT clock** | Simulated timetable time (`TDateTime`, days as a double). Display wraps at 96 h. |

Element types (`TrackUnit.h:66`): `Simple, Crossover, Points, Buffers, Bridge, SignalPost, Continuation,
Platform, GapJump, FootCrossing, Unused, Concourse, Parapet, NamedNonStationLocation, Erase, LevelCrossing`.
Platforms, concourses, parapets, named non-station locations and LCs are *inactive* elements overlaid on
active track. Location naming comes through `ActiveTrackElementName` on the active element underneath.

Per-element runtime fields used by operate mode (`TrackUnit.h:127`):

```ts
interface TrackElement {
  trackType: TrackType;
  hLoc: number; vLoc: number; elementId: string;          // elementId is e.g. "57-N4"
  link: number[4]; config: Config[4]; conn: number[4]; connLinkPos: number[4];
  length01: number; length23: number;                     // metres, default 100
  speedLimit01: number; speedLimit23: number;             // km/h, default 200
  attribute: number;                                      // see table above
  activeTrackElementName: string;                         // timetable location name, "" if none
  stationEntryStopLinkPos: [number, number, number, number]; // LinkPos values where a train front stops
  sigAspect: 'Four' | 'Three' | 'Two' | 'Ground';
  callingOnSet: boolean;                                  // position-light shown
  failed: boolean;                                        // failed points / signal / TSR
  trainIdOnElement: number;                               // -1 if none
  trainIdOnBridge01: number; trainIdOnBridge23: number;   // bridges hold two trains; reused to store
                                                          // original speed limits on failed points/TSRs
}
```

---

## 2. Mode state machine

Two nested enums:

```
Level1Mode:      BaseMode | TrackMode | PrefDirMode | OperMode | RestartSessionOperMode | TimetableMode
Level2OperMode:  NoOperMode | PreStart | Operating | Paused
```

`RestartSessionOperMode` is transient: it is set when a session file loads, does its setup, then sets
`Level1Mode = OperMode`. `Level2OperMode` comes out of the session file (`PreStart` or `Paused`).

```
           Mode→Operate                    Run (R)                 Pause (P)
BaseMode ───────────────▶ OperMode/PreStart ───────▶ Operating ◀──────────▶ Paused
    ▲                           │                       │                    │
    └──────── Exit (Esc) ───────┴───────────────────────┴────────────────────┘
```

The single Run/Pause button toggles: from `NoOperMode | PreStart | Paused` it goes to `Operating`,
otherwise to `Paused` (`InterfaceUnit.cpp:2342`).

### 2.1 Entering operate mode (`SetLevel1Mode` case `OperMode`, `InterfaceUnit.cpp:18983`)

Preconditions (enforced by menu enablement): a railway and a validated timetable are loaded.

1. `TTrain::NextTrainID = 0`, `AllRoutes->NextRouteID = 0` (`:2329`).
2. `Level2OperMode = PreStart`.
3. Build `SimpleVector` — TV positions of every `Simple` element; used for TSR selection (§9.4).
4. Default route type: if any PrefDirs exist, use **preferred + consecutive signals** (green); otherwise
   **unrestricted** (red).
5. Clock: `TTClockSpeed = 1`, `TTClockTime = RestartTime = TimetableStartTime`,
   `LastSessionSaveTTClockTime = LastTSRCheckTime = TTClockTime`.
6. Open a new performance log file named
   `Performance logs/Log dd-mm-yyyy hh.nn.ss; <RailwayTitle>; <TimetableTitle>.txt`. Write header lines
   `Performance Log:`, `Railway: …`, `Timetable: …`, `Start Time: hh:nn`, then one line each for the
   selected delay mode and failure mode (§9).
7. Zero every performance counter (§10.3).
8. Clear `ContinuationAutoSigVector` and `LockedRouteVector`.
9. UI: show Operating panel; disable Mode/File/Edit menus; enable Image menu, Delay menu, Failure menu;
   show the **MTBF** edit box (editable only in PreStart) and **Preset auto-sig routes** button (enabled
   only if PrefDirs exist); hide Calling-on button (it appears once running).
10. Seed the Actions Due list with hint text (§11).
11. Full redraw.

Trains are **not** introduced in PreStart. The clock does not advance. The user may set routes, change
points and preset auto-signal routes; route and point flash durations are **zero** in PreStart, so the
change is immediate (`:8972`, `:9350`).

### 2.2 Operating ↔ Paused (`SetLevel2OperMode`, `InterfaceUnit.cpp:20109`)

On every call: show Delay and Failure menus, show Calling-on button, hide Preset button.

**→ Operating**

* Run button shows the pause glyph; disable TT clock adjust.
* If the speed changed since the pause, log `hh:mm:ss: Timetable clock speed changed to <twice|four times|…|normal>`.
* If the clock was advanced during the pause by ≥ 30 s, log
  `hh:mm:ss: Timetable clock incremented by Xh Ym`.
* MTBF box becomes read-only (and hidden if MTBF is 0). `MTBFHours = AvHoursIntValue / TTClockSpeed`.
* `BaseTime = now()` (real wall-clock) — the clock resumes from `RestartTime`.

**→ Paused**

* Run glyph; enable TT clock adjust; disable route buttons; info caption "PAUSED".
* `RestartTime = TTClockTime`; remember `PauseEntryRestartTime` and `PauseEntryTTClockSpeed` (used by
  the "changed" log messages above and by the adjust panel's Reset).

### 2.3 Exiting (`ExitOperationButtonClick`, `InterfaceUnit.cpp:2676`)

1. If more than 300 TT-seconds have passed since the last session save, confirm
   "the session will be lost if it hasn't been saved" (clock stopped while the dialog is up).
2. `ResetSignals`: every signal to red, failures and calling-on lights cleared. `ResetPoints`: failed
   points only are set straight, un-failed, and get their speed limits back (other points keep their
   setting). `ResetTSRs`: restore TSR speed limits.
3. Write the performance summary (§10.4) to the log file and close it.
4. Unplot all trains, then `FinishedOperation`: delete every train and set every timetable repeat back to
   `RunningEntry = NotStarted, TrainID = -1, EventReported = NoEvent`. Clear the 10 warning lines.
5. Clear all routes, locked routes and continuation auto-sig entries; hide the log and Actions Due windows.
6. `Level1Mode = BaseMode`.

---

## 3. Clock model

```
if (!StopTTClockFlag && Level2OperMode == Operating)
    TTClockTime = RestartTime + TTClockSpeed * (now() - BaseTime)      // MasterClockTimer, :10301
```

* `RestartTime` = TT time when the clock last stopped. `BaseTime` = real time when it last restarted.
* **Every** "stop the clock briefly" pattern is the same three steps, and you will need it everywhere a
  modal dialog or long operation happens:
  ```
  StopTTClockFlag = true;  RestartTime = TTClockTime;
  …show dialog / do slow work…
  BaseTime = now();        StopTTClockFlag = false;
  ```
  `StopTTClockMessage(msg)` (`TrainUnit.cpp:17810`) wraps that around a message box. It is used for
  nearly every user-facing rejection ("Can't start a route on a train", etc.).
* The clock also stops while the mouse hovers over any non-empty warning line, or while the Skip-actions
  or Reminder list boxes are visible (`ClockTimer2`, `:10739`).
* Speeds: ×1/16, ×1/8, ×1/4, ×1/2, ×1, ×2, ×4, ×8, ×16. Changing speed rescales
  `MTBFHours = AvHoursIntValue / TTClockSpeed`.
* Clock adjust panel (only when Paused or PreStart, `:16900`): speed buttons; **+1h, +10m, +1m** add to
  `RestartTime` and set `TTClockTime = RestartTime`; **Reset** restores the pause-entry time and speed.
  Closing with changes shows a "you may wish to save a session" notice.
* Display format `Format96HHMMSS` (`Utilities.cpp:814`): hours = `floor((t + 0.000006) * 24) mod 96`,
  then `:nn:ss`. The +0.000006 (~0.5 s) avoids showing `05:59:59` for an exact `06:00:00`.
* Durations for route/point/LC flashes are measured against **TT time**, but are scaled by
  `min(1, TTClockSpeed)` when set, so at slow speeds they take the same *real* time as at ×1.

Tick cadence: `MasterClock` is a 50 ms timer. Derived counters inside `MasterClockTimer`/`ClockTimer2`:

| Counter | Period | Use |
| --- | --- | --- |
| `LCResetCounter` | 20 ticks = 1 s | auto-raise LC barriers, store Actions Due window position |
| `WarningFlashCount` / `WarningFlash` | toggles every 5 ticks = 250 ms | all flashing graphics |
| `OpTimeToActUpdateCounter` | 100 ticks = 5 s | recompute Actions Due times |
| `RandomFailureCounter` | 1060 ticks = 53 s | train-failure lottery (§9.2) |
| `UpdateCounter` (per train) | 100 calls | throttles split-length re-checks |

A re-entrancy guard (`Clock2Stopped`) skips a tick if the previous one hasn't finished. Real timers drift
by 20–30 %, which is harmless because the TT clock is derived from wall-clock time, not tick counts.

---

## 4. The tick (`ClockTimer2`, `InterfaceUnit.cpp:10363`)

Run in this order every 50 ms. Order matters where noted.

1. `Now = TTClockTime`.
2. **Repair infrastructure** (not when Paused or clock stopped): for each of `FailedPointsVector`,
   `FailedSignalsVector`, `TSRVector`, repair at most **one** entry whose `RepairTime < Now` (§9.3).
3. **TSR lottery** once per TT minute (not PreStart/Paused) — §9.4.
4. Update the displayed clock.
5. Advance counters (§3).
6. Handle deferred session save/load flags.
7. **Auto-raise level crossings** (Operating or PreStart, once per second): for each crossing in
   `BarriersDownVector` that is not manual: if no route is set across it and no train is on it, start
   raising it (move to `ChangingLCVector` with `BarrierState = Raising`, duration
   `LevelCrossingBarrierUpFlashDuration`). Before doing so add the excess-down time to `ExcessLCDownMins`:
   `excess = Now − StartTime − (ReducedTimePenalty ? 3 min : 0)`, if positive. `ReducedTimePenalty` is set
   once a train has been seen on the crossing.
8. **Remove orphan single-element routes** (Operating, not while a route is flashing): any route of
   length 1 is removed unless it is the start of the route being built, or it links two auto-sig routes
   with no train on the element behind it (`:10700`).
9. Stop the clock while hovering a warning (§3).
10. **`TrainController->Operate()`** if Operating (§7). *Must* come after step 8 because
    `CallingOnAllowed` may set a route from a stop signal. If Paused/PreStart, just refresh Actions Due
    times every 5 s.
11. Zoomed-out train plotting; flash any manual LC left down with no route or train.
12. Every 250 ms (when `WarningFlashCount == 0` and clock running): **`FlashingGraphics(Now)`** (§5.6) and
    the left-hand warning icons (§12).
13. If `RebuildRailwayFlag`, full redraw.
14. **`ApproachLocking(Now)`** (§5.9).
15. **`ContinuationAutoSignals(Now)`** (§5.10).
16. Hover info panel for track / train status / train timetable.
17. If a route is being built and a *moving* train has reached the route-start element, abandon the build.

---

## 5. Routes and signalling

### 5.1 Route types

Selected by the four/five route buttons (`InterfaceUnit.cpp:2367`–`2576`). Each button sets three flags:

| Button | Key | Colour | `AutoSigsFlag` | `PreferredRoute` | `ConsecSignalsRoute` |
| --- | --- | --- | --- | --- | --- |
| Automatic signals, consecutive | 1 | blue | true | true | true |
| Preferred, consecutive | 2 | green | false | true | true |
| Unrestricted | 3 | red | false | false | false |
| Automatic signals, non-consecutive | 4 | blue | true | true | false |
| Preferred, non-consecutive | 5 | green | false | true | false |

Without PrefDirs only Unrestricted is available. "Consecutive" means the end you click must be the
**next** signal along the PrefDir; the search fails if it passes another facing signal
(`SearchForPreferredRoute`, `TrackUnit.cpp:16286`). Non-consecutive lets one click span several signals.

Semantics once set:

* **Red (unrestricted)**: any connected track, start/end on any plain element (not points, bridge,
  crossover). Elements are removed from the route as the train passes. Signals in it are set by the
  aspect algorithm like any other.
* **Green (preferred)**: must follow PrefDirs; start/end on a signal, buffer or continuation. Removed as
  the train passes.
* **Blue (automatic signals)**: as green, but **stays set** after trains pass; signals behind each train
  step back up automatically (§5.8). Cannot start or end at buffers; cannot pass through a level crossing.

A route is stored as a `TOneRoute` with a `PrefDirVector` of `TPrefDirElement`s, each carrying
`TrackVectorPosition`, `ELink/ELinkPos`, `XLink/XLinkPos`, `AutoSignals`, `PrefDirRoute`. `AllRoutes`
holds all routes plus `Route2MultiMap: (H,V) → (routeIndex, elementIndex)` (max 2 entries per cell, for
bridges). Route indices shift down when a route is removed, so keep `RouteID` for stable identity.

### 5.2 Setting a route — interaction

Left-click in Operating or PreStart (`InterfaceUnit.cpp:8970`); Paused disallows route setting.

```
RouteMode: None → RouteNotStarted ─click start─▶ RouteContinuing ─click end─▶ (flash) ─▶ committed
                         ▲                                │ right-click anywhere
                         └────────────────────────────────┘ (abandon)
```

First click (`RouteNotStarted`), in priority order:

1. **Points** not in a route, nothing else flashing → manual point change (§5.11).
2. **Level crossing** not changing → manual LC raise/lower (§5.12).
3. Otherwise → route start: `GetPreferredRouteStartElement` (green/blue) or
   `GetNonPreferredRouteStartElement` (red). On success place the start marker and set
   `RouteMode = RouteContinuing`, caption "Select next route location".

Start rejections (each a `StopTTClockMessage`): not a signal/buffer/continuation (green/blue);
points/bridge/crossover (red); on a level crossing; on a train; on a locked route; within or at the start
of an existing route; no forward connection; adjacent to the start of another route; adjacent to the
end of an existing route; blue from buffers; PrefDir mismatch.

Second click (`RouteContinuing`): stop clock, hourglass, call `GetNextPreferredRouteElement` /
`GetNextNonPreferredRouteElement`. These run a recursive depth-first search (both branches at every
facing point) from the start to the clicked element, filling `SearchVector`. Search limits:
`RouteSearchLimit = 200000` elements total, `RouteSearchLimitOneLeg = 600`.

End rejections: on a level crossing; points/bridge/crossover; on a train; same as start; within or at
the end of an existing route; adjacent to the start or end of an existing route; route would loop back
on itself; too far ahead; blue into buffers; consecutive-signal violation; plus `RouteFailMessage` from
the search (fouled diagonal, train on path, existing route in the way, PrefDir mismatch, etc.).

Search rules worth copying:

* Each step must not already be in `SearchVector` (except the other track of a bridge), not in an
  existing route (except the other track of a bridge, or the start of the route you are joining), and not
  occupied by a train (same bridge exception).
* **Fouled diagonals**: two diagonal tracks crossing at a cell corner without sharing an element. A route
  may not cross a diagonal occupied by another route or train (`DiagonalFouledByRouteOrTrain`).
* If the clicked end is the **start of an existing route**, the new route links onto it
  (`ReqPosRouteID`). If you started at the **end** of an existing route, you are extending it
  (`StartSelectionRouteID`).
* `PointsToBeChanged` reports whether any points must move, and gives each point that has to move a
  failure chance (§9.3). A failed point aborts the route with "Points at X failed".

### 5.3 Flash then commit

On a successful search (`InterfaceUnit.cpp:9340`):

```
RouteFlashFlag = true
RouteFlashDuration = PreStart ? 0 : (PointsChanged ? PointsDelay 2.5 s : SignalsDelay 0.5 s) × min(1, speed)
RouteFlashStartTime = TTClockTime
```

`FlashingGraphics` alternates the route overlay every 250 ms. If a moving train arrives on any element
of the flashing route, abandon it (`MovingTrainPresentOnFlashingRoute`). When the duration elapses,
stop the clock and call `ConvertAndAdd{Preferred,NonPreferred}RouteSearchVector`
(`TrackUnit.cpp:16943`, `:18298`), which:

1. Merges with linked routes of the **same kind** (blue with blue, non-blue with non-blue) into one
   route, and keeps a link to routes of the other kind as a separate linked route. Locked sections on
   a merged route are carried across.
2. `SetRoutePoints`: for each point in the route, attribute 0 if it uses LinkPos 1, 1 if it uses
   LinkPos 3.
3. `SetRouteSignals` (§5.5).
4. `SetLCChangeValues`: start lowering any level crossings on the route (§5.12).

Then the Actions Due panel is refreshed immediately and the screen redrawn.

### 5.4 Preset auto-signal routes (PreStart only, key A)

`PresetAutoSigRoutesButtonClick` (`InterfaceUnit.cpp:17265`): for each start/end pair returned by
`EveryPrefDir->GetStartAndEndPrefDirElements`, build and commit a blue consecutive-signal route with no
flashing. Shows "No presettable automatic signal routes are available" if there are none.

### 5.5 Signal aspect algorithm

Signals carry `Attribute` 0–3 (red, Y, YY, G). Two-aspect and three-aspect heads just display a subset.
**Ground signals** show proceed/stop and do not add an aspect step.

`TAllRoutes::SetAllRearwardsSignals(attr, route, startPos)` → for that route and then each linked
route behind it, `SetRearwardsSignalsReturnFalseForTrainInRear` (`TrackUnit.cpp:18695`):

**Step 1 — target aspect (forward look)**, unless a train or closed LC lies between `startPos` and
the route end, or a truncation is in progress. Walk forward from `startPos + 1`, following linked forward
routes, with `FindForwardTargetSignalAttribute` (`:18595`):

| Found first | Resulting attr for the first signal behind |
| --- | --- |
| a train | 0 |
| buffers at route end | 1 (buffers count as a red signal) |
| continuation at route end | 3 (outside world assumed clear), *or* the route's `AccessNumber` if a train recently exited there (§5.10) |
| LC with barriers not down | 0 |
| forward-facing signal with aspect *a* | `min(3, a + 1)`; for a ground signal with *a* > 0 use `a` |
| route end with nothing linked | 0 |
| a linked forward route | continue into it |

**Step 2 — walk backwards** from `startPos` to element 0:

* If a train is on the element (checking the right track of a bridge): **stop and return false** (the
  caller then stops setting further routes behind).
* If an LC on the element is not down: `attr = 0`.
* If the element's exit link is a signal:
  * If the element is in a **locked** route section: `attr = 0` and keep it 0 for the next signal too.
  * If the signal has **failed**: `attr = 0`.
  * Set `signal.Attribute = min(attr, 3)`; redraw.
  * Then increment `attr` (max 3), except when the signal is a ground signal with `attr > 0`, or when
    the locked-route rule applies.
  * When truncating an unrestricted route, skip the signal at the truncation point itself.

`SetRouteSignals` (called after a route commits, or when a train is added onto a route) just calls
`SetAllRearwardsSignals(0, route, lastIndex)`.

When a train's **front** passes a signal facing its direction of travel, that signal goes to 0
immediately (`UpdateTrain`, `TrainUnit.cpp:2044`). When the train's **rear** leaves a signal on a blue
route (and that signal isn't locked), `SetTrailingSignalsOnAutoSigsRoute` recalculates aspects behind it
(§5.8).

### 5.6 Route removal by trains

On green/red routes, when the train moves fully onto an element (`Straddle == LeadMidLag` branch of
`UpdateTrain`), every route element under Lead, Mid and Lag is removed (matching the train's entry link
on that element, so the *other* track of a bridge stays). Blue route elements are never removed by
trains.

**Wrong-end entry** (`CheckAndCancelRouteForWrongEndEntry`, `TrainUnit.cpp:3874`): when a train's lead
element is about to enter a route somewhere other than its start, or occupies the other track of a
point/crossover that is in a route, that route is **force-cancelled**. It is logged as
`RouteForceCancelled` unless it is a stub of ≤ 2 elements (the cancel still happens).

### 5.7 Route cancel and truncate

Route-cancel button (key C) sets `RouteCancelFlag`; then **right-click** an element in a route →
`SearchAllRoutesAndTruncate` → `TOneRoute::TruncateRoute` (`TrackUnit.cpp:18942`). The click table
from the source:

| Click | Route | Signal position | Result |
| --- | --- | --- | --- |
| element after a signal | any | mid-route | **back-truncate**: remove from here to the end |
| element after a signal | any | start of route | rejected (would leave a single element) |
| element before a signal | any | mid-route | **front-truncate**: remove from the start to here |
| element before a signal | any | end of route | rejected |
| a signal | any | mid-route, next signal isn't the end | **next-signal truncate**: remove just to the next signal |
| a signal | any | mid-route, next signal is the end / no later signal | back-truncate |
| a signal | green/blue | end of route | rejected (invalid element) |
| a signal | red | end of route | remove last element only |
| start of route | any | — | **full truncate** (whole route) |
| end of route (not a signal) | green/blue | — | rejected |
| end of route (any) | red | — | remove last element only |

Further rejections: a bridge; leaving a single element; leaving points/bridge/crossover as the last
element (red); green/blue truncation that doesn't leave a signal at the end; route contains an LC that
is changing; route already contains a locked section.

After removal, signals are reset with `SetAllRearwardsSignals(0, …)` from the new end, so the new last
signal shows red.

### 5.8 Approach locking

Before truncating, `RouteLockingRequired` (`TrackUnit.cpp:21227`) checks whether a **moving train is
within 3 signals behind** the truncation point (following linked rear routes). It is not required if the
first signal back is already red. It is also required when a moving train occupies the part of the route
being removed.

If required, a Yes/No dialog: *"Moving train approaching or occupying route, YES to lock route (2 minutes
to release), NO to cancel"*. On Yes, push to `LockedRouteVector`:

```ts
{ routeNumber, rearTrackVectorPosition /*first element to remove*/, lastTrackVectorPosition,
  lastXLinkPos, lockStartTime: TTClockTime }
```

and set signals behind to red. The route elements stay but are drawn with a locked marker. Next-signal
truncation is not allowed while locking is required.

`ApproachLocking` (`InterfaceUnit.cpp:20295`), every tick, newest first: if the locked route's last
element is no longer in a route (a train ran over it from the wrong end), drop the lock. Otherwise, once
`Now − lockStartTime > 120 s` (TT time), remove route elements from the end back to and including
`rearTrackVectorPosition`, stopping early if a train already removed an earlier one. If the route was
blue, call `ReclaimSignalsForNonAutoSigRoutes`. Then drop the lock and redraw.

Locked elements also block: starting a route on them, adding a train on them (`FailCreateLockedRoute` /
`FailEnterLockedRoute`), and truncating a route that contains them.

### 5.9 Auto-signal routes behind trains

When a train's rear leaves a signal element on a blue route that isn't locked,
`SetTrailingSignalsOnAutoSigsRoute` sets the signals in that route and all linked rear routes using the
§5.5 algorithm starting at that signal with attr 0. A train in the current route stops the walk at that
train; a train in a linked rear route stops it entirely.

### 5.10 Trains leaving at a continuation on a blue route

The real world beyond the boundary is simulated by stepping the last signals up over time
(`UpdateTrain`, `TrainUnit.cpp:1941`). When the train's rear leaves the continuation:

1. Walk back from the continuation summing element lengths until a signal, a point, or 1200 m.
2. `firstDistance = cumDistance ≥ 1200 ? 100 : max(100, 1200 − cumDistance)` (metres).
3. If `ExitSpeedFull > 20 km/h`:
   `d1 = 3.6 × firstDistance / v`, `d2 = d1 + 4320 / v`, `d3 = d2 + 4320 / v` (seconds; 4320 = 3.6 × 1200).
   Otherwise `d1, d2, d3 = 60, 120, 180`.
4. Push `{routeNumber, d1, d2, d3, accessNumber: 0, passoutTime: Now}` into
   `ContinuationAutoSigVector`, replacing any entry for the same route.

`ContinuationAutoSignals` (`InterfaceUnit.cpp:20365`), every tick: skip entries whose continuation
element is in a locked route; when `Now − passoutTime` exceeds `d1`, `d2`, `d3` in turn, increment
`accessNumber` and call `SetTrailingSignalsOnContinuationRoute(route, accessNumber−1)` (red→Y→YY→G at
the last signal before the boundary). Remove entries once `accessNumber > 2`.

### 5.11 Manual points

Left-click points that are not in a route, while nothing is flashing (`InterfaceUnit.cpp:8996`):

* Refuse if a train is on it.
* Find a **matching point** (the other half of a crossover, joined at diverging legs with identical
  attributes). If it is in a route, refuse. Both change together.
* Failed points can't change (message).
* Otherwise each point that changes gets a failure roll (§9.3); failures leave it unchanged and failed.
* Flash for `PointsDelay × min(1, speed)` (0 in PreStart), then `Attribute = 1 − Attribute` on both and
  redraw. Abort the flash if a train arrives on either point.

### 5.12 Level crossings

* **Automatic**: when a route containing an LC commits, `SetLCChangeValues` starts lowering it:
  `ChangingLCVector.push({…, BarrierState: Lowering, StartTime: Now, ChangeDuration:
  LevelCrossingBarrierDownFlashDuration})` and sets attribute 2. The duration is 30 s × min(1, speed),
  or 0 in PreStart. Signals protecting the LC stay red while it is not down (§5.5).
* When the flash ends (`FlashingGraphics`): lowering → attribute 1, move to `BarriersDownVector` with
  `StartTime = Now`, and re-run `SetRouteSignals` on the route over it; raising → attribute 0 and remove.
* **Auto-raise** happens in the tick (§4 step 7): raise duration 10 s.
* **Manual** (left-click an LC that isn't changing): if down, manually closed and no route or train on
  it, start raising it (with the same excess-time accounting); if up, start lowering it with
  `TypeOfRoute = 2` (manual). The first manual lower shows a one-time message. Manual LCs are never
  auto-raised, and flash in zoom-out as a reminder while down with no route or train.
* A train that reaches an LC element that isn't fully down at speed > 1 km/h **crashes**
  (`FailLevelCrossingCrash`, `TrainUnit.cpp:903`).

### 5.13 Calling on

In timetable mode, every tick each train runs `CallingOnAllowed` (`TrainUnit.cpp:5414`). If all of the
following hold, `CallingOnFlag = true` and the train turns magenta:

* stopped at a red signal, not at a location; timetable not finished; not crashed, derailed, SPAD'd,
  failed or unpowered; no train directly in front;
* within 4 km ahead there is a platform at the train's next stop location, reachable with no further
  facing signals, with points already set for the direct path;
* any train already there is facing appropriately and is held (`Fjo`, `jbo`, `cdt`, `Frh`, or under
  signaller control), not exiting at a continuation;
* a train in front is what prevents the stop signal clearing; no conflicting route is set into the
  platform.

The user then presses **Calling-on** (key O) and left-clicks the stop signal. The signal shows position
lights (`CallingOnSet`), and if no route or part-route is set yet, an **unrestricted route is set to the
first platform element** with no flashing. The train is limited to `CallOnMaxSpeed = 30 km/h` and,
having arrived, will not restart until `ClearToNextSignal` reports the line clear to the next signal.

---

## 6. Trains

### 6.1 Train state

The important `TTrain` fields (`TrainUnit.h:314`):

```ts
interface Train {
  trainId: number;                // NextTrainID++, reset to 0 on entering operate mode
  headCode: string; description: string;
  trainDataEntry: ServiceEntry;   // from the timetable
  actionPtr: number;              // index into trainDataEntry.actionVector — the "next" action
  repeatNumber: number; incrementalMinutes: number; incrementalDigits: number;
  mode: 'Timetable' | 'Signaller';

  // position: two (or three while straddling) consecutive elements
  lead: number; leadEntry: number; leadExit: number;
  mid:  number; midEntry:  number; midExit:  number;
  lag:  number; lagEntry:  number; lagExit:  number;
  straddle: 'MidLag' | 'LeadMidLag' | 'LeadMid';

  // physics (speeds km/h, brake m/s², power W, mass kg)
  mass: number; powerAtRail: number; originalPowerAtRail: number;
  aValue: number;                 // sqrt(2 * powerAtRail / mass)
  maxBrakeRate: number; brakeRate: number;
  coastingBrakeRate: 0.03;
  signallerStopBrakeRate: number;
  maxRunningSpeed: number; timetableMaxRunningSpeed: number; signallerMaxSpeed: number;
  entrySpeed: number; exitSpeedHalf: number; exitSpeedFull: number; maxExitSpeed: number;
  entryTime: TT; exitTimeHalf: TT; exitTimeFull: TT;

  // station handling
  releaseTime: TT; trsTime: TT; lastActionTime: TT; actualArrivalTime: TT;
  arrivalMinDwellTime: number /*s, default 30*/; departureTimeSet: boolean;

  // stop/status flags — see 6.6
  crashed, derailed, derailPending, stoppedAtBuffers, stoppedAtSignal, stoppedAtLocation,
  signallerStopped, stoppedAfterSPAD, stoppedForTrainInFront, stoppedWithoutPower,
  trainInFront, notInService, spadFlag, allowedToPassRedSignal, callingOnFlag, beingCalledOn,
  signallerStoppingFlag, stepForwardFlag, trainFailed, trainFailurePending,
  timetableFinished, trainGone, signallerRemoved, joinedOtherTrainFlag,
  holdAtLocationInTTMode, treatPassAsTimeLocDeparture: boolean;

  // random delay bookkeeping (§9.1)
  delayedRandMins: number; newDelay: number; cumulativeDelayedRandMinsOneTrain: number;

  backgroundColour: Colour;       // drives warnings — see 6.7
  opTimeToAct: number;            // minutes, for the Actions Due panel; -1 = don't show
}
```

`Stopped()` is the OR of `crashed, derailed, stoppedAtBuffers, stoppedAtSignal, stoppedAtLocation,
signallerStopped, stoppedAfterSPAD, stoppedForTrainInFront, stoppedWithoutPower, notInService,
treatPassAsTimeLocDeparture`.

### 6.2 Introduction (`TTrainController::Operate` top half, `TrainUnit.cpp:10353`)

Skipped entirely while a route or point is flashing. For each timetable service:

* **`Snt`** (start new train): for each repeat `y` with `RunningEntry == NotStarted`, in order, stop at
  the first whose repeat time (`EventTime + y × repeatMinutes`) is in the future. Otherwise `AddTrain`
  with headcode advanced by `y × incrementalDigits`. On success mark `Running` and record the TrainID. If
  it failed because the entry was blocked (`FailTrainEntry`), stop trying later repeats this tick.
* **`Snt-sh`** (shuttle start): only repeat 0 is introduced here; shuttle repeats re-use the same train.
* `Sfs`, `Sns`, `Sns-fsh`, `Sns-sh` don't introduce trains here — the train already exists (split,
  new service, shuttle).

`AddTrain` (`TrainUnit.cpp:10758`):

1. Work out the rear element's exit link toward the front element.
2. `CheckStartAllowable` (`:16694`) — fails, and logs once per repeat (tracked by
   `EventReported`), if: front or rear is in a locked route; a train is on either element (on bridges,
   the specific track); points are set against the start position; or, for a continuation entry, a route
   is set *against* the entry (`FailEntryRouteSetAgainst`). Failure events: `FailTrainEntry` /
   `FailCreateTrain` / `FailCreateLockedRoute` / `FailEnterLockedRoute` / `FailCreatePoints`.
3. Clamp `maxRunningSpeed` and `signallerSpeed` to ≥ 10 km/h. Construct the train.
4. If the entry is flagged signaller-control: `mode = Signaller`, `timetableFinished = true`,
   `maxRunningSpeed = min(max, signallerSpeed)`, and stopped if start speed is 0.
5. Place it with `PlotStartPosition` (§6.3) and log:
   * located start (has a location name) → `StoppedAtLocation`, pale green, log `created at <loc>`;
   * at a continuation → log `entered railway at <loc>`;
   * elsewhere → log `created at <loc>`.
   Then advance `actionPtr` (unless signaller control) and set `lastActionTime = Now`.
6. Cancel any wrong-direction route under it (§5.6).
7. If it starts on a blue route, set signals behind it with `SetAllRearwardsSignals` from its position.
   If it starts on a red/green route, erase that route from its start up to the train and re-set the
   signals of any blue route linked behind.

### 6.3 Position model and placement

The train is **2 elements long** and moves in half-element steps:

| `Straddle` | Occupies | Headcode tiles |
| --- | --- | --- |
| `LeadMid` | fully on Lead and Mid | [0],[1] on Lead; [2],[3] on Mid |
| `LeadMidLag` | front half on Lead, all of Mid, rear half on Lag | [0] on Lead; [1],[2] on Mid; [3] on Lag |
| `MidLag` | transient: just shifted, about to move half onto a new Lead | — |

`PlotStartPosition` (`TrainUnit.cpp:316`):

* **Continuation entry**: `lag = mid = −1`, `lead = continuation`, `straddle = MidLag`; nothing is drawn
  yet, but the continuation's `trainIdOnElement` is claimed so no other train enters. Entry speed =
  `min(startSpeed, element speed limit, maxRunningSpeed)`; compute movement values for the continuation
  element; if the train then needs to brake harder than half-rate, reduce the entry speed to
  `sqrt(maxExit² + 3.6²·maxBrake·length)` and recompute.
* **Elsewhere**: `mid = rear element`, `lead = front element`, `straddle = LeadMid`. If facing buffers at
  the lead, start stopped. If start speed is 0 and power is ~0, `stoppedWithoutPower`. Otherwise compute
  movement values for the element *beyond* lead with the same entry-speed safety clamp.
* Headcode orientation: if the lead's entry link is 1, 2, 4 or 7 (`LowEntryValue`), reverse the four
  characters so the code always reads left→right / top→bottom. Tile [0] — the front — is drawn in red
  (timetable mode) or blue (signaller mode).

### 6.4 Per-train tick (`UpdateTrain`, `TrainUnit.cpp:687`)

Called for every train each tick while Operating. The order below is the order in the source; returns
are early exits.

1. **Failure lottery** (§9.2) may set `trainFailurePending`.
2. If **crashed or derailed**: `opTimeToAct = 0`; return.
3. Colour refreshes: train in front → lavender; signaller-stopped → caramel; not stopped → grey.
4. **Buffers**: if `LeadMid` and lead is buffers: crash if `exitSpeedFull > 1` (`FailBufferCrash`),
   else `stoppedAtBuffers` (unless already at a location or unpowered).
5. **Level crossing crash**: if `LeadMid`, lead is an LC not fully down, and `exitSpeedFull > 1`.
6. `holdAtLocationInTTMode` = timetable mode && stopped at location && the current action is a command
   (not a plain arrival/departure).
7. **Set departure time** once after arrival (§6.5).
8. Every 5 s recompute `opTimeToAct` (§11).
9. **Execute at-location commands** if held, when `Now ≥ action time` and `Now ≥ lastActionTime + 30 s`
   (§6.8). `fsp`/`rsp` return immediately after because they add a train to the vector.
10. **Unexpected buffers** (timetable mode): stopped at buffers whose location ≠ the expected location →
    cyan, `FailUnexpectedBuffers` once; return. At the right location but unable to depart after release
    time → `FailBuffersPreventingStart`; return.
11. Look at the element beyond lead (`next`):
    * timetable mode: run `CallingOnAllowed` (§5.13);
    * if `stoppedAtSignal` and the signal ahead is now off (`attribute > 0`) or the train is allowed past:
      clear it, grey, `entrySpeed = 0`, `entryTime = Now`, recompute movement for `next`;
    * `trainInFront` = another train on `next` (that track);
    * if stopped for a train in front (or called-on and arrived) and `ClearToNextSignal`: clear and
      restart.
12. If stopped and a failure is pending → `TrainHasFailed`; return.
13. **Station departure** (timetable mode, at location, not at buffers, not held, not failed) — §6.5.
14. **Wait for time**: if `LeadMidLag` and `Now < exitTimeFull`, return. If `LeadMid` and
    `Now < exitTimeHalf`, return.
15. Signaller mode heading out at a continuation can't stop: clear stop/step flags.
16. If `Stopped()`: handle pending failure; `brakeRate = 0`; return.
17. **Ready to move.** If `LeadMid` and the signal beyond lead is red, not called on, not permitted, and
    `exitSpeedHalf > 1` → `spadFlag = true`.
18. Signaller mode & `LeadMidLag`: `trainInFront` check for the element beyond.
19. If `LeadMid` and `spadFlag` and the signal ahead is red → log `FailSPAD`, yellow background.
20. **If `LeadMidLag`** (about to move fully onto Lead+Mid):
    * SPAD: if `exitSpeedFull == 0` → `stoppedAfterSPAD`.
    * Signaller stop/step: if `exitSpeedFull == 0` → `signallerStopped`, log `stopped on signaller
      instruction at <loc>`.
    * Work out `next` beyond lead (respecting point attribute); `entryTime = Now`,
      `entrySpeed = exitSpeedFull`. If unpowered and slow → `stoppedWithoutPower`.
    * If `next` is a red signal and `exitSpeedFull < 1` and not at a location → `stoppedAtSignal`, green.
    * If not stopped, **`SetTrainMovementValues(next)`** (or on the lead/mid/lag continuation if exiting).
    * Remove red/green route elements under Lead, Mid and Lag (§5.6).
    * If lag exists: clear the lag's train ID. If the lag is the exit continuation: `trainGone = true`,
      register the continuation auto-sig entry if on a blue route (§5.10), return.
    * If lead's exit link is a signal: set it red; roll for **signal failure** (§9.3); clear
      `callingOnSet`; redraw.
    * If lag's exit link is a signal on a blue route: recalc trailing signals (§5.9). A signal on the
      lead facing the other way is redrawn red.
21. **If `LeadMid`** (about to move half onto a new element):
    * `allowedToPassRedSignal = false`.
    * If `derailPending`: `derailed = true`, red, `FailDerailed`; return.
    * Shift: `lag ← mid`, `mid ← lead`, `straddle = MidLag`.
    * If the old lead was an exit continuation, `lead = −1`; else `GetLeadElement` (§6.4.1) and check
      wrong-end route entry. If now `Stopped()`, return.
22. Redraw: restore the background under the old rear tile, shift tile arrays, re-orient the headcode,
    and draw the new positions.
23. **Train collision**: entering a new lead (`MidLag`) whose `trainIdOnElement` is another train,
    unless it's a bridge and the other train is on the other track → both trains `crashed`
    (`FailCrashed`, counted twice). Also crash if the move crosses a **fouled diagonal** occupied by
    another train.
24. **Station stop / pass detection** (timetable mode, `LeadMidLag`, not finished): see §6.5.
25. Advance `straddle`: `MidLag → LeadMidLag`, `LeadMidLag → LeadMid`.
26. If a failure is pending → `TrainHasFailed`.

#### 6.4.1 `GetLeadElement` and derailment (`TrainUnit.cpp:3026`)

`lead = mid.conn[midExit]`, `leadEntry = mid.connLinkPos[midExit]`. On a non-point element, the exit
is the opposite link (0↔1, 2↔3). On points:

| Enter at | Attribute 0 (straight) | Attribute 1 (diverging) |
| --- | --- | --- |
| 0 or 2 (facing) | exit 1 | exit 3 |
| 1 (trailing straight) | exit 0 | exit 0, **derailPending** |
| 3 (trailing diverging) | exit 0, **derailPending** | exit 0 |

A trailing move through points set the other way derails the train when it is fully on the point (the
next `LeadMid` step).

### 6.5 Stations: arrival, dwell, departure

**Arrival / pass** (step 24 of §6.4). When the train's front moves fully onto an element whose
`activeTrackElementName` matches a stop or pass in the timetable *before the next change of direction*
(`NameInTimetableBeforeCDT`, `TrainUnit.cpp:5219`, which returns the pointer offset to it), and either:

* the train's entry link equals one of the element's `stationEntryStopLinkPos[1..4]` (the designed stop
  point), **or**
* the next element ahead holds a train or a red signal (so it stops short at the platform)

then:

1. If the offset > 0, log every skipped action as missed (`SendMissedActionLogs`), advance the pointer.
2. If a stop is required: `stoppedAtLocation = true`, pale green, `actualArrivalTime = Now`,
   `arrivalMinDwellTime = action.minDwellTime` (default 30 s), log `arrived at <loc>` with the arrival
   time. Otherwise log `passed <loc>` with the pass time.
3. Advance the pointer past `TimeLoc`/`PassTime` actions (a `TimeTimeLoc` keeps the pointer for the
   departure).
4. `lastActionTime = Now`.

The physics (§6.6) independently brakes the train to stop exactly at the stop point.

**Setting the departure time** (step 7). Once, when at a location with a departure time:

```
ttRelease = repeatTime(departureTime)
dwell     = max(ttRelease − actualArrival, arrivalMinDwellTime)
newDelay  = random delay in minutes (§9.1), 0 if within 5 min of the last delay to any train
newDelay  = newDelay < dwell ? 0 : newDelay − dwell            // dwell absorbs it
delayedRandMins = max(0, delayedRandMins − dwell)              // knock-on reduced by dwell
if newDelay > delayedRandMins: newDelay -= delayedRandMins; delayedRandMins += newDelay
else newDelay = 0
release   = lastActionTime + newDelay
release   = max(release, lastActionTime + 30 s, actualArrival + arrivalMinDwellTime)
if release < ttRelease: release = ttRelease; newDelay = delayedRandMins = 0
delayedRandMins = min(delayedRandMins, release − ttRelease)
trsTime   = release − 10 s ; departureTimeSet = true
```

If `int(newDelay) > 0`, log a warning `delayed at <loc> by N minutes because <reason>` (one of 24
reasons when ≥ 10 min, "a minor problem" otherwise, "a minor technical issue" for 1 min) and pop up a
message. If there was no arrival time (started there) the release is just the timetable departure time
with the same 30 s / min-dwell floors.

**Departure** (step 13). While stopped at the location:

* Recalculate train-in-front with a zero-length movement call.
* Background: light pink (**TRS**, "ready to start") from `trsTime` if powered and clear ahead, else
  pale green.
* At `release`: if unpowered and stationary → `stoppedWithoutPower`. If neither unpowered nor blocked:
  clear `stoppedAtLocation`, set `stoppedAtSignal` if the next element is a red signal, log `departed
  from <loc>` against the departure time, reset arrival bookkeeping, add `delayedRandMins` to the
  train's cumulative random delay, advance the pointer (or jump to the skip target, §8), and compute
  movement for the next element. Blocked → log `FailTrainInFront` once; unpowered →
  `FailNoPowerUnableToDepart` once.

### 6.6 Physics (`SetTrainMovementValues`, `TrainUnit.cpp:4112`)

Called with the element the front is about to enter (`E`, entered at `entryPos`) whenever the train
moves fully onto an element, restarts, or is placed. It sets `exitSpeedHalf`, `exitTimeHalf`,
`exitSpeedFull`, `exitTimeFull` for `E` — the train's speed and time when its front reaches the middle
and the end of `E`. Units: speeds km/h, lengths m, brake rate m/s², power W, mass kg.

**Equations**

* Braking (constant deceleration *F*): `V² = U² − 3.6²·2·F·S`; `T = (U − V) / 3.6 / F`.
* Accelerating (constant power, `A = sqrt(2·P/m)`): `(V² − U²)/3.6² = A²·T`;
  `V = 3.6 · (1.5·S·A² + (U/3.6)³)^(1/3)`.

**Algorithm**

1. `brakeRate = 0` (or `coastingBrakeRate = 0.03` if unpowered). Read `E`'s half-length and speed limit
   for the track being used (points: by attribute when facing, by entry link when trailing).
2. If another train is on `E` and `entrySpeed < 1`: stay stopped, `stoppedForTrainInFront`. If
   unpowered and `entrySpeed < 1`: `stoppedWithoutPower`.
3. `limitingSpeed = min(beingCalledOn ? 30 : 400, E.speedLimit, maxRunningSpeed)`.
4. If `E` is a red signal facing the train, `entrySpeed > 1`, not permitted, not calling-on → `spadFlag`.
5. **No SPAD**:
   * `exitSpeedFull` = speed after accelerating across all of `E` (`S = 2·half`), capped at
     `max(limitingSpeed, speed after max braking across E)`.
   * Look-ahead distance `D½ = exitSpeedFull² / 3.6² / maxBrake` (stopping distance at half the max
     brake rate). `D¾ = D½ / 1.5` for signaller stops.
   * Walk forward element by element from `E`, accumulating length `L`, until `L − len(E) ≥ D½` or a
     continuation is reached. On each element:
     * signaller stop requested and `L ≥ D¾` → compute a signaller-stop brake rate to stop in `L`
       (only ever increases);
     * stop reasons: current element is buffers; current element is a timetabled stop at its stop link;
       next element is a **red signal**; current element is a timetabled stop and the next has a train;
       signaller mode and next has a train; next is buffers (add its length; not when stepping forward);
       next is a timetabled stop at its stop link (add its length);
     * on a stop reason: brake to stop in `L` (`F = U² / 2 / 3.6² / L`, capped at `maxBrake`, never
       lower than an earlier value), cap `maxExitSpeed` at the speed that can still stop in
       `L − len(E)` at half braking, then compute the half/full exit values and **return**. Special case:
       if the stop is at the end of `E` itself and the train is slow, accelerate for the first half and
       brake for the second (`OneLengthAccelDecel`);
     * otherwise: `limitingSpeed = min(limitingSpeed, next.speedLimit)`; cap `maxExitSpeed` so the
       train can still slow to `limitingSpeed` within the look-ahead; if `entrySpeed > limitingSpeed`,
       raise `brakeRate` to make that reduction in `L`.
   * After the walk: if `brakeRate > 0.01`, brake across `E`; else accelerate, capped at `maxExitSpeed`
     (switching to constant speed once the cap is reached part-way).
6. **SPAD**: brake at `maxBrakeRate`. If the train would still be moving at the end of `E` but at less
   than 80 % of the speed that could stop in the next element, stop at the end of `E`.
7. **Unpowered** on a continuation: coast at constant speed (50 m per half-element).

A train never stops while straddling three elements; it always stops fully on two.

### 6.7 Status colours

Background of the headcode tiles. The C++ `TColor` values are BGR; RGB is given here
(`GraphicUnit.h:290`). The colour doubles as the warning state, which `Operate` reads to set the
flashing warning icons.

| State | RGB | Warning icon |
| --- | --- | --- |
| Normal (moving / ready) | `#CCCCCC` grey | — |
| Stopped at timetabled location | `#CCFFCC` pale green | — |
| Ready to start (≤ 10 s to release) | `#FFCCFF` light pink | — |
| Stopped at red signal | `#66FF00` green | Signal stop |
| Can be called on | `#FF33FF` magenta | Call-on |
| SPAD | `#FFFF00` yellow | SPAD |
| Stopped at buffers | `#CCFFFF` pale cyan | — |
| Buffers, attention needed | `#00FFFF` cyan | Buffer attention |
| Failed | `#FF6600` orange | Train failed |
| Signaller-stopped | `#FFCC99` caramel | — |
| Stopped for train in front | `#9999FF` lavender | — |
| Crashed / derailed | `#FF0000` red | Crash / Derail |
| Front tile, timetable / signaller | red `#FF0000` / blue `#0000FF` text | — |

### 6.8 At-location timetable commands

Run from step 9 of §6.4 when held at a location, `Now ≥ repeatTime(action.eventTime)` and at least 30 s
after `lastActionTime`. Each logs, sets `lastActionTime`, and advances the pointer. See
`TIMETABLE-FORMAT.md` §3.2 for the grammar.

| Command | Handler | Effect |
| --- | --- | --- |
| `fsp` / `rsp` | `FrontTrainSplit :6208` / `RearTrainSplit :6372` | Split mass% / power% into a new train (the linked `Sfs` service). Needs four consecutive free positions overlapping the train at the location; else `FailLocTooShort` / `FailSplitDueToOtherTrain`, retried every 5 s. |
| `jbo` / `Fjo` | `JoinedBy :6583` / `FinishJoin :6533` | Wait until the two trains are adjacent (`WaitingForJBO`/`WaitingForFJO` logged once), then merge: masses add, powers add, brake rate is the mass-weighted mean, max speed is the lower; the `Fjo` train is removed. A failed train can't `Fjo`. |
| `cdt` | `ChangeTrainDirection :6678` | Reverse in place: the old lead becomes the rear. |
| `dsc` | inline | Set a new description. |
| `cms` | inline | Set `maxRunningSpeed`. |
| `Fns` | `NewTrainService :6761` | Become the linked service: new headcode, same TrainID and repeat number, stays at the location. |
| `Frh` | `RemainHere :6816` | Terminate here; log `terminated at <loc>` once; `timetableFinished = true`. |
| `Fer` | inline | `timetableFinished`; exit is checked on leaving (§6.9). |
| `F-nshs`, `Frh-sh`, `Fns-sh` | `:7113`, `:7167`, `:7241` | Shuttle repeat / remain / form the non-repeating follow-on. |

### 6.9 Removal (bottom half of `Operate`)

After updating every train (and stopping early if a split added a train or a train has gone), the
controller recomputes the warning flags from all trains and then handles **at most one** gone train per
tick, iterating in reverse:

* signaller-removed or joined → unplot and request a redraw (and re-set signals if it was removed on a
  blue route);
* action is `Fer` → log `left railway at <loc>` if the exit element is in the action's exit list, else
  `FailIncorrectExit`;
* otherwise timetable mode → `FailUnexpectedExitRailway` and all remaining actions logged as missed;
  signaller mode → `left railway under signaller control`.

Then add the train's cumulative random delay to the global total, set its timetable entry `Exited`,
delete it, and replot the remaining trains.

---

## 7. Train controller summary (`TTrainController::Operate`)

```
if no route/point flashing: introduce due Snt / Snt-sh trains            (§6.2)
if trains exist:
    CallonVector.clear()
    for each train: UpdateTrain(); break if a train was added or this one has gone
    set Crash/Derail/SPAD/Failed/CallOn/SignalStop/BufferAttention warnings from train state & colours
    remove at most one gone train                                         (§6.9)
every 5 s (if Actions Due visible): rebuild Actions Due multimap          (§11)
```

---

## 8. Signaller control (right-click a train)

Right-click works only when Operating (not PreStart, not Paused) (`InterfaceUnit.cpp:7864`). The clock
stops while the menu is open. The menu is offered when the train is stopped, or failed in timetable
mode, or in signaller mode and not currently stopping, stepping or leaving at a continuation. If two
trains are on the same bridge, it refuses. Otherwise only **Set reminder** is offered.

| Item | Shown when | Effect (handler) |
| --- | --- | --- |
| Take signaller control | timetable mode | `mode = Signaller`; cap speed at `signallerMaxSpeed`; `signallerStopped` if stopped; blue front; remember the location in `restoreTimetableLocation` if at one; if at a location with a red signal ahead also set `stoppedAtSignal` so "pass signal" is offered (`:13847`). |
| Restore timetable control | signaller mode, stopped, timetable not finished, and either en route or back at `restoreTimetableLocation` | Reset SPAD/stop flags; restore speed; if at the timetabled location: pale green, log a pending arrival if not yet logged, keep release ≥ last action + 30 s and ≥ arrival + min dwell. Otherwise restart movement (`:13921`). |
| Skip timetabled actions | timetable mode, at a signal or location, nothing skipped yet, powered | Pick a later event from a list; the train jumps there at its next departure (`SkippedDeparture`, `SkipPtrValue`); skipped events counted. |
| Terminate here and become follow-on service *X* | timetable mode, stopped at a location, powered, no skip pending, a later `Fns`/`Fns-sh`/`Frh-sh`/`F-nshs` whose service stops at or passes this location (`IsBecomeNewServiceAvailable :15156`) | Skip the rest of this service and become the follow-on now (`BecomeNewServiceMenuItemClick :15041`). |
| Set reminder | timetable mode (offered for moving trains too) | Mark an upcoming action to raise a REMINDER log line. |
| Move forwards | signaller, stopped, `AbleToMove` | Clear stops and restart from 0 km/h (`:14128`). Warns once if leaving a location before its departure time. |
| Step forward | signaller, stopped, able to move (and next isn't a continuation), or only blocked by a signal | Move one element and stop; may pass a red signal (`:15446`). |
| Pass red signal | signaller, stopped, `AbleToMoveButForSignal` | `allowedToPassRedSignal = true` until half-way into the next element (`:15387`). |
| Change direction | signaller, stopped, no part on a continuation | Reverse in place; `signallerStopped` (`:14091`). |
| Signaller stop | signaller, moving, not exiting | `signallerStoppingFlag`; brakes at ≤ ¾ max to stop (`:15353`). |
| Join with adjacent train | signaller, stopped, adjacent train | Other train must also be signaller-controlled and not waiting on a timetabled join with this one. Merge as `jbo`/`Fjo`; clears failure (`:14203`). |
| Repair failed train | signaller, stopped, failed | Restore power; `signallerStopped` (`:14322`). |
| Remove train | signaller and stopped, or crashed/derailed | Confirm (not for crashed/derailed). `trainGone`; clear call-on lights; remember a blue route to reset; erase a stub red/green route in front up to the next signal; log removal and all remaining actions as missed unless `Frh` (`:15509`). |

`AbleToMove` (`TrainUnit.cpp:7357`): false if crashed, derailed, at buffers, stopped at a signal or
unpowered, or if the lead element is buffers; in signaller mode also false while a train is still on
the element ahead. A train leaving at a continuation (`lead == −1`) is always able.
`AbleToMoveButForSignal` (`:7416`): no train on the element ahead, stopped at a signal, and not
crashed, derailed, at buffers, stopped for a train in front or unpowered.

---

## 9. Disruptions

Selected from the Delay and Failure menus (any time in operate mode). Constants in `Utilities.h:192`.

### 9.1 Random delays (`DelayMode`: None / Minor / Moderate / Major)

At departure-time setting (§6.5): `r = random(10000)`; if `r ≠ 0` and `r < cutoff`,
`delay = factor · ln(cutoff / r)` minutes.

| Mode | cutoff | factor |
| --- | --- | --- |
| Minor | 2000 | 1.5 |
| Moderate | 3000 | 3.0 |
| Major | 3500 | 6.0 |

The time booked at the stop comes off both the new delay and the one the train brought, so most draws come
to nothing. What is left goes with the train to later stops (`TrainUnit.cpp:926`). Delays < 1 min are dropped, and no new delay is applied within 5 TT-minutes of the previous one for any
train. Trains with an active knock-on delay show `+` after the headcode in Actions Due. The total random
delay is subtracted from lateness in the performance summary.

### 9.2 Train failures (MTBF)

The user enters a mean time between failures in **TT hours** (1–9999) in PreStart; 0 or blank means
none. Every tick, for each train: if `RandomFailureCounter == rand() % 1060` (this fires on average once
per 53 s of real time per train), and the train is not failed, not on a continuation, powered
(`P > 1 W`), not finished, not crashed/derailed and not signaller-stopped, then with probability
`1 / RandRange`, `RandRange = MTBFHours·3600/53`, set `trainFailurePending`.

The failure takes effect at the next safe point (`TrainHasFailed`, `TrainUnit.cpp:6155`): message
"…has suffered an onboard power failure", `powerAtRail = 0.08 W` (original kept), orange, and stopped
without power if stationary. It then coasts at 0.03 m/s² and needs signaller control and **Repair**.

### 9.3 Infrastructure failures (`FailureMode`: None / Minor / Moderate / Major)

| Mode | 1 in N point changes fail | 1 in N signal changes fail | TSR: once per N days per simple element |
| --- | --- | --- | --- |
| Minor | 1000 | 2000 | 200 |
| Moderate | 400 | 1000 | 100 |
| Major | 200 | 500 | 50 |

* **Points**: rolled on each change, manual or by route. A failed point can't move; routes needing it
  to move fail.
* **Signals**: rolled when a timetable-mode train passes and resets the signal (not calling-on
  signals), and for nearly every signal along a route as it is set, from the far end back
  (`TrackUnit.cpp:19860`). If one fails, the route is not set. A failed signal stays red; only signaller control can pass it.
* Repair time: `random(170) + 10` TT minutes. Repaired one at a time by the tick, each with a
  message that also stops the clock.
* All failures log a WARNING, stop the clock with a message, and flash in zoom-out.

### 9.4 Temporary speed restrictions

Once per TT minute (not PreStart/Paused, only if failure mode isn't None):
`n = max(2, MTBTSRs·1440 / simpleElementCount)`; if `random(n) == 0` pick a random simple element that
isn't already failed, store its speed limit, set it to **10 km/h** until a random repair time
(170 + 10 range as above). Log a WARNING and stop the clock with a message.

---

## 10. Logging and scoring

### 10.1 Outputs

* **Performance log**: an on-screen scrolling window (key L) and the same lines written to the log file.
* **Warning lines**: 10 lines at the top of the railway, newest first; hovering stops the clock.
* Every line starts with `hh:mm:ss` from the TT clock.

### 10.2 `LogAction` (`TrainUnit.cpp:5789`)

Formats `"<time>: <headcode><action text><other headcode at ><location><lateness>"`. With the action's
`W` flag it becomes `"<time> WARNING: …"` and is also sent to the warning lines. With a reminder set it
becomes `"<time> REMINDER: …"`.

Actions and texts: `arrived at`, `departed from`, `passed`, `created at`, `entered railway at`,
`left railway at`, `split mass%-Power% = a-b from front/rear to`, `joined by`, `changed direction at`,
`became new service`, `changed its description to 'x' at`, `changed its maximum speed to n at`,
`taken under signaller control at`, `restored to timetable control at`, `REMOVED FROM RAILWAY [DUE TO
CRASH|DUE TO DERAILMENT] at`, `received signaller authority to proceed|step forward|pass stop signal`,
`received signaller instruction to stop`, `stopped on signaller instruction`, `changed direction under
signaller control at`, `joined under signaller control by`, `suffered an onboard power failure at`,
`failure repaired at`, `left railway under signaller control at`.

**Lateness** is shown only for timetabled actions (not the signaller/failure ones):

```
minsLate = (Now − repeatTime(timetableTime)) × 1440
intMins  = minsLate > 0 ? floor(minsLate) : ceil(minsLate)     // truncate toward zero
" on time" | " 1 minute late" | " N minutes late" | " 1 minute early" | " N minutes early"
```

A comma goes before the lateness if the location is an element ID (contains `-`). Arrivals with a
non-default min dwell add `" (Min. Dwell Time x.x mins)"`.

### 10.3 Counters

| Event | On time | Late (+= intMins) | Early (+= abs) |
| --- | --- | --- | --- |
| Arrive | `OnTimeArrivals` | `LateArrivals`, `TotLateArrMins` | `EarlyArrivals`, `TotEarlyArrMins` |
| Pass | `OnTimePasses` | `LatePasses`, `TotLatePassMins` | `EarlyPasses`, `TotEarlyPassMins` |
| Leave | `OnTimeExits` | `LateExits`, `TotLateExitMins` | `EarlyExits`, `TotEarlyExitMins` |
| Depart | `OnTimeDeps` | `LateDeps`, `TotLateDepMins` | (can't depart early) |

`LogActionError` (`TrainUnit.cpp:17376`) adds: `MissedStops`, `OtherMissedEvents`, `UnexpectedExits`,
`IncorrectExits`, `SPADEvents` ("PASSED SIGNAL AT DANGER"), `SPADRisks` ("Signals reset ahead of
train, route cancelled"), `CrashedTrains` (+2 for a train-on-train crash), `Derailments`; and
`ExcessLCDownMins`, `SkippedTTEvents`, `NumFailures` are kept separately. Error lines use
`"<time> ERROR: …"`, with `CRASH:`, `DERAILMENT:`, `SPAD:`, `SPAD RISK:` prefixes where relevant. Entry
and creation failures also go to the warning lines.

### 10.4 Summary on exit (`SendPerformanceSummary`, `TrainUnit.cpp:21999`)

Written to the file: counts and average late/early minutes for each counter group (one decimal), the
missed/unexpected/incorrect/SPAD/crash/derail counts, failures, skipped events, excess LC-down minutes,
lateness of trains still running and of trains not yet started for locations they haven't reached
(`CalcOperatingAndNotStartedTrainLateness`), the maximum lateness line, and the total random delay
deducted.

---

## 11. Actions Due panel (key D)

A floating list of up to 20 trains ordered by how soon the signaller must act. Rebuilt every 5 s
(`RebuildOpTimeToActMultimap`, `TrainUnit.cpp:22676`; `UpdateActionsDuePanel`,
`InterfaceUnit.cpp:26537`), and immediately after any route is set, cancelled or called on.

`CalcTimeToAct` (`TrainUnit.cpp:9807`) per train, in minutes:

* failed, stopped, timetable mode → 0 (act now);
* signaller-stopped or being called on → −1 (hidden);
* otherwise distance to the next red signal (`CalcDistanceToRedSignalandStopTime`) at the current
  speed, minus recoverable stop time; hidden for buffers, continuations, stopping locations, blue routes
  after the next red, and finished services. A train stopped at a location is costed at 30 km/h plus its
  time to start.

Continuations with trains due to enter are added too (keyed `−TV − 1`). Display: `<headcode>[+]\t<t>`
with `NOW` for < 0.25 min, `<1` for < 1 min, else `floor(t)`; only entries < 60 min are shown. Left-click
a headcode to centre the view on it; right-click it for the train's info. On first opening, hint text is
shown for ~3 s (60 ticks).

---

## 12. Warning indicators

Down the left side, flashing every 250 ms while any train is in the state: **Crash, Derail, SPAD, Train
failed, Call-on, Signal stop, Buffer attention**, plus **Manual LC down** (a manual crossing down with no
route or train). A toggle button stops the flashing but leaves present warnings visible. In zoom-out
view the affected trains flash instead.

---

## 13. Input reference

**Mouse (operate mode)**

| Input | State | Action |
| --- | --- | --- |
| Left-click points | Operating/PreStart, no route being built | Manual change (§5.11) |
| Left-click LC | Operating/PreStart | Manual raise/lower (§5.12) |
| Left-click element | Operating/PreStart | Start or finish a route (§5.2) |
| Left-click stop signal | Calling-on button down | Call on (§5.13) |
| Right-click anywhere | building a route | Abandon it |
| Right-click route element | Route-cancel armed | Truncate (§5.7) |
| Right-click train | Operating | Train menu (§8) |
| Hover | — | Track / train status / train timetable info, if enabled |

**Keys** (`FormKeyDown`, `InterfaceUnit.cpp:15944`, operating panel focused, no Shift/Alt)

| Key | Action |
| --- | --- |
| R / P | Run (from Paused/PreStart) / Pause (from Operating) |
| 1 2 3 4 5 | Route type (see §5.1) |
| C | Route cancel |
| O | Calling on |
| A | Preset auto-sig routes (PreStart) |
| L | Toggle performance log |
| D | Toggle Actions Due |
| T | Clock adjust panel (in it: A = exit, R = reset) |
| Esc | Exit operation |
| Arrows / Home / End / H | Scroll / home / zoom toggle / set home |

---

## 14. Persistence

The C++ session file (`SaveSession`, `InterfaceUnit.cpp:22489`) is a line-oriented text file of sections
in this order: `***Interface***` (+ excess LC minutes), `***Track***`, `***Text***`, `***PrefDirs***`,
`***Routes***`, `***Locked routes***`, `***ContinuationAutoSigEntries***`, `***BarriersDownVector***`,
`***Timetable***` (raw timetable plus per-repeat operating data), `***TimetableClock***`,
`***Trains***`, `***Performance file***` … `***End of performance file***`, then a run of
version-gated trailers (`End of file at v2.4.0`, …) appending later state: MTBF, failure counts,
failed-train power, route-type flag, exit counters, skip state, random-delay state, failed
points/signals/TSRs with repair times, and more.

You don't need byte compatibility unless you want to load existing `.ssn` files. What must be persisted
to resume a session exactly:

* clock (`TTClockTime`), `Level2OperMode` (PreStart or Paused), route-type flags, delay and failure
  modes, MTBF;
* element mutable state (point/signal/LC attributes, `callingOnSet`, `failed`, original speed limits);
* all routes (with IDs), locked routes, continuation auto-sig entries, LC barrier vectors;
* timetable plus per-repeat `RunningEntry`, `TrainID`, `EventReported`;
* every train's full state from §6.1, including the action index (not a pointer);
* failure/TSR vectors with failure and repair times;
* all counters and the performance log text so far.

On load the program enters via `RestartSessionOperMode`, at ×1, with `TTClockTime = RestartTime`, and
recomputes the warning flags from train state (`SetWarningFlags`).

---

## 15. Suggested shape for a port

Keep the simulation free of rendering and UI so it can be tested headless:

```
sim/
  clock.ts          TT clock, speed, stop/start, 96h formatting
  railway.ts        elements, graph walking, point geometry, LCs, failures/TSRs
  routes.ts         search, commit, merge, truncate, locking, aspects, continuation auto-sigs
  trains.ts         Train state, UpdateTrain, physics, station handling, commands
  controller.ts     introduction, per-tick orchestration, removal, warnings
  signaller.ts      popup commands as pure functions on (state, trainId)
  scoring.ts        LogAction/LogActionError, counters, summary, Actions Due
  rng.ts            injectable RNG — every random() above goes through it
  tick.ts           ClockTimer2 order (§4) as one function: tick(state, realNow) → events[]
ui/                 renders state; turns clicks into commands; shows events as dialogs/logs
```

Points worth copying deliberately:

* Model `StopTTClockMessage` as an **event** the UI shows while the sim clock is held, not a blocking
  call.
* Use **TT time** for every duration and timer (flashes, locks, dwell, repairs), and drive the TT clock
  from wall-clock deltas so tick jitter doesn't matter.
* Keep "at most one removal per tick" and "stop iterating trains once one is added", or use stable IDs
  and a deferred add/remove queue (that's what those rules work around).
* Store train position as `(element, entryLinkPos)` triples and do all direction logic via
  `conn`/`connLinkPos`; never derive direction from screen coordinates.

Implementation order that gives something runnable early:

1. Clock + tick shell + PreStart/Operating/Paused.
2. Graph walking, points geometry, unrestricted route search and commit (no flashing), signal aspects.
3. Train placement at a continuation, `UpdateTrain` movement and `SetTrainMovementValues` with
   signals only; exit at a continuation.
4. Station stops, dwell, departures, lateness logging and counters.
5. Preferred and auto-sig routes, route removal by trains, trailing auto-signals, continuation auto-sigs.
6. Truncation, approach locking, wrong-end cancellation.
7. Signaller commands.
8. At-location commands (`cdt`, `Fns`, `Frh`, `Fer`, then splits/joins, then shuttles).
9. Calling on, level crossings, collisions and derailments.
10. Delays, failures, TSRs; Actions Due; sessions.

Test approach: build small fixture railways (a straight line between two continuations with one
signal; a passing loop; a terminus with buffers; a crossover) with one-line timetables, seed the RNG,
run `tick()` with a fake wall clock, and assert on the event log and final train/route/signal state.
Golden-log comparison against the C++ program running the same fixture is the strongest check on the
physics and lateness numbers.

---

## 16. Gotchas found while extracting

* **`TColor` is BGR.** `0x00FF66` in the source is RGB `#66FF00`.
* **Signals are links, not elements.** A `SignalPost` element has a signal only on the link whose
  `Config` is `Signal`; "facing" means that link is the train's exit link from the element.
* **Two-track elements.** Bridges can hold two trains and two routes; always check the track (`01` vs
  `23`) being used. Crossovers and points can't — a route on one track blocks the other.
* `trainIdOnBridge01/23` doubles as "original speed limit" storage for failed points and TSRs (on
  non-bridge elements). Don't reuse the trick; give them separate fields.
* **Route indices change** when any route is deleted; the C++ repeatedly patches `Route2MultiMap` and
  stores `RouteID` for anything long-lived. Use stable IDs from the start.
* **Single-element routes** are swept away every tick (§4 step 8). A route can't be left as one element
  by truncation either.
* The **30 s minimum between timetable actions** (`lastActionTime + 30 s`) applies to every command and
  every departure; ports that skip it see trains leaving instantly after splits or reversals.
* Lateness **truncates toward zero** (`floor` for late, `ceil` for early), so 59 s late is "on time".
* `Pass` events don't feed `MinsDelayed`, so early passing doesn't distort Actions Due.
* Flash durations are 0 in PreStart and scale down below ×1 speed but never up above it.
* The failure lottery compares the 53 s counter with `rand() % 1060` (not `random(n)`), which spreads
  failures across the cycle instead of bunching them on tick 0. Keep an equivalent.
* A TSR picks a random **simple** element only; points, signals and bridges never get TSRs.
* When a continuation-entry train is removed, its `trainIdOnElement` claim on the continuation stays
  until `Operate` deletes it; clearing it earlier let a queued train enter and crash
  (`InterfaceUnit.cpp:15571`).
