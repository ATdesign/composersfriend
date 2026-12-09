import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { MidiNote } from '../pitch/types.ts';
import { createFakeTransport, type FakeTransport } from '../testing/fake-transport.ts';
import {
  createRecordingSink,
  type RecordingSink,
  type SinkEvent,
} from '../testing/recording-sink.ts';
import { type Duration, duration, NOTE_DURATION_LADDER } from '../time/duration.ts';
import { compile, eventAt, spanAt } from './compile.ts';
import { createPlayer } from './player.ts';
import type {
  Command,
  NoteSink,
  Player,
  PlayerOptions,
  PlayerState,
  Sequence,
  SequenceId,
  SequencerConfig,
  SequencerState,
  StateListener,
  Step,
  StepId,
  StepKind,
  Store,
  TransportPort,
} from './types.ts';

// ---------------------------------------------------------------------------
// A tiny step kind: chords known by name
// ---------------------------------------------------------------------------

type ChordName = 'C' | 'F' | 'G' | 'top';

interface Chord {
  readonly name: ChordName;
}

const C_MAJOR: readonly MidiNote[] = [60, 64, 67];
const F_MAJOR: readonly MidiNote[] = [65, 69, 72];
const G_MAJOR: readonly MidiNote[] = [67, 71, 74];
const TOP_NOTES: readonly MidiNote[] = [120, 127];

const CHORD_PITCHES: Readonly<Record<ChordName, readonly MidiNote[]>> = {
  C: C_MAJOR,
  F: F_MAJOR,
  G: G_MAJOR,
  top: TOP_NOTES,
};

const chordKind: StepKind<Chord> = {
  id: 'named-chord',
  pitches: (chord) => CHORD_PITCHES[chord.name],
  equals: (a, b) => a.name === b.name,
  label: (chord) => chord.name,
  defaultPayload: { name: 'C' },
  textCodec: {
    parseEntry: () => ({ ok: false, message: 'named chords have no text form' }),
    formatEntry: (step) => step.payload.name,
  },
};

const EIGHTH = duration(1, 8);
const QUARTER = duration(1, 4);
const HALF = duration(1, 2);

const config: SequencerConfig<Chord> = {
  kind: chordKind,
  ladder: NOTE_DURATION_LADDER,
  defaultDuration: QUARTER,
  stickyDuration: false,
};

interface StepTraits {
  readonly tie?: boolean;
  readonly rest?: boolean;
}

function chord(
  id: StepId,
  name: ChordName,
  length: Duration,
  traits: StepTraits = {},
): Step<Chord> {
  return {
    id,
    duration: length,
    tie: traits.tie ?? false,
    rest: traits.rest ?? false,
    payload: { name },
  };
}

function sequenceOf(id: SequenceId, steps: readonly Step<Chord>[]): Sequence<Chord> {
  return { id, name: id, steps };
}

