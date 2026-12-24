# Timetable Tools Plan

The detail for **Phase C** of [PARITY_PLAN.md](PARITY_PLAN.md): the RailOS timetable editor's tools for copying, retiming, sorting, expanding, printing and checking services.

**Agreed 2026-12-23, merged 2026-12-24** in #115, #116 and #118. Checked against the RailOS source (v2.23.4), our code at `a96e45d`, and the real timetable in `test-data/Lea Valley Lines 2022.ttb`. It follows the parity rule: match RailOS, and add nothing it doesn't have.

## Status

**S** is under 100 lines of production code, **M** is 100 to 250. C4, C6 and C7 are each split in two, because each held two ideas. Sizes are the estimates from before the work: C4b, C5, C6a, C7a, C7b and C8 all came out over 250 lines.

They shipped as three stacked pull requests: **C1 to C5**, then **C6a and C6b**, then **C7a to C8**.

| PR | What | Size | Depends on | Status |
|---|---|---|---|---|
| C1 | Cut, copy, paste and move services | M | – | Merged |
| C2 | Shift a service's times | S | – | Merged |
| C3 | Sort the list by reference or by time | S | C1 | Merged |
| C4a | Reverse a service | M | C1 | Merged |
| C4b | Expand repeats | M | C1, C5 | Merged |
| C5 | Keep timetable comments | M | C1 | Merged |
| C6a | Export a text list in time order | M | – | Merged |
| C6b | Export a spreadsheet, one column for each train | S | C6a | Merged |
| C7a | Analysis: more trains than platforms | M | C6a | Merged |
| C7b | Analysis: arrivals and departures close together | M | C6b, C7a | Merged |
| C8 | Analysis: directions | M | C7a | Merged |

## Three things that shape all of this

**1. Our references are unique, and RailOS's are not.** RailOS lets two unlinked services share a reference. We treat it as an error, because the editor finds a service by its reference and the engine runs only the first match. So every tool that makes a service must give it a free one. The importer already does this with `uniqueRef` (a second `5V60` becomes `2-5V60`). It is now in `timetable/serviceRefs.ts`, so C1 and C4b can use it too.

**2. A stop's lone time can carry the wrong label.** When a train stops, reverses and leaves, RailOS writes two lone times at the same place. The second is a departure, but our importer stores it as `arrive`. The sample timetable has 21 of these. The engine copes, because it treats a train already standing there as leaving. So no tool here may read `arrive` and `depart` directly. `readStopTimes` in `timetable/stopTimes.ts` says what each time means, and C4a and C6 to C8 use it.

**3. Order in the list matters.** When several trains are waiting to come on, they are tried in list order. Sorting must never change the stored order without the author asking.

---

## C1: Cut, copy, paste and move services

**RailOS:** copy keeps the whole entry. Paste puts it below the current one and selects it, and can be repeated. Move swaps an entry with its neighbour.

**We will:**

- Add cut, copy, paste, move up and move down to the store, each one undo step. The copied service is kept in the store, not on the system clipboard.
- Paste below the selected service, or at the end if none is selected.
- Keep the reference if it is free, so cut then paste is a move. Otherwise count up to the next free one: a copy of `1A01` becomes `1A02`. If it doesn't end in two digits, use `uniqueRef`.
- Leave links to other services as they are. The validator already reports a link that no longer pairs up.
- After a cut, select the service above, so a paste straight away puts it back. The first service has none above it, so it comes back second, as in RailOS. Undo puts it back first.
- Put the buttons above the list. Shortcuts are `Mod+X`, `Mod+C`, `Mod+V`, and `Alt+Shift+↑` / `↓` to move. Name the first three `cut`, `copy` and `paste`, so D2 can use them on the map.

**Not included:** a one-click duplicate. The parity plan had one, but RailOS doesn't, and copy then paste does the same.

**Files:** `timetable-store.ts`, a new `timetable/serviceOrder.ts` in `shared`, `shortcuts.ts`, `shortcutGates.ts`, `useEditorHotkeys.ts`. `TimetableEditor.tsx` is 660 lines, so first move `ServiceList` to its own file, in its own commit.

**Look at:**

- `selectionAfter` in `timetableHistory.ts` picks the first service that differs. After undoing a move up, that is the neighbour. If the selected service still exists and nothing was added or removed, keep it selected.
- `Mod+C` must still copy text when some is selected on the page.

**Tests:** paste twice gives two references; cut then paste restores the timetable exactly; move does nothing at either end; undo and redo keep the right service selected.

