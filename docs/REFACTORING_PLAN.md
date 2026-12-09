# Composer's Friend 2.0: refactoring plan

Branch `refactor-2026`. Written 2026-12-09. Companion document: [BUG_AUDIT.md](BUG_AUDIT.md).

## 1. Where the project stands

- **One script holds everything.** `js/composer-tools.js` is 3,081 lines of ES5 with every name global, plus a 160-line inline bootstrap in `index.html`. There is no build step, no package manifest and no test.
- **The DOM is the state store.** Play order is read back from the order of list elements, the selection from a CSS class, clicked notes from class names. The same data also lives in arrays and object fields, and the two drift apart. Most of the hard-to-catch sequencer bugs come from this.
- **D3 is used only as a DOM helper.** No data joins, scales, layouts or transitions appear anywhere. Three SVG files are fetched at runtime and addressed by ids.
- **The library has already forked.** Sax Player's Friend (sibling repository) carries its own diverged copy of `composer-tools.js` and a note sequencer that is a modified copy of the chord sequencer. Fixes made there never came back here, and features added here never went there.
- **The audit found a long tail of real defects.** 118 claims were checked independently: 110 confirmed, 7 confirmed in corrected form, 1 refuted, with 39 more noticed along the way. Merging reports of the same defect leaves 69 distinct ones: 1 high, 16 medium, 52 low. A user of the page can hit 46 of them. The register is in [BUG_AUDIT.md](BUG_AUDIT.md).

## 2. Decisions

Taken with the owner on 2026-12-09 unless marked otherwise.

