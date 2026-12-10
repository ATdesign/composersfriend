# Bug audit of the legacy code

Audited on 2026-12-09 at commit `5831aee` (`master`): `js/composer-tools.js`, `index.html`, the stylesheet and the vendored libraries as the page uses them. Companion document: [REFACTORING_PLAN.md](REFACTORING_PLAN.md).

## How to read this

- **69 distinct defects** are listed, each with an id, where it is in the code, what triggers it and what the rewrite does about it.
- **Reach** says who can hit it. *App*: a user of the page as it is wired today. *Library use*: only code that uses the library differently from `index.html`. *Latent*: wrong code that cannot currently produce a visible failure.
- **Fixed in** names the phase of the plan that removes it. *By design* means the new architecture makes the defect impossible; *Test* means a regression test has to hold it.
- Nothing here has been fixed in the legacy script. The rewrite replaces it.

## Totals

| Area | High | Medium | Low | Total |
|---|---|---|---|---|
| Chord sequencer (SEQ) | 1 | 5 | 16 | 22 |
| Music theory and data (THY) | 0 | 2 | 7 | 9 |
| Widgets and bus signalling (UI) | 0 | 4 | 17 | 21 |
| Integration, audio and MIDI (INT) | 0 | 5 | 12 | 17 |
| **All** | 1 | 16 | 52 | 69 |

By reach: 46 in the app, 20 only in other uses of the library, 3 latent.

By evidence: 64 confirmed by a second independent check, 3 confirmed in corrected form, 2 reported once and not independently checked. All 69 were reproduced by running the code.

By resolution: 22 removed by design, 29 held by a regression test, 18 both.

| Phase | Defects it removes |
|---|---|
| P0 Foundations | 1 |
| P1 Theory | 9 |
| P2 Sequencer core | 18 |
| P3 Instruments and bus | 10 |
| P4 Audio and MIDI | 10 |
| P5 Widgets | 10 |
| P6 App and cut-over | 11 |

## Root causes

Most entries trace back to a handful of causes. An entry can appear under more than one.

1. **The page itself is used as the state store (selection as a CSS class, values in input boxes, labels rewritten in place) next to separate copies in arrays, object fields and flags, so the copies drift apart and one edit path forgets to update another.** INT-09, SEQ-01, SEQ-08, SEQ-11, SEQ-12, SEQ-14, SEQ-20, UI-01, UI-08, UI-09, UI-10, UI-11.
2. **Playback is an ad-hoc play/stop toggle running over a one-off snapshot of the chord list with a shared event counter, not a player with explicit states fed by a schedule that is recompiled from the model.** INT-06, SEQ-01, SEQ-02, SEQ-05, SEQ-07, SEQ-13, SEQ-17, SEQ-18.
3. **Text typed or pasted by the user (tempo, imported chords, tunings, keyboard ranges, note names) is used without first being parsed and validated in one place, so bad input silently becomes a default, crashes half-way through a redraw or is inserted into the page as HTML.** SEQ-03, SEQ-04, SEQ-15, SEQ-16, THY-01, THY-02, THY-06, THY-07, THY-08, THY-09, UI-13, UI-20.
4. **Pitches, note names and spellings are handled as text looked up in fixed twelve-name tables, instead of as numbers plus a spelling rule that depends on the key.** THY-01, THY-02, THY-03, THY-04, THY-05, THY-06, THY-07, UI-05, UI-09, UI-12, UI-14.
5. **Widgets are wired together through page-level globals, a shared configuration object whose slots may be null, document-wide selectors and global key handlers, instead of explicit dependencies and per-instance scope.** INT-04, INT-05, INT-07, INT-14, INT-15, INT-16, SEQ-06, SEQ-22, UI-01, UI-03, UI-04, UI-15, UI-18, UI-19.
6. **Sound and MIDI are fired directly from interface callbacks, without the scheduled time, without a record of which note is sounding on which output, and without handling devices that appear, disappear or are never used.** INT-01, INT-02, INT-03, INT-06, INT-10, INT-11, INT-12, INT-13, INT-15, SEQ-17.
7. **Drawings depend on SVG files fetched at runtime, fixed pixel arithmetic and styles and sizes read from the host page.** INT-08, SEQ-19, UI-02, UI-06, UI-07, UI-16, UI-17.
8. **There is no build step, strict mode, linting or automated test, so small slips (a wrong 'nothing selected' value, off-by-one comparisons, a misspelled property, a forgotten field, undeclared variables) and unused files stayed unnoticed.** INT-08, INT-13, INT-16, INT-17, SEQ-09, SEQ-10, SEQ-21, SEQ-22, THY-08, UI-05, UI-07, UI-14, UI-18.

## Chord sequencer

| Id | Severity | Reach | Defect | Fixed in | How |
|---|---|---|---|---|---|
| SEQ-01 | high | App | Clicking in the Chord Builder during or right after playback overwrites the chord that is playing or was played last. | P2 | Design and test |
| SEQ-02 | medium | App | Playback keeps using the chord list as it was when Play was pressed, so edits made while playing are ignored and deleted chords keep sounding. | P2 | Design and test |
| SEQ-03 | medium | App | Import erases the current progression before checking the pasted text, so pressing OK on the empty prompt or pasting text in the wrong format wipes every chord with no undo. | P2 | Design and test |
| SEQ-04 | medium | App | The tempo box is not validated: an empty, non-numeric, zero or negative BPM starts a broken playback and can leave notes droning. | P2 | Test |
| SEQ-05 | medium | App | Starting or resuming playback on a chord that continues a sustained chord gives silence until the next separately attacked chord. | P2 | Test |
| SEQ-06 | medium | Library use | The chord player only works inside an element with the class 'chord-player', whatever container is passed to it, and two players on one page collide. | P6 | By design |
| SEQ-07 | low | App | Pressing Play (or Space) with no chords leaves the player in a hidden 'playing' state, so the next Play press does nothing. | P2 | Design and test |
| SEQ-08 | low | App | The Length and Octave boxes on a chord card accept typing but the typed value is ignored, and afterwards the box no longer follows the +/- buttons. | P6 | Test |
| SEQ-09 | low | App | Export always starts with '{*Scale: none none*}' when no scale is selected. | P2 | Test |
| SEQ-10 | low | App | Duplicating a chord marked 'sus.' creates a copy without the sustain flag. | P2 | Test |
| SEQ-11 | low | App | Editing a chord through the Chord Builder does not redraw the timeline, so merged sustain blocks stay out of date. | P2 | By design |
| SEQ-12 | low | App | A new tempo typed into the BPM box is not applied to chord previews until Play is pressed. | P2 | By design |
| SEQ-13 | low | App | Sustain ignores the octave, and a sustain flag on the first chord is shown and exported but never applied. | P2 | Test |
| SEQ-14 | low | App | The timeline highlights the wrong block, or none, when the selected chord ends up as the last card and its block changed in that redraw (for example after dragging it to the end). | P6 | By design |
| SEQ-15 | low | App | An imported chord with an unsupported root or chord type is stored as C or maj, but its card shows the rejected text. | P2 | Design and test |
| SEQ-16 | low | App | Imported chord text is inserted into the chord card as HTML, so a crafted pasted chord list can run script in the page. | P2 | Design and test |
| SEQ-17 | low | App | A chord can still fire just after Stop is pressed, and with MIDI enabled its notes are left hanging. | P2 | Design and test |
| SEQ-18 | low | App | Stopping and restarting within a few milliseconds (for example by holding Space) can double-fire a chord and leave every following chord one time slot off. | P2 | Design and test |
| SEQ-19 | low | App | Timeline blocks get a zero or negative width for very short chords in long progressions. | P6 | Test |
| SEQ-20 | low | App | Deleting, clearing and importing chords rebuild the whole timeline once or twice per chord. | P2 | By design |
| SEQ-21 | low | Library use | The array helper that removes a chord by id removes the last chord instead when the id is not found. | P2 | Design and test |
| SEQ-22 | low | Latent | The three helper methods added to Array.prototype are enumerable and appear in every for...in loop over any array on the page. | P2 | By design |

### SEQ-01: Clicking in the Chord Builder during or right after playback overwrites the chord that is playing or was played last.

Playback uses the card selection as its playhead and leaves the last-sounding chord selected after Stop, so clicking a different note or chord type in the Chord Builder while the loop runs, or while building the next chord after Stop, rewrites that chord with no undo although the user never selected it. The card label changes and the new chord is auditioned while the running loop keeps playing the old notes until the next Play, and the start chord the user picked before Play is replaced by whichever chord was sounding at Stop.

- **Where:** `js/composer-tools.js:2580-2600`, `js/composer-tools.js:2100-2108`, `js/composer-tools.js:2331-2344`, `js/composer-tools.js:2505-2517`, `js/composer-tools.js:2062-2065`, `js/composer-tools.js:2093-2094`, `js/composer-tools.js:305-315`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Keep the playhead, the user's selection (start point) and the builder's edit target as three separate pieces of state, and never let playback write the latter two.
- **In the rewrite (P2):** The player owns a playhead that is separate from the store's selection and has no command that writes the selection or a step; the model-based test must assert that play, stop and clock advances never change the selected step or any step's content.

### SEQ-02: Playback keeps using the chord list as it was when Play was pressed, so edits made while playing are ignored and deleted chords keep sounding.

Play takes a one-time snapshot of the chord list, so editing, adding, reordering, deleting, clearing, importing or changing the tempo during playback updates the cards and timeline while the audio keeps looping the old chords, order, lengths and tempo (even with an empty list and Play still lit). A deleted chord also becomes the builder's edit target again and lights another chord's timeline block; everything corrects itself on the next Stop and Play.

- **Where:** `js/composer-tools.js:2535-2567`, `js/composer-tools.js:363-373`, `js/composer-tools.js:2571-2620`, `js/composer-tools.js:2379-2395`, `js/composer-tools.js:2755-2764`, `js/composer-tools.js:2803-2806`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Hold the sequence in one model and recompile the Transport schedule (or stop playback) on every change, with scheduled events referring to chord ids that are looked up when they fire instead of holding chord objects.
- **In the rewrite (P2):** Every edit is a store command that recompiles and reschedules, and events refer to steps by id; test that after an edit, removal, reorder, import or tempo change during playback the next event heard comes from the new timeline and a removed step never sounds again.

