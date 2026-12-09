/**
 * Integration tests: the document side of the core working together.
 *
 * The unit tests of each module use small local fakes. Here the real chord and
 * note kinds go through the text format, the real recorder writes into the
 * real store, and a session drives the real player and recorder over the fake
 * transport.
 *
 * The last block, "defects found in review", pins the defects a review of the
 * first version found at the seams between the modules.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CHORD_QUALITY_IDS } from '../pitch/chords.ts';
import type { MidiNote } from '../pitch/types.ts';
import { anyDuration } from '../testing/arbitraries.ts';
import { createFakeTransport, type FakeTransport } from '../testing/fake-transport.ts';
import { createRecordingSink, type RecordingSink } from '../testing/recording-sink.ts';
import {
  CHORD_DURATION_LADDER,
  type Duration,
  duration,
  durationToSeconds,
  isOnLadder,
  NOTE_DURATION_LADDER,
} from '../time/duration.ts';
import {
  compareFractions,
  divideFractions,
  type Fraction,
  fraction,
  fractionToNumber,
} from '../time/fraction.ts';
import { activeSequence, sequenceLabel } from './commands.ts';
import { compile } from './compile.ts';
import {
  CHORD_OCTAVE_MAX,
  CHORD_OCTAVE_MIN,
  type ChordPayload,
  chordKind,
  chordSequencerConfig,
} from './kinds/chord.ts';
import { createNoteKind, type NotePayload, noteKind, noteSequencerConfig } from './kinds/note.ts';
import { createPlayer } from './player.ts';
import { createRecorder } from './recorder.ts';
import { createSession } from './session.ts';
import { createStore } from './store.ts';
import { formatPartsText, formatSequenceText, parsePartsText, parseSequenceText } from './text.ts';
import type {
  Player,
  Recorder,
  RecorderState,
  Sequence,
  SequencerState,
  Session,
  SessionState,
  Step,
  StepDraft,
  StepId,
  StepKind,
  Store,
} from './types.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('The test expected a value here');
  }
  return value;
}

/** What a step is apart from its id: the draft that would create it again. */
function draftOf<P>(step: Step<P>): StepDraft<P> {
  return { payload: step.payload, duration: step.duration, tie: step.tie, rest: step.rest };
}

function stepsOf<P>(store: Store<P>): readonly Step<P>[] {
  return activeSequence(store.getState()).steps;
}

function exportFrom<P>(store: Store<P>): string {
  return formatSequenceText(stepsOf(store), store.config.kind);
}

/** Imports text the way an app does: parse first, then replace the steps in one command. */
function importInto<P>(store: Store<P>, text: string): readonly StepId[] {
  const parsed = parseSequenceText(text, store.config.kind);
  expect(parsed.issues).toEqual([]);
  return store.dispatch({ type: 'replaceSteps', drafts: parsed.drafts }).createdStepIds;
}

const anyChordPayload: fc.Arbitrary<ChordPayload> = fc.record({
  root: fc.integer({ min: 0, max: 11 }),
  quality: fc.constantFrom(...CHORD_QUALITY_IDS),
  octave: fc.integer({ min: CHORD_OCTAVE_MIN, max: CHORD_OCTAVE_MAX }),
});

const anyNotePayload: fc.Arbitrary<NotePayload> = fc.record({
  pitch: fc.integer({ min: 0, max: 127 }),
});

function anyDraft<P>(anyPayload: fc.Arbitrary<P>): fc.Arbitrary<StepDraft<P>> {
  return fc.record({
    payload: anyPayload,
    duration: anyDuration,
    tie: fc.boolean(),
    rest: fc.boolean(),
  });
}

/** Text glued together from the pieces the format is made of, to reach its corners. */
const anyFormatSoup: fc.Arbitrary<string> = fc
  .array(
    fc.constantFrom(
      '{*',
      '*}',
      ';',
      '|',
      ' ',
      '\n',
      '\t',
      'C',
      'H',
      'bb',
      'C#4',
      'B#3',
      'maj',
      'min7b5',
      '1/4',
      '1/0',
      '0',
      '3',
      '-1',
      'sus',
      'rest',
      'SUS',
      '#',
      '♯',
      '♭',
      '{',
      '}',
      '*',
      '/',
    ),
    { maxLength: 40 },
  )
  .map((pieces) => pieces.join(''));

const anyText: fc.Arbitrary<string> = fc.oneof(
  anyFormatSoup,
  fc.string(),
  fc.string({ unit: 'grapheme' }),
);

// ---------------------------------------------------------------------------
// The real kinds through the text format
// ---------------------------------------------------------------------------

