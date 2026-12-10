/**
 * Integration tests for playback: compile.ts and player.ts on the real store.
 *
 * Unlike player.test.ts these run against the real store, the real chord and
 * note kinds, the fake transport and the recording sink together. The model
 * at the end checks the player against a second, independent reading of the
 * tie rules that works in whole ticks of 1/96 note.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isMidiNote } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';
import { createFakeTransport, type FakeTransport } from '../testing/fake-transport.ts';
import {
  createRecordingSink,
  type RecordingSink,
  type SinkEvent,
} from '../testing/recording-sink.ts';
import {
  TICKS_PER_WHOLE_NOTE as CORE_TICKS_PER_WHOLE_NOTE,
  type Duration,
  duration,
  durationLadder,
} from '../time/duration.ts';
import { activeSequence, findStep } from './commands.ts';
import { compile } from './compile.ts';
import { type ChordPayload, chordKind, chordSequencerConfig } from './kinds/chord.ts';
import { type NotePayload, noteKind, noteSequencerConfig } from './kinds/note.ts';
import { createPlayer } from './player.ts';
import { createStore } from './store.ts';
import type {
  Command,
  CommandOutcome,
  NoteSink,
  Player,
  PlayerState,
  Sequence,
  SequencerConfig,
  SequencerState,
  Step,
  StepDraft,
  StepId,
  StepKind,
  Store,
  TransportPort,
} from './types.ts';

// ---------------------------------------------------------------------------
// The rig: a player on the real store, the fake transport and a recording sink
// ---------------------------------------------------------------------------

type ScheduledCallback = (audioTime: number) => void;

interface Rig<P> {
  readonly config: SequencerConfig<P>;
  readonly store: Store<P>;
  readonly transport: FakeTransport;
  readonly sink: RecordingSink;
  readonly player: Player;
  readonly transposeSemitones: number;
  /** Every state the player has announced to its subscribers. */
  readonly announced: readonly PlayerState[];
  /** Callbacks of schedules the player has cleared: a transport must be free to deliver them late. */
  readonly staleCallbacks: readonly ScheduledCallback[];
}

/** Dispatches a command the test relies on; a rejection is a mistake in the test. */
function apply<P>(store: Store<P>, command: Command<P>): CommandOutcome<P> {
  const outcome = store.dispatch(command);
  if (outcome.error !== null) {
    throw new Error(`the test dispatched a command that was rejected: ${outcome.error}`);
  }
  return outcome;
}

/** Hands the fake transport to the player and keeps the callbacks of every schedule it clears. */
function rememberingClearedSchedules(
  fake: FakeTransport,
  stale: ScheduledCallback[],
): TransportPort {
  const current: ScheduledCallback[] = [];
  return {
    ...fake,
    schedule(wholeNotes, callback) {
      current.push(callback);
      fake.schedule(wholeNotes, callback);
    },
    clearSchedule() {
      stale.push(...current);
      current.length = 0;
      fake.clearSchedule();
    },
  };
}

/** At 240 bpm a whole note lasts exactly one second, so audio times read as whole notes. */
function createRig<P>(config: SequencerConfig<P>, transposeSemitones: number = 0): Rig<P> {
  const store = createStore(config);
  apply(store, { type: 'setTempo', bpm: 240 });
  const transport = createFakeTransport();
  const sink = createRecordingSink();
  const staleCallbacks: ScheduledCallback[] = [];
  const player = createPlayer({
    store,
    transport: rememberingClearedSchedules(transport, staleCallbacks),
    sinks: [sink],
    transposeSemitones,
  });
  const announced: PlayerState[] = [];
  player.subscribe((state) => announced.push(state));
  return {
    config,
    store,
    transport,
    sink,
    player,
    transposeSemitones,
    announced,
    staleCallbacks,
  };
}

function chordRig(transposeSemitones: number = 0): Rig<ChordPayload> {
  return createRig(chordSequencerConfig(), transposeSemitones);
}

interface StepFlags {
  readonly tie?: boolean;
  readonly rest?: boolean;
}

/** Appends a step to the active sequence and returns its id. */
function add<P>(store: Store<P>, payload: P, length: Duration, flags: StepFlags = {}): StepId {
  const outcome = apply(store, {
    type: 'appendStep',
    draft: { payload, duration: length, ...flags },
  });
  const [stepId] = outcome.createdStepIds;
  if (stepId === undefined) {
    throw new Error('appendStep reported no new step');
  }
  return stepId;
}

function on(pitches: readonly MidiNote[], audioTime: number): SinkEvent {
  return { type: 'on', pitches, audioTime };
}

function off(pitches: readonly MidiNote[], audioTime: number): SinkEvent {
  return { type: 'off', pitches, audioTime };
}

/** Runs an action and returns the sink calls it caused. */
function heardDuring(sink: RecordingSink, action: () => void): readonly SinkEvent[] {
  const before = sink.events.length;
  action();
  return sink.events.slice(before);
}

type Strike = readonly [pitches: readonly MidiNote[], wholeNotesAfterStart: number];

/** Plays the active sequence once from its start and returns what was struck, and when. */
function strikesOfOnePass<P>(rig: Rig<P>): readonly Strike[] {
  const startedAt = rig.transport.now();
  const heard = heardDuring(rig.sink, () => {
    expect(rig.player.play()).toBe(true);
    rig.transport.advance(rig.transport.loopLength);
    rig.player.stop();
  });
  return heard
    .filter((event) => event.type === 'on')
    .map((event) => [event.pitches, event.audioTime - startedAt]);
}

function playingState(player: Player): Extract<PlayerState, { status: 'playing' }> {
  const state = player.getState();
  if (state.status !== 'playing') {
    throw new Error('expected the player to be playing');
  }
  return state;
}

const SIXTEENTH = duration(1, 16);
const QUARTER = duration(1, 4);
const HALF = duration(1, 2);

const C_MAJOR: ChordPayload = { root: 0, quality: 'maj', octave: 3 };
const C_MAJOR_UP: ChordPayload = { root: 0, quality: 'maj', octave: 4 };
const F_MAJOR: ChordPayload = { root: 5, quality: 'maj', octave: 3 };
const G_MAJOR: ChordPayload = { root: 7, quality: 'maj', octave: 3 };

const C = chordKind.pitches(C_MAJOR);
const C_UP = chordKind.pitches(C_MAJOR_UP);
const F = chordKind.pitches(F_MAJOR);
const G = chordKind.pitches(G_MAJOR);

/** Long enough to reach a callback at the current position, short enough to stay in any step. */
const A_MOMENT = 1 / 1024;

// ---------------------------------------------------------------------------
// The tie rules, end to end
// ---------------------------------------------------------------------------

