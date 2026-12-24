# Building Tools Plan

The detail for **Phase D** of [PARITY_PLAN.md](PARITY_PLAN.md): editing an area of the map, the home view, heatmaps, map images, pictures, right-hand signals and long service references.

**Merged 2026-12-23.** Checked against the RailOS source (v2.23.4) and manual (§3.1 to 3.6), our code at `a96e45d`, and the real railway in `test-data/Lea Valley.rly`. It follows the parity rule: match RailOS, and add nothing it doesn't have.

## Status

**S** is under 100 lines of production code, **M** is 100 to 250. The outline had nine PRs. Six of them held more than one idea, so they are split, and D0 is new.

| PR | What | Size | Depends on | Status |
|---|---|---|---|---|
| D0 | Fix four split points that join the wrong rails | S | – | Merged |
| D1 | Select an area, and delete it | M | – | Merged |
| D2a | Copy and place an area in `shared`, with nothing on screen yet | M | D1 | Merged |
| D2b | Cut, copy and paste on the map | M | D2a | Merged |
| D2c | Paste into a railway in another tab | S | D2b | Merged |
| D3a | The table of which piece becomes which | M | D0 | Merged |
| D3b | Mirror, flip and rotate an area | M | D2b, D3a | Merged |
| D4a | Fill an area | S | D1 | Merged |
| D4b | Set an area's speed, length and directions | M | D1 | Merged |
| D5a | Fit to view frames the railway | S | – | Merged |
| D5b | Home view | M | D5a | Merged |
| D6 | Speed and length heatmaps | M | – | Merged |
| D7 | Save the map as an image | M | D5a | Merged |
| D8a | Pictures in the railway file and on the map | M | – | Merged |
| D8b | Place, move and remove pictures | M | D8a | Merged |
| D8c | Import pictures from RailOS, and move them with an area | S | D8b, D3b | Merged |
| D9a | Right-hand signals | S | – | Merged |
| D9b | Long service references | S | – | Merged |

**Order:** D0 and D5a first, as both fix faults. Then D1 → D2a → D2b → D3a → D3b, the main line of work. Then D4a and D4b. The rest can go in any order.

## What checking turned up

**1. Split points 3 to 6 are wrong today.** Each joins one correct pair of links and one wrong pair. `SWITCHSPLIT5` is drawn with its single end at the bottom right, dividing to the left and to the top. Our track data has it dividing from the left, so a train can turn 90° from left to top, and cannot take the curve that is drawn. The RailOS importer finds no match for these four, so it leaves them out with a warning. D0 fixes it. Lea Valley uses none of them, which is why nobody noticed.

**2. The table for D3 can be worked out instead of typed in.** I derived it from the links of each piece and compared it with RailOS's own tables. All 376 results that could be compared agree. The only pieces with no answer were split points 3 to 6, and only for a quarter turn. That is how the fault above came to light.

**3. Directions survive a move.** Our map drops a direction that leads nowhere, so a piece lifted out of a railway might have lost them all. I tried three areas of Lea Valley. Only the open edges lose theirs: 1,182 directions became 1,137 in the largest.

**4. The heatmap scale is fixed in RailOS.** The outline said "from lowest to highest" in the railway. RailOS always runs from 10 to 400 km/h and from 10 to 3,000 m, on a logarithmic scale.

## Where we will differ from RailOS

These follow from having undo and a pointer that can carry a piece. None is a new feature.

| RailOS | Ours | Why |
|---|---|---|
| Asks before deleting an area | Doesn't ask | One undo brings it back |
| Cut erases at once. You then drag the piece and choose Paste | The piece follows the pointer, and a click places it. The original stays, dimmed, until then | Cancelling changes nothing, and a move is one undo step |
| Reselect, to paste a copy again | `Mod+V` again | Same result |
| A quarter turn only works on a square, and offers to resize the area | Any rectangle. One that isn't square is picked up to be placed | The square limit only exists because RailOS turns it where it lies |
| A quarter turn lists all labels down the left edge | Each label turns with its place and stays horizontal | RailOS gave up on placing them. Ours land near their stations |
| Filling with platforms removes names in and beside the area | Names stay | It is a side effect that loses the author's work |

---

## D0: Fix four split points