### SEQ-03: Import erases the current progression before checking the pasted text, so pressing OK on the empty prompt or pasting text in the wrong format wipes every chord with no undo.

Import clears the list first and silently skips every entry that is not 4 or 5 space-separated tokens, so confirming the empty prompt or pasting something like 'Am | F | C | G' leaves an empty list with no message. Related parsing flaws in the same routine: with two '{*...*}' comments only the chords after the last one are imported, bad values silently become C, maj, 1/2 or octave 3, and an unknown fifth token is accepted as 'no sustain'.

- **Where:** `js/composer-tools.js:2803-2867`, `index.html:280-285`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Parse and validate into a new list first, report errors, treat empty input as cancel, and replace the progression only when at least one chord parsed.
- **In the rewrite (P2):** Import is a pure parse followed by one replace-all command that is issued only when parsing produced steps; test that empty, cancelled or unreadable text leaves the store unchanged and that every rejected entry is reported.

### SEQ-04: The tempo box is not validated: an empty, non-numeric, zero or negative BPM starts a broken playback and can leave notes droning.

Play stores a bare parseInt of the BPM text: an empty or non-numeric value attacks the first chord and never releases it (the notes survive Stop until the same pitches are played again with a valid tempo or the page is reloaded), plays nothing more, leaves Play lit and collapses the timeline widths, while '0' also throws inside the Transport callback and a negative value retriggers the chords hundreds of times per second. There is no upper limit, and '92.5' or '1e3' are silently read as 92 and 1.

- **Where:** `js/composer-tools.js:2519-2526`, `js/composer-tools.js:146-157`, `js/composer-tools.js:2546-2567`, `js/composer-tools.js:2663-2670`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Parse and clamp the tempo when the field changes (for example 20-400 BPM), keep the previous value on invalid input, and store tempo in the model instead of reading the DOM at Play.
- **In the rewrite (P2):** Test that the tempo parser and the set-tempo command reject empty and non-numeric text (the previous tempo stays), clamp zero, negative and huge values to 20-400 bpm, accept 92.5, and that no compiled timeline ever contains a non-finite or non-positive time.

### SEQ-05: Starting or resuming playback on a chord that continues a sustained chord gives silence until the next separately attacked chord.

With a group such as C | C sus | C sus | G, pressing Stop while the playhead is inside the group (which leaves that chord selected) and then Play, or selecting a sustained chord as the start point, produces no sound and stale instrument highlights until G is reached. The user-selected case is a known TODO in the source; the Stop-then-Play case happens routinely because playback moves the selection.

- **Where:** `js/composer-tools.js:2605-2619`, `js/composer-tools.js:347-352`, `js/composer-tools.js:317-320`, `js/composer-tools.js:2539-2543`, `js/composer-tools.js:2564`, `js/composer-tools.js:2580-2586`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** When the start chord lies inside a sustained group, attack the group's head chord for the remaining duration or snap the start to the group head.
- **In the rewrite (P2):** Tie rule 5: test that starting playback on any step inside a tied run sounds the remainder of that note at once, with its instrument highlight.

### SEQ-06: The chord player only works inside an element with the class 'chord-player', whatever container is passed to it, and two players on one page collide.

The constructor draws its controls into the selector it is given, but the timeline code looks up the hard-coded '.chord-player' class and '#chord-list' id, so new comptoolsChordPlayer('#my-sequencer') renders and then throws a TypeError on the first added chord, and a second player on the same page duplicates the 'chord-list' id and takes over the global Space shortcut. The shipped page has one player inside '.chord-player' and is unaffected.

- **Where:** `js/composer-tools.js:2632-2641`, `js/composer-tools.js:2744-2750`, `js/composer-tools.js:2688-2694`, `js/composer-tools.js:97`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Scope every DOM query to the instance's own root element instead of fixed class names and ids.
- **In the rewrite (P6):** The sequencer view is a custom element that queries only its own shadow root and uses no fixed ids or class names, so any host container and several players on one page work.

### SEQ-07: Pressing Play (or Space) with no chords leaves the player in a hidden 'playing' state, so the next Play press does nothing.

Play on an empty list flips the internal playing flag to true before the empty-list early return, while the button shows 'not playing'; after chords are added, the first Play press only runs the stop branch and nothing plays until Play is pressed again. The same stuck flag results from any exception thrown after the flag is flipped.

- **Where:** `js/composer-tools.js:2497-2533`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Set the playing state only after a successful start (or derive it from the Transport state) and split the toggle into explicit start() and stop().
- **In the rewrite (P2):** The player has two explicit states and enters 'playing' only through a successful start; test that Play on an empty sequence stays stopped and that the first Play after steps are added starts playback.

### SEQ-08: The Length and Octave boxes on a chord card accept typing but the typed value is ignored, and afterwards the box no longer follows the +/- buttons.

No handler reads the two text inputs, so typing '1/4' into Length changes nothing in the model, playback or export. Because the +/- buttons update only the value attribute, a box the user has typed in keeps showing the typed text while the buttons go on changing the real value, so the card displays a length or octave the chord does not have (observed in Chromium).

- **Where:** `js/composer-tools.js:2346-2376`, `js/composer-tools.js:94`, `index.html:207-209`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Make the fields read-only labels, or real controlled inputs that validate on change and are written through the value property.
- **In the rewrite (P6):** Test in the sequencer view that a typed valid value is committed to the store, an invalid one is reverted on blur, and the field shows the store value again after the +/- buttons (bind the value property with the live directive, or use read-only labels).

### SEQ-09: Export always starts with '{*Scale: none none*}' when no scale is selected.

The export check compares the scale root with the string 'null', but 'no scale' is stored as 'none', so the comment is written even without a scale and an empty list exports as just that comment. Import strips the comment and tempo is never exported, so neither the scale nor the tempo survives an export/import round trip.

- **Where:** `js/composer-tools.js:2791-2797`, `js/composer-tools.js:691-694`, `js/composer-tools.js:742-744`, `index.html:287-290`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Use one sentinel (null) for 'no scale' and define a versioned export format that includes tempo.
- **In the rewrite (P2):** Test that formatting a sequence with no key writes no scale comment, that an empty sequence formats to empty text, and that formatting followed by parsing returns the same steps.

### SEQ-10: Duplicating a chord marked 'sus.' creates a copy without the sustain flag.

The duplicate button passes only root, chord type, length and octave to the new chord, so sustain defaults to off on the copy. The copy is also appended at the end of the list rather than after its source.

- **Where:** `js/composer-tools.js:2310-2327`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Clone the whole chord value including sustain and insert the copy after the source.
- **In the rewrite (P2):** Tie rule 7: test that the duplicate command copies the whole step including its tie flag and inserts the copy directly after the original.

### SEQ-11: Editing a chord through the Chord Builder does not redraw the timeline, so merged sustain blocks stay out of date.

With C maj | C maj sus drawn as one merged block, changing the second chord to D in the builder leaves the single block on the timeline although the two chords now play separately; an edit that makes a chord match its predecessor likewise does not merge the blocks. The picture is corrected only when some other change redraws the timeline; playback itself is correct.

- **Where:** `js/composer-tools.js:2331-2344`, `js/composer-tools.js:2100-2108`, `js/composer-tools.js:348-350`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Route every chord change, including builder edits, through one change notification that re-renders the timeline.
- **In the rewrite (P2):** Every edit, including a chord change from the chord builder, is a store command that yields a new state, and the timeline view is drawn from the schedule compiled from that state, so no edit path can skip the redraw.

### SEQ-12: A new tempo typed into the BPM box is not applied to chord previews until Play is pressed.

The BPM box is read only inside the Play handler, so after changing it from 120 to 60 a clicked half-note chord still previews for 1 s instead of 2 s (synth and MIDI) until Play has been pressed once. The value is also stored before the empty-list check, so an invalid tempo is kept even when nothing plays.

- **Where:** `js/composer-tools.js:2519-2526`, `js/composer-tools.js:146-157`, `js/composer-tools.js:668-669`, `js/composer-tools.js:2231-2234`
- **Evidence:** Reported once, not independently checked; reproduced by running the code.
- **Fix direction:** Keep tempo in the model, validated and updated on the input's change event, and derive all durations from it.
- **In the rewrite (P2):** Tempo is a field of the store, set by a command when the input changes, and previews and playback both derive durations from it, so there is no second copy in the page to go stale.

### SEQ-13: Sustain ignores the octave, and a sustain flag on the first chord is shown and exported but never applied.

A chord marked 'sus.' merges into the previous chord whenever root and type match, so 'C maj octave 5 sus' after 'C maj octave 3' never sounds and the octave-3 voicing is held for both slots. A sustain flag on the first chord cannot take effect, so that chord is re-attacked at the loop boundary even when the last chord is identical; this is a limitation of the sustain rule rather than a malfunction.

- **Where:** `js/composer-tools.js:338-352`, `js/composer-tools.js:381-387`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Define sustain as a tie to the previous identical voicing (including octave) and handle the loop wrap-around, or disable the flag where it cannot apply.
- **In the rewrite (P2):** Tie rules 2 and 4: test that a tie takes effect only when the previous step is identical including its octave, and that a tie flag on the first step never merges across the loop point.

### SEQ-14: The timeline highlights the wrong block, or none, when the selected chord ends up as the last card and its block changed in that redraw (for example after dragging it to the end).

The timeline redraw highlights the selected chord using its block id from the previous redraw; this is repaired for every position except the last, so dragging the selected chord to the end highlights another chord's block and toggling 'sus.' on a selected last chord loses or misplaces the highlight. It is cosmetic and lasts until the next redraw; the delete button hides it only because it redraws twice.

- **Where:** `js/composer-tools.js:2649-2680`, `index.html:207-209`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Assign block ids first and apply the selection once after the loop, or render the timeline purely from the event list and the selected index.
- **In the rewrite (P6):** The timeline is rendered in one pass from the compiled spans and the selected step id held in the store, so there are no stored block ids that can be out of date.

### SEQ-15: An imported chord with an unsupported root or chord type is stored as C or maj, but its card shows the rejected text.