describe('the tie rules, from the store through the player to the sink', () => {
  it('rules 1 and 2: dragging a tied step away makes it an attack that keeps its flag, dragging it back restores the tie', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const tied = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    add(rig.store, F_MAJOR, QUARTER);

    expect(strikesOfOnePass(rig)).toEqual([
      [C, 0],
      [F, 0.5],
    ]);

    apply(rig.store, { type: 'moveStep', stepId: tied, toIndex: 2 });
    expect(findStep(rig.store.getState(), tied)?.tie).toBe(true);
    expect(strikesOfOnePass(rig)).toEqual([
      [C, 0],
      [F, 0.25],
      [C, 0.5],
    ]);

    apply(rig.store, { type: 'moveStep', stepId: tied, toIndex: 1 });
    expect(strikesOfOnePass(rig)).toEqual([
      [C, 0],
      [F, 0.5],
    ]);
  });

  it('rule 2: the same chord in another octave is not the same thing, so the tie does not merge', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    add(rig.store, C_MAJOR_UP, QUARTER, { tie: true });

    expect(strikesOfOnePass(rig)).toEqual([
      [C, 0],
      [C_UP, 0.25],
    ]);
  });

  it('rule 3: rests tie to rests whatever their chords, and never to or from a sounding step', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    add(rig.store, C_MAJOR, QUARTER, { rest: true, tie: true });
    add(rig.store, F_MAJOR, QUARTER, { rest: true, tie: true });
    add(rig.store, F_MAJOR, QUARTER, { tie: true });
    rig.player.play();

    rig.transport.advance(1);

    expect(rig.sink.events).toEqual([on(C, 0), off(C, 0.25), on(F, 0.75)]);
    expect(compile(activeSequence(rig.store.getState()), chordKind).events).toHaveLength(3);
  });

  it('rule 4: a tie on the first step does not reach back across the loop point', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, HALF, { tie: true });
    add(rig.store, C_MAJOR, HALF, { tie: true });
    rig.player.play();

    rig.transport.advance(1 + A_MOMENT);

    expect(rig.sink.events).toEqual([on(C, 0), off(C, 1), on(C, 1)]);
  });

  it('rule 5: starting on a tied continuation sounds the rest of the note once, at once', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const second = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    const third = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    add(rig.store, F_MAJOR, QUARTER);
    apply(rig.store, { type: 'selectStep', stepId: third });

    const atPlay = heardDuring(rig.sink, () => rig.player.play());
    const untilTheNextEvent = heardDuring(rig.sink, () => rig.transport.advance(0.25 + A_MOMENT));

    expect(atPlay).toEqual([on(C, 0)]);
    expect(rig.transport.position()).toBe(0.75 + A_MOMENT);
    expect(untilTheNextEvent).toEqual([off(C, 0.25), on(F, 0.25)]);
    expect(rig.announced).not.toContainEqual(expect.objectContaining({ playheadStepId: second }));
    expect(rig.store.getState().selectedStepId).toBe(third);
  });

  it('rule 5: starting on the head of a tied run leaves the attack to the schedule: one strike', () => {
    const rig = chordRig();
    const head = add(rig.store, C_MAJOR, QUARTER);
    add(rig.store, C_MAJOR, QUARTER, { tie: true });
    apply(rig.store, { type: 'selectStep', stepId: head });

    const atPlay = heardDuring(rig.sink, () => rig.player.play());
    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.375));

    expect(atPlay).toEqual([]);
    expect(afterwards).toEqual([on(C, 0)]);
  });

  it('rule 5 with single notes: the remainder of a held note sounds transposed', () => {
    const rig = createRig(noteSequencerConfig(), -9);
    add(rig.store, { pitch: 69 }, QUARTER);
    const continuation = add(rig.store, { pitch: 69 }, QUARTER, { tie: true });
    apply(rig.store, { type: 'selectStep', stepId: continuation });

    rig.player.play();

    expect(rig.sink.events).toEqual([on([60], 0)]);
  });

  it('rule 6: dragging the tied continuation away while its head sounds ends the note where the head ends', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const tied = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    add(rig.store, F_MAJOR, QUARTER);
    rig.player.play();
    rig.transport.advance(0.125);

    const atTheDrag = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'moveStep', stepId: tied, toIndex: 2 }),
    );
    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.5));

    expect(atTheDrag).toEqual([]);
    expect(rig.transport.position()).toBe(0.625);
    expect(afterwards).toEqual([off(C, 0.25), on(F, 0.25), off(F, 0.5), on(C, 0.5)]);
  });

  it('rule 6: dragging the tied continuation away while it is under the playhead takes the playhead and the ringing note along', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const tied = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    add(rig.store, F_MAJOR, QUARTER);
    rig.player.play();
    rig.transport.advance(0.375);

    const atTheDrag = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'moveStep', stepId: tied, toIndex: 2 }),
    );

    expect(atTheDrag).toEqual([]);
    expect(rig.sink.sounding()).toEqual(C);
    expect(rig.transport.position()).toBe(0.625);
    expect(playingState(rig.player)).toMatchObject({ playheadStepId: tied, eventIndex: 2 });

    // The note now ends with the dragged step, at the loop point, where the head attacks again.
    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.25));
    expect(afterwards).toEqual([off(C, 0.5), on(C, 0.5)]);
  });

  it('rule 6: dragging the step back behind its match while the head sounds lets the note ring on through it', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    add(rig.store, F_MAJOR, QUARTER);
    const tied = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    rig.player.play();
    rig.transport.advance(0.125);

    const atTheDrag = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'moveStep', stepId: tied, toIndex: 1 }),
    );
    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.5));

    expect(atTheDrag).toEqual([]);
    expect(afterwards).toEqual([off(C, 0.5), on(F, 0.5)]);
  });

  it('rule 6: untying the continuation under the playhead leaves its note ringing, without a new attack', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const tied = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    add(rig.store, F_MAJOR, QUARTER);
    rig.player.play();
    rig.transport.advance(0.375);

    const atTheEdit = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'setTie', stepId: tied, tie: false }),
    );

    expect(atTheEdit).toEqual([]);
    expect(playingState(rig.player)).toMatchObject({ playheadStepId: tied, eventIndex: 1 });

    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.25));
    expect(afterwards).toEqual([off(C, 0.5), on(F, 0.5)]);
  });

  it('rule 6: changing the head of a tied run under the playhead re-attacks it and frees the continuation', () => {
    const rig = chordRig();
    const head = add(rig.store, C_MAJOR, QUARTER);
    add(rig.store, C_MAJOR, QUARTER, { tie: true });
    rig.player.play();
    rig.transport.advance(0.125);

    const atTheEdit = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'setPayload', stepId: head, payload: F_MAJOR }),
    );
    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.25));

    expect(atTheEdit).toEqual([off(C, 0.125), on(F, 0.125)]);
    expect(afterwards).toEqual([off(F, 0.25), on(C, 0.25)]);
  });

  it('rule 7: a duplicate keeps the tie flag and lands right after the original, extending the note', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const tied = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    add(rig.store, F_MAJOR, QUARTER);

    const [copy] = apply(rig.store, { type: 'duplicateStep', stepId: tied }).createdStepIds;

    const steps = activeSequence(rig.store.getState()).steps;
    expect(steps.map((step) => step.id).indexOf(copy ?? '')).toBe(2);
    expect(steps[2]).toMatchObject({ tie: true, rest: false, payload: C_MAJOR, duration: QUARTER });
    expect(strikesOfOnePass(rig)).toEqual([
      [C, 0],
      [F, 0.75],
    ]);
  });

  it('rule 7: duplicating the tied step under the playhead lengthens the ringing note without a new attack', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const tied = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    add(rig.store, F_MAJOR, QUARTER);
    rig.player.play();
    rig.transport.advance(0.375);

    const atTheEdit = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'duplicateStep', stepId: tied }),
    );

    expect(atTheEdit).toEqual([]);
    expect(rig.transport.loopLength).toBe(1);
    expect(playingState(rig.player).playheadStepId).toBe(tied);

    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.5));
    expect(afterwards).toEqual([off(C, 0.75), on(F, 0.75)]);
  });

  it('rule 7: a duplicate appended at the end keeps its flag but attacks when the step before it differs', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const tied = add(rig.store, C_MAJOR, QUARTER, { tie: true });
    add(rig.store, F_MAJOR, QUARTER);

    apply(rig.store, { type: 'duplicateStep', stepId: tied, placement: 'end' });

    expect(activeSequence(rig.store.getState()).steps[3]).toMatchObject({ tie: true });
    expect(strikesOfOnePass(rig)).toEqual([
      [C, 0],
      [F, 0.5],
      [C, 0.75],
    ]);
  });

  it('rule 7: the duplicate of an untied step is an attack of its own', () => {
    const rig = chordRig();
    const only = add(rig.store, C_MAJOR, QUARTER);

    apply(rig.store, { type: 'duplicateStep', stepId: only });

    expect(strikesOfOnePass(rig)).toEqual([
      [C, 0],
      [C, 0.25],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Live edits through the real store
// ---------------------------------------------------------------------------

describe('editing through the store while playing', () => {
  /** C, F and G, a quarter each, with the clock stopped in the middle of F. */
  function playIntoTheSecondOfThree(): Rig<ChordPayload> & { readonly ids: readonly StepId[] } {
    const rig = chordRig();
    const ids = [
      add(rig.store, C_MAJOR, QUARTER),
      add(rig.store, F_MAJOR, QUARTER),
      add(rig.store, G_MAJOR, QUARTER),
    ];
    rig.player.play();
    rig.transport.advance(0.375);
    return { ...rig, ids };
  }

  it('the chord under the playhead is re-attacked with its new pitches', () => {
    const rig = playIntoTheSecondOfThree();
    const [, second] = rig.ids;

    const atTheEdit = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'setPayload', stepId: second ?? '', payload: C_MAJOR_UP }),
    );

    expect(atTheEdit).toEqual([off(F, 0.375), on(C_UP, 0.375)]);
    expect(playingState(rig.player)).toMatchObject({ playheadStepId: second, eventIndex: 1 });
    expect(rig.transport.position()).toBe(0.375);

    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.25));
    expect(afterwards).toEqual([off(C_UP, 0.5), on(G, 0.5)]);
  });

  it('an edit that leaves the chord under the playhead as it is does not touch the sound', () => {
    const rig = playIntoTheSecondOfThree();
    const [first, second, third] = rig.ids;

    const heard = heardDuring(rig.sink, () => {
      apply(rig.store, { type: 'setPayload', stepId: first ?? '', payload: G_MAJOR });
      apply(rig.store, { type: 'setDuration', stepId: third ?? '', duration: HALF });
      apply(rig.store, { type: 'renameSequence', sequenceId: 'q1', name: 'verse' });
      apply(rig.store, { type: 'selectStep', stepId: third ?? '' });
      apply(rig.store, { type: 'setTempo', bpm: 240 });
    });

    expect(heard).toEqual([]);
    expect(playingState(rig.player).playheadStepId).toBe(second);
    expect(rig.transport.position()).toBe(0.375);
  });

  it('deleting the step under the playhead silences it and strikes the step that takes its place once', () => {
    const rig = playIntoTheSecondOfThree();
    const [, second, third] = rig.ids;
    const announcedBefore = rig.announced.length;

    const atTheEdit = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'removeStep', stepId: second ?? '' }),
    );
    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(0.125));

    expect(atTheEdit).toEqual([off(F, 0.375)]);
    expect(afterwards).toEqual([on(G, 0.375)]);
    expect(playingState(rig.player)).toMatchObject({ playheadStepId: third, eventIndex: 1 });
    expect(rig.transport.loopLength).toBe(0.5);
    for (const state of rig.announced.slice(announcedBefore)) {
      expect(state).not.toMatchObject({ playheadStepId: second });
    }
  });

  it('deleting the last step of the loop under the playhead goes back to the first step', () => {
    const rig = playIntoTheSecondOfThree();
    const [first, , third] = rig.ids;
    rig.transport.advance(0.25);

    const atTheEdit = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'removeStep', stepId: third ?? '' }),
    );
    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(A_MOMENT));

    expect(atTheEdit).toEqual([off(G, 0.625)]);
    expect(afterwards).toEqual([on(C, 0.625)]);
    expect(playingState(rig.player).playheadStepId).toBe(first);
  });

  it.each([
    ['clearSteps', { type: 'clearSteps' }],
    ['replaceSteps with nothing', { type: 'replaceSteps', drafts: [] }],
    ['removeSequence on the only part', { type: 'removeSequence' }],
  ] as const)(
    'deleting everything with %s stops playback and silences the sink',
    (_name, command) => {
      const rig = playIntoTheSecondOfThree();

      apply(rig.store, command);

      expect(rig.player.getState()).toEqual({ status: 'stopped' });
      expect(rig.announced.at(-1)).toEqual({ status: 'stopped' });
      expect(rig.sink.events.at(-1)?.type).toBe('allOff');
      expect(rig.sink.sounding()).toEqual([]);
      expect(rig.transport.running).toBe(false);
      expect(rig.transport.scheduledPositions).toEqual([]);
    },
  );

  it('deleting the steps one by one stops playback with the last one, and playback can start again', () => {
    const rig = playIntoTheSecondOfThree();

    for (const stepId of rig.ids) {
      expect(rig.player.getState().status).toBe('playing');
      apply(rig.store, { type: 'removeStep', stepId });
    }

    expect(rig.player.getState()).toEqual({ status: 'stopped' });
    expect(rig.sink.sounding()).toEqual([]);
    expect(rig.player.play()).toBe(false);

    add(rig.store, G_MAJOR, QUARTER);
    expect(rig.player.play()).toBe(true);
    expect(heardDuring(rig.sink, () => rig.transport.advance(A_MOMENT))).toEqual([on(G, 0.375)]);
  });

  it('replacing every step in one batch keeps playing, from the step now at the same place', () => {
    const rig = playIntoTheSecondOfThree();

    const atTheEdit = heardDuring(rig.sink, () =>
      apply(rig.store, {
        type: 'batch',
        commands: [
          { type: 'clearSteps' },
          { type: 'appendStep', draft: { payload: G_MAJOR, duration: HALF } },
          { type: 'appendStep', draft: { payload: C_MAJOR, duration: HALF } },
        ],
      }),
    );
    const afterwards = heardDuring(rig.sink, () => rig.transport.advance(A_MOMENT));

    expect(rig.player.getState().status).toBe('playing');
    expect(rig.transport.position()).toBe(0.5 + A_MOMENT);
    expect(atTheEdit).toEqual([off(F, 0.375)]);
    expect(afterwards).toEqual([on(C, 0.375)]);
  });

  it('switching to a new part plays it from its start, switching back plays the first from its start', () => {
    const rig = playIntoTheSecondOfThree();
    const [first] = rig.ids;

    const atTheSwitch = heardDuring(rig.sink, () =>
      apply(rig.store, {
        type: 'addSequence',
        drafts: [
          { payload: G_MAJOR, duration: HALF },
          { payload: C_MAJOR, duration: HALF },
        ],
      }),
    );
    const inTheNewPart = heardDuring(rig.sink, () => rig.transport.advance(0.125));

    expect(atTheSwitch).toEqual([off(F, 0.375)]);
    expect(inTheNewPart).toEqual([on(G, 0.375)]);
    expect(rig.transport.loopLength).toBe(1);
    expect(playingState(rig.player).sequenceId).toBe(rig.store.getState().activeSequenceId);

    const atTheSwitchBack = heardDuring(rig.sink, () =>
      apply(rig.store, { type: 'selectSequence', sequenceId: 'q1' }),
    );
    const backInTheFirst = heardDuring(rig.sink, () => rig.transport.advance(A_MOMENT));

    expect(atTheSwitchBack).toEqual([off(G, 0.5)]);
    expect(backInTheFirst).toEqual([on(C, 0.5)]);
    expect(playingState(rig.player)).toMatchObject({ sequenceId: 'q1', playheadStepId: first });
    expect(rig.transport.loopLength).toBe(0.75);
  });

  it('removing the playing part carries on with the part that takes its place', () => {
    const rig = playIntoTheSecondOfThree();
    apply(rig.store, { type: 'addSequence', drafts: [{ payload: G_MAJOR, duration: HALF }] });
    apply(rig.store, { type: 'selectSequence', sequenceId: 'q1' });
    rig.transport.advance(0.125);

    const heard = heardDuring(rig.sink, () => {
      apply(rig.store, { type: 'removeSequence' });
      rig.transport.advance(A_MOMENT);
    });

    expect(rig.store.getState().sequences).toHaveLength(1);
    expect(playingState(rig.player).sequenceId).toBe(rig.store.getState().activeSequenceId);
    expect(heard.filter((event) => event.type === 'on')).toEqual([on(G, 0.5)]);
  });

  it('switching to an empty part stops playback', () => {
    const rig = playIntoTheSecondOfThree();

    apply(rig.store, { type: 'addSequence' });

    expect(rig.player.getState()).toEqual({ status: 'stopped' });
    expect(rig.sink.sounding()).toEqual([]);
    expect(rig.transport.running).toBe(false);
  });

  it('copying the playing part restarts in the copy without leaving the playhead on a step of the original', () => {
    const rig = playIntoTheSecondOfThree();

    apply(rig.store, { type: 'duplicateSequence' });

    const copy = activeSequence(rig.store.getState());
    expect(playingState(rig.player)).toMatchObject({
      sequenceId: copy.id,
      playheadStepId: copy.steps[0]?.id,
    });
    expect(rig.transport.position()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Stopping from inside a scheduled callback
// ---------------------------------------------------------------------------

describe('stop() during a scheduled callback', () => {
  it('called by a listener as the playhead arrives: the step that just started is silenced and nothing follows', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const second = add(rig.store, F_MAJOR, QUARTER);
    add(rig.store, G_MAJOR, QUARTER);
    rig.player.subscribe((state) => {
      if (state.status === 'playing' && state.playheadStepId === second) {
        rig.player.stop();
      }
    });
    rig.player.play();

    rig.transport.advance(2);

    expect(rig.sink.events.map((event) => event.type)).toEqual(['on', 'off', 'on', 'allOff']);
    expect(rig.sink.sounding()).toEqual([]);
    expect(rig.player.getState()).toEqual({ status: 'stopped' });
    expect(rig.transport.running).toBe(false);
    expect(rig.transport.position()).toBe(0.25);
    expect(rig.transport.scheduledPositions).toEqual([]);
  });

  it('called by a sink while it is being told to sound: no sink is left with a note on', () => {
    const store = createStore(chordSequencerConfig());
    add(store, C_MAJOR, QUARTER);
    add(store, F_MAJOR, QUARTER);
    const transport = createFakeTransport();
    const first = createRecordingSink();
    const second = createRecordingSink();
    const players: Player[] = [];
    /** An output that gives up on the second chord, the way a lost MIDI port would. */
    const failingOutput: NoteSink = {
      ...first,
      noteOn(pitches, audioTime) {
        first.noteOn(pitches, audioTime);
        if (pitches[0] === F[0]) {
          players[0]?.stop();
        }
      },
    };
    const player = createPlayer({ store, transport, sinks: [failingOutput, second] });
    players.push(player);
    player.play();

    transport.advance(0.375);

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(second.events.at(-1)?.type).toBe('allOff');
    expect(second.sounding()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Listeners
// ---------------------------------------------------------------------------

describe('listeners', () => {
  it('a listener that throws leaves play() and stop() with a consistent player', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    rig.player.subscribe(() => {
      throw new Error('the view broke');
    });

    expect(() => rig.player.play()).toThrow('the view broke');
    expect(rig.player.getState().status).toBe('playing');
    expect(rig.transport.running).toBe(true);

    expect(() => rig.transport.advance(A_MOMENT)).toThrow('the view broke');
    expect(rig.sink.sounding()).toEqual(C);

    expect(() => rig.player.stop()).toThrow('the view broke');
    expect(rig.player.getState()).toEqual({ status: 'stopped' });
    expect(rig.transport.running).toBe(false);
    expect(rig.sink.sounding()).toEqual([]);
  });

  it('every listener hears the states in the order they happened, also when an earlier listener stops the player', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    /** A guard that refuses playback, e.g. while a dialog is open. */
    rig.player.subscribe((state) => {
      if (state.status === 'playing') {
        rig.player.stop();
      }
    });
    const heardByAView: PlayerState[] = [];
    rig.player.subscribe((state) => heardByAView.push(state));

    rig.player.play();

    expect(rig.player.getState()).toEqual({ status: 'stopped' });
    expect(heardByAView.at(-1)).toEqual({ status: 'stopped' });
  });

  it('once a listener has removed the step under the playhead, a later listener hears that step only before the one that took its place', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const second = add(rig.store, F_MAJOR, QUARTER);
    const third = add(rig.store, G_MAJOR, QUARTER);
    let removed = false;
    rig.player.subscribe((state) => {
      if (state.status === 'playing' && state.playheadStepId === second && !removed) {
        removed = true;
        apply(rig.store, { type: 'removeStep', stepId: second });
      }
    });
    const playheadsHeardByAView: (StepId | null)[] = [];
    rig.player.subscribe((state) => {
      playheadsHeardByAView.push(state.status === 'playing' ? state.playheadStepId : null);
    });
    rig.player.play();

    rig.transport.advance(0.25 + A_MOMENT);

    // The view is told of the arrival on the second step, which is already under way
    // when the first listener removes it, and then of the third: in order, the
    // latest last. Before the fix it heard the third step first and the removed one last.
    expect(playingState(rig.player).playheadStepId).toBe(third);
    expect(playheadsHeardByAView.at(-1)).toBe(third);
    expect(playheadsHeardByAView.lastIndexOf(second)).toBeLessThan(
      playheadsHeardByAView.indexOf(third),
    );
  });

  it('dispose() detaches the player for good even when a listener throws on the final "stopped"', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    rig.player.subscribe((state) => {
      if (state.status === 'stopped') {
        throw new Error('the view is gone');
      }
    });
    rig.player.play();

    expect(() => rig.player.dispose()).toThrow('the view is gone');

    expect(rig.player.play()).toBe(false);
    expect(rig.transport.running).toBe(false);
  });

  it('dispose() ends playback for good even when a listener restarts it on every stop', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    rig.player.subscribe((state) => {
      if (state.status === 'stopped') {
        rig.player.play();
      }
    });
    rig.player.play();

    rig.player.dispose();

    expect(rig.player.getState()).toEqual({ status: 'stopped' });
    expect(rig.transport.running).toBe(false);
  });

  it('play() from a store listener is not undone by the notification of an older, empty state', () => {
    const store = createStore(chordSequencerConfig());
    const transport = createFakeTransport();
    const players: Player[] = [];
    /** A view created before the player: when the part is emptied it loads a chord and plays it. */
    store.subscribe((state) => {
      if (activeSequence(state).steps.length === 0) {
        add(store, C_MAJOR, QUARTER);
        players[0]?.play();
      }
    });
    const player = createPlayer({ store, transport, sinks: [createRecordingSink()] });
    players.push(player);
    add(store, F_MAJOR, QUARTER);

    apply(store, { type: 'clearSteps' });

    expect(activeSequence(store.getState()).steps).toHaveLength(1);
    expect(player.getState().status).toBe('playing');
    expect(transport.running).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Exact boundaries
// ---------------------------------------------------------------------------

describe('edits made exactly on a step boundary', () => {
  it('when the transport stands on the next step and has not played it yet, any edit still strikes it once', () => {
    const commands: readonly ((ids: readonly StepId[]) => Command<ChordPayload>)[] = [
      () => ({ type: 'renameSequence', sequenceId: 'q1', name: 'renamed' }),
      ([first]) => ({ type: 'setPayload', stepId: first ?? '', payload: G_MAJOR }),
      ([, second]) => ({ type: 'setPayload', stepId: second ?? '', payload: G_MAJOR }),
      ([, second]) => ({ type: 'setDuration', stepId: second ?? '', duration: HALF }),
      ([first]) => ({ type: 'setDuration', stepId: first ?? '', duration: SIXTEENTH }),
      ([first]) => ({ type: 'removeStep', stepId: first ?? '' }),
      ([, second]) => ({ type: 'moveStep', stepId: second ?? '', toIndex: 0 }),
      ([, second]) => ({ type: 'duplicateStep', stepId: second ?? '' }),
      ([, , third]) => ({ type: 'toggleRest', stepId: third ?? '' }),
    ];
    for (const command of commands) {
      const rig = chordRig();
      const ids = [
        add(rig.store, C_MAJOR, QUARTER),
        add(rig.store, F_MAJOR, QUARTER),
        add(rig.store, C_MAJOR_UP, QUARTER),
      ];
      rig.player.play();
      rig.transport.advance(0.25);
      expect(rig.sink.sounding()).toEqual(C);

      const heard = heardDuring(rig.sink, () => {
        apply(rig.store, command(ids));
        rig.transport.advance(A_MOMENT);
      });

      const strikes = heard.filter((event) => event.type === 'on');
      expect(strikes, JSON.stringify(command(ids))).toHaveLength(1);
      expect(rig.sink.sounding()).toEqual(strikes[0]?.pitches);
    }
  });

  it('an edit made by a listener the moment a step starts does not strike that step twice', () => {
    const rig = chordRig();
    add(rig.store, C_MAJOR, QUARTER);
    const second = add(rig.store, F_MAJOR, QUARTER);
    const third = add(rig.store, G_MAJOR, QUARTER);
    let edited = false;
    rig.player.subscribe((state) => {
      if (state.status === 'playing' && state.playheadStepId === second && !edited) {
        edited = true;
        apply(rig.store, { type: 'setDuration', stepId: third, duration: HALF });
      }
    });
    rig.player.play();

    rig.transport.advance(0.375);

    expect(rig.sink.events).toEqual([on(C, 0), off(C, 0.25), on(F, 0.25)]);
  });
});

describe('positions that floating point cannot hit exactly', () => {
  it('an edit made when six equal advances have brought the transport onto a triplet step strikes that step once', () => {
    const rig = chordRig();
    const tripletQuarter = duration(1, 6);
    add(rig.store, C_MAJOR, tripletQuarter);
    add(rig.store, F_MAJOR, tripletQuarter);
    add(rig.store, G_MAJOR, tripletQuarter);
    rig.player.play();
    for (let part = 0; part < 6; part += 1) {
      rig.transport.advance(1 / 36);
    }
    // The six parts add up to the start of the second step, give or take the last binary digit.
    expect(rig.transport.position()).toBeCloseTo(1 / 6, 12);

    apply(rig.store, { type: 'renameSequence', sequenceId: 'q1', name: 'verse' });
    rig.transport.advance(A_MOMENT);

    expect(rig.sink.events.map((event) => [event.type, event.pitches])).toEqual([
      ['on', C],
      ['off', C],
      ['on', F],
    ]);
  });
});

// ---------------------------------------------------------------------------
// A transport that calls back ahead of time
// ---------------------------------------------------------------------------

interface LookAheadTransport {
  readonly port: TransportPort;
  /** Moves the clock: the position in whole notes and, at 240 bpm, the same audio time in seconds. */
  moveTo(wholeNotes: number): void;
  /** Runs the callbacks scheduled at a position, telling them the audio time at which it will be reached. */
  callBack(position: number, audioTime: number): void;
}

/**
 * A transport cranked by hand that, like a look-ahead scheduler, may run a
 * callback before the audio clock reaches its time. Playhead moves handed to
 * atAudioTime are dropped: the views are not what these tests look at.
 */
function createLookAheadTransport(): LookAheadTransport {
  let clock = 0;
  let schedule: { readonly position: number; readonly callback: ScheduledCallback }[] = [];

  return {
    port: {
      setTempo: () => {},
      setLoopLength: () => {},
      seek: (wholeNotes) => {
        clock = wholeNotes;
      },
      position: () => clock,
      now: () => clock,
      schedule: (position, callback) => {
        schedule.push({ position, callback });
      },
      clearSchedule: () => {
        schedule = [];
      },
      start: () => {},
      stop: () => {},
      atAudioTime: () => {},
    },
    moveTo(wholeNotes) {
      clock = wholeNotes;
    },
    callBack(position, audioTime) {
      for (const scheduled of schedule.filter((each) => each.position === position)) {
        scheduled.callback(audioTime);
      }
    },
  };
}

describe('a transport that calls back ahead of the audio time, as TransportPort allows', () => {
  it('an edit elsewhere, made after the next chord was queued, does not strike the chord under the playhead again', () => {
    const store = createStore(chordSequencerConfig());
    add(store, C_MAJOR, QUARTER);
    add(store, F_MAJOR, QUARTER);
    const third = add(store, G_MAJOR, QUARTER);
    const sink = createRecordingSink();
    const transport = createLookAheadTransport();
    const player = createPlayer({ store, transport: transport.port, sinks: [sink] });
    player.play();
    transport.callBack(0, 0);
    // A twentieth of a whole note before the second chord is due, the transport hands it over.
    transport.moveTo(0.2);
    transport.callBack(0.25, 0.25);
    expect(sink.events).toEqual([on(C, 0), off(C, 0.25), on(F, 0.25)]);

    // The playhead is still inside the first chord when the user lengthens the third.
    transport.moveTo(0.22);
    const heard = heardDuring(sink, () =>
      apply(store, { type: 'setDuration', stepId: third, duration: HALF }),
    );

    // Nothing is struck before the second chord is due: the first one is sounding as it should.
    expect(heard.filter((event) => event.type === 'on' && event.audioTime < 0.25)).toEqual([]);
  });

  interface EarlyHandOver {
    readonly store: Store<ChordPayload>;
    readonly sink: RecordingSink;
    readonly transport: LookAheadTransport;
    readonly ids: readonly StepId[];
  }

  /**
   * C, F and G, a quarter each. At 0.2 the transport hands over F for the audio
   * time 0.25, and the clock then stands at 0.22: C sounds, F is queued.
   */
  function handTheSecondChordOverEarly(): EarlyHandOver {
    const store = createStore(chordSequencerConfig());
    const ids = [
      add(store, C_MAJOR, QUARTER),
      add(store, F_MAJOR, QUARTER),
      add(store, G_MAJOR, QUARTER),
    ];
    const sink = createRecordingSink();
    const transport = createLookAheadTransport();
    const player = createPlayer({ store, transport: transport.port, sinks: [sink] });
    player.play();
    transport.callBack(0, 0);
    transport.moveTo(0.2);
    transport.callBack(0.25, 0.25);
    transport.moveTo(0.22);
    return { store, sink, transport, ids };
  }

  it('an edit elsewhere sends the sinks nothing, and the queued chord handed over again is not struck twice', () => {
    const { store, sink, transport, ids } = handTheSecondChordOverEarly();

    apply(store, { type: 'setDuration', stepId: ids[2] ?? '', duration: HALF });
    // The new schedule holds the second chord too, and the transport hands it over once more.
    transport.callBack(0.25, 0.25);

    expect(sink.events).toEqual([on(C, 0), off(C, 0.25), on(F, 0.25)]);
  });

  it('an edit of the queued chord replaces it at the time it was queued for', () => {
    const { store, sink, transport, ids } = handTheSecondChordOverEarly();

    const atTheEdit = heardDuring(sink, () =>
      apply(store, { type: 'setPayload', stepId: ids[1] ?? '', payload: G_MAJOR }),
    );
    const handedOverAgain = heardDuring(sink, () => transport.callBack(0.25, 0.25));

    expect(atTheEdit).toEqual([]);
    expect(handedOverAgain).toEqual([off(F, 0.25), on(G, 0.25)]);
    expect(sink.sounding()).toEqual(G);
  });

  it('a queued chord that is removed gives way to the chord that takes its place, never earlier than it was queued for', () => {
    const { store, sink, transport, ids } = handTheSecondChordOverEarly();

    const atTheEdit = heardDuring(sink, () =>
      apply(store, { type: 'removeStep', stepId: ids[1] ?? '' }),
    );
    // The third chord now starts where the second did; its callback names a slightly earlier time.
    const handedOver = heardDuring(sink, () => transport.callBack(0.25, 0.24));

    expect(atTheEdit).toEqual([]);
    expect(handedOver).toEqual([off(F, 0.25), on(G, 0.25)]);
    expect(sink.sounding()).toEqual(G);
  });

  it('keeps the place in the chord that sounds when a later chord is already queued', () => {
    const { store, transport, ids } = handTheSecondChordOverEarly();

    apply(store, { type: 'setDuration', stepId: ids[2] ?? '', duration: HALF });

    expect(transport.port.position()).toBe(0.22);
  });
});

// ---------------------------------------------------------------------------
// Sinks that fail
// ---------------------------------------------------------------------------

describe('a sink that throws', () => {
  it('does not leave a note hanging on the other sinks', () => {
    const store = createStore(chordSequencerConfig());
    apply(store, { type: 'setTempo', bpm: 240 });
    add(store, C_MAJOR, QUARTER);
    add(store, F_MAJOR, QUARTER);
    add(store, G_MAJOR, QUARTER);
    const transport = createFakeTransport();
    const healthy = createRecordingSink();
    /** An output that fails once, on the second chord. */
    const flaky: NoteSink = {
      noteOn(pitches) {
        if (pitches[0] === F[0]) {
          throw new Error('the port is closed');
        }
      },
      noteOff: () => {},
      allNotesOff: () => {},
    };
    const player = createPlayer({ store, transport, sinks: [healthy, flaky] });
    player.play();

    expect(() => transport.advance(0.375)).toThrow('the port is closed');
    transport.advance(0.375);

    expect(transport.position()).toBe(0.625);
    expect(healthy.sounding()).toEqual(G);
  });
});

// ---------------------------------------------------------------------------
// The compiler on what the store lets through
// ---------------------------------------------------------------------------

describe('compile', () => {
  it('compiles whatever the text format and the store accept, also two steps of the shortest length there is', () => {
    const rig = createRig(noteSequencerConfig());
    for (const noteName of ['C4', 'D4']) {
      const parsed = noteKind.textCodec.parseEntry([noteName, `1/${CORE_TICKS_PER_WHOLE_NOTE}`]);
      if (!parsed.ok) {
        throw new Error(parsed.message);
      }
      apply(rig.store, { type: 'appendStep', draft: parsed.value });
    }
    const sequence = activeSequence(rig.store.getState());

    expect(() => compile(sequence, noteKind)).not.toThrow();
    expect(rig.player.play()).toBe(true);
  });

  it('is never handed lengths whose sum cannot be kept exact: the text format and the store refuse them', () => {
    const rig = createRig(noteSequencerConfig());
    const tooFine = { num: 1, den: 100_000_000 };

    // This test first asked for two such steps to compile. They cannot: lengths off the
    // tick grid add up to fractions no safe integer holds, so they are refused at the door.
    expect(noteKind.textCodec.parseEntry(['C4', '1/100000000'])).toMatchObject({ ok: false });
    const outcome = rig.store.dispatch({
      type: 'appendStep',
      draft: { payload: { pitch: 60 }, duration: tooFine },
    });

    expect(outcome.error).not.toBeNull();
    expect(activeSequence(rig.store.getState()).steps).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The model: a second reading of the tie rules, in whole ticks
// ---------------------------------------------------------------------------

/** Every length the model uses is a whole number of these. */
const TICKS_PER_WHOLE_NOTE = 96;

/** How far the fake transport's own tolerance of 1e-9 lets a position sit from the point it stands for. */
const FAKE_TRANSPORT_SLACK = 2e-9;

interface Stretch {
  readonly startTicks: number;
  readonly endTicks: number;
}

interface ExpectedStep extends Stretch {
  readonly id: StepId;
  readonly eventIndex: number;
}

interface ExpectedEvent extends Stretch {
  /** What the sink should sound: transposed, inside the MIDI range, lowest first. */
  readonly pitches: readonly MidiNote[];
}

interface Layout {
  readonly steps: readonly ExpectedStep[];
  readonly events: readonly ExpectedEvent[];
  readonly totalTicks: number;
}

function ticksOf(length: Duration): number {
  const ticks = (length.num * TICKS_PER_WHOLE_NOTE) / length.den;
  if (!Number.isInteger(ticks)) {
    throw new Error(`the model only knows lengths on a 1/96 grid, got ${length.num}/${length.den}`);
  }
  return ticks;
}

function wholeNotesOf(ticks: number): number {
  return ticks / TICKS_PER_WHOLE_NOTE;
}

function ascending(numbers: readonly number[]): readonly number[] {
  return [...numbers].sort((a, b) => a - b);
}

function heardPitches(
  pitches: readonly MidiNote[],
  transposeSemitones: number,
): readonly MidiNote[] {
  return ascending(pitches.map((pitch) => pitch + transposeSemitones).filter(isMidiNote));
}

function continuesTheStepBefore<P>(
  step: Step<P>,
  before: Step<P> | undefined,
  kind: StepKind<P>,
): boolean {
  if (!step.tie || before === undefined || step.rest !== before.rest) {
    return false;
  }
  return step.rest || kind.equals(before.payload, step.payload);
}

function layoutOf<P>(sequence: Sequence<P>, kind: StepKind<P>, transposeSemitones: number): Layout {
  const steps: ExpectedStep[] = [];
  const events: { startTicks: number; endTicks: number; pitches: readonly MidiNote[] }[] = [];
  let position = 0;
  sequence.steps.forEach((step, index) => {
    const end = position + ticksOf(step.duration);
    const run = continuesTheStepBefore(step, sequence.steps[index - 1], kind)
      ? events.at(-1)
      : undefined;
    if (run === undefined) {
      const pitches = step.rest ? [] : heardPitches(kind.pitches(step.payload), transposeSemitones);
      events.push({ startTicks: position, endTicks: end, pitches });
    } else {
      run.endTicks = end;
    }
    steps.push({ id: step.id, startTicks: position, endTicks: end, eventIndex: events.length - 1 });
    position = end;
  });
  return { steps, events, totalTicks: position };
}

function wrappedIntoLoop(position: number, layout: Layout): number {
  const total = wholeNotesOf(layout.totalTicks);
  const remainder = position % total;
  return remainder < 0 ? remainder + total : remainder;
}

/** What covers the point that is about to be played. */
function covering<T extends Stretch>(stretches: readonly T[], layout: Layout, position: number): T {
  const point = wrappedIntoLoop(position, layout);
  const found = stretches.find(
    (each) => wholeNotesOf(each.startTicks) <= point && point < wholeNotesOf(each.endTicks),
  );
  if (found === undefined) {
    throw new Error(`the model finds nothing at ${position}`);
  }
  return found;
}

/** What covers the point that was played last, an instant before the position. */
function coveringJustBefore<T extends Stretch>(
  stretches: readonly T[],
  layout: Layout,
  position: number,
): T {
  const wrapped = wrappedIntoLoop(position, layout);
  const point = wrapped === 0 ? wholeNotesOf(layout.totalTicks) : wrapped;
  const found = stretches.find(
    (each) => wholeNotesOf(each.startTicks) < point && point <= wholeNotesOf(each.endTicks),
  );
  if (found === undefined) {
    throw new Error(`the model finds nothing just before ${position}`);
  }
  return found;
}

// ---------------------------------------------------------------------------
// The model: actions
// ---------------------------------------------------------------------------

type Action<P> =
  | { readonly type: 'play' }
  | { readonly type: 'stop' }
  | { readonly type: 'toggle' }
  | { readonly type: 'advance'; readonly wholeNotes: number }
  | { readonly type: 'deliverStaleCallbacks' }
  | { readonly type: 'append'; readonly draft: StepDraft<P> }
  | { readonly type: 'insert'; readonly draft: StepDraft<P>; readonly after: number | null }
  | { readonly type: 'remove'; readonly pick: number }
  | { readonly type: 'move'; readonly pick: number; readonly toIndex: number }
  | { readonly type: 'duplicate'; readonly pick: number; readonly placement: 'after' | 'end' }
  | { readonly type: 'setPayload'; readonly pick: number; readonly payload: P }
  | { readonly type: 'setDuration'; readonly pick: number; readonly duration: Duration }
  | { readonly type: 'stepDuration'; readonly pick: number; readonly direction: 1 | -1 }
  | { readonly type: 'toggleTie'; readonly pick: number }
  | { readonly type: 'toggleRest'; readonly pick: number }
  | { readonly type: 'clear' }
  | { readonly type: 'replace'; readonly drafts: readonly StepDraft<P>[] }
  | { readonly type: 'replaceInOneBatch'; readonly drafts: readonly StepDraft<P>[] }
  | { readonly type: 'select'; readonly pick: number | null }
  | { readonly type: 'setTempo'; readonly bpm: number }
  | { readonly type: 'addPart'; readonly drafts: readonly StepDraft<P>[] }
  | { readonly type: 'duplicatePart' }
  | { readonly type: 'removePart'; readonly pick: number }
  | { readonly type: 'selectPart'; readonly pick: number }
  | { readonly type: 'renamePart'; readonly name: string };

type PlaybackAction = Extract<
  Action<never>,
  { type: 'play' | 'stop' | 'toggle' | 'advance' | 'deliverStaleCallbacks' }
>;

type EditAction<P> = Exclude<Action<P>, PlaybackAction>;

function isPlaybackAction<P>(action: Action<P>): action is PlaybackAction {
  return (
    action.type === 'play' ||
    action.type === 'stop' ||
    action.type === 'toggle' ||
    action.type === 'advance' ||
    action.type === 'deliverStaleCallbacks'
  );
}

/** The command an edit stands for in the given state; null when it picks a step and there is none. */
function commandFor<P>(action: EditAction<P>, state: SequencerState<P>): Command<P> | null {
  const { steps } = activeSequence(state);
  const stepAt = (pick: number): StepId | null => steps[pick % (steps.length || 1)]?.id ?? null;
  const onStep = (pick: number, build: (stepId: StepId) => Command<P>): Command<P> | null => {
    const stepId = stepAt(pick);
    return stepId === null ? null : build(stepId);
  };
  const partAt = (pick: number): string =>
    state.sequences[pick % state.sequences.length]?.id ?? state.activeSequenceId;

  switch (action.type) {
    case 'append':
      return { type: 'appendStep', draft: action.draft };
    case 'insert':
      return {
        type: 'insertStep',
        draft: action.draft,
        afterStepId: action.after === null ? null : stepAt(action.after),
      };
    case 'remove':
      return onStep(action.pick, (stepId) => ({ type: 'removeStep', stepId }));
    case 'move':
      return onStep(action.pick, (stepId) => ({
        type: 'moveStep',
        stepId,
        toIndex: action.toIndex,
      }));
    case 'duplicate':
      return onStep(action.pick, (stepId) => ({
        type: 'duplicateStep',
        stepId,
        placement: action.placement,
      }));
    case 'setPayload':
      return onStep(action.pick, (stepId) => ({
        type: 'setPayload',
        stepId,
        payload: action.payload,
      }));
    case 'setDuration':
      return onStep(action.pick, (stepId) => ({
        type: 'setDuration',
        stepId,
        duration: action.duration,
      }));
    case 'stepDuration':
      return onStep(action.pick, (stepId) => ({
        type: 'stepDuration',
        stepId,
        direction: action.direction,
      }));
    case 'toggleTie':
      return onStep(action.pick, (stepId) => ({ type: 'toggleTie', stepId }));
    case 'toggleRest':
      return onStep(action.pick, (stepId) => ({ type: 'toggleRest', stepId }));
    case 'clear':
      return { type: 'clearSteps' };
    case 'replace':
      return { type: 'replaceSteps', drafts: action.drafts };
    case 'replaceInOneBatch':
      return {
        type: 'batch',
        commands: [
          { type: 'clearSteps' },
          ...action.drafts.map((draft): Command<P> => ({ type: 'appendStep', draft })),
        ],
      };
    case 'select':
      return { type: 'selectStep', stepId: action.pick === null ? null : stepAt(action.pick) };
    case 'setTempo':
      return { type: 'setTempo', bpm: action.bpm };
    case 'addPart':
      return { type: 'addSequence', drafts: action.drafts };
    case 'duplicatePart':
      return { type: 'duplicateSequence' };
    case 'removePart':
      return { type: 'removeSequence', sequenceId: partAt(action.pick) };
    case 'selectPart':
      return { type: 'selectSequence', sequenceId: partAt(action.pick) };
    case 'renamePart':
      return { type: 'renameSequence', sequenceId: state.activeSequenceId, name: action.name };
  }
}

/** What one kind of sequencer is exercised with. */
interface Vocabulary<P> {
  readonly config: SequencerConfig<P>;
  readonly payloads: fc.Arbitrary<P>;
  readonly lengths: readonly Duration[];
  readonly advances: fc.Arbitrary<number>;
  readonly transpositions: readonly number[];
  /**
   * How near a step boundary the fake transport may count the position as on
   * either side of it. Zero when every position in play is exact in floating
   * point, so that the model can insist on one answer.
   */
  readonly boundaryTolerance: number;
}

interface Scenario<P> {
  readonly transposeSemitones: number;
  readonly firstSteps: readonly StepDraft<P>[];
  readonly actions: readonly Action<P>[];
}

function draftArbitrary<P>(vocabulary: Vocabulary<P>): fc.Arbitrary<StepDraft<P>> {
  return fc.record({
    payload: vocabulary.payloads,
    duration: fc.constantFrom(...vocabulary.lengths),
    tie: fc.boolean(),
    rest: fc.constantFrom(false, false, false, true),
  });
}

function actionArbitrary<P>(vocabulary: Vocabulary<P>): fc.Arbitrary<Action<P>> {
  const draft = draftArbitrary(vocabulary);
  const drafts = fc.array(draft, { maxLength: 4 });
  const pick = fc.nat({ max: 7 });
  const length = fc.constantFrom(...vocabulary.lengths);
  const fixed = (action: Action<P>): fc.Arbitrary<Action<P>> => fc.constant(action);
  const stepEdits: fc.Arbitrary<Action<P>> = fc.oneof(
    draft.map((each): Action<P> => ({ type: 'append', draft: each })),
    fc
      .tuple(draft, fc.option(pick, { nil: null }))
      .map(([each, after]): Action<P> => ({ type: 'insert', draft: each, after })),
    pick.map((each): Action<P> => ({ type: 'remove', pick: each })),
    fc
      .tuple(pick, fc.integer({ min: -1, max: 8 }))
      .map(([each, toIndex]): Action<P> => ({ type: 'move', pick: each, toIndex })),
    fc
      .tuple(pick, fc.constantFrom<'after' | 'end'>('after', 'end'))
      .map(([each, placement]): Action<P> => ({ type: 'duplicate', pick: each, placement })),
    fc
      .tuple(pick, vocabulary.payloads)
      .map(([each, payload]): Action<P> => ({ type: 'setPayload', pick: each, payload })),
    fc
      .tuple(pick, length)
      .map(([each, chosen]): Action<P> => ({ type: 'setDuration', pick: each, duration: chosen })),
    fc
      .tuple(pick, fc.constantFrom<1 | -1>(1, -1))
      .map(([each, direction]): Action<P> => ({ type: 'stepDuration', pick: each, direction })),
    pick.map((each): Action<P> => ({ type: 'toggleTie', pick: each })),
    pick.map((each): Action<P> => ({ type: 'toggleRest', pick: each })),
    drafts.map((each): Action<P> => ({ type: 'replace', drafts: each })),
    drafts.map((each): Action<P> => ({ type: 'replaceInOneBatch', drafts: each })),
    fc.option(pick, { nil: null }).map((each): Action<P> => ({ type: 'select', pick: each })),
    fc.constantFrom(60, 120, 240, 400).map((bpm): Action<P> => ({ type: 'setTempo', bpm })),
  );
  /** Rarer than step edits: most of these end playback or restart it from the beginning. */
  const partEdits: fc.Arbitrary<Action<P>> = fc.oneof(
    fixed({ type: 'clear' }),
    drafts.map((each): Action<P> => ({ type: 'addPart', drafts: each })),
    fixed({ type: 'duplicatePart' }),
    pick.map((each): Action<P> => ({ type: 'removePart', pick: each })),
    pick.map((each): Action<P> => ({ type: 'selectPart', pick: each })),
    fc.constantFrom('verse', 'chorus').map((name): Action<P> => ({ type: 'renamePart', name })),
  );
  const advance = vocabulary.advances.map(
    (wholeNotes): Action<P> => ({ type: 'advance', wholeNotes }),
  );
  return fc.oneof(
    { weight: 12, arbitrary: stepEdits },
    { weight: 3, arbitrary: partEdits },
    { weight: 9, arbitrary: advance },
    { weight: 4, arbitrary: fixed({ type: 'play' }) },
    { weight: 1, arbitrary: fixed({ type: 'stop' }) },
    { weight: 1, arbitrary: fixed({ type: 'toggle' }) },
    { weight: 1, arbitrary: fixed({ type: 'deliverStaleCallbacks' }) },
  );
}

function scenarioArbitrary<P>(vocabulary: Vocabulary<P>): fc.Arbitrary<Scenario<P>> {
  return fc.record({
    transposeSemitones: fc.constantFrom(...vocabulary.transpositions),
    firstSteps: fc.array(draftArbitrary(vocabulary), { minLength: 1, maxLength: 5 }),
    actions: fc.array(actionArbitrary(vocabulary), { maxLength: 40 }),
  });
}

// ---------------------------------------------------------------------------
// The model: running a scenario and looking at it after every action
// ---------------------------------------------------------------------------

/** What an action did, for the checks to look at. */
interface Observation<P> {
  readonly rig: Rig<P>;
  readonly action: Action<P>;
  readonly wasPlaying: boolean;
  readonly stateBefore: SequencerState<P>;
  /** The state before the action written out, to notice a change made in place. */
  readonly stateBeforeAsText: string;
  /** Index into the sink's log of the first call the action caused. */
  readonly firstHeard: number;
  /** How many states the player had announced before the action. */
  readonly announcedBefore: number;
  /** What play() returned, when the action was play. */
  readonly playReturned: boolean | null;
  /** Where the transport stood before the action. */
  readonly positionBefore: number;
  /**
   * How many times playback was started or the active sequence replaced since
   * the clock last moved, this action not counted. The fake clock stands still
   * between advances, so several such changes can fall on one instant.
   */
  readonly changesSinceTimePassed: number;
}

function perform<P>(
  rig: Rig<P>,
  action: Action<P>,
  changesSinceTimePassed: number,
): Observation<P> {
  const stateBefore = rig.store.getState();
  const before = {
    rig,
    action,
    wasPlaying: rig.player.getState().status === 'playing',
    stateBefore,
    stateBeforeAsText: JSON.stringify(stateBefore),
    firstHeard: rig.sink.events.length,
    announcedBefore: rig.announced.length,
    positionBefore: rig.transport.position(),
    changesSinceTimePassed,
  };
  if (!isPlaybackAction(action)) {
    const command = commandFor(action, stateBefore);
    if (command !== null) {
      apply(rig.store, command);
    }
    return { ...before, playReturned: null };
  }
  switch (action.type) {
    case 'play':
      return { ...before, playReturned: rig.player.play() };
    case 'stop':
      rig.player.stop();
      break;
    case 'toggle':
      rig.player.toggle();
      break;
    case 'advance':
      rig.transport.advance(action.wholeNotes);
      break;
    case 'deliverStaleCallbacks':
      for (const callback of [...rig.staleCallbacks]) {
        callback(rig.transport.now());
      }
      break;
  }
  return { ...before, playReturned: null };
}

function hasSteps<P>(rig: Rig<P>): boolean {
  return activeSequence(rig.store.getState()).steps.length > 0;
}

/** Whether the player should be playing after the action, by the specification alone. */
function shouldBePlaying<P>(observation: Observation<P>): boolean {
  const { rig, action, wasPlaying } = observation;
  switch (action.type) {
    case 'play':
      return wasPlaying || hasSteps(rig);
    case 'stop':
      return false;
    case 'toggle':
      return !wasPlaying && hasSteps(rig);
    default:
      return wasPlaying && hasSteps(rig);
  }
}

function activeLayout<P>(rig: Rig<P>): Layout {
  return layoutOf(activeSequence(rig.store.getState()), rig.config.kind, rig.transposeSemitones);
}

function expectStoppedAndSilent<P>(rig: Rig<P>): void {
  expect(rig.player.getState()).toEqual({ status: 'stopped' });
  expect(rig.sink.sounding()).toEqual([]);
  expect(rig.transport.scheduledPositions).toEqual([]);
  expect(rig.transport.running).toBe(false);
}

/** Stopped and silent, or playing the active sequence with the loop and the schedule that belong to it. */
function expectAConsistentPlayer<P>(observation: Observation<P>): void {
  const { rig, action, playReturned } = observation;
  const expectedToPlay = shouldBePlaying(observation);
  if (action.type === 'play') {
    expect(playReturned).toBe(expectedToPlay);
  }
  if (rig.announced.length > observation.announcedBefore) {
    expect(rig.announced.at(-1)).toBe(rig.player.getState());
  }
  const state = rig.player.getState();
  if (!expectedToPlay || state.status === 'stopped') {
    expect(expectedToPlay).toBe(false);
    expectStoppedAndSilent(rig);
    return;
  }
  const storeState = rig.store.getState();
  const layout = activeLayout(rig);
  expect(state.sequenceId).toBe(storeState.activeSequenceId);
  expect(rig.transport.running).toBe(true);
  expect(rig.transport.tempoBpm).toBe(storeState.tempoBpm);
  expect(rig.transport.loopLength).toBe(wholeNotesOf(layout.totalTicks));
  expect(ascending(rig.transport.scheduledPositions)).toEqual(
    layout.steps.map((step) => wholeNotesOf(step.startTicks)),
  );
  const underThePlayhead = layout.steps.find((step) => step.id === state.playheadStepId);
  expect(state.playheadStepId === null || underThePlayhead !== undefined).toBe(true);
  expect(state.eventIndex).toBe(underThePlayhead?.eventIndex ?? null);
}

/**
 * While playing, the sink sounds the event under the playhead and the player
 * reports the step there. Right after an advance that is the event at the
 * point played last; after anything else it may also be the event about to be
 * played, or silence while its attack is still due.
 */
function expectSoundAndPlayheadToFollowTheTransport<P>(
  observation: Observation<P>,
  boundaryTolerance: number,
): void {
  const { rig, action, wasPlaying } = observation;
  const state = rig.player.getState();
  if (state.status !== 'playing') {
    return;
  }
  const layout = activeLayout(rig);
  const position = rig.transport.position();
  const timeHasPassed = action.type === 'advance' && wasPlaying;
  const mustBeThePointPlayedLast = timeHasPassed && boundaryTolerance === 0;

  const eventBefore = coveringJustBefore(layout.events, layout, position - boundaryTolerance);
  const eventAhead = covering(layout.events, layout, position + boundaryTolerance);
  const soundsAllowed = mustBeThePointPlayedLast
    ? [eventBefore.pitches]
    : [eventBefore.pitches, eventAhead.pitches, ...(timeHasPassed ? [] : [[]])];
  expect(soundsAllowed).toContainEqual(rig.sink.sounding());

  const stepBefore = coveringJustBefore(layout.steps, layout, position - boundaryTolerance);
  const stepAhead = covering(layout.steps, layout, position + boundaryTolerance);
  const playheadsAllowed = mustBeThePointPlayedLast
    ? [stepBefore.id]
    : [stepBefore.id, stepAhead.id, ...(timeHasPassed ? [] : [null])];
  expect(playheadsAllowed).toContain(state.playheadStepId);
}

/** Two positions that are the same point of the loop, give or take the fake transport's rounding. */
function expectTheSamePoint(actual: number, expected: number, layout: Layout): void {
  const total = wholeNotesOf(layout.totalTicks);
  const apart = Math.abs(wrappedIntoLoop(actual, layout) - wrappedIntoLoop(expected, layout));
  expect(Math.min(apart, total - apart)).toBeLessThan(FAKE_TRANSPORT_SLACK);
}

/**
 * Where the transport is put: at the selected step when playback starts, and
 * after an edit at the same point of the same step, else at the step that took
 * its place, else at the start. Another part always starts from its beginning.
 */
function expectThePositionToFollowTheSpecification<P>(observation: Observation<P>): void {
  const { rig, action, wasPlaying, stateBefore, positionBefore } = observation;
  if (rig.player.getState().status !== 'playing') {
    return;
  }
  const position = rig.transport.position();
  const stateAfter = rig.store.getState();
  const layout = activeLayout(rig);
  if (!wasPlaying) {
    const selected = layout.steps.find((step) => step.id === stateAfter.selectedStepId);
    expect(position).toBe(wholeNotesOf(selected?.startTicks ?? 0));
    return;
  }
  if (action.type === 'advance') {
    return;
  }
  const sequenceBefore = activeSequence(stateBefore);
  const sequenceAfter = activeSequence(stateAfter);
  if (sequenceAfter === sequenceBefore) {
    expect(position).toBe(positionBefore);
    return;
  }
  if (sequenceAfter.id !== sequenceBefore.id) {
    expect(position).toBe(0);
    return;
  }
  const layoutBefore = layoutOf(sequenceBefore, rig.config.kind, rig.transposeSemitones);
  const played = covering(layoutBefore.steps, layoutBefore, positionBefore);
  const kept = layout.steps.find((step) => step.id === played.id);
  if (kept === undefined) {
    const replacement = layout.steps[layoutBefore.steps.indexOf(played)];
    expectTheSamePoint(position, wholeNotesOf(replacement?.startTicks ?? 0), layout);
    return;
  }
  const offset = positionBefore - wholeNotesOf(played.startTicks);
  if (offset < wholeNotesOf(kept.endTicks - kept.startTicks)) {
    expectTheSamePoint(position, wholeNotesOf(kept.startTicks) + offset, layout);
  } else {
    expect(position).toBeGreaterThanOrEqual(wholeNotesOf(kept.startTicks));
    expect(position).toBeLessThan(wholeNotesOf(kept.endTicks));
  }
}

/** How many sounding events start inside a stretch of playback that may run through the loop several times. */
function eventStartsBetween(layout: Layout, from: number, to: number): number {
  const total = wholeNotesOf(layout.totalTicks);
  let found = 0;
  for (const event of layout.events.filter((each) => each.pitches.length > 0)) {
    const start = wholeNotesOf(event.startTicks);
    for (let pass = 0; start + pass * total < to; pass += 1) {
      if (start + pass * total >= from) {
        found += 1;
      }
    }
  }
  return found;
}

/**
 * An advance strikes each sounding event that starts in the stretch it plays,
 * once, and nothing else: a tied step is not struck, and no attack is lost.
 */
function expectOneStrikePerEventStart<P>(
  observation: Observation<P>,
  boundaryTolerance: number,
): void {
  const { rig, action, wasPlaying, positionBefore, firstHeard } = observation;
  if (action.type !== 'advance' || !wasPlaying) {
    return;
  }
  const layout = activeLayout(rig);
  const end = positionBefore + action.wholeNotes;
  const strikes = rig.sink.events.slice(firstHeard).filter((call) => call.type === 'on').length;
  expect(strikes).toBeGreaterThanOrEqual(
    eventStartsBetween(layout, positionBefore + boundaryTolerance, end - boundaryTolerance),
  );
  expect(strikes).toBeLessThanOrEqual(
    eventStartsBetween(layout, positionBefore - boundaryTolerance, end + boundaryTolerance),
  );
}

/** The player reads the store and never writes: not by dispatching, not by changing a state in place. */
function expectTheStoreUntouched<P>(observation: Observation<P>): void {
  const { rig, action, stateBefore, stateBeforeAsText } = observation;
  expect(JSON.stringify(stateBefore)).toBe(stateBeforeAsText);
  if (isPlaybackAction(action)) {
    expect(rig.store.getState()).toBe(stateBefore);
  }
}

/** Callbacks of a schedule the player has cleared may still arrive; they must do nothing. */
function expectStaleCallbacksToDoNothing<P>(observation: Observation<P>): void {
  const { rig, action } = observation;
  if (action.type !== 'deliverStaleCallbacks') {
    return;
  }
  expect(rig.sink.events.slice(observation.firstHeard)).toEqual([]);
  expect(rig.announced).toHaveLength(observation.announcedBefore);
}

function standsNearAStepStart(layout: Layout, position: number, tolerance: number): boolean {
  const point = wrappedIntoLoop(position, layout);
  const starts = [...layout.steps.map((step) => step.startTicks), layout.totalTicks];
  return starts.some((start) => Math.abs(point - wholeNotesOf(start)) <= tolerance);
}

/**
 * A note released at the very audio time it was struck is a step struck twice:
 * once by an edit and again by the schedule. Two changes on one instant can
 * do that rightfully (the first sounds a note, the second puts the transport
 * on the start of a step with the same pitches), so only a single change
 * counts. Positions the fake transport may round either way are left to the
 * test of positions that floating point cannot hit exactly.
 */
function expectNoNoteCutAsItIsStruck<P>(
  observation: Observation<P>,
  boundaryTolerance: number,
): void {
  const { rig, action, firstHeard, positionBefore, changesSinceTimePassed } = observation;
  if (action.type !== 'advance' || changesSinceTimePassed > 1) {
    return;
  }
  const isRoundedPosition =
    boundaryTolerance > 0 &&
    hasSteps(rig) &&
    standsNearAStepStart(activeLayout(rig), positionBefore, boundaryTolerance);
  if (isRoundedPosition) {
    return;
  }
  const log = rig.sink.events;
  for (let index = Math.max(firstHeard, 1); index < log.length; index += 1) {
    const call = log[index];
    const callBefore = log[index - 1];
    if (call?.type === 'off' && callBefore?.type === 'on') {
      expect(call.audioTime).toBeGreaterThan(callBefore.audioTime);
    }
  }
}

/** Whatever sounds is released before anything else is struck, and every pitch is one a MIDI output can take. */
function expectReleaseBeforeStrike(log: readonly SinkEvent[]): void {
  const replay = createRecordingSink();
  let latest = Number.NEGATIVE_INFINITY;
  for (const call of log) {
    if (call.type === 'allOff') {
      replay.allNotesOff();
      continue;
    }
    expect(call.pitches.length).toBeGreaterThan(0);
    expect(call.pitches.every(isMidiNote)).toBe(true);
    expect(call.pitches).toEqual([...new Set(ascending(call.pitches))]);
    expect(call.audioTime).toBeGreaterThanOrEqual(latest);
    latest = call.audioTime;
    if (call.type === 'on') {
      expect(replay.sounding()).toEqual([]);
      replay.noteOn(call.pitches, call.audioTime);
    } else {
      expect(replay.sounding()).toEqual(call.pitches);
      replay.noteOff(call.pitches, call.audioTime);
    }
  }
}

/** After stop() nothing sounds, and nothing that is still around can make a sound. */
function expectSilenceForGoodAfterStop<P>(rig: Rig<P>): void {
  rig.player.stop();
  expectStoppedAndSilent(rig);
  const heardAfterwards = heardDuring(rig.sink, () => {
    for (const callback of [...rig.staleCallbacks]) {
      callback(rig.transport.now());
    }
    rig.transport.start();
    rig.transport.advance(4);
    rig.transport.stop();
  });
  expect(heardAfterwards).toEqual([]);
  expect(rig.player.getState()).toEqual({ status: 'stopped' });
}

function timeHasPassed<P>(observation: Observation<P>): boolean {
  return observation.action.type === 'advance' && observation.wasPlaying;
}

/** True when the action started playback or put another sequence object under the player. */
function changesWhatPlays<P>(observation: Observation<P>): boolean {
  const { rig, wasPlaying, stateBefore } = observation;
  const isPlaying = rig.player.getState().status === 'playing';
  const sequenceChanged = activeSequence(rig.store.getState()) !== activeSequence(stateBefore);
  return isPlaying && (!wasPlaying || sequenceChanged);
}

/** Every scenario begins by starting playback; it may stop and start again later on. */
const START: Action<never> = { type: 'play' };

interface Checks<P> {
  readonly afterEveryAction?: (observation: Observation<P>) => void;
  readonly atTheEnd?: (rig: Rig<P>) => void;
}

function expectForAnyScenario<P>(vocabulary: Vocabulary<P>, checks: Checks<P>): void {
  fc.assert(
    fc.property(scenarioArbitrary(vocabulary), (scenario) => {
      const rig = createRig(vocabulary.config, scenario.transposeSemitones);
      apply(rig.store, { type: 'replaceSteps', drafts: scenario.firstSteps });
      let changesSinceTimePassed = 0;
      for (const action of [START, ...scenario.actions]) {
        const observation = perform(rig, action, changesSinceTimePassed);
        checks.afterEveryAction?.(observation);
        changesSinceTimePassed = timeHasPassed(observation)
          ? 0
          : changesSinceTimePassed + (changesWhatPlays(observation) ? 1 : 0);
      }
      checks.atTheEnd?.(rig);
    }),
    { numRuns: 500 },
  );
}

function describeThePlayer<P>(name: string, vocabulary: Vocabulary<P>): void {
  describe(`the player on the real store, through any run of edits and playback: ${name}`, () => {
    it('is stopped, silent and unscheduled, or plays the active sequence with its loop length and schedule', () => {
      expectForAnyScenario(vocabulary, { afterEveryAction: expectAConsistentPlayer });
    });

    it('sounds the event under the transport position and reports the step there', () => {
      expectForAnyScenario(vocabulary, {
        afterEveryAction: (observation) =>
          expectSoundAndPlayheadToFollowTheTransport(observation, vocabulary.boundaryTolerance),
      });
    });

    it('puts the transport where the specification says, at the start and after every edit', () => {
      expectForAnyScenario(vocabulary, {
        afterEveryAction: expectThePositionToFollowTheSpecification,
      });
    });

    it('strikes every sounding event once where it starts, and never a tied step', () => {
      expectForAnyScenario(vocabulary, {
        afterEveryAction: (observation) =>
          expectOneStrikePerEventStart(observation, vocabulary.boundaryTolerance),
      });
    });

    it('never changes the state of the store', () => {
      expectForAnyScenario(vocabulary, { afterEveryAction: expectTheStoreUntouched });
    });

    it('ignores callbacks of schedules it has cleared', () => {
      expectForAnyScenario(vocabulary, { afterEveryAction: expectStaleCallbacksToDoNothing });
    });

    it('releases what sounds before it strikes, and only sends pitches from 0 to 127', () => {
      expectForAnyScenario(vocabulary, {
        atTheEnd: (rig) => expectReleaseBeforeStrike(rig.sink.events),
      });
    });

    it('never strikes a step twice: no note is cut at the instant it was struck', () => {
      expectForAnyScenario(vocabulary, {
        afterEveryAction: (observation) =>
          expectNoNoteCutAsItIsStruck(observation, vocabulary.boundaryTolerance),
      });
    });

    it('leaves nothing sounding after stop(), whatever arrives late', () => {
      expectForAnyScenario(vocabulary, { atTheEnd: expectSilenceForGoodAfterStop });
    });
  });
}

/**
 * The chord kind without its octave limits. The store turns down a chord
 * outside octaves 1 to 5, and the model wants chords whose notes leave the
 * MIDI range, to see the player drop them.
 */
const { isValid: _octaveLimits, ...chordsInAnyOctave } = chordKind;

/** Chords that often repeat, so that ties take effect, and some whose notes leave the MIDI range. */
const chordPayloads: fc.Arbitrary<ChordPayload> = fc.constantFrom<ChordPayload>(
  C_MAJOR,
  C_MAJOR,
  C_MAJOR,
  F_MAJOR,
  C_MAJOR_UP,
  { root: 7, quality: 'dom13', octave: 5 },
  { root: 0, quality: 'dom13', octave: 8 },
  { root: 0, quality: 'maj', octave: -2 },
);

const notePayloads: fc.Arbitrary<NotePayload> = fc.constantFrom<NotePayload>(
  { pitch: 60 },
  { pitch: 60 },
  { pitch: 60 },
  { pitch: 62 },
  { pitch: 0 },
  { pitch: 127 },
);

/** Lengths and advances that are exact in binary: no position is ever rounded. */
const chordsOnABinaryGrid: Vocabulary<ChordPayload> = {
  config: {
    ...chordSequencerConfig(),
    kind: chordsInAnyOctave,
    ladder: durationLadder(['1/16', '1/8', '1/4', '1/2', '1']),
  },
  payloads: chordPayloads,
  lengths: [SIXTEENTH, duration(1, 8), QUARTER, duration(3, 8), HALF],
  advances: fc.integer({ min: 1, max: 48 }).map((sixtyFourths) => sixtyFourths / 64),
  transpositions: [0, 0, -9, 12, 40, -60],
  boundaryTolerance: 0,
};

/**
 * Mostly small advances: several of them in a row add up to a step boundary
 * only approximately, which is where a real clock stands most of the time.
 */
const ninetySixths = fc
  .oneof(
    fc.integer({ min: 1, max: 8 }),
    fc.integer({ min: 1, max: 8 }),
    fc.integer({ min: 1, max: 96 }),
  )
  .map((count) => count / 96);

const chordsOnTheirLadder: Vocabulary<ChordPayload> = {
  config: { ...chordSequencerConfig(), kind: chordsInAnyOctave },
  payloads: chordPayloads,
  lengths: chordSequencerConfig().ladder,
  advances: ninetySixths,
  transpositions: [0, 0, -9, 12, 40, -60],
  boundaryTolerance: FAKE_TRANSPORT_SLACK,
};

const notesOnTheirLadder: Vocabulary<NotePayload> = {
  config: noteSequencerConfig(),
  payloads: notePayloads,
  lengths: noteSequencerConfig().ladder,
  advances: ninetySixths,
  transpositions: [0, 0, -9, 12, 100],
  boundaryTolerance: FAKE_TRANSPORT_SLACK,
};

describeThePlayer('chords with lengths that are exact in binary', chordsOnABinaryGrid);
describeThePlayer('chords with the lengths of the chord sequencer', chordsOnTheirLadder);
describeThePlayer('single notes with the lengths of the note sequencer', notesOnTheirLadder);