| Piece | RailOS tag | Joins today | Should join |
|---|---|---|---|
| `SWITCHSPLIT3` | 139 | 2–3, 3–7 | 2–3, 2–7 |
| `SWITCHSPLIT4` | 137 | 1–5, 5–6 | 6–1, 6–5 |
| `SWITCHSPLIT5` | 136 | 1–3, 3–8 | 8–1, 8–3 |
| `SWITCHSPLIT6` | 138 | 0–5, 5–7 | 0–5, 0–7 |

**We will:** correct `SWITCH_PAIRS`, and remove the workaround in `operateArt.ts` that gives these four "the one left over".

**Files:** `track-data.ts`, `operateArt.ts`, `map-connectivity.test.ts` (one test asserts the wrong pair), `track.test.ts`.

**Look at:** a saved railway that uses one. A direction set over the wrong pair is dropped on load, and the status bar then says the railway is not complete. That is right, but put it in the PR description.

**Tests:** all 32 RailOS points tags import as a piece; each piece's rails match where its drawing touches the edge of the cell.

## D1: Select an area, and delete it

**RailOS:** drag out a dotted rectangle, and drag again to redo it. Delete clears track, labels whose top left corner is inside, and pictures wholly inside.

**We will:**

- Start an area when the Select tool is dragged. A click still selects one element. Selecting either one clears the other.
- Keep the area in the editor store as `selectedArea`, in whole cells with both edges included. Escape, a tool change and a mode change clear it.
- Draw it dashed, on the layer that already outlines a selected element.
- Show an area panel where the element panel goes. It has the size, a count of track, and Delete. D2 to D4 add their buttons to it.
- Delete everything inside as one undo step, with the Delete key as well.
- **Keep a station's name while any part of the station is left.** Remove it with the last part, even if the label lies outside the area. Other labels go if their position is inside.

**Files:** new `shared/src/railway/map/area.ts` with `deleteArea`; `SelectTool.ts`, `editor-store.ts`, `LinkHighlightLayer.ts`, `escape.ts`, `shortcutGates.ts`; new `AreaPanel.tsx`.

**Look at:**

- Taking a platform off before deleting its track is what keeps the station's name. That rule is in `AddTool.deleteCell`. Move it to `area.ts` and use it from both.
- Wrap the work in `deferPreferredDirectionRevalidation`, or a big area rechecks the whole railway once for each cell.
- Go through the map's elements, not the area's cells. An area dragged while zoomed out can hold a million empty cells.
- The controller calls `clear()` when the pointer leaves the canvas. An area being dragged must stop at the edge and carry on when the pointer comes back.
- The right button also starts a press. Only the left one draws an area.
- The Select tool is active in every mode. The area must only work in railway mode, as `clickTarget` arranges for clicks.

**Tests:** half a station deleted keeps its name, and all of it removes the name; a portal's partner outside is unpaired; undo restores the map exactly; Escape clears the area before it leaves the tool.

## D2a: Copy and place an area in `shared`

**We will** add to `area.ts`:

- `copyArea(map, area, { names })` returns a `MapPiece`: `{ width, height, contents }`. The contents have the shape of a saved map, measured from the area's bottom left corner.
- `placePiece(map, piece, at)` clears the cells underneath with `deleteArea`, then adds the contents.

| What | After a cut | After a copy |
|---|---|---|
| Speeds, lengths, aspects, platforms, crossings | Kept | Kept |
| Directions | Kept, except at an open edge | The same |
| Station names and their labels | Kept | Left out |
| Other labels | Kept | Kept |
| Portals paired inside the area | Kept | Kept |
| Portals paired with one outside | Unpaired | Unpaired |

RailOS unpairs every portal in the area. Pairs wholly inside can be kept safely, so they are.

**Look at:**

- `deserializeMap` already adds saved contents to a map. Move its loop into a function that takes an offset, and use it for both. Two copies would drift.
- **Two places cannot share a name.** When a cut takes part of a station, the name goes with the part that moved, and the rest loses it, as in RailOS.
- A platform placed beside a named station takes that station's name, even from a copy. RailOS does this too, and `addPlatform` already does. Loading a file must still not do it.

**Tests:** cutting an area and placing it back gives the same map, for areas all over Lea Valley; the copy and cut columns above; placing over a station, a portal and half a label.

## D2b: Cut, copy and paste on the map

