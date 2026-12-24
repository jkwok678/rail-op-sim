# Disruptions Plan

The detailed plan for phase B of [PARITY_PLAN.md](PARITY_PLAN.md): random delays, train failures, points failures, signal failures and temporary speed restrictions.

**Merged 2026-12-24** in #119. Checked against our code at `a96e45d`, the top of the phase A stack, and the RailOS source. RailOS line numbers are in brackets. The rules here replace the shorter notes in §9 of [OPERATE-MODE.md](docs/railos/OPERATE-MODE.md) where the two differ.

## The PRs

The five PRs in the outline are too big for our limit of about 250 lines, so they become eight. Each leaves the app working.

| PR | What | Size | Depends on | Status |
|---|---|---|---|---|
| B1a | Seeded random numbers, and messages that stop the clock | M | phase A | Merged |
| B1b | Random delays | M | B1a | Merged |
| B2a | Train failures and repair | M | B1a | Merged |
| B2b | Rescue, and failures in the score | S | B1b, B2a | Merged |
| B3a | Points failures in the engine, with no way to turn them on yet | M | B1a | Merged |
| B3b | Points failures on the map, and the failure setting | M | B3a | Merged |
| B4 | Signal failures | M | B3b | Merged |
| B5 | Temporary speed restrictions | S | B3b | Merged |

**Order:** B1a, B1b, B2a, B2b, B3a, B3b, then B4 and B5 in either order.

## What the outline had wrong

- **Delays:** the time the train is booked to stand is taken off the delay first, and a train carries its delay on to later stops. Most draws therefore come to nothing.
- **Signals:** setting a route gives nearly every signal along it a chance to fail, not only the first. If one fails, the route is not set.
- **Repairs:** a repair stops the clock with a message too, not only a failure. Repairing a train is the exception.
- **Crossovers:** if the other end has already failed, the end you click still moves by itself.

---

## Shared design

### Random numbers

New file `random.ts`.

- `SimState.random` holds four integers, the state of an `sfc32` generator. A 32-bit generator is too coarse for the train failure chance, which can be 1 in 360 million on each step.
- `randomBelow(state, n)` gives 0 to `n − 1`, like RailOS `random(n)`. It is the only way in.
- `EngineOptions` gets a `seed`. `startEngineHost` takes a `newSeed` function next to its clock, so tests can fix it. The transport does not change.
- A resumed session uses its saved state and ignores the seed. Sessions saved before this start from a fixed default.
- **Nothing is drawn while a setting is off.** Today's sessions then play out exactly as before.

### Messages that stop the clock

RailOS stops the clock while a message box is open, and starts it again on OK (`StopTTClockMessage`).

- `SimState.messages` is a queue of `{ id, text }`. The view carries the first one.
- While the queue has anything in it, `advance` takes no steps and sets `carry` to 0. `run` stays as it was, so the clock carries on by itself after OK.
- A new command, `acknowledge`, removes one message by `id`. A double click therefore cannot close the next one unread.
- Every other command is refused until then.
- The queue is saved, so a reload cannot lose a message.

**Why in the engine:** the lock dialog pauses from the page, which is a frame or more late. At ×16 a train could run on by seconds. The engine stops on the step where it happened, and a replay stops on the same step.

`announce(ctx, …)` in `messages.ts` does all three things at once: the log line, the screen line and the message. The screen line is shorter than the log line for a delay, and a repair is a normal log line that still shows on screen. `PerformanceLog` needs both.

### What has failed

New file `failures.ts`, added in B3a.

- `SimState.failures` is a list of `{ node, failedAt, repairAt }`. The kind of failure follows from the node: a switch, a signal or plain track.
- `repairAt` is `failedAt` plus `randomBelow(170) + 10` minutes, so 10 to 179.
- `repairDue(ctx)` runs at the start of each step. It repairs one failure in a step, as each has its own message.
- The railway's own speeds are never changed. `speedLimit` reads the list instead.

### Settings

| Setting | Values | When it can change | Command |
|---|---|---|---|
| Random delays | None, minor, moderate, major | Any time | `setDelayMode` |
| Random failures | None, minor, moderate, major | Any time | `setFailureMode` |
| Hours between failures of a train | 0 (never) to 9,999 | Before the clock starts | `setTrainFailureRate` |

