/**
 * Parity between the new sequencer core and the legacy script it replaces.
 *
 * Every test shows the same chords, text or question to both and compares the
 * answers. Part 1 pins down where the two must agree. Part 2 documents the
 * differences the project owner asked for. Part 3 documents further
 * differences that follow from the specification of the new core. Part 4 pins
 * what the new core must get right where it keeps lengths the legacy replaced.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CHORD_QUALITIES,
  CHORD_QUALITY_IDS,
  type ChordQualityId,
  chordPitchClasses,
  chordPitches,
} from '../../src/core/pitch/chords.ts';
import {
  formatNoteName,
  formatPitchClass,
  parseNoteName,
  parsePitchClass,
} from '../../src/core/pitch/pitch.ts';
import type { MidiNote, PitchClass } from '../../src/core/pitch/types.ts';
import { activeSequence } from '../../src/core/sequencer/commands.ts';
import { compile, spanOf } from '../../src/core/sequencer/compile.ts';
import {
  CHORD_DEFAULT_OCTAVE,
  CHORD_OCTAVE_MAX,
  CHORD_OCTAVE_MIN,
  type ChordPayload,
  chordKind,
  chordSequencerConfig,
} from '../../src/core/sequencer/kinds/chord.ts';
import { createPlayer } from '../../src/core/sequencer/player.ts';
import { createStore } from '../../src/core/sequencer/store.ts';
import { formatSequenceText, parseSequenceText } from '../../src/core/sequencer/text.ts';
import type {
  Command,
  Sequence,
  Step,
  StepDraft,
  StepId,
  StepKind,
  Store,
} from '../../src/core/sequencer/types.ts';
import { createFakeTransport } from '../../src/core/testing/fake-transport.ts';
import { createRecordingSink, type SinkEvent } from '../../src/core/testing/recording-sink.ts';
import {
  CHORD_DURATION_LADDER,
  type Duration,
  duration,
  durationToSeconds,
  NOTE_DURATION_LADDER,
  parseTempo,
  stepOnLadder,
  wholeNotesToSeconds,
} from '../../src/core/time/duration.ts';
import { type Fraction, formatFraction, fractionToNumber } from '../../src/core/time/fraction.ts';
import {
  type LegacyCardButton,
  type LegacyChord,
  type LegacyEdit,
  type LegacyLoop,
  type LegacyPlayOptions,
  loadLegacy,
} from './load-legacy.ts';

const legacy = loadLegacy();

// ---------------------------------------------------------------------------
// One description of a chord list, shown to both implementations
// ---------------------------------------------------------------------------

/** A chord card of the chord sequencer. */
interface Card {
  readonly root: PitchClass;
  readonly quality: ChordQualityId;
  readonly duration: Duration;
  readonly octave: number;
  readonly tie: boolean;
}

/** A chord list, the card playback starts from (if any) and the tempo. */
interface Scenario {
  readonly cards: readonly Card[];
  readonly selectedIndex: number | null;
  readonly tempoBpm: number;
}

/** A card the way the legacy code describes one, without the id of its list item. */
type LegacyCard = Omit<LegacyChord, 'id'>;

const PITCH_CLASSES: readonly PitchClass[] = Array.from({ length: 12 }, (_, index) => index);

const CHORD_OCTAVES: readonly number[] = Array.from(
  { length: CHORD_OCTAVE_MAX - CHORD_OCTAVE_MIN + 1 },
  (_, index) => CHORD_OCTAVE_MIN + index,
);

function cardId(index: number): string {
  return `card-${index}`;
}

function legacyCardOf(card: Card): LegacyCard {
  return {
    root: formatPitchClass(card.root),
    quality: card.quality,
    duration: formatFraction(card.duration),
    octave: card.octave,
    sustain: card.tie,
  };
}

function legacyChordsOf(cards: readonly Card[]): LegacyChord[] {
  return cards.map((card, index) => ({ id: cardId(index), ...legacyCardOf(card) }));
}

function draftsOf(cards: readonly Card[]): StepDraft<ChordPayload>[] {
  return cards.map((card) => ({
    payload: { root: card.root, quality: card.quality, octave: card.octave },
    duration: card.duration,
    tie: card.tie,
    rest: false,
  }));
}

function stepsOf(cards: readonly Card[]): Step<ChordPayload>[] {
  return cards.map((card, index) => ({
    id: cardId(index),
    duration: card.duration,
    tie: card.tie,
    rest: false,
    payload: { root: card.root, quality: card.quality, octave: card.octave },
  }));
}

function sequenceOf(cards: readonly Card[]): Sequence<ChordPayload> {
  return { id: 'q1', name: '1', steps: stepsOf(cards) };
}

function playOptionsOf(scenario: Scenario): LegacyPlayOptions {
  return {
    selectedId: scenario.selectedIndex === null ? null : cardId(scenario.selectedIndex),
    tempoBpm: scenario.tempoBpm,
  };
}

function withoutId(chord: LegacyChord): LegacyCard {
  const { id: _id, ...card } = chord;
  return card;
}

/** A parsed entry of the new core, described the way the legacy describes a card. */
function legacyCardOfDraft(draft: StepDraft<ChordPayload>): LegacyCard {
  return {
    root: formatPitchClass(draft.payload.root),
    quality: draft.payload.quality,
    duration: draft.duration === undefined ? '(none)' : formatFraction(draft.duration),
    octave: draft.payload.octave,
    sustain: draft.tie === true,
  };
}

/** What the new core makes of a text, in the words of the legacy. */
function coreImport(text: string): { cards: LegacyCard[]; messages: string[] } {
  const parsed = parseSequenceText(text, chordKind);
  return {
    cards: parsed.drafts.map(legacyCardOfDraft),
    messages: parsed.issues.map((issue) => issue.message),
  };
}

/** What the legacy makes of a text. */
function legacyImport(text: string): { cards: LegacyCard[]; log: readonly string[] } {
  const imported = legacy.importChords(text);
  return { cards: imported.chords.map(withoutId), log: imported.log };
}

function notesOf(names: readonly string[]): (MidiNote | null)[] {
  return names.map(parseNoteName);
}

// ---------------------------------------------------------------------------
// Comparing seconds
// ---------------------------------------------------------------------------

/** Decimal places to which two times in seconds must agree: well below a sample. */
const SECONDS_DIGITS = 9;

function expectSeconds(actual: number, expected: number): void {
  expect(actual).toBeCloseTo(expected, SECONDS_DIGITS);
}

function expectSecondsList(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  for (const [index, value] of actual.entries()) {
    expectSeconds(value, expected[index] ?? Number.NaN);
  }
}

// ---------------------------------------------------------------------------
// Random chord lists
// ---------------------------------------------------------------------------

const anyLadderDuration: fc.Arbitrary<Duration> = fc.constantFrom(...CHORD_DURATION_LADDER);
const anyChordOctave: fc.Arbitrary<number> = fc.constantFrom(...CHORD_OCTAVES);