**We will:**

- Pick the area up on **Cut** or **Copy**, by button or with `Mod+X` and `Mod+C`. It follows the pointer, half transparent, and snaps to the grid.
- Place it with a click. It is then the selected area, so it can be picked up again.
- Pick the last copy up again with `Mod+V`. After a cut has been placed, `Mod+V` gives a copy without names.
- Drop it with Escape or a right click. Nothing has changed by then.
- Dim the original while a cut is held. Placing removes it and adds the new one in a single undo step.
- Say in the panel how many pieces will be replaced, and turn the outline red when there are any.

**Files:** new `editor/tools/HeldPiece.ts`, used by `SelectTool`; `area.ts` (`moveArea`), `shortcuts.ts`, `shortcutGates.ts`, `useEditorHotkeys.ts`, `AreaPanel.tsx`.

**Look at:**

- **Draw the held piece with the layers we have.** Load it into its own `Map_` and give that to new track, element and text layers. There is then no second set of drawing code.
- A cut placed partly over its own original. Remove the original first, then place.
- The timetable names cells. After moving an exit, the validator reports the services that used it, and the author corrects them, as in RailOS. Don't change the timetable.
- C1 uses the same three keys in the timetable, and names them `cut`, `copy` and `paste`. The mode decides which one runs. Whichever PR is second adds only its own half.
- `Mod+C` must still copy text selected on the page.
- Panning must work while a piece is held, so an area can go further than one screen.

**Tests:** a move is one undo step; a cancelled cut leaves nothing to undo; pasting twice gives two copies; undo, redo and loading a railway drop the held piece.

## D2c: Paste into a railway in another tab

**RailOS:** copy in one window, open another railway in a second, and paste.

**We will:** also write the piece to `localStorage` on cut and copy, and read it on paste. From another tab it always counts as a copy, so names are left out.

**Look at:**

- Check it with the same zod schema as a map file before using it.
- Storage can be full or blocked. Pasting in the same tab must not depend on it. The whole of Lea Valley is about 390 KB, so most areas fit.

**Tests:** a piece written by one store is read by another; a damaged entry is ignored; blocked storage leaves copy and paste working in one tab.

## D3a: The table of which piece becomes which

**We will** add `pieceTurns.ts` to `shared/src/railway/track`, with `turnTrack(data, turn)` for mirror, flip, right, left and half.

Work it out from the links: turn every link of a piece, then find the piece of the same kind with the same rails. Three kinds need one more check:

| Kind | Also compare |
|---|---|
| Signal, one-way track | Which way it faces |
| Flyover | Which track is on top |
| Bridge, underpass | The first word of its name, as the two have the same links |

**Speeds and lengths can swap.** Which rail is "main" depends on link numbers, so a turned crossover, flyover or split point may have its two rails the other way round. When it does, swap main and secondary.

**Platforms:** mirror swaps left and right, and flip swaps up and down. A quarter turn moves all four round.

**Parapets have no links**, so they need a table. This one comes from RailOS, through our importer's numbering. I checked it against the artwork, and every piece matches to within one pixel. Left is the reverse of right.

| Turn | `PARAPET1` to `PARAPET28` become |
|---|---|
| Mirror | 2, 1, 4, 3, 11, 7, 6, 9, 8, 16, 5, 13, 12, 15, 14, 10, 18, 17, 19, 20, 22, 21, 24, 23, 28, 26, 27, 25 |
| Flip | 3, 4, 1, 2, 12, 8, 9, 6, 7, 17, 13, 5, 11, 15, 14, 18, 10, 16, 19, 20, 23, 24, 21, 22, 25, 27, 26, 28 |
| Right | 11, 13, 5, 12, 2, 16, 18, 10, 17, 7, 4, 1, 3, 15, 14, 9, 6, 8, 20, 19, 22, 24, 21, 23, 26, 28, 25, 27 |

**Tests**, for every piece: exactly one match; mirror twice, flip twice, and right four times each give back the original; right then left does too; the result agrees with RailOS's own table, kept as a test fixture.

## D3b: Mirror, flip and rotate an area

**RailOS:** mirror, flip, rotate left, right and 180°. Each acts at once, where the area lies. Everything is kept, as after a cut.

**We will:**