- They are saved with the session, not with the railway or the player.
- "Random failures" covers points, signals and speed restrictions. Train failures have only their own setting.
- A change is logged in RailOS's words, such as `Minor random delays selected`.
- They go in a new "Disruptions" section of the operate panel, closed by default. It is its own component, as `OperatePanel.tsx` is already 626 lines.

### Tests in every PR

- **Same seed, same session**, including across a save. `determinism.property.test.ts` covers this once the command generator can change the settings and acknowledge messages.
- **Off means off.** `random` is unchanged at the end of any session with everything off.
- **Old saves open.** `oldSession.test.ts` still passes.
- **The interlocking holds with failures on**, from B3a.

Real chances are too small for tests to meet. `EngineOptions` gets optional `chances`, which default to RailOS's numbers.

---

## B1a: Random numbers, and messages that stop the clock

Nothing uses it yet, so nothing changes for the player.

- **Engine:** `random.ts`, `messages.ts`, `SimState.random`, `messages` and `nextMessageId` with defaults in `snapshot.ts`, the hold in `advance`, and the `acknowledge` command.
- **App:** `SimMessageDialog`, modelled on `LockRouteDialog`. It shows the text and one OK button. Opening it closes the train menu.
- `acknowledge` goes in `transport/schemas.ts`, and `newSeed` in `worker-host.ts`.

**Look at:** the test that splits one advance into two must still pass when a message lands in the middle. That is why `carry` goes to 0 rather than being kept.

**Tests:** the clock holds on the exact step. Two messages in one step show one after the other. A save with a message waiting still has it when opened.

---

## B1b: Random delays

### Rules (`TrainUnit.cpp:926–1077`)

Drawn once for each stop, when the train's departure time is first worked out. It needs a booked departure and a real arrival, so trains that start at the station get none.

| | Cutoff | Factor | Longest draw | Delayed, 30 s booked stop | Delayed, 2 min booked stop |
|---|---|---|---|---|---|
| Minor | 2,000 | 1.5 | 11 min | 5% | 0.7% |
| Moderate | 3,000 | 3 | 24 min | 15% | 6% |
| Major | 3,500 | 6 | 49 min | 25% | 15% |

The percentages are worked out from the formula, for a train that arrives on time. It takes the stand off twice: once from the draw, and again as the train would have waited that long anyway. The five-minute rule below makes them lower in play.

```
r       = randomBelow(10000)
delay   = 0 < r < cutoff ? factor × ln(cutoff ÷ r) : 0      minutes
delay   = 0 if under 1, or any train was delayed in the last 5 minutes
stand   = max(booked departure − arrival, shortest dwell)
delay   = delay < stand ? 0 : delay − stand
carried = max(0, the train's delay from before − stand)
extra   = max(0, delay − carried)
release = max(the release time we work out today, last action + extra)
total   = min(carried + extra, release − booked departure)
extra   = min(extra, total)
```

- `total` is kept on the train as its delay. It goes with the train into its next service.
- `extra` is reported only from one whole minute up, and only then starts the five-minute gap.

### Text

- **Log:** `2F46 delayed at Old Street by 4 minutes because of a minor problem`. One minute is "a minor technical issue". Ten or more takes one of 24 reasons (`:931`).
- **Screen:** the same without the reason. **Message:** the same as the log.

### Changes

- **Engine:** `delays.ts`, called from `departFromStop` in `timetable.ts` where `releaseAt` is first set. `Train.delayS`, `SimState.delayMode` and `lastDelayAt`.
- **Score:** a new counter, `randomDelayMins`, grows by the train's delay as it departs. `overallScore` takes it off the arrival and departure lateness, down to 0. The place is already marked in `score.ts`. The summary and the saved log show it.
- **App:** the delay setting, `+` after the headcode in Actions Due, and `Total random delay 4 minutes` when hovering over a train.

**Look at:**

- `leaveWhenReady` must not draw, as it has no booked departure.
- Round the delay to whole seconds. Browsers may differ in the last digits of a logarithm, and a replay must not.
- `expectedDeparture` works out the release time without setting it. It must not draw either.

**Tests:** each line of the rules above, with fixed values of `r`. A delay carried over two stops shrinks by each stand. A train with 20 minutes booked at a stop is almost never delayed there.

---

## B2a: Train failures and repair

### Rules (`TrainUnit.cpp:767–790`, `:6143`)

