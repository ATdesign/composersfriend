/**
 * Records played notes and appends them to the active sequence.
 *
 * The recorder only collects note-on and note-off times while a take runs.
 * When the take stops, the notes are snapped to the grid at the store's tempo
 * and appended as one change, so the sequence gets the whole take at once.
 * Until then a view can ask for the take so far and draw it; that reads the
 * same notes through the same quantiser and changes nothing.
 */

import { createSignal, type Unsubscribe } from '../bus/signal.ts';
import { transpose } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';
import { assertGridOnLadder, quantizeNotes } from './quantize.ts';
import type {
  Command,
  QuantizedStep,
  RecordedNote,
  Recorder,
  RecorderOptions,
  RecorderState,
  StepDraft,
  StepId,
} from './types.ts';

/** A note of the running take. Its release time is filled in when the key comes up. */
interface CapturedNote {
  readonly pitch: MidiNote;
  readonly onMs: number;
  offMs: number | null;
}

/** What a take has gathered: its notes in the order they were struck, and the payload of every pitch in it. */
interface Take<P> {
  readonly notes: CapturedNote[];
  readonly payloads: Map<MidiNote, P>;
}

const IDLE: RecorderState = Object.freeze({ status: 'idle' });
const NO_STEPS: readonly StepId[] = Object.freeze([]);
const NO_DRAFTS: readonly StepDraft<never>[] = Object.freeze([]);

function emptyTake<P>(): Take<P> {
  return { notes: [], payloads: new Map() };
}

function isHeld(note: CapturedNote): boolean {
  return note.offMs === null;
}

function recordingStateOf(notes: readonly CapturedNote[]): RecorderState {
  return {
    status: 'recording',
    capturedNotes: notes.length,
    heldNotes: notes.filter(isHeld).length,
  };
}

/**
 * Creates a recorder that writes into the given store. Note events with a time
 * that is not a finite number are ignored, so a broken timestamp cannot spoil a take.
 * @throws RangeError when the grid is not on the store's duration ladder, or
 * transposeSemitones is not a whole number.
 */
export function createRecorder<P>(options: RecorderOptions<P>): Recorder<P> {
  const { store, grid } = options;
  const { kind, ladder } = store.config;
  const transposeSemitones = options.transposeSemitones ?? 0;
  assertGridOnLadder(grid, ladder);
  if (!Number.isInteger(transposeSemitones)) {
    throw new RangeError(
      `A transposition is a whole number of semitones, got ${transposeSemitones}`,
    );
  }

  const stateChanged = createSignal<RecorderState>();
  let state: RecorderState = IDLE;
  /** Empty while idle. */
  let take: Take<P> = emptyTake();

  function isRecording(): boolean {
    return state.status === 'recording';
  }

  /** Tells the listeners what the running take holds now. */
  function announceTake(): void {
    state = recordingStateOf(take.notes);
    stateChanged.emit(state);
  }

  /** The written pitch of a played one: the player's transposition taken off again. Null outside 0..127. */
  function writtenPitch(playedPitch: MidiNote): MidiNote | null {
    return transpose(playedPitch, -transposeSemitones);
  }

  /** The payload the kind builds for a written pitch; null when it turns the pitch down. */
  function payloadFor(pitch: MidiNote): P | null {
    return kind.fromPitch === undefined ? null : kind.fromPitch(pitch);
  }

  /** Marks the key as released. Returns whether it was down. */
  function releaseHeldNote(pitch: MidiNote, timeMs: number): boolean {
    const held = take.notes.find((note) => note.pitch === pitch && isHeld(note));
    if (held === undefined) {
      return false;
    }
    held.offMs = timeMs;
    return true;
  }

  /** Empties the recorder and hands over what it held. The state goes idle without a word yet. */
  function detachTake(): Take<P> {
    const detached = take;
    take = emptyTake();
    state = IDLE;
    return detached;
  }

  /** A rest keeps its length with the kind's default payload; a note gets the payload found when it was played. */
  function draftFor(step: QuantizedStep, payloads: ReadonlyMap<MidiNote, P>): StepDraft<P> {
    const payload = step.pitch === null ? undefined : payloads.get(step.pitch);
    if (payload === undefined) {
      return { payload: kind.defaultPayload, duration: step.duration, tie: step.tie, rest: true };
    }
    return { payload, duration: step.duration, tie: step.tie, rest: false };
  }

  /**
   * A take as steps, snapped to the grid at the store's tempo. Notes still
   * held are closed at timeMs, or at the last note event when there is no
   * usable time. An empty take has no steps.
   */
  function draftsOf(from: Take<P>, timeMs: number | undefined): readonly StepDraft<P>[] {
    if (from.notes.length === 0) {
      return NO_DRAFTS;
    }
    const { tempoBpm } = store.getState();
    const endMs = usableTime(timeMs) ?? latestEventTime(from.notes);
    return quantizeNotes(from.notes, { tempoBpm, grid, ladder, endMs }).map((step) =>
      draftFor(step, from.payloads),
    );
  }

  function appendToActiveSequence(drafts: readonly StepDraft<P>[]): readonly StepId[] {
    if (drafts.length === 0) {
      return NO_STEPS;
    }
    const commands = drafts.map((draft): Command<P> => ({ type: 'appendStep', draft }));
    return store.dispatch({ type: 'batch', commands }).createdStepIds;
  }

  return {
    getState(): RecorderState {
      return state;
    },

    subscribe(listener: (state: RecorderState) => void): Unsubscribe {
      return stateChanged.subscribe(listener);
    },

    start(): boolean {
      if (kind.fromPitch === undefined || isRecording()) {
        return false;
      }
      announceTake();
      return true;
    },

    noteOn(pitch: MidiNote, timeMs: number): void {
      const written = writtenPitch(pitch);
      if (!isRecording() || !Number.isFinite(timeMs) || written === null) {
        return;
      }
      const payload = payloadFor(written);
      if (payload === null) {
        return;
      }
      // A key cannot go down twice: the second press ends the first note.
      releaseHeldNote(written, timeMs);
      take.notes.push({ pitch: written, onMs: timeMs, offMs: null });
      take.payloads.set(written, payload);
      announceTake();
    },

    noteOff(pitch: MidiNote, timeMs: number): void {
      const written = writtenPitch(pitch);
      if (written !== null && Number.isFinite(timeMs) && releaseHeldNote(written, timeMs)) {
        announceTake();
      }
    },

    stop(timeMs?: number): readonly StepId[] {
      if (!isRecording()) {
        return NO_STEPS;
      }
      // Idle before the store hears of the steps, announced after: a listener of
      // either side finds the take over and its steps in place, and neither a
      // listener nor a take that cannot be written leaves the recorder recording.
      const finished = detachTake();
      try {
        return appendToActiveSequence(draftsOf(finished, timeMs));
      } finally {
        stateChanged.emit(IDLE);
      }
    },

    cancel(): void {
      if (isRecording()) {
        detachTake();
        stateChanged.emit(IDLE);
      }
    },

    takeSoFar(timeMs?: number): readonly StepDraft<P>[] {
      return draftsOf(take, timeMs);
    },
  };
}

/** The time when one was given and is a finite number. */
function usableTime(timeMs: number | undefined): number | null {
  return timeMs !== undefined && Number.isFinite(timeMs) ? timeMs : null;
}

/** When the last key went down or came up. */
function latestEventTime(notes: readonly RecordedNote[]): number {
  return notes.reduce(
    (latest, note) => Math.max(latest, note.onMs, note.offMs ?? note.onMs),
    Number.NEGATIVE_INFINITY,
  );
}