- Add `turnPiece(piece, turn)` to `area.ts`. It turns positions, pieces, directions, platforms and speeds together.
- Add five buttons to the area panel. They act in place, as one undo step, and leave the area selected.
- When a quarter turn is not square, pick the area up instead, as if it were cut. Its new shape would cover cells outside the old one.
- While a piece is held, turn the held piece.

**Labels:**

- Our labels start at their position and grow right. After a mirror, the label's end is where its start was, so move it left by its width. RailOS estimates the width as half the font height for each letter, and that is close enough here.
- A flip needs no such correction, because our labels are centred on their height.

**Look at:** directions are stored as pairs of links. Turn both ends. RailOS drops all directions if one fails, but ours cannot fail once every piece has a match.

**Tests:** turning an area of Lea Valley and turning it back gives the same map, for all five; a connected loop of track is still connected after each turn.

## D4a: Fill an area

**RailOS:** with an area selected, clicking a piece fills every empty cell with it. Any piece but a level crossing. Existing pieces aren't replaced.

**We will:**

- Add **Fill** to the area panel. It shows the piece list from the Add tool, and choosing one fills the area as one undo step.
- Do in each cell what a click with the Add tool does. So platforms only go where the track allows them.
- Leave out level crossings and text.

**Files:** `AddTool.ts`, `AddPalette.tsx`, `AreaPanel.tsx`.

**Look at:** `placeTrack` and `placeElement` each record their own undo step and redraw. Take the part that changes the map out of them first. Skip a cell that already has track, as `addTrack` throws there.

**Tests:** existing pieces are untouched; platforms on a mixed area; one undo step for a full area; signals take the chosen aspect.

## D4b: Set an area's speed, length and directions

**RailOS:**

- One length and one speed for **each** track in the area. A blank box means no change. Pieces with two tracks get the values on both. This differs from the length tool, which divides a total along a line.
- "Set bidirectional tracks" allows both directions on every track.
- "Restore all defaults" resets the whole railway, and asks first.

**We will:** do the same, each as one undo step. The first two go in the area panel. The third goes in the speed and length panel. It asks first, because most of what it changes is out of sight.

**Files:** `area.ts`, `SectionTool.ts`, `AreaPanel.tsx`, `SectionEditPanel.tsx`. Reuse `TrackValueFields`, which needs to accept a blank.

**Look at:**

- Say "for each track" beside the boxes. The other panel shows a total, and mixing them up gives wildly wrong lengths.
- Setting both directions needs a connected railway, like the direction tool. Turn it off until then.
- `addPreferredDirection` refuses a pair against a one-way track. Leave those tracks one-way.

**Tests:** a blank box changes nothing; both rails of a crossover; a one-way track in the area; undoing a restore brings every value back.

## D5a: Fit to view frames the railway

**Today:** `F` frames a fixed 320 pixel area around the origin, wherever the railway is. Lea Valley is 112 × 50 cells and lies to one side, so `F` leaves most of it out.

The welcome page already frames a railway it opens, with `frameRailway`. The **Load** button doesn't.

**We will:** use `frameRailway` for `F`, and after every load. Keep the fixed area for an empty map.

**Files:** `viewportActions.ts`, `welcomeActions.ts`, `documentActions.ts`, `useEditorHotkeys.ts`.

**Look at:** `frameRailway` counts track only. Include labels, named places and concourses. D7 needs the same rectangle, so give it a name: `railwayRect(map)`.

**Tests:** a railway far from the origin; an empty map; only a label.

## D5b: Home view

**RailOS:** a Home button returns to a saved view, and New home saves the present one. It is kept with the railway, which opens there.

**We will:**

- Add an optional `home` to the map file: the rectangle of cells in view. A rectangle suits any window size, and a zoom level would not. Old files still load, and `version` stays 1.
- Add **Home** and **Set home** beside the zoom controls, on the `Home` and `Shift+H` keys. Set home works in railway mode only, and can be undone.
- Open a railway at its home. With none, frame the whole railway.
- Import it from `.rly`. RailOS saves only the top left cell, so the size is a guess. Use 116 × 55 cells, which is what RailOS shows on a 1920 × 1080 screen. Leave out (0, 0), which means it was never set.

**Files:** `map.ts`, `map-serialization.ts`, `map-schema.ts`, `railos/railway.ts`, `ViewportController.ts`, `shortcuts.ts`, the zoom controls.