## C2: Shift a service's times

**RailOS:** add or take off whole minutes from every time in the entry. Refused if any time would go below 00:00 or past 95:59. The repeat interval isn't touched.

**We will:**

- Add a minutes box with **Earlier** and **Later** to the service's details. It takes whole numbers above 0.
- Move every time in the service: start, stops (both times), actions and finish. Minimum dwells and the repeat are lengths of time, so they stay.
- Refuse the whole shift at either limit, and say which time caused it.
- Leave linked services alone, as RailOS does. The validator reports the times that no longer match.

**Files:** new `timetable/shiftService.ts` in `shared`, `timetable-store.ts`, the service details.

**Look at:** undo joins changes to one field into one step. A service with a single time looks like typing, so two shifts would become one step. End the field edit before and after each shift.

**Tests:** every kind of action moves; both limits; later then earlier by the same amount gives back the original; two shifts are two undo steps.

## C3: Sort the list by reference or by time

**RailOS:** two buttons, A–Z and time. Each toggles back to the original order, and **loses anything edited while sorted**. Saving while sorted keeps the sorted order.

**We will:**

- Add a choice above the list: **Timetable order**, **By reference** or **By time**. It changes only what is shown, so nothing can be lost.
- By reference compares the whole reference, prefix included. By time uses the first action's time. Ties keep their stored order, and services with no time go last.
- Add **Keep this order**, shown while sorted. It stores the order as one undo step, which is what saving while sorted does in RailOS.
- Turn off move up and down while sorted.
- Make `[` and `]` follow the order on screen.

**Files:** `serviceOrder.ts`, the service list, `timetable-store.ts`, `useEditorHotkeys.ts`.

**Look at:** the delete button passes the row number to `removeService`. In a sorted list it must pass the stored position.

**Tests:** saving a file while sorted keeps the stored order; deleting while sorted removes the right service; Keep this order can be undone.

## C4a: Reverse a service

**RailOS** ("Invert"): pastes a new entry below, with the actions in reverse and the times mirrored so that it starts at 00:00, ready for **Later** from C2. The start and finish become placeholders to fill in.

**We will:**

- Paste a new service below the current one and select it, using C1's rules for the reference.
- Mirror each time: `new time = last time − old time`. Arrivals become departures and departures become arrivals, so running times and stop lengths are the same.
- Keep passes, changes of direction, description and maximum speed, and the train's figures.
- Keep splits and joins, with the other service left blank.
- Leave out the description, repeat, `W` warnings and minimum dwells.
- Write the start as "Take over from another service" and the finish as "next service", at the right times, with the other service blank. We cannot store a placeholder. Blank links show as problems, so the author is told what to fill in, and can choose another kind.
- Add a Kind menu to a service's start and finish, which changes the kind and keeps the time. The editor had no way to do this.
- Turn it off for a service with errors, or with only one action.

**Files:** new `timetable/reverseService.ts` in `shared`, `timetable-store.ts`, the service details.

**Look at:**

- A finish that stays at its last stop has no time. Mirror from the last action that has one.
- Changing an action's kind in the editor must keep its time, or the author loses the mirrored start and finish.

**Tests:** reversing twice gives back every time and place between the start and finish; a stop with a change of direction in the middle keeps both halves.

## C4b: Expand repeats

**RailOS:** turns a repeating service into one entry for each run, along with every repeating service linked to it. The timetable must be valid.

**We will:**

- Follow every link in both directions (splits, joins, next services and shuttles) to find the group.
- Replace each service, where it stands in the list, with the first run and then each repeat. Later runs have the times and headcode the engine gives them today.
- Turn shuttles into ordinary services, as RailOS does. Each outward run after the first takes over from the return run before it, and only the last return run finishes for good:

| Before | After |
|---|---|
| `startNewShuttle` | `startNew` for the first run, then `startNewService` |
| `startShuttle`, `startFromShuttle` | `startNewService` |
| `finishToShuttle` | `finishNewService` |
| `finishShuttleNewService` | `finishNewService`: to the next outward run, and to the finishing service at the end |
| `finishShuttleRemainHere` | `finishNewService` to the next outward run, and `finishRemainHere` at the end |

- Say first how many services it will make ("1A00 and 3 linked services become 44"), and ask. It is one undo step, so RailOS's advice to save a copy first isn't needed.

**Files:** new `timetable/expandRepeats.ts` in `shared`, `timetable-store.ts`, the service details.

**Look at:** the references.