const anyCard: fc.Arbitrary<Card> = fc.record({
  root: fc.constantFrom(...PITCH_CLASSES),
  quality: fc.constantFrom(...CHORD_QUALITY_IDS),
  duration: anyLadderDuration,
  octave: anyChordOctave,
  tie: fc.boolean(),
});

/** Cards of two chords in two octaves, so that neighbours are often the same chord and ties matter. */
const repetitiveCard: fc.Arbitrary<Card> = fc.record({
  root: fc.constantFrom(0, 7),
  quality: fc.constant<ChordQualityId>('maj'),
  duration: anyLadderDuration,
  octave: fc.constantFrom(3, 4),
  tie: fc.boolean(),
});

const cardsInMixedOctaves: fc.Arbitrary<Card[]> = fc.oneof(
  { weight: 3, arbitrary: fc.array(repetitiveCard, { maxLength: 12 }) },
  { weight: 1, arbitrary: fc.array(anyCard, { maxLength: 12 }) },
);

const cardsInOneOctave: fc.Arbitrary<Card[]> = fc
  .tuple(cardsInMixedOctaves, anyChordOctave)
  .map(([cards, octave]) => cards.map((card) => ({ ...card, octave })));

/** The legacy reads the tempo with parseInt, so tempos are whole numbers. */
const anyTempo: fc.Arbitrary<number> = fc.integer({ min: 20, max: 400 });

function scenariosOf(cardLists: fc.Arbitrary<Card[]>): fc.Arbitrary<Scenario> {
  return fc
    .tuple(cardLists, fc.option(fc.nat(), { nil: null }), anyTempo)
    .map(([cards, pick, tempoBpm]) => ({
      cards,
      selectedIndex: pick === null || cards.length === 0 ? null : pick % cards.length,
      tempoBpm,
    }));
}

// ---------------------------------------------------------------------------
// Comparing schedules: compile() and parse_chord_player()
// ---------------------------------------------------------------------------

/** The chord kind with the legacy idea of "the same chord": the octave does not count. */
const octaveBlindChordKind: StepKind<ChordPayload> = {
  ...chordKind,
  equals: (a, b) => a.root === b.root && a.quality === b.quality,
};

function expectSameSchedule(scenario: Scenario, kind: StepKind<ChordPayload>): void {
  const options = playOptionsOf(scenario);
  const schedule = legacy.parseChordPlayer(legacyChordsOf(scenario.cards), options);
  const timeline = compile(sequenceOf(scenario.cards), kind);
  const seconds = (wholeNotes: Fraction): number =>
    wholeNotesToSeconds(fractionToNumber(wholeNotes), scenario.tempoBpm);

  // One legacy entry per chord, one span per step, in the same order.
  expect(schedule.events.map((event) => event.id)).toEqual(
    timeline.spans.map((span) => span.stepId),
  );
  expect(schedule.events.map((event) => event.sustain)).toEqual(
    timeline.spans.map((span) => span.tied),
  );
  expectSecondsList(
    schedule.events.map((event) => event.interval),
    timeline.spans.map((span) => seconds(span.length)),
  );

  // The legacy schedules its callbacks at the running sum of the intervals.
  let scheduledAt = 0;
  for (const [index, event] of schedule.events.entries()) {
    const span = timeline.spans[index];
    expectSeconds(scheduledAt, span === undefined ? Number.NaN : seconds(span.start));
    scheduledAt += event.interval;
  }

  // The legacy entries that are struck are the compiled events; the sustained ones join them.
  const struck = schedule.events.filter((event) => !event.sustain);
  const struckBefore = (index: number): number =>
    schedule.events.slice(0, index + 1).filter((event) => !event.sustain).length;
  expect(timeline.spans.map((span) => span.eventIndex)).toEqual(
    schedule.events.map((_event, index) => struckBefore(index) - 1),
  );
  expect(timeline.events.map((event) => event.stepIds)).toEqual(
    struck.map((_event, eventIndex) =>
      schedule.events
        .filter((_member, index) => struckBefore(index) - 1 === eventIndex)
        .map((member) => member.id),
    ),
  );
  expect(struck.map((event) => notesOf(event.chordNotes))).toEqual(
    timeline.events.map((event) => event.pitches),
  );
  expect(schedule.events.map((event) => event.highlightNotes)).toEqual(
    scenario.cards.map((card) =>
      chordPitchClasses(card.root, card.quality).map((pitchClass) => formatPitchClass(pitchClass)),
    ),
  );
  expectSecondsList(
    struck.map((event) => event.duration),
    timeline.events.map((event) => seconds(event.length)),
  );

  expectSeconds(schedule.totalDuration, seconds(timeline.total));
  expect(schedule.selectedChord).toBe(scenario.selectedIndex ?? -1);
  const selected = options.selectedId === null ? null : spanOf(timeline, options.selectedId);
  expectSeconds(schedule.startPosition, selected === null ? 0 : seconds(selected.start));
}

// ---------------------------------------------------------------------------
// Comparing playback: the new player and the legacy togglePlay
// ---------------------------------------------------------------------------

/** One chord as it was heard: when it was struck, with which notes and for how long. */
interface Attack {
  /** Seconds after playback started. */
  readonly at: number;
  readonly pitches: readonly (MidiNote | null)[];
  readonly seconds: number;
}

/** One pass round the loop, described the way LegacyLoop describes it. */
interface Loop {
  readonly started: boolean;
  readonly startPosition: number;
  readonly loopLength: number;
  readonly scheduledAt: readonly number[];
  readonly attacks: readonly Attack[];
  readonly highlighted: readonly string[];
  readonly selectedAfterwards: string | null;
}

function samePitches(a: readonly MidiNote[], b: readonly MidiNote[]): boolean {
  return a.length === b.length && a.every((pitch, index) => pitch === b[index]);
}

/** The note-ons among the first calls, each with the time until those notes were released. */
function attacksAmong(calls: readonly SinkEvent[], firstCalls: number): Attack[] {
  return calls.slice(0, firstCalls).flatMap((call, index) => {
    if (call.type !== 'on') {
      return [];
    }
    const release = calls
      .slice(index + 1)
      .filter((later) => later.type === 'off')
      .find((later) => samePitches(later.pitches, call.pitches));
    const seconds = release === undefined ? Number.NaN : release.audioTime - call.audioTime;
    return [{ at: call.audioTime, pitches: call.pitches, seconds }];
  });
}

