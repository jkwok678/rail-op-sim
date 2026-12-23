# RailOS `.ttb` timetable — format, data model, load & save

Extracted from the C++ source (`TrainUnit.h`, `TrainUnit.cpp`, `InterfaceUnit.cpp`) at branch
`Post_v2.23.4_Dev`. Everything below is what a TypeScript reimplementation needs in order to read,
validate, hold and write timetables byte-compatibly with the original program.

Primary source locations:

| Concern | Location |
| --- | --- |
| Data model | `TrainUnit.h:39-300` |
| File read (validation pass) | `TrainUnit.cpp:11571` `TimetableIntegrityCheck` |
| Entry parse + build | `TrainUnit.cpp:11699` `ProcessOneTimetableEntry` |
| Action tokenizer | `TrainUnit.cpp:12545` `SplitEntry` |
| Train-info tokenizer | `TrainUnit.cpp:13256` `SplitTrainInfo` |
| Repeat tokenizer | `TrainUnit.cpp:13600` `SplitRepeat` |
| Semantic pass | `TrainUnit.cpp:13752` `SecondPassActions` |
| Build into memory | `InterfaceUnit.cpp:24610` `BuildTrainDataVectorForValidateFile` |
| File write | `InterfaceUnit.cpp:4938` / `:5064` `SaveTTButtonClick` / `SaveTTAsButtonClick` |
| Author's design notes | `Timetable Story.txt`, `Timetable restrictions.txt` |

---

## 1. Physical file format

A `.ttb` is **binary**, and is simply a sequence of NUL-terminated byte strings:

```
<entry-0> 0x00 <entry-1> 0x00 <entry-2> 0x00 ...
```

* There is no header, no length prefix, no footer, no version marker. (A `Version = x.y.z` first
  line was prototyped and deliberately abandoned — see the commented-out block at
  `InterfaceUnit.cpp:5026`.)
* An entry is one *logical* timetable line. CR/LF **may** be embedded inside an entry — they are
  display newlines for free-text entries, not separators.
* The final entry may or may not be NUL-terminated; the reader treats EOF as a terminator and
  ignores a zero-length trailing read.
* Validity screen applied when opening for edit (`InterfaceUnit.cpp:3694`): reject the file if any
  byte `c` satisfies `c > 0 && c < 32 && c != 13 && c != 10`. Note `c` is a **signed char**, so
  bytes ≥ 0x80 are negative and therefore allowed — this is how extended characters in location
  names pass (changed at v2.16.0/v2.17.0). In TS, work on raw bytes and only reject
  `0x01–0x09, 0x0B, 0x0C, 0x0E–0x1F`.
* Max entry length is 10,000 bytes; ≥ 9998 is treated as a corrupt file.
* Encoding is whatever the Windows ANSI code page was. Treat as `latin1`/bytes on read, preserve
  bytes on write, and only decode for display.

### Writing

Saving is trivially the inverse (`InterfaceUnit.cpp:5038`):

```cpp
for (each entry in TimetableEditVector) TTBLFile << entry.c_str() << '\0';
```

Opened `std::ios_base::binary` so embedded `\r\n` pairs are written verbatim. **No trailing
newline, no extra NUL beyond the one after the last entry.** The in-memory edit model is just
`vector<AnsiString>` — a list of raw entry strings. The parsed `TrainDataVector` is never written
back out; the text *is* the source of truth.

In the editor, a service entry is displayed one action per line in a memo box and re-joined with
commas on save (`InterfaceUnit.cpp:4806-4818`) — commas are the action separator, newlines are not.
Trailing commas are stripped.

---

## 2. Logical document structure

```
[ preamble entries ... ]       ignored, any content
<start-time entry>             first entry whose first 5 chars parse as HH:MM
[ service / comment entries ]  until the first blank-or-all-commas entry, or EOF
[ trailing entries ... ]       ignored
```

