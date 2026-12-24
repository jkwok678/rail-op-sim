# Tutorials Plan

Goal: teach a new user to build a railway, write its timetable and run it. The tutorial in PR #94 only teaches running a ready-made one.

**Agreed 2026-12-23. PRs 18 to 20 are merged.** Checked against the code at `6b0aa07`, which is now on `master`.

## Status

Size is production code, without tests, as in [PARTIAL_MILESTONES_PLAN.md](PARTIAL_MILESTONES_PLAN.md): **S** is under 100 lines, **M** is 100 to 250, **L** is more.

| PR | What | Size | Depends on | Status |
|---|---|---|---|---|
| 18 | Let the tutorial card work in every mode | M | – | Merged |
| 19 | Tutorial: build a railway | L | 18 | Merged |
| 20 | Tutorial: write a timetable, then run it | M | 19 | Merged |
| 21 | Tutorials: pass two trains, and take control of a train | L | 20 | Built, not yet played through by hand |

---

## The practice railway

One line, worked left to right, ten squares long:

```
exit · straight · signal · straight · platform · platform · straight · signal · straight · exit
```

- That is 10 pieces and 2 platforms, so 12 clicks on the map. The Add tool places one piece per click.
- Naming one platform names the one next to it, and two clicks set the direction of the whole line.
- One train, `1A01`, using the train type the editor fills in: starts 06:00, calls 06:01 to 06:02, leaves the map 06:03.

I ran this through the real engine. The railway is complete, the timetable has no problems, and the train is on time throughout: it stops after 45 seconds and leaves the map after 160, or 48 and 165 with a 60 km/h limit. At 4× that is about 40 real seconds.

## Traps the tutorials must handle

The editor accepts all three of these without a warning:

| Trap | What happens | Answer |
|---|---|---|
| A signal facing the wrong way, or left out | The status bar still says **complete**, and the train runs straight past without stopping. The user only finds out in Operate, when a route is refused | The build tutorial checks the line itself and does not rely on "complete" |
| **Day starts** left at 00:00 | It is the default for an empty timetable. A 06:00 train then takes six hours of clock time to appear, or 22 minutes at the top speed of ×16 | The first step of the timetable tutorial sets it to 06:00 |
| A new "Start a new train" always begins at squares (0, 0) and (1, 0) | It is right only if the user's line happens to start there. Otherwise it shows a "no track" error | The step asks for a pick on the map only when the squares are wrong |

---

## PR 18: Let the tutorial card work in every mode

No change for the user. Today `tutorial-store.ts` watches only the operate session, and ends the tutorial on leaving Operate.

- A `Lesson` type: its steps, the modes it may be in, and what it watches. The present tutorial becomes the first lesson, with its step logic in `tutorial.ts` unchanged.
- The store holds which lesson is running and its progress. It ends when the user enters a mode the lesson does not use.
- Opening or starting other work ends any lesson. This belongs in `replaceWork`, because in Railway mode the mode does not change.
- `TutorialCard` moves from `components/sim/operate/` to `components/sim/`, in its own commit. "Start again" becomes the lesson's own action.

**Keep:** each step is worked out from the real state, never counted, so undo and working out of order are safe.
**Tests:** the existing tutorial tests pass, changed only where names move. Ending on a mode change and on replaced work.

## PR 19: Build a railway

Starts from an empty map through the existing `newRailway`, which asks before replacing work.

| Step | Done when |
|---|---|
| 1. Welcome: what you will build | Next is pressed, or any track is placed |
| 2. West end: exit, straight, signal | The line starts with those three, signal facing in |
| 3. Station: four straights | They follow the signal |
| 4. East end: signal, straight, exit | The line is joined from exit to exit |
| 5. Add two platforms | The middle two straights have one |
| 6. Name the station (Text tool, click a platform) | Both have the same name |
| 7. Set a speed limit on part of the line | Any square differs from the default 200 km/h |
| 8. Set the direction, west exit to east exit | The railway is complete and runs west to east |
| 9. Done, with a button that opens the timetable editor (PR 20 makes it start the next tutorial) | – |