**Look at:**

- `frame` allows for the side panel covering part of the map. Measure the view the same way when saving, or Home drifts each time it is saved.
- A resumed session should open where it does today. Only opening a railway goes home.
- Copying an area must not copy `home`.

**Tests:** set home then Home doesn't move the view; a file without the field; import with and without a home; the import warning is gone.

## D6: Speed and length heatmaps

**RailOS:** two buttons in the length and speed tool, with a colour key. Seven colours: red, orange, yellow, green, cyan, blue and violet. Red is low by default, and a saved preference swaps the ends.

**We will:**

- Add **Speed** and **Length** to the speed and length panel, in place of the current colours while one is on. Leaving the tool turns it off.
- Use RailOS's scale: `ln(value ÷ 10) ÷ ln(range)`, from 10 to 400 km/h or 10 to 3,000 m. Values outside take the end colour.
- Show the key in the panel, with values marked on it.
- Add the swap to display settings.

**Files:** new `renderer/heatmap.ts` (pure) and `renderer/layers/HeatmapLayer.ts`; `SectionEditPanel.tsx`, `displaySettings.ts`, `SettingsMenu.tsx`.

**Look at:**

- **Don't recolour the track art.** `TextureCache` keeps a texture for every piece and colour, and a heatmap has any number of colours. Draw lines along the rails instead, as the route layer does.
- That also lets the two tracks of a crossover have their own colours, as RailOS does.
- Colour alone doesn't work for everyone. The track tooltip already gives the numbers, so turn it on with the heatmap.

**Tests:** both ends and the middle of each scale; swapped; a crossover with two speeds; an edit updates the colours.

## D7: Save the map as an image

**RailOS:** four menu items: plain, with the grid, with directions, and as it looks while operating (set points, signals, routes and trains). Always black on white.

**We will:**

- Add **Save image** with those four choices. The last only shows while operating.
- Draw the whole railway, not the part in view, as a PNG with the light theme.
- Name it with the date and time.

**Files:** new `renderer/mapImage.ts` and `lib/mapImageFile.ts`; the save controls.

**Look at:**

- **Build a second set of layers for the image.** The layers are made by functions that take a texture cache, so they can be given one with the light theme. Changing the live map would flash.
- `TextLayer` reads its colour from the page's theme. Pass the colour in.
- Browsers limit the size of an image. Draw in tiles of 2,048 pixels and join them on one canvas. Lea Valley is 3,584 × 1,600 at our normal 32 pixels for each cell. Above 16,384 pixels on a side, use 16, which is what RailOS uses. If that is still too big, say so and save nothing.
- Labels stick out past the last piece of track. Use their drawn width.
- For the operating image, take one view and draw all of it from that, so trains and signals agree.

**Tests:** the size calculation, at both scales and past the limit; which layers each kind includes. Check the picture itself by eye.

## D8a: Pictures in the railway file and on the map

**RailOS:** bitmap, GIF, JPEG or PNG, drawn beneath everything else. The railway file holds only the file name and position. The pictures themselves are shared separately.

A web page cannot look in a folder, so we have to keep the picture itself.

**We will:**

- Add an optional `pictures` to the map file: a list of images (name, type, base64 data) and a list of places (image, x, y). One image used ten times is stored once.
- Draw them on a new layer just above the ground. One picture pixel is 1/16 of a cell, as in RailOS.
- Limit each to 2 MB and a railway to 10 MB. Refuse more, with the reason.

**Files:** new `map/pictures.ts`, `map-serialization.ts`, `map-schema.ts`, new `renderer/layers/PictureLayer.ts`, `usePixiApp.ts`, `db.ts`.

**Look at:**

- **Autosave writes the whole railway after each edit.** With 10 MB of pictures that is far too much. `db.ts` already keeps the session and the documents in separate tables for this reason. Add a third for pictures, written only when they change.
- The simulation doesn't need them. Leave them out of what goes to the worker.
- Accept the four types above by checking the data, not the name. **Refuse SVG**, which can carry scripts and links.
- A picture that can't be decoded must not stop the railway from opening. Draw an empty box with its name.
- The security policy already allows `data:` and `blob:` images.