| Topic | Decision |
|---|---|
| Language and output | TypeScript with a compile step. The build emits ES modules with type declarations for bundler users and one IIFE file with a `ComposersFriend` global for script-tag users. |
| Migration style | Clean rewrite per layer, bottom-up, with the legacy script kept as a test oracle. Not an incremental wrap of the old file (section 5 explains why). |
| View layer | Lit 3 custom elements, e.g. `<cf-fretboard tuning="E2A2D3G3B3E4">`. Views stay thin; the core imports nothing from Lit. |
| SVG | Everything is drawn by code. No SVG documents are fetched or embedded as markup. Irregular shapes (clefs, accidentals, hand-tuned diagram positions, later the sax keys) are kept as small typed geometry tables. |
| Sequencer | One generic sequencer core for both apps. Chords and single notes are two payload types. No tracks or arrangement layer yet; the only rearranging is moving a step. |
| Ties | The seven rules in section 4.3. |
| Naming | The signalling between widgets is called **bus signalling**. "Glue" refers only to the legacy `InstrumentGlue` objects. |
| Dropped libraries | D3, d3-simple-slider, UIkit, jQuery, jQuery UI, Mousetrap and the unused vendored WEBMIDI.js. |
| Audio | Tone.js 15 stays, behind two small interfaces (a transport and a note sink). |
| MIDI | The browser's Web MIDI API directly, behind an adapter. Access is requested only when the user turns MIDI on, with a timeout. |
| Toolchain (lead's choice, reversible) | TypeScript 7.0, Vite 8, Vitest 5, fast-check 4, Biome 2, Playwright for end-to-end checks. One package with subpath exports, not a monorepo. |

### Still open (owner's call)

1. **Music theory: wrap the `tonal` library or stay in-house?** Recommendation: wrap it behind `core/theory`, keep the 24 chord types and all tunings as in-house data. It gives correct enharmonic spelling, keys, modes and chord detection; the cost is about 15 KB gzipped. The sequencer core does not depend on this choice.
2. **Where does the sax app live?** Either a second app in this repository or its own repository that depends on the published package. Recommendation: this repository, so the two cannot fork again.
3. **Salamander piano samples (8.7 MB, unused today).** Keep the mp3 set for a sampler voice in the demo app, or delete. The ogg duplicates can go either way.
4. **Compatibility with the old global names.** If anything outside this repository loads `js/composer-tools.js` from the live site or calls `comptoolsFretboard`, `get_chord` and friends, keep the legacy path served. Otherwise 2.0 is a clean break.
5. **Licence and package name.** The repository has no licence file, and the npm name `composers-friend` has not been checked. `package.json` is marked private until this is settled.

Raised by the review of the sequencer core, and left as specified until decided:

6. **Auditioning a chord outside playback.** The old app sounds a chord when it is clicked or added. The core has no preview call yet, because it is undecided whether a preview is ignored while the loop plays or goes to a sink of its own.
7. **Seeing a take while it is recorded.** The old sax app adds each note as it is played. The recorder writes the whole quantised take when recording stops.
8. **Sticky length after a recorded take.** In the old sax app the last recorded length became the length of the next new note. Here only "set length" and "longer / shorter" do that.
9. **Part names.** A new part is named after the number of parts at that moment, so names can repeat after a part is removed. Either show positions instead of names, or pick the smallest unused number.
10. **Differences from the old text import** that the parity tests pin and that need a nod: a length outside the ladder is kept as written where the old app replaced it with 1/2; chord entries must have every field; `Cb`, `Fb`, `E#` and double accidentals are read correctly where the old app stored C.

## 3. Target architecture

### 3.1 Layers

```
src/
  core/          headless: no DOM, no audio library, no MIDI
    time/        exact fractions, durations, ladders, tempo
    pitch/       MIDI notes, pitch classes, note names, chord table
    theory/      scales, keys, spelling, tunings                      (P1)
    sequencer/   steps, store, commands, compiler, player, text, recording
    instruments/ fretboard, keyboard and fingering models             (P3)
    bus/         typed signals: note picks, highlights, playhead      (P3)
    testing/     fake transport and recording sink for tests
  audio/         Tone.js transport and sinks, Web MIDI output         (P4)
  ui/            Lit custom elements, SVG drawn by code               (P5)
  app/           the demo application                                 (P6)
tests/
  legacy/        the old script as an oracle; parity tests
  e2e/           browser checks of the built site                     (P6)
```

Dependency direction: `core` imports nothing outside itself; `audio` and `ui` import `core`; `app` imports all three.

Two mechanisms enforce this, so it cannot erode quietly:

- `core` is compiled without the DOM type library, so `document`, `window`, `setTimeout` and `console` are compile errors there.
- A lint rule bans the same globals in `core`.

### 3.2 Open ends

Each row is a seam that exists so a feature can be added without touching the rest.

| To add | What you write | Nothing else changes because |
|---|---|---|
| A scale, chord type or tuning | A row in a data table | Theory functions read the tables |
| An instrument (ukulele, sax fingering chart) | A model (pitch to position) and a view | Views listen to the bus; they do not know each other |
| A new kind of step (drum hit, arpeggio pattern) | A `StepKind`: pitches, equality, label, text form | The store, compiler and player are generic over the payload |
| A sound output (sampler, MIDI file writer) | A `NoteSink` | The player fans out to any number of sinks |
| A different clock | A `TransportPort` | The player schedules in musical time and owns no timer |
| A note input (MIDI keyboard, on-screen keys) | Calls into the recorder | Recording is a pure quantiser plus one store command |
| A file format | A text or binary codec over plain sequence data | The state is plain serialisable data |
| Notation | A renderer over the compiled timeline | The timeline already says what sounds when |
| Undo and redo | A history list around the store | Every edit is a command returning a new immutable state |
| Tracks and arrangement | A layer that references sequences | Deferred on purpose; `Sequence` stays the unit |

## 4. The sequencer core

Built first, on the owner's request, and verified on 2026-12-09: typecheck and lint are clean, 1,191 tests pass, and every line of `src/core` is covered. Source: `src/core/sequencer/`; public surface: `src/core/index.ts`.

### 4.1 Model

- A **sequence** (a "part") is an ordered list of **steps**.
- A step has a duration, a tie flag, a rest flag and a payload. A `StepKind` says what a payload means: which pitches it sounds, when two payloads are equal, how it is labelled and written as text.
- Durations are exact fractions of a whole note (1/16, 1/12, 2/3 ...). Time is converted to seconds or ticks once, at the edge, so triplets add up exactly and nothing drifts. No `eval`.
- Every duration lies on one grid of 1/40320 of a whole note and is at most 256 whole notes long. The grid holds 128th notes, triplets, quintuplets and septuplets; one grid is what guarantees that any sequence of valid steps adds up exactly. Other lengths are rejected with a message.
- One **store** owns the document: the parts, the active part, the selected step, the tempo. It is immutable; every edit is a **command** that returns a new state.
- Commands: append, insert after, remove, move (drag to reorder), duplicate, set payload, set or step duration, set or toggle tie and rest, clear, replace all steps (import), replace all parts (import of several parts), select, set tempo, add, duplicate, remove, select and rename part, and a batch of commands applied as one change.
- A kind may supply a validity check for payloads (a chord's octave range, an instrument's note range); the store then refuses payloads that fail it.

### 4.2 Playback

- The **compiler** is a pure function from a sequence to a timeline: events (what sounds, from when, for how long, covering which steps) and one span per step.
- The **player** is a state machine with two states, stopped and playing. It talks to a transport port and to note sinks, never to Tone.js or MIDI directly.
- The playhead and the selection are separate. Playback never changes the selection, so the chord builder can never overwrite whichever chord happens to be playing.
- Edits during playback recompile and reschedule. The playhead stays on the same step when it still exists.
- Stop silences every sink and invalidates callbacks already in flight.
- Play on an empty sequence does nothing and stays stopped.
- Transposing instruments are an option, not a special case: the player and the recorder each take a number of semitones (an alto saxophone part sounds nine below written).
- A helper returns the previous, current and next distinct events around any event, going round the loop. The sax app's three fingering charts need exactly this.

### 4.3 Tie rules

1. A tie is a flag on the step, never a link to another step. It means "continue the previous step if it is the same thing" and is re-evaluated from the current order on every compile, so dragging cannot leave a dangling tie.
2. A tie takes effect only when the step directly before it matches (same chord or note, same rest state). Otherwise the step sounds as a normal attack and keeps its flag, so dragging it back restores the tie.
3. Rests tie only to rests.
4. The first step never ties backwards across the loop point.
5. Starting playback from the middle of a tied run sounds the rest of that note.
6. Reordering during playback re-times the sounding note to the new layout.
7. Duplicate keeps the tie flag and inserts right after the original. Appending at the end remains available as an option.

### 4.4 Text format and recording

- The existing text formats of both apps are read and written: `C maj 1/2 3 sus; F maj 1/2 3` for chords, `A#4 1/4 sus rest` for notes, `|` between parts, `{* ... *}` comments.
- Import parses first and reports each entry it cannot use. Nothing is erased when the text is empty or unreadable.
- Recording is a pure quantiser: note-on and note-off times in, steps with ties and rests out, snapped to a grid so the result has no drift.

### 4.5 Behaviour that changes on purpose

| Legacy behaviour | New behaviour |
|---|---|
| Playback moves the selection | Playback moves only the playhead |
| Starting on a tied step plays silence until the next attack | The remainder of the note sounds (rule 5) |
| Edits during playback are not heard until Stop and Play | Edits take effect immediately |
| Stop lets the current chord ring out | Stop silences |
| A tie merges chords of different octaves | A tie needs the same octave |
| In the sax app a tied rest can extend a sounding note | Rests tie only to rests |
| Duplicate appends at the end and drops the tie flag | Duplicate inserts after the original and keeps the flag |
| Unknown import tokens silently become C, maj, 1/2, octave 3 | The entry is rejected with a message |
| An empty or unreadable import erases the progression | Nothing changes |
| Export always starts with `{*Scale: none none*}` when no scale is chosen | No comment unless there is one to write |
| Tempo text is passed through `parseInt` unchecked | Tempo is validated and clamped to 20 to 400 bpm |

## 5. Why a rewrite per layer, and where to start

An incremental wrap of the old file was considered and rejected:

- The file cannot be loaded as a module or under strict mode without edits: it assigns to undeclared names in a dozen places.
- There are no seams to cut along. Widgets talk through mutable globals and through the DOM.
- Replacing D3 rewrites about 2,500 of the 3,081 lines regardless. Only about 350 lines are pure logic, and those contain the theory bugs.

What the wrap would have provided is kept another way: the old script is loaded unmodified into a sandbox in the test suite and used as an oracle. Where the new core is meant to agree with it, a parity test says so; where it is meant to differ, the difference is written down as a test too.

Start at the bottom, with the code that has no dependencies and the most tests to gain: time, pitch and the sequencer core. That is under way.

## 6. Phases

Each phase ends with typecheck, lint and tests green. Sizes are relative.

| Phase | Scope | Size | Done when |
|---|---|---|---|
| **P0 Foundations** | Toolchain, lint and type boundaries, CI workflow, legacy oracle harness | S | CI runs typecheck, lint and tests on every push. *Toolchain, boundaries and the oracle harness (`tests/legacy/`) are done; CI is not.* |
| **P1 Theory** | Note spelling, scales, keys, key signatures, diatonic chords, tuning parser and presets | M | Every scale and key spells correctly against reference tables; all legacy tunings parse; property tests pass. *Note names, MIDI numbers and the chord table are done as part of P2.* |
| **P2 Sequencer core** | Section 4 | M | Tie rules, state machine and text formats are covered by unit, property and parity tests. *Done, apart from the open decisions 6 to 10 in section 2.* |
| **P3 Instruments and bus** | Fretboard and keyboard models (pitch at string and fret, key layout, position range as fret indices), typed signals for picks, highlights and playhead | M | Models are tested without a DOM; a highlight set and a pick set fully describe what a view must draw |
| **P4 Audio and MIDI** | Tone.js 15 transport and synth sinks, optional sampler, Web MIDI output with opt-in start, timeout, hot-plug and all-notes-off | M | The player drives real sound in a browser check; MIDI is never requested at page load |
| **P5 Widgets** | Lit elements for fretboard, keyboard, circle of fifths, progression maps and chord builder, all drawn by code and themed with CSS variables | L | Each widget works alone from a script tag; two instances on a page do not interfere; side-by-side screenshots match the old drawings |
| **P6 App and cut-over** | Sequencer view (cards, timeline, drag to reorder), demo app, removal of the old libraries, build outputs, deployment | L | The new app does everything the old one did; the live site is switched (section 8) |
| **P7 Sax app** | Fingering-chart instrument, note sequencer with parts and recording, MIDI input, notation | M | The sax app runs on the shared library with no copied library code |

P3 and P4 are independent of each other and can run in parallel after P2. P5 needs P1 and P3. P7 needs P6 only for the shared sequencer view.

[BUG_AUDIT.md](BUG_AUDIT.md) lists, for every defect, the phase that removes it and whether the new design makes it impossible or a regression test has to hold it.

## 7. Testing

| Layer | Kind of test | Tool |
|---|---|---|
| Core | Unit tests beside each module | Vitest, Node, no DOM |
| Core | Properties: round trips, "events tile the loop", "no drift", "nothing sounds after stop" | fast-check |
| Sequencer | Model-based: random interleavings of edits, play, stop and clock advances, with invariants checked after each step | fast-check with a fake transport |
| Core against legacy | Parity with the old script where agreement is intended; each intended difference pinned as its own test | Vitest with the old file in a sandbox |
| Widgets | A few smoke tests per element in a real browser | Playwright |
| App | End-to-end check of the built site, and of a plain page that loads only the script-tag bundle | Playwright |

Coverage thresholds apply to `src/core` (95% statements, 90% branches). The model-based sequencer test is the one aimed at the state bugs: it explores orderings no hand-written test would.

## 8. Build and deployment

- **Outputs:** ES modules with subpath entries (`core`, `ui`, `audio`, everything), type declarations, one stylesheet, and one IIFE file with Tone.js bundled so a single script tag works.
- **Today the live site is the repository root on `master`, served by GitHub Pages with no build.** Merging this branch before changing that would break the site, because the root `index.html` becomes a source file.
- **Cut-over, in this order:**
  1. Add a Pages workflow on `master` that uploads the repository as it is.
  2. Switch the repository's Pages source to "GitHub Actions" (a repository setting only the owner can change) and confirm the site is unchanged.
  3. Merge `refactor-2026`; its workflow builds and deploys the new app. Rolling back is reverting the merge.
- **The old app stays reachable** under `/legacy/` in the deployed site until parity is accepted, then it and the vendored libraries are deleted.

## 9. Risks

| Risk | Containment |
|---|---|
| Shadow DOM changes how the widgets are themed | Theme through `--cf-*` CSS variables; variants become attributes. Decide the variable names once, in P5, before the first widget ships |
| Component tests need a real browser | Keep logic in `core`; only a few smoke tests per widget run in a browser |
| TypeScript 7 is new and ships no programmatic API | Only the `tsc` command is used. The configuration is valid for TypeScript 6 as well |
| Tone.js 15 changes calls the old code relies on (`PolySynth` arguments, `toMaster`) | Tone is touched in one adapter folder; the player is tested against a fake transport |
| A MIDI driver stalls the browser while listing devices (seen with a Bluetooth LE driver on Windows) | Page code cannot fix this; it can avoid it: never request MIDI at load, race the request against a timeout, show a hint |
| Visual drift when SVG assets are redrawn by code | Screenshot comparison against the old drawings before the old files are deleted |
| The two apps fork again | One library, both apps built from it, no copied files |

## 10. Sources

Versions were read from the npm registry on 2026-12-09. TypeScript 7.0.2, Vitest 5.1.2, fast-check 4.11.0 and Biome 2.6.10 are installed and running in this branch. The view-layer, toolchain and library comparisons rest on documentation and the registry; no candidate framework was run.
