import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { MidiNote } from '../pitch/types.ts';
import { duration, isOnLadder, NOTE_DURATION_LADDER } from '../time/duration.ts';
import { MAX_TAKE_SLOTS } from './quantize.ts';
import { createRecorder } from './recorder.ts';
import type {
  Command,
  Recorder,
  RecorderState,
  SequencerState,
  StepDraft,
  StepId,
  StepKind,
  Store,
} from './types.ts';

// ---------------------------------------------------------------------------
// A local kind and a hand-driven store, so these tests need neither the real
// note kind nor the real store
// ---------------------------------------------------------------------------

/** One piano key. Pitches outside the 88 keys cannot be played on it. */
interface Key {
  readonly key: MidiNote;
}

const LOWEST_KEY = 21;
const HIGHEST_KEY = 108;
const PITCH_BELOW_THE_KEYBOARD = 10;
const SILENT_KEY: Key = { key: 0 };

function isOnKeyboard(pitch: MidiNote): boolean {
  return Number.isInteger(pitch) && pitch >= LOWEST_KEY && pitch <= HIGHEST_KEY;
}

const keyKind: StepKind<Key> = {
  id: 'key',
  pitches: (payload) => [payload.key],
  equals: (a, b) => a.key === b.key,
  label: (payload) => `key ${payload.key}`,
  defaultPayload: SILENT_KEY,
  fromPitch: (pitch) => (isOnKeyboard(pitch) ? { key: pitch } : null),
  textCodec: {
    parseEntry: () => ({ ok: false, message: 'Keys are not read from text in these tests' }),
    formatEntry: (step) => `${step.payload.key}`,
  },
};

/** The same kind without a way to build payloads from pitches, like the chord kind. */
const kindWithoutPitchInput: StepKind<Key> = {
  id: 'key-without-pitch-input',
  pitches: keyKind.pitches,
  equals: keyKind.equals,
  label: keyKind.label,
  defaultPayload: SILENT_KEY,
  textCodec: keyKind.textCodec,
};

interface FakeStore {
  readonly store: Store<Key>;
  /** Every command that was dispatched, in order. */
  readonly dispatched: Command<Key>[];
  setTempo(bpm: number): void;
  /** Called at the start of every dispatch. */
  onDispatch: () => void;
  /** The step ids every dispatch reports as created. */
  createdStepIds: readonly StepId[];
}

/** A store that only remembers what it was asked to do. Its tempo is 120 unless set. */
function createFakeStore(kind: StepKind<Key> = keyKind): FakeStore {
  let state: SequencerState<Key> = {
    sequences: [{ id: 'q1', name: null, steps: [] }],
    activeSequenceId: 'q1',
    selectedStepId: null,
    tempoBpm: 120,
    nextDuration: duration(1, 4),
    nextId: 2,
  };
  const fake: FakeStore = {
    store: {
      config: {
        kind,
        ladder: NOTE_DURATION_LADDER,
        defaultDuration: duration(1, 4),
        stickyDuration: true,
      },
      getState: () => state,
      dispatch(command) {
        fake.onDispatch();
        fake.dispatched.push(command);
        return { state, changed: true, error: null, createdStepIds: fake.createdStepIds };
      },
      subscribe: () => () => {},
    },
    dispatched: [],
    setTempo(bpm) {
      state = { ...state, tempoBpm: bpm };
    },
    onDispatch: () => {},
    createdStepIds: [],
  };
  return fake;
}

interface Setup {
  readonly recorder: Recorder<Key>;
  readonly fake: FakeStore;
}

const SIXTEENTH_GRID_SLOT_MS = 125;

/** A recorder on a sixteenth-note grid: 125 ms per slot at the fake store's 120 beats per minute. */
function createSetup(transposeSemitones: number = 0): Setup {
  const fake = createFakeStore();
  const recorder = createRecorder({ store: fake.store, grid: duration(1, 16), transposeSemitones });
  return { recorder, fake };
}