- On each step, each train fails with a chance of 1 in `hours × 36,000`. RailOS rolls on real time and scales it by the clock speed. This comes to the same average.
- **It cannot fail** when it has already failed, has no power, is on an exit, has finished its timetable, is wrecked, or is stopped under signaller control.
- A failed train loses its power and coasts. It still brakes for signals and stops. It is no longer being called on, and cannot be called on until repaired.
- It keeps its place in the timetable. It can still split, change direction, be joined by another train and become a new service.
- **Repair** needs the train to be stopped, and under signaller control. The train then waits for the signaller.

### Text

- `2F46 suffered an onboard power failure at Old Street`: a warning, on screen and as a message. The message says "has suffered".
- `2F46 failure repaired at Old Street`: a normal log line only.

### Changes

- **Engine:** `trainFailures.ts`, called in `stepEngine` before trains move. `Train.failed`, `SimState.trainFailureHours`, the counter `trainFailures`, and the commands `setTrainFailureRate` and `repairTrain`.
- **`hasPower` becomes `powerW > 0 && !failed`.** `powerW` itself is never lost, so there is nothing to restore. Coasting, stopping without power and the refusals in `control.ts` all follow from it.
- **Actions Due:** a failed train that has stopped, and is not under signaller control, is "now". `needsNothing` says the opposite today, as it treats any train without power as beyond help.
- **App:** "Repair Failed Train" in the train menu, the light that A5 left out (after SPAD, orange), an orange train on the map, and the status "Failed". The hours box shows before the start. Once running it is read-only, and hidden if 0.

**Look at:** splitting a failed train gives two failed trains, each with its share of the power. RailOS gives the new one no power and no way to repair it, which looks like a fault.

**Tests:** each case that cannot fail. A failed train still stops at a red signal. Repair gives back exactly the power it had.

---

## B2b: Rescue, and failures in the score

### Rules

- **Signaller join** (`InterfaceUnit.cpp:14099`): both trains stopped and under signaller control, as now. The joint train has the power of whichever part still works, and is no longer failed.
- **Being joined on the timetable** (`jbo`) works for a failed train, and ends the failure in the same way.
- **Joining another on the timetable** (`Fjo`) does not. The message is `2F46: A failed train can't join another under timetable control`, once. After a repair the join goes ahead.
- **Score** (`:22366`): the number does not change. Ratings from "Unacceptable" down gain `, though the failure would account for some poor performance`, or "failures" for more than one. "Disastrous", "Catastrophic" and "Abysmal" don't.
- The summary shows the number of train failures, and the hours between them if set.

### Changes

- `mergeTrainInto` adds the power of the working trains only, and clears `failed`. Both kinds of join already use it.
- `joinedBy` and `awaitJoin` in `timetable.ts` check whether the partner has failed.
- `ratingFor` in `score.ts` takes the number of failures.

**Look at:**

- If neither train has power, RailOS clears the failure anyway, which leaves a train that can never move. Keep it failed, so that it can be repaired.
- In the RailOS source, only the failed train checks this rule. The other train does not, and may go ahead with the join. Here both sides check, so the join always waits for the repair.

**Tests:** a failed train rescued from the front and from behind. Two failed trains. A refused join that works after a repair.

---

## B3a: Points failures in the engine

### Rules

Chance each time points move: 1 in 1,000, 400 or 200.

**By a route** (`TrackUnit.cpp:18505`)

- Rolled when the route is asked for, for each set of points that must move, in order along the route.
- The first failure ends it. The points stay as they lie, and the route is not set.
- Points that already lie the right way have no chance of failing.

**By hand** (`InterfaceUnit.cpp:8942–9060`)

- Failed points refuse: "Points failed, unable to change."
- Each end of a crossover rolls. If either fails, neither moves. Both can fail at once.
- If the other end had already failed, only the end clicked moves.

**While failed**

- 10 km/h over the points, on both legs, for every train.
- A route may use them as they lie. Otherwise the search finds another way, or refuses.
- They still lock under routes and trains as usual.

### Text

- **Log and screen:** `Points failed at X`, and later `Points at X restored to full working order`.
- **Message:** `Points at X failed during route setting.` or `Points at X failed during an attempt to change manually.`

### Changes

