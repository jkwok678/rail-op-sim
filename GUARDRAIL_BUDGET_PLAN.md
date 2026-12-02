# Guardrail Budget Reduction Plan

Goal: work the counts in `scripts/guardrails/baseline.json` down to a small,
named floor, one reviewable PR at a time. Every PR ends with
`pnpm guardrails --update-baseline` and commits the lower counts so the ratchet
holds.

## Status

Original counts were measured on `d58a62e`. Now is `scripts/guardrails/baseline.json` after the comment sweep.

| Bucket | Original | Now |
|---|---:|---:|
| prod type assertion | 43 | 1 |
| prod `fallow-ignore` | 7 | 0 |
| prod `biome-ignore` | 6 | 2 |
| prod `as any` | 1 | 0 |
| prod `as unknown as` | 1 | 0 |
| test type assertion | 65 | 0 |
| test `as never` | 21 | 0 |
| test `as unknown as` | 16 | 0 |
| `useEffect` | 20 | 5 |
| `useLayoutEffect` | 2 | 0 |
| unmarked comments | 2,211 | 0 |

The other named hatches in the baseline (`as never` in prod, `@ts-*`, coverage ignores, test `fallow-ignore` and `biome-ignore`, timers) are 0.

What remains is the accepted floor: the cast in `patch.ts` (a fresh object cannot be typed as `T` without it), the two `biome-ignore format` comments on the RailOS tables in `pieces.ts` and `railway.ts`, and the five external-system `useEffect`s (`usePixiApp` mounts the canvas, `useAutoSave` flushes on hide, `useOperateSession` opens the worker, `TrainContextMenu` listens on the document, `useRecoloredSvg` loads art).

## Where we start (measured on `d58a62e`)

| Bucket | Now | Target | Accepted floor |
|---|---:|---:|---|
| prod type assertion | 43 | ≤ 2 | one generic cast each inside `patch.ts` and `recordOf` |
| prod `fallow-ignore` | 7 | 0 | — |
| prod `biome-ignore` | 6 | 2 | `biome-ignore format` on the two RailOS tables |
| prod `as any` | 1 | 0 | false positive (see PR 0) |
| prod `as unknown as` | 1 | 0 | — |
| test type assertion | 65 | ≤ 5 | — |
| test `as never` | 21 | 0 | — |
| test `as unknown as` | 16 | ≤ 3 | — |
| `useEffect` | 20 | ≤ 5 | real external-system syncs |
| `useLayoutEffect` | 2 | 0 | — |
| unmarked comments | 2,211 | < 500 | — |

The per-file inventory below came from running `rules.ts` (`castLines`,
`newHatches`, `unmarkedComments`) over every scanned file. Its totals match the
baseline exactly.

---

## PR 0: Tooling (do first)

1. **`pnpm guardrails --list [bucket]`**: prints `file:line  bucket  source`
   for every counted item. Working the budgets down without a location list
   means grepping again for each PR.
2. **Don't match the `as …` hatches inside comments.** `sim-bridge.ts:125`
   counts as `as any` because of the prose "the same path as any other dead
   connection". Run the `as any` / `as unknown as` / `as never` regexes on code
   with comments removed (the Babel AST is already parsed for casts), or match
   them on the AST as well. → prod `as any` 1 → 0.

## PR 1: Production quick wins (~22 casts, 1 `as unknown as`)

Local fixes, no change in behavior.