describe('chords through the text format', () => {
  const LEGACY_CHORD_EXPORT = '{*Scale: C major*} C maj 1/2 3; F maj 1/2 3 sus; G dom7 1/4 3';

  it('reads what the legacy chord sequencer exports', () => {
    const parsed = parseSequenceText(LEGACY_CHORD_EXPORT, chordKind);

    expect(parsed.issues).toEqual([]);
    expect(parsed.comments).toEqual(['Scale: C major']);
    expect(parsed.drafts).toEqual([
      {
        payload: { root: 0, quality: 'maj', octave: 3 },
        duration: duration(1, 2),
        tie: false,
        rest: false,
      },
      {
        payload: { root: 5, quality: 'maj', octave: 3 },
        duration: duration(1, 2),
        tie: true,
        rest: false,
      },
      {
        payload: { root: 7, quality: 'dom7', octave: 3 },
        duration: duration(1, 4),
        tie: false,
        rest: false,
      },
    ]);
  });

  it('writes the legacy export back character for character after a trip through the store', () => {
    const store = createStore(chordSequencerConfig());
    const parsed = parseSequenceText(LEGACY_CHORD_EXPORT, chordKind);
    const comment = must(parsed.comments[0]);

    store.dispatch({ type: 'replaceSteps', drafts: parsed.drafts });

    expect(formatSequenceText(stepsOf(store), chordKind, { comment })).toBe(LEGACY_CHORD_EXPORT);
  });

  it('reads the comment the legacy app writes when no scale is chosen', () => {
    const parsed = parseSequenceText('{*Scale: none none*} A# min7 1/4 3 sus', chordKind);

    expect(parsed.comments).toEqual(['Scale: none none']);
    expect(parsed.drafts).toEqual([
      {
        payload: { root: 10, quality: 'min7', octave: 3 },
        duration: duration(1, 4),
        tie: true,
        rest: false,
      },
    ]);
  });

  it('reads roots and qualities in any case, H as B, flats as their sharp, and writes sharps', () => {
    const store = createStore(chordSequencerConfig());

    importInto(store, 'h MAJ 1/2 3; bb Min7 4/8 2 SUS; Db dom7 1/4 5 Rest; c maj 1/2 3 rest sus');

    expect(exportFrom(store)).toBe(
      'B maj 1/2 3; A# min7 1/2 2 sus; C# dom7 1/4 5 rest; C maj 1/2 3 sus rest',
    );
  });

  it('gets every chord step back from its own export', () => {
    fc.assert(
      fc.property(fc.array(anyDraft(anyChordPayload), { maxLength: 12 }), (drafts) => {
        const store = createStore(chordSequencerConfig());
        store.dispatch({ type: 'replaceSteps', drafts });

        const parsed = parseSequenceText(exportFrom(store), chordKind);

        expect(parsed.issues).toEqual([]);
        expect(parsed.drafts).toEqual(stepsOf(store).map(draftOf));
      }),
    );
  });

  it.each([
    ['X maj 1/2 3', '"X"'],
    ['C4 maj 1/2 3', '"C4"'],
    ['C major 1/2 3', '"major"'],
    ['C maj half 3', '"half"'],
    ['C maj 1/0 3', '"1/0"'],
    ['C maj 0/4 3', '"0/4"'],
    ['C maj -1/4 3', '"-1/4"'],
    ['C maj 0.5 3', '"0.5"'],
    ['C maj 1/2 0', '"0"'],
    ['C maj 1/2 6', '"6"'],
    ['C maj 1/2 3.5', '"3.5"'],
    ['C maj 1/2 three', '"three"'],
    ['C maj 1/2 3 tie', '"tie"'],
    ['C maj 1/2 3 sus SUS', '"SUS"'],
    ['C maj 1/2 3 rest rest', '"rest"'],
    ['C maj 1/2 3 sus rest sus', '"sus"'],
    ['C maj 1/2 3 sus rest extra', '"extra"'],
    ['C maj 1/2 3 | F maj 1/2 3', '"|"'],
    ['C maj 1/2', '"C maj 1/2"'],
    ['C', '"C"'],
  ])('rejects %j with a message that names %s', (entry, named) => {
    const parsed = parseSequenceText(entry, chordKind);

    expect(parsed.drafts).toEqual([]);
    expect(parsed.issues).toHaveLength(1);
    expect(must(parsed.issues[0]).text).toBe(entry);
    expect(must(parsed.issues[0]).message).toContain(named);
  });

  it('keeps the good entries and numbers the bad ones over non-empty entries', () => {
    const parsed = parseSequenceText(
      'C maj 1/2 3; X maj 1/2 3; ; {*skip me; | *} G dom7 1/4 9;F maj 1/2 3 sus;',
      chordKind,
    );

    expect(parsed.drafts.map((draft) => chordKind.label(draft.payload))).toEqual([
      'C maj',
      'F maj',
    ]);
    expect(parsed.comments).toEqual(['skip me; |']);
    expect(parsed.issues.map((issue) => [issue.partIndex, issue.entryIndex, issue.text])).toEqual([
      [0, 1, 'X maj 1/2 3'],
      [0, 2, 'G dom7 1/4 9'],
    ]);
  });
});

describe('notes through the text format', () => {
  const LEGACY_NOTE_EXPORT = 'A#4 1/4   ; C5 1/8  sus  ; B4 1/4   rest';

  it('reads the irregular spacing the legacy saxophone sequencer exports', () => {
    const parsed = parseSequenceText(LEGACY_NOTE_EXPORT, noteKind);

    expect(parsed.issues).toEqual([]);
    expect(parsed.comments).toEqual([]);
    expect(parsed.drafts).toEqual([
      { payload: { pitch: 70 }, duration: duration(1, 4), tie: false, rest: false },
      { payload: { pitch: 72 }, duration: duration(1, 8), tie: true, rest: false },
      { payload: { pitch: 71 }, duration: duration(1, 4), tie: false, rest: true },
    ]);
  });

  it('writes the legacy export back with single spaces after a trip through the store', () => {
    const store = createStore(noteSequencerConfig());

    importInto(store, LEGACY_NOTE_EXPORT);

    expect(exportFrom(store)).toBe('A#4 1/4; C5 1/8 sus; B4 1/4 rest');
  });

  it('reads the lowest and the highest MIDI note and writes them back', () => {
    const store = createStore(noteSequencerConfig());

    importInto(store, 'C-1 1/4; G9 1/4 sus rest');

    expect(stepsOf(store).map((step) => step.payload.pitch)).toEqual([0, 127]);
    expect(exportFrom(store)).toBe('C-1 1/4; G9 1/4 sus rest');
  });

  it('gets every note step back from its own export', () => {
    fc.assert(
      fc.property(fc.array(anyDraft(anyNotePayload), { maxLength: 12 }), (drafts) => {
        const store = createStore(noteSequencerConfig());
        store.dispatch({ type: 'replaceSteps', drafts });

        const parsed = parseSequenceText(exportFrom(store), noteKind);

        expect(parsed.issues).toEqual([]);
        expect(parsed.drafts).toEqual(stepsOf(store).map(draftOf));
      }),
    );
  });

  it.each([
    ['X4 1/4', '"X4"'],
    ['C 1/4', '"C"'],
    ['G#9 1/4', '"G#9"'],
    ['Cb-1 1/4', '"Cb-1"'],
    ['C4 0/4', '"0/4"'],
    ['C4 1/0', '"1/0"'],
    ['C4 quarter', '"quarter"'],
    ['C4 1/4 tie', '"tie"'],
    ['C4 1/4 rest REST', '"REST"'],
    ['C4 1/4 sus rest sus', '"sus"'],
    ['C4 1/4 | D4 1/4', '"|"'],
    ['C4', '"C4"'],
  ])('rejects %j with a message that names %s', (entry, named) => {
    const parsed = parseSequenceText(entry, noteKind);

    expect(parsed.drafts).toEqual([]);
    expect(parsed.issues).toHaveLength(1);
    expect(must(parsed.issues[0]).text).toBe(entry);
    expect(must(parsed.issues[0]).message).toContain(named);
  });
});

describe('any text at all, read with the real kinds', () => {
  function expectUsableResult<P>(text: string, kind: StepKind<P>): void {
    const parts = parsePartsText(text, kind);
    const single = parseSequenceText(text, kind);

    expect(parts.length).toBeGreaterThanOrEqual(1);
    for (const [partIndex, part] of [...parts.entries(), [0, single] as const]) {
      for (const issue of part.issues) {
        expect(issue.partIndex).toBe(partIndex);
        expect(issue.entryIndex).toBeLessThan(part.drafts.length + part.issues.length);
        expect(issue.text).not.toBe('');
        expect(issue.message).not.toBe('');
      }
    }
  }

  it('never throws and always explains what it left out', () => {
    fc.assert(
      fc.property(anyText, (text) => {
        expectUsableResult(text, chordKind);
        expectUsableResult(text, noteKind);
      }),
      { numRuns: 500 },
    );
  });

  it('yields only drafts the store accepts, and their export reads back the same', () => {
    fc.assert(
      fc.property(anyFormatSoup, (text) => {
        const store = createStore(noteSequencerConfig());
        const { drafts } = parseSequenceText(text, noteKind);

        const outcome = store.dispatch({ type: 'replaceSteps', drafts });

        expect(outcome.error).toBeNull();
        expect(parseSequenceText(exportFrom(store), noteKind).drafts).toEqual(drafts);
      }),
      { numRuns: 300 },
    );
  });
});