* **Preamble**: entries are fed to the parser one at a time; each that fails to parse as a start
  time is silently discarded. No error. If EOF is reached without finding one:
  *"Timetable invalid - unable to find a valid start time on its own line"*.
* **Start time**: only the first 5 characters matter; anything after is ignored. It sets both
  `TTClockTime` and `TimetableStartTime`.
* **Terminator**: the first entry that is empty **or consists only of commas** (an Excel export
  artefact) ends the timetable. Everything after is ignored.
* **Comments**: an entry whose first character (after space-stripping) is `*` is ignored but does
  not terminate.
* A file must contain a start time **and at least one service**, else
  *"Timetable has too few or no relevant entries"*.

### Whitespace normalisation (`StripSpaces`, `TrainUnit.cpp:16416`)

Applied to the whole entry before anything else:

1. Strip leading spaces.
2. Strip trailing spaces.
3. Strip spaces **immediately after** every `,` and `;`.
4. Strip spaces **immediately before** every `,` and `;`.

Spaces elsewhere (inside location names, between the two `Snt` element IDs) survive.

---

## 3. Service entry grammar

```
ServiceEntry := TrainInfo "," Action { "," Action } [ "," Repeat ]
```

The **service reference** for error messages is the text before the first `;` or `,` (whichever
comes first), or the first 8 characters if neither is present (`TrainUnit.cpp:11840`).

### 3.1 TrainInfo (`SplitTrainInfo`)

Semicolon-separated. The **semicolon count** selects the form; 0, 1, 6 and 7 are the only legal
counts:

| `;` count | Form |
| --- | --- |
| 0 | `ServiceRef` |
| 1 | `ServiceRef;Description` |
| 6 | `ServiceRef;Description;StartSpeed;MaxRunningSpeed;Mass;MaxBrakeForce;GrossPower` |
| 7 | …`;SignallerSpeed` |

Forms 0 and 1 are for *continuing* services (`Sfs`, `Sns`, `Sns-sh`, `Sns-fsh`) — the train already
exists. Forms 6 and 7 are for services that create a train (`Snt`, `Snt-sh`).

Field rules and unit conversions:

| Field | Input unit | Validation | Stored as |
| --- | --- | --- | --- |
| ServiceRef | — | see §3.4 | `HeadCode` **and** `ServiceReference` (both full) |
| Description | — | non-empty, ≤ 60 chars, no control chars | `FixedDescription`; sets `ExplicitDescription` |
| StartSpeed | km/h | digits only | int; clamped to 400 (warn) |
| MaxRunningSpeed | km/h | digits only | int; **error** if > 400 or < 10 |
| Mass | tonnes | digits only, non-zero | `×1000` → kg; clamped to 10 000 000 kg (warn) |
| MaxBrakeForce | tonnes-force | digits and `.` | `MaxBrakeRate = force*1000 / massKg * 9.81` m/s² |
| GrossPower | kW | digits only | `×1000` → W, then `PowerAtRail = W * 0.8` |
| SignallerSpeed | km/h | digits only; default `30` when `;` count is 6 | clamped to \[10, 400] (warn) |

Brake-force clamps applied **before** converting to a rate: if `forceKg/massKg > 1` set
`forceKg = massKg`; if `< 0.01` set `forceKg = 0.01 * massKg`.

Power special cases: `0` → `0.1` W (avoids a divide-by-zero downstream); `0 < p < 10 000` W →
`10 000` W; `> 100 000 000` W → clamped.

Limits are `TTrain::MaximumSpeedLimit = 400`, `MaximumMassLimit = 10000000`,
`MaximumPowerLimit = 100000000` (`TrainUnit.h:324-330`).

> The "high/low" clamp warnings are one-shot per load — the flags `SSHigh`, `MassHigh`, `BFHigh`,
> `BFLow`, `PwrHigh`, `SigSHigh`, `SigSLow` on the controller suppress repeats and are reset before
> each load.