/** A state whose first sequence is active. At 240 bpm a whole note lasts exactly one second. */
function stateOf(
  sequences: readonly Sequence<Chord>[],
  overrides: Partial<SequencerState<Chord>> = {},
): SequencerState<Chord> {
  return {
    sequences,
    activeSequenceId: sequences[0]?.id ?? 'q1',
    selectedStepId: null,
    tempoBpm: 240,
    nextDuration: QUARTER,
    nextId: 1,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// A store driven by hand: tests put states into it, nothing is computed
// ---------------------------------------------------------------------------

interface HandDrivenStore extends Store<Chord> {
  /** Makes the given state current and tells the subscribers. */
  setState(next: SequencerState<Chord>): void;
  /** Every command the store was asked to apply. */
  readonly dispatched: readonly Command<Chord>[];
  readonly listenerCount: number;
}

function createHandDrivenStore(initial: SequencerState<Chord>): HandDrivenStore {
  let state = initial;
  const listeners = new Set<StateListener<Chord>>();
  const dispatched: Command<Chord>[] = [];

  return {
    config,
    dispatched,
    getState: () => state,
    dispatch(command) {
      dispatched.push(command);
      return { state, changed: false, error: null, createdStepIds: [] };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState(next) {
      const previous = state;
      state = next;
      for (const listener of [...listeners]) {
        listener(next, previous);
      }
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

function activeSequenceOf(store: HandDrivenStore): Sequence<Chord> {
  const state = store.getState();
  const active = state.sequences.find((sequence) => sequence.id === state.activeSequenceId);
  if (active === undefined) {
    throw new Error('the test state has no active sequence');
  }
  return active;
}

/** Replaces the steps of the active sequence, the way an edit command would. */
function editSteps(store: HandDrivenStore, steps: readonly Step<Chord>[]): void {
  const state = store.getState();
  const sequences = state.sequences.map((sequence) =>
    sequence.id === state.activeSequenceId ? { ...sequence, steps } : sequence,
  );
  store.setState({ ...state, sequences });
}

function changeState(store: HandDrivenStore, change: Partial<SequencerState<Chord>>): void {
  store.setState({ ...store.getState(), ...change });
}

// ---------------------------------------------------------------------------
// The rig: a player wired to a hand-driven store, a fake transport and a recording sink
// ---------------------------------------------------------------------------

interface RigOptions {
  readonly selectedStepId?: StepId;
  readonly tempoBpm?: number;
  readonly transposeSemitones?: number;
  readonly otherSequences?: readonly Sequence<Chord>[];
  /** Lets a test put its own transport in front of the fake one. */
  readonly wrapTransport?: (fake: FakeTransport) => TransportPort;
}

interface Rig {
  readonly store: HandDrivenStore;
  readonly transport: FakeTransport;
  readonly sink: RecordingSink;
  readonly player: Player;
  /** Every state the player has announced to its subscribers. */
  readonly announced: readonly PlayerState[];
}

function createRig(steps: readonly Step<Chord>[], options: RigOptions = {}): Rig {
  const sequences = [sequenceOf('q1', steps), ...(options.otherSequences ?? [])];
  const store = createHandDrivenStore(
    stateOf(sequences, {
      selectedStepId: options.selectedStepId ?? null,
      tempoBpm: options.tempoBpm ?? 240,
    }),
  );
  const transport = createFakeTransport();
  const sink = createRecordingSink();
  const withoutTransposition: PlayerOptions<Chord> = {
    store,
    transport: options.wrapTransport?.(transport) ?? transport,
    sinks: [sink],
  };
  const player = createPlayer(
    options.transposeSemitones === undefined
      ? withoutTransposition
      : { ...withoutTransposition, transposeSemitones: options.transposeSemitones },
  );
  const announced: PlayerState[] = [];
  player.subscribe((state) => announced.push(state));
  return { store, transport, sink, player, announced };
}

function on(pitches: readonly MidiNote[], audioTime: number): SinkEvent {
  return { type: 'on', pitches, audioTime };
}

function off(pitches: readonly MidiNote[], audioTime: number): SinkEvent {
  return { type: 'off', pitches, audioTime };
}

const ALL_OFF: SinkEvent = { type: 'allOff', pitches: [], audioTime: null };

/** Runs an action and returns the sink calls it caused. */
function heardDuring(sink: RecordingSink, action: () => void): readonly SinkEvent[] {
  const before = sink.events.length;
  action();
  return sink.events.slice(before);
}

function playingAt(stepId: StepId | null, eventIndex: number | null): PlayerState {
  return { status: 'playing', sequenceId: 'q1', playheadStepId: stepId, eventIndex };
}

/** Long enough to reach a callback at the current position, short enough to stay in any step. */
const A_MOMENT = 1 / 1024;

// ---------------------------------------------------------------------------
// Starting
// ---------------------------------------------------------------------------

describe('play', () => {
  it('does not start an empty sequence', () => {
    const { player, transport, announced } = createRig([]);

    expect(player.play()).toBe(false);

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(transport.running).toBe(false);
    expect(transport.scheduledPositions).toEqual([]);
    expect(announced).toEqual([]);
  });

  it('sets tempo and loop length, schedules a callback per step and starts the transport', () => {
    const { player, transport } = createRig(
      [
        chord('a', 'C', QUARTER),
        chord('b', 'C', QUARTER, { tie: true }),
        chord('c', 'F', HALF),
        chord('d', 'G', duration(1, 3)),
      ],
      { tempoBpm: 96 },
    );

    expect(player.play()).toBe(true);

    expect(transport.tempoBpm).toBe(96);
    expect(transport.loopLength).toBe(4 / 3);
    expect(transport.scheduledPositions).toEqual([0, 0.25, 0.5, 1]);
    expect(transport.position()).toBe(0);
    expect(transport.running).toBe(true);
  });

  it('replaces whatever was scheduled on the transport before', () => {
    const { player, transport } = createRig([chord('a', 'C', QUARTER)]);
    transport.schedule(0.125, () => {});

    player.play();

    expect(transport.scheduledPositions).toEqual([0]);
  });

  it('is playing with no step under the playhead until the transport reaches a step', () => {
    const { player, announced } = createRig([chord('a', 'C', QUARTER)]);

    player.play();

    expect(player.getState()).toEqual(playingAt(null, null));
    expect(announced).toEqual([playingAt(null, null)]);
  });

  it('sounds the first step and puts the playhead on it when the transport reaches it', () => {
    const { player, transport, sink, announced } = createRig([chord('a', 'C', QUARTER)]);
    player.play();

    transport.advance(A_MOMENT);

    expect(sink.events).toEqual([on(C_MAJOR, 0)]);
    expect(player.getState()).toEqual(playingAt('a', 0));
    expect(announced).toEqual([playingAt(null, null), playingAt('a', 0)]);
  });

  it('returns true and changes nothing while already playing', () => {
    const { player, transport, sink, announced } = createRig([
      chord('a', 'C', QUARTER),
      chord('b', 'F', QUARTER),
    ]);
    player.play();
    transport.advance(0.375);
    const clearSchedule = vi.spyOn(transport, 'clearSchedule');
    const announcedBefore = announced.length;

    const heard = heardDuring(sink, () => {
      expect(player.play()).toBe(true);
    });

    expect(heard).toEqual([]);
    expect(clearSchedule).not.toHaveBeenCalled();
    expect(transport.position()).toBe(0.375);
    expect(announced).toHaveLength(announcedBefore);
  });

  it('can be told to stop by a listener hearing that it started', () => {
    const { player, transport, sink } = createRig([chord('a', 'C', QUARTER)]);
    player.subscribe((state) => {
      if (state.status === 'playing') {
        player.stop();
      }
    });

    player.play();

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(transport.running).toBe(false);
    expect(sink.sounding()).toEqual([]);
  });
});

describe('starting from the selection', () => {
  const steps = [chord('a', 'C', QUARTER), chord('b', 'F', QUARTER), chord('c', 'G', HALF)];

  it('starts at the selected step of the active sequence', () => {
    const { player, transport, sink } = createRig(steps, { selectedStepId: 'c' });

    player.play();
    transport.advance(A_MOMENT);

    expect(sink.events).toEqual([on(G_MAJOR, 0)]);
    expect(player.getState()).toEqual(playingAt('c', 2));
    expect(transport.position()).toBe(0.5 + A_MOMENT);
  });

  it('starts at the beginning when nothing is selected', () => {
    const { player, transport } = createRig(steps);

    player.play();

    expect(transport.position()).toBe(0);
  });

  it('starts at the beginning when the selected step is not in the active sequence', () => {
    const { player, transport } = createRig(steps, {
      selectedStepId: 'x',
      otherSequences: [sequenceOf('q2', [chord('w', 'G', HALF), chord('x', 'F', HALF)])],
    });

    player.play();

    expect(transport.position()).toBe(0);
  });
});

describe('rule 5: starting inside a tied run', () => {
  const tiedRun = [
    chord('a', 'C', QUARTER),
    chord('b', 'C', QUARTER, { tie: true }),
    chord('c', 'F', HALF),
  ];

  it('sounds the remainder of the note at once, at the transport time of that moment', () => {
    const { player, transport, sink } = createRig(tiedRun, { selectedStepId: 'b' });
    // Two seconds go by on the audio clock before playback starts.
    transport.start();
    transport.advance(1);
    transport.stop();

    player.play();

    expect(transport.now()).toBe(2);
    expect(transport.position()).toBe(0.25);
    expect(sink.events).toEqual([on(C_MAJOR, 2)]);
  });

  it('puts the playhead on the selected step without striking the note again', () => {
    const { player, transport, sink } = createRig(tiedRun, { selectedStepId: 'b' });
    player.play();

    transport.advance(A_MOMENT);

    expect(sink.events).toEqual([on(C_MAJOR, 0)]);
    expect(player.getState()).toEqual(playingAt('b', 0));
  });

  it('releases the remainder when the next event starts', () => {
    const { player, transport, sink } = createRig(tiedRun, { selectedStepId: 'b' });
    player.play();

    transport.advance(0.375);

    expect(sink.events).toEqual([on(C_MAJOR, 0), off(C_MAJOR, 0.25), on(F_MAJOR, 0.25)]);
  });

  it('does not trigger twice when playback starts exactly at the start of the event', () => {
    const { player, transport, sink } = createRig(tiedRun, { selectedStepId: 'a' });

    expect(heardDuring(sink, () => player.play())).toEqual([]);

    transport.advance(A_MOMENT);
    expect(sink.events).toEqual([on(C_MAJOR, 0)]);
  });

  it('stays silent when the run is a rest', () => {
    const { player, transport, sink } = createRig(
      [
        chord('a', 'C', QUARTER, { rest: true }),
        chord('b', 'F', QUARTER, { rest: true, tie: true }),
        chord('c', 'G', HALF),
      ],
      { selectedStepId: 'b' },
    );

    player.play();
    transport.advance(A_MOMENT);

    expect(sink.events).toEqual([]);
    expect(player.getState()).toEqual(playingAt('b', 0));
  });
});

// ---------------------------------------------------------------------------
// Playing through
// ---------------------------------------------------------------------------

describe('playing through the loop', () => {
  it('releases each event when the next one starts, at the same audio time', () => {
    const { player, transport, sink } = createRig([
      chord('a', 'C', QUARTER),
      chord('b', 'F', QUARTER),
    ]);
    player.play();

    transport.advance(0.375);

    expect(sink.events).toEqual([on(C_MAJOR, 0), off(C_MAJOR, 0.25), on(F_MAJOR, 0.25)]);
  });

  it('a rest releases the notes before it and sounds nothing', () => {
    const { player, transport, sink } = createRig([
      chord('a', 'C', QUARTER),
      chord('b', 'F', QUARTER, { rest: true }),
      chord('c', 'G', QUARTER),
    ]);
    player.play();

    transport.advance(0.375);
    expect(sink.events).toEqual([on(C_MAJOR, 0), off(C_MAJOR, 0.25)]);
    expect(player.getState()).toEqual(playingAt('b', 1));

    transport.advance(0.25);
    expect(sink.events).toEqual([on(C_MAJOR, 0), off(C_MAJOR, 0.25), on(G_MAJOR, 0.5)]);
  });

  it('the loop wrap releases the last notes and starts over', () => {
    const { player, transport, sink } = createRig([chord('a', 'C', HALF), chord('b', 'F', HALF)]);
    player.play();

    transport.advance(1.125);

    expect(sink.events).toEqual([
      on(C_MAJOR, 0),
      off(C_MAJOR, 0.5),
      on(F_MAJOR, 0.5),
      off(F_MAJOR, 1),
      on(C_MAJOR, 1),
    ]);
    expect(player.getState()).toEqual(playingAt('a', 0));
  });

  it('a tie on the first step does not reach back across the loop: the wrap strikes again', () => {
    const { player, transport, sink } = createRig([
      chord('a', 'C', HALF, { tie: true }),
      chord('b', 'C', HALF, { tie: true }),
    ]);
    player.play();

    transport.advance(1.125);

    expect(sink.events).toEqual([on(C_MAJOR, 0), off(C_MAJOR, 1), on(C_MAJOR, 1)]);
  });

  it('moves the playhead through tied steps without retriggering the note', () => {
    const { player, transport, sink, announced } = createRig([
      chord('a', 'C', QUARTER),
      chord('b', 'C', QUARTER, { tie: true }),
      chord('c', 'C', QUARTER, { tie: true }),
      chord('d', 'F', QUARTER),
    ]);
    player.play();

    transport.advance(0.875);

    expect(sink.events).toEqual([on(C_MAJOR, 0), off(C_MAJOR, 0.75), on(F_MAJOR, 0.75)]);
    expect(announced).toEqual([
      playingAt(null, null),
      playingAt('a', 0),
      playingAt('b', 0),
      playingAt('c', 0),
      playingAt('d', 1),
    ]);
  });

  it('moves the playhead only when the transport says the audio time has come', () => {
    const waiting: (() => void)[] = [];
    const { player, transport, sink } = createRig([chord('a', 'C', QUARTER)], {
      wrapTransport: (fake) => ({
        ...fake,
        atAudioTime: (_audioTime, fn) => {
          waiting.push(fn);
        },
      }),
    });
    player.play();

    transport.advance(A_MOMENT);
    expect(sink.events).toEqual([on(C_MAJOR, 0)]);
    expect(player.getState()).toEqual(playingAt(null, null));

    for (const arrive of waiting) {
      arrive();
    }
    expect(player.getState()).toEqual(playingAt('a', 0));
  });

  it('sends every call to every sink', () => {
    const store = createHandDrivenStore(
      stateOf([sequenceOf('q1', [chord('a', 'C', HALF), chord('b', 'F', HALF)])]),
    );
    const transport = createFakeTransport();
    const first = createRecordingSink();
    const second = createRecordingSink();
    const player = createPlayer({ store, transport, sinks: [first, second] });

    player.play();
    transport.advance(0.75);
    player.stop();

    expect(first.events.map((event) => event.type)).toEqual(['on', 'off', 'on', 'allOff']);
    expect(second.events).toEqual(first.events);
  });

  it('plays without any sink', () => {
    const store = createHandDrivenStore(stateOf([sequenceOf('q1', [chord('a', 'C', HALF)])]));
    const transport = createFakeTransport();
    const player = createPlayer({ store, transport, sinks: [] });

    player.play();
    transport.advance(0.75);

    expect(player.getState()).toEqual(playingAt('a', 0));
  });
});

// ---------------------------------------------------------------------------
// Stopping
// ---------------------------------------------------------------------------

/** A transport that remembers every callback it was handed, so a test can fire stale ones. */
function rememberingCallbacks(
  handed: ((audioTime: number) => void)[],
): (fake: FakeTransport) => TransportPort {
  return (fake) => ({
    ...fake,
    schedule: (wholeNotes, callback) => {
      handed.push(callback);
      fake.schedule(wholeNotes, callback);
    },
  });
}

describe('stop', () => {
  const steps = [chord('a', 'C', QUARTER), chord('b', 'F', QUARTER)];

  it('silences the sinks, stops the transport and clears its schedule', () => {
    const { player, transport, sink, announced } = createRig(steps);
    player.play();
    transport.advance(0.125);

    player.stop();

    expect(sink.events.at(-1)?.type).toBe('allOff');
    expect(sink.sounding()).toEqual([]);
    expect(transport.running).toBe(false);
    expect(transport.scheduledPositions).toEqual([]);
    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(announced.at(-1)).toEqual({ status: 'stopped' });
  });

  it('does nothing while stopped', () => {
    const { player, sink, announced } = createRig(steps);

    player.stop();

    expect(sink.events).toEqual([]);
    expect(announced).toEqual([]);
  });

  it('callbacks left over from before the stop do nothing', () => {
    const handed: ((audioTime: number) => void)[] = [];
    const { player, transport, sink, announced } = createRig(steps, {
      wrapTransport: rememberingCallbacks(handed),
    });
    player.play();
    transport.advance(0.125);
    player.stop();
    const announcedBefore = announced.length;

    const heard = heardDuring(sink, () => {
      for (const callback of handed) {
        callback(9);
      }
    });

    expect(handed).toHaveLength(2);
    expect(heard).toEqual([]);
    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(announced).toHaveLength(announcedBefore);
  });

  it('a playhead move still waiting for its audio time never arrives', () => {
    const waiting: (() => void)[] = [];
    const { player, transport, announced } = createRig(steps, {
      wrapTransport: (fake) => ({
        ...fake,
        atAudioTime: (_audioTime, fn) => {
          waiting.push(fn);
        },
      }),
    });
    player.play();
    transport.advance(0.125);
    player.stop();
    const announcedBefore = announced.length;

    for (const arrive of waiting) {
      arrive();
    }

    expect(waiting).toHaveLength(1);
    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(announced).toHaveLength(announcedBefore);
  });

  it('can be called by a listener in the middle of playback', () => {
    const { player, transport, sink } = createRig(steps);
    player.subscribe((state) => {
      if (state.status === 'playing' && state.playheadStepId === 'b') {
        player.stop();
      }
    });
    player.play();

    transport.advance(0.75);

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(transport.running).toBe(false);
    expect(sink.events.at(-1)?.type).toBe('allOff');
    expect(sink.sounding()).toEqual([]);
  });

  it('lets playback start again afterwards, from the beginning', () => {
    const { player, transport, sink } = createRig(steps);
    player.play();
    transport.advance(0.375);
    player.stop();

    expect(player.play()).toBe(true);
    const heard = heardDuring(sink, () => transport.advance(A_MOMENT));

    expect(transport.position()).toBe(A_MOMENT);
    expect(heard).toEqual([on(C_MAJOR, 0.375)]);
    expect(player.getState()).toEqual(playingAt('a', 0));
  });
});

// ---------------------------------------------------------------------------
// Previewing a step while stopped
// ---------------------------------------------------------------------------

describe('previewStep', () => {
  // At the rig's 240 bpm a quarter lasts a quarter of a second and a half lasts half a second.
  const steps = [
    chord('a', 'C', QUARTER),
    chord('b', 'F', HALF),
    chord('tied', 'F', QUARTER, { tie: true }),
    chord('rest', 'G', QUARTER, { rest: true }),
    chord('high', 'top', QUARTER),
  ];

  it('sounds the step once: its pitches now, and their release after its own length', () => {
    const { player, sink, transport, store, announced } = createRig(steps);

    expect(player.previewStep('b')).toBe(true);

    expect(sink.events).toEqual([on(F_MAJOR, 0), off(F_MAJOR, 0.5)]);
    expect(transport.running).toBe(false);
    expect(transport.scheduledPositions).toEqual([]);
    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(announced).toEqual([]);
    expect(store.dispatched).toEqual([]);
  });

  it('times the release at the tempo of the store', () => {
    const { player, sink } = createRig(steps, { tempoBpm: 120 });

    player.previewStep('a');

    expect(sink.events).toEqual([on(C_MAJOR, 0), off(C_MAJOR, 0.5)]);
  });

  it('starts at the audio time it is asked at', () => {
    const { player, sink, transport } = createRig(steps);
    transport.letTimePass(3);

    player.previewStep('a');

    expect(sink.events).toEqual([on(C_MAJOR, 3), off(C_MAJOR, 3.25)]);
  });

  it('sounds a tied step by itself, for its own length', () => {
    const { player, sink } = createRig(steps);

    expect(player.previewStep('tied')).toBe(true);

    expect(sink.events).toEqual([on(F_MAJOR, 0), off(F_MAJOR, 0.25)]);
  });

  it('sounds the step as the sinks hear it in playback: transposed', () => {
    const { player, sink } = createRig(steps, { transposeSemitones: -9 });

    player.previewStep('a');

    const sounded = C_MAJOR.map((pitch) => pitch - 9);
    expect(sink.events).toEqual([on(sounded, 0), off(sounded, 0.25)]);
  });

  it('leaves out pitches the transposition takes out of range, and sounds nothing when none is left', () => {
    const upAFifth = createRig(steps, { transposeSemitones: 7 });
    expect(upAFifth.player.previewStep('high')).toBe(true);
    expect(upAFifth.sink.events).toEqual([on([127], 0), off([127], 0.25)]);

    const upAnOctave = createRig(steps, { transposeSemitones: 12 });
    expect(upAnOctave.player.previewStep('high')).toBe(false);
    expect(upAnOctave.sink.events).toEqual([]);
  });

  it('cuts a preview that still rings before it sounds the next one', () => {
    const { player, sink, transport } = createRig(steps);
    player.previewStep('b');
    transport.letTimePass(0.2);

    const heard = heardDuring(sink, () => player.previewStep('a'));

    expect(heard).toEqual([ALL_OFF, on(C_MAJOR, 0.2), off(C_MAJOR, 0.45)]);
  });

  it('leaves the sinks alone when the preview before it has ended', () => {
    const { player, sink, transport } = createRig(steps);
    player.previewStep('a');
    transport.letTimePass(0.25);

    const heard = heardDuring(sink, () => player.previewStep('b'));

    expect(heard).toEqual([on(F_MAJOR, 0.25), off(F_MAJOR, 0.75)]);
  });

  it('sounds nothing for a rest, but ends the preview before it', () => {
    const { player, sink } = createRig(steps);
    expect(heardDuring(sink, () => player.previewStep('rest'))).toEqual([]);
    player.previewStep('b');

    let sounded = true;
    const heard = heardDuring(sink, () => {
      sounded = player.previewStep('rest');
    });

    expect(sounded).toBe(false);
    expect(heard).toEqual([ALL_OFF]);
  });

  it('does nothing for a step the active sequence does not hold', () => {
    const { player, sink } = createRig(steps, {
      otherSequences: [sequenceOf('q2', [chord('elsewhere', 'G', QUARTER)])],
    });
    player.previewStep('b');

    const heard = heardDuring(sink, () => {
      expect(player.previewStep('nope')).toBe(false);
      expect(player.previewStep('elsewhere')).toBe(false);
    });

    // Not even the preview that rings is cut: nothing was asked for that exists.
    expect(heard).toEqual([]);
  });

  it('is refused while playing', () => {
    const { player, sink, transport } = createRig(steps);
    player.play();
    transport.advance(A_MOMENT);

    const heard = heardDuring(sink, () => {
      expect(player.previewStep('b')).toBe(false);
    });

    expect(heard).toEqual([]);
  });

  it('is cut when playback starts, so that its queued release cannot end a note of the loop', () => {
    const { player, sink, transport } = createRig(steps);
    // The loop starts with the very chord that is previewed.
    player.previewStep('a');

    const heard = heardDuring(sink, () => {
      player.play();
      transport.advance(A_MOMENT);
    });

    expect(heard).toEqual([ALL_OFF, on(C_MAJOR, 0)]);
    expect(sink.sounding()).toEqual(C_MAJOR);
  });

  it('is not cut by playback when it has already ended', () => {
    const { player, sink, transport } = createRig(steps);
    player.previewStep('a');
    transport.letTimePass(1);

    const heard = heardDuring(sink, () => {
      player.play();
      transport.advance(A_MOMENT);
    });

    expect(heard).toEqual([on(C_MAJOR, 1)]);
  });

  it('is cut by stop while stopped, without a word to the subscribers', () => {
    const { player, sink, announced } = createRig(steps);
    player.previewStep('b');

    expect(heardDuring(sink, () => player.stop())).toEqual([ALL_OFF]);
    // There is nothing left to cut.
    expect(heardDuring(sink, () => player.stop())).toEqual([]);
    expect(announced).toEqual([]);
  });

  it('is cut by dispose, and refused afterwards', () => {
    const { player, sink } = createRig(steps);
    player.previewStep('b');

    expect(heardDuring(sink, () => player.dispose())).toEqual([ALL_OFF]);
    expect(heardDuring(sink, () => expect(player.previewStep('a')).toBe(false))).toEqual([]);
  });

  it('still tells the other sinks when one throws, and leaves a preview that stop can cut', () => {
    const store = createHandDrivenStore(stateOf([sequenceOf('q1', steps)]));
    const working = createRecordingSink();
    const failing: NoteSink = {
      noteOn: () => {
        throw new Error('the sink failed');
      },
      noteOff: () => {},
      allNotesOff: () => {},
    };
    const player = createPlayer({
      store,
      transport: createFakeTransport(),
      sinks: [failing, working],
    });

    expect(() => player.previewStep('b')).toThrow('the sink failed');

    expect(working.events).toEqual([on(F_MAJOR, 0), off(F_MAJOR, 0.5)]);
    expect(heardDuring(working, () => player.stop())).toEqual([ALL_OFF]);
  });
});

describe('toggle', () => {
  it('starts playback when stopped and stops it when playing', () => {
    const { player } = createRig([chord('a', 'C', QUARTER)]);

    player.toggle();
    expect(player.getState().status).toBe('playing');

    player.toggle();
    expect(player.getState().status).toBe('stopped');
  });

  it('stays stopped when there is nothing to play', () => {
    const { player } = createRig([]);

    player.toggle();

    expect(player.getState().status).toBe('stopped');
  });
});

describe('subscribe', () => {
  it('stops telling a listener that has unsubscribed', () => {
    const { player } = createRig([chord('a', 'C', QUARTER)]);
    const heard: PlayerState[] = [];
    const unsubscribe = player.subscribe((state) => heard.push(state));
    player.play();

    unsubscribe();
    player.stop();

    expect(heard).toEqual([playingAt(null, null)]);
  });
});

// ---------------------------------------------------------------------------
// The selection belongs to the user
// ---------------------------------------------------------------------------

describe('the selection', () => {
  it('is never changed by the player, which dispatches nothing at all', () => {
    const { player, transport, store } = createRig(
      [chord('a', 'C', QUARTER), chord('b', 'F', QUARTER), chord('c', 'G', HALF)],
      { selectedStepId: 'b' },
    );
    const stateBefore = store.getState();

    player.play();
    transport.advance(2.5);
    player.stop();
    player.toggle();
    transport.advance(0.5);
    player.dispose();

    expect(store.dispatched).toEqual([]);
    expect(store.getState()).toBe(stateBefore);
    expect(store.getState().selectedStepId).toBe('b');
  });

  it('changing it while playing neither moves the playhead nor touches the transport', () => {
    const { player, transport, sink, store, announced } = createRig([
      chord('a', 'C', QUARTER),
      chord('b', 'F', QUARTER),
    ]);
    player.play();
    transport.advance(0.125);
    const clearSchedule = vi.spyOn(transport, 'clearSchedule');
    const seek = vi.spyOn(transport, 'seek');
    const announcedBefore = announced.length;

    const heard = heardDuring(sink, () => changeState(store, { selectedStepId: 'b' }));

    expect(heard).toEqual([]);
    expect(clearSchedule).not.toHaveBeenCalled();
    expect(seek).not.toHaveBeenCalled();
    expect(player.getState()).toEqual(playingAt('a', 0));
    expect(announced).toHaveLength(announcedBefore);
  });
});

// ---------------------------------------------------------------------------
// Tempo
// ---------------------------------------------------------------------------

describe('a tempo change', () => {
  const steps = [chord('a', 'C', QUARTER), chord('b', 'F', QUARTER)];

  it('goes straight to the transport while playing, without rescheduling', () => {
    const { player, transport, sink, store } = createRig(steps);
    player.play();
    transport.advance(0.125);
    const clearSchedule = vi.spyOn(transport, 'clearSchedule');

    const heard = heardDuring(sink, () => changeState(store, { tempoBpm: 100 }));

    expect(transport.tempoBpm).toBe(100);
    expect(clearSchedule).not.toHaveBeenCalled();
    expect(transport.position()).toBe(0.125);
    expect(heard).toEqual([]);
  });

  it('is left alone while stopped and picked up by the next play', () => {
    const { player, transport, store } = createRig(steps);

    changeState(store, { tempoBpm: 100 });
    expect(transport.tempoBpm).toBe(120);

    player.play();
    expect(transport.tempoBpm).toBe(100);
  });

  it('is applied together with an edit made in the same change', () => {
    const { player, transport, store } = createRig(steps);
    player.play();
    transport.advance(0.125);

    store.setState(
      stateOf([sequenceOf('q1', [chord('a', 'C', HALF), chord('b', 'F', HALF)])], {
        tempoBpm: 60,
      }),
    );

    expect(transport.tempoBpm).toBe(60);
    expect(transport.loopLength).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Live edits
// ---------------------------------------------------------------------------

describe('editing the active sequence while it plays', () => {
  const a = chord('a', 'C', QUARTER);
  const b = chord('b', 'F', QUARTER);
  const c = chord('c', 'G', QUARTER);

  /** Plays a, b, c and stops the clock in the middle of b. */
  function playIntoB(options: RigOptions = {}): Rig {
    const rig = createRig([a, b, c], options);
    rig.player.play();
    rig.transport.advance(0.375);
    return rig;
  }

  it('stops when the sequence is emptied', () => {
    const { player, transport, sink, store } = playIntoB();

    editSteps(store, []);

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(transport.running).toBe(false);
    expect(transport.scheduledPositions).toEqual([]);
    expect(sink.sounding()).toEqual([]);
  });

  it('refuses a state that names an active sequence it does not hold, as activeSequence does', () => {
    const { store } = playIntoB();

    // A store never produces such a state; the player does not guess what it would mean.
    expect(() => changeState(store, { activeSequenceId: 'missing' })).toThrow(RangeError);
  });

  it('keeps its place in the step when the steps before it change', () => {
    const { player, transport, sink, store } = playIntoB();
    const inserted = chord('x', 'G', HALF);

    const heard = heardDuring(sink, () => editSteps(store, [inserted, a, b, c]));

    expect(transport.position()).toBe(0.875);
    expect(transport.loopLength).toBe(1.25);
    expect(transport.scheduledPositions).toEqual([0, 0.5, 0.75, 1]);
    expect(heard).toEqual([]);
    expect(player.getState()).toEqual(playingAt('b', 2));
  });

  it('follows the step under the playhead when that step is moved', () => {
    const { player, transport, store } = playIntoB();

    editSteps(store, [a, c, b]);

    expect(transport.position()).toBe(0.625);
    expect(player.getState()).toEqual(playingAt('b', 2));
  });

  it('pulls the playhead back inside a step that was shortened under it', () => {
    const long = chord('b', 'F', HALF);
    const { player, transport, sink, store } = createRig([a, long, c]);
    player.play();
    transport.advance(0.625);

    const heard = heardDuring(sink, () => editSteps(store, [a, chord('b', 'F', EIGHTH), c]));

    expect(transport.position()).toBeGreaterThan(0.25);
    expect(transport.position()).toBeLessThan(0.375);
    expect(heard).toEqual([]);
    expect(player.getState()).toEqual(playingAt('b', 1));
  });

  it('moves on to the next step at once after such a shortening', () => {
    const long = chord('b', 'F', HALF);
    const { player, transport, sink, store } = createRig([a, long, c]);
    player.play();
    transport.advance(0.625);
    editSteps(store, [a, chord('b', 'F', EIGHTH), c]);

    const heard = heardDuring(sink, () => transport.advance(A_MOMENT));

    expect(heard.map((event) => [event.type, event.pitches])).toEqual([
      ['off', F_MAJOR],
      ['on', G_MAJOR],
    ]);
    expect(player.getState()).toEqual(playingAt('c', 2));
  });

  it('continues with the step that took the place of a removed one', () => {
    const { player, transport, sink, store } = playIntoB();

    const heard = heardDuring(sink, () => editSteps(store, [a, c]));

    expect(transport.position()).toBe(0.25);
    expect(heard).toEqual([off(F_MAJOR, 0.375)]);
    expect(player.getState()).toEqual(playingAt('c', 1));
  });

  it('goes back to the start of the loop when the removed step was the last one', () => {
    const { player, transport, sink, store } = createRig([a, b]);
    player.play();
    transport.advance(0.375);

    const heard = heardDuring(sink, () => editSteps(store, [a]));

    expect(transport.position()).toBe(0);
    expect(heard).toEqual([off(F_MAJOR, 0.375)]);
    expect(player.getState()).toEqual(playingAt('a', 0));
  });

  it('starts the loop over when the transport cannot say where it is', () => {
    const { player, transport, sink, store } = playIntoB({
      wrapTransport: (fake) => ({ ...fake, position: () => Number.NaN }),
    });

    const heard = heardDuring(sink, () => editSteps(store, [a, b, chord('c', 'G', HALF)]));

    expect(transport.position()).toBe(0);
    expect(heard).toEqual([off(F_MAJOR, 0.375)]);
    expect(player.getState()).toEqual(playingAt('a', 0));
  });

  it('announces the step under the playhead after the edit', () => {
    const { store, announced } = playIntoB();

    editSteps(store, [a, c]);

    expect(announced.at(-1)).toEqual(playingAt('c', 1));
  });

  it('callbacks of the schedule from before the edit do nothing', () => {
    const handed: ((audioTime: number) => void)[] = [];
    const { sink, store, announced } = playIntoB({ wrapTransport: rememberingCallbacks(handed) });
    const fromBeforeTheEdit = [...handed];
    editSteps(store, [a, b, chord('c', 'G', HALF)]);
    const announcedBefore = announced.length;

    const heard = heardDuring(sink, () => {
      for (const callback of fromBeforeTheEdit) {
        callback(9);
      }
    });

    expect(fromBeforeTheEdit).toHaveLength(3);
    expect(heard).toEqual([]);
    expect(announced).toHaveLength(announcedBefore);
  });

  it('ignores an edit of a sequence that is not the active one', () => {
    const other = sequenceOf('q2', [chord('x', 'G', HALF)]);
    const { player, transport, sink, store, announced } = playIntoB({ otherSequences: [other] });
    const clearSchedule = vi.spyOn(transport, 'clearSchedule');
    const announcedBefore = announced.length;
    const state = store.getState();
    const [active] = state.sequences;
    if (active === undefined) {
      throw new Error('the rig has an active sequence');
    }

    const heard = heardDuring(sink, () =>
      store.setState({ ...state, sequences: [active, sequenceOf('q2', [chord('y', 'C', HALF)])] }),
    );

    expect(heard).toEqual([]);
    expect(clearSchedule).not.toHaveBeenCalled();
    expect(player.getState()).toEqual(playingAt('b', 1));
    expect(announced).toHaveLength(announcedBefore);
  });

  it('leaves the transport alone when the sequence gets a new name but keeps its steps', () => {
    const { player, transport, sink, store, announced } = playIntoB();
    const clearSchedule = vi.spyOn(transport, 'clearSchedule');
    const seek = vi.spyOn(transport, 'seek');
    const announcedBefore = announced.length;
    const state = store.getState();

    const heard = heardDuring(sink, () =>
      store.setState({
        ...state,
        sequences: state.sequences.map((sequence) => ({ ...sequence, name: 'verse' })),
      }),
    );

    expect(heard).toEqual([]);
    expect(clearSchedule).not.toHaveBeenCalled();
    expect(seek).not.toHaveBeenCalled();
    expect(announced).toHaveLength(announcedBefore);
    expect(player.getState()).toEqual(playingAt('b', 1));
  });

  it('ignores edits while stopped, and the next play uses the sequence as it then is', () => {
    const { player, transport, store } = createRig([a, b, c]);
    const seek = vi.spyOn(transport, 'seek');

    editSteps(store, [a, b]);
    expect(seek).not.toHaveBeenCalled();
    expect(transport.scheduledPositions).toEqual([]);

    player.play();
    expect(transport.loopLength).toBe(0.5);
  });

  it('follows an edit that a listener makes while the playhead is moving', () => {
    const { player, transport, sink, store } = createRig([a, b, c]);
    let edited = false;
    player.subscribe((state) => {
      if (state.status === 'playing' && state.playheadStepId === 'b' && !edited) {
        edited = true;
        editSteps(store, [a, chord('b', 'G', QUARTER), c]);
      }
    });
    player.play();

    transport.advance(0.375);

    expect(sink.sounding()).toEqual(G_MAJOR);
    expect(player.getState()).toEqual(playingAt('b', 1));
    expect(transport.position()).toBe(0.375);
  });
});

describe('a transport whose position runs a hair ahead of its callbacks', () => {
  const a = chord('a', 'C', QUARTER);
  const b = chord('b', 'F', QUARTER);
  const c = chord('c', 'G', QUARTER);
  const A_HAIR = 2 ** -40;

  /** Plays a and stops the clock on the start of b: b is still due, yet the position is past it. */
  function playUpToB(): Rig {
    const rig = createRig([a, b, c], {
      wrapTransport: (fake) => ({ ...fake, position: () => fake.position() + A_HAIR }),
    });
    rig.player.play();
    rig.transport.advance(0.25);
    return rig;
  }

  it('puts the transport back on the start of the step that is still due', () => {
    const { transport, store } = playUpToB();

    editSteps(store, [a, b, chord('c', 'G', HALF)]);

    expect(transport.position()).toBe(0.25);
  });

  it('strikes that step once, when its callback comes, and not at the edit', () => {
    const { transport, sink, store } = playUpToB();

    const heardAtEdit = heardDuring(sink, () => editSteps(store, [a, b, chord('c', 'G', HALF)]));
    const heardNext = heardDuring(sink, () => transport.advance(A_MOMENT));

    expect(heardAtEdit).toEqual([off(C_MAJOR, 0.25)]);
    expect(heardNext).toEqual([on(F_MAJOR, 0.25)]);
  });

  it('reports the step that is due as the one under the playhead', () => {
    const { player, store } = playUpToB();

    editSteps(store, [a, b, chord('c', 'G', HALF)]);

    expect(player.getState()).toEqual(playingAt('b', 1));
  });

  it('takes the position at its word once the callback of the step has run', () => {
    const { transport, sink, store } = playUpToB();
    transport.advance(0.125);

    const heard = heardDuring(sink, () => editSteps(store, [a, b, chord('c', 'G', HALF)]));

    expect(heard).toEqual([]);
    expect(transport.position()).toBe(0.375 + A_HAIR);
  });
});

describe('an edit made the instant a step starts', () => {
  const a = chord('a', 'C', QUARTER);
  const b = chord('b', 'F', QUARTER);
  const c = chord('c', 'G', QUARTER);

  /** Edits the sequence from a listener, as soon as the playhead arrives on b. */
  function editOnArrivalAtB(rig: Rig, steps: readonly Step<Chord>[]): void {
    let edited = false;
    rig.player.subscribe((state) => {
      if (state.status === 'playing' && state.playheadStepId === 'b' && !edited) {
        edited = true;
        editSteps(rig.store, steps);
      }
    });
  }

  it('does not strike the step again when the edit leaves it as it is', () => {
    const rig = createRig([a, b, c]);
    editOnArrivalAtB(rig, [a, b, chord('c', 'G', HALF)]);
    rig.player.play();

    rig.transport.advance(0.375);

    expect(rig.sink.events).toEqual([on(C_MAJOR, 0), off(C_MAJOR, 0.25), on(F_MAJOR, 0.25)]);
  });

  it('strikes the step with its new pitches when the edit changes them', () => {
    const rig = createRig([a, b, c]);
    editOnArrivalAtB(rig, [a, chord('b', 'G', QUARTER), c]);
    rig.player.play();

    rig.transport.advance(0.375);

    expect(rig.sink.sounding()).toEqual(G_MAJOR);
    expect(rig.sink.events.filter((event) => event.type === 'on')).toEqual([
      on(C_MAJOR, 0),
      on(F_MAJOR, 0.25),
      on(G_MAJOR, 0.25),
    ]);
  });

  it('strikes the step again on the next pass of the loop', () => {
    const rig = createRig([a, b]);
    editOnArrivalAtB(rig, [a, b, c]);
    rig.player.play();
    rig.transport.advance(0.375);

    const heard = heardDuring(rig.sink, () => rig.transport.advance(0.75));

    expect(heard).toEqual([
      off(F_MAJOR, 0.5),
      on(G_MAJOR, 0.5),
      off(G_MAJOR, 0.75),
      on(C_MAJOR, 0.75),
      off(C_MAJOR, 1),
      on(F_MAJOR, 1),
    ]);
  });
});

describe('listeners', () => {
  const steps = [chord('a', 'C', QUARTER), chord('b', 'F', QUARTER)];

  it('hear the states in the order they came about, also when one of them stops the player', () => {
    const { player } = createRig(steps);
    player.subscribe((state) => {
      if (state.status === 'playing') {
        player.stop();
      }
    });
    const heardLater: PlayerState[] = [];
    player.subscribe((state) => heardLater.push(state));

    player.play();

    expect(heardLater).toEqual([playingAt(null, null), { status: 'stopped' }]);
  });

  it('count twice when the same function subscribes twice, and leave one at a time', () => {
    const { player } = createRig(steps);
    const heard: PlayerState[] = [];
    const listener = (state: PlayerState): void => {
      heard.push(state);
    };
    const unsubscribeFirst = player.subscribe(listener);
    player.subscribe(listener);

    player.play();
    unsubscribeFirst();
    player.stop();

    expect(heard).toEqual([playingAt(null, null), playingAt(null, null), { status: 'stopped' }]);
  });
});

describe('sinks that fail or interfere', () => {
  const steps = [chord('a', 'C', QUARTER), chord('b', 'F', QUARTER), chord('c', 'G', QUARTER)];

  function rigWithSinks(sinks: readonly NoteSink[]): { player: Player; transport: FakeTransport } {
    const store = createHandDrivenStore(stateOf([sequenceOf('q1', steps)]));
    const transport = createFakeTransport();
    const player = createPlayer({ store, transport, sinks });
    return { player, transport };
  }

  it('tell every sink of a release before any sink of the strike that follows', () => {
    const calls: string[] = [];
    const named = (name: string): NoteSink => ({
      noteOn: () => calls.push(`${name} on`),
      noteOff: () => calls.push(`${name} off`),
      allNotesOff: () => calls.push(`${name} all off`),
    });
    const { player, transport } = rigWithSinks([named('first'), named('second')]);
    player.play();

    transport.advance(0.375);

    expect(calls).toEqual([
      'first on',
      'second on',
      'first off',
      'second off',
      'first on',
      'second on',
    ]);
  });

  it('a sink that throws does not keep the others from being told, then or later', () => {
    const healthy = createRecordingSink();
    const failing: NoteSink = {
      noteOn(pitches) {
        if (pitches[0] === F_MAJOR[0]) {
          throw new Error('the port is closed');
        }
      },
      noteOff: () => {},
      allNotesOff: () => {},
    };
    const { player, transport } = rigWithSinks([failing, healthy]);
    player.play();

    expect(() => transport.advance(0.375)).toThrow('the port is closed');
    transport.advance(0.375);

    expect(healthy.events).toEqual([
      on(C_MAJOR, 0),
      off(C_MAJOR, 0.25),
      on(F_MAJOR, 0.25),
      off(F_MAJOR, 0.5),
      on(G_MAJOR, 0.5),
    ]);
  });

  it('a sink that throws on allNotesOff does not keep the player from stopping', () => {
    const healthy = createRecordingSink();
    const failing: NoteSink = {
      noteOn: () => {},
      noteOff: () => {},
      allNotesOff: () => {
        throw new Error('the port is closed');
      },
    };
    const { player, transport } = rigWithSinks([failing, healthy]);
    player.play();
    transport.advance(0.125);

    expect(() => player.stop()).toThrow('the port is closed');

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(healthy.sounding()).toEqual([]);
    expect(transport.running).toBe(false);
  });

  it('a sink that stops the player while it is told to sound leaves no sink with a note on', () => {
    const first = createRecordingSink();
    const second = createRecordingSink();
    const players: Player[] = [];
    const stopping: NoteSink = {
      ...first,
      noteOn(pitches, audioTime) {
        first.noteOn(pitches, audioTime);
        if (pitches[0] === F_MAJOR[0]) {
          players[0]?.stop();
        }
      },
    };
    const { player, transport } = rigWithSinks([stopping, second]);
    players.push(player);
    player.play();

    transport.advance(0.375);

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(first.sounding()).toEqual([]);
    expect(second.events.at(-1)?.type).toBe('allOff');
    expect(second.events.filter((event) => event.type === 'on')).toEqual([on(C_MAJOR, 0)]);
  });
});

describe('switching to another sequence while playing', () => {
  const first = [chord('a', 'C', HALF)];
  const second = sequenceOf('q2', [chord('x', 'F', QUARTER), chord('y', 'G', QUARTER)]);

  function playFirstThenSwitch(): Rig {
    const rig = createRig(first, { otherSequences: [second] });
    rig.player.play();
    rig.transport.advance(0.25);
    return rig;
  }

  it('starts the other sequence from its beginning', () => {
    const { transport, store } = playFirstThenSwitch();

    changeState(store, { activeSequenceId: 'q2' });

    expect(transport.position()).toBe(0);
    expect(transport.loopLength).toBe(0.5);
    expect(transport.scheduledPositions).toEqual([0, 0.25]);
    expect(transport.running).toBe(true);
  });

  it('reports the new sequence and its first step', () => {
    const { player, store, announced } = playFirstThenSwitch();

    changeState(store, { activeSequenceId: 'q2' });

    const expected = { status: 'playing', sequenceId: 'q2', playheadStepId: 'x', eventIndex: 0 };
    expect(player.getState()).toEqual(expected);
    expect(announced.at(-1)).toEqual(expected);
  });

  it('silences the old sequence now and strikes the first step of the new one once', () => {
    const { transport, sink, store } = playFirstThenSwitch();

    const heardAtSwitch = heardDuring(sink, () => changeState(store, { activeSequenceId: 'q2' }));
    const heardNext = heardDuring(sink, () => transport.advance(A_MOMENT));

    expect(heardAtSwitch).toEqual([off(C_MAJOR, 0.25)]);
    expect(heardNext).toEqual([on(F_MAJOR, 0.25)]);
  });

  it('starts from the beginning even when the other sequence shares a step id', () => {
    const lookalike = sequenceOf('q2', [chord('x', 'F', QUARTER), chord('a', 'G', QUARTER)]);
    const { player, transport, store } = createRig(first, { otherSequences: [lookalike] });
    player.play();
    transport.advance(0.125);

    changeState(store, { activeSequenceId: 'q2' });

    expect(transport.position()).toBe(0);
  });
});

describe('rule 6: re-timing what sounds after an edit', () => {
  const a = chord('a', 'C', QUARTER);
  const b = chord('b', 'F', QUARTER);
  const c = chord('c', 'G', QUARTER);

  function playIntoB(steps: readonly Step<Chord>[]): Rig {
    const rig = createRig(steps);
    rig.player.play();
    rig.transport.advance(0.375);
    return rig;
  }

  it('leaves the note ringing when the event under the playhead still has its pitches', () => {
    const { sink, store } = playIntoB([a, b, c]);

    const heard = heardDuring(sink, () => editSteps(store, [a, b, chord('c', 'C', HALF)]));

    expect(heard).toEqual([]);
    expect(sink.sounding()).toEqual(F_MAJOR);
  });

  it('releases a note left ringing when the next event starts, as the new schedule says', () => {
    const { transport, sink, store } = playIntoB([a, b, c]);
    editSteps(store, [a, chord('b', 'F', HALF), c]);

    const heardBeforeTheNewEnd = heardDuring(sink, () => transport.advance(0.25));
    const heardAtTheNewEnd = heardDuring(sink, () => transport.advance(0.25));

    expect(heardBeforeTheNewEnd).toEqual([]);
    expect(heardAtTheNewEnd).toEqual([off(F_MAJOR, 0.75), on(G_MAJOR, 0.75)]);
  });

  it('replaces the sound at once when the step under the playhead gets another payload', () => {
    const { player, sink, store } = playIntoB([a, b, c]);

    const heard = heardDuring(sink, () => editSteps(store, [a, chord('b', 'G', QUARTER), c]));

    expect(heard).toEqual([off(F_MAJOR, 0.375), on(G_MAJOR, 0.375)]);
    expect(player.getState()).toEqual(playingAt('b', 1));
  });

  it('releases the replaced sound when the next event starts', () => {
    const { transport, sink, store } = playIntoB([a, b, c]);
    editSteps(store, [a, chord('b', 'C', QUARTER), c]);

    const heard = heardDuring(sink, () => transport.advance(0.25));

    expect(heard).toEqual([off(C_MAJOR, 0.5), on(G_MAJOR, 0.5)]);
  });

  it('goes silent when the step under the playhead becomes a rest', () => {
    const { sink, store } = playIntoB([a, b, c]);

    const heard = heardDuring(sink, () =>
      editSteps(store, [a, chord('b', 'F', QUARTER, { rest: true }), c]),
    );

    expect(heard).toEqual([off(F_MAJOR, 0.375)]);
  });

  it('starts sounding when the rest under the playhead becomes a sounding step', () => {
    const { sink, store } = playIntoB([a, chord('b', 'F', QUARTER, { rest: true }), c]);

    const heard = heardDuring(sink, () => editSteps(store, [a, b, c]));

    expect(heard).toEqual([on(F_MAJOR, 0.375)]);
  });

  it('stays silent when a rest under the playhead stays a rest', () => {
    const rest = chord('b', 'F', QUARTER, { rest: true });
    const { sink, store } = playIntoB([a, rest, c]);

    const heard = heardDuring(sink, () => editSteps(store, [a, rest, chord('c', 'C', HALF)]));

    expect(heard).toEqual([]);
  });

  it('leaves the note ringing when the tied step under the playhead is untied', () => {
    const tied = chord('b', 'C', QUARTER, { tie: true });
    const { player, transport, sink, store } = playIntoB([a, tied, c]);

    const heardAtEdit = heardDuring(sink, () => editSteps(store, [a, chord('b', 'C', QUARTER), c]));
    const heardAfter = heardDuring(sink, () => transport.advance(A_MOMENT));

    expect(heardAtEdit).toEqual([]);
    expect(heardAfter).toEqual([]);
    expect(player.getState()).toEqual(playingAt('b', 1));
  });

  it('sounds the remainder of a tied run the playhead lands in after the edit', () => {
    const { player, sink, store } = playIntoB([a, b, c]);

    const heard = heardDuring(sink, () =>
      editSteps(store, [a, chord('b', 'C', QUARTER, { tie: true }), c]),
    );

    expect(heard).toEqual([off(F_MAJOR, 0.375), on(C_MAJOR, 0.375)]);
    expect(player.getState()).toEqual(playingAt('b', 0));
  });

  it('at the exact start of an event it only silences the old sound: one strike follows', () => {
    const { transport, sink, store } = playIntoB([a, b, c]);

    const heardAtEdit = heardDuring(sink, () => editSteps(store, [a, c]));
    const heardNext = heardDuring(sink, () => transport.advance(A_MOMENT));

    expect(transport.position()).toBe(0.25 + A_MOMENT);
    expect(heardAtEdit).toEqual([off(F_MAJOR, 0.375)]);
    expect(heardNext).toEqual([on(G_MAJOR, 0.375)]);
  });

  it('compares what sounds with the event as the sinks hear it, transposed', () => {
    const rig = createRig([a, b, c], { transposeSemitones: 2 });
    rig.player.play();
    rig.transport.advance(0.375);

    const heard = heardDuring(rig.sink, () => editSteps(rig.store, [a, b, chord('c', 'C', HALF)]));

    expect(heard).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Transposition
// ---------------------------------------------------------------------------

describe('transposition', () => {
  it('adds the semitones to every pitch on its way to the sinks', () => {
    const { player, transport, sink } = createRig(
      [chord('a', 'C', QUARTER), chord('b', 'F', QUARTER)],
      { transposeSemitones: -9 },
    );
    player.play();

    transport.advance(0.375);

    expect(sink.events).toEqual([
      on([51, 55, 58], 0),
      off([51, 55, 58], 0.25),
      on([56, 60, 63], 0.25),
    ]);
  });

  it('drops the pitches that leave the MIDI range', () => {
    const { player, transport, sink } = createRig(
      [chord('a', 'top', QUARTER), chord('b', 'C', QUARTER)],
      { transposeSemitones: 5 },
    );
    player.play();

    transport.advance(0.375);

    expect(sink.events).toEqual([on([125], 0), off([125], 0.25), on([65, 69, 72], 0.25)]);
  });

  it('keeps the highest and the lowest MIDI note', () => {
    const { player, transport, sink } = createRig([chord('a', 'top', QUARTER)], {
      transposeSemitones: -120,
    });
    player.play();

    transport.advance(A_MOMENT);

    expect(sink.events).toEqual([on([0, 7], 0)]);
  });

  it('sends nothing for an event whose pitches all leave the range', () => {
    const { player, transport, sink } = createRig(
      [chord('a', 'top', QUARTER), chord('b', 'C', QUARTER)],
      { transposeSemitones: 12 },
    );
    player.play();

    transport.advance(0.375);

    expect(sink.events).toEqual([on([72, 76, 79], 0.25)]);
  });

  it('is zero unless asked for', () => {
    const store = createHandDrivenStore(stateOf([sequenceOf('q1', [chord('a', 'C', QUARTER)])]));
    const transport = createFakeTransport();
    const sink = createRecordingSink();
    const player = createPlayer({ store, transport, sinks: [sink] });

    player.play();
    transport.advance(A_MOMENT);

    expect(sink.events).toEqual([on(C_MAJOR, 0)]);
  });

  it.each([0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'must be a whole number of semitones: createPlayer throws a RangeError for %s',
    (transposeSemitones) => {
      const store = createHandDrivenStore(stateOf([sequenceOf('q1', [])]));
      const options = { store, transport: createFakeTransport(), sinks: [], transposeSemitones };

      expect(() => createPlayer(options)).toThrow(RangeError);
    },
  );
});

// ---------------------------------------------------------------------------
// Dispose
// ---------------------------------------------------------------------------

describe('dispose', () => {
  const steps = [chord('a', 'C', QUARTER), chord('b', 'F', QUARTER)];

  it('stops playback and silences the sinks', () => {
    const { player, transport, sink } = createRig(steps);
    player.play();
    transport.advance(0.125);

    player.dispose();

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(transport.running).toBe(false);
    expect(sink.sounding()).toEqual([]);
  });

  it('detaches from the store', () => {
    const { player, store } = createRig(steps);
    expect(store.listenerCount).toBe(1);

    player.dispose();

    expect(store.listenerCount).toBe(0);
  });

  it('makes play() return false from then on', () => {
    const { player, transport } = createRig(steps);

    player.dispose();

    expect(player.play()).toBe(false);
    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(transport.running).toBe(false);
  });

  it('may be called twice', () => {
    const { player, sink } = createRig(steps);
    player.play();

    player.dispose();
    const heard = heardDuring(sink, () => player.dispose());

    expect(heard).toEqual([]);
  });

  it('is final even when a listener throws on the last "stopped"', () => {
    const { player, transport, store } = createRig(steps);
    player.subscribe((state) => {
      if (state.status === 'stopped') {
        throw new Error('the view is gone');
      }
    });
    player.play();

    expect(() => player.dispose()).toThrow('the view is gone');

    expect(store.listenerCount).toBe(0);
    expect(player.play()).toBe(false);
    expect(transport.running).toBe(false);
  });

  it('is final even when a listener answers every "stopped" with play()', () => {
    const { player, transport } = createRig(steps);
    player.subscribe((state) => {
      if (state.status === 'stopped') {
        player.play();
      }
    });
    player.play();

    player.dispose();

    expect(player.getState()).toEqual({ status: 'stopped' });
    expect(transport.running).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

const NAMES: readonly ChordName[] = ['C', 'F', 'G', 'top'];
const LENGTHS: readonly Duration[] = [EIGHTH, QUARTER, HALF];
const STEP_IDS: readonly StepId[] = ['s1', 's2', 's3', 's4', 's5'];

/** Steps with ids from a small pool, so that edits keep, drop, move and change steps alike. */
const stepsArbitrary: fc.Arbitrary<readonly Step<Chord>[]> = fc.uniqueArray(
  fc
    .record({
      id: fc.constantFrom(...STEP_IDS),
      name: fc.constantFrom(...NAMES),
      length: fc.constantFrom(...LENGTHS),
      tie: fc.boolean(),
      rest: fc.boolean(),
    })
    .map(({ id, name, length, ...traits }) => chord(id, name, length, traits)),
  { selector: (step) => step.id, maxLength: STEP_IDS.length },
);

const someStepsArbitrary = stepsArbitrary.filter((steps) => steps.length > 0);

type Action =
  | { readonly type: 'advance'; readonly sixteenths: number }
  | { readonly type: 'edit'; readonly steps: readonly Step<Chord>[] }
  | { readonly type: 'select'; readonly pick: number }
  | { readonly type: 'switch' }
  | { readonly type: 'stop' }
  | { readonly type: 'play' };

const advanceArbitrary = fc
  .integer({ min: 1, max: 20 })
  .map((sixteenths): Action => ({ type: 'advance', sixteenths }));
const editArbitrary = stepsArbitrary.map((steps): Action => ({ type: 'edit', steps }));
const selectArbitrary = fc.nat().map((pick): Action => ({ type: 'select', pick }));

const actionArbitrary: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: advanceArbitrary },
  { weight: 6, arbitrary: editArbitrary },
  { weight: 1, arbitrary: selectArbitrary },
  { weight: 1, arbitrary: fc.constant<Action>({ type: 'switch' }) },
  { weight: 1, arbitrary: fc.constant<Action>({ type: 'stop' }) },
  { weight: 2, arbitrary: fc.constant<Action>({ type: 'play' }) },
);

/** Step ids are unique across sequences, so each sequence marks the pool ids as its own. */
function ownedBy(sequenceId: SequenceId, steps: readonly Step<Chord>[]): readonly Step<Chord>[] {
  return steps.map((step) => ({ ...step, id: `${sequenceId}.${step.id}` }));
}

function perform(rig: Rig, action: Action): void {
  const state = rig.store.getState();
  switch (action.type) {
    case 'advance':
      rig.transport.advance(action.sixteenths / 16);
      break;
    case 'edit':
      changeState(rig.store, { selectedStepId: null });
      editSteps(rig.store, ownedBy(state.activeSequenceId, action.steps));
      break;
    case 'select': {
      const { steps } = activeSequenceOf(rig.store);
      changeState(rig.store, {
        selectedStepId: steps[action.pick % (steps.length + 1)]?.id ?? null,
      });
      break;
    }
    case 'switch':
      changeState(rig.store, {
        activeSequenceId: state.activeSequenceId === 'q1' ? 'q2' : 'q1',
        selectedStepId: null,
      });
      break;
    case 'stop':
      rig.player.stop();
      break;
    case 'play':
      rig.player.play();
      break;
  }
}

function transposed(pitches: readonly MidiNote[], semitones: number): readonly MidiNote[] {
  return pitches.map((pitch) => pitch + semitones).filter((pitch) => pitch >= 0 && pitch <= 127);
}

/**
 * Checks, a moment after an action, that the sinks sound the event at the
 * point played last and that the player reports the step there. The position
 * itself is the point about to be played, so the point played last lies just
 * before it.
 */
function expectSoundAndPlayheadToMatch(rig: Rig, transposeSemitones: number): void {
  rig.transport.advance(A_MOMENT);

  const state = rig.player.getState();
  const isPlaying = state.status === 'playing';
  const active = activeSequenceOf(rig.store);
  const timeline = compile(active, chordKind);
  const lastPlayedPoint = rig.transport.position() - A_MOMENT / 2;
  const event = isPlaying ? eventAt(timeline, lastPlayedPoint) : null;
  const span = isPlaying ? spanAt(timeline, lastPlayedPoint) : null;
  const expectedPitches = transposed(event?.pitches ?? [], transposeSemitones);

  expect(rig.sink.sounding()).toEqual([...expectedPitches].sort((x, y) => x - y));
  expect(rig.transport.running).toBe(isPlaying);
  if (isPlaying) {
    expect(state).toEqual({
      status: 'playing',
      sequenceId: active.id,
      playheadStepId: span?.stepId,
      eventIndex: span?.eventIndex,
    });
  }
}

describe('the player, through any run of edits and playback', () => {
  it('sounds exactly the event under the playhead and reports the step there', () => {
    fc.assert(
      fc.property(
        someStepsArbitrary,
        stepsArbitrary,
        fc.constantFrom(0, -9, 5),
        fc.array(actionArbitrary, { maxLength: 30 }),
        (firstSteps, secondSteps, transposeSemitones, actions) => {
          const rig = createRig(ownedBy('q1', firstSteps), {
            transposeSemitones,
            otherSequences: [sequenceOf('q2', ownedBy('q2', secondSteps))],
          });

          rig.player.play();
          expectSoundAndPlayheadToMatch(rig, transposeSemitones);
          for (const action of actions) {
            perform(rig, action);
            expectSoundAndPlayheadToMatch(rig, transposeSemitones);
          }
        },
      ),
    );
  });

  it('never strikes an event while another is still sounding', () => {
    fc.assert(
      fc.property(
        someStepsArbitrary,
        fc.array(actionArbitrary, { maxLength: 30 }),
        (steps, actions) => {
          const rig = createRig(ownedBy('q1', steps), {
            otherSequences: [sequenceOf('q2', ownedBy('q2', steps))],
          });
          rig.player.play();
          for (const action of actions) {
            perform(rig, action);
            rig.transport.advance(A_MOMENT);
          }

          const replay = createRecordingSink();
          for (const event of rig.sink.events) {
            if (event.type === 'on') {
              expect(replay.sounding()).toEqual([]);
              replay.noteOn(event.pitches, event.audioTime);
            } else if (event.type === 'off') {
              expect(replay.sounding()).toEqual([...event.pitches].sort((x, y) => x - y));
              replay.noteOff(event.pitches, event.audioTime);
            } else {
              replay.allNotesOff();
            }
          }
        },
      ),
    );
  });

  it('nothing sounds after stop, and nothing left over can make a sound', () => {
    fc.assert(
      fc.property(
        someStepsArbitrary,
        fc.array(actionArbitrary, { maxLength: 20 }),
        (steps, actions) => {
          const handed: ((audioTime: number) => void)[] = [];
          const rig = createRig(ownedBy('q1', steps), {
            otherSequences: [sequenceOf('q2', ownedBy('q2', steps))],
            wrapTransport: rememberingCallbacks(handed),
          });
          rig.player.play();
          for (const action of actions) {
            perform(rig, action);
          }

          rig.player.stop();
          const heardAfterStop = heardDuring(rig.sink, () => {
            for (const callback of handed) {
              callback(rig.transport.now());
            }
            rig.transport.start();
            rig.transport.advance(4);
          });

          expect(rig.sink.sounding()).toEqual([]);
          expect(heardAfterStop).toEqual([]);
          expect(rig.player.getState()).toEqual({ status: 'stopped' });
          expect(rig.transport.scheduledPositions).toEqual([]);
        },
      ),
    );
  });
});

// ---------------------------------------------------------------------------
// Properties of previews
// ---------------------------------------------------------------------------

type PreviewAction =
  | { readonly type: 'preview'; readonly pick: number }
  | { readonly type: 'wait'; readonly sixteenths: number }
  | { readonly type: 'play' }
  | { readonly type: 'stop' };

const previewActionArbitrary: fc.Arbitrary<PreviewAction> = fc.oneof(
  { weight: 5, arbitrary: fc.nat().map((pick): PreviewAction => ({ type: 'preview', pick })) },
  {
    weight: 4,
    arbitrary: fc
      .integer({ min: 1, max: 12 })
      .map((sixteenths): PreviewAction => ({ type: 'wait', sixteenths })),
  },
  { weight: 2, arbitrary: fc.constant<PreviewAction>({ type: 'play' }) },
  { weight: 2, arbitrary: fc.constant<PreviewAction>({ type: 'stop' }) },
);

/** True when no call is timed earlier than one before it, counted afresh after every allNotesOff. */
function isInTimeOrder(events: readonly SinkEvent[]): boolean {
  let latest = Number.NEGATIVE_INFINITY;
  for (const event of events) {
    if (event.type === 'allOff') {
      latest = Number.NEGATIVE_INFINITY;
    } else if (event.audioTime < latest) {
      return false;
    } else {
      latest = event.audioTime;
    }
  }
  return true;
}

describe('previews, through any run of previews, waiting and playback', () => {
  /** Lets a sixteenth-note's worth of time pass per unit: by playing on, or on the clock of a stopped transport. */
  function wait(rig: Rig, sixteenths: number): void {
    if (rig.transport.running) {
      rig.transport.advance(sixteenths / 16);
    } else {
      rig.transport.letTimePass(sixteenths / 16);
    }
  }

  function performPreviewAction(rig: Rig, action: PreviewAction, transposeSemitones: number): void {
    switch (action.type) {
      case 'preview': {
        const { steps } = activeSequenceOf(rig.store);
        const step = steps[action.pick % steps.length];
        const isStopped = rig.player.getState().status === 'stopped';
        const audible =
          step !== undefined &&
          !step.rest &&
          transposed(CHORD_PITCHES[step.payload.name], transposeSemitones).length > 0;
        expect(rig.player.previewStep(step?.id ?? 'nope')).toBe(isStopped && audible);
        break;
      }
      case 'wait':
        wait(rig, action.sixteenths);
        break;
      case 'play':
        rig.player.play();
        break;
      case 'stop':
        rig.player.stop();
        break;
    }
  }

  it('sound exactly when stopped, and never hand a sink a call timed before an earlier one', () => {
    fc.assert(
      fc.property(
        someStepsArbitrary,
        fc.constantFrom(0, -9, 5),
        fc.array(previewActionArbitrary, { maxLength: 30 }),
        (steps, transposeSemitones, actions) => {
          const rig = createRig(steps, { transposeSemitones });
          for (const action of actions) {
            performPreviewAction(rig, action, transposeSemitones);
            expect(isInTimeOrder(rig.sink.events)).toBe(true);
          }
        },
      ),
    );
  });

  it('leave nothing that stop does not silence', () => {
    fc.assert(
      fc.property(
        someStepsArbitrary,
        fc.array(previewActionArbitrary, { maxLength: 30 }),
        (steps, actions) => {
          const rig = createRig(steps);
          for (const action of actions) {
            performPreviewAction(rig, action, 0);
          }

          rig.player.stop();
          const lastAllOff = rig.sink.events.findLastIndex((event) => event.type === 'allOff');
          const callsAfterLastAllOff = rig.sink.events.slice(lastAllOff + 1);

          // Whatever was told to the sinks after they were last silenced lies in the past by now.
          const isOver = (event: SinkEvent): boolean =>
            event.audioTime !== null && event.audioTime <= rig.transport.now();
          expect(callsAfterLastAllOff.every(isOver)).toBe(true);
          expect(rig.sink.sounding()).toEqual([]);
        },
      ),
    );
  });
});
