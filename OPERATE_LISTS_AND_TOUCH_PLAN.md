# Operate Lists and Touch Plan

Goal: a player can see which trains are coming and read any train's timetable without hovering, and can work the map with fingers. There is no separate mobile mode: every change is part of the one layout.

**Agreed 2026-12-25.** Checked against the code at `12c8a46`.

| PR | What | Size | Depends on | Status |
|---|---|---|---|---|
| 1 | "Next in" list, and train timetables in the operate panel | M | – | In review |
| 2 | Touch: drag, pinch, and tap to cancel a route | M | – | Not started |

## What is wrong today

- A train's timetable only shows in a tooltip, on hover, behind a setting that is off by default.
- "Actions due" leaves out any train with a clear way in, and does not say where a train comes from. An exit's tooltip has the next train only, on hover, behind another setting.
- A finger cannot move or zoom the map, and cancelling a route needs a right-click.

---

## PR 1: "Next in" and train timetables

### Engine (`packages/shared/src/sim`)

A new steady view section, `upcoming: UpcomingTrainView[]`: the next **8** runs still to start, soonest first, from anywhere on the railway.

| Field | Meaning |
|---|---|
| `ref`, `repeat` | Which run it is, and so its key in a list |
| `headcode`, `description` | As `ExitArrivalView` has them |
| `due` | Booked time, with the repeat's offset |
| `gx`, `gy` | Where the rear starts, to show on the map |
| `from` | The place's name, or `(x, y)` when it has none, by the graph's existing helper |
| `rows` | Its whole timetable, as `TrainTimetableRow[]` |

- Several trains for the same entry point are all listed. It takes the soonest 8 overall, not one per exit. Eight fit in the panel without a scroll bar of their own.
- `arrivals` and `actionsDue` stay as they are. Both depend on one entrant per exit.
- `rows` comes from the formatter `trainTimetableRows` already uses, split so that it takes a working and not a train.
- **Cost:** the view is drained nearly every step. A run never goes back to pending, so the list is only rebuilt when the number of pending runs changes.

### Operate panel (`packages/app/src/components/sim/operate`)

- **`NextIn.tsx`**, above "Actions due", shown by default, with the same Show/Hide header. Each row has the due time, headcode, and where it comes from. A run past its due time while the clock has started says "Entry occupied", by the rule `exitInfo.ts` uses, which moves to one shared function.
- **Clicking a row**, here or in the train list, shows its place on the map as now and opens its timetable under the row. Clicking again closes it. One is open at a time in each list.
- **`TrainTimetable.tsx`**: the timetable list, taken out of `TrainInfoTooltip` and used by all three. Past steps are struck through and the next is bold.
- **A menu button** on each row of the train list opens the menu that right-click opens.
- The headcode is a real button with `aria-expanded`, so a keyboard can open the timetable too.
- **Room:** with one more list the train list would be squeezed to nothing on a laptop. The panel scrolls as a whole, the train list keeps a minimum height, and the other sections do not shrink. The log keeps its newest line in view by scrolling its own box, because `scrollIntoView` would now scroll the panel as well.

**Tests:** order, the limit of 8, several trains at one entry, repeats, a start inside the railway, named and unnamed places, rows with a repeat's offset; the section is sent when a run starts and not on other steps. In the panel: open, close, swap, a train that leaves while open, the menu button, "Entry occupied", the empty list, and before the start.

## PR 2: Touch

| Gesture | What it does |
|---|---|
| One finger, moved | Moves the map, except with the Select tool in railway mode, where it draws an area as the mouse does |
| Two fingers | Move and zoom the map together, in every mode, about the point between them |
| Tap | A click, as now |

- `ViewportController` follows touch pointers by id. Mouse and pen behaviour does not change.
- A finger wobbles, so a touch must travel further than the mouse's 3 px before it is a drag: 10 px.
- A press that became a pan or pinch must never also click, place, or set a route. Lifting one finger of a pinch must neither click nor make the map jump. The viewport says when a touch gesture has taken over, and `PlacementController` then drops the press and stays out until all fingers are up.
- The canvas sets `touch-action: none` itself, so the browser does not take the gesture.
- **Tap to cancel:** while Cancel is on, a click cancels the route as a right-click does. It does nothing today, and Cancel has to be turned on first, so a slip cannot do it. The panel's hint and the tutorials say "click".

**Tests:** pan and pinch arithmetic, zoom limits, a wobbling tap, one finger lifted from a pinch, `pointercancel`, a second finger during an area drag, mouse unchanged, and both buttons cancelling.

## Left out

- Larger buttons, and the status bar on narrow phones.
- Long press as a right-click, which removing a piece by touch would need.
- Changing the defaults of the hover tooltips.