/** Plays the scenario with the real store and player on a hand-cranked transport. */
function playCoreLoop(scenario: Scenario): Loop {
  const store = createStore(chordSequencerConfig());
  const stepIds = store.dispatch({
    type: 'replaceSteps',
    drafts: draftsOf(scenario.cards),
  }).createdStepIds;
  const cardIdOf = (stepId: StepId): string => cardId(stepIds.indexOf(stepId));
  store.dispatch({ type: 'setTempo', bpm: scenario.tempoBpm });
  if (scenario.selectedIndex !== null) {
    store.dispatch({ type: 'selectStep', stepId: stepIds[scenario.selectedIndex] ?? null });
  }

  const transport = createFakeTransport();
  const sink = createRecordingSink();
  const player = createPlayer({ store, transport, sinks: [sink] });
  const playhead: StepId[] = [];
  player.subscribe((state) => {
    if (state.status === 'playing' && state.playheadStepId !== null) {
      playhead.push(state.playheadStepId);
    }
  });
  const seconds = (wholeNotes: number): number =>
    wholeNotesToSeconds(wholeNotes, scenario.tempoBpm);

  const started = player.play();
  const startPosition = seconds(transport.position());
  const loopLength = transport.loopLength;
  const scheduledAt = transport.scheduledPositions.map(seconds);
  transport.advance(loopLength);
  const callsInFirstPass = sink.events.length;
  const highlighted = playhead.map(cardIdOf);
  // A second pass, so that the last chord of the first pass is released too.
  transport.advance(loopLength);
  const attacks = attacksAmong(sink.events, callsInFirstPass);
  const selectedStepId = store.getState().selectedStepId;
  player.dispose();

  return {
    started,
    startPosition,
    loopLength: seconds(loopLength),
    scheduledAt,
    attacks,
    highlighted,
    selectedAfterwards: selectedStepId === null ? null : cardIdOf(selectedStepId),
  };
}

function attacksOfLegacy(loop: LegacyLoop): Attack[] {
  return loop.attacks.map((attack) => ({
    at: attack.at,
    pitches: notesOf(attack.notes),
    seconds: attack.seconds,
  }));
}

function expectSameAttacks(actual: readonly Attack[], expected: readonly Attack[]): void {
  expect(actual.map((attack) => attack.pitches)).toEqual(expected.map((attack) => attack.pitches));
  expectSecondsList(
    actual.map((attack) => attack.at),
    expected.map((attack) => attack.at),
  );
  expectSecondsList(
    actual.map((attack) => attack.seconds),
    expected.map((attack) => attack.seconds),
  );
}

/** Scenarios whose start is the selected card when that card is struck, otherwise the beginning. */
function startingOnAStruckChord(scenario: Scenario): Scenario {
  const timeline = compile(sequenceOf(scenario.cards), chordKind);
  const selected =
    scenario.selectedIndex === null ? undefined : timeline.spans[scenario.selectedIndex];
  return selected === undefined || selected.tied ? { ...scenario, selectedIndex: null } : scenario;
}

// ---------------------------------------------------------------------------
// Comparing editing: store commands and the buttons of the legacy chord player
// ---------------------------------------------------------------------------

/** A press of a button before the list is known: a card button picks its card by a number. */
type Press =
  | { readonly button: 'add'; readonly root: PitchClass; readonly quality: ChordQualityId }
  | { readonly button: LegacyCardButton; readonly pick: number };

const anyPress: fc.Arbitrary<Press> = fc.oneof(
  {
    weight: 1,
    arbitrary: fc.record({
      button: fc.constant<'add'>('add'),
      root: fc.constantFrom(...PITCH_CLASSES),
      quality: fc.constantFrom(...CHORD_QUALITY_IDS),
    }),
  },
  {
    weight: 6,
    arbitrary: fc.record({
      button: fc.constantFrom<LegacyCardButton>(
        'select',
        'sustain',
        'longer',
        'shorter',
        'higher',
        'lower',
        'duplicate',
        'delete',
      ),
      pick: fc.nat(),
    }),
  },
);

function octaveMovedBy(payload: ChordPayload, octaves: number): ChordPayload {
  const octave = Math.min(CHORD_OCTAVE_MAX, Math.max(CHORD_OCTAVE_MIN, payload.octave + octaves));
  return { ...payload, octave };
}

/** The command that does to a step what a button of a legacy card does to its chord. */
function commandFor(
  button: Exclude<LegacyCardButton, 'duplicate'>,
  step: Step<ChordPayload>,
): Command<ChordPayload> {
  const stepId = step.id;
  switch (button) {
    case 'select':
      return { type: 'toggleSelectStep', stepId };
    case 'sustain':
      return { type: 'toggleTie', stepId };
    case 'longer':
      return { type: 'stepDuration', stepId, direction: 1 };
    case 'shorter':
      return { type: 'stepDuration', stepId, direction: -1 };
    case 'higher':
      return { type: 'setPayload', stepId, payload: octaveMovedBy(step.payload, 1) };
    case 'lower':
      return { type: 'setPayload', stepId, payload: octaveMovedBy(step.payload, -1) };
    case 'delete':
      return { type: 'removeStep', stepId };
  }
}

function dispatchAccepted(
  store: Store<ChordPayload>,
  command: Command<ChordPayload>,
): readonly StepId[] {
  const outcome = store.dispatch(command);
  expect(outcome.error).toBeNull();
  return outcome.createdStepIds;
}

/** The legacy duplicate button puts the copy last and does not copy the sustain switch. */
function duplicateAsTheLegacyDoes(store: Store<ChordPayload>, stepId: StepId): void {
  const created = dispatchAccepted(store, { type: 'duplicateStep', stepId, placement: 'end' });
  for (const copyId of created) {
    dispatchAccepted(store, { type: 'setTie', stepId: copyId, tie: false });
  }
}

/**
 * Does on the store what the press does in the legacy, and says which legacy
 * button that was; null when there is no card to press a button of.
 */
function pressOnStore(store: Store<ChordPayload>, press: Press): LegacyEdit | null {
  if (press.button === 'add') {
    const payload = { root: press.root, quality: press.quality, octave: CHORD_DEFAULT_OCTAVE };
    dispatchAccepted(store, { type: 'appendStep', draft: { payload } });
    return { button: 'add', root: formatPitchClass(press.root), quality: press.quality };
  }
  const steps = activeSequence(store.getState()).steps;
  const index = steps.length === 0 ? 0 : press.pick % steps.length;
  const step = steps[index];
  if (step === undefined) {
    return null;
  }
  if (press.button === 'duplicate') {
    duplicateAsTheLegacyDoes(store, step.id);
  } else {
    dispatchAccepted(store, commandFor(press.button, step));
  }
  return { button: press.button, index };
}

/** The store's chord list and selection, in the words of the legacy. */
function editedOnStore(store: Store<ChordPayload>): { cards: LegacyCard[]; selectedIndex: number } {
  const state = store.getState();
  const steps = activeSequence(state).steps;
  return {
    cards: steps.map(legacyCardOfDraft),
    selectedIndex: steps.findIndex((step) => step.id === state.selectedStepId),
  };
}

function storeHolding(text: string): Store<ChordPayload> {
  const store = createStore(chordSequencerConfig());
  dispatchAccepted(store, {
    type: 'replaceSteps',
    drafts: parseSequenceText(text, chordKind).drafts,
  });
  return store;
}

