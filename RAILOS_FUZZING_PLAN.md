# RailOS import fuzzing — Plan and outcome

> Goal: any `.rly` / `.ttb` text, however broken, either converts into a railway
> and timetable that pass the same checks as a saved file, or fails with a single
> named error type. It never throws an unexpected exception or hangs, it never
> hands the editor a document the editor's own loader would refuse, and it
> never drops part of a file without saying so.

**Status: built** on `fix/railos-import-fuzzing`.

---

## 1. What was wrong (audited 2026-12-09)

| Problem | Where | Found by |
|---|---|---|
| A preferred direction with an unknown compass code crashed the import with `RangeError` | `linkOf` called while reading, `railway.ts` | probe, then fuzzing |
| Two different track pieces on one cell crashed it with `ElementAlreadyExistsError` | `map.addTrack` via the active loop | probe, then fuzzing |
| A tag outside RailOS's table (e.g. 500) crashed it with `RangeError` | `linksOf` before the piece check | review |
| `"1e3"` was read as `1` and `"12abc"` as `12` | `Lines.int` used `parseInt` | probe |
| A non-number dwell, speed, train figure or repeat became `NaN`, so the whole timetable failed the schema | `Number(...)` in `timetable.ts` | fuzzing |
| A concourse or parapet on an occupied cell, a level crossing that could not be placed, an inactive piece of an unknown or active tag, and a second platform on an unsupported side all vanished with no warning | `placeInactive` | review |
| A gap whose partner was missing or not a gap was left unconnected without a warning; a partner that was not a gap could leave the map's two-click pairing half-set | `pairGaps` | review |
| Import output skipped the schema gate that opening a saved file goes through | `convertRailosFiles` | audit |
| The welcome screen threw RailOS warnings away | `readRailwayFile` / `readTimetableFile` | audit |

The Lea Valley fixture converts exactly as before, with the same warnings.

## 2. Contract (enforced by property tests)

- **C1, one error type:** the converters return or throw `InvalidRailosFileError`, nothing else.
- **C2, the railway is loadable:** it passes `parseSerializedMap`, and saving and reloading it gives the same document.
- **C3, the timetable is loadable:** it passes `parseTimetable`, `validateTimetable` does not throw, and refs are unique. Validation *issues* are allowed, because they are how Operate is already blocked cleanly.
- **C4, `.ttb` stays partial:** breaking one entry removes only that service, and a warning names it.
- **C5, bounded:** each conversion finishes inside `CONVERT_BUDGET_MS` (250 ms).
- **C6, app boundary:** `convertRailosFiles` throws only `RailosImportError`.
- **C7, no silent drops:** every active and inactive element is either in the map or named by a warning at its cell.

There is deliberately no catch-all in the shared converters, because it would hide the bugs the fuzz tests are meant to find.

## 3. Decisions

- **D1, unknown compass code:** that preferred direction is dropped with a warning. Compass codes stay raw until the build step, and `compassLink` returns `null` instead of throwing.
- **D2, pieces sharing a cell:** checked against RailOS's `TrackUnit.cpp`.
  - `TrackMap` is a `std::map`, so RailOS holds one active piece per cell. Inactive pieces use a multimap with up to two per cell, which is how a track has a platform on each side.
  - `TrackPush` silently ignores an exact repeat of the same piece on its cell.
  - The editor's placement tables (`TopPlatAllowed`, `NameAllowed`, `LevelCrossingAllowed`, …) allow a track with platforms, a named location or a level crossing.

  Our map model already supports every one of those combinations. So the import:
  - ignores an exact repeat silently, as RailOS does;
  - keeps the first piece of any other active clash and warns, naming both pieces;
  - places allowed inactive combinations;
  - warns for anything the model refuses.
- **D3, numbers:** `Lines.int` accepts only `/^-?\d+$/` within the safe-integer range. In a `.ttb`, `numberField` skips the entry with a warning.
- **D4, extreme coordinates:** the map schema accepts any number, so they convert. ±2³¹ is in the fuzz range and passes C2.
- **D5, where warnings are shown:** the RailOS import dialog already lists them. The welcome screen now carries `warnings` on `LoadedRailway` / `LoadedTimetable`. Once the documents are applied, `ImportWarningsNotice` (backed by `import-notice-store`) shows which files were imported with how many warnings, plus a list you can expand. It stays until dismissed.

## 4. Where it lives

- `packages/shared/src/railway/railos/__tests__/`
  - `railos-builders.ts`: the `buildRly` / `ttb` helpers, shared by both test files.
  - `railos-arbitraries.ts`: generators for well-formed files with bad content, line-damaged files, field-damaged timetables, and Latin-1 noise.
  - `railos-fuzz.test.ts`: C1–C5 and C7.
  - `fuzz-config.ts`: `FC_RUNS` (default 1000) and `FC_SEED`.
  - `railos.test.ts`: a named regression test for each bug above.
- `packages/app/src/lib/__tests__/`
  - `railosFuzz.test.ts`: the Lea Valley `.rly` / `.ttb` damaged at the line or field level (C6 and the gate). It runs at `FC_RUNS / 20`.
  - `railosImportGate.test.ts`: a stubbed converter that returns an invalid timetable is refused, and the error names the file.

Long local session:
`FC_RUNS=200000 pnpm --filter @rail-op-sim/shared exec vitest run src/railway/railos`.
To replay a CI failure, add `FC_SEED=<seed>`.

## 5. Verification

- The fuzz tests fail against the original converters, with the compass `RangeError` and the `NaN` timetable, and pass against the fixed ones.
- 200,000 runs per shared property passed with no failures.
- `pnpm test`, `pnpm check`, `pnpm typecheck` and `pnpm guardrails` all pass.