- `failures.ts`, as in the shared design, with `SimState.failures` and `failureMode`. `checkSnapshotFits` checks its nodes.
- `setRoute` rolls after `findRoute` and before the route goes to `pending`. `togglePoints` rolls after its refusals. Both need `ctx` for the log, so they take that instead of `graph` and `state`.
- `findRoute` leaves out a segment over failed points that needs the other lie. Every search in `heldReason` must do the same, plus one that ignores it, to give the reason "Points on that route have failed."
- `speedLimit` takes `state`. It has two callers in `trains.ts` and one in `actionsDue.ts`.

**Look at:** all the refusals come first, then the rolls. A click that is refused for another reason must not be able to break the points.

**Tests**

- The interlocking properties, with failures on and chances raised. New rule: failed points never move.
- No route is ever set or pending over failed points that lie the other way.
- A train crossing failed points never exceeds 10 km/h, if it had room to brake.

---

## B3b: Points failures on the map, and the setting

- **View:** a `failures` section with the cell, the kind and a band for the repair time. The engine works out the band, so the page never holds the real time, and the section is only sent when a band changes.
- **Map:** a rounded square over the cell, black on a light map and white on a dark one. When zoomed out it flashes, on the timer that crossings use. A new layer beside `RouteLayer`.
- **Hover:** `Points failed. Repair time 30 minutes or less.` It shows even when track info is switched off, as an exit's does.
- **Panel:** the failure setting.

| | Text |
|---|---|
| In the first 5 minutes | not yet known. |
| Up to 10 minutes left | only a few minutes. |
| Up to 30 | 30 minutes or less. |
| Up to 60 | 30 minutes to an hour. |
| Up to 120 | 1 to 2 hours. |
| More | over 2 hours. |

**Tests:** each edge of the table. The view property covers the new section.

---

## B4: Signal failures

### Rules

Chance: 1 in 2,000, 1,000 or 500. Ground signals can fail too.

**Setting a route** (`TrackUnit.cpp:19860`)

- Rolled once a route is found, before its points roll. It goes backwards from the far end.
- Every signal facing along the route rolls, except the last one RailOS finds. For a route that ends at a signal, that is the end signal, which our routes already stop short of. For any other route it is the last signal within it.
- The first failure ends it, and the route is not set.

**A train passing** (`TrainUnit.cpp:2026`)

- Rolls when the front of a timetabled train passes a signal facing it. Not when the train is called on, or driven by the signaller.

**While failed**

- It shows red, whatever is ahead. The signal behind treats it as any other red, and shows yellow.
- Routes can still be set through it, and its points and crossings work as usual.
- Only a train under signaller control can pass it. A train can still be called on past it into a platform, as RailOS does not check.

Setting all automatic routes at once does not roll, as in RailOS.

### Text

- **Log and screen:** `Signal failed at X`, and later `Signal at X restored to full working order`.
- **Message:** `Signal at X failed when changing aspect. Trains can only pass under signaller control.`

### Changes

- `setRoute` rolls for the signals first, then the points.
- The `entered` event in `trains.ts` says whether the train was called on. That is cleared before the event is handled. `handleEnteredEvent` in `engine.ts` then rolls.
- `stepUp` in `signalling.ts` holds a failed signal at red, and passes red on to the one behind.
- `clearsItself` in `actionsDue.ts` is false for a failed signal. A train held at one on an automatic route then shows as "now".
- `signalArt` uses the 16 `…Failed.svg` files already in the repo. The signals in the view say whether they have failed.

**Look at:**

- Never roll inside `computeAspects`. It runs twice in each step.
- `trackViewChanges` compares aspects only. A signal that fails while red would not reach the page.

**Tests:** `referenceAspects.ts` learns the rule, so the signalling property covers it. A signal that fails under a train stays red once the train has gone, then clears on repair. Actions Due shows a train held on an automatic route.

---

## B5: Temporary speed restrictions

### Rules (`InterfaceUnit.cpp:10350`)

- Checked once a minute of timetable time, while the clock runs and failures are on.
- Chance: 1 in `max(2, days × 1,440 ÷ pieces of plain track)`, rounded down. `days` is 200, 100 or 50.
- It picks one piece at random. If that one has already failed, nothing happens.
- 10 km/h until it is lifted, after 10 to 179 minutes.
- **Plain track** is `straight`, `directed` and `curved`. That leaves out points, crossovers, flyovers, track under a footbridge, signals, buffers, exits and linked track.