- They can clash in two ways: when the headcode goes up by 0, and when it wraps from 99 to 00. RailOS makes duplicates there. We add a prefix with `uniqueRef`, which leaves the four-character headcode as it is.
- Work out every new reference first, as a table of service and run. Then rewrite the links from that table. Never work out a link by itself, or partners will disagree.

**Tests:** this one has a strong check. **Run the timetable before and after expanding: the performance logs must be the same**, line for line. One line may move: a shuttle that stays at the end logs "terminated at" earlier, as in RailOS. Do it for plain repeats, splits, joins and each kind of shuttle. Also an increase of 0, a wrap past 99, and that the result has no errors.

## C5: Keep timetable comments

**RailOS:** an entry that starts with `*` is a comment. It sits in the list, and can be moved, copied and deleted like a service.

The sample timetable has 20, nearly all headings such as `*LO to Chingford`. So a comment belongs to its **place in the list**, not to a service. Deleting the first service under a heading must not delete the heading.

**We will:**

- Add an optional field to `Timetable`: `comments?: { text: string; above: number }[]`, where `above` is how many services come before it. Old files still load, `version` stays 1, and the engine and validator don't change.
- Add two functions that turn a timetable into one mixed list of services and comments, and back. Everything that changes the list goes through them: add, delete, cut, paste, move, Keep this order, reverse and expand.
- Show comments in the list as headings. They can be added, edited, moved, copied and deleted.
- Import and export them in `.ttb`, in place. This removes the "comments were not imported" warning.
- In a sorted view, show comments first, as RailOS does.

**Files:** `types.ts`, `timetable-schema.ts`, `serviceOrder.ts`, `railos/timetable.ts`, `timetableWriter.ts`, `timetable-store.ts`, the service list. If it passes 250 lines, put the format, import and export in one PR and the editing in another.

**Look at:**

- Before this, a selection is always a service. Now it can be a comment.
- A hand-edited file can have an `above` that is out of range. Put that comment at the end; don't refuse the file.
- RailOS ignores text before the start time and after the end, and we drop it silently. Keep dropping it, but add a warning.

**Tests:** importing and exporting the sample timetable keeps all 20 comments, in place; each list operation keeps comments where they belong; a file without the field loads.

## C6a: Export a text list in time order

**RailOS:** one line for each event, `HH:MM HEADCODE action`, sorted by time with repeats written out. It is close to what the log of a perfect session would say.

**We will:**

- Add `workingsOf(timetable)` in `shared`. For each run of each service it gives the headcode and every event, with its real time, place and what it is. C6b, C7 and C8 all use it.
- Write the list with RailOS's wording: "Created at", "Enters at", "Arrives at", "Departs from", "Arrives & departs", "Passes", "New service at X from Y", "Joined at X by Y", "Terminates at", "Exits railway" and the rest.
- Start with the timetable title and start time. RailOS puts the railway's title first, but our railways don't have one.
- Put it beside the RailOS export button. It needs a timetable with no errors.

**Files:** new `timetable/workings.ts` and `timetable/textList.ts` in `shared`, and an export file in `app/src/lib`. Move `fileSafe` out of `railosExport.ts` to share it.

**Look at:**

- Shuttle links point to a different run: a start names the other service's run before, and a finish names its run after.
- RailOS writes "Splits from front" for a rear split as well. That is a mistake, so we write "rear".
- An action with no place of its own happens at the last stop. A place with no name uses its cell.

**Tests:** one example of each kind of action, including every shuttle link; a checked text file for a small timetable; the sample timetable gives a line for every event of every run.

## C6b: Export a spreadsheet

**RailOS:** a CSV in list order. Each service has a line for the train, a row of headcodes with a column for each run, then a row for each action with its time in each run.

**We will:** write the same layout from `workingsOf`. Add a small CSV writer that quotes commas and quotation marks, as our names can contain them. C7b uses it too.

**Look at:** start the file with a byte order mark, or Excel misreads accented names.

**Tests:** a checked file for a small timetable; a name with a comma and a quotation mark.

## C7a: More trains than platforms

**RailOS:** a table of the times when more than one train is at a location, starred where there are more trains than platforms.

**We will:**

- Work out when each run is at each place:
  - From arrival to departure at a stop. A pass takes a moment.
  - From the start for a train that begins there.
  - Until the end of the timetable for a train that stays there, marked "remains here".
  - Handed over when one service becomes another, so one train is never counted twice.