The card label is built from the raw import tokens instead of the validated values and the fallback is reported only in the console, so importing 'X foo 1/2 3' shows 'X foo' while C maj is stored, played and exported. This is reachable only through Import, because the Chord Builder passes valid values.

- **Where:** `js/composer-tools.js:2242`, `js/composer-tools.js:2183-2201`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Render the label from the validated root and chord type, and reject invalid entries instead of silently defaulting.
- **In the rewrite (P2):** Cards are rendered from the validated value in the store, so label and sound cannot differ; test that the text codec rejects an entry with an unknown root or chord type and reports it instead of substituting C or maj.

### SEQ-16: Imported chord text is inserted into the chord card as HTML, so a crafted pasted chord list can run script in the page.

Import interpolates the raw root and chord tokens into the card template and inserts it with innerHTML, so a whitespace-free payload in the chord token, such as an img tag with a quoted onerror handler, runs script when the card is created (confirmed in a real browser). On the shipped static page this only affects the person pasting the text, since there is no session, storage or backend to attack, but it matters if the library is embedded in a site with logins; the similar .html() call in the chord update path cannot receive untrusted text as wired today.

- **Where:** `js/composer-tools.js:2242-2251`, `js/composer-tools.js:2803-2844`, `js/composer-tools.js:2338-2339`, `index.html:280-285`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Build the label from validated fields and set it with textContent, never by concatenating text into an HTML template.
- **In the rewrite (P2):** The text codec accepts only known note and chord names and Lit templates insert text as text, never as HTML; test that an entry carrying markup is rejected and that a rendered card contains no element created from step text.

### SEQ-17: A chord can still fire just after Stop is pressed, and with MIDI enabled its notes are left hanging.

When Stop is pressed within the last clock interval (about 30 ms) before a chord boundary, the already scheduled callback still runs after Stop has returned: the next chord sounds, the selection jumps to it, and its MIDI note-on is sent after the flush so the notes stay on until the next Play or Stop. It occurred for 2 of 30 tested stop times.

- **Where:** `js/composer-tools.js:2571-2620`, `js/composer-tools.js:2506-2517`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Cancel scheduled Transport events on stop, guard the callback with the playing state, and flush MIDI again after the Transport has actually stopped.
- **In the rewrite (P2):** Stop moves the player to 'stopped', silences every sink and invalidates callbacks already in flight; the 'nothing sounds after stop' property test must include a transport callback that arrives after stop() has returned.

### SEQ-18: Stopping and restarting within a few milliseconds (for example by holding Space) can double-fire a chord and leave every following chord one time slot off.

Scheduled callbacks pull the next chord from a shared counter instead of knowing their own position, so when a Stop and the following Play land between two clock passes an extra event fires and each chord then plays in its predecessor's slot for the rest of playback (2 of 100 tested timings). Holding Space toggles at the keyboard repeat rate, re-attacking the first chord about 15 times per second.

- **Where:** `js/composer-tools.js:2573-2578`, `js/composer-tools.js:2546-2567`, `js/composer-tools.js:2485-2487`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Bind each scheduled callback to its own event index (or use Tone.Part) and ignore key-repeat events for the Space shortcut.
- **In the rewrite (P2):** Every compiled event carries its own position and each start invalidates the callbacks of the previous run, so there is no shared cursor; the model-based test must interleave stop and play between clock advances and assert that every event sounds once, in its own slot.

### SEQ-19: Timeline blocks get a zero or negative width for very short chords in long progressions.

Block width is computed as floor(share x 718 px) - 3, so a chord whose share of the total length is below about 4/718 (a 1/16 chord among 16 or more whole-note chords, or 239 or more equal chords) gets 0 px or an invalid negative width. Such a block degenerates to its border and margin, and with 240 or more blocks the row no longer fits the timeline (the overflow is reasoned from the CSS, not rendered).

- **Where:** `js/composer-tools.js:2663-2670`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Lay the timeline out proportionally (flex, percentages or an SVG scale) with a minimum visible width instead of pixel arithmetic with a fixed 3 px deduction.
- **In the rewrite (P6):** Test that the timeline lays blocks out proportionally with a minimum visible width, including a 1/16 step among sixteen whole notes and a sequence of 240 equal steps.

### SEQ-20: Deleting, clearing and importing chords rebuild the whole timeline once or twice per chord.

Every chord removal redraws the timeline twice (once inside delete() and once in its caller, never three times) and import redraws once per added chord, so importing m chords over n existing ones performs 2n+m full rebuilds. The cost is negligible at realistic list sizes, but it grows quadratically and should be a single batched refresh.

- **Where:** `js/composer-tools.js:2378-2395`, `js/composer-tools.js:2301-2308`, `js/composer-tools.js:2754-2764`, `js/composer-tools.js:2856-2858`
- **Evidence:** Confirmed in corrected form by a second check; reproduced by running the code.
- **Fix direction:** Batch model changes and render the timeline once per change set.
- **In the rewrite (P2):** Clear and import are single commands (or one batch) that produce one new state, and the view renders once per state change, so the timeline is drawn once per change set.

### SEQ-21: The array helper that removes a chord by id removes the last chord instead when the id is not found.

remove_obj_by_prop passes the 'not found' index -1 straight to splice, so calling delete() twice on the same chord object removes an unrelated last chord from the model while its card stays on screen, after which parsing, export and Play throw. A removed card cannot be clicked again in the shipped interface, so this is reachable only through direct API calls.

- **Where:** `js/composer-tools.js:237-242`, `js/composer-tools.js:219-235`, `js/composer-tools.js:2388`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Make removal a no-op when the id is absent, and keep chords in a model keyed by id instead of extending Array.prototype.
- **In the rewrite (P2):** Steps live in an immutable store addressed by id and no Array.prototype helper exists; test that removing an id that is not present returns the state unchanged.

### SEQ-22: The three helper methods added to Array.prototype are enumerable and appear in every for...in loop over any array on the page.

find_obj_by_prop, get_obj_by_prop and remove_obj_by_prop are assigned directly on Array.prototype, so 'for (k in [])' yields those three names for every array, including arrays owned by other scripts on the page. composer-tools.js itself only uses for...in on plain objects and the vendored libraries run without visible breakage, so no effect inside the shipped app was shown.

- **Where:** `js/composer-tools.js:219-242`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Use module-level helper functions or the built-in Array find/findIndex instead of patching Array.prototype.
- **In the rewrite (P2):** The new code adds nothing to built-in prototypes; lookups are ordinary module functions over the store.

## Music theory and data

Status on 2026-12-09, after phase P1: the tests asked for under THY-01, THY-02, THY-03, THY-05, THY-06, THY-07 and THY-08 exist, in `src/core/pitch`, `src/core/theory` and `tests/legacy/theory-parity.test.ts`, and pass. THY-09 was closed in P2. Two things remain for P5, where the widgets are built: THY-04 needs the owner's decision on the staff in pentatonic mode, and the second half of THY-03, the chord names on the player's cards, is fixed when the card view takes its names from the key's spelling.

| Id | Severity | Reach | Defect | Fixed in | How |
|---|---|---|---|---|---|
| THY-01 | medium | App | A custom tuning typed in lowercase, with Cb/Fb, a negative octave or no octave digits breaks the fretboard and drops its highlights. | P1 | Design and test |
| THY-02 | medium | App | The flat-to-sharp and sharp-to-flat conversion functions give wrong results for Cb, Fb, E#, B#, lowercase letters and octave numbers. | P1 | Design and test |
| THY-03 | low | App | The chord-progression chart spells chords with sharps in flat keys, and those sharp names are what gets added to the player. | P1 | Test |
| THY-04 | low | App | In pentatonic mode the staff shows one accidental fewer than the key signature. | P1 | Test |
| THY-05 | low | App | F# major and Eb minor are spelled with a repeated letter (F instead of E#, B instead of Cb). | P1 | Test |
| THY-06 | low | App | Note-to-pitch conversion misreads flats and two-digit octaves and crashes on negative octaves that the tuning parser accepts. | P1 | Test |
| THY-07 | low | Library use | The chord functions return wrong or undefined notes for flat or unknown roots and throw on unknown chord types. | P1 | Design and test |
| THY-08 | low | Library use | get_scale does not detect an unknown root and returns a scale whose first note is undefined. | P1 | Design and test |
| THY-09 | low | Library use | Chord durations are computed by passing the duration string to eval(). | P1 | By design |

### THY-01: A custom tuning typed in lowercase, with Cb/Fb, a negative octave or no octave digits breaks the fretboard and drops its highlights.

Entering a custom tuning such as 'e2 a2 d3 g3 b3 e4', one with a single lowercase 'b3', with Cb/Fb, or with a negative octave throws a TypeError mid-rebuild and leaves a half-drawn guitar or bass fretboard with few or no note markers; text without octave digits silently gives an empty board. The invalid text is kept as the tuning and offered as the next prompt default, and that fretboard's scale highlight and selected notes stay lost until a valid tuning is chosen and the scale or notes are re-applied.

- **Where:** `js/composer-tools.js:1417-1440`, `js/composer-tools.js:1613-1643`, `js/composer-tools.js:1369-1400`, `js/composer-tools.js:533-566`, `js/composer-tools.js:1655`, `index.html:242-252`, `index.html:268-278`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Parse and validate the tuning into pitch values (case-insensitive, enharmonic-aware) before touching state or the DOM, keep the previous tuning on failure, and restore highlights from a model rather than from the old DOM.
- **In the rewrite (P1):** The tuning parser returns either a complete validated tuning or an error, so the fretboard can never be given half of one; test that lowercase names, Cb/Fb and negative octaves parse, that text without octave digits is rejected, and that a rejected tuning leaves the previous tuning and highlights in place.

### THY-02: The flat-to-sharp and sharp-to-flat conversion functions give wrong results for Cb, Fb, E#, B#, lowercase letters and octave numbers.

flats2sharps turns Cb into B#, Fb into E# and any lowercase note containing 'b' (including a plain 'b') into B#, and reads only one octave digit, while sharps2flats turns E# into Fb and B# into Cb and drops the octave. In the app this is the root cause of the custom-tuning crash and of imported chords falling back to C; all preset tunings convert correctly.