// ---------------------------------------------------------------------------
// Text the legacy reads the way the new core does
// ---------------------------------------------------------------------------

/** Root spellings both implementations understand; the others are in parts 2 and 3. */
const ROOT_SPELLINGS_BOTH_READ: readonly string[] = [
  ...['C', 'D', 'E', 'F', 'G', 'A', 'B', 'H'],
  ...['c', 'd', 'e', 'f', 'g', 'a', 'h'],
  ...['C#', 'D#', 'F#', 'G#', 'A#'],
  ...['c#', 'd#', 'f#', 'g#', 'a#'],
  ...['Db', 'Eb', 'Gb', 'Ab', 'Bb'],
];

const LEGACY_LENGTH_TEXTS: readonly string[] = CHORD_DURATION_LADDER.map(formatFraction);

const anyGap: fc.Arbitrary<string> = fc.constantFrom(' ', '  ', '\t', '\n', ' \r\n ');
const anyPadding: fc.Arbitrary<string> = fc.constantFrom('', ' ', '\n', ' \t ');

const LONGEST_QUALITY_NAME = Math.max(...CHORD_QUALITY_IDS.map((quality) => quality.length));

/** A quality name with every letter in either case. */
const anyQualitySpelling: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(...CHORD_QUALITY_IDS),
    fc.array(fc.boolean(), { minLength: LONGEST_QUALITY_NAME, maxLength: LONGEST_QUALITY_NAME }),
  )
  .map(([quality, capitals]) =>
    Array.from(quality, (letter, index) =>
      capitals[index] === true ? letter.toUpperCase() : letter,
    ).join(''),
  );

const anyUntidyEntry: fc.Arbitrary<string> = fc
  .record({
    root: fc.constantFrom(...ROOT_SPELLINGS_BOTH_READ),
    quality: anyQualitySpelling,
    length: fc.constantFrom(...LEGACY_LENGTH_TEXTS),
    octave: anyChordOctave,
    sustain: fc.boolean(),
    gap: anyGap,
    before: anyPadding,
    after: anyPadding,
  })
  .map((entry) => {
    const words = [entry.root, entry.quality, entry.length, `${entry.octave}`];
    const flags = entry.sustain ? ['sus'] : [];
    return `${entry.before}${[...words, ...flags].join(entry.gap)}${entry.after}`;
  });