### 3.2 Action entries (`SplitEntry`)

Parsed strictly in this order:

1. Leading `W` → `Warning = true`, strip it. (`W` is rejected later on `Frh` and `Fjo`.)
2. Exact string `Frh` → `FinRemHere`, Finish, AtLocation. This is the only action with no time.
3. Length < 7 → fail.
4. `;` **must** be at index 6 (1-based). Chars 1–5 are a time (§3.3).
5. If the remainder starts `\d\d:` → **TimeTimeLoc**: `arr;dep;Location[;MinDwell]`.
6. Else if there is no further `;`: the second field is `cdt` (→ `TimeCmd`) or a location
   (→ `TimeLoc`, default dwell).
7. Else if the second field is a **valid location and not a command word** → `TimeLoc` with an
   explicit `MinDwell` in the third field.
8. Else the second field is a command; the `;` must be at index 4, 7 or 8 (commands are 3, 6 or 7
   characters). Remaining text splits into `Third` and optional `Fourth` at the next `;`.

`MinDwellTime` is seconds, digits only, **≥ 30**, default `30.0`. It is only legal on an arrival —
`SecondPassActions` errors if a resolved *departure* carries one.

Command table (`Second` = command, then `Third`/`Fourth`):

| Command | FormatType | Sequence | Location | Shuttle | Third | Fourth |
| --- | --- | --- | --- | --- | --- | --- |
| `Snt` | `StartNew` | Start | *unset* † | No | `rearID frontID` | `S` = signaller control |
| `Snt-sh` | `SNTShuttle` | Start | AtLocation | Yes | `rearID frontID` | shuttle headcode |
| `Sfs` | `TimeCmdHeadCode` | Start | AtLocation | No | other headcode | — |
| `Sns` | `TimeCmdHeadCode` | Start | AtLocation | No | other headcode | — |
| `Sns-sh` | `SNSShuttle` | Start | AtLocation | Yes | `Fxx-sh` headcode | non-repeating headcode |
| `Sns-fsh` | `SNSNonRepeatFromShuttle` | Start | AtLocation | Yes | non-repeating headcode | — |
| `jbo` | `TimeCmdHeadCode` | Intermediate | AtLocation | No | other headcode | — |
| `fsp` | `TimeCmdHeadCode` | Intermediate | AtLocation | No | new headcode | `AA-BB` split distribution |
| `rsp` | `TimeCmdHeadCode` | Intermediate | AtLocation | No | new headcode | `AA-BB` split distribution |
| `cdt` | `TimeCmd` | Intermediate | AtLocation | No | — | — |
| `dsc` | `TimeCmdDescription` | Intermediate | AtLocation | No | new description | — |
| `cms` | `TimeCmdMaxSpeed` | Intermediate | AtLocation | No | new max speed (km/h) | — |
| `pas` | `PassTime` | Intermediate | EnRoute | No | location | — |
| `Fns` | `TimeCmdHeadCode` | Finish | AtLocation | No | new headcode | — |
| `Fjo` | `TimeCmdHeadCode` | Finish | AtLocation | No | other headcode | — |
| `Frh` | `FinRemHere` | Finish | AtLocation | No | — | — |
| `Fer` | `ExitRailway` | Finish | EnRoute | No | space-separated exit element IDs | — |
| `F-nshs` | `FNSNonRepeatToShuttle` | Finish | AtLocation | Yes | non-repeating headcode | — |
| `Frh-sh` | `TimeCmdHeadCode` | Finish | AtLocation | Yes | shuttle headcode | — |
| `Fns-sh` | `FSHNewService` | Finish | AtLocation | Yes | shuttle headcode | non-repeating headcode |
| *(none)* | `TimeLoc` | Intermediate | AtLocation | No | location [; min dwell] | — |
| *(none)* | `TimeTimeLoc` | Intermediate | AtLocation | No | `arr;dep;location[;dwell]` | — |