- `lib/practiceLine.ts`: a pure function that follows the track from one exit to the other and returns the signals, platforms, name and exits, or says what is wrong first. The line runs level from left to right, but can be anywhere on the grid and a little longer or shorter.
- The text names the next piece to place. For a mistake it says how to fix it, such as "This signal faces the wrong way. Right-click it to remove it, then place the one facing right."
- Palette tiles are named by code, such as `EXITLEFT`, so the text gives the code as well as describing the picture.
- The Tutorial button on the welcome screen opens a short list: **Run a railway**, then **Build a railway**. Running comes first because it is quickest and shows what signals are for.

**Look at:** the card must not cover the Add palette or the line, at 1300px and 800px.
**Tests:** `practiceLine` for each mistake, for other positions, and after undo. One test builds the line with the real tools, doing what the text says, and checks every step.

## PR 20: Write a timetable, then run it

Uses the railway from PR 19 when the user comes straight from it. Otherwise it opens the ready-made railway from #94, which has the same shape, so `practiceLine` reads both.

| Step | Done when |
|---|---|
| 1. Set **Day starts** to 06:00 | It is 06:00 |
| 2. Add a service | There is one |
| 3. Start a new train at the west exit, 06:00 | The rear is on that exit and the front on the next square |
| 4. Stop at the station, 06:01 to 06:02 | It stops at the named station, and leaves after it arrives |
| 5. Leave the map at the east exit, 06:03 | The finish names that exit |
| 6. Check for problems, then open Operate | The mode is Operate |
| 7. Set both routes and press Run | Both routes are set, or used, and the clock has started |
| 8. Watch your train | It has called and left the map |
| 9. Done | – |

- Times other than those suggested are accepted if the timetable has no errors and the train appears within ten minutes of the day starting. The card should not argue with a timetable that works.
- When the service has an error, the card shows the editor's own message with a hint.
- Going back from Operate to Timetable keeps the lesson running and returns to the right step.
- Steps 7 and 8 reuse the first tutorial's checks for crashes and missed stops, and offer **Start again** for the session only. The user's timetable is kept.
- The first two tutorials end with a button to the next one.

**Look at:** below 1024px the timetable panel (34rem) covers most of the map, and the card would lie partly over it. Picking a square already hides the panel, but the card needs a place of its own there.
**Tests:** one test writes the timetable through the store and runs it in the real engine, as the first tutorial's test does. Also started from both railways, each error, and going back a mode.

## PR 21: Pass two trains, and take control of a train

- **Pass two trains** runs on its own ready-made railway, `scenarios/passing-loop`: a single line with a loop at its one station. It teaches points, opposing trains, sending trains on and the performance summary.
- **Take control of a train** runs on the first tutorial's railway. 1T01 is held at a red signal, taken past it by hand, stopped, and given back to its timetable. It needs no random failure, so it always plays the same way.
- Each tutorial leads on to the next, and the welcome screen lists all five in that order.
- `sessionLesson` holds what lessons that only watch the session have in common.

---

## Decisions

Agreed:

- **The user lays every piece**, rather than finishing a half-built line. It is 12 clicks, and the railway is then really theirs.
- **Points, junctions, linked track and level crossings are left out.** PR 21 teaches running a passing loop, but not building one.

Assumed, and easy to change:

- **Three tutorials, not one long one.** Each is a few minutes and can be done alone.
- **The speed limit step stays**, though the train runs without it, because it is the only use of that tool.

## Not in this plan

- Warning about a wrong-way signal, or a long wait before the first train, outside the tutorials. Both would help everyone and could be small PRs of their own.
- Friendlier names for the palette tiles.
- Remembering which tutorials are finished, and touch or phone support.

## Rules

Those in [PARTIAL_MILESTONES_PLAN.md](PARTIAL_MILESTONES_PLAN.md) apply. Before each PR is opened, play the tutorial through with real clicks at 1300px and 800px.