- **`isOneOf` type guard** in `shared/src/util`: `<T extends string | number>(list: readonly T[], v: unknown): v is T => list.some((x) => x === v)`, with no cast in its body. It replaces:
  - `shared/railway/timetable/types.ts:290,294,300,305,310` (5)
  - `shared/sim/clock.ts:28`
  - `shared/railway/map/map.ts:232`
  - `shared/railway/track/track-labels.ts:62`
  - `app/editor/tools/AddTool.ts:266` (`subtype as ParapetType`)
  - `app/components/sim/timetable/TimetableEditor.tsx:524` (Select's `string` → `Action["kind"]`)
  - `app/components/sim/operate/TrainContextMenu.tsx:218,232` (menu ids, with a `const` id tuple)
- **`instanceof` on DOM values**: `TrainContextMenu.tsx:249` (`Node`), `:305` (`HTMLButtonElement`), `ViewportController.ts:276` (`HTMLElement`), `postmessage-transport.ts:26` (`ErrorEvent`).
- **`pop()` loops**: `for (let n = queue.pop(); n; n = queue.pop())` in `map-connectivity.ts:518` and `sim/routes.ts:285`. For `routes.ts:93` (`deadEnd as number`), narrow with a guard.
- **Errors**: `error instanceof Error ? error.message : String(error)` in `railos/timetable.ts:343`.
- **Initial state**: type the initial-state object in `operate-store.ts:86,91` (an annotation or `satisfies OperateState`) in place of the per-field `as`.
- **Worker global** `host/worker-host.ts:11`: `declare const self: DedicatedWorkerGlobalScope;` at module scope, or a separate worker `tsconfig` with `lib: ["WebWorker"]`. → `as unknown as` 1 → 0.

## PR 2: Parse at the boundaries (~10 casts)

PLAN.md §4 already says the transport is "validated with Zod on both ends", and
#21/#23 moved map and timetable loading to schemas. These casts are the places
where that is still missing.

- `transport/postmessage-transport.ts:43` `e.data as In`: take a `z.ZodType<In>` and parse each message. The engine and host each pass their own message schema.
- `lib/documentActions.ts:62`: detect timetables with the timetable schema from #23, not by probing `services` through a cast.
- `lib/db.ts:45`: Dexie's typed-subclass pattern (`class SessionDatabase extends Dexie { sessions!: Table<…> }`).
- `store/timetable-store.ts:202` `patch.ref as ServiceRef`: use the `ServiceRef` constructor or parser.
- `railos/timetable.ts:323` `timeOf(...) as SimTime`: make `timeOf` return `SimTime | null`, and handle `null`.
- `railos/railway.ts:265` `get(...) as ActiveElement` → `?? throw`. `:341`: a `ParapetType[]` lookup table indexed by tag in place of the template-string cast. `:403`: narrow `target` with `instanceof` or a `"setText" in` guard.
- `map/map.ts:517` `arg1 as Text | null`: split the overloaded method into two methods.
- `timetable/validate.ts:389,390`: restructure so that `arrive`/`depart` are narrowed before use (an early `continue` when both are missing).

## PR 3: Correlated unions and keyed records (~9 casts → 2)

- `ActionForm.tsx:76,359,389`, `actionKinds.ts:266`, `sim/timetable.ts:426`: the renderer and formatter maps are indexed by `action.kind`. Use the TS 4.6+ correlated-union pattern: `type ActionOf<K> = Extract<Action, { kind: K }>`, a map typed `{ [K in Action["kind"]]: Renderer<K> }`, and a generic `render<K>(action: ActionOf<K>)` that indexes `map[action.kind]`. This removes the casts without weakening the types.
- `recordOf<K extends string, V>(keys: readonly K[], f: (k: K) => V): Record<K, V>` in `shared/util`, holding the one accepted cast. It replaces `AddPalette.tsx:54,71` and `shortcutGates.ts:142`.
- `TextInputDialog.tsx:58` `Object.keys(patch) as (keyof T)[]`: route through `util/patch.ts`. That keeps the cast in one place (`patch.ts:20`, part of the floor).

## PR 4: Lint and fallow suppressions (7 fallow, 4 biome)

- `biome-ignore noArrayIndexKey`: `TrainInfoTooltip.tsx:47`, `ActionForm.tsx:234`, `TimetableEditor.tsx:357,662`. Give each row a stable key: an id when the row is created, or a key built from the row's content (`${kind}-${time}`) plus a counter for duplicates.
- `fallow-ignore-file unused-file` in `scripts/import-railos-graphics.mjs` and `scripts/png-to-svg.mjs`: declare both as `entry` files in `.fallowrc.json`. They are manually run CLIs, which is what entries are for.
- `ViewportController.ts:75,90,104,119,143` (5): fallow misses their use because `usePixiApp` gets the class through a destructured dynamic import. First check whether the dynamic import still earns its place (an SSR guard or code splitting). If it does, export a `createViewport(...)` factory from the module and call that, so fallow can follow the members. Only fall back to a scoped `.fallowrc.json` rule if that fails.
- Keep `biome-ignore format` in `railos/pieces.ts:17` and `railos/railway.ts:224`. They are hand-aligned tables. Moving the exemption into `biome.json` overrides would only hide it.

## PR 5: Test fixtures (~21 `as never`, ~35 casts)

Add small typed builders to the existing `__tests__/test-helpers.ts` files, next to `defined()`:

- **`simView(overrides: Partial<SimView> = {}): SimView`**: a complete default view. It replaces `as SimView` / `as never` in `mode-store.test.ts` (4), `operateActions.test.ts` (3), `TrainContextMenu.test.tsx`, `TrainDialogs.test.tsx` (2), `sim-bridge.test.ts`, `operateLayers.test.ts:69`, `sessionActions.test.ts:110`, and `AddPalette.test.tsx:14`.
- **Real enum values** in `track-rails.test.ts` (10 `as never`) and `operateArt.test.ts` (3): build the `it.each` tables from `SwitchType` / signal subtype values typed with `satisfies`.
- **`defined()`** for `nodeAt(...) as number` in `routes.test.ts` (7) and `graph.test.ts:61`, for `operateGeometry.test.ts:187,224`, and for `operateLayers.test.ts` child lookups. In `operateLayers.test.ts`, pair it with `instanceof Container/Text/Graphics`.
- **`vi.hoisted((): unknown[] => [])`**: an annotation, not a cast. It applies in `OperatePanel`, `TrainContextMenu`, `TrainDialogs`, and `operateActions` (`ok: true as boolean` becomes `{ ok: boolean }`).
- **DOM roles**: `byRole(role, opts, HTMLButtonElement)`, a helper that checks with `instanceof`. It applies in `OperatePanel.test.tsx` (7), `RailosImportControl.test.tsx:95`, `CanvasState.test.tsx:38`, and `ShortcutsDialog.test.tsx:18`.
- **Ids**: export `SHORTCUT_IDS` as a `const` tuple from `shortcuts.ts` (derive `ShortcutId` from it) and `TRACK_KINDS` from `KIND_META`. That removes `Object.keys(...) as X[]` in `shortcuts.test.ts` (5), `ShortcutsDialog.test.tsx:35`, `track-factory.test.ts:35`, and `track-labels.test.ts:11`.
- Smaller ones: `(err as Error)` → `instanceof` in `documentActionsRailway.test.ts:69`. In `railosImport.test.ts:31,37`, use `Uint8Array.prototype.slice().buffer` or make the API accept `Uint8Array`. For `track-factory.test.ts:96` (an invalid kind on purpose), call through `unknown` and parse.

## PR 6: Test fakes through narrow interfaces (~13 `as unknown as`)

Each of these casts fakes a large class (`PlacementController`, `TextureCache`,
the Pixi track layer, the engine) for code that uses only a few of its members.
The structural fix is to have the code under test depend on a narrow interface
that the real class `implements`. The fake then satisfies that interface with
no cast.

- `PlacementController.instance =` in `documentActionsNew.test.ts:26` and `sessionActions.test.ts:49`; `PlacementController.test.ts:77,85,86`
- `TextureCache` in `toolHarness.ts:97,58` and `TrackColorLayer.test.ts:31,46,72`
- `engine-host-crash.test.ts:27,123`, `engine-host.test.ts:81`: send through the real message type, or through the PR 2 schema with an invalid payload on purpose (`unknown`, parsed)
- `ResizeObserver` stubs in `ModeSwitcher.test.tsx:22`, `Toolbar.test.tsx:17`, `StatusBar.test.tsx:13`: one shared `class StubResizeObserver implements ResizeObserver`, installed with `vi.stubGlobal` in the test setup file
- `db.test.ts:36`, `validate.test.ts:154`, `postmessage-transport.test.ts:24,21`, `memory.ts:20,21`, `fixtures.ts:75`: use typed builders or annotations

What may remain (≤ 3): fakes of third-party Pixi objects where an interface would leak into production code.

## PR 7: Effects (20 → ~5 `useEffect`, 2 → 0 `useLayoutEffect`)

Grouped by the React docs' "You might not need an effect" patterns:

| Pattern | Sites | Replacement |
|---|---|---|
| State mirrored from a prop or store | `SimLayout.tsx` ×2, `TrainDialogs.tsx:270`, `fields.tsx:60,133`, `TextInputDialog.tsx:223`, `NameElementDialog.tsx:63`, `SectionEditPanel.tsx:424` | Derive during render, or reset with `key={…}` |
| Cleanup driven by derived state | `ModeGateNotice.tsx:32` | Render `null` and clear the notice in the store action that removes the reason |
| "Mounted" flag | `ShortcutsDialog.tsx:31`, `useShortcutDisplay.ts:19` | A shared `useHydrated()` on `useSyncExternalStore(noop, () => true, () => false)` |
| Scroll selected row into view | `TimetableEditor.tsx:195,290`, `OperatePanel.tsx:513` | A ref callback on the selected row (React 19 ref cleanup) |
| Theme | `useTheme.ts:36` | Apply in the store's `setTheme`, or through `useStore.subscribe` outside React |
| DOM measure, focus, insert | `TrainContextMenu.tsx:257`, `InlineSvg.tsx:51` (the `useLayoutEffect` pair) | Ref callbacks |
| Async load | `InlineSvg.tsx:16` | React 19 `use()` on a cached promise inside `<Suspense>` |
| **Keep** (external systems) | `usePixiApp.ts:363`, `useAutoSave.ts:27`, `TrainContextMenu.tsx:246` (document listener) | — |
| Maybe | `useOperateSession.ts:18` | Open the session in the mode-switch action, not in reaction to the mode change |

Each replacement needs a component test that covers the behavior first, because
several of these sites have none today.

## PR 8+: Comment sweep (2,211 → < 500)

Split the sweep by directory so each PR stays reviewable (~150–250 comments
each), in order of how many each directory holds:

1. `shared/railway/map` (248, of which 102 are in `map-connectivity.ts`)
2. `app/components/sim` (204)
3. `app/renderer/layers` (173)
4. `shared/railway/track` (142)
5. `app/editor/tools` (125) + `PlacementController.ts` (84)
6. `shared/railway/timetable` (110) + `shared/sim/timetable.ts` (67) + `shared/sim/types.ts` (61)
7. `app/store/editor-store.ts` (99) + `app/lib` (shortcuts, gates, svg)
8. The rest

Apply these rules to every comment:

- **Delete** it when it restates the code, or is a section banner (`// ====`) or a JSDoc line that repeats the signature.
- **Rewrite as `why:`** when it records a reason: a RailOS compatibility quirk, an invariant, an ordering constraint, or a workaround.
- **Turn it into code** when it labels values. For example, the `// 0: top-left` comments on `LINK_OFFSETS` become a named `Link` enum or a keyed object, and comments on fields become better names or branded types.
- Leave public-API JSDoc that carries real contract information (what it throws, units, coordinate space), but start it with `why:`.

The ceiling locks each merged drop in from the merge base, so these PRs can run
in parallel without baseline conflicts.

---

## Order and parallelism

PR 0 comes first, because it gives every later PR its location list. PRs 1–4
touch production code and can run in parallel, except that PR 3 depends on the
`isOneOf` helper from PR 1. PRs 5–6 (tests) and PR 7 (effects) don't depend on
the others. The comment PRs can run at any time; to keep merge conflicts small,
schedule each one after the code PRs that touch the same directory.