† `Snt`'s `LocationType` cannot be decided at parse time; it is resolved in the second pass by
`IsSNTEntryLocated` (`TrainUnit.cpp:16516`) — see §5.

`dsc` payload: ≤ 60 chars, no control characters.
`cms` payload: digits only, 10 ≤ v ≤ 400.
`AA-BB` split distribution: length 3–6, contains `-`, mass % in \[1, 99], power % in \[0, 100];
default `"50-50"`.
`Fer` ID set: characters limited to digits, space, `N` and `-`; each ID must resolve to a
`Continuation` track element; duplicates rejected.

The command word list used by the "is this a location or a command?" test (`NotACommand`,
`TrainUnit.cpp:13003`) is: `Snt Sfs Sns Sns-fsh Snt-sh Sns-sh pas jbo fsp rsp cdt dsc cms Fns Fjo
Fer Frh-sh Fns-sh F-nshs Frh`.

### 3.3 Time (`CheckTimeValidity`)

First 5 characters must be `HH:MM`: `[0-9][0-9]:[0-5][0-9]`. Anything beyond 5 chars is discarded.
Value = `(HH + MM/60) / 24` **days** (a Delphi `TDateTime`). Rejected if
`HH + MM/60 >= 95.98334` — the clock runs to 95:59, i.e. four days of operation.

`-1` (as a `TDateTime`) is the sentinel for "not set" on `EventTime`/`ArrivalTime`/`DepartureTime`.

### 3.4 Headcode / service reference (`CheckHeadCodeValidity`)

* Length 4–8.
* Every character printable ASCII, `0x20`–`0x7E`.
* The **last four** characters must be `[A-Za-z0-9]` — that is the headcode proper; the leading up
  to 4 characters are the uniquifying prefix.

Rationale (from `Timetable restrictions.txt`): the validator requires every cross-reference between
two services to be unique, so the 4-char prefix exists purely to let the same headcode link to many
different services.

### 3.5 Location (`CheckLocationValidity`)

