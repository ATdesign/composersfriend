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
| Dropped libraries | D3, d3-simple-slider, UIkit, jQuery, jQuery UI, Mousetrap and the unused vendored WEBMIDI.js. The new code uses none of them; copies the old script needs may stay on the site (see "Legacy script"). |
| Audio | Tone.js 15 stays, behind two small interfaces (a transport and a note sink). |
| MIDI | The browser's Web MIDI API directly, behind an adapter. Access is requested only when the user turns MIDI on, with a timeout. |
| Toolchain (lead's choice, reversible) | TypeScript 7.0, Vite 8, Vitest 5, fast-check 4, Biome 2, Playwright for end-to-end checks. One package with subpath exports, not a monorepo. |
| Music theory | The `tonal` library, wrapped behind `core/theory` so nothing else imports it. It supplies enharmonic spelling, keys, modes and chord detection (about 15 KB gzipped). The 24 chord types and all tunings stay in-house data. |
| Sax app | Lives in this repository as a second app that imports the core directly. |
| Piano samples | Keep the Salamander mp3 set (2 MB), delete the ogg duplicates (6.8 MB). The mp3 set becomes a sampled-piano voice in P4, loaded only when chosen. The set is CC BY 3.0 by Alexander Holm: its README stays with the files and the app shows a credit. |
| Legacy script | `js/composer-tools.js` stays served at its current address, unchanged, next to 2.0. It gets no fixes and there is no compatibility shim. |
| Licence | MIT. |
| Publishing | Not published to npm for now; `package.json` stays private and the package name is chosen when someone needs it. Script-tag users take the IIFE bundle from the site. |
| Preview | Clicking or adding a step sounds it once, through the same sinks, only while stopped. During playback and recording the call does nothing. It lives in the session, which already knows whether something plays or records. |
| Recording view | The recorder publishes a provisional take that the view draws while you play. The sequence changes once, when recording stops, with the final quantised take. |
| Length after a take | Recording does not change the length of the next note added by hand. Only "set length" and "longer / shorter" do. |
| Part labels | A part is labelled by its position (1, 2, 3), which renumbers when a part is removed or moved. A name is stored and shown only when the user typed one, so text export and import round-trip exactly. |
| Text import | Three differences from the old import are accepted: a length outside the ladder is kept as written (the old app replaced it with 1/2); a chord entry must give root, quality, length and octave; `Cb`, `Fb`, `E#`, `B#` and double accidentals are read as the notes they are (the old app stored C). |

### Work these decisions add

Built on 2026-12-09, in the core:

- **Preview:** `previewStep` on the player and the session.
- **Recording view:** `takeSoFar` on the recorder, and a count of held keys in its state so that every press and release is announced.
- **Part labels:** a part's name is optional and `sequenceLabel` gives what to show.

Not built yet:

- **Repository:** a `LICENSE` file and the `license` field in `package.json`; removal of the ogg samples.
- **Cut-over (P6):** the build copies `js/composer-tools.js` to the same address in the deployed site.

### Still open (owner's call)

1. **The copyright line of the licence file.** MIT needs a year and the name of the copyright holder.
2. **What else outside pages take from this site.** The old script needs D3, Tone.js and the other vendored libraries, and fetches the three SVG files. Whether outside pages load those from this site decides which of them must stay served after cut-over. To settle before P6.
3. **The key signature in pentatonic mode.** The old staff shows one accidental fewer when the pentatonic scale is switched on (audit entry THY-04). The core gives the signature of the key whatever scale is shown, which is how notation works; if the old display was wanted, the widget can count the accidentals of the shown notes instead. To settle in P5, when the staff is drawn.

## 3. Target architecture

### 3.1 Layers

```
src/
  core/          headless: no DOM, no audio library, no MIDI
    time/        exact fractions, durations, ladders, tempo
    pitch/       MIDI notes, pitch classes, note names as written, chord table
    theory/      keys, scales, spelling, the chords of a key, tunings
    sequencer/   steps, store, commands, compiler, player, text, recording
    instruments/ fretboard and keyboard models; fingering models      (P7)
    bus/         signals, highlights in layers, the pick set, the bus
    testing/     fake transport, recording sink, notes and keys by name
  audio/         Tone.js transport and sinks, Web MIDI output         (P4)
  ui/            Lit custom elements, SVG drawn by code               (P5)
  app/           Composer's Friend, the demo application              (P6)
  sax/           Sax Player's Friend                                  (P7)
tests/
  legacy/        the old script as an oracle; parity tests
  e2e/           browser checks of the built site                     (P6)
```

Dependency direction: `core` imports nothing outside itself, except that `core/theory` wraps `tonal`; `audio` and `ui` import `core`; `app` and `sax` import all three.

Three mechanisms enforce this, so it cannot erode quietly:

- `core` is compiled without the DOM type library, so `document`, `window`, `setTimeout` and `console` are compile errors there.
- A lint rule bans the same globals in `core`.
- A lint rule allows `tonal` to be imported by one file only, `src/core/theory/tonal-adapter.ts`.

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

### 3.3 The theory layer

Built in P1. Source: `src/core/theory/` and, for note names, `src/core/pitch/pitch.ts`.

- **Written notes.** A pitch class says which key of the piano is meant; a spelled pitch also says how it is written (E sharp and F are one pitch class and two spellings). Every note name is read by one reader and written by one formatter, so a name is never rewritten as text. This removes the family of sharp/flat conversion bugs.
- **Keys.** A key is a tonic as written, and a mode. Its scale, its signature and its relative key are worked out from those two. A key exists when its scale needs no double accidental, which leaves the keys with up to seven sharps or flats. The circle of fifths is a table of the 24 keys the apps offer.
- **Spelling.** For a key, each of the twelve pitch classes has one name: the seven notes of the key as its scale writes them, the rest on the key's side (sharps or flats). In a minor key the raised sixth and seventh keep the letters of the scale (C sharp, not D flat, in D minor). Fretboard, keyboard and chord names all take their names from this one table.
- **Scales.** 110 scale types come from `tonal`'s catalogue, found by name or alias. Each tone knows the degree it stands on, which is what a view needs to leave gaps for a pentatonic scale.
- **Chords of a key.** Triads or seventh chords on the seven degrees, with roman numerals, in the app's own chord types, and with roots spelled as the key spells them. A minor key uses its natural scale, as the old chart does.
- **Tunings.** A parser that returns a whole tuning or a reason, never half a tuning; a formatter; and the 19 preset tunings as a table.
- **Transposing instruments.** A key can be moved by semitones; the answer is always one of the circle's 24 keys, so an alto saxophone part in concert B major is written in A flat major, not in G sharp major with eight sharps.

How `tonal` is used: it writes a note on the right letter (a major seventh above F sharp is E sharp) and it supplies the scale catalogue. One adapter file talks to it and turns its answers into this library's own data. The chord types, the degrees of a key and the tunings are in-house tables.

| Legacy behaviour | New behaviour |
|---|---|
| F sharp major and E flat minor repeat a letter (F for E sharp, B for C flat) | Every key uses each letter once |
| The chord chart writes sharps in flat keys (A sharp major in the key of F) | Chords are written as their key writes them |
| A custom tuning in small letters, with C flat or a negative octave, breaks the fretboard | It is read as written |
| A tuning without octaves gives an empty board; "E10" is read as E1 | Both are turned down with a reason |
| An unknown root gives a scale with a hole in it | It is turned down |

Not in P1: chord detection from picked notes, which `tonal` can do and no widget asks for yet.

### 3.4 Instruments and bus signalling

Built in P3. Source: `src/core/instruments/` and `src/core/bus/`.

- **One rule for drawing notes.** Three things decide how the notes on an instrument look, and nothing else: the highlight (a scale or a chord), the notes picked one by one, and the spelling. An instrument model turns them into one marker per note: its name, whether it is highlighted as root or as another tone, whether it is picked. A view draws markers and keeps no state about them.
- **Fretboard model.** The note at each string and fret, every place a note can be played, the inlay dots, and the range of frets a hand covers, as fret numbers that are always in order and on the board.
- **Keyboard model.** Keys from a lowest to a highest note, both included, each worked out from its MIDI number. The layout is in widths of a white key, found by walking the notes, so any range fits its drawing exactly, also one that starts or ends on a black key.
- **Highlights in layers.** The chosen scale, the chord in the chord builder, the selected step and what is playing each have a layer. The instruments show the topmost layer that holds something, so taking one away brings back the one beneath.
- **One pick set.** A click toggles a note in a set that all instruments draw, so they cannot disagree, also after a retune.
- **The bus.** It holds the key, the layers and the picks, and offers them to the instruments as one value. No widget holds a reference to another; a page with one fretboard and nothing else works like the full app.
- **Links to the sequencer.** Two small functions keep the selection layer on the selected step and the playhead layer on the step that is playing.

| Legacy behaviour | New behaviour |
|---|---|
| Scale, chord builder, cards and playback overwrite one highlight; switching one off blanks the instruments | Layers: what lies beneath comes back |
| A keyboard asked for "C1-C5" is drawn as C2 to B5, and ends one key early | Keys come from MIDI numbers and both ends are included |
| Key widths are wrong for most ranges, and the last black key can be missing | The layout walks the notes of the range |
| A range end with a sharp or flat throws; a reversed range gives an unusable object | The range is read into two checked notes or turned down with a reason |
| Picked notes live as CSS classes on each instrument and drift apart after a retune | One pick set for all instruments |
| After a retune in a flat key the fretboard writes sharps | Names are worked out from tuning and spelling on every draw |
| A fret range off the board leaves the slider without a number | The range is put in order and kept on the board |
| A widget reaches into its partners through nullable globals | Everything goes over the bus; partners are optional |

Left to later phases: fret spacing, string gauges and the slider's pixels (P5, with the widgets), the sax fingering model (P7).

## 4. The sequencer core

Built first, on the owner's request, and verified on 2026-12-09 with the 1,240 tests of that day: typecheck and lint are clean, and every line of `src/core` is covered. Source: `src/core/sequencer/`; public surface: `src/core/index.ts`.

### 4.1 Model

- A **sequence** (a "part") is an ordered list of **steps**.
- A step has a duration, a tie flag, a rest flag and a payload. A `StepKind` says what a payload means: which pitches it sounds, when two payloads are equal, how it is labelled and written as text.
- Durations are exact fractions of a whole note (1/16, 1/12, 2/3 ...). Time is converted to seconds or ticks once, at the edge, so triplets add up exactly and nothing drifts. No `eval`.
- Every duration lies on one grid of 1/40320 of a whole note and is at most 256 whole notes long. The grid holds 128th notes, triplets, quintuplets and septuplets; one grid is what guarantees that any sequence of valid steps adds up exactly. Other lengths are rejected with a message.
- One **store** owns the document: the parts, the active part, the selected step, the tempo. It is immutable; every edit is a **command** that returns a new state.
- Commands: append, insert after, remove, move (drag to reorder), duplicate, set payload, set or step duration, set or toggle tie and rest, clear, replace all steps (import), replace all parts (import of several parts), select, set tempo, add, duplicate, remove, select and rename part, and a batch of commands applied as one change.
- A kind may supply a validity check for payloads (a chord's octave range, an instrument's note range); the store then refuses payloads that fail it.
- A part has a name only when the user gave it one. Otherwise it is shown by its position, so labels never repeat and never go stale when a part is removed.

### 4.2 Playback

- The **compiler** is a pure function from a sequence to a timeline: events (what sounds, from when, for how long, covering which steps) and one span per step.
- The **player** is a state machine with two states, stopped and playing. It talks to a transport port and to note sinks, never to Tone.js or MIDI directly.
- The playhead and the selection are separate. Playback never changes the selection, so the chord builder can never overwrite whichever chord happens to be playing.
- Edits during playback recompile and reschedule. The playhead stays on the same step when it still exists.
- Stop silences every sink and invalidates callbacks already in flight.
- Play on an empty sequence does nothing and stays stopped.
- Transposing instruments are an option, not a special case: the player and the recorder each take a number of semitones (an alto saxophone part sounds nine below written).
- A helper returns the previous, current and next distinct events around any event, going round the loop. The sax app's three fingering charts need exactly this.
- **Preview.** While stopped, one step can be sounded once: its own pitches for its own length at the current tempo. The player owns no timer, so it hands the sinks the attack and the queued release together. Anything that would collide with a preview still ringing (the next preview, playback, a take, Stop) silences the sinks first. During playback and recording a preview is refused.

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
- The recorder writes a take to the sequence once, when recording stops. While it runs, a view can ask for the take so far, quantised exactly as it would be written at that moment, and draw it; asking changes nothing. The recorder announces every press and release, so the view knows when to ask again.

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
| Clicking a chord sounds it even while the loop plays | A click is heard only while stopped |
| In the sax app each recorded note is written into the sequence as it is played | The take is shown while it is played and written once, when recording stops |
| A new part is named after the number of parts, so names can repeat | A part without a name is shown by its position |

## 5. Why a rewrite per layer, and where to start

An incremental wrap of the old file was considered and rejected:

- The file cannot be loaded as a module or under strict mode without edits: it assigns to undeclared names in a dozen places.
- There are no seams to cut along. Widgets talk through mutable globals and through the DOM.
- Replacing D3 rewrites about 2,500 of the 3,081 lines regardless. Only about 350 lines are pure logic, and those contain the theory bugs.

What the wrap would have provided is kept another way: the old script is loaded unmodified into a sandbox in the test suite and used as an oracle. Where the new core is meant to agree with it, a parity test says so; where it is meant to differ, the difference is written down as a test too.

Start at the bottom, with the code that has no dependencies and the most tests to gain: time, pitch and the sequencer core. That part is done.

## 6. Phases

Each phase ends with typecheck, lint and tests green. Sizes are relative.

| Phase | Scope | Size | Done when |
|---|---|---|---|
| **P0 Foundations** | Toolchain, lint and type boundaries, CI workflow, legacy oracle harness | S | CI runs typecheck, lint and tests on every push. *Done. The workflow (`.github/workflows/ci.yml`) is written and its three commands pass locally; it has not run on GitHub yet, because nothing has been pushed.* |
| **P1 Theory** | `core/theory` over the `tonal` library: note spelling, scales, keys, key signatures, diatonic chords; in-house tuning parser and presets | M | Every scale and key spells correctly against reference tables; all legacy tunings parse; property tests pass. *Done on 2026-12-09: section 3.3.* |
| **P2 Sequencer core** | Section 4 | M | Tie rules, state machine and text formats are covered by unit, property and parity tests. *Done, including the three additions decided on 2026-12-09: preview, the take view while recording, and part labels by position.* |
| **P3 Instruments and bus** | Fretboard and keyboard models (pitch at string and fret, key layout, position range as fret indices), typed signals for picks, highlights and playhead | M | Models are tested without a DOM; a highlight set and a pick set fully describe what a view must draw. *Done on 2026-12-09: section 3.4.* |
| **P4 Audio and MIDI** | Tone.js 15 transport and synth sinks, a sampled-piano voice from the Salamander mp3 set loaded on demand, Web MIDI output with opt-in start, timeout, hot-plug and all-notes-off | M | The player drives real sound in a browser check; MIDI is never requested at page load |
| **P5 Widgets** | Lit elements for fretboard, keyboard, circle of fifths, progression maps and chord builder, all drawn by code and themed with CSS variables | L | Each widget works alone from a script tag; two instances on a page do not interfere; side-by-side screenshots match the old drawings |
| **P6 App and cut-over** | Sequencer view (cards, timeline, drag to reorder), demo app, removal of the old libraries, build outputs, deployment | L | The new app does everything the old one did; the live site is switched (section 8) |
| **P7 Sax app** | Fingering-chart instrument, note sequencer with parts and recording, MIDI input, notation | M | The sax app runs from this repository on the shared library with no copied library code |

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
- **The old app page stays reachable** under `/legacy/` in the deployed site until parity is accepted, then the page is deleted.
- **The old script stays served for good.** `js/composer-tools.js` keeps its current address in the deployed site, unchanged, for pages outside this repository that load it. Which vendored libraries and SVG files have to stay with it is open (section 2).

## 9. Risks

| Risk | Containment |
|---|---|
| Shadow DOM changes how the widgets are themed | Theme through `--cf-*` CSS variables; variants become attributes. Decide the variable names once, in P5, before the first widget ships |
| Component tests need a real browser | Keep logic in `core`; only a few smoke tests per widget run in a browser |
| TypeScript 7 is new and ships no programmatic API | Only the `tsc` command is used. The configuration is valid for TypeScript 6 as well |
| Tone.js 15 changes calls the old code relies on (`PolySynth` arguments, `toMaster`) | Tone is touched in one adapter folder; the player is tested against a fake transport |
| A MIDI driver stalls the browser while listing devices (seen with a Bluetooth LE driver on Windows) | Page code cannot fix this; it can avoid it: never request MIDI at load, race the request against a timeout, show a hint |
| A sink must drop queued calls on "all notes off" (previews queue their release), and cancelling queued Web MIDI messages is not reliably available in browsers | Unverified until P4. If it cannot be relied on, the MIDI sink times releases itself instead of queueing them |
| The size `tonal` adds to the bundle has not been measured (the 15 KB figure is an estimate) | Measure when the build exists (P6). One file imports `tonal`, so moving to its smaller sub-packages is a one-file change |
| Visual drift when SVG assets are redrawn by code | Screenshot comparison against the old drawings before the old files are deleted |
| The two apps fork again | One repository and one library, both apps built from it, no copied files |

## 10. Sources

Versions were read from the npm registry on 2026-12-09. TypeScript 7.0.2, Vitest 5.1.2, fast-check 4.11.0, Biome 2.6.10 and tonal 6.19.1 are installed and running in this branch. The view-layer, toolchain and library comparisons rest on documentation and the registry; no candidate framework was run.