function draftsIn(command: Command<Key> | undefined): StepDraft<Key>[] {
  if (command?.type !== 'batch') {
    throw new Error(`Expected a batch, got ${command?.type}`);
  }
  return command.commands.map((inner) => {
    if (inner.type !== 'appendStep') {
      throw new Error(`Expected appendStep inside the batch, got ${inner.type}`);
    }
    return inner.draft;
  });
}

/** The drafts of the one batch that was dispatched; fails when there is not exactly one command. */
function appendedDrafts(fake: FakeStore): StepDraft<Key>[] {
  expect(fake.dispatched).toHaveLength(1);
  return draftsIn(fake.dispatched[0]);
}

function sounding(key: MidiNote, num: number, den: number, tie = false): StepDraft<Key> {
  return { payload: { key }, duration: duration(num, den), tie, rest: false };
}

function silent(num: number, den: number, tie = false): StepDraft<Key> {
  return { payload: SILENT_KEY, duration: duration(num, den), tie, rest: true };
}

function listenTo(recorder: Recorder<Key>): RecorderState[] {
  const heard: RecorderState[] = [];
  recorder.subscribe((state) => heard.push(state));
  return heard;
}

// ---------------------------------------------------------------------------

describe('createRecorder', () => {
  it('is idle until a take starts', () => {
    const { recorder } = createSetup();

    expect(recorder.getState()).toEqual({ status: 'idle' });
  });

  it('throws RangeError when the grid is not on the ladder of the store', () => {
    const fake = createFakeStore();

    expect(() => createRecorder({ store: fake.store, grid: duration(1, 5) })).toThrow(RangeError);
  });

  describe('start', () => {
    it('begins a take with no captured notes and tells the subscribers', () => {
      const { recorder } = createSetup();
      const heard = listenTo(recorder);

      expect(recorder.start()).toBe(true);

      expect(recorder.getState()).toEqual({ status: 'recording', capturedNotes: 0, heldNotes: 0 });
      expect(heard).toEqual([{ status: 'recording', capturedNotes: 0, heldNotes: 0 }]);
    });

    it('returns false while a take is running, and leaves that take alone', () => {
      const { recorder } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      const heard = listenTo(recorder);

      expect(recorder.start()).toBe(false);

      expect(recorder.getState()).toEqual({ status: 'recording', capturedNotes: 1, heldNotes: 1 });
      expect(heard).toEqual([]);
    });

    it('returns false and stays idle when the kind cannot build payloads from pitches', () => {
      const fake = createFakeStore(kindWithoutPitchInput);
      const recorder = createRecorder({ store: fake.store, grid: duration(1, 16) });
      const heard = listenTo(recorder);

      expect(recorder.start()).toBe(false);

      expect(recorder.getState()).toEqual({ status: 'idle' });
      expect(heard).toEqual([]);
    });
  });

  describe('noteOn', () => {
    it('counts every captured note and tells the subscribers each time', () => {
      const { recorder } = createSetup();
      recorder.start();
      const heard = listenTo(recorder);

      recorder.noteOn(60, 0);
      recorder.noteOn(62, 250);

      expect(heard).toEqual([
        { status: 'recording', capturedNotes: 1, heldNotes: 1 },
        { status: 'recording', capturedNotes: 2, heldNotes: 2 },
      ]);
    });

    it('is ignored while idle, so notes played before the take are not in it', () => {
      const { recorder, fake } = createSetup();
      const heard = listenTo(recorder);

      recorder.noteOn(60, 0);
      recorder.noteOff(60, 100);

      expect(heard).toEqual([]);
      recorder.start();
      recorder.stop(1_000);
      expect(fake.dispatched).toEqual([]);
    });

    it('ignores a pitch the kind turns down', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(PITCH_BELOW_THE_KEYBOARD, 0);
      recorder.noteOn(60, 250);
      recorder.noteOff(60, 500);
      recorder.stop();

      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 8)]);
    });

    it('ends the earlier note when the pitch is pressed again while it is still held', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOn(60, 500);
      recorder.noteOff(60, 625);
      // Had the first note stayed open, this release would have been its end and
      // the second note would have rung on until the take stopped.
      recorder.stop(2_000);

      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 4), sounding(60, 1, 16)]);
    });

    it('still holds one key when the pitch is pressed again while it is held', () => {
      const { recorder } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOn(60, 500);

      expect(recorder.getState()).toEqual({ status: 'recording', capturedNotes: 2, heldNotes: 1 });
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
      'ignores a note whose time is %s',
      (brokenTime) => {
        const { recorder, fake } = createSetup();
        recorder.start();

        recorder.noteOn(64, brokenTime);
        recorder.noteOn(60, 0);
        recorder.noteOff(60, 250);
        recorder.stop();

        expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 8)]);
      },
    );
  });

  describe('noteOff', () => {
    it('ends the held note of that pitch and leaves other pitches held', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOn(64, 250);
      recorder.noteOff(60, 375);
      recorder.stop(1_250);

      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 8), sounding(64, 1, 2)]);
    });

    it('tells the subscribers that a key came up, so a view of the take can redraw', () => {
      const { recorder } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.noteOn(64, 250);
      const heard = listenTo(recorder);

      recorder.noteOff(60, 375);

      expect(heard).toEqual([{ status: 'recording', capturedNotes: 2, heldNotes: 1 }]);
    });

    it('is ignored for a pitch that is not held', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      const heard = listenTo(recorder);

      recorder.noteOff(60, 0);
      recorder.noteOn(60, 250);
      recorder.noteOff(60, 500);
      recorder.noteOff(60, 4_000);
      recorder.stop();

      expect(heard).toEqual([
        { status: 'recording', capturedNotes: 1, heldNotes: 1 },
        { status: 'recording', capturedNotes: 1, heldNotes: 0 },
        { status: 'idle' },
      ]);
      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 8)]);
    });

    it('ignores a release whose time is not a finite number, leaving the note held', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOff(60, Number.NaN);
      recorder.stop(500);

      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 4)]);
    });
  });

  describe('stop', () => {
    it('appends the quantised take as one batch of appendStep commands', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOff(60, 500);
      recorder.noteOn(62, 500);
      recorder.noteOff(62, 750);
      recorder.stop(1_000);

      expect(fake.dispatched).toEqual([
        {
          type: 'batch',
          commands: [
            { type: 'appendStep', draft: sounding(60, 1, 4) },
            { type: 'appendStep', draft: sounding(62, 1, 8) },
          ],
        },
      ]);
    });

    it('writes a gap as a rest with the default payload of the kind', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOff(60, 250);
      recorder.noteOn(62, 1_000);
      recorder.noteOff(62, 1_125);
      recorder.stop();

      expect(appendedDrafts(fake)).toEqual([
        sounding(60, 1, 8),
        silent(1, 4),
        silent(1, 8, true),
        sounding(62, 1, 16),
      ]);
    });

    it('writes a long note as tied steps', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOff(60, 875);
      recorder.stop();

      expect(appendedDrafts(fake)).toEqual([
        sounding(60, 1, 4),
        sounding(60, 1, 8, true),
        sounding(60, 1, 16, true),
      ]);
    });

    it('quantises with the tempo the store has when the take stops', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.noteOff(60, 500);

      fake.setTempo(60);
      recorder.stop();

      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 8)]);
    });

    it('ends notes that are still held at the given time', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.stop(1_000);

      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 2)]);
    });

    it('ends notes that are still held at the last note event when no time is given', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOn(64, 250);
      recorder.noteOff(60, 1_000);
      recorder.stop();

      expect(appendedDrafts(fake)).toEqual([
        sounding(60, 1, 8),
        sounding(64, 1, 4),
        sounding(64, 1, 8, true),
      ]);
    });

    it('falls back to the last note event when the given time is not a finite number', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOn(64, 250);
      recorder.noteOff(60, 1_000);
      recorder.stop(Number.NaN);

      expect(appendedDrafts(fake)).toEqual([
        sounding(60, 1, 8),
        sounding(64, 1, 4),
        sounding(64, 1, 8, true),
      ]);
    });

    it('gives a single held note one grid slot when no time is given', () => {
      const { recorder, fake } = createSetup();
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.stop();

      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 16)]);
    });

    it('dispatches nothing for an empty take, and goes back to idle', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      const heard = listenTo(recorder);

      recorder.stop(5_000);

      expect(fake.dispatched).toEqual([]);
      expect(heard).toEqual([{ status: 'idle' }]);
    });

    it('does nothing while idle', () => {
      const { recorder, fake } = createSetup();
      const heard = listenTo(recorder);

      recorder.stop(1_000);

      expect(fake.dispatched).toEqual([]);
      expect(heard).toEqual([]);
    });

    it('is idle again by the time the batch reaches the store', () => {
      const { recorder, fake } = createSetup();
      const statusAtDispatch: string[] = [];
      fake.onDispatch = () => statusAtDispatch.push(recorder.getState().status);
      recorder.start();
      recorder.noteOn(60, 0);

      recorder.stop(250);

      expect(statusAtDispatch).toEqual(['idle']);
    });

    it('returns the ids of the steps the store says it created', () => {
      const { recorder, fake } = createSetup();
      fake.createdStepIds = ['s7', 's8'];
      recorder.start();
      recorder.noteOn(60, 0);

      expect(recorder.stop(250)).toEqual(['s7', 's8']);
    });

    it('returns no ids for an empty take, and none while idle', () => {
      const { recorder, fake } = createSetup();
      fake.createdStepIds = ['s7'];

      expect(recorder.stop()).toEqual([]);
      recorder.start();
      expect(recorder.stop(1_000)).toEqual([]);
    });

    it('tells its subscribers that it is idle once the steps are in the store, not before', () => {
      const { recorder, fake } = createSetup();
      const order: string[] = [];
      fake.onDispatch = () => order.push('steps dispatched');
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.subscribe((state) => order.push(`heard ${state.status}`));

      recorder.stop(250);

      expect(order).toEqual(['steps dispatched', 'heard idle']);
    });

    it('keeps the take when a subscriber throws on hearing that it is idle', () => {
      const { recorder, fake } = createSetup();
      recorder.subscribe((state) => {
        if (state.status === 'idle') {
          throw new Error('a view failed to draw');
        }
      });
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.noteOff(60, 500);

      expect(() => recorder.stop(500)).toThrow('a view failed to draw');

      expect(appendedDrafts(fake)).toEqual([sounding(60, 1, 4)]);
      expect(recorder.getState()).toEqual({ status: 'idle' });
    });

    it('goes idle and says so when the store throws on the batch', () => {
      const { recorder, fake } = createSetup();
      const heard = listenTo(recorder);
      fake.onDispatch = () => {
        throw new Error('a store listener failed');
      };
      recorder.start();
      recorder.noteOn(60, 0);

      expect(() => recorder.stop(250)).toThrow('a store listener failed');

      expect(recorder.getState()).toEqual({ status: 'idle' });
      expect(heard.at(-1)).toEqual({ status: 'idle' });
      expect(recorder.start()).toBe(true);
    });

    it('throws a RangeError for a take too long to write out, dispatches nothing and goes idle', () => {
      const { recorder, fake } = createSetup();
      const heard = listenTo(recorder);
      recorder.start();
      // A key held from a time on one clock until a stop time on another.
      recorder.noteOn(60, 1_000);

      expect(() => recorder.stop(1_700_000_000_000)).toThrow(RangeError);

      expect(fake.dispatched).toEqual([]);
      expect(recorder.getState()).toEqual({ status: 'idle' });
      expect(heard.at(-1)).toEqual({ status: 'idle' });
    });

    it('writes a take that is exactly as long as the limit', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);

      recorder.stop(MAX_TAKE_SLOTS * SIXTEENTH_GRID_SLOT_MS);

      expect(appendedDrafts(fake)).toHaveLength(MAX_TAKE_SLOTS / 16);
    });

    it('gives each step the payload the kind built when the note was played', () => {
      const built: Key[] = [];
      const rememberingKind: StepKind<Key> = {
        ...keyKind,
        fromPitch: (pitch) => {
          const payload = { key: pitch };
          built.push(payload);
          return payload;
        },
      };
      const fake = createFakeStore(rememberingKind);
      const recorder = createRecorder({ store: fake.store, grid: duration(1, 16) });
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.noteOff(60, 250);

      recorder.stop(250);

      expect(built).toHaveLength(1);
      expect(appendedDrafts(fake)[0]?.payload).toBe(built[0]);
    });

    it('starts the next take empty', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.stop(250);

      recorder.start();
      expect(recorder.getState()).toEqual({ status: 'recording', capturedNotes: 0, heldNotes: 0 });
      recorder.noteOn(72, 10_000);
      recorder.stop(10_125);

      expect(fake.dispatched.map(draftsIn)).toEqual([[sounding(60, 1, 8)], [sounding(72, 1, 16)]]);
    });
  });

  describe('with a transposition', () => {
    it('writes a played pitch as the note that sounds it: the transposition is taken off again', () => {
      // An alto saxophone sounds nine semitones below what is written.
      const { recorder, fake } = createSetup(-9);
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOff(60, 250);
      recorder.stop(250);

      expect(appendedDrafts(fake)).toEqual([sounding(69, 1, 8)]);
    });

    it('matches a release to its press by the played pitch', () => {
      const { recorder, fake } = createSetup(-9);
      recorder.start();

      recorder.noteOn(60, 0);
      recorder.noteOff(69, 125);
      recorder.noteOff(60, 500);
      recorder.stop(1_000);

      expect(appendedDrafts(fake)).toEqual([sounding(69, 1, 4)]);
    });

    it('ignores a pitch whose written note the kind turns down, or that is no MIDI note', () => {
      const { recorder, fake } = createSetup(-9);
      recorder.start();

      // Written 109 is above the keyboard although 100 is on it; written 133 is no MIDI note.
      recorder.noteOn(100, 0);
      recorder.noteOn(124, 0);
      recorder.stop(500);

      expect(recorder.getState()).toEqual({ status: 'idle' });
      expect(fake.dispatched).toEqual([]);
    });

    it('throws a RangeError when the transposition is not a whole number of semitones', () => {
      const fake = createFakeStore();
      for (const transposeSemitones of [0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(() =>
          createRecorder({ store: fake.store, grid: duration(1, 16), transposeSemitones }),
        ).toThrow(RangeError);
      }
    });
  });

  describe('cancel', () => {
    it('discards the take and goes back to idle', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      const heard = listenTo(recorder);

      recorder.cancel();

      expect(recorder.getState()).toEqual({ status: 'idle' });
      expect(heard).toEqual([{ status: 'idle' }]);
      expect(fake.dispatched).toEqual([]);
    });

    it('leaves nothing of the cancelled take in the next one', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.cancel();

      recorder.start();
      recorder.noteOff(60, 100);
      recorder.noteOn(62, 5_000);
      recorder.stop(5_250);

      expect(appendedDrafts(fake)).toEqual([sounding(62, 1, 8)]);
    });

    it('does nothing while idle', () => {
      const { recorder } = createSetup();
      const heard = listenTo(recorder);

      recorder.cancel();

      expect(heard).toEqual([]);
    });
  });

  describe('subscribe', () => {
    it('stops telling a listener that unsubscribed', () => {
      const { recorder } = createSetup();
      const heard: RecorderState[] = [];
      const unsubscribe = recorder.subscribe((state) => heard.push(state));

      recorder.start();
      unsubscribe();
      recorder.noteOn(60, 0);
      recorder.cancel();

      expect(heard).toEqual([{ status: 'recording', capturedNotes: 0, heldNotes: 0 }]);
    });

    it('returns the same state object until the state changes', () => {
      const { recorder } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);

      const before = recorder.getState();
      // Nobody holds this key, so nothing about the take changes.
      recorder.noteOff(62, 100);
      recorder.takeSoFar(200);

      expect(recorder.getState()).toBe(before);
    });
  });

  describe('takeSoFar', () => {
    it('is empty while idle and before the first note', () => {
      const { recorder } = createSetup();

      expect(recorder.takeSoFar(1_000)).toEqual([]);
      recorder.start();
      expect(recorder.takeSoFar(1_000)).toEqual([]);
    });

    it('gives the take as stop would append it, and changes nothing', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.noteOff(60, 500);
      recorder.noteOn(62, 750);
      const before = recorder.getState();
      const heard = listenTo(recorder);

      const soFar = recorder.takeSoFar(1_000);

      expect(soFar).toEqual([sounding(60, 1, 4), silent(1, 8), sounding(62, 1, 8)]);
      expect(fake.dispatched).toEqual([]);
      expect(recorder.getState()).toBe(before);
      expect(heard).toEqual([]);
      recorder.stop(1_000);
      expect(appendedDrafts(fake)).toEqual(soFar);
    });

    it('closes a held note at the given time, so the note grows as time passes', () => {
      const { recorder } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);

      expect(recorder.takeSoFar(250)).toEqual([sounding(60, 1, 8)]);
      expect(recorder.takeSoFar(500)).toEqual([sounding(60, 1, 4)]);
    });

    it('closes a held note at the last note event when no usable time is given', () => {
      const { recorder } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.noteOn(64, 500);
      recorder.noteOff(64, 750);

      const closedAtLastEvent = [sounding(60, 1, 4), sounding(64, 1, 8)];
      expect(recorder.takeSoFar()).toEqual(closedAtLastEvent);
      expect(recorder.takeSoFar(Number.NaN)).toEqual(closedAtLastEvent);
    });

    it('is quantised at the tempo the store has at that moment', () => {
      const { recorder, fake } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.noteOff(60, 500);

      fake.setTempo(60);

      // Half a second is a quarter note at 120 beats per minute and an eighth at 60.
      expect(recorder.takeSoFar(500)).toEqual([sounding(60, 1, 8)]);
    });

    it('is empty again once the take has stopped or was cancelled', () => {
      const { recorder } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);
      recorder.stop(250);
      expect(recorder.takeSoFar(250)).toEqual([]);

      recorder.start();
      recorder.noteOn(60, 1_000);
      recorder.cancel();
      expect(recorder.takeSoFar(1_250)).toEqual([]);
    });

    it('throws a RangeError for a take too long to write out, and leaves the take running', () => {
      const { recorder } = createSetup();
      recorder.start();
      recorder.noteOn(60, 0);

      expect(() => recorder.takeSoFar((MAX_TAKE_SLOTS + 1) * SIXTEENTH_GRID_SLOT_MS)).toThrow(
        RangeError,
      );

      expect(recorder.getState().status).toBe('recording');
      expect(recorder.takeSoFar(250)).toEqual([sounding(60, 1, 8)]);
    });
  });

  describe('any stream of events', () => {
    interface Model {
      recording: boolean;
      capturedNotes: number;
      /** The keys that are down in the running take. */
      held: Set<MidiNote>;
      batches: number;
      clockMs: number;
    }

    type RecorderCommand = fc.Command<Model, Setup>;

    function isAttack(draft: StepDraft<Key>): boolean {
      return draft.rest !== true && draft.tie !== true;
    }

    function hasLadderLength(draft: StepDraft<Key>): boolean {
      return draft.duration !== undefined && isOnLadder(NOTE_DURATION_LADDER, draft.duration);
    }

    function isSilentWhenRest(draft: StepDraft<Key>): boolean {
      return draft.rest !== true || draft.payload === SILENT_KEY;
    }

    function expectRealToMatch(model: Model, real: Setup): void {
      const expectedState: RecorderState = model.recording
        ? { status: 'recording', capturedNotes: model.capturedNotes, heldNotes: model.held.size }
        : { status: 'idle' };
      expect(real.recorder.getState()).toEqual(expectedState);
      expect(real.fake.dispatched).toHaveLength(model.batches);
    }

    const startCommand: RecorderCommand = {
      check: () => true,
      run(model, real) {
        expect(real.recorder.start()).toBe(!model.recording);
        if (!model.recording) {
          model.recording = true;
          model.capturedNotes = 0;
          model.held.clear();
        }
        expectRealToMatch(model, real);
      },
      toString: () => 'start',
    };

    function noteOnCommand(pitch: MidiNote, waitMs: number): RecorderCommand {
      return {
        check: () => true,
        run(model, real) {
          model.clockMs += waitMs;
          real.recorder.noteOn(pitch, model.clockMs);
          if (model.recording && isOnKeyboard(pitch)) {
            model.capturedNotes += 1;
            model.held.add(pitch);
          }
          expectRealToMatch(model, real);
        },
        toString: () => `noteOn(${pitch}) after ${waitMs} ms`,
      };
    }

    function noteOffCommand(pitch: MidiNote, waitMs: number): RecorderCommand {
      return {
        check: () => true,
        run(model, real) {
          model.clockMs += waitMs;
          real.recorder.noteOff(pitch, model.clockMs);
          if (model.recording) {
            model.held.delete(pitch);
          }
          expectRealToMatch(model, real);
        },
        toString: () => `noteOff(${pitch}) after ${waitMs} ms`,
      };
    }

    function stopCommand(timed: boolean): RecorderCommand {
      return {
        check: () => true,
        run(model, real) {
          const capturedNotes = model.recording ? model.capturedNotes : 0;
          const stopTime = timed ? model.clockMs : undefined;
          const soFar = real.recorder.takeSoFar(stopTime);
          real.recorder.stop(stopTime);
          model.recording = false;
          expect(soFar.length > 0).toBe(capturedNotes > 0);
          if (capturedNotes > 0) {
            model.batches += 1;
            const drafts = draftsIn(real.fake.dispatched.at(-1));
            // What a view was shown the moment before is exactly what the take wrote.
            expect(drafts).toEqual(soFar);
            expect(drafts.filter(isAttack)).toHaveLength(capturedNotes);
            expect(drafts.every(hasLadderLength)).toBe(true);
            expect(drafts.every(isSilentWhenRest)).toBe(true);
          }
          expectRealToMatch(model, real);
        },
        toString: () => (timed ? 'stop(now)' : 'stop()'),
      };
    }

    const cancelCommand: RecorderCommand = {
      check: () => true,
      run(model, real) {
        real.recorder.cancel();
        model.recording = false;
        expectRealToMatch(model, real);
      },
      toString: () => 'cancel',
    };

    // A few pitches, so presses and releases often meet; one of them is off the keyboard.
    const arbitraryPitch = fc.constantFrom(60, 62, 64, PITCH_BELOW_THE_KEYBOARD);
    const arbitraryWaitMs = fc.integer({ min: 0, max: 700 });

    it('counts the accepted notes and the held keys, and appends one batch with one attack per note for every take that has notes', () => {
      const arbitraryCommands = fc.commands(
        [
          fc.constant(startCommand),
          fc
            .tuple(arbitraryPitch, arbitraryWaitMs)
            .map(([pitch, waitMs]) => noteOnCommand(pitch, waitMs)),
          fc
            .tuple(arbitraryPitch, arbitraryWaitMs)
            .map(([pitch, waitMs]) => noteOffCommand(pitch, waitMs)),
          fc.boolean().map(stopCommand),
          fc.constant(cancelCommand),
        ],
        { maxCommands: 60 },
      );

      fc.assert(
        fc.property(arbitraryCommands, (commands) => {
          const setup = (): { model: Model; real: Setup } => ({
            model: { recording: false, capturedNotes: 0, held: new Set(), batches: 0, clockMs: 0 },
            real: createSetup(),
          });
          fc.modelRun(setup, commands);
        }),
      );
    });
  });
});