* Non-empty.
* Must **not** start with `\d\d:` (that would read as a time).
* No `,`, no `;`, no byte < 0x20 (signed-char check, so ≥ 0x80 allowed).
* When validating against a loaded railway: must be an allocated timetabled location name, and must
  **not** be a continuation name (trains can't stop at a continuation).

### 3.6 Repeat (`SplitRepeat`)

`R;mm;dd;nn`, exactly three `;`, first two characters `R;`.

* `mm` — minute increment, 1–3 digits, non-zero.
* `dd` — headcode digit increment, 1–2 digits, may be `0`. If `> 0`, the service reference's last
  two characters must both be digits.
* `nn` — number of repeats, 1–4 digits, non-zero.

Stored as an `ActionVectorEntry` with `FormatType = Repeat`, reusing
`RearStartOrRepeatMins = mm`, `FrontStartOrRepeatDigits = dd`, `NumberOfRepeats = nn`. It must be
the last entry and nothing may follow it.

Derived values:

```
repeatTimeDays(base, n, incMins) = base + (n * incMins) / 1440
repeatHeadCode(base, n, incDigits):
    if last two chars of base are not digits -> base unchanged
    d = int(base[2..3]) + incDigits * n ; while d >= 100: d -= 100
    return base[0..1] + zeroPad2(d)
```

(`TrainUnit.cpp:16903`, `:16937`.) Note `repeatHeadCode` indexes characters 3–4 of the **4-char**
headcode, so it must run after the service reference has been stripped to 4 characters.

---

## 4. Structural checks at parse time (`ProcessOneTimetableEntry`)

Beyond per-token validation:

* At least one `,` in the entry, unless the sole action is a signaller-control `Snt` (detected as
  `remainder[7..9] == "Snt"` and last character `'S'`).
* The first action must have `SequenceType == Start`.
* `Snt` / `Snt-sh` require full train info: headcode, description, max running speed, mass and
  brake rate all non-default. Power **may** be zero (allowed since v2.4.0).
* `Sfs` / `Sns` / `Sns-sh` / `Sns-fsh` require a headcode, and must **not** carry start speed, max
  running speed, mass, brake force or power.
* A signaller-control `Snt` may only be followed by a repeat.
* Once a Finish action has been seen, the only thing that may follow is a repeat.
* The last action must be a Finish or a Repeat.
* `W` (warning) prefix is rejected on `Frh` and on `Fjo` (use `W` on the matching `jbo` instead).

Everything is checked twice: once with `FinalCall = false` (validate only, no state), then again
with `FinalCall = true` (build `TrainDataVector`). Reimplementations can collapse this into a
single build-then-validate pass; the two-pass shape exists because the original wanted to validate
without disturbing a loaded timetable.

---

## 5. Semantic pass (`SecondPassActions`)

This is the ~2 000-line stage that turns the flat action list into a linked, located, timed
structure. Its own header comment (`TrainUnit.cpp:13752-13840`) is the authoritative running order;
condensed:

**Per-service preliminaries**
1. At least one action.
2. Signaller-control start ⇒ no further actions except a repeat; otherwise ≥ 2 actions.
3. First action is a Start; no other action is a Start.
4. `Snt` + immediate finish ⇒ finish may not be `Fns-sh` or `Frh-sh`.
   `Sns`/`Sfs` + immediate finish ⇒ must be `Frh` or `Fjo`.
   `Snt-sh`/`Sns-sh`/`Sns-fsh` ⇒ next action may not be a finish.
5. A repeat is last; a finish is last or last-but-one.

**Location naming** — every AtLocation action must end up with a `LocationName`:
1. Located `Snt`/`Snt-sh`: take the start element's location; successor must be an AtLoc successor.
   Unlocated `Snt`: successor must be a moving successor. Unlocated `Snt-sh` is an error.
2. `Sns-sh`/`Sns-fsh`: name from the following `TimeLoc` departure.
3. Link integrity is checked *first* (duplicate refs, then cross-refs, then non-repeating shuttle
   refs) because the naming steps emit errors if a link is missing.
4. Name every `Fns` by walking **backwards** to the nearest named event or a located `Snt`.
5. Name the linked `Sns` (same event time) from its `Fns`.
6. Name every `fsp`/`rsp` the same way, then name the linked `Sfs` from it.
7. Fill remaining AtLoc commands from the preceding named event.
8. Final sweep: any AtLoc action still unnamed is an error, with a command-specific message.

This is where the two documented restrictions come from (`Timetable restrictions.txt`): an `Fns`
cannot immediately follow an `Sns`/`Sfs` (the predecessor has no name yet), and a service cannot
both split from and rejoin the same service reference (two links would be ambiguous).

**Time resolution** — `TimeLoc` carries a single time which is *contextually* an arrival or a
departure (`TrainUnit.cpp:14987-15110`):

```
if first action is Snt with LocationType == EnRoute:   lastWasArrival = false   // train is moving
else:                                                  lastWasArrival = true    // train is stopped
for each TimeLoc in order:
    if lastWasArrival:  DepartureTime = EventTime; lastWasArrival = false
    else:               ArrivalTime   = EventTime; lastWasArrival = true
    EventTime = -1
```

`TimeTimeLoc` already carries both. Post-conditions asserted afterwards: every `TimeLoc` has exactly
one of arr/dep set and `EventTime == -1`; every command has `EventTime` set and arr/dep `== -1`;
repeats have no times. A dwell-time warning fires when `departure - arrival < MinDwellTime`.

**Remaining checks**: successor legality for `TimeLoc` (now that arr/dep is known), monotonically
non-decreasing times through a service, location consistency, same location not appearing twice
before a `cdt` (a warning since v2.6.0, tracked in `TwoLocationList`), no continuation names
anywhere, shuttle integrity, and no repeat time exceeding 95:59.

**Finalisation**
* `NumberOfTrains = NumberOfRepeats + 1` when a repeat is present, else `1`; push that many
  `TrainOperatingData` records (`TrainUnit.cpp:15700`).
* Strip every `HeadCode`, `OtherHeadCode` and `NonRepeatingShuttleLinkHeadCode` down to its last 4
  characters (`StripExcessFromHeadCode`). `ServiceReference` retains the full 8.
* Build the continuation train-expectation multimap.

On any failure `TrainDataVector.clear()` is called — a failed load leaves no partial timetable.

### Allowable successors

The complete table is in `Timetable Story.txt` and is worth transcribing verbatim into the TS
validator. The two predicates it is built from (`TrainUnit.cpp:15814`):

```
movingSuccessor(e) = e.format == TimeLoc || e.format == TimeTimeLoc
                     || e.command == "pas" || e.command == "Fer"

atLocSuccessor(e)  = e.format == TimeLoc
                     || e.command in { jbo, fsp, rsp, cdt, dsc, cms,
                                       Frh, Fns, Fjo, Frh-sh, Fns-sh, F-nshs }
```

Called only when the train's state is already known, so a `TimeLoc` found by `movingSuccessor` is
necessarily an arrival and one found by `atLocSuccessor` is necessarily a departure.

---

## 6. Data model

`TrainUnit.h:39-300`. See `timetable-types.ts` for the direct TypeScript translation.

```
TrainDataVector : TTrainDataEntry[]          // the whole timetable, one entry per service
  TTrainDataEntry
    HeadCode, ServiceReference, FixedDescription : string
    ExplicitDescription : bool
    StartSpeed, SignallerSpeed : int (km/h)
    MaxRunningSpeed : double (km/h)
    Mass : int (kg)
    MaxBrakeRate : double (m/s²)
    PowerAtRail : double (W)
    NumberOfTrains : int                     // repeats + 1
    ActionVector : TActionVectorEntry[]
    TrainOperatingDataVector : TTrainOperatingData[]   // runtime, one per repeat
  TActionVectorEntry
    LocationName, Command, OtherHeadCode,
    NonRepeatingShuttleLinkHeadCode,
    SplitDistribution, NewDescription,
    NewMaxSpeed, OneLineText : string
    SignallerControl, Warning : bool
    MinDwellTime : double (seconds, default 30)
    NumberOfRepeats : int
    RearStartOrRepeatMins    : int   // dual purpose: Snt rear element | repeat minutes
    FrontStartOrRepeatDigits : int   // dual purpose: Snt front element | repeat digits
    EventTime, ArrivalTime, DepartureTime : TDateTime (days; -1 = unset)
    ExitList : int[]                 // TrackVector positions, Fer only
    FormatType, LocationType, SequenceType, ShuttleLinkType : enum
    LinkedTrainEntryPtr : *TTrainDataEntry              // fsp/rsp↔Sfs, Fjo↔jbo, Fns↔Sns, shuttles
    NonRepeatingShuttleLinkEntryPtr : *TTrainDataEntry  // shuttle ↔ non-shuttle links
    Reminder : uint                  // runtime only, never in the .ttb
```

Notes for the port:

* `OneLineText` holds the verbatim source text of the action. Keeping it is what makes round-trip
  editing and error messages possible — preserve it.
* `RearStartOrRepeatMins` / `FrontStartOrRepeatDigits` are genuinely overloaded by `FormatType`. In
  TS, prefer a discriminated union over the two int fields (the types file shows both).
* The two `TTrainDataEntry*` pointers become cyclic object references or index pairs. Index pairs
  serialise; pointers don't.
* `Reminder` is set from the UI and persisted only in `.ssn` session files
  (`InterfaceUnit.cpp:22753`, `:23505`). It never appears in a `.ttb`.
* Enum values are **ordinal and load-bearing** in session files — `TActionEventType` in particular
  is written as an integer, which is why the source carries the warning *"IF ADD ANY ENSURE ADD AT
  END"* (`TrainUnit.h:39`). If the TS port ever reads `.ssn`, keep the ordinals.

---

## 7. Session files (`.ssn`) — for reference

A session embeds the timetable rather than referencing it
(`InterfaceUnit.cpp:24168` save, `:24287` load):

1. The `.ttb` byte stream is copied verbatim into the session file.
2. Followed by the literal string `***End***` as a NUL-delimited marker.
3. Followed by the runtime `TrainOperatingData`: service count, then per service the operating-data
   count and per record `TrainID`, `EventReported` (enum ordinal), `RunningEntry` (enum ordinal).

On load the embedded bytes are written back out to a temp `.ttb`, and the ordinary loader runs on
it. If the TS port needs session support, mirror this: the timetable is *always* reconstructed by
re-parsing text.

---

## 8. Suggested shape for the TS port

1. **`TtbFile`** — pure byte layer: `parseEntries(bytes): string[]` / `serialiseEntries(string[]):
   Uint8Array`. No timetable semantics. This alone gives you lossless round-trip.
2. **`parseService(entry)`** — §3, producing a `ParsedService` with `OneLineText` retained.
   Railway-independent: pass `checkLocationsExistInRailway = false` and it needs no track data.
3. **`resolve(services, railway?)`** — §5. Split it into railway-independent parts (time
   resolution, successor legality, link cross-references, repeat expansion) and railway-dependent
   parts (location existence, `Snt` element IDs, `Fer` exit IDs, continuation names). The
   independent parts cover most of the validator and are what you want for an editor.
4. Keep every error message string; they are the timetable author's entire debugging surface, and
   users search for them verbatim.

`timetable-types.ts` and `timetable-parser.ts` in this directory implement steps 1–2 and the
railway-independent half of step 3.

---

## 9. Gotchas found while porting

Verified against the C++ by reading, and reproduced in `smoke.ts`:

* **`Frh` takes no time.** It is the literal three-character entry `Frh`, matched before any other
  rule. `13:00;Frh` is *not* an error — with no railway loaded it parses as a `TimeLoc` at a
  location called "Frh", because `CheckLocationValidity` accepts any well-formed string when
  `CheckLocationsExistInRailway` is false.
* **Location-vs-command ambiguity is resolved by the railway.** `10:00;zzz;1A01` with no railway is
  read as "location `zzz`, minimum dwell `1A01`" and fails with
  *"Invalid character in minimum dwell time"*. With a railway loaded, `zzz` is not a valid location,
  so it falls through to the command branch and produces the expected "not a command" failure.
  Error-message quality therefore depends on whether a railway is attached — match this rather than
  trying to improve on it, or validated timetables will diverge.
* **`NotACommand` guards only the explicit-dwell branch**, not the bare-location branch (it was
  added at v2.23.0 for the dwell-time feature). So `10:00;cdt` is the `cdt` command, but
  `10:00;fsp` — no third field — would be read as a location named `fsp`.
* **Delimiter position is checked, not just presence.** The `;` after a command must be at 1-based
  position 4, 7 or 8, because every command is 3, 6 or 7 characters. A 4- or 5-character token in
  that slot is rejected outright rather than reported as an unknown command.
* **Trailing commas are stripped** before the action list is split — Excel exports produce them, and
  an entry of nothing but commas terminates the timetable.
* **`Mass` is the only train-info field that is a hard error at zero.** Power may legitimately be
  zero (unpowered stock, allowed since v2.4.0); it is stored as 0.1 W to keep the acceleration
  maths finite.
* **`getRepeatHeadCode` rewrites characters 3–4**, so it must only run after headcodes have been
  truncated to four characters at the end of the semantic pass. Running it against a full 8-char
  service reference silently corrupts the result.