- Count platforms as RailOS does: tracks with the same name, joined in a straight line, are one platform.
- Show the results in a panel beside the timetable, starred ones first. Clicking one opens the service, as validation problems do.
- Show one row for a stretch of time with the same trains, where RailOS repeats the row every minute.
- Skip services that start under signaller control, as RailOS does.
- Need a railway, and a timetable with no errors. Say "Nothing to report" when a check finds nothing.

**Files:** new `timetable/analysis/occupancy.ts` and `timetable/analysis/platforms.ts` in `shared`, a new panel in `app`. It runs when a button is pressed, not on every edit. Mark the results as out of date once the timetable changes.

**Look at:** the handover. A train that arrives at 10:00 and becomes another service at 10:00 is still one train, even with a change of direction between.

**Tests:** each way of starting and finishing; a join, a split and a shuttle; a platform four tracks long counts as one; the sample timetable (841 runs) takes under a second.

## C7b: Arrivals and departures close together

**RailOS:** groups the services that arrive at a place within a chosen number of minutes, and the same for departures. A letter marks those using the same line, and a star marks where they fill every platform.

**We will:**

- Add two numbers of minutes, one for arrivals and one for departures. Both start at 0, meaning the same minute, and are remembered until the app closes.
- Measure each group from its **first** train, as RailOS does, so a busy hour doesn't become one long group. The next group starts from the **last** train of the one before, so groups can overlap and a close pair is never split.
- Count a pass as both an arrival and a departure, leaving the railway as an arrival, and starting on open track as a departure.
- Give two arrivals the same letter if they share an earlier place, looking back to the last change of direction. For departures, look ahead to the next one. Sharing doesn't pass from train to train: as in RailOS, each train without a letter gives a new one to every later train it shares with, even one that already has a letter.
- Star a group where the largest set with one letter is **at least** the number of platforms. In C7a the star means **more than**. A place with no platforms, such as an unnamed exit, counts as 0 in both, as in RailOS.
- Add a button that saves all the results as a CSV, because RailOS gives the author a file to keep.

**Files:** new `timetable/analysis/clashes.ts` in `shared`, the panel, an export function.

**Tests:** trains at 10:00, 10:03 and 10:06 with a range of 3 make a first group of two, and a second group of 10:03 and 10:06; both directions through one station get different letters; the two star rules.

## C8: Directions

**RailOS** follows each new train through splits, next services and shuttles until it finishes. It makes three checks.

| Check | Reported when |
|---|---|
| **Starts facing buffers** | Following the track ahead of a new train reaches buffers, and its next action isn't a change of direction. Stops without a report at an exit, another named place, or points that could lead two ways. |
| **Change of direction may be missing** | A train visits the same place twice with another between, and doesn't change direction. |
| **Change of direction may not be needed** | No place appears both before and after the change, not counting where it happens. |

**We will:** make the same three checks and add them to C7a's panel and C7b's file. Clicking one opens the action. The first check follows the track itself, in `facingBuffers.ts`, and doesn't use the engine's helpers.

A train that starts facing buffers and reverses at once can still be told its change of direction may not be needed. RailOS does the same.

**Files:** new `timetable/analysis/directions.ts` and `facingBuffers.ts` in `shared`, the panel.

**Look at:**

- After a split there are two trains, and both must be followed.
- These are hints. A loop line really does visit a place twice without reversing. Word them as "may be", and never as errors that block Operate.

**Tests:** each check with one timetable that triggers it and one that nearly does; a change of direction made by a later service in the chain; a split followed both ways.

---

## Order

1. **C1**, with **C2** alongside. Then **C3**.
2. **C5**, before C4b. Until it lands, every new list tool is another place that would have to learn about comments.
3. **C4a**, then **C4b**.
4. **C6a**, then **C6b** and **C7a**, then **C7b** and **C8**. This group doesn't need the others.

If time is short, **C1 to C3** save authors the most, and **C7a** finds the most mistakes.

The timetable tutorial teaches adding a service. Check it still matches after C1 and C3 change the list.

## Decided

**2026-12-23:**

- No one-click duplicate, because RailOS doesn't have it.
- A copy gets the next free number, so `1A01` becomes `1A02`.
- Analysis is listed on screen, and can be saved to a file.

## Not included

- **Two services with the same reference.** Allowing it would mean finding services some other way across the editor, engine and saved sessions. The prefix does the same job.
- **Editing a service as text.** RailOS's editor is a text box. Ours has forms, and the file can be edited as YAML.
- **Checking one service's syntax.** Our validator runs on every edit.