| Railway with | Minor | Moderate | Major |
|---|---|---|---|
| 1,000 pieces | every 4.8 hours | every 2.4 hours | every 1.2 hours |
| 200 pieces | every 24 hours | every 12 hours | every 6 hours |

### Text

- **Log and screen:** `Temporary Speed Restriction at X`, and later `Temporary Speed Restriction at X lifted, track restored to full working order`.
- **Message:** `Temporary Speed Restriction imposed at X. Speed limit of 10km/hour applies until track repaired.`
- **Hover:** `Temporary Speed Restriction in place. Restoration time …`

### Changes

- A check in `stepEngine`, and `SimState.trackCheckedAt`. The limit, repair, square and hover all come from B3.
- The list of plain track is worked out once, when the engine is created.

**Look at:** a jump of the clock gives one check, not sixty. RailOS does the same.

**Tests:** a restriction just ahead of a fast train makes it brake at its full rate, and not stop dead. None appear before the clock starts.

---

## Where we differ from RailOS

| | RailOS | Here |
|---|---|---|
| A refused click, such as failed points | A message that stops the clock | The notice in the panel, as for every other refusal |
| Why a route was refused | One general message | Says that failed points are in the way |
| Track already slower than 10 km/h | A failure raises it to 10 | Keeps its own limit |
| Splitting a failed train | The new one can never be repaired | Both can be repaired |
| A failed train joining another on its timetable | A message says it can't, but the other train may go ahead with the join | Always waits for the repair |
| Joining two trains without power | The failure is cleared, and it can never move | Stays failed, and can be repaired |
| A refused `Fjo` in the log | Only the message box | The message, and a warning in the log and on screen |
| Settings in the log at the start | Always logged | Logged when changed |
| Booked times in a train's timetable | Move on by its delay | Stay as booked, with the delay shown on hover |
| A new delay, on hover | Its own line, beside the total | Only the total. The message and the log give the new delay |
| The first five minutes after midnight | No random delays, as the last one counts as 00:00 | Delays can happen |
| Minutes of random delay in the score | Cut to whole minutes for each train | Cut once, for the total |

## Decided 2026-12-24

1. **Failed trains and `Fjo`:** a failed train can't join another on its timetable until it is repaired. After that it can. The repair comes in B2a, before this rule in B2b.
2. **The settings:** they go back to none in every new session, as in RailOS.

## When it is done

All three are done.

- Update the status here and in [PARITY_PLAN.md](PARITY_PLAN.md), and close M25 and M26 in [UPDATED_PLAN.md](UPDATED_PLAN.md).
- Correct §9 of [OPERATE-MODE.md](docs/railos/OPERATE-MODE.md), which leaves out signals failing as a route is set.
- Play two timetable hours at major, on a busy railway.

### The session at major

Played 2026-12-24 on Lea Valley, from 04:24 to 08:54, so the last two hours are the morning peak. A scripted signaller played it (`signaller.ts`, beside the engine's tests), giving only the commands a player has. Trains failed every 10 hours on average, and everything else was at major with RailOS's own chances.

| | Everything off | Seed 1 | Seed 2 | Seed 3 |
|---|---|---|---|---|
| Arrivals on time or early | 996 of 1,018 | 611 of 881 | 798 of 974 | 626 of 840 |
| Random delay, in minutes | 0 | 1,115 | 725 | 894 |
| Failures: trains, points, signals, track | None | 13, 4, 23, 12 | 6, 3, 34, 4 | 10, 7, 17, 8 |
| Trains the signaller removed | 0 | 10 | 1 | 2 |
| SPADs, crashes and derailments | 0 | 0 | 0 | 0 |

- The engine's invariants were checked every 20 seconds, and none broke.
- **Points can block a line for up to three hours.** In seed 3 the points at (43, -5), near Hackney Downs, failed at 07:28, and 27 trains were waiting by the end. RailOS has the same repair times.
- **A train can come in behind one that is trapped.** At Stratford no signal stands between the edge of the map and the platform. If failed points hold a train there, the next one to enter runs into it. RailOS checks only the two cells a train starts on too, so this is not a fault here. The signaller removes the trapped train.
- **Not covered:** Lea Valley has no level crossings, nobody has played this by hand, and it was not compared with RailOS.

`disruptedSession.test.ts` plays 20 minutes of the peak in CI, with failures made common. Its comment says how to play the whole session.