/** A comment the legacy removes: on one line, and the only one in the text. */
const anyCommentPrefix: fc.Arbitrary<string> = fc
  .option(fc.stringMatching(/^[A-Za-z0-9 :;|,.#]{0,20}$/), { nil: null })
  .map((comment) => (comment === null ? '' : `{*${comment}*}`));

/** Valid entries in any spelling, with stray whitespace, empty entries and perhaps a comment. */
const anyUntidyText: fc.Arbitrary<string> = fc
  .tuple(
    anyCommentPrefix,
    fc.array(
      fc.oneof({ weight: 5, arbitrary: anyUntidyEntry }, { weight: 1, arbitrary: anyPadding }),
      {
        maxLength: 8,
      },
    ),
  )
  .map(([comment, entries]) => comment + entries.join(';'));

const C_MAJOR_SCALE = { root: 'C', scale: 'major' };
const NO_SCALE = { root: 'none', scale: 'none' };

// ===========================================================================
// Part 1: where the new core must agree with the legacy
// ===========================================================================

describe('tables and constants', () => {
  it('CHORD_QUALITIES is the legacy chord_structures table, in the same order', () => {
    const chordStructures = legacy.read('chord_structures');

    expect(CHORD_QUALITIES).toEqual(chordStructures);
    expect(CHORD_QUALITY_IDS).toEqual(Object.keys(Object(chordStructures)));
  });

  it('pitch classes written with sharps are the legacy note_array', () => {
    expect(PITCH_CLASSES.map((pitchClass) => formatPitchClass(pitchClass))).toEqual(
      legacy.read('note_array'),
    );
  });

  it('CHORD_DURATION_LADDER is the legacy CHORD_LENGTHS', () => {
    expect(CHORD_DURATION_LADDER.map(formatFraction)).toEqual(legacy.read('CHORD_LENGTHS'));
  });

  it('the chord octave limits are the ends of the legacy CHORD_OCTAVES', () => {
    expect(CHORD_OCTAVES).toEqual(legacy.read('CHORD_OCTAVES'));
  });

  it('a new chord has what the legacy falls back to: C maj, a half note, octave 3', () => {
    const fallback = legacyImport('? ? ? ?').cards[0];
    const { defaultPayload } = chordKind;

    expect(fallback).toEqual({
      root: formatPitchClass(defaultPayload.root),
      quality: defaultPayload.quality,
      duration: formatFraction(chordSequencerConfig().defaultDuration),
      octave: defaultPayload.octave,
      sustain: false,
    });
    expect(CHORD_DEFAULT_OCTAVE).toBe(fallback?.octave);
  });

  const directions: readonly (1 | -1)[] = [1, -1];

  it.each(directions)(
    'stepping a length by %i moves like the legacy length buttons, stopping at the ends',
    (direction) => {
      const stepped = CHORD_DURATION_LADDER.map((length) =>
        formatFraction(stepOnLadder(CHORD_DURATION_LADDER, length, direction)),
      );

      expect(stepped).toEqual(
        LEGACY_LENGTH_TEXTS.map((text) => legacy.stepChordDuration(text, direction)),
      );
    },
  );
});

describe('chordPitches against the legacy get_chord_notes', () => {
  it.each(CHORD_QUALITY_IDS)(
    '%s sounds the legacy notes on every root in octaves 1 to 5',
    (quality) => {
      for (const root of PITCH_CLASSES) {
        for (const octave of CHORD_OCTAVES) {
          const legacyNames = legacy.chordNotes(formatPitchClass(root), quality, octave);
          const pitches = chordPitches(root, quality, octave);

          expect(pitches).toEqual(notesOf(legacyNames));
          expect(pitches.map((pitch) => formatNoteName(pitch))).toEqual(legacyNames);
        }
      }
    },
  );

  it('a note name stands for the byte the legacy MIDI player sent for it', () => {
    const names = PITCH_CLASSES.flatMap((pitchClass) =>
      [0, 1, 2, 3, 4, 5, 6, 7, 8].map((octave) => `${formatPitchClass(pitchClass)}${octave}`),
    );

    expect(names.map(parseNoteName)).toEqual(names.map((name) => legacy.midiByte(name)));
  });
});

describe('chordPitchClasses against the legacy get_chord', () => {
  it.each(CHORD_QUALITY_IDS)('%s has the legacy notes on every root', (quality) => {
    for (const root of PITCH_CLASSES) {
      const legacyNames = legacy.chordNoteNames(formatPitchClass(root), quality);
      const pitchClasses = chordPitchClasses(root, quality);

      expect(pitchClasses).toEqual(legacyNames.map(parsePitchClass));
      expect(pitchClasses.map((pitchClass) => formatPitchClass(pitchClass))).toEqual(legacyNames);
    }
  });
});

describe('durationToSeconds against the legacy get_duration_in_seconds', () => {
  const ladderLengths = [...CHORD_DURATION_LADDER, ...NOTE_DURATION_LADDER];

  it.each([20, 60, 97, 120, 133, 240, 400])(
    'every ladder length lasts the legacy number of seconds at %i bpm',
    (tempoBpm) => {
      expectSecondsList(
        ladderLengths.map((length) => durationToSeconds(length, tempoBpm)),
        ladderLengths.map((length) => legacy.durationInSeconds(formatFraction(length), tempoBpm)),
      );
    },
  );
});

describe('parseTempo against the legacy tempo field', () => {
  it('every whole tempo from 20 to 400 bpm is read as the legacy reads it', () => {
    const texts = Array.from({ length: 381 }, (_, index) => `${index + 20}`);

    expect(texts.map(parseTempo)).toEqual(texts.map((text) => legacy.tempoFromField(text)));
  });
});

describe('compile against the legacy parse_chord_player', () => {
  it('a sustained pair, started from the third chord, gives the legacy schedule', () => {
    const cards: Card[] = [
      { root: 0, quality: 'maj', duration: duration(1, 4), octave: 3, tie: false },
      { root: 0, quality: 'maj', duration: duration(1, 4), octave: 3, tie: true },
      { root: 7, quality: 'dom7', duration: duration(1, 2), octave: 3, tie: false },
      { root: 9, quality: 'min', duration: duration(1, 4), octave: 4, tie: true },
    ];

    expectSameSchedule({ cards, selectedIndex: 2, tempoBpm: 97 }, chordKind);
  });

  it('a first chord marked sus is struck on both sides: nothing ties across the loop point', () => {
    const cards: Card[] = [
      { root: 0, quality: 'maj', duration: duration(1, 2), octave: 3, tie: true },
      { root: 0, quality: 'maj', duration: duration(1, 2), octave: 3, tie: false },
    ];

    expectSameSchedule({ cards, selectedIndex: null, tempoBpm: 120 }, chordKind);
    expect(compile(sequenceOf(cards), chordKind).spans[0]?.tieIgnored).toBe(true);
  });

  it('an empty chord list is an empty schedule on both sides', () => {
    expectSameSchedule({ cards: [], selectedIndex: null, tempoBpm: 120 }, chordKind);
  });

  it('chord lists in one octave compile to the legacy schedule', () => {
    fc.assert(
      fc.property(scenariosOf(cardsInOneOctave), (scenario) => {
        expectSameSchedule(scenario, chordKind);
      }),
      { numRuns: 300 },
    );
  });

  it('with an equals that ignores the octave, every chord list compiles to the legacy schedule', () => {
    fc.assert(
      fc.property(scenariosOf(cardsInMixedOctaves), (scenario) => {
        expectSameSchedule(scenario, octaveBlindChordKind);
      }),
      { numRuns: 300 },
    );
  });
});

describe('text against the legacy export_chords and import_chords', () => {
  it('the legacy sample text is read the same way by both', () => {
    const text = '{*Scale: C major*} C maj 1/2 3; F maj 1/2 3 sus; G dom7 1/4 3';

    expect(coreImport(text)).toEqual({ cards: legacyImport(text).cards, messages: [] });
    expect(parseSequenceText(text, chordKind).comments).toEqual(['Scale: C major']);
  });

  it('a comment inside a word is taken out without leaving a gap, on both sides', () => {
    const text = 'C maj 1/2 3; F{* sharp *}# min 1/4 2';

    expect(coreImport(text)).toEqual({ cards: legacyImport(text).cards, messages: [] });
    expect(coreImport(text).cards.map((card) => `${card.root} ${card.quality}`)).toEqual([
      'C maj',
      'F# min',
    ]);
  });

  it('an empty list with a scale comment is the comment and one space, on both sides', () => {
    const exported = legacy.exportChords([], C_MAJOR_SCALE);

    expect(exported).toBe('{*Scale: C major*} ');
    expect(formatSequenceText([], chordKind, { comment: 'Scale: C major' })).toBe(exported);
  });

  it('formatSequenceText writes what export_chords writes, given its scale comment', () => {
    fc.assert(
      fc.property(fc.array(anyCard, { maxLength: 12 }), (cards) => {
        const exported = legacy.exportChords(legacyChordsOf(cards), C_MAJOR_SCALE);

        expect(formatSequenceText(stepsOf(cards), chordKind, { comment: 'Scale: C major' })).toBe(
          exported,
        );
      }),
    );
  });

  it('parseSequenceText reads back every card export_chords wrote', () => {
    fc.assert(
      fc.property(fc.array(anyCard, { maxLength: 12 }), (cards) => {
        const exported = legacy.exportChords(legacyChordsOf(cards), C_MAJOR_SCALE);

        expect(parseSequenceText(exported, chordKind)).toEqual({
          drafts: draftsOf(cards),
          comments: ['Scale: C major'],
          issues: [],
        });
      }),
    );
  });

  it('import_chords reads back every card formatSequenceText wrote', () => {
    fc.assert(
      fc.property(fc.array(anyCard, { maxLength: 12 }), fc.boolean(), (cards, commented) => {
        const options = commented ? { comment: 'Scale: C major' } : {};
        const written = formatSequenceText(stepsOf(cards), chordKind, options);

        expect(legacyImport(written)).toEqual({ cards: cards.map(legacyCardOf), log: [] });
      }),
    );
  });

  it('untidy but valid text is read the same way by both', () => {
    fc.assert(
      fc.property(anyUntidyText, (text) => {
        const imported = legacyImport(text);

        expect(imported.log).toEqual([]);
        expect(coreImport(text)).toEqual({ cards: imported.cards, messages: [] });
      }),
      { numRuns: 300 },
    );
  });
});

describe('store commands against the buttons of the legacy chord player', () => {
  it('any run of button presses leaves the same chord list and the same selection', () => {
    fc.assert(
      fc.property(
        fc.array(anyCard, { maxLength: 6 }),
        fc.array(anyPress, { maxLength: 16 }),
        (cards, presses) => {
          const text = formatSequenceText(stepsOf(cards), chordKind);
          const store = storeHolding(text);
          const pressed = presses
            .map((press) => pressOnStore(store, press))
            .filter((edit) => edit !== null);

          const edited = legacy.editChords(text, pressed);

          expect(editedOnStore(store)).toEqual({
            cards: edited.chords.map(withoutId),
            selectedIndex: edited.selectedIndex,
          });
        },
      ),
      { numRuns: 300 },
    );
  });

  it('importing a text replaces the list and drops the selection, on both sides', () => {
    const text = 'C maj 1/4 3; G dom7 1/2 3';
    const store = storeHolding(text);
    pressOnStore(store, { button: 'select', pick: 1 });
    dispatchAccepted(store, {
      type: 'replaceSteps',
      drafts: parseSequenceText('A min 1/8 2', chordKind).drafts,
    });

    const imported = legacy.editChords('A min 1/8 2', []);

    expect(editedOnStore(store)).toEqual({
      cards: imported.chords.map(withoutId),
      selectedIndex: -1,
    });
    expect(imported.selectedIndex).toBe(-1);
  });
});

describe('the player against the legacy togglePlay, over one pass of the loop', () => {
  it('strikes the same chords at the same times for the same lengths, and highlights the same cards', () => {
    fc.assert(
      fc.property(
        scenariosOf(cardsInOneOctave.filter((cards) => cards.length > 0)).map(
          startingOnAStruckChord,
        ),
        (scenario) => {
          const legacyLoop = legacy.playOneLoop(
            legacyChordsOf(scenario.cards),
            playOptionsOf(scenario),
          );
          const loop = playCoreLoop(scenario);

          expect(loop.started).toBe(true);
          expectSeconds(loop.startPosition, legacyLoop.startPosition);
          expectSeconds(loop.loopLength, legacyLoop.loopLength);
          expectSecondsList(loop.scheduledAt, legacyLoop.scheduledAt);
          expectSameAttacks(loop.attacks, attacksOfLegacy(legacyLoop));
          expect(loop.highlighted).toEqual(legacyLoop.highlighted);
        },
      ),
      { numRuns: 200 },
    );
  });
});

// ===========================================================================
// Part 2: the differences the project owner asked for
// ===========================================================================

describe('intended difference: a tie compares the octave, the legacy sustain does not', () => {
  it('the same chord an octave higher is struck again, where the legacy lets the lower one ring on', () => {
    const cards: Card[] = [
      { root: 0, quality: 'maj', duration: duration(1, 4), octave: 3, tie: false },
      { root: 0, quality: 'maj', duration: duration(1, 4), octave: 4, tie: true },
    ];

    const schedule = legacy.parseChordPlayer(legacyChordsOf(cards), {
      selectedId: null,
      tempoBpm: 120,
    });
    const timeline = compile(sequenceOf(cards), chordKind);

    expect(schedule.events.map((event) => event.sustain)).toEqual([false, true]);
    expect(schedule.events[0]?.duration).toBe(1);
    expect(timeline.spans.map((span) => span.tied)).toEqual([false, false]);
    expect(timeline.spans.map((span) => span.tieIgnored)).toEqual([false, true]);
    expect(timeline.events.map((event) => event.pitches)).toEqual([
      [48, 52, 55],
      [60, 64, 67],
    ]);
  });

  it('a tie takes effect exactly where the legacy sustains and the chord before is in the same octave', () => {
    fc.assert(
      fc.property(cardsInMixedOctaves, (cards) => {
        const schedule = legacy.parseChordPlayer(legacyChordsOf(cards), {
          selectedId: null,
          tempoBpm: 120,
        });
        const timeline = compile(sequenceOf(cards), chordKind);
        const tiedWhere = cards.map(
          (card, index) =>
            schedule.events[index]?.sustain === true && cards[index - 1]?.octave === card.octave,
        );

        expect(timeline.spans.map((span) => span.tied)).toEqual(tiedWhere);
        expect(timeline.spans.map((span) => span.tieIgnored)).toEqual(
          cards.map((card, index) => card.tie && tiedWhere[index] === false),
        );
      }),
      { numRuns: 300 },
    );
  });
});

describe('intended difference: rests exist', () => {
  it('"rest" makes a silent step; the legacy takes the word for noise and plays the chord', () => {
    const text = 'C maj 1/2 3 rest';
    const parsed = parseSequenceText(text, chordKind);

    expect(parsed.issues).toEqual([]);
    expect(parsed.drafts.map((draft) => draft.rest)).toEqual([true]);
    expect(legacyImport(text).cards).toEqual([
      { root: 'C', quality: 'maj', duration: '1/2', octave: 3, sustain: false },
    ]);
  });

  it('a tied rest is written with six words, which the legacy drops without a word', () => {
    const text = 'C maj 1/2 3; C maj 1/4 3 sus rest';
    const parsed = parseSequenceText(text, chordKind);

    expect(parsed.issues).toEqual([]);
    expect(parsed.drafts.map((draft) => [draft.tie, draft.rest])).toEqual([
      [false, false],
      [true, true],
    ]);
    expect(legacyImport(text)).toEqual({
      cards: [{ root: 'C', quality: 'maj', duration: '1/2', octave: 3, sustain: false }],
      log: [],
    });
  });

  it('a rest is an event without pitches and never extends the chord before it', () => {
    const steps: Step<ChordPayload>[] = [
      {
        id: 'a',
        duration: duration(1, 4),
        tie: false,
        rest: false,
        payload: chordKind.defaultPayload,
      },
      {
        id: 'b',
        duration: duration(1, 4),
        tie: true,
        rest: true,
        payload: chordKind.defaultPayload,
      },
    ];

    const timeline = compile({ id: 'q1', name: '1', steps }, chordKind);

    expect(timeline.events.map((event) => event.pitches)).toEqual([[48, 52, 55], []]);
    expect(timeline.spans.map((span) => span.tied)).toEqual([false, false]);
  });
});

describe('intended difference: an unknown word is reported, the legacy puts a default in its place', () => {
  const asWritten: LegacyCard = {
    root: 'D',
    quality: 'min7',
    duration: '1/4',
    octave: 2,
    sustain: false,
  };

  it.each([
    { word: 'X', text: 'X min7 1/4 2', legacyReads: { ...asWritten, root: 'C' } },
    { word: 'foo', text: 'D foo 1/4 2', legacyReads: { ...asWritten, quality: 'maj' } },
    { word: 'long', text: 'D min7 long 2', legacyReads: { ...asWritten, duration: '1/2' } },
    { word: '9', text: 'D min7 1/4 9', legacyReads: { ...asWritten, octave: 3 } },
  ])(
    '"$text": the legacy puts its default in place of "$word", the new core reports it',
    ({ word, text, legacyReads }) => {
      const imported = legacyImport(text);
      const parsed = coreImport(text);

      expect(imported.cards).toEqual([legacyReads]);
      expect(imported.log).toHaveLength(1);
      expect(parsed.cards).toEqual([]);
      expect(parsed.messages).toHaveLength(1);
      expect(parsed.messages[0]).toContain(`"${word}"`);
    },
  );
});

describe('intended difference: lower-case flat roots are read correctly', () => {
  it.each([
    { spelling: 'bb', root: 'A#' },
    { spelling: 'eb', root: 'D#' },
    { spelling: 'ab', root: 'G#' },
    { spelling: 'db', root: 'C#' },
    { spelling: 'gb', root: 'F#' },
    { spelling: 'b', root: 'B' },
  ])('"$spelling" is $root; the legacy falls back to C', ({ spelling, root }) => {
    const text = `${spelling} maj 1/2 3`;

    expect(coreImport(text)).toEqual({
      cards: [{ root, quality: 'maj', duration: '1/2', octave: 3, sustain: false }],
      messages: [],
    });
    expect(legacyImport(text)).toEqual({
      cards: [{ root: 'C', quality: 'maj', duration: '1/2', octave: 3, sustain: false }],
      log: ['Wrong chord root detected. Using default value.'],
    });
  });
});

describe('intended difference: no "{*Scale: none none*}" in front of the text', () => {
  const cards: Card[] = [
    { root: 0, quality: 'maj', duration: duration(1, 2), octave: 3, tie: false },
    { root: 5, quality: 'maj', duration: duration(1, 2), octave: 3, tie: true },
  ];

  it('the legacy always writes a scale comment, even when no scale is chosen; the new core writes none unless asked', () => {
    const exported = legacy.exportChords(legacyChordsOf(cards), NO_SCALE);
    const written = formatSequenceText(stepsOf(cards), chordKind);

    expect(exported).toBe('{*Scale: none none*} C maj 1/2 3; F maj 1/2 3 sus');
    expect(written).toBe('C maj 1/2 3; F maj 1/2 3 sus');
  });

  it('text that carries the legacy "none none" comment is still read, comment and all', () => {
    const exported = legacy.exportChords(legacyChordsOf(cards), NO_SCALE);

    expect(parseSequenceText(exported, chordKind)).toEqual({
      drafts: draftsOf(cards),
      comments: ['Scale: none none'],
      issues: [],
    });
  });
});

// ===========================================================================
// Part 3: further differences that follow from the specification
// ===========================================================================

describe('specified difference: more root spellings are understood', () => {
  it.each([
    { spelling: 'Cb', root: 'B' },
    { spelling: 'Fb', root: 'E' },
    { spelling: 'E#', root: 'F' },
    { spelling: 'C##', root: 'D' },
  ])('"$spelling" is $root; the legacy falls back to C', ({ spelling, root }) => {
    const text = `${spelling} maj 1/2 3`;

    expect(coreImport(text).cards.map((card) => card.root)).toEqual([root]);
    expect(legacyImport(text).cards.map((card) => card.root)).toEqual(['C']);
  });
});

describe('specified difference: text import is strict where the legacy guessed', () => {
  it('any duration is a length; the legacy turns a length off its ladder into 1/2', () => {
    const text = 'C maj 3/4 3; C maj 2/8 3';

    expect(coreImport(text).cards.map((card) => card.duration)).toEqual(['3/4', '1/4']);
    expect(legacyImport(text).cards.map((card) => card.duration)).toEqual(['1/2', '1/2']);
  });

  it('a length that is no whole number of ticks, or longer than 256 whole notes, is reported; the legacy turns it into 1/2', () => {
    const text = 'C maj 1/11 3; C maj 1/100000007 3; C maj 257 3';

    expect(coreImport(text).cards).toEqual([]);
    expect(coreImport(text).messages).toEqual([
      expect.stringContaining('"1/11"'),
      expect.stringContaining('"1/100000007"'),
      expect.stringContaining('"257"'),
    ]);
    expect(legacyImport(text).cards.map((card) => card.duration)).toEqual(['1/2', '1/2', '1/2']);
  });

  it('an entry with too few words is reported; the legacy drops it without a word', () => {
    const text = 'C maj 1/2; D min 1/4 3';

    expect(coreImport(text).cards.map((card) => card.root)).toEqual(['D']);
    expect(coreImport(text).messages).toHaveLength(1);
    expect(legacyImport(text)).toEqual({
      cards: [{ root: 'D', quality: 'min', duration: '1/4', octave: 3, sustain: false }],
      log: [],
    });
  });

  it('a fifth word that is no flag is reported; the legacy ignores the word and keeps the chord', () => {
    const text = 'D min 1/4 3 sustain';

    expect(coreImport(text).cards).toEqual([]);
    expect(coreImport(text).messages[0]).toContain('"sustain"');
    expect(legacyImport(text)).toEqual({
      cards: [{ root: 'D', quality: 'min', duration: '1/4', octave: 3, sustain: false }],
      log: [],
    });
  });

  it('"SUS" in capitals ties; the legacy only knows the lower-case word', () => {
    const text = 'D min 1/4 3; D min 1/4 3 SUS';

    expect(coreImport(text).cards.map((card) => card.sustain)).toEqual([false, true]);
    expect(legacyImport(text).cards.map((card) => card.sustain)).toEqual([false, false]);
  });

  it('an octave must be plain digits; the legacy reads "4x" and "2.9" with parseInt', () => {
    const text = 'D min 1/4 4x; D min 1/4 2.9';

    expect(coreImport(text).cards).toEqual([]);
    expect(coreImport(text).messages).toHaveLength(2);
    expect(legacyImport(text).cards.map((card) => card.octave)).toEqual([4, 2]);
  });

  it('every comment is removed; the legacy removes from the first "{*" to the last "*}" and loses the chords between', () => {
    const text = '{*Verse*} C maj 1/2 3; F maj 1/2 3; {*Chorus*} G maj 1/2 3';

    expect(coreImport(text).cards.map((card) => card.root)).toEqual(['C', 'F', 'G']);
    expect(parseSequenceText(text, chordKind).comments).toEqual(['Verse', 'Chorus']);
    expect(legacyImport(text).cards.map((card) => card.root)).toEqual(['G']);
  });

  it('a comment may span lines; the legacy then takes it for chords and drops the entry it touches', () => {
    const text = '{*Scale:\nC major*} C maj 1/2 3; F maj 1/2 3';

    expect(coreImport(text).cards.map((card) => card.root)).toEqual(['C', 'F']);
    expect(legacyImport(text).cards.map((card) => card.root)).toEqual(['F']);
  });
});

describe('specified difference: duplicating a step', () => {
  const text = 'C maj 1/4 3; C maj 1/4 3 sus; G dom7 1/2 3';
  const rootsAndTies = (cards: readonly LegacyCard[]): string[] =>
    cards.map((card) => (card.sustain ? `${card.root} sus` : card.root));

  it('duplicateStep puts the copy after its source and copies the tie; the legacy puts it last, without sustain', () => {
    const store = storeHolding(text);
    const tied = activeSequence(store.getState()).steps[1];
    dispatchAccepted(store, { type: 'duplicateStep', stepId: tied?.id ?? '' });

    const edited = legacy.editChords(text, [{ button: 'duplicate', index: 1 }]);

    expect(rootsAndTies(editedOnStore(store).cards)).toEqual(['C', 'C sus', 'C sus', 'G']);
    expect(rootsAndTies(edited.chords)).toEqual(['C', 'C sus', 'G', 'C']);
  });

  it('with placement "end" the copy is where the legacy puts it, still with its tie', () => {
    const store = storeHolding(text);
    const tied = activeSequence(store.getState()).steps[1];
    dispatchAccepted(store, { type: 'duplicateStep', stepId: tied?.id ?? '', placement: 'end' });

    expect(rootsAndTies(editedOnStore(store).cards)).toEqual(['C', 'C sus', 'G', 'C sus']);
  });
});

describe('specified difference: the tempo is checked and kept within 20 to 400 bpm', () => {
  it.each([
    { text: '92.5', legacyTempo: 92, tempo: 92.5 },
    { text: '10', legacyTempo: 10, tempo: 20 },
    { text: '1000', legacyTempo: 1000, tempo: 400 },
    { text: '120bpm', legacyTempo: 120, tempo: null },
    { text: 'fast', legacyTempo: null, tempo: null },
  ])(
    '"$text": the legacy plays at $legacyTempo (null is NaN), parseTempo gives $tempo',
    ({ text, legacyTempo, tempo }) => {
      expect(legacy.tempoFromField(text)).toBe(legacyTempo);
      expect(parseTempo(text)).toBe(tempo);
    },
  );
});

describe('specified difference: playback', () => {
  const tiedPair: Card[] = [
    { root: 0, quality: 'maj', duration: duration(1, 4), octave: 3, tie: false },
    { root: 0, quality: 'maj', duration: duration(1, 4), octave: 3, tie: true },
    { root: 7, quality: 'dom7', duration: duration(1, 2), octave: 3, tie: false },
  ];

  it('started on a tied chord, the rest of the note sounds at once; the legacy stays silent until the next chord', () => {
    const scenario: Scenario = { cards: tiedPair, selectedIndex: 1, tempoBpm: 120 };

    const legacyLoop = legacy.playOneLoop(legacyChordsOf(tiedPair), playOptionsOf(scenario));
    const loop = playCoreLoop(scenario);

    expect(legacyLoop.attacks.map((attack) => attack.at)).toEqual([0.5, 1.5]);
    expectSameAttacks(loop.attacks, [
      { at: 0, pitches: [48, 52, 55], seconds: 0.5 },
      ...attacksOfLegacy(legacyLoop),
    ]);
  });

  it('whenever playback starts on a tied chord, the new player adds the rest of that note and is otherwise the legacy', () => {
    const startsOnATiedChord = (scenario: Scenario): boolean =>
      scenario.selectedIndex !== null &&
      compile(sequenceOf(scenario.cards), chordKind).spans[scenario.selectedIndex]?.tied === true;

    fc.assert(
      fc.property(
        scenariosOf(fc.array(repetitiveCard, { minLength: 2, maxLength: 8 }))
          .map((scenario) => ({
            ...scenario,
            cards: scenario.cards.map((card) => ({ ...card, octave: 3, tie: true })),
          }))
          .filter(startsOnATiedChord),
        (scenario) => {
          const legacyLoop = legacy.playOneLoop(
            legacyChordsOf(scenario.cards),
            playOptionsOf(scenario),
          );
          const loop = playCoreLoop(scenario);
          const [remainder, ...others] = loop.attacks;

          expect(remainder?.at).toBe(0);
          expectSameAttacks(others, attacksOfLegacy(legacyLoop));
          expect(loop.highlighted).toEqual(legacyLoop.highlighted);
        },
      ),
    );
  });

  it('the selection stays where the user put it; the legacy moves it along with the highlight', () => {
    const scenario: Scenario = { cards: tiedPair, selectedIndex: 2, tempoBpm: 120 };

    const legacyLoop = legacy.playOneLoop(legacyChordsOf(tiedPair), playOptionsOf(scenario));
    const loop = playCoreLoop(scenario);

    expect(loop.highlighted).toEqual(legacyLoop.highlighted);
    expect(legacyLoop.selectedAfterwards).toBe(cardId(1));
    expect(loop.selectedAfterwards).toBe(cardId(2));
  });

  it('with nothing to play the new player stays stopped; the legacy flags itself as playing', () => {
    const scenario: Scenario = { cards: [], selectedIndex: null, tempoBpm: 120 };

    const legacyLoop = legacy.playOneLoop([], playOptionsOf(scenario));
    const loop = playCoreLoop(scenario);

    expect(legacyLoop.playingFlag).toBe(true);
    expect(legacyLoop.scheduledAt).toEqual([]);
    expect(loop.started).toBe(false);
    expect(loop.attacks).toEqual([]);
  });
});

// ===========================================================================
// Part 4: what the legacy, by replacing every length off its ladder, never met
// ===========================================================================

/** What becomes of a text that is imported into a fresh store and then played. */
function fateOf(text: string): string {
  const parsed = parseSequenceText(text, chordKind);
  const store = createStore(chordSequencerConfig());
  const outcome = store.dispatch({ type: 'replaceSteps', drafts: parsed.drafts });
  if (parsed.issues.length > 0 || outcome.error !== null) {
    return 'refused';
  }
  const player = createPlayer({
    store,
    transport: createFakeTransport(),
    sinks: [createRecordingSink()],
  });
  try {
    return player.play() ? 'plays' : 'stays stopped';
  } catch (error) {
    return `throws ${String(error)}`;
  }
}

/** The length of the only chord of a text, before and after one press of a length button. */
function lengthAroundPress(text: string, direction: 1 | -1): { before: number; after: number } {
  const store = storeHolding(text);
  const onlyStep = (): Step<ChordPayload> | undefined => activeSequence(store.getState()).steps[0];
  const lengthNow = (): number => {
    const step = onlyStep();
    return step === undefined ? Number.NaN : fractionToNumber(step.duration);
  };
  const before = lengthNow();
  dispatchAccepted(store, { type: 'stepDuration', stepId: onlyStep()?.id ?? '', direction });
  return { before, after: lengthNow() };
}

describe('lengths off the legacy ladder, which the legacy replaces with a half note', () => {
  const primes = [7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47];

  it.each([
    {
      lengths: 'two lengths with large denominators',
      text: 'C maj 1/100000007 3; F maj 1/100000037 3',
    },
    {
      lengths: 'twelve lengths with small prime denominators',
      text: primes.map((prime) => `C maj 1/${prime} 3`).join('; '),
    },
  ])('$lengths: the text is either refused or it plays, as it does in the legacy', ({ text }) => {
    const imported = legacy.importChords(text).chords;
    const legacyLoop = legacy.playOneLoop(imported, { selectedId: null, tempoBpm: 120 });

    expect(legacyLoop.attacks).toHaveLength(imported.length);
    expect(['refused', 'plays']).toContain(fateOf(text));
  });

  it('"longer" does not shorten a chord that is longer than every length on the ladder', () => {
    const { before, after } = lengthAroundPress('C maj 2 3', 1);

    expect(after).toBeGreaterThanOrEqual(before);
  });

  it('"shorter" does not lengthen a chord that is shorter than every length on the ladder', () => {
    const { before, after } = lengthAroundPress('C maj 1/64 3', -1);

    expect(after).toBeLessThanOrEqual(before);
  });
});