describe('parts through the text format with the note kind', () => {
  it('reads the parts export of the legacy saxophone sequencer, a comment in every part', () => {
    const parts = parsePartsText(
      '{*Scale: C major*} A#4 1/4   ; C5 1/8  sus | {*Scale: C major*} B4 1/4   rest |  | D5 1',
      noteKind,
    );

    expect(parts.map((part) => part.comments)).toEqual([
      ['Scale: C major'],
      ['Scale: C major'],
      [],
      [],
    ]);
    expect(parts.map((part) => part.issues)).toEqual([[], [], [], []]);
    expect(parts.map((part) => part.drafts.map((draft) => noteKind.label(draft.payload)))).toEqual([
      ['A#4', 'C5'],
      ['B4'],
      [],
      ['D5'],
    ]);
  });

  it('files a bad entry under its own part and keeps the rest of every part', () => {
    const parts = parsePartsText(
      'C4 1/4; X4 1/4 | {* a | b *} D4 1/4; E4 1/4 sus sus; F4 1/4',
      noteKind,
    );

    expect(parts.map((part) => part.drafts.length)).toEqual([1, 2]);
    expect(
      parts.flatMap((part) => part.issues).map((issue) => [issue.partIndex, issue.entryIndex]),
    ).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it('brings every part of a document back, empty parts included', () => {
    const anyParts = fc.array(fc.array(anyDraft(anyNotePayload), { maxLength: 5 }), {
      minLength: 1,
      maxLength: 5,
    });

    fc.assert(
      fc.property(anyParts, (partDrafts) => {
        const [firstPart, ...otherParts] = partDrafts;
        const store = createStore(noteSequencerConfig());
        store.dispatch({ type: 'replaceSteps', drafts: must(firstPart) });
        for (const drafts of otherParts) {
          store.dispatch({ type: 'addSequence', drafts });
        }
        const { sequences } = store.getState();

        const text = formatPartsText(sequences, noteKind, { comment: 'Scale: C major' });
        const parts = parsePartsText(text, noteKind);

        expect(parts.map((part) => part.drafts)).toEqual(partDrafts);
        expect(parts.flatMap((part) => part.issues)).toEqual([]);
        expect(parts.flatMap((part) => part.comments)).toEqual(['Scale: C major']);
      }),
    );
  });

  it('imports a text of several parts as one change that replaces the whole document', () => {
    const store = createStore(noteSequencerConfig());
    importInto(store, 'C4 1/4; D4 1/4');
    store.dispatch({ type: 'addSequence', name: 'old second part' });
    const changes: SequencerState<NotePayload>[] = [];
    store.subscribe((state) => changes.push(state));
    const text = 'A#4 1/4; C5 1/8 sus | B4 1/4 rest | ';

    const outcome = store.dispatch({
      type: 'replaceSequences',
      sequences: parsePartsText(text, noteKind).map((part) => ({ drafts: part.drafts })),
    });

    const { sequences, activeSequenceId, selectedStepId } = store.getState();
    expect(changes).toHaveLength(1);
    expect(formatPartsText(sequences, noteKind)).toBe(text);
    expect(sequences.map(sequenceLabel)).toEqual(['1', '2', '3']);
    expect(activeSequenceId).toBe(sequences[0]?.id);
    expect(selectedStepId).toBeNull();
    expect(outcome.createdStepIds).toEqual(
      sequences.flatMap((sequence) => sequence.steps.map((step) => step.id)),
    );
  });

  it('brings every document back through one import command, whatever its parts hold', () => {
    const anyParts = fc.array(fc.array(anyDraft(anyNotePayload), { maxLength: 5 }), {
      minLength: 1,
      maxLength: 5,
    });

    fc.assert(
      fc.property(anyParts, anyParts, (partsBefore, partDrafts) => {
        const store = createStore(noteSequencerConfig());
        store.dispatch({
          type: 'replaceSequences',
          sequences: partsBefore.map((drafts) => ({ drafts })),
        });

        const imported = store.dispatch({
          type: 'replaceSequences',
          sequences: partDrafts.map((drafts) => ({ drafts })),
        });

        expect(imported.error).toBeNull();
        expect(store.getState().sequences.map((sequence) => sequence.steps.map(draftOf))).toEqual(
          partDrafts,
        );
        const ids = store
          .getState()
          .sequences.flatMap((sequence) => [sequence.id, ...sequence.steps.map((step) => step.id)]);
        expect(new Set(ids.map((id) => id.slice(1))).size).toBe(ids.length);
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// The store and the kinds agree on what a payload may be
// ---------------------------------------------------------------------------

describe('payloads the kind does not call valid', () => {
  it('a chord outside octaves 1 to 5 is turned down by the store, as its text is by the import', () => {
    const store = createStore(chordSequencerConfig());
    const [stepId] = importInto(store, 'C maj 1/2 5');
    const tooHigh: ChordPayload = { root: 0, quality: 'maj', octave: CHORD_OCTAVE_MAX + 1 };

    const outcome = store.dispatch({ type: 'setPayload', stepId: must(stepId), payload: tooHigh });

    expect(outcome.error).toEqual(expect.any(String));
    expect(exportFrom(store)).toBe('C maj 1/2 5');
    expect(parseSequenceText('C maj 1/2 6', chordKind).issues).toHaveLength(1);
  });

  it('a chord whose root is no pitch class never reaches the label or the export', () => {
    const store = createStore(chordSequencerConfig());
    const noRoot: ChordPayload = { root: 12, quality: 'maj', octave: 3 };

    const outcome = store.dispatch({ type: 'appendStep', draft: { payload: noRoot } });

    expect(outcome.error).toEqual(expect.any(String));
    expect(stepsOf(store)).toEqual([]);
  });

  it('whatever the store accepts can be written and read back: chords', () => {
    const anyPayload: fc.Arbitrary<ChordPayload> = fc.record({
      root: fc.integer({ min: -2, max: 13 }),
      quality: fc.constantFrom(...CHORD_QUALITY_IDS),
      octave: fc.integer({ min: CHORD_OCTAVE_MIN - 2, max: CHORD_OCTAVE_MAX + 2 }),
    });

    fc.assert(
      fc.property(fc.array(anyDraft(anyPayload), { maxLength: 8 }), (drafts) => {
        const store = createStore(chordSequencerConfig());
        for (const draft of drafts) {
          store.dispatch({ type: 'appendStep', draft });
        }

        const readBack = parseSequenceText(exportFrom(store), chordKind);

        expect(readBack.issues).toEqual([]);
        expect(readBack.drafts).toEqual(stepsOf(store).map(draftOf));
      }),
    );
  });

  it('a note kind made for an instrument keeps notes outside its range out of the store, the text and a take', () => {
    const altoKind = createNoteKind({ lowest: 58, highest: 90 });
    const store = createStore(noteSequencerConfig(altoKind));
    const recorder = createRecorder({ store, grid: SIXTEENTH });

    const tooLow = store.dispatch({ type: 'appendStep', draft: { payload: { pitch: 57 } } });
    const parsed = parseSequenceText('A3 1/4; A#3 1/4', altoKind);
    recorder.start();
    recorder.noteOn(57, 0);
    recorder.noteOn(58, 0);
    recorder.stop(250);

    expect(tooLow.error).toEqual(expect.any(String));
    expect(parsed.issues.map((issue) => issue.text)).toEqual(['A3 1/4']);
    expect(exportFrom(store)).toBe('A#3 1/8');
  });
});

// ---------------------------------------------------------------------------
// The store with the real kinds: what a text import can put into it
// ---------------------------------------------------------------------------

describe('the store behind an import', () => {
  it('rejects a whole import when one length is unusable, without telling anyone', () => {
    const store = createStore(noteSequencerConfig());
    importInto(store, 'C4 1/4; D4 1/4');
    const before = store.getState();
    let notifications = 0;
    store.subscribe(() => {
      notifications += 1;
    });
    const unusableLengths: readonly Fraction[] = [
      { num: Number.NaN, den: 4 },
      { num: 1, den: 0 },
      { num: Number.POSITIVE_INFINITY, den: 1 },
      { num: 1.5, den: 2 },
      { num: -1, den: 4 },
      { num: 1, den: -4 },
      { num: 0, den: 4 },
      { num: 2 ** 53, den: 1 },
    ];

    for (const unusable of unusableLengths) {
      const drafts: StepDraft<NotePayload>[] = [
        { payload: { pitch: 60 } },
        { payload: { pitch: 62 }, duration: unusable },
      ];
      const stepId = must(stepsOf(store)[0]).id;

      expect(store.dispatch({ type: 'replaceSteps', drafts }).error).toEqual(expect.any(String));
      expect(store.dispatch({ type: 'addSequence', drafts }).error).toEqual(expect.any(String));
      expect(store.dispatch({ type: 'setDuration', stepId, duration: unusable }).error).toEqual(
        expect.any(String),
      );
      expect(
        store.dispatch({
          type: 'batch',
          commands: [
            { type: 'appendStep', draft: { payload: { pitch: 64 } } },
            {
              type: 'batch',
              commands: [{ type: 'insertStep', draft: must(drafts[1]), afterStepId: null }],
            },
          ],
        }).error,
      ).toEqual(expect.any(String));
    }

    expect(store.getState()).toBe(before);
    expect(notifications).toBe(0);
  });

  it('keeps every id unique when imported parts are duplicated and removed', () => {
    const store = createStore(chordSequencerConfig());
    importInto(store, 'C maj 1/2 3; F maj 1/2 3 sus');
    store.dispatch({ type: 'selectStep', stepId: must(stepsOf(store)[1]).id });

    store.dispatch({ type: 'duplicateSequence' });
    store.dispatch({
      type: 'duplicateSequence',
      sequenceId: must(store.getState().sequences[0]).id,
    });
    store.dispatch({ type: 'removeSequence', sequenceId: must(store.getState().sequences[1]).id });
    store.dispatch({ type: 'duplicateSequence' });

    const { sequences, activeSequenceId, selectedStepId } = store.getState();
    const ids = sequences.flatMap((sequence) => [
      sequence.id,
      ...sequence.steps.map((step) => step.id),
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(sequences.map((sequence) => formatSequenceText(sequence.steps, chordKind))).toEqual(
      Array.from({ length: 3 }, () => 'C maj 1/2 3; F maj 1/2 3 sus'),
    );
    expect(activeSequenceId).toBe(must(sequences.at(-1)).id);
    expect(selectedStepId).toBeNull();
  });

  it('never leaves the selection in a part that is no longer the active one', () => {
    const store = createStore(noteSequencerConfig());
    const [firstId] = importInto(store, 'C4 1/4; D4 1/4');
    const firstPartId = store.getState().activeSequenceId;
    const selectFirst = (): void => {
      store.dispatch({ type: 'selectSequence', sequenceId: firstPartId });
      store.dispatch({ type: 'selectStep', stepId: must(firstId) });
      expect(store.getState().selectedStepId).toBe(firstId);
    };

    selectFirst();
    store.dispatch({ type: 'addSequence' });
    expect(store.getState().selectedStepId).toBeNull();

    selectFirst();
    store.dispatch({ type: 'duplicateSequence' });
    expect(store.getState().selectedStepId).toBeNull();

    selectFirst();
    store.dispatch({ type: 'selectSequence', sequenceId: must(store.getState().sequences[1]).id });
    expect(store.getState().selectedStepId).toBeNull();
    expect(store.dispatch({ type: 'selectStep', stepId: must(firstId) }).error).toEqual(
      expect.any(String),
    );

    selectFirst();
    store.dispatch({ type: 'removeSequence' });
    expect(store.getState().selectedStepId).toBeNull();
    expect(store.getState().sequences.map((sequence) => sequence.id)).not.toContain(firstPartId);
  });
});

// ---------------------------------------------------------------------------
// The recorder writing into the real store
// ---------------------------------------------------------------------------

/** At 120 bpm a whole note lasts 2000 ms, so a sixteenth-note slot is 125 ms. */
const SIXTEENTH = duration(1, 16);

interface StateChange {
  readonly state: SequencerState<NotePayload>;
  readonly previous: SequencerState<NotePayload>;
}

function listenTo(store: Store<NotePayload>): StateChange[] {
  const changes: StateChange[] = [];
  store.subscribe((state, previous) => changes.push({ state, previous }));
  return changes;
}

/** What the compiled sequence sounds: a pitch (null for a rest) held for a number of grid slots. */
interface Run {
  readonly pitch: MidiNote | null;
  readonly slots: number;
}

function runsOf(sequence: Sequence<NotePayload>, grid: Duration): Run[] {
  return compile(sequence, noteKind).events.map((event) => ({
    pitch: event.rest ? null : must(event.pitches[0]),
    slots: fractionToNumber(divideFractions(event.length, grid)),
  }));
}

describe('a take recorded into the real store', () => {
  function playTake(recorder: Recorder<NotePayload>): void {
    recorder.start();
    recorder.noteOn(60, 1000);
    recorder.noteOff(60, 1375); // three slots: an eighth and a tied sixteenth
    recorder.noteOn(62, 1750); // slot 6, after three slots of silence
    recorder.noteOn(64, 2000); // slot 8: cuts the D after two slots
    recorder.stop(2500); // the E is still held: four slots
  }

  it('becomes steps with ties where a length needs two rungs and rests where nothing sounded', () => {
    const store = createStore(noteSequencerConfig());

    playTake(createRecorder({ store, grid: SIXTEENTH }));

    expect(exportFrom(store)).toBe(
      'C4 1/8; C4 1/16 sus; B4 1/8 rest; B4 1/16 sus rest; D4 1/8; E4 1/4',
    );
  });

  it('compiles to one event per played note and per silence: every tie takes effect', () => {
    const store = createStore(noteSequencerConfig());

    playTake(createRecorder({ store, grid: SIXTEENTH }));

    const timeline = compile(activeSequence(store.getState()), noteKind);
    expect(runsOf(activeSequence(store.getState()), SIXTEENTH)).toEqual([
      { pitch: 60, slots: 3 },
      { pitch: null, slots: 3 },
      { pitch: 62, slots: 2 },
      { pitch: 64, slots: 4 },
    ]);
    expect(timeline.spans.filter((span) => span.tieIgnored)).toEqual([]);
    expect(timeline.total).toEqual(fraction(3, 4));
  });

  it('arrives as one change, so one step back undoes the whole take', () => {
    const store = createStore(noteSequencerConfig());
    importInto(store, 'G4 1/4; A4 1/4 sus');
    store.dispatch({ type: 'addSequence', drafts: [{ payload: { pitch: 50 } }] });
    store.dispatch({ type: 'selectSequence', sequenceId: must(store.getState().sequences[0]).id });
    const before = store.getState();
    const changes = listenTo(store);

    playTake(createRecorder({ store, grid: SIXTEENTH }));

    expect(changes).toHaveLength(1);
    expect(must(changes[0]).previous).toBe(before);
    expect(must(changes[0]).state).toBe(store.getState());
    // What was there before is untouched and shared: the same step objects, the same other part.
    expect(stepsOf(store).slice(0, 2)).toEqual(activeSequence(before).steps);
    expect(stepsOf(store)[0]).toBe(activeSequence(before).steps[0]);
    expect(stepsOf(store)[1]).toBe(activeSequence(before).steps[1]);
    expect(store.getState().sequences[1]).toBe(before.sequences[1]);
    expect(formatSequenceText(activeSequence(before).steps, noteKind)).toBe('G4 1/4; A4 1/4 sus');
  });

  it('does not tie its first note onto the same pitch already at the end of the sequence', () => {
    const store = createStore(noteSequencerConfig());
    importInto(store, 'C4 1/4');
    const recorder = createRecorder({ store, grid: SIXTEENTH });

    recorder.start();
    recorder.noteOn(60, 0);
    recorder.stop(250);

    expect(exportFrom(store)).toBe('C4 1/4; C4 1/8');
    expect(compile(activeSequence(store.getState()), noteKind).events).toHaveLength(2);
  });

  it('keeps a note that is still held when the take stops, up to the stop time', () => {
    const store = createStore(noteSequencerConfig());
    const recorder = createRecorder({ store, grid: SIXTEENTH });

    recorder.start();
    recorder.noteOn(60, 0);
    recorder.noteOff(60, 125);
    recorder.noteOn(67, 500);
    recorder.stop(1500);

    expect(exportFrom(store)).toBe('C4 1/16; B4 1/8 rest; B4 1/16 sus rest; G4 1/2');
  });

  it('keeps both notes when a held key is struck again', () => {
    const store = createStore(noteSequencerConfig());
    const recorder = createRecorder({ store, grid: SIXTEENTH });

    recorder.start();
    recorder.noteOn(60, 0);
    recorder.noteOn(60, 500);
    recorder.noteOff(60, 750);
    recorder.stop(2000);

    expect(exportFrom(store)).toBe('C4 1/4; C4 1/8');
  });

  it('measures the take with the tempo the store has when it stops', () => {
    const store = createStore(noteSequencerConfig());
    const recorder = createRecorder({ store, grid: SIXTEENTH });

    recorder.start();
    recorder.noteOn(60, 0);
    recorder.noteOff(60, 500);
    store.dispatch({ type: 'setTempo', bpm: 60 });
    recorder.stop(500);

    // At 60 bpm a sixteenth lasts 250 ms, so half a second is an eighth.
    expect(exportFrom(store)).toBe('C4 1/8');
  });

  it('cannot start on a chord store, whose kind has no single pitch to build from', () => {
    const store = createStore(chordSequencerConfig());
    const recorder = createRecorder({ store, grid: SIXTEENTH });

    expect(recorder.start()).toBe(false);
    expect(recorder.getState()).toEqual({ status: 'idle' });
  });

  it('is announced after the notification it was stopped in, never inside it', () => {
    const store = createStore(noteSequencerConfig());
    const recorder = createRecorder({ store, grid: SIXTEENTH });
    const heard: string[] = [];
    let depth = 0;
    store.subscribe((state, previous) => {
      depth += 1;
      expect(depth).toBe(1);
      // A tempo change during a take ends it, the way an app might decide to.
      if (state.tempoBpm !== previous.tempoBpm) {
        recorder.stop(1000);
        // Applied at once: at 60 bpm one second is a quarter note.
        expect(exportFrom(store)).toBe('C4 1/4');
      }
      depth -= 1;
    });
    store.subscribe((state, previous) => {
      heard.push(`${previous.tempoBpm}/${activeSequence(previous).steps.length}`);
      heard.push(`${state.tempoBpm}/${activeSequence(state).steps.length}`);
    });
    recorder.start();
    recorder.noteOn(60, 0);

    store.dispatch({ type: 'setTempo', bpm: 60 });

    expect(heard).toEqual(['120/0', '60/0', '60/0', '60/1']);
  });
});

describe('any take recorded into the real store', () => {
  interface PlayedNote {
    readonly pitch: MidiNote;
    readonly onMs: number;
    /** Null when the key is still down when the take stops. */
    readonly offMs: number | null;
  }

  interface Take {
    readonly notes: readonly PlayedNote[];
    readonly stopMs: number;
    readonly tempoBpm: number;
    readonly grid: Duration;
  }

  const anyPlayedNote: fc.Arbitrary<PlayedNote> = fc
    .record({
      pitch: fc.integer({ min: 0, max: 127 }),
      onMs: fc.integer({ min: 0, max: 6000 }),
      heldMs: fc.integer({ min: 0, max: 2500 }),
      released: fc.boolean(),
    })
    .map(({ pitch, onMs, heldMs, released }) => ({
      pitch,
      onMs,
      offMs: released ? onMs + heldMs : null,
    }));

  /** Every pitch at most once, so that no press ends an earlier note of the same key. */
  const anyTake: fc.Arbitrary<Take> = fc.record({
    notes: fc.uniqueArray(anyPlayedNote, { selector: (note) => note.pitch, maxLength: 8 }),
    stopMs: fc.integer({ min: 0, max: 9000 }),
    tempoBpm: fc.constantFrom(60, 97.5, 120, 200),
    grid: fc.constantFrom(
      duration(1, 32),
      duration(1, 24),
      SIXTEENTH,
      duration(1, 12),
      duration(1, 8),
    ),
  });

  /** The quantiser as the specification words it, counted in grid slots. */
  function expectedRuns(take: Take): Run[] {
    const gridMs = durationToSeconds(take.grid, take.tempoBpm) * 1000;
    const byOnset = take.notes.toSorted((a, b) => a.onMs - b.onMs);
    const first = byOnset[0];
    if (first === undefined) {
      return [];
    }
    const slotAt = (timeMs: number): number => Math.round((timeMs - first.onMs) / gridMs);
    const onsetSlots: number[] = [];
    for (const note of byOnset) {
      const previous = onsetSlots.at(-1);
      onsetSlots.push(
        previous === undefined ? slotAt(note.onMs) : Math.max(slotAt(note.onMs), previous + 1),
      );
    }
    return byOnset.flatMap((note, index) => {
      const onsetSlot = must(onsetSlots[index]);
      const nextOnsetSlot = onsetSlots[index + 1];
      const heldSlots = Math.max(1, slotAt(note.offMs ?? take.stopMs) - onsetSlot);
      const slotsUntilNext = nextOnsetSlot === undefined ? heldSlots : nextOnsetSlot - onsetSlot;
      const soundingSlots = Math.min(heldSlots, slotsUntilNext);
      const silentSlots = slotsUntilNext - soundingSlots;
      return [
        { pitch: note.pitch, slots: soundingSlots },
        ...(silentSlots > 0 ? [{ pitch: null, slots: silentSlots }] : []),
      ];
    });
  }

  function record(recorder: Recorder<NotePayload>, take: Take): void {
    recorder.start();
    for (const note of take.notes) {
      recorder.noteOn(note.pitch, note.onMs);
    }
    for (const note of take.notes) {
      if (note.offMs !== null) {
        recorder.noteOff(note.pitch, note.offMs);
      }
    }
    recorder.stop(take.stopMs);
  }

  it('sounds exactly what the specification says, in ladder lengths, as one change', () => {
    fc.assert(
      fc.property(anyTake, (take) => {
        const store = createStore(noteSequencerConfig());
        store.dispatch({ type: 'setTempo', bpm: take.tempoBpm });
        const changes = listenTo(store);

        record(createRecorder({ store, grid: take.grid }), take);

        expect(runsOf(activeSequence(store.getState()), take.grid)).toEqual(expectedRuns(take));
        expect(changes).toHaveLength(take.notes.length === 0 ? 0 : 1);
        for (const step of stepsOf(store)) {
          expect(isOnLadder(NOTE_DURATION_LADDER, step.duration)).toBe(true);
          expect(divideFractions(step.duration, take.grid).den).toBe(1);
        }
      }),
      { numRuns: 300 },
    );
  });
});

// ---------------------------------------------------------------------------
// A session over the real player and the real recorder
// ---------------------------------------------------------------------------

interface Rig {
  readonly store: Store<NotePayload>;
  readonly transport: FakeTransport;
  readonly sink: RecordingSink;
  readonly player: Player;
  readonly recorder: Recorder<NotePayload>;
  readonly session: Session;
  /** Every state the session announced, oldest first. */
  readonly heard: SessionState[];
}

function createRig(text = ''): Rig {
  const store = createStore(noteSequencerConfig());
  if (text !== '') {
    importInto(store, text);
  }
  const transport = createFakeTransport();
  const sink = createRecordingSink();
  const player = createPlayer({ store, transport, sinks: [sink] });
  const recorder = createRecorder({ store, grid: SIXTEENTH });
  const session = createSession(player, recorder);
  const heard: SessionState[] = [];
  session.subscribe((state) => heard.push(state));
  return { store, transport, sink, player, recorder, session, heard };
}

describe('a transposing instrument, recorded and played back', () => {
  it('writes what is played nine semitones up and sounds it nine semitones down again', () => {
    const altoSaxophone = -9;
    const store = createStore(noteSequencerConfig());
    const transport = createFakeTransport();
    const sink = createRecordingSink();
    const player = createPlayer({
      store,
      transport,
      sinks: [sink],
      transposeSemitones: altoSaxophone,
    });
    const recorder = createRecorder({
      store,
      grid: SIXTEENTH,
      transposeSemitones: altoSaxophone,
    });

    recorder.start();
    recorder.noteOn(60, 0);
    recorder.noteOff(60, 500);
    const recorded = recorder.stop(500);
    player.play();
    transport.advance(0.125);

    expect(exportFrom(store)).toBe('A4 1/4');
    expect(recorded).toEqual(stepsOf(store).map((step) => step.id));
    expect(sink.sounding()).toEqual([60]);
  });
});

describe('a session over the real player and recorder', () => {
  it('plays the sequence, follows the playhead and refuses to record meanwhile', () => {
    const rig = createRig('C4 1/4; D4 1/4; E4 1/2');
    const [first, second] = stepsOf(rig.store).map((step) => step.id);

    expect(rig.session.play()).toBe(true);
    rig.transport.advance(0.1);
    expect(rig.session.getState()).toEqual({ status: 'playing', playheadStepId: first });
    expect(rig.sink.sounding()).toEqual([60]);

    expect(rig.session.record()).toBe(false);
    expect(rig.recorder.getState()).toEqual({ status: 'idle' });

    rig.transport.advance(0.2);
    expect(rig.session.getState()).toEqual({ status: 'playing', playheadStepId: second });
    expect(rig.sink.sounding()).toEqual([62]);

    rig.session.stop();
    expect(rig.session.getState()).toEqual({ status: 'stopped' });
    expect(rig.sink.sounding()).toEqual([]);
    expect(rig.transport.running).toBe(false);
    expect(rig.heard.map((state) => state.status)).toEqual([
      'playing',
      'playing',
      'playing',
      'stopped',
    ]);
  });

  it('records a take, refuses to play meanwhile, and then plays what was recorded', () => {
    const rig = createRig();
    const changes = listenTo(rig.store);

    expect(rig.session.play()).toBe(false);
    expect(rig.session.record()).toBe(true);
    rig.recorder.noteOn(67, 0);
    expect(rig.session.getState()).toEqual({
      status: 'recording',
      capturedNotes: 1,
      heldNotes: 1,
    });
    expect(rig.session.play()).toBe(false);
    expect(rig.transport.running).toBe(false);
    rig.recorder.noteOff(67, 250);
    rig.recorder.noteOn(72, 500);
    rig.session.stop(1000);

    expect(rig.session.getState()).toEqual({ status: 'stopped' });
    expect(exportFrom(rig.store)).toBe('G4 1/8; B4 1/8 rest; C5 1/4');
    expect(changes).toHaveLength(1);

    expect(rig.session.play()).toBe(true);
    rig.transport.advance(0.05);
    expect(rig.sink.sounding()).toEqual([67]);
    rig.transport.advance(0.125);
    expect(rig.sink.sounding()).toEqual([]);
    rig.transport.advance(0.125);
    expect(rig.sink.sounding()).toEqual([72]);
  });

  it('shows the take while it is played, and writes it to the sequence only when it stops', () => {
    const rig = createRig('C4 1/4');
    const changes = listenTo(rig.store);
    const withoutId = ({ id: _id, ...content }: Step<NotePayload>): StepDraft<NotePayload> =>
      content;

    rig.session.record();
    rig.recorder.noteOn(67, 0);
    rig.recorder.noteOff(67, 250);
    rig.recorder.noteOn(72, 500);

    // The held C5 grows as time passes; the sequence still holds only what it held before.
    expect(rig.recorder.takeSoFar(750)).toHaveLength(3);
    const shownLast = rig.recorder.takeSoFar(1000);
    expect(changes).toEqual([]);
    expect(exportFrom(rig.store)).toBe('C4 1/4');

    const appended = rig.session.stop(1000);

    expect(changes).toHaveLength(1);
    expect(exportFrom(rig.store)).toBe('C4 1/4; G4 1/8; B4 1/8 rest; C5 1/4');
    const { steps } = activeSequence(rig.store.getState());
    expect(steps.filter((step) => appended.includes(step.id)).map(withoutId)).toEqual(shownLast);
    expect(rig.recorder.takeSoFar(1000)).toEqual([]);
  });

  it('lets a clicked step be heard while stopped, and not while playing or recording', () => {
    const rig = createRig('C4 1/4; E4 1/2 sus; G4 1/4 rest');
    const [c4, e4, rest] = activeSequence(rig.store.getState()).steps.map((step) => step.id);
    if (c4 === undefined || e4 === undefined || rest === undefined) {
      throw new Error('the rig has three steps');
    }
    const secondsPerHalfNote = 1;

    expect(rig.session.previewStep(e4)).toBe(true);
    expect(rig.sink.events).toEqual([
      { type: 'on', pitches: [64], audioTime: 0 },
      { type: 'off', pitches: [64], audioTime: secondsPerHalfNote },
    ]);
    expect(rig.session.previewStep(rest)).toBe(false);
    expect(rig.heard).toEqual([]);
    expect(rig.store.getState().selectedStepId).toBeNull();

    rig.session.play();
    rig.sink.clear();
    expect(rig.session.previewStep(c4)).toBe(false);
    rig.session.stop();

    rig.session.record();
    rig.sink.clear();
    expect(rig.session.previewStep(c4)).toBe(false);
    expect(rig.sink.events).toEqual([]);
    rig.session.stop();
  });

  it('cuts a preview that still rings when a take or playback starts, and on stop', () => {
    const rig = createRig('C4 1/1');
    const stepId = activeSequence(rig.store.getState()).steps[0]?.id ?? 'missing';
    const lastCall = (): string | undefined => rig.sink.events.at(-1)?.type;

    rig.session.previewStep(stepId);
    rig.session.stop();
    expect(lastCall()).toBe('allOff');

    rig.session.previewStep(stepId);
    rig.session.record();
    expect(lastCall()).toBe('allOff');
    rig.session.stop();

    rig.session.previewStep(stepId);
    rig.session.play();
    expect(rig.sink.events.slice(-3).map((event) => event.type)).toEqual(['on', 'off', 'allOff']);
    rig.session.stop();
  });

  it('does not let a note played while playing back slip into the sequence', () => {
    const rig = createRig('C4 1/4');
    const before = rig.store.getState();

    rig.session.play();
    rig.recorder.noteOn(64, 0);
    rig.recorder.noteOff(64, 250);
    rig.session.stop(500);

    expect(rig.store.getState()).toBe(before);
  });

  it('stops playback when it is disposed and refuses everything afterwards', () => {
    const rig = createRig('C4 1/4');
    rig.session.play();
    rig.transport.advance(0.1);

    rig.session.dispose();

    expect(rig.sink.sounding()).toEqual([]);
    expect(rig.transport.running).toBe(false);
    expect(rig.session.play()).toBe(false);
    expect(rig.session.record()).toBe(false);
    expect(rig.session.getState()).toEqual({ status: 'stopped' });
  });
});

describe('any order of presses on a session over the real player and recorder', () => {
  type Press =
    | { readonly press: 'play' | 'record' | 'stop' | 'toggleRest' | 'removeStep' }
    | { readonly press: 'advance'; readonly wholeNotes: number }
    | { readonly press: 'noteOn' | 'noteOff'; readonly pitch: MidiNote };

  const anyPress: fc.Arbitrary<Press> = fc.oneof(
    fc.constantFrom<Press>(
      { press: 'play' },
      { press: 'record' },
      { press: 'stop' },
      { press: 'toggleRest' },
      { press: 'removeStep' },
    ),
    fc
      .constantFrom(1 / 32, 1 / 12, 1 / 8, 1 / 3, 1, 2.5)
      .map((wholeNotes): Press => ({ press: 'advance', wholeNotes })),
    fc
      .tuple(
        fc.constantFrom<'noteOn' | 'noteOff'>('noteOn', 'noteOff'),
        fc.constantFrom(60, 62, 64),
      )
      .map(([press, pitch]): Press => ({ press, pitch })),
  );

  function perform(rig: Rig, press: Press, clockMs: number): void {
    const firstStep = stepsOf(rig.store)[0];
    switch (press.press) {
      case 'play':
        rig.session.play();
        break;
      case 'record':
        rig.session.record();
        break;
      case 'stop':
        rig.session.stop(clockMs);
        break;
      case 'advance':
        rig.transport.advance(press.wholeNotes);
        break;
      case 'noteOn':
        rig.recorder.noteOn(press.pitch, clockMs);
        break;
      case 'noteOff':
        rig.recorder.noteOff(press.pitch, clockMs);
        break;
      case 'toggleRest':
      case 'removeStep':
        if (firstStep !== undefined) {
          rig.store.dispatch({ type: press.press, stepId: firstStep.id });
        }
        break;
    }
  }

  function expectedStatus(rig: Rig): SessionState['status'] {
    if (rig.recorder.getState().status === 'recording') {
      return 'recording';
    }
    return rig.player.getState().status === 'playing' ? 'playing' : 'stopped';
  }

  it('never plays and records at once, reports the one that runs, and is silent unless playing', () => {
    fc.assert(
      fc.property(fc.array(anyPress, { maxLength: 40 }), (presses) => {
        const rig = createRig('C4 1/4; D4 1/8 sus; D4 1/8 sus; E4 1/4 rest');

        for (const [index, press] of presses.entries()) {
          perform(rig, press, index * 90);

          const isPlaying = rig.player.getState().status === 'playing';
          const isRecording = rig.recorder.getState().status === 'recording';
          expect(isPlaying && isRecording).toBe(false);
          expect(rig.session.getState().status).toBe(expectedStatus(rig));
          expect(rig.heard.at(-1) ?? { status: 'stopped' }).toEqual(rig.session.getState());
          expect(rig.transport.running).toBe(isPlaying);
          if (!isPlaying) {
            expect(rig.sink.sounding()).toEqual([]);
          }
          if (isPlaying) {
            expect(stepsOf(rig.store).length).toBeGreaterThan(0);
          }
        }
      }),
      { numRuns: 300 },
    );
  });
});

// ---------------------------------------------------------------------------
// Defects found in review. Each test failed until its defect was fixed.
// ---------------------------------------------------------------------------

describe('defects found in review', () => {
  describe('stepDuration on a length beyond the ends of the ladder', () => {
    it('"longer" does not shorten a chord that an import made longer than the ladder', () => {
      const store = createStore(chordSequencerConfig());
      const [stepId] = importInto(store, 'C maj 2 3');
      expect(isOnLadder(CHORD_DURATION_LADDER, duration(2))).toBe(false);

      store.dispatch({ type: 'stepDuration', stepId: must(stepId), direction: 1 });

      // It used to become 1: the "longer" button halved the chord.
      expect(
        compareFractions(must(stepsOf(store)[0]).duration, duration(2)),
      ).toBeGreaterThanOrEqual(0);
    });

    it('"shorter" does not lengthen a note that an import made shorter than the ladder', () => {
      const store = createStore(noteSequencerConfig());
      const [stepId] = importInto(store, 'C4 1/64');

      store.dispatch({ type: 'stepDuration', stepId: must(stepId), direction: -1 });

      // It used to become 1/32, and with the sticky length so did every note added afterwards.
      expect(
        compareFractions(must(stepsOf(store)[0]).duration, duration(1, 64)),
      ).toBeLessThanOrEqual(0);
    });
  });

  describe('lengths that the text format and the store accept', () => {
    const primeDenominators = [7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67];

    it.each([
      ['two lengths with huge denominators', 'C4 1/9007199254740991; D4 1/9007199254740989'],
      [
        'sixteen lengths with small prime denominators',
        primeDenominators.map((den) => `C4 1/${den}`).join('; '),
      ],
    ])('can be played: %s', (_name, text) => {
      const rig = createRig();
      const parsed = parseSequenceText(text, noteKind);
      const outcome = rig.store.dispatch({ type: 'replaceSteps', drafts: parsed.drafts });
      const wasAccepted = parsed.issues.length === 0 && outcome.error === null;

      // Lengths whose sum no safe integer holds are refused at the door; they used to be
      // accepted and then made play() throw a RangeError.
      expect(() => {
        if (wasAccepted) {
          rig.player.play();
        }
      }).not.toThrow();
    });
  });

  describe('one function subscribed twice', () => {
    it('is two subscriptions of a recorder, as it is of the store', () => {
      const { recorder } = createRig();
      const heard: RecorderState[] = [];
      const listener = (state: RecorderState): void => {
        heard.push(state);
      };
      const unsubscribeFirst = recorder.subscribe(listener);
      recorder.subscribe(listener);

      recorder.start();
      const heardAtStart = heard.length;
      unsubscribeFirst();
      recorder.cancel();

      // It used to be heard once at the start and never again: the first unsubscribe silenced both.
      expect(heardAtStart).toBe(2);
      expect(heard.at(-1)).toEqual({ status: 'idle' });
    });

    it('is two subscriptions of a session', () => {
      const { session } = createRig();
      const heard: SessionState[] = [];
      const listener = (state: SessionState): void => {
        heard.push(state);
      };
      const unsubscribeFirst = session.subscribe(listener);
      session.subscribe(listener);

      session.record();
      unsubscribeFirst();
      session.stop();

      expect(heard.at(-1)).toEqual({ status: 'stopped' });
    });
  });

  describe('a subscriber that reacts to a notification by stopping', () => {
    it('does not leave later subscribers of a session with a stale last state', () => {
      const rig = createRig();
      const heardLater: SessionState[] = [];
      // Registered first: ends the take as soon as two notes are in.
      rig.session.subscribe((state) => {
        if (state.status === 'recording' && state.capturedNotes === 2) {
          rig.session.stop(1000);
        }
      });
      rig.session.subscribe((state) => heardLater.push(state));

      rig.session.record();
      rig.recorder.noteOn(60, 0);
      rig.recorder.noteOn(62, 500);

      // It used to hear: ..., stopped, recording(2). A view drawing what it is told showed "recording" for good.
      expect(rig.session.getState()).toEqual({ status: 'stopped' });
      expect(heardLater.at(-1)).toEqual({ status: 'stopped' });
    });

    it('does not leave later subscribers of a recorder with a stale last state', () => {
      const { recorder } = createRig();
      const heardLater: RecorderState[] = [];
      recorder.subscribe((state) => {
        if (state.status === 'recording' && state.capturedNotes === 2) {
          recorder.stop(1000);
        }
      });
      recorder.subscribe((state) => heardLater.push(state));

      recorder.start();
      recorder.noteOn(60, 0);
      recorder.noteOn(62, 500);

      expect(recorder.getState()).toEqual({ status: 'idle' });
      expect(heardLater.at(-1)).toEqual({ status: 'idle' });
    });
  });

  describe('the end of a take', () => {
    it('does not lose the take when a subscriber of the recorder throws', () => {
      const rig = createRig();
      rig.recorder.subscribe((state) => {
        if (state.status === 'idle') {
          throw new Error('a view failed to draw');
        }
      });
      rig.recorder.start();
      rig.recorder.noteOn(60, 0);
      rig.recorder.noteOff(60, 250);

      expect(() => rig.recorder.stop(500)).toThrow('a view failed to draw');

      // The store keeps a change when its listeners throw, and the recorder keeps the take.
      expect(exportFrom(rig.store)).toBe('C4 1/8');
    });

    it('is announced when its steps are in the store: a first take can be played from the announcement', () => {
      const rig = createRig();
      const played: boolean[] = [];
      let wasRecording = false;
      rig.session.subscribe((state) => {
        if (wasRecording && state.status === 'stopped') {
          played.push(rig.session.play());
        }
        wasRecording = state.status === 'recording';
      });
      rig.session.record();
      rig.recorder.noteOn(60, 0);
      rig.recorder.noteOff(60, 250);

      const recorded = rig.session.stop(500);

      // "stopped" used to be announced before the steps existed, and play() found nothing to play.
      expect(played).toEqual([true]);
      expect(recorded).toEqual(stepsOf(rig.store).map((step) => step.id));
      expect(rig.transport.running).toBe(true);
    });

    it('does not stop playback that a subscriber starts when the take has ended', () => {
      const rig = createRig('C4 1/4');
      let previousStatus: SessionState['status'] = 'stopped';
      // "Loop what I just played": start playback as soon as recording stops.
      rig.session.subscribe((state) => {
        const takeHasEnded = previousStatus === 'recording' && state.status === 'stopped';
        previousStatus = state.status;
        if (takeHasEnded) {
          expect(rig.session.play()).toBe(true);
        }
      });
      rig.session.record();
      rig.recorder.noteOn(60, 0);
      rig.recorder.noteOff(60, 250);

      rig.session.stop(500);

      // session.stop() used to stop the recorder, then find the player running and stop that too.
      expect(rig.session.getState().status).toBe('playing');
      expect(rig.transport.running).toBe(true);
    });
  });
});