**Tests:** a round trip through JSON, YAML and a named save; an edit doesn't rewrite the pictures; each limit; a file with no pictures is unchanged.

## D8b: Place, move and remove pictures

**RailOS:** choose a file, then click to place its top left corner, as often as you like. Right-click removes it. Pictures move with the text tool, in steps of 1, 2, 4, 8 or 16 pixels.

**We will:**

- Add **Picture** to the text tool, as it already places, drags and right-clicks things that aren't on the grid. Choosing one opens the file picker, then clicks place it.
- Offer pictures already in the railway, so one can be used again.
- Drag to move and right-click to remove, each one undo step.
- Add the choice of step size, for text and pictures alike.

**Files:** `TextTool.ts`, `AddPalette.tsx` or a small panel, `editor-store.ts`.

**Look at:** text is on top, so a click on both should take the text. When the last use of an image goes, leave its data out of the next save, but keep it for undo.

**Tests:** place, move, remove, and undo each; a click where text and picture overlap; the same image twice is stored once.

## D8c: Import pictures from RailOS, and move them with an area

**We will:**

- Read each picture's name and position from the `.rly`. Let the author pick the image files along with it, and match them by name.
- Name the ones that weren't picked in the warning, so they can import again with all of them.
- Include pictures in delete, cut, copy, mirror, flip and rotate when they are **wholly** inside, as RailOS does. The middle of the picture moves with the area, and the picture itself is not turned.

**Files:** `railos/railway.ts`, `railosImport.ts`, `RailosImportControl.tsx`, `area.ts`.

**Look at:** file names from Windows ignore capitals. Match them that way.

**Tests:** all picked, some picked, none picked; a picture half in an area stays where it is; a turn moves it to the right place.

## D9a: Right-hand signals

**RailOS:** a menu choice that draws every signal on the other side of its track. It is a preference, not part of the railway, and only the drawing changes.

**We will:**

- Add **Signals on the right** to display settings, off by default.
- Flip the signal art as it is loaded. Swap top and bottom for a level track, left and right for a vertical one, and x and y for a diagonal.
- Use it for every signal file: main, shunt, each colour, calling-on and failed.

**Files:** new `lib/signalHand.ts` (pure), `textureCache.ts`, `svgMap.ts`, `displaySettings.ts`, `SettingsMenu.tsx`.

**Look at:**

- The piece list, aspect picker and previews load their art separately, through `loadRawSvg`. They must change too.
- The two diagonals flip in opposite ways.
- Look at a signal with a platform on each side. The signal may now sit on the platform.
- An open map must redraw when the setting changes, as it does for a theme.

**Tests:** flipping twice gives the same file, for every signal file; the track in the drawing doesn't move; other art is untouched.

## D9b: Long service references

**RailOS:** a menu choice, off by default. It shows the full reference (up to eight characters) above a train when it is longer than four. The train keeps showing the last four. Hidden when zoomed out.

**We will:**

- Add **Long service references** to display settings, off by default.
- Send the full reference with each train, with the repeat's headcode at the end: `5-1A01` becomes `5-1A02` on its second run.
- Draw it above the train, horizontal whichever way the train points.

**Files:** `sim/view.ts`, `sim/timetable.ts`, `sim/types.ts`, `transport/schemas.ts`, `TrainLayer.ts`, `displaySettings.ts`, `SettingsMenu.tsx`.

**Look at:** work it out from `train.working`, which has the reference and the repeat. The session then needs no new field. If C4b has moved `repeatHeadcode` by then, use it from there.

**Tests:** a short reference shows nothing extra; a repeat with an increase; a train that takes over another service changes its reference.

---

## Not needed

- **"Check preferred directions for conflicts"** in RailOS's Edit menu. We check all the time, and the status bar counts tracks with no direction and directions that don't meet. RailOS also marks them all on the map. We go to each one in turn when the status bar is clicked (E2 in [PARITY_PLAN.md](PARITY_PLAN.md)).
- **An erase confirmation** for cut and paste. See the table near the top.

## Done when

- Lea Valley can be copied, turned by each of the five and turned back, and is still a complete railway.
- Importing any `.rly` gives no warning about a missing home view or a piece with no equivalent, and names any picture it still needs.
- The tutorials still pass. D1 adds dragging to the Select tool, which none of them teaches, so no text should change.