- **Where:** `js/composer-tools.js:533-566`, `js/composer-tools.js:511-531`, `js/composer-tools.js:2183-2198`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Represent pitches as integers (pitch class or MIDI number) with one case-insensitive parser and one formatter that takes a sharps/flats preference.
- **In the rewrite (P1):** Pitches are integers with one case-insensitive parser and one formatter that takes a sharps or flats style, so there is no text rewriting to get wrong; table tests must cover Cb, Fb, E#, B#, lowercase names and octave digits in both directions. The chord text format must read 'b min', 'eb maj', 'bb maj', 'Cb maj' and 'Fb maj' as B, Eb, Bb, B and E, and reject names it cannot parse.

### THY-03: The chord-progression chart spells chords with sharps in flat keys, and those sharp names are what gets added to the player.

In every flat key the chart shows sharp spellings (for example 'A# maj' in F major, 'A# maj' and 'D# maj' in Bb major) while the circle of fifths and the fretboard labels show flats. Clicking a box adds a card with the sharp name; the chord builder and player are sharp-only, so the inconsistency is between the chart and the theory/fretboard display.

- **Where:** `js/composer-tools.js:1087-1122`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Carry the key's spelling through the model and format chord names from pitch class plus key spelling.
- **In the rewrite (P1):** Test that the diatonic chords of every flat key are spelled with flats (Bb major gives Bb and Eb, never A# and D#) and that the progression map shows exactly those names.

### THY-04: In pentatonic mode the staff shows one accidental fewer than the key signature.

Toggling pentatonic in any of the 22 keys with a non-empty signature removes the key's last accidental from the staff (A major pentatonic shows two sharps, G major and F major show none), so it reads as another key's signature; full scales are correct in all 24 keys. Whether this is a defect or an intended 'accidentals of the shown notes' display needs the owner's decision before it is changed.

- **Where:** `js/composer-tools.js:826-848`, `js/composer-tools.js:807-859`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Once the intended behaviour is confirmed, derive the key signature from the parent major/minor key regardless of which degrees are displayed.
- **In the rewrite (P1):** Once the owner has confirmed the intended display, test that the key signature depends only on the parent key and is identical for the full and the pentatonic scale in all 24 keys.

### THY-05: F# major and Eb minor are spelled with a repeated letter (F instead of E#, B instead of Cb).

Selecting F# major shows 'F# G# A# B C# D# F F#' and Eb minor shows 'Eb F Gb Ab Bb B Db Eb' in the note row, and the same names go to the fretboard labels, because scale notes are looked up in a fixed 12-name sharp or flat list. The accidental count on the staff is still correct and the other 22 keys use each letter once.

- **Where:** `js/composer-tools.js:459-498`, `js/composer-tools.js:511-531`, `js/composer-tools.js:875-888`, `js/composer-tools.js:906-909`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Spell scale degrees by letter (one letter per degree, accidental derived from pitch class and key signature) instead of looking names up in a fixed chromatic list.
- **In the rewrite (P1):** Reference-table test that every major and minor scale uses each letter exactly once, including E# in F# major and Cb in Eb minor.

### THY-06: Note-to-pitch conversion misreads flats and two-digit octaves and crashes on negative octaves that the tuning parser accepts.

A custom tuning with a negative octave (for example 'B-1E0A0D1G1') throws partway through drawing the fretboard, and a two-digit octave ('E10') is silently read as octave 1. Direct calls with flats return the wrong pitch ('Bb3' gives MIDI 59 instead of 58); chord playback and MIDI output from the app use sharps and single-digit octaves and are correct.

- **Where:** `js/composer-tools.js:569-573`, `js/composer-tools.js:403-404`, `js/composer-tools.js:1575`, `js/composer-tools.js:3006-3010`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Use one anchored parser for letter, accidental and signed multi-digit octave that returns a MIDI number or an explicit error.
- **In the rewrite (P1):** Table tests for the note-name parser: Bb3 is MIDI 58, multi-digit and negative octaves are read in full, and unparseable text gives an explicit failure instead of an exception.

### THY-07: The chord functions return wrong or undefined notes for flat or unknown roots and throw on unknown chord types.

Calling get_chord('Bb','maj') directly returns ['Bb','D#','F#'] and get_chord_notes('Bb','maj',3) returns an undefined root; an unknown chord name throws a TypeError and a string octave produces names like 'D#31000'. The app itself always passes validated sharp roots, known chord types and numeric octaves, so it is not affected.

- **Where:** `js/composer-tools.js:246-257`, `js/composer-tools.js:266-294`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Normalise the root through a single note parser and fail explicitly for unknown roots or chord types.
- **In the rewrite (P1):** Chord functions take a pitch class and a chord-type id instead of free text, so a flat or unknown name cannot reach them; test that the parsers fail explicitly for unknown roots and chord types and that Bb major is Bb D F.

### THY-08: get_scale does not detect an unknown root and returns a scale whose first note is undefined.

Calling get_scale with a root it does not know (lowercase 'c', 'H', 'Cb', 'E#' or an empty string) returns the notes of a B scale with the first element undefined instead of null, because the check tests for undefined while indexOf returns -1. Every root the app's circle of fifths can produce is valid, so this needs a direct call.

- **Where:** `js/composer-tools.js:473-478`, `js/composer-tools.js:484-488`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Check for -1 (or validate the root with the shared note parser) and return an explicit error.
- **In the rewrite (P1):** Scale functions take a typed pitch class, so an unknown root is stopped at the parser; test that parsing 'H' or an empty string fails explicitly.

### THY-09: Chord durations are computed by passing the duration string to eval().

Calling get_duration_in_seconds directly with arbitrary text executes it as code, and invalid text throws or returns NaN. In the app only the eight built-in duration strings and the fixed time signature reach it, so the practical cost today is an unsafe public function and incompatibility with a strict Content Security Policy.

- **Where:** `js/composer-tools.js:146-157`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Parse 'a/b' fractions explicitly or use a lookup table of durations.
- **In the rewrite (P1):** Durations are exact fractions read by a dedicated parser; the new code contains no eval.

## Widgets and bus signalling

Status on 2026-12-09, after phase P5: the ten entries assigned to P5 are resolved in the elements of `src/ui`, each with the test or the design its entry asks for: UI-02, UI-04, UI-06, UI-07, UI-11, UI-15, UI-16, UI-17, UI-19 and UI-21. The tests run in a real browser (`src/ui/**/*.browser.test.ts`) and, for the geometry, in Node. Three notes. For UI-17 the case "first shown inside a hidden parent" is tested for the keyboard only; the other elements size themselves by the same rule. For THY-03 the progression chart and the chord builder now write chords as the key writes them; the cards of the player follow in P6. For THY-04 the staff keeps the signature of the key in pentatonic mode, which is still the owner's call.

Status on 2026-12-09, after phase P3: the ten entries assigned to P3 are resolved in the models and the bus, with the tests each entry asks for in `src/core/instruments` and `src/core/bus`: UI-01, UI-03, UI-05, UI-09, UI-10, UI-12, UI-13, UI-14, UI-18 and UI-20. Two notes. For UI-13 the end note of a keyboard range is now included, so "C1-C1" is a keyboard of one key and no range is empty; a range that runs downwards or leaves the MIDI notes is turned down with a reason. For UI-05 the range the app shows is still to be chosen, in P6. The widgets themselves are built in P5; until a view draws from these models, the fixes are proven by tests only.

| Id | Severity | Reach | Defect | Fixed in | How |
|---|---|---|---|---|---|
| UI-01 | medium | App | Scale, chord builder, chord cards and playback all write to one shared highlight, so turning one off blanks the instruments while another is still shown as active. | P3 | Design and test |
| UI-02 | medium | App | If an SVG asset fails to load, the circle of fifths or the progression chart throws and stays dead with no message. | P5 | By design |
| UI-03 | medium | Library use | The library's checks for optional widgets never work, because the shared references default to null while the checks test for undefined. | P3 | By design |
| UI-04 | medium | Library use | The chord-progression chart ignores the container it is given, so a second chart or a differently named container does not work. | P5 | By design |
| UI-05 | low | App | Keyboard octave numbers are one too high when the range starts on C, so the shipped keyboard shows C2 to B5 instead of C1 to B4. | P3 | Test |
| UI-06 | low | App | The fretboard drawing is much taller than its container and swallows clicks on the accordion header below it. | P5 | Test |
| UI-07 | low | App | Guitar string shadows are never drawn. | P5 | By design |
| UI-08 | low | App | The tuning dropdown and the actual tuning drift apart around the Custom option. | P6 | Test |
| UI-09 | low | App | After a tuning change made while a flat scale is shown, that fretboard labels flat scales with sharps. | P3 | Design and test |
| UI-10 | low | App | Selected notes are stored only as CSS classes on each instrument, so after a fretboard rebuild the instruments disagree about what is selected. | P3 | By design |
| UI-11 | low | App | Moving a fret-range slider handle with the arrow keys moves the handle but not the visible fret range. | P5 | Design and test |
| UI-12 | low | Library use | Keyboard key width is miscalculated when the range starts and ends on different letters, so keys are clipped, leave a gap or get a negative width. | P3 | Test |
| UI-13 | low | Library use | Keyboard ranges are parsed without validation: the end note is left out, sharp endpoints throw, and an invalid range returns an unusable object. | P3 | Test |
| UI-14 | low | Library use | The keyboard drops its last black key when the range ends right after one. | P3 | Test |
| UI-15 | low | Library use | A second keyboard on the page takes over the click handling of the first keyboard's keys. | P5 | By design |
| UI-16 | low | Library use | Widgets that load an SVG have no ready signal: early calls throw or are wiped, and the progression chart ignores its initial root and scale. | P5 | By design |
| UI-17 | low | Library use | Widgets read their size once from the container's computed CSS, so containers without fixed pixel sizes produce zero, negative or 100px-wide drawings. | P5 | Test |
| UI-18 | low | Library use | The chord-progression chart is updated from inside the per-instrument loop of the signalling glue. | P3 | By design |
| UI-19 | low | Library use | The chord builder looks up the clicked chord by its position in the chord table at click time and builds CSS selectors from chord names. | P5 | By design |
| UI-20 | low | Library use | update_range accepts out-of-range fret indices and leaves the range slider with a NaN value that survives rebuilds. | P3 | Test |
| UI-21 | low | App | The D string of a guitar in standard tuning is drawn as a plain string, not a wound one. | P5 | Test |

### UI-01: Scale, chord builder, chord cards and playback all write to one shared highlight, so turning one off blanks the instruments while another is still shown as active.

With a scale selected on the circle of fifths, clicking a single root note in the chord builder, deselecting a chord card, or playing a chord clears or overwrites the highlight on keyboard, guitar and bass while the circle still shows the scale as active; deselecting the scale likewise blanks a chord that the builder still shows as selected. The scale highlight only comes back after re-selecting the scale, picking another scale or toggling pentatonic.

- **Where:** `js/composer-tools.js:634-654`, `js/composer-tools.js:657-677`, `js/composer-tools.js:615-631`, `js/composer-tools.js:739-748`, `js/composer-tools.js:2611-2617`, `js/composer-tools.js:1276-1309`, `js/composer-tools.js:1675-1722`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Keep the active scale, builder chord, selected card and playback chord as separate layers in one application model and derive the instrument highlight from them by priority, so removing one layer re-renders the ones beneath.
- **In the rewrite (P3):** Scale, builder chord, selected step and playhead are separate typed signals and the instrument highlight is derived from all of them by priority; test that removing the top layer shows the one beneath (deselecting a card or stopping playback brings the scale back).

### UI-02: If an SVG asset fails to load, the circle of fifths or the progression chart throws and stays dead with no message.

When the request for one of the three SVG files fails (404, network error, or a page that is not in the same folder as svg/), the load callback receives null and throws, so the circle of fifths or progression chart never appears, no message is shown and scales can no longer be chosen. Opening index.html directly from disk probably triggers the same failure, but that case was not executed.

- **Where:** `js/composer-tools.js:703-707`, `js/composer-tools.js:981-983`, `js/composer-tools.js:1003-1004`, `js/composer-tools.js:57`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Inline the three SVGs at build time, or if a runtime fetch is kept, handle the error and expose a ready/error state to the user.
- **In the rewrite (P5):** All drawings are generated by code inside the elements, so there is no runtime SVG request that can fail.

### UI-03: The library's checks for optional widgets never work, because the shared references default to null while the checks test for undefined.

The four shared references (instrument glue, theory, chord player, chord builder) default to null while all 21 guards test '!== undefined', and the signalling glue uses its theory, chord-builder and progression partners with no check at all. A page that wires up only some widgets therefore gets a TypeError on chord-builder clicks, on adding a chord (after the card was added, before the timeline is updated), on chord-card clicks, on every playback event and on Export, and a scale click highlights only the first instrument; the shipped page assigns everything before any handler can run and is unaffected.

- **Where:** `js/composer-tools.js:109-118`, `js/composer-tools.js:170-179`, `js/composer-tools.js:2100-2108`, `js/composer-tools.js:2264`, `js/composer-tools.js:2418-2434`, `js/composer-tools.js:2589-2616`, `js/composer-tools.js:2793-2797`, `js/composer-tools.js:617-628`, `js/composer-tools.js:636-641`, `index.html:199-202`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Replace the nullable global config with explicit dependency injection or an event bus with optional subscribers, so no widget reaches into another through a global.
- **In the rewrite (P3):** Widgets talk through typed bus signals with optional subscribers and are handed their dependencies explicitly, so there is no nullable shared configuration left to guard.

### UI-04: The chord-progression chart ignores the container it is given, so a second chart or a differently named container does not work.

The widget uses fixed element ids and hard-coded '.chord-progressions' selectors, so a second instance draws its SVGs into the first instance's container and rewrites the first chart's labels while its own container stays empty. A single instance in a container that is not classed 'chord-progressions' never shows chord names and reports no error; the shipped page has exactly one chart in the expected container.

- **Where:** `js/composer-tools.js:975-978`, `js/composer-tools.js:982-987`, `js/composer-tools.js:1004-1008`, `js/composer-tools.js:1028-1118`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Keep element references per instance and scope every query to the instance's root element instead of document-wide ids and class selectors.
- **In the rewrite (P5):** Each chart is a custom element with its own shadow root and no document-wide ids or selectors, so instances cannot reach into each other (the P5 exit check runs two instances on one page).

### UI-05: Keyboard octave numbers are one too high when the range starts on C, so the shipped keyboard shows C2 to B5 instead of C1 to B4.

The octave counter is incremented on every C including the very first key, so the requested 'C1-C5' keyboard is drawn and labelled as C2 to B5, while ranges starting on any other letter are numbered correctly. On the shipped page the keyboard still agrees with the fretboards, but bass notes E1 to B1 have no key to light up, and library users receive note names one octave off in the selection callback.

- **Where:** `js/composer-tools.js:1178-1198`, `js/composer-tools.js:1229-1235`, `index.html:164`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Compute each key from an absolute pitch number (start pitch plus offset) and derive name and octave from it, then decide deliberately which range the page should show.
- **In the rewrite (P3):** Test that the keyboard model derives every key name and octave from its MIDI number, so a range given as C1-C5 starts on C1 whatever letter it starts with; the range the app shows is then chosen on purpose.

### UI-06: The fretboard drawing is much taller than its container and swallows clicks on the accordion header below it.

The guitar SVG is 325px high inside a 180px container (bass 285px), and its transparent overflow lies on top of the 'Bass' accordion title, and of 'Options' once Bass is open. Clicking the middle 710px of the roughly 900px-wide header does nothing; only the label at the left edge and the +/- icon at the right edge toggle the panel.

- **Where:** `js/composer-tools.js:1446-1455`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Size the SVG to its content (fretboard plus slider) and grow the container to match instead of relying on overflow.
- **In the rewrite (P5):** Browser test that each instrument element's drawing is exactly as tall as its content and that a control placed directly below it receives clicks across its full width.

### UI-07: Guitar string shadows are never drawn.

The shadow style requires an ancestor classed 'fretboard-default', which the guitar container does not have, so guitar string shadows get no stroke. The bass works only because its container happens to share a class name with its fret rectangles. The effect is cosmetic.

- **Where:** `sass/style.scss:175-177`, `sass/style.scss:185-187`, `js/composer-tools.js:1590-1596`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Scope instrument styles under the instance's own root.
- **In the rewrite (P5):** Element styles live in the component's own shadow root, so string shadows cannot depend on a class of some ancestor.

### UI-08: The tuning dropdown and the actual tuning drift apart around the Custom option.

Cancelling the custom-tuning prompt leaves the dropdown on 'Custom tuning' while the fretboard keeps the previous preset, and once Custom is selected it cannot be chosen again until another preset is picked first. The next prompt is then pre-filled with that preset rather than with the custom tuning last used.

- **Where:** `index.html:242-252`, `index.html:268-278`, `js/composer-tools.js:1420-1423`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Drive the dropdown from the fretboard's tuning state (reset it on cancel or failure) and offer a separate 'edit custom tuning' action.
- **In the rewrite (P6):** Test in the demo app that the tuning control always shows the tuning the fretboard is using, including after a cancelled or rejected custom entry, and that the custom tuning can be edited again without first picking another preset.

### UI-09: After a tuning change made while a flat scale is shown, that fretboard labels flat scales with sharps.

Select F major and then change the guitar tuning: the rebuilt fretboard shows A# instead of Bb while the bass and the circle of fifths still show flats, and it keeps showing sharps for every later flat scale. It only recovers once a non-flat note set (a natural or sharp scale, or any chord highlight) has been displayed on it.

- **Where:** `js/composer-tools.js:1724-1749`, `js/composer-tools.js:1688-1693`, `js/composer-tools.js:1642`, `js/composer-tools.js:1619`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Make the sharp/flat spelling part of the render input and write marker labels from it on every build, instead of keeping a flag that mirrors the label text.
- **In the rewrite (P3):** Marker labels are computed from the tuning and the current spelling on every render instead of being rewritten in place under a flag; test that retuning while a flat key is shown keeps flat names and that later flat keys still show flats.

### UI-10: Selected notes are stored only as CSS classes on each instrument, so after a fretboard rebuild the instruments disagree about what is selected.

Select D2 on the keyboard and then switch the guitar to Drop D: the guitar's new open D2 is not marked although keyboard and bass show it selected. Clicking that D2 on the guitar to turn it off turns it on everywhere instead, so a second click is needed.

- **Where:** `js/composer-tools.js:1755-1813`, `js/composer-tools.js:1816-1844`, `js/composer-tools.js:605-612`, `js/composer-tools.js:1313-1327`, `js/composer-tools.js:1915-1929`, `js/composer-tools.js:1264-1274`, `js/composer-tools.js:1661-1671`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Hold the selected pitch set in one shared store that all instruments render from, and report clicks as toggle(pitch) against the store rather than against the clicked element's class.
- **In the rewrite (P3):** The picked pitches live in one pick set on the bus that every instrument renders from, also after a retune, and a click toggles a pitch in that set rather than a class on the clicked element.

### UI-11: Moving a fret-range slider handle with the arrow keys moves the handle but not the visible fret range.

After clicking a range-slider handle, pressing the arrow keys moves the handle but the emphasised fret range stays where it was, because the fretboard listens only to the slider's drag-end event. The hidden slider value is applied at the next tuning change, when the visible range suddenly jumps.

- **Where:** `js/composer-tools.js:1541-1558`, `js/composer-tools.js:1430-1433`, `js/composer-tools.js:1548`, `js/composer-tools.js:1652`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Subscribe to the slider's change event, or keep the range in state and render both the slider and the markers from it.
- **In the rewrite (P5):** The fret range is one property from which both the slider and the emphasised frets are rendered; test that moving a handle with the arrow keys changes the visible range.

### UI-12: Keyboard key width is miscalculated when the range starts and ends on different letters, so keys are clipped, leave a gap or get a negative width.

The white-key count is derived from a chromatic note index, which is only right when both ends of the range share a letter: 'A0-C8' sizes its keys for 47 white keys but draws 51 and 'E2-C6' sizes for 24 but draws 26, so the last keys fall beyond the SVG edge and are cut off, while other ranges leave unused space ('C2-G2') or get a negative key width ('B1-C2'). The shipped 'C1-C5' keyboard is unaffected.

- **Where:** `js/composer-tools.js:1143-1144`, `js/composer-tools.js:1160`, `js/composer-tools.js:576-580`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Count the white keys by iterating the actual pitch range and derive the key width from that count.
- **In the rewrite (P3):** Test that the keyboard model counts white keys by walking the actual pitch range, so the layouts for A0-C8, E2-C6, C2-G2 and B1-C2 fit the drawing exactly.

### UI-13: Keyboard ranges are parsed without validation: the end note is left out, sharp endpoints throw, and an invalid range returns an unusable object.

The key loop stops before the end note (the 'C1-C5' keyboard ends on B), a range end with an accidental throws a TypeError ('F#2-C4') or produces NaN note names ('Bb1-C5'), and a reversed, empty or oversized range ('C5-C1', 'C1-C1', 'C1-C10') returns an object with no drawing and no updateNotes or updateSingleNote methods. Registering such an object with the signalling glue would make the next note click throw.

- **Where:** `js/composer-tools.js:1138-1148`, `js/composer-tools.js:1178-1180`, `js/composer-tools.js:1188`, `js/composer-tools.js:576-580`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Parse the range into two validated absolute pitches, throw a descriptive error on bad input, and decide and document whether the end note is inclusive.
- **In the rewrite (P3):** Test that the range is parsed into two validated pitches (sharps and flats allowed), that a reversed, empty or oversized range raises a descriptive error, and that whether the end note is included is defined and documented.

### UI-14: The keyboard drops its last black key when the range ends right after one.

Black keys are held in a buffer and only drawn after the next white key, and the buffer is not flushed when the loop ends, so ranges such as 'C3-G3', 'C1-B1' or 'E1-E3' are drawn without their final black key. The shipped 'C1-C5' range is not affected.

- **Where:** `js/composer-tools.js:1186-1258`, `js/composer-tools.js:1206-1212`, `js/composer-tools.js:1237-1253`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Lay out keys from the absolute pitch list (white keys first, then black keys positioned by pitch), or at least flush the pending black key after the loop.
- **In the rewrite (P3):** Test that the key layout is computed from the list of pitches, so ranges that end right after a black key (C3-G3, C1-B1, E1-E3) include it.

### UI-15: A second keyboard on the page takes over the click handling of the first keyboard's keys.

The keyboard binds its click handler through a document-wide selector, so constructing a second keyboard rebinds every key on the page to the new instance, and clicks on the first keyboard then call the second one's selection callback. The effect is only visible when the two keyboards use different callbacks; the shipped page has a single keyboard.

- **Where:** `js/composer-tools.js:1261-1262`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Bind the handler on the instance's own SVG nodes or use one delegated listener on the instance root.
- **In the rewrite (P5):** Each keyboard element listens only inside its own shadow root, so a second instance cannot rebind the first one's keys.

### UI-16: Widgets that load an SVG have no ready signal: early calls throw or are wiped, and the progression chart ignores its initial root and scale.

Calling clearNotes or clickHandler on the circle-of-fifths widget before its SVG has arrived throws, and an updateChords call made before the progression SVG has loaded is wiped when the load handler blanks the labels. The root and scale passed to the progression-chart constructor are stored but never drawn, because the draw_now flag is set and never read.

- **Where:** `js/composer-tools.js:706-712`, `js/composer-tools.js:943-956`, `js/composer-tools.js:998`, `js/composer-tools.js:1019`, `js/composer-tools.js:1025-1061`, `js/composer-tools.js:854`, `js/composer-tools.js:863-870`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Keep root and scale in the instance and re-apply them when the view becomes ready, or inline the SVGs at build time so the asynchronous gap disappears.
- **In the rewrite (P5):** Nothing is loaded asynchronously and properties set before the first render are applied by it, so there is no not-ready window and an initial root and scale are always drawn.

### UI-17: Widgets read their size once from the container's computed CSS, so containers without fixed pixel sizes produce zero, negative or 100px-wide drawings.

A keyboard in a container with no CSS height gets keys of height 0, a fretboard there gets a fret height of -25, and a keyboard with width:100% inside a hidden parent is drawn 100px wide. The shipped page works only because every container has fixed pixel sizes, and there is no resize handling.

- **Where:** `js/composer-tools.js:1152-1153`, `js/composer-tools.js:1443-1447`, `js/composer-tools.js:715-716`, `js/composer-tools.js:990-991`, `js/composer-tools.js:1011-1012`, `js/composer-tools.js:1941-1942`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Draw in a fixed viewBox coordinate system that CSS can scale, and take explicit size options instead of reading computed style.
- **In the rewrite (P5):** Browser test that each element draws correctly in a container with no explicit size, with a percentage width and when first shown inside a hidden parent (draw in fixed viewBox units that CSS scales).

### UI-18: The chord-progression chart is updated from inside the per-instrument loop of the signalling glue.

One scale click updates or clears the progression chart once per registered instrument, which on the shipped page means three redundant redraws with no visible effect. On a page with no instruments registered the chart is never updated or cleared at all.

- **Where:** `js/composer-tools.js:618-629`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Update the progression chart once, outside the instrument loop and independently of whether any instruments are registered.
- **In the rewrite (P3):** The progression map subscribes to the key signal itself, independently of how many instruments are listening, so it is updated exactly once per change.

### UI-19: The chord builder looks up the clicked chord by its position in the chord table at click time and builds CSS selectors from chord names.

If a chord type is added to chord_structures after the builder exists (for example '7', which sorts first), clicking the box labelled 'maj' selects '7' instead. A chord name such as '7#9' makes set_note_chord throw a selector SyntaxError; nothing on the shipped page adds chord types at runtime.

- **Where:** `js/composer-tools.js:2077-2079`, `js/composer-tools.js:2010-2019`, `js/composer-tools.js:2119-2132`, `js/composer-tools.js:2047-2048`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Bind each button to its chord id as data and look elements up through a map rather than by index or generated selectors.
- **In the rewrite (P5):** Each chord-type button is rendered from the chord table with its own id bound in the template, with no position lookup at click time and no selectors built from names.

### UI-20: update_range accepts out-of-range fret indices and leaves the range slider with a NaN value that survives rebuilds.

Calling update_range([30, 40]) on the guitar fretboard, or passing a negative right index, sets the slider value to NaN and leaves the handle with an invalid position, and the NaN is carried into the new slider on every tuning change. Nothing on the shipped page calls update_range.

- **Where:** `js/composer-tools.js:1859-1867`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Clamp both indices to the valid position range after ordering them.
- **In the rewrite (P3):** Test that the fretboard model orders and clamps the position range to valid fret indices for any input and never produces NaN.

### UI-21: The D string of a guitar in standard tuning is drawn as a plain string, not a wound one.

The wound-string test is a strict 'less than 39' and D3 is exactly 39, so the D string is drawn plain in standard tuning but wound when tuned a half step down. The effect is cosmetic.

- **Where:** `js/composer-tools.js:1607-1611`, `js/composer-tools.js:15`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Use an inclusive threshold or a per-string rule for wound strings.
- **In the rewrite (P5):** Test that the fretboard model marks the D string of standard tuning as wound.

## Integration, audio and MIDI

Status on 2026-12-09, after phase P6: the eleven entries assigned to P6 are resolved, each with the test or the design its entry asks for: SEQ-06, SEQ-08, SEQ-14, SEQ-19, UI-08, INT-05, INT-07, INT-08, INT-09, INT-14 and INT-17. The tests are in `src/ui/elements/cf-sequencer.browser.test.ts`, `src/ui/geometry/timeline-geometry.test.ts` and `src/app/cf-app.browser.test.ts`. Five notes. For INT-09 the test does what a browser does when it restores a page (it sets the controls without an event, then shows the page again); a real trip back and forward through the history was not made. For INT-17 the ogg samples, the readable `d3.js`, `jquery-ui.min.js`, `webmidi.min.js` and the glyphicon fonts are deleted; the `.graphml` sources of the old charts and the `.idea` folder are left, and the libraries the old page loads stay until that page goes. For THY-03 the cards of the player now write chords as the key writes them, which closes the entry. For UI-05 the application's keyboard runs from C2 to B5, the keys the old page really drew. With these, every entry of the audit has been dealt with except THY-04, which waits for the owner's decision.

Status on 2026-12-09, after phase P4: the ten entries assigned to P4 are resolved, with the tests each entry asks for: INT-01, INT-02, INT-03, INT-04, INT-06, INT-10, INT-11, INT-12, INT-13 and INT-15. The tests are in `src/core/sequencer` (the look-ahead transport, and the player on it) and in `src/audio`. Four notes. For INT-01, overdue events are neither fired together nor skipped: after the page was held up the music carries on from where it was, late by the time lost, so no note is dropped and the rhythm stays as written. For INT-11, notes are tracked per port, not per source: a preview is only possible while stopped (decided on 2026-12-09), and a new preview, playback and Stop each drop the release that still waits, which gives both results the entry asks for. For INT-10, the MIDI time stamp allows for the browser's own processing delay but not for the sound card's, which the audio library does not report. INT-01 and INT-06 were also measured with real sound on `dev/audio-check.html`, and INT-02 was observed there; MIDI could not be tried with a device, because the browser used for the check refuses MIDI access, so INT-03, INT-10, INT-12 and INT-13 are proven against a stand-in for Web MIDI only.

| Id | Severity | Reach | Defect | Fixed in | How |
|---|---|---|---|---|---|
| INT-01 | medium | App | Chords are not scheduled at their transport time, so playback timing jitters and chords pile up after the page has been blocked. | P4 | Design and test |
| INT-02 | medium | App | MIDI access is requested on every page load and devices are listed only once, so 'Use MIDI output' does nothing unless a device was present at load. | P4 | Design and test |
| INT-03 | medium | App | MIDI notes can be left sounding on the device when the output is switched, MIDI is unticked during playback, or the page is closed. | P4 | Test |
| INT-04 | medium | Library use | The library reads the global sound and MIDI players without declaring them, so a host page that does not define both gets a ReferenceError. | P4 | By design |
| INT-05 | medium | Library use | The chord player cannot be created on a page that has not loaded the Mousetrap library. | P6 | By design |
| INT-06 | low | App | Stop does not silence the built-in synth; the current chord rings for the rest of its scheduled length. | P4 | Test |
| INT-07 | low | App | Holding the Space key toggles play and stop on every key repeat. | P6 | Test |
| INT-08 | low | App | Stylesheet typos: 'storke-width' is ignored in four rules, and the font fallback 'sans' is not a valid generic font family. | P6 | Test |
| INT-09 | low | App | Option checkboxes and tuning lists can show values the app is not using after the browser restores form state. | P6 | Test |
| INT-10 | low | App | External MIDI notes play about 100 ms ahead of the built-in synth. | P4 | Test |
| INT-11 | low | App | A MIDI chord preview schedules a note-off it cannot cancel, which cuts short any later note of the same pitch, including a chord the loop is still holding. | P4 | Test |
| INT-12 | low | App | A MIDI output that is unplugged is never noticed, and every later MIDI send throws an error. | P4 | Test |
| INT-13 | low | App | An empty MIDI message is sent before the first chord of every playback and on Stop with nothing held, which breaks MIDI playback in Firefox. | P4 | Test |
| INT-14 | low | Library use | Creating the chord player replaces any window.onkeydown handler the host page had installed. | P6 | By design |
| INT-15 | low | Library use | MIDI setup throws on a page that has a MIDI output but no output list element, leaving MIDI marked ready with no controls wired. | P4 | By design |
| INT-16 | low | Latent | About 25 variables are assigned without being declared, so they leak as globals (one replaces window.self) and the file cannot run as strict-mode or module code. | P0 | By design |
| INT-17 | low | Latent | About 9 MB of unused files and some dead code are tracked in the repository, and the readable d3.js is a different version from the minified one that is loaded. | P6 | By design |

### INT-01: Chords are not scheduled at their transport time, so playback timing jitters and chords pile up after the page has been blocked.

The transport callbacks discard the scheduled time, so in normal playback every chord starts 0-30 ms late with roughly 20 ms of jitter between onsets (the on-screen highlights lead the sound by about 100 ms), and after the main thread has been blocked (the Import, Export or Custom tuning prompt during playback, or any long task) all missed chords are attacked within a few milliseconds of each other. When that burst contains the same chord twice at one instant, one synth voice is not released and drones through Stop until the same pitches are played again or the page is reloaded.

- **Where:** `js/composer-tools.js:2555-2561`, `js/composer-tools.js:203-209`, `js/composer-tools.js:2571-2608`, `index.html:244`, `index.html:270`, `index.html:281`, `index.html:289`
- **Evidence:** Confirmed in corrected form by a second check; reproduced by running the code.
- **Fix direction:** Pass the callback's time to triggerAttackRelease, drop events whose time is already past, move highlighting to Tone.Draw, and replace the blocking prompt() dialogs with non-blocking ones.
- **In the rewrite (P4):** The note-sink interface takes each event's scheduled time and the Tone adapter passes it through, with highlights drawn on the audio clock; test with the fake transport that sinks receive the exact event time and that events overdue after a stall are skipped rather than fired together.

### INT-02: MIDI access is requested on every page load and devices are listed only once, so 'Use MIDI output' does nothing unless a device was present at load.

The page calls navigator.requestMIDIAccess() during startup for every visitor although MIDI is off by default, and it enumerates outputs exactly once with no handling of devices that appear later. If no output exists at that moment or access is denied, the checkbox and device list are never wired up, so ticking 'Use MIDI output' silently does nothing and a device plugged in afterwards never appears without a reload.

- **Where:** `index.html:292-295`, `js/composer-tools.js:2909-2953`, `js/composer-tools.js:2956-2986`, `js/composer-tools.js:2962`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Request MIDI access only when the user ticks the checkbox, bind the option handlers independently of enumeration, re-enumerate on statechange, and really clear the device list before refilling it (the current my_sel.html() call is a getter that clears nothing).
- **In the rewrite (P4):** MIDI access is requested only when the user turns MIDI on, with a timeout, and the adapter rebuilds its output list on every statechange; test that loading the page makes no MIDI request and that an output connected later appears and can be used.

### INT-03: MIDI notes can be left sounding on the device when the output is switched, MIDI is unticked during playback, or the page is closed.

Pending note-offs are kept in one buffer with no record of which port received the note-ons: choosing another output during playback sends them to the new port so the old device never gets them, unticking 'Use MIDI output' leaves the last chord sounding until Stop, and closing or reloading the tab mid-chord sends no note-off at all (this last case was established by reading the code).

- **Where:** `js/composer-tools.js:2988-3015`, `js/composer-tools.js:3018-3044`, `js/composer-tools.js:2972-2983`, `js/composer-tools.js:211-214`, `js/composer-tools.js:2510-2514`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Track sounding notes per output port and send their note-offs to that port on output change, MIDI toggle, Stop and pagehide.
- **In the rewrite (P4):** Test against a fake MIDI access that changing the output, turning MIDI off, Stop and pagehide each send note-offs for every sounding note to the port that received its note-on.

### INT-04: The library reads the global sound and MIDI players without declaring them, so a host page that does not define both gets a ReferenceError.

comptools_sound_player and comptools_midi_player are never declared in the library, and its '!== undefined' tests on them throw a ReferenceError when a host page has not created them: when adding or auditioning a chord, on every chord during playback (which also skips instrument highlighting) and when stopping. With only the sound player defined the chord sounds and then the error aborts the caller; the shipped page defines both before any interaction and is unaffected.

- **Where:** `js/composer-tools.js:185-215`, `js/composer-tools.js:2511-2513`, `index.html:150`, `index.html:294`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Pass the audio and MIDI outputs in through constructor options with no-op defaults instead of looking up bare globals.
- **In the rewrite (P4):** The player fans out to note sinks that are passed to it explicitly and the code is ES modules, so no bare page global is read; with no sink attached playback is simply silent.

### INT-05: The chord player cannot be created on a page that has not loaded the Mousetrap library.

The constructor calls Mousetrap.bind unconditionally before it assigns its own methods, so without Mousetrap it throws after the controls have been injected, and clicking Play then fails with 'self.togglePlay is not a function'. The shipped page loads Mousetrap and is unaffected.

- **Where:** `js/composer-tools.js:2485-2497`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Make the hotkey binding optional and owned by the host page, and define the instance methods before calling any external library.
- **In the rewrite (P6):** Mousetrap is removed and the library elements bind no global hotkeys; the demo app owns the Space shortcut.

### INT-06: Stop does not silence the built-in synth; the current chord rings for the rest of its scheduled length.

Stop only halts the Transport and flushes MIDI, so the chord already triggered keeps sounding until its pre-scheduled release; with four sustained whole-note chords at 60 BPM, a Stop after half a second leaves about 15.5 s of sound. MIDI output is cut immediately, so the synth and MIDI behave differently.

- **Where:** `js/composer-tools.js:2506-2517`, `js/composer-tools.js:203-209`, `js/composer-tools.js:2608`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Call releaseAll() on the PolySynth when stopping and trigger notes with the callback time so pending events can be cancelled.
- **In the rewrite (P4):** Test that stop() silences every sink (the core property 'nothing sounds after stop') and, in the browser check, that the Tone sink releases all voices at once.

### INT-07: Holding the Space key toggles play and stop on every key repeat.

The Space shortcut does not ignore auto-repeated keydown events, so holding Space instead of tapping it starts and stops the transport on each repeat, re-parsing and re-scheduling every time. Playback ends up in whichever state the last repeat happened to leave.

- **Where:** `js/composer-tools.js:2485-2487`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Ignore keydown events that have e.repeat set.
- **In the rewrite (P6):** Test in the demo app that a held Space key (keydown events with repeat set) toggles playback only once.

### INT-08: Stylesheet typos: 'storke-width' is ignored in four rules, and the font fallback 'sans' is not a valid generic font family.

Fretboard and nut rectangles are drawn with the default 1px stroke because the property is misspelled 'storke-width'. When the Google Fonts CDN is unreachable, the fallback name 'sans' is not a generic family keyword, so on Windows and macOS text falls back to the browser's default font rather than a sans-serif one (on Linux 'sans' does resolve to a sans-serif face).

- **Where:** `sass/style.scss:172`, `sass/style.scss:182`, `sass/style.scss:294`, `sass/style.scss:300`, `sass/style.scss:59`, `sass/style.scss:126`, `sass/style.scss:265`, `css/style.css:289`, `css/style.css:297`, `css/style.css:410`, `css/style.css:415`, `index.html:9`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Correct the property to stroke-width and the fallback to sans-serif, and either self-host the font or accept the fallback explicitly.
- **In the rewrite (P6):** The styles are rewritten inside the components; add a browser check that fretboard and nut outlines have the intended stroke width and that the font stack ends in the generic sans-serif family.

### INT-09: Option checkboxes and tuning lists can show values the app is not using after the browser restores form state.

Options reach the app's state only when a control fires a change event and are never read at startup, so when the browser restores form values into a fresh page (back/forward navigation in Chromium; a plain reload there resets them) 'Play sound' can appear unticked while sound is still on and a tuning list can show 'Drop D' while the fretboard is in standard tuning. Re-selecting the entry already shown fires no change, so the mismatch stays until a different entry is picked.

- **Where:** `index.html:102-110`, `index.html:242-252`, `index.html:268-278`, `js/composer-tools.js:112-113`, `js/composer-tools.js:2879-2886`, `js/composer-tools.js:2972-2983`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Initialise the controls from the state object (or the state from the controls) at startup and render the controls from state afterwards.
- **In the rewrite (P6):** Test that after a reload and after back/forward navigation every option control shows the value held in the app state, which is the only thing the controls are rendered from.

### INT-10: External MIDI notes play about 100 ms ahead of the built-in synth.

During playback MIDI note-ons are sent immediately and without a timestamp from the look-ahead callback, while the synth is scheduled 100 ms later, so with both 'Play sound' and 'Use MIDI output' enabled the external device leads the internal synth by the full 100 ms look-ahead plus audio output latency. It leads the nominal beat by 70-100 ms and carries the same 0-30 ms scheduling jitter.

- **Where:** `js/composer-tools.js:3018-3040`, `js/composer-tools.js:211-214`, `js/composer-tools.js:2557-2559`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Convert the callback's audio time to a performance.now()-based timestamp and pass it to output.send for both note-on and note-off.
- **In the rewrite (P4):** Test that the MIDI sink converts each event's scheduled time into a send timestamp for note-on and note-off, so MIDI and synth onsets coincide.

### INT-11: A MIDI chord preview schedules a note-off it cannot cancel, which cuts short any later note of the same pitch, including a chord the loop is still holding.

With MIDI enabled, a chord-card or Chord Builder click sends its own note-ons and a timestamped note-off for the end of the preview (500 ms for a newly added chord) on the same channel as loop playback, with no tracking: clicking a 2 s chord again after 0.5 s ends the second note 0.5 s early, and a preview during playback silences the same pitches the loop is still holding. Preview notes are not in the note buffer, so Stop cannot cancel them either (the early cut-off follows from MIDI note-off semantics; no device was attached).

- **Where:** `js/composer-tools.js:3046-3080`, `js/composer-tools.js:3018-3044`, `js/composer-tools.js:185-199`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Track sounding notes per source and output (reference counts or a separate preview channel), send a note-off before re-triggering a pitch, and use cancellable timers instead of timestamped sends.
- **In the rewrite (P4):** Test that sounding notes are tracked per source and port, so the note-off of a preview never ends a note the loop is still holding and a retriggered pitch gets its full length.

### INT-12: A MIDI output that is unplugged is never noticed, and every later MIDI send throws an error.

When the selected MIDI output goes away nothing detects it and the port lookup is used unchecked, so each MIDI send throws a TypeError: on every chord inside the playback loop (audio and card selection continue but instrument highlighting stops), at the end of Stop, and at the end of a selecting card click or builder '+' after their changes have completed. Choosing another output or unticking MIDI stops the playback errors, though Stop keeps throwing harmlessly; the unplug was simulated, not tested with a real device.

- **Where:** `js/composer-tools.js:3012-3013`, `js/composer-tools.js:3038-3039`, `js/composer-tools.js:3071-3076`, `js/composer-tools.js:2918-2951`, `js/composer-tools.js:2606-2617`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Subscribe to MIDIAccess.onstatechange, re-enumerate and clear the ready flag when the port is gone, and null-check the port and wrap send() so a MIDI failure cannot interrupt audio or highlighting.
- **In the rewrite (P4):** Test with a fake MIDI access that removing the selected output clears it from the adapter, that later sends do nothing instead of throwing, and that audio and highlighting carry on.

### INT-13: An empty MIDI message is sent before the first chord of every playback and on Stop with nothing held, which breaks MIDI playback in Firefox.

Flushing an empty note buffer calls output.send([]) before the first note-on of each playback and on Stop with nothing held (on Stop even when MIDI was never enabled); Chromium accepts this silently. Firefox's implementation throws a TypeError for an empty message (established from the browser source, not run in Firefox), so there the sequencer never sends any MIDI note, the instrument highlight during playback is skipped, and every chord and every Stop raises an exception.

- **Where:** `js/composer-tools.js:3006-3013`, `js/composer-tools.js:2990-2993`, `js/composer-tools.js:3030`
- **Evidence:** Confirmed in corrected form by a second check; reproduced by running the code.
- **Fix direction:** Return early from the note-off and flush routines when there is nothing to send.
- **In the rewrite (P4):** Test that the MIDI sink never calls send() with an empty message and does nothing on stop when MIDI is off or no note is sounding.

### INT-14: Creating the chord player replaces any window.onkeydown handler the host page had installed.

To stop Space from scrolling the page, the constructor assigns window.onkeydown directly, which silently discards a handler the host page had already set. The shipped page sets no such handler, so only other pages embedding the library are affected.

- **Where:** `js/composer-tools.js:2489-2494`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Register the listener with addEventListener scoped to the app and leave global hotkeys to the host page.
- **In the rewrite (P6):** Library elements add listeners to their own nodes and never assign window-level handler properties; page-wide shortcuts belong to the demo app.

### INT-15: MIDI setup throws on a page that has a MIDI output but no output list element, leaving MIDI marked ready with no controls wired.

On a host page without a select.option-midi-output element, populateOptionsForm calls .html() on an empty selection and throws inside the MIDI access promise after the player was already marked ready, so the 'Use MIDI output' checkbox handler is never attached. The shipped page has the element and is unaffected.

- **Where:** `js/composer-tools.js:2956-2962`, `js/composer-tools.js:2936-2938`
- **Evidence:** Reported once, not independently checked; reproduced by running the code.
- **Fix direction:** Separate device management from the UI, guard empty selections, and attach the checkbox handler independently of whether a device or the list element is present.
- **In the rewrite (P4):** The MIDI adapter has no access to the page and only exposes its output list and state; the app renders its controls from that, whether or not a device or a list element exists.

### INT-16: About 25 variables are assigned without being declared, so they leak as globals (one replaces window.self) and the file cannot run as strict-mode or module code.

Normal use leaks about twenty names (match, now_note, bl_buffer, curr_x_pos, fret_width and others) onto window, and after the first scale click window.self is the chord-progressions object instead of the window; nothing visibly fails today. As soon as the file runs in strict mode, as an ES module or inside a bundle it fails at load on 'comptoolsOptions = function' (line 2879) and 'comptoolsMIDIPlayer = function' (line 2893), and after that in every function that assigns an undeclared name.

- **Where:** `js/composer-tools.js:2879`, `js/composer-tools.js:2893`, `js/composer-tools.js:1089`, `js/composer-tools.js:799`, `js/composer-tools.js:280`, `js/composer-tools.js:474`, `js/composer-tools.js:571-578`, `js/composer-tools.js:1186-1238`, `js/composer-tools.js:1321`, `js/composer-tools.js:1534`, `js/composer-tools.js:1583-1630`, `js/composer-tools.js:1875-1876`, `index.html:142-294`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Declare every variable, export an explicit public API, and turn on strict mode or TypeScript checks early so the compiler lists any that remain.
- **In the rewrite (P0):** The new code is TypeScript in ES modules, where assigning to an undeclared name is a compile error; the legacy file is only run unmodified as a classic script inside the test sandbox.

### INT-17: About 9 MB of unused files and some dead code are tracked in the repository, and the readable d3.js is a different version from the minified one that is loaded.

Nothing references sounds/salamander (61 files, 8.7 MB), js/d3.js, js/jquery-ui.min.js, js/webmidi.min.js, the glyphicon fonts, the .graphml sources, favicon.ico or the tracked .idea/ folder, and mouse_IsDown, get_duration_in_ms and several CSS rules are likewise unused. The page loads d3.min.js 4.4.0 while the readable js/d3.js is 4.4.4, so the readable copy is not the source of the code that runs.

- **Where:** `sounds/salamander/`, `js/d3.js`, `js/d3.min.js:1`, `index.html:18`, `js/jquery-ui.min.js`, `js/webmidi.min.js`, `fonts/glyphicons-halflings-regular.*`, `svg/*.graphml`, `favicon.ico`, `.idea/`, `index.html:142`, `js/composer-tools.js:159-161`, `sass/style.scss:324-326`, `sass/style.scss:457-465`
- **Evidence:** Confirmed by a second, independent check; reproduced by running the code.
- **Fix direction:** Delete the unused assets and dead code, and manage real dependencies through package.json so their versions are explicit.
- **In the rewrite (P6):** Cut-over deletes the unused assets, and dependencies are pinned in package.json. Decided on 2026-12-09: the Salamander mp3 set is kept for a sampled-piano voice and the ogg duplicates are deleted; `js/composer-tools.js` stays served, so the vendored libraries it needs are deleted only if no outside page takes them from this site (open, see the plan, section 2).

## Checked and refuted

- **Reordering chords by drag and drop may never redraw the timeline.** The vendored UIkit 3.0.0-beta.12 sortable fires a jQuery 'change' event on the list after a drop, the handler at index.html:207 receives it, and a real mouse drag in a browser redrew the timeline in the new order. Worth knowing for the refactor: later UIkit releases renamed this event, so upgrading UIkit would silently break the redraw.

## Method and limits

- Four reviewers searched the code independently, one per area, and a second reviewer then tried to disprove each of their claims. A list of 26 candidate defects from a first read-through went through the same disproof step. That gave 118 checked claims (110 confirmed, 7 confirmed in corrected form, 1 refuted) and 39 further defects noticed along the way. Merging reports of the same defect left the entries above; every one of the 157 raw items is accounted for.
- Most reproductions ran the real `composer-tools.js` under Node with stand-ins for the DOM, the audio clock and Web MIDI. Some were driven through the real page in a browser. A stand-in can differ from a browser, so a reproduced entry is strong evidence, not proof of what every browser does.
- Timing figures (jitter, look-ahead) come from the vendored Tone.js 13.8.25 constants and a simulated clock, not from audio measurements.
- The sibling Sax Player's Friend app was read for design purposes but not audited.

Status on 2026-12-10, after phase P7: no entry of this audit was assigned to P7, and the sax app was not audited (see "How to read this"). Three things found while it was rebuilt are recorded here so that they are not lost. The first version of the sax app asks a MIDI device for program 66, which is the tenor saxophone in General MIDI; the new app asks for 65, the alto. Its on-screen keys toggle, so the same note cannot be entered twice in a row without a click in between; in the new app every click is a note. And one defect of the new code itself, from P6, came out when its test coverage was read: in the tuning menu, "Use" on a custom tuning whose field had not been touched since "Cancel" reported the tuning as unreadable; it now uses the tuning the field shows, and a test holds it.

Status on 2026-12-10, after the flute app: P7 itself had lost five things of the first sax app that live in its stylesheet and card template, which P7 did not read: the two colours of the hands in the fingering chart, the grey of a note without a fingering, the larger framed chart of the current note, the note on every card, and the "(alto sax)" before a card's note. The owner noticed the colours on the live site. All five are back, for the saxophone and for the flute, and the plan (end of section 3.8) lists them. What it comes to: a page's look is part of its behaviour, and its stylesheet is a source like its script.
