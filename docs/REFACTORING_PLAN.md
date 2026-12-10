# Composer's Friend 2.0: refactoring plan

Written 2026-12-09 on the branch `refactor-2026`, which was merged into `master` on 2026-12-10. Companion document: [BUG_AUDIT.md](BUG_AUDIT.md).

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
| Audio | Tone.js 15 stays, behind two small interfaces (a transport and a note sink). Changed in P4 (lead's choice, reversible behind the same interface): Tone supplies the audio clock, the ticker and the instruments, and the transport is the library's own. Section 3.5 gives the reasons. |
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

Built on 2026-12-09, in P6:

- **Repository:** the `LICENSE` file and the `license` field in `package.json`; the ogg samples are removed.
- **Cut-over:** the build copies `js/composer-tools.js`, and everything the old page loads, to the same addresses in the site it writes.

### Still open (owner's call)

1. **The copyright line of the licence file.** `LICENSE` says "Copyright (c) 2017-2026 Aleksei Tepljakov", taken from the notice on the old page. To confirm or change.
2. **What else outside pages take from this site.** The old script needs D3, Tone.js and the other vendored libraries, and fetches the three SVG files. P6 keeps all of them published at their addresses, so nothing breaks whatever the answer is. The answer is needed only when the old page is retired: it decides which of them may go with it.
3. **The key signature in pentatonic mode.** The old staff shows one accidental fewer when the pentatonic scale is switched on (audit entry THY-04). The core gives the signature of the key whatever scale is shown, which is how notation works. The staff built in P5 does the same: A major keeps its three sharps in pentatonic mode. If the old display was wanted, the change is one function in `src/ui/geometry/circle-geometry.ts`. Still the owner's call.

## 3. Target architecture

### 3.1 Layers

```
src/
  core/          headless: no DOM, no audio library, no MIDI
    time/        exact fractions, durations, ladders, tempo
    pitch/       MIDI notes, pitch classes, note names as written, chord table
    theory/      keys, scales, spelling, the chords of a key, tunings
    sequencer/   steps, store, commands, compiler, player, transports, text, recording
    instruments/ fretboard and keyboard models; fingering charts
    bus/         signals, highlights in layers, the pick set, the bus
    testing/     fake transport, recording sink, notes and keys by name
  audio/         sound and MIDI for the core: sinks, instruments, the engine
    midi/        Web MIDI: the devices, output with its sink, input, the messages
    tone/        the one file that talks to Tone.js
    testing/     stand-ins for voices, MIDI ports, the clock and timers
  ui/            Lit custom elements, SVG drawn by code
    geometry/    where everything of each drawing lies: pure code and tables
    elements/    the elements
    testing/     helpers for the tests that run in a browser
  app/           Composer's Friend, the application: one element, <cf-app>,
                 and the page parts every app draws (frame, links, tuning menu, options)
  wind/          the page of a wind instrument, shared, and the two apps made of it:
                 Sax Player's Friend, <sf-app>, and Flute Player's Friend, <ff-app>
  index.ts       everything in one entry, for the script-tag bundle
tests/
  legacy/        the old script as an oracle; parity tests
  e2e/           browser checks of the built site                     (P6)
dev/             pages for checking by ear and by measurement (`npm run dev`)
examples/        pages that use the library as an outside page would
sax/, flute/     the pages of Sax Player's Friend and of Flute Player's Friend
                 (the page of Composer's Friend is the root index.html)
legacy/          the first version of the page; js/, css/ and svg/ hold what it loads
scripts/         the step of the build that copies the old files into the site
```

Dependency direction: `core` imports nothing outside itself, except that `core/theory` wraps `tonal`; `audio` and `ui` import `core`; `app` and `wind` import all three, and `wind` takes the shared page parts from `app`.

Six mechanisms enforce this, so it cannot erode quietly:

- `core` is compiled without the DOM type library, so `document`, `window`, `setTimeout` and `console` are compile errors there.
- A lint rule bans the same globals in `core`.
- A lint rule allows `tonal` to be imported by one file only, `src/core/theory/tonal-adapter.ts`.
- A lint rule allows `tone` to be imported by one file only, `src/audio/tone/tone-adapter.ts`.
- A lint rule allows `lit` to be imported in the view folders only: `src/ui`, `src/app` and `src/wind`.
- In `audio`, a lint rule allows the browser's globals in `browser.ts` and the Tone adapter only. Everything else takes what it needs as a port, and is tested without a browser.

### 3.2 Open ends

Each row is a seam that exists so a feature can be added without touching the rest.

| To add | What you write | Nothing else changes because |
|---|---|---|
| A scale, chord type or tuning | A row in a data table | Theory functions read the tables |
| An instrument (ukulele, sax fingering chart) | A model (pitch to position), its geometry and an element | Elements listen to the bus; they do not know each other |
| A page without a script of its own | Tags with the same `bus="name"` attribute | Elements with one name share a bus; an element without a name works alone |
| Another look | `--cf-*` CSS variables on any ancestor | Every colour and font of an element reads one of them |
| A new kind of step (drum hit, arpeggio pattern) | A `StepKind`: pitches, equality, label, text form | The store, compiler and player are generic over the payload |
| A sound output (sampler, MIDI file writer) | A `NoteSink` | The player fans out to any number of sinks |
| An instrument for the page's own sound | An `Instrument`: how to make its voices, and what to fetch first | The sound output queues, switches and silences; it does not know what a voice is |
| A different clock | A clock function for `createLookAheadTransport`, or a `TransportPort` of your own | The player schedules in musical time and owns no timer; one contract test says what a transport must do |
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
- **The scale of the key** (added in P5). The bus also holds the pentatonic switch and the scale that is shown: the major or natural minor scale of the chosen key, or its pentatonic scale. It keeps the scale layer on that scale itself, so no widget has to.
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

Left to later phases at the time: fret spacing, string gauges and the slider's pixels (built in P5, with the widgets), and the sax fingering model (built in P7, section 3.8).

### 3.5 Audio and MIDI

Built in P4. Source: `src/audio/`, and for the transport `src/core/sequencer/look-ahead-transport.ts`. Check page: `dev/audio-check.html`, served by `npm run dev`.

- **The transport is the library's own.** It runs on any clock it is given and is woken from outside. Each wake delivers the callbacks that lie within the next tenth of a second, each with the exact audio time of its position, and a sink schedules its sound for that time. This transport and the hand-cranked one of the tests walk their schedule with the same code, and one contract test runs against both, so what the player's tests show holds for real playback.
- **Why not Tone's Transport.** This departs from the plan's first wording and is the lead's choice. Tone's Transport counts in ticks of 1/192 of a quarter note, so quintuplets and septuplets would be rounded. It reports a position that can lie beyond a callback it has not delivered yet, which the player would have to guess around. It is one object shared by everything on a page that uses Tone. After the page was held up it fires every missed callback at once. Tone still supplies the audio clock, the ticker that keeps running in a hidden tab, and the instruments. A transport on Tone's can be written later behind the same interface, in about a hundred lines.
- **When the page is held up** (a long task, a blocking dialog), the music waits and then carries on from where it was. The notes that were missed are not struck together.
- **Sinks keep what is not due yet.** A call for a time well ahead, such as the release of a preview, waits in the sink and is handed on only when it has come close. "All notes off" drops what waits, so nothing is left inside Tone or inside a device that could sound later.
- **Silencing retires the voices.** The page's own sound does not ask its instrument to release. It fades that set of voices out in 20 ms and throws it away; the next note gets a fresh set. No state of an instrument can leave a note hanging.
- **Instruments.** The synth is Tone's plain synth voice, as before. The piano is a sampler on the Salamander mp3 set. Its thirty files (2 MB) are fetched the first time the piano is chosen, and the synth keeps playing until they have arrived. A page that offers the piano shows the credit, which the library exports as `PIANO_CREDIT`.
- **MIDI output.** It is off until the user turns it on, and only then is the browser asked for access. An answer that takes long is reported as slow and still accepted when it comes. The list of outputs follows devices that are plugged in or pulled out. The sink remembers which port each sounding note went to, so the note-off goes there as well: when the output is changed, when MIDI is turned off, on Stop and when the page is left.
- **MIDI timing.** Every message carries the time its note is due, converted from the audio clock, so a device plays in step with the page's sound.
- **The engine** wires these together and owns no browser object. Clock, ticker, animation frames, timers and MIDI access come in as ports. One file plugs in the browser and one file talks to Tone; neither holds logic.

| Legacy behaviour | New behaviour |
|---|---|
| A chord starts when its callback runs: up to 30 ms late, and all missed chords at once after the page was blocked | Each note is scheduled for its exact time; after a block the music carries on, late but in rhythm |
| Stop leaves the synth ringing for the rest of the chord | Silence within 20 ms |
| MIDI access is requested on every page load | Only when the user turns MIDI on |
| A device plugged in later never appears, and one pulled out makes every send throw | The list follows the devices; a send to a missing device does nothing |
| Note-offs go to whichever output is selected at that moment | To the output that got the note-on |
| MIDI runs 100 ms ahead of the synth | Both are timed from one clock |
| The note-off of a preview cuts a later note of the same pitch | A new preview, playback and Stop drop the release that still waits |
| An empty MIDI message is sent before playback and on Stop | Messages are built one note at a time, so there is no empty one |
| The library reads two page globals for sound and MIDI | Sinks are passed to the player |

Measured with real sound on the check page on 2026-12-09, in the built-in browser of the Claude desktop app (Chromium):

- Sound starts within one audio block, under 3 ms, of the time it was scheduled for.
- After the page was blocked for 2.5 s, the next note followed 0.7 s later and the rhythm was as written. No call reached a sink late.
- Stop was silent within 20 ms, with the synth and with the piano, and stayed silent.
- A seven-note chord peaked at 0.56 of full scale with the synth and 0.58 with the piano, so there is no clipping.
- The piano fetched its 30 files (2,021,677 bytes) once, when it was chosen.
- No MIDI request was made before the checkbox was ticked, and one when it was.

Not verified: MIDI on a real device (that browser refuses MIDI access, so only the "refused" path ran in a browser); playback while the tab is hidden; Firefox and Safari. Not built: a setting for a device's own latency. MIDI input came in P7 (section 3.8).

### 3.6 Widgets

Built in P5. Source: `src/ui/`. Page with every element on it: `dev/widgets.html`, served by `npm run dev`.

- **Five elements:** `<cf-keyboard>`, `<cf-fretboard>`, `<cf-circle-of-fifths>`, `<cf-progression-map>` and `<cf-chord-builder>`. Each is a Lit element with its own shadow root.
- **Thin by construction.** An element holds no state about notes, keys or scales: it draws from the bus on every change and writes clicks back to it. Where everything lies is worked out by pure functions in `src/ui/geometry/`, which are tested without a browser.
- **Drawn by code.** No SVG file is fetched. The circle, the staves, the signature, the fretboard and the keyboard come from rules; the two progression charts, the two clefs and the three accidentals, which follow no rule, are tables copied from the old drawings by a script.
- **Connected by name.** Elements with the same `bus` attribute share a bus, so a page of plain HTML wires them without a script. A script may assign a bus object instead. An element with neither has a bus of its own and works alone.
- **Sized by CSS.** Every drawing has fixed units and scales to the width of its element, so an element needs no size of its own and is exactly as high as its drawing.
- **Themed by CSS variables.** `src/ui/theme.ts` lists the `--cf-*` names. A bass board is `variant="bass"`.
- **What they announce.** `cf-key-change`, `cf-pentatonic-change`, `cf-chord-pick`, `cf-chord-change`, `cf-chord-add`, `cf-pick` and `cf-range-change`. A chord is announced in the text form the sequencer reads, so P6 can pass it straight on.
- **Usable from the keyboard** where it is cheap: the keys of the circle, the boxes of the chart, the buttons of the chord builder and the two slider handles take focus, Enter, the space bar and the arrow keys. The single notes of the instruments are mouse and touch only, as before.

| Legacy behaviour | New behaviour |
|---|---|
| Three SVG files are fetched; a failed request leaves a dead widget | Nothing is fetched |
| The progression chart only works in the container with its fixed id | Any number of charts, anywhere |
| A second keyboard takes over the clicks of the first | Each element listens inside its own shadow root |
| A widget is not ready until its SVG has arrived; early calls are lost | Properties set before the first drawing are drawn by it |
| Sizes are read once from the container's CSS in pixels | The drawing scales with its element |
| The fretboard drawing is twice as high as its container and swallows clicks below it | The element is as high as its drawing |
| String shadows are never drawn | Drawn |
| The D string of a guitar is drawn as plain wire | Wound, as it is |
| Arrow keys move a slider handle but not the range of frets | Handle and range are drawn from the same two numbers |
| The chord builder finds the clicked chord by its position in a table | Each button carries its own chord type |
| Notes are written "F#" and "Bb" | With the signs of music, "F♯" and "B♭" |
| Only the small square on a piano key takes a click | The whole key does |
| The boxes of the chart are empty until a key is chosen | They show the degrees as roman numerals |

Compared with the old page side by side in a browser on 2026-12-09: the layout of all five drawings matches (positions on the circle within 0.7 of a unit of 119, signature signs within a quarter of a staff step, arrow tips within 0.6 of 600). The typeface of the circle differs: the old drawing holds the outlines of its letters, the new one writes text in a serif font of the system.

Not built: the sequencer view (cards, timeline, drag to reorder), which is P6; the script-tag bundle, which needs the P6 build, so "works from a script tag" is shown with a module import for now; fret-range attributes and the like are not reflected back to HTML attributes.

### 3.7 The sequencer view and the application

Built in P6. Source: `src/ui/elements/cf-sequencer.ts`, `src/app/`. The application page is the root `index.html`.

- **`<cf-sequencer>`** shows the active sequence of a store as a timeline and as cards, with the controls to play, set the tempo, and move the sequence in and out as text. It is given a store and a session and holds no copy of a step, of the selection or of the playhead. It works for any kind of step: a page adds fields for what its kind has (the octave of a chord) and its own way of writing names.
- **Timeline.** One block per event, laid out in one pass from the compiled timeline, with a minimum width that keeps the shortest step visible. The playing block and the selected block are marked apart.
- **Cards.** Name (click to select and hear), tie, length and other fields with buttons and typing, duplicate, delete. A typed value that is not valid gives way to the stored one.
- **Reordering.** By dragging a card's handle, or with the arrow keys on it.
- **Text in and out.** A dialog in the page, not a blocking prompt. Import shows what it could not read before anything is replaced.
- **`<cf-app>`** is the page of the first version rebuilt from the library. It creates one bus, one store and one audio engine, hands them to the elements, and passes on what they announce: a chord from the map or the builder becomes a step; the selected step is shown in the builder, and the builder edits it; the space bar plays and stops.
- **Tunings and options** are drawn from the state of the app and of the audio engine, so a control cannot show a value that is not in use.
- **The audio library is loaded apart from the page**, as a second file, so the page appears before Tone.js has arrived.

| Legacy behaviour | New behaviour |
|---|---|
| The player works only in the element with its fixed class, one per page | Any number of sequencers, anywhere |
| Typing in the Length or Octave box is ignored and detaches the box from its buttons | A valid value is taken; any other gives way to the stored one |
| The timeline can mark the wrong block after a drag | Blocks are laid out afresh from the sequence each time |
| A very short step gets a block of no width | Every block has a visible width |
| Import and Export are blocking prompts, which stall playback | A dialog inside the page |
| Holding the space bar starts and stops on every repeat | One press, one toggle |
| The player takes over the page's key handler and needs the Mousetrap library | The app listens for the space bar itself, and leaves it to fields and buttons |
| After "Custom tuning" the menu and the fretboard can disagree | The menu shows the tuning in use; a custom one that cannot be read is turned down with the reason |
| Options can show values the app is not using after the browser restores a page | Controls are redrawn from the state when a page is shown again |
| Cards write sharps in flat keys | Cards write chords as the key writes them |
| Exported text starts with a scale comment that import throws away | Import chooses the key the comment names |

Checked in a browser on 2026-12-09 against the built site (`npm run build`, `npm run preview`): the application at `/` (choose a key, add chords from the map, play, stop, switch to the piano, retune), the old page at `/legacy/`, the old script at `/js/composer-tools.js`, and `examples/script-tag.html`, which uses three elements from the one-file bundle with no script of its own. No error in the console on any of them.

Not built: saving the sequence between visits; an automated end-to-end test of the built site (the check above was run once, by script, in the browser pane). Parts, recording and a rest switch on the cards came in P7 (section 3.8).

### 3.8 The sax app

Built in P7. Source: `src/wind/` (it was `src/sax/` until the flute came, section 3.9), `src/core/instruments/fingering.ts` and `alto-saxophone.ts` (the alto's table has a file of its own since the flute came), `src/audio/midi/midi-input.ts`, and in `src/ui` the two new elements and the additions to the sequencer view. The page is `sax/index.html`; the built site has it under `/sax/`.

- **Fingering chart, the model.** A chart belongs to an instrument and knows the fingering of every note it has, and how far its written notes lie from the notes that sound. The alto saxophone's is the table of the first version: 33 written notes from A sharp 3 to F sharp 6, the keys of each hand by their numbers in the drawing. Notes are written pitches throughout.
- **`<cf-fingering-chart pitch="C#5">`** draws the 23 keys and fills the ones that are pressed. The outlines are those of the first version's drawing, copied by a script into a typed table. A note the instrument has not got draws the whole chart faint.
- **`<cf-staff-note pitch="C#5" length="1/8">`** writes one note or one rest on a treble staff: head, ledger lines, stem, flags, sharp or flat, a dot, a "3" for one of a triplet. It replaces VexFlow, which the first version loaded for exactly this. The shapes are drawn by rule and are plain; a length that is no note value is written as a quarter with the length beside it.
- **The sequencer view** has three things a page asks for: the controls for parts (which one is shown; add, copy, remove; text then moves in and out with all the parts), a switch on every card that makes the step a rest, and a Record button when it is given a recorder. While a take runs the view draws it as it would be written down at that moment.
- **MIDI input** sits beside MIDI output on one shared piece that asks the browser and follows the devices, so both behave alike: asked for only when turned on, a notice when the browser is slow, devices that come and go. It passes on every key pressed and released, on any channel, with the time of the message. What a listener hears always pairs up: a release without a press is dropped, and keys still down when the input changes are released.
- **MIDI output can ask a device for a sound**, as a program number sent when the device comes into use. The sax app asks for the alto saxophone.
- **`<sf-app>`** is the page of the first version rebuilt from the library. The page lives in two keys, so it holds two buses: the written side (the circle of fifths, the sequence, the charts and staves) and the sounding side (the keyboard, the guitar, sound and MIDI), and keeps the second in step with the first. A note clicked on the keyboard or the guitar, or played on a MIDI keyboard, becomes a step when the saxophone has it. The three charts show the step that plays, or else the one clicked or added last, with the nearest different note before and after it; that note is marked on keyboard and guitar where it sounds.
- **Shared with Composer's Friend:** the page frame, the tuning menu and the options for sound and MIDI are drawn by the same code in both apps, and so is the rule for the space bar.

| Legacy behaviour | New behaviour |
|---|---|
| The sax app carries its own diverged copy of the library and of the sequencer | One library, one sequencer core and one sequencer view for both apps |
| The fingering chart is an SVG document inside the script | The keys are a typed table, drawn by code |
| Notation needs the VexFlow library | A small element of the library draws the one note it has to |
| A click on a key selects it, a second click only deselects it | Every click on a key is a note |
| A note outside the saxophone's range is ignored without a word | Its chart is shown with every key grey, as the first version drew a note it had no fingering for, with the note named; nothing is added |
| A note just added shows the same fingering three times | The charts show it with the note before it and the first one after it |
| Each recorded note is written into the sequence as it is played, and its length is corrected afterwards | The take is shown while it is played and written once, on the grid, when recording stops |
| Without MIDI input, Record opens an alert | The reason stands beside the controls, and goes when MIDI input is on |
| MIDI output asks the device for program 66, the tenor saxophone | It asks for 65, the alto |
| Keys played during a take are heard only on a keyboard that has a sound of its own | They are also heard through the page's sound |
| The scale of the written key is shown on the keyboard as written | The keyboard shows the key that sounds: E flat major for a written C major |

Checked in a browser on 2026-12-10 against the built site: the sax page at `/sax/` (enter notes on the keyboard, the cards and the three charts with their staves, play and stop, the charts following the playhead, MIDI input refused by that browser and saying so), every note value and rest of the staff element side by side, and the page of Composer's Friend at `/` after the shared parts were moved. No error in the console.

Not verified: MIDI input with a real keyboard, and so a real take (that browser refuses MIDI access; takes are covered by tests with a stand-in keyboard); the program change on a real device. Not built: recording from the on-screen keyboard; a clef other than the treble clef, or beams, in the staff element; a chart for another saxophone (the model takes any chart; since the flute came, section 3.9, the element wants a drawing with a chart that is not the library's); a link from the old sax repository's page to this one.

**What P7 lost, and when it came back.** P7 rebuilt the sax app from its script, its page and its chart drawing, and did not read its stylesheet or the whole of its card template. Five things that only those two held were lost without being noticed, and so without being listed above as changes. The owner found the first on 2026-12-10, and reading the stylesheet then found the rest:

| The first version | P7, by oversight | Since 2026-12-10 |
|---|---|---|
| A pressed key is filled pink (`#ea3c85`) for the left hand and green (`#37d873`) for the right | Every pressed key black | The two colours, as `--cf-left-hand` and `--cf-right-hand` |
| A note without a fingering fills every key grey (`#777`) | The chart drawn faint | Grey, as `--cf-out-of-range` |
| The chart of the note itself is 200 pixels wide in a pink frame; those of the note before and after are 150 wide and paler | Three equal charts of 110 pixels | The sizes, the frame and the paleness of the first version |
| Every card shows its note on a staff | The note's name only | A staff on every card |
| A card names its note "(alto sax) A#4" | "A♯4" | "(alto sax) A♯4": the note is the saxophone's, not the one that sounds |

All five are in the shared chart element and the shared page, so the flute has them too. Tests hold the colours by their values, the sizes, the frame and the staves on the cards.

### 3.9 The flute app, and the page wind instruments share

Built on 2026-12-10, after the cut-over. Source: `src/wind/`, `src/core/instruments/concert-flute.ts`, `src/ui/geometry/flute-chart-keys.ts`. The page is `flute/index.html`; the built site has it under `/flute/`.

- **One page for wind instruments.** What the sax app did is now `WindApp`, which knows no instrument. An instrument is a short description (`WindInstrument`): which app of the site its page is and what the page is called, its chart, its name, its key, the sound a MIDI device is asked for, the range of the page's keyboard, how wide its chart is shown, how a card says whose note it holds, and what the About section says. `<sf-app>` and `<ff-app>` are that page with one description each. A third instrument is a chart, a drawing and a description, and for its page an entry in the list of the site's apps, an entry file with its tag, an HTML page and a line in the build.
- **A transposing instrument or one in C.** The page keeps its two sides, written and sounding, for every instrument. For an instrument in C they say the same, and the headings then do not name a key: "Keyboard Entry", not "Keyboard Entry: Concert Key (C)".
- **Charts and drawings are apart.** A fingering chart is music and lives in the core, one file for each instrument, with an id; `fingering-charts.ts` lists them. The drawing of an instrument's keys is a table in `src/ui/geometry`, found by the chart's id. `<cf-fingering-chart instrument="concert-flute">` takes the id; a page with an instrument of its own hands over a chart and a drawing.
- **The flute's chart** is the standard chart of the Boehm flute in C with a closed G sharp and a C foot: 37 notes from C4 to C7, fifteen keys. The file says what a player should know of its choices: B flat is "one and one"; the right little finger's E flat key is up for the two lower Ds and the top three notes; the octaves from E to C sharp are fingered alike.
- **How the chart was made sure of.** Five compilations were made independently, each from another family of published charts (the Woodwind Fingering Guide; the charts of Yamaha, Trevor James, Gemeinhardt and Jupiter; teaching charts; reference works; and a free choice with a check of each fingering against the acoustics). They agreed on every note from C4 to C7. Nine further readings, three for each register, were asked to find mistakes against charts they looked up themselves, and found none. A test holds the chart against a second copy of it in flautists' notation.
- **The drawing** shows the flute as most charts do and as its player sees it: lying, the head joint off to the left, the six finger keys as large circles in a row, the thumb's keys below, the trill keys between the right-hand fingers, the foot keys at the right end. It was made for this library, chosen from three drafts.
- **The two hands in two colours.** A pressed key is filled in the colour of its hand, on the flute as on the saxophone (see the end of section 3.8 for where the colours come from).
- **The note on every card.** `<cf-sequencer>` takes a picture for its cards from the page, and the page of a wind instrument gives the note on a staff. Cards with a picture get more room, four to a row on a full page. The staff on a card is a wide one (`<cf-staff-note wide>`): its lines run across the card with the note in their middle, at one modest size. A first attempt let the staff grow with the card, which left every card huge and mostly empty.
- **Double sharps.** The raised seventh of a minor key with many sharps is a double sharp: the G of G sharp minor is an F with a cross before it. The staff used to draw a single sharp there, which read as F sharp.
- **The staff makes room.** The flute's top C lies five ledger lines above the staff, as flute music writes it. `<cf-staff-note>` takes the lowest and highest note it has to hold, and the page gives all three staves the range of the instrument, so they are one size.
- **Links between the apps.** Every page has, under its title, the three apps of the site with the one it is marked. Each page knows where the site's start is as seen from itself.

| Before | Now |
|---|---|
| The sax app is one element with the alto saxophone written into it | One page for wind instruments; the instrument is data |
| The fingering chart element draws the alto saxophone, whatever chart it is given | It draws the instrument of the chart, or says that it has no drawing for it |
| The staff has room for notes up to about G6 | It makes room for the range it is told |
| A visitor of one app has no way to the others | Every page links to all three |
| A note the instrument has not got is written on the staff, and far outside the staff's frame it loses its head | It is named under its grey chart; the staff holds the instrument's notes only |
| A key chosen on the circle before the sound has loaded never reaches the keyboard and the guitar | What was chosen is passed on once when the page is built |
| A key that is not on the circle (G flat major, from imported text) is respelled for the sounding side of an instrument in C | An instrument in C sounds in the written key as it is written |

Checked in a browser on 2026-12-10: the flute page and the sax page on the dev server (notes entered on the keyboard, the cards with their staves, the three charts in the two colours with the middle one framed, the top C on its five ledger lines) and the three drafts of the drawing side by side.

**Reviewed before it was committed.** Seven readers went through the change, each from one side (the flute's data end to end, the shared page, the changed elements, the tests, what was left behind, the page as a person meets it, the request itself), and each thing they reported was handed to another reader to refute. Twenty reports held and six were refuted; six more could not be handed on and were checked by hand, three of them repeats. Everything that held is fixed: the three rows above, the double sharp, the staff's frame for a top B or E that a key writes one place higher, tests that tie each flute key's outline to its place, and smaller things.

Not verified: the chart by a flautist on a flute; the page with a real MIDI keyboard; the program change (73, the flute of General MIDI) on a real device. Not built: the low B of a flute with a B foot and the notes above C7, where published charts differ among themselves; the other ways to finger B flat, and trill fingerings; the piccolo and the other flutes.

### 3.10 Chords on a staff

Built on 2026-12-10. Source: `src/core/theory/chord-notes.ts`, `src/ui/geometry/staff-chord-geometry.ts`, `src/ui/elements/cf-staff-chord.ts`. Every chord card of Composer's Friend now shows its chord in notation, as every note card of the wind pages shows its note.

- **`<cf-staff-chord root="Bb" quality="maj7" octave="3" length="1/2">`** writes one chord, or a rest, with its length. It is put on the cards through the same hook the wind pages use for their notes (`cardPicture` of `<cf-sequencer>`).
- **A grand staff.** Chords live around middle C and below it: a new chord starts in octave 3, which on a treble staff alone would hang on four ledger lines. So the chord staff has the treble and the bass staff, drawn close with only middle C between them. Every note then has one place on one ladder of lines and spaces, and a chord that reaches across both staves needs no special case.
- **Every tone on its own letter.** The chord table says how far each tone lies above the root in semitones, which is all sound needs. `chordNotes` says which interval each distance is, and writes the tone on the letter that interval asks for, counted from the root as the root is named: the third of C sharp major is E sharp, the seventh of C diminished seven is B double flat. A chord so keeps its shape on the staff, thirds on thirds, on any root. A test holds the written notes against the sounding ones for all 24 qualities on every root.
- **The root is written as the card names it**, which is as the key on the bus spells it. The black key between A and B gives "A♯ maj" with A sharp, C double sharp and E sharp in C major, and "B♭ maj" with B flat, D and F in F major.
- **How a chord is laid out**, by the usual rules of notation: all heads on one stem, which points away from the note farthest from the middle line of the staff the chord mostly lies on; of two notes a second apart the upper stands right of the stem and the lower left; sharps and flats stand in columns before the heads, placed from the outside in (the top note's sign nearest, then the bottom note's, the ones between further left), so that no two touch; a dotted chord has a dot for each note, each in a space of its own.
- **One frame for all cards.** The page tells every staff the lowest and the highest note of the whole sequence, so all cards are one size, and the frame grows only when a chord goes beyond the two staves. A staff used alone makes room for its own chord.
- **The chord player is as wide as the page now**, so that four cards with a staff stand in a row, as on the wind pages.

Checked in a browser on 2026-12-10 on the dev server: chords of several kinds side by side on their cards and enlarged (a triad, sharps in columns, flats and a double flat, a thirteenth across both staves, seconds on both sides of the stem, flags, dots, whole notes).

Not verified: by a second reader. The layout rules were checked against engraving practice by the author only; the tests hold what was decided (among them: no two signs overlap for any chord of the table, and a shared frame holds every chord with its stem), not that the decisions are the best ones. Not built: a staff in the chord builder; a choice of treble staff alone, an octave up, as guitar music is written; a key signature (each chord carries its own sharps and flats); inversions and open voicings, since a chord sounds, and is written, in close position from its root.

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
- There are two **transports**: a hand-cranked one for tests and a look-ahead one for real playback (section 3.5). Both walk their schedule with one shared module, and one contract test runs against both.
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
| **P0 Foundations** | Toolchain, lint and type boundaries, CI workflow, legacy oracle harness | S | CI runs typecheck, lint and tests on every push. *Done. The workflow (`.github/workflows/ci.yml`) is written and its three commands pass locally; the branch was pushed on 2026-12-10, so it runs on GitHub now; how its runs came out is not recorded here.* |
| **P1 Theory** | `core/theory` over the `tonal` library: note spelling, scales, keys, key signatures, diatonic chords; in-house tuning parser and presets | M | Every scale and key spells correctly against reference tables; all legacy tunings parse; property tests pass. *Done on 2026-12-09: section 3.3.* |
| **P2 Sequencer core** | Section 4 | M | Tie rules, state machine and text formats are covered by unit, property and parity tests. *Done, including the three additions decided on 2026-12-09: preview, the take view while recording, and part labels by position.* |
| **P3 Instruments and bus** | Fretboard and keyboard models (pitch at string and fret, key layout, position range as fret indices), typed signals for picks, highlights and playhead | M | Models are tested without a DOM; a highlight set and a pick set fully describe what a view must draw. *Done on 2026-12-09: section 3.4.* |
| **P4 Audio and MIDI** | A transport on the audio clock, synth and sampled-piano sinks through Tone.js 15 (the piano from the Salamander mp3 set, loaded on demand), Web MIDI output with opt-in start, a notice when the browser is slow, hot-plug and all-notes-off | M | The player drives real sound in a browser check; MIDI is never requested at page load. *Done on 2026-12-09: section 3.5. MIDI has not been played on a real device.* |
| **P5 Widgets** | Lit elements for fretboard, keyboard, circle of fifths, progression maps and chord builder, all drawn by code and themed with CSS variables | L | Each widget works alone from a script tag; two instances on a page do not interfere; side-by-side screenshots match the old drawings. *Done on 2026-12-09: section 3.6. "From a script tag" waits for the P6 bundle; the elements work alone from a module import.* |
| **P6 App and cut-over** | Sequencer view (cards, timeline, drag to reorder), demo app, removal of the old libraries, build outputs, deployment | L | The new app does everything the old one did; the live site is switched (section 8). *Built on 2026-12-09: section 3.7. The live site was switched by the owner on 2026-12-10; [CUT_OVER.md](CUT_OVER.md) is the record of it. The old libraries stay as long as the old page does.* |
| **P7 Sax app** | Fingering-chart instrument, note sequencer with parts and recording, MIDI input, notation | M | The sax app runs from this repository on the shared library with no copied library code. *Done on 2026-12-10: section 3.8. MIDI input has not been tried with a real keyboard. The sibling repository is untouched.* |
| **P8 Flute app** | The concert flute: its fingering chart and a drawing of its keys, the page shared by wind instruments, links between the apps | S | The flute app runs beside the sax app on one shared page, with a chart checked against published charts. *Done on 2026-12-10: section 3.9. Not tried on a real flute by a player, nor with a MIDI keyboard.* |
| **P9 Chords on a staff** | Chord cards show their chord in notation: spelling of chord tones, a grand staff, the layout of a chord | S | Every chord of the table is written correctly on its card. *Done on 2026-12-10: section 3.10. Reviewed by the author only.* |

P3 and P4 are independent of each other and can run in parallel after P2. P5 needs P1 and P3. P7 needs P6 only for the shared sequencer view.

[BUG_AUDIT.md](BUG_AUDIT.md) lists, for every defect, the phase that removes it and whether the new design makes it impossible or a regression test has to hold it.

## 7. Testing

| Layer | Kind of test | Tool |
|---|---|---|
| Core | Unit tests beside each module | Vitest, Node, no DOM |
| Core | Properties: round trips, "events tile the loop", "no drift", "nothing sounds after stop" | fast-check |
| Sequencer | Model-based: random interleavings of edits, play, stop and clock advances, with invariants checked after each step | fast-check with a fake transport |
| Core against legacy | Parity with the old script where agreement is intended; each intended difference pinned as its own test | Vitest with the old file in a sandbox |
| Transports | One contract test, run against the hand-cranked and the look-ahead transport | Vitest |
| Audio | Unit tests against stand-ins for voices, MIDI ports, the clock and timers | Vitest, Node, no browser |
| Audio | Real sound: a page that taps what goes to the speakers and every call the sinks receive | `dev/audio-check.html` in a browser, by ear or by script |
| Widgets | The geometry of each drawing, against numbers measured on the old drawings | Vitest, Node, no browser |
| Widgets | Each element in a real browser: what it draws, what a click does, two instances side by side | Vitest browser mode, with Playwright driving an installed browser (Edge on Windows, Chrome elsewhere) |
| Sequencer view and app | Each in a real browser; the app with an audio engine that makes no sound and a clock the test moves | Vitest browser mode |
| Wind apps | In a real browser, with the same silent audio engine and a stand-in MIDI keyboard a test plays on. What every such page does is tested through the sax app; the flute app's tests hold what is its own | Vitest browser mode |
| Fingering charts | Every chart against its drawing (each key a fingering presses is drawn); the flute's whole chart against a second copy written in flautists' notation | Vitest, Node |
| Built site | Composer's Friend and the sax app, the old page, the old script and a page that loads only the script-tag bundle | Once, by script, in a browser (2026-12-09, the sax page on 2026-12-10). The flute page has been opened on the dev server and from a local build (section 3.9). Not automated |

Coverage thresholds apply to `src/core`, `src/audio`, `src/ui`, `src/app` and `src/wind` (95% statements, 90% branches). In `src/audio` the two files that need a browser are left out: the Tone adapter and the browser wiring. The model-based sequencer test is the one aimed at the state bugs: it explores orderings no hand-written test would.

## 8. Build and deployment

- **Outputs** (`npm run build`, into `dist/`): the three applications, Composer's Friend at the root, the sax app under `sax/` and the flute app under `flute/`; under `lib/` the library as ES modules (`core.js`, `ui.js`, `audio.js`, and `composers-friend.js` for everything), type declarations, and `composers-friend.iife.js`, one file with Tone.js inside for a single script tag. There is no stylesheet: every element carries its own styles. The type declarations are written but have not been tried from an outside TypeScript project.
- **Sizes** (minified, and gzipped), after P7: the code both application pages share 150 KB (51 KB), with 6 KB for the page of Composer's Friend and 9 KB for the sax page on top, plus the audio file 243 KB (62 KB), which is fetched apart; the script-tag bundle 419 KB (123 KB); the core with `tonal` 73 KB (21 KB).
- **The live site is built and published from `master` by a workflow**, `.github/workflows/pages.yml`, on every push to that branch, since the cut-over of 2026-12-10. Before that it was the repository root on `master`, served by GitHub Pages with no build.
- **The cut-over was done in this order** (the record of it, with how to go back, is in [CUT_OVER.md](CUT_OVER.md)):
  1. A Pages workflow was added on `master` that uploads the repository as it is.
  2. The repository's Pages source was switched to "GitHub Actions", a repository setting only the owner can change.
  3. `refactor-2026` was merged; its workflow builds and deploys the new app. Rolling back is reverting the merge.
- **The old app page stays reachable** under `/legacy/` in the deployed site until parity is accepted, then the page is deleted.
- **The old script stays served for good.** `js/composer-tools.js` keeps its current address in the deployed site, unchanged, for pages outside this repository that load it. Which vendored libraries and SVG files have to stay with it is open (section 2).

## 9. Risks

| Risk | Containment |
|---|---|
| Shadow DOM changes how the widgets are themed | Closed in P5: the `--cf-*` names are fixed in `src/ui/theme.ts`, and the bass board is an attribute |
| Component tests need a real browser | Closed in P5: logic is in `core` and in geometry functions; the element tests run in an installed browser in about two seconds. CI needs Chrome on the runner, which GitHub's Ubuntu image has. The branch is pushed since 2026-12-10; whether the browser tests pass on the runner is not recorded here |
| The widgets load the Fira Sans font only if the page provides it | The font stack falls back to the system's sans-serif. The app decides in P6 whether to bundle the font |
| TypeScript 7 is new and ships no programmatic API | Only the `tsc` command is used. The configuration is valid for TypeScript 6 as well |
| Tone.js 15 changes calls the old code relies on (`PolySynth` arguments, `toMaster`) | Closed in P4: one adapter file of about 150 lines talks to Tone 15.1.22, and it was checked with real sound |
| A MIDI driver stalls the browser while listing devices (seen with a Bluetooth LE driver on Windows) | Page code cannot fix this; it avoids it: MIDI is requested only when the user turns it on, and an answer that takes more than five seconds is reported as slow |
| A sink must drop queued calls on "all notes off" (previews queue their release), and cancelling queued Web MIDI messages is not reliably available in browsers | Closed in P4: the sinks keep a call until its time is close and hand over nothing they would have to take back |
| MIDI output has never been played on a real device | It is unit-tested against a stand-in for Web MIDI. The audio check page is ready for a try with a device in Chrome |
| Playback while the tab is hidden is unverified | The ticks come from Tone's worker-based ticker, which is made for this. To be checked in P6 |
| Loading the audio layer creates Tone's audio context at once, silent and stopped, and Chrome logs a warning for a context created before a click | Harmless. A page that minds loads the audio entry on the first click |
| The MIDI time stamp allows for the browser's own delay but not for the sound card's, which the audio library does not report | A device may sound a few tens of milliseconds ahead of the speakers. If it matters, add a setting |
| The size `tonal` adds to the bundle | Measured in P6: the core with `tonal` is 70 KB minified, 21 KB gzipped. One file imports `tonal`, so moving to its smaller sub-packages is a one-file change if that is ever too much |
| The page asks Google Fonts for Fira Sans, as the old page does | Kept as it was. Without the font the text falls back to the system's sans-serif |
| The deploy workflow has never run | Closed on 2026-12-10: it built and published the site at the cut-over |
| Visual drift when SVG assets are redrawn by code | Screenshot comparison against the old drawings before the old files are deleted |
| The apps fork again | One repository and one library, all three apps built from it, no copied files |

## 10. Sources

Versions were read from the npm registry on 2026-12-09. TypeScript 7.0.2, Vitest 5.1.2, fast-check 4.11.0, Biome 2.6.10, tonal 6.19.1, Tone.js 15.1.22, Vite 8.4.2, Lit 3.3.3 and Playwright 1.65.2 are installed and running in this branch. Vite is used as the development server only; the build is set up in P6. What section 3.5 says about Tone's Transport was read from the source of Tone.js 15.1.22. The view-layer, toolchain and library comparisons rest on documentation and the registry; no candidate framework was run.
