/**
 * A hand-cranked transport for tests.
 *
 * Nothing moves until a test calls advance() or, while stopped, letTimePass(),
 * so playback can be stepped through deterministically, without timers or an
 * audio clock. It walks its schedule with the same module as the transport an
 * application uses (see loop-schedule.ts), so the two fire the same callbacks
 * at the same positions.
 *
 * The position means "about to play this point": advance(d) plays the
 * half-open interval from the position up to, but not including, position + d.
 *
 * An action handed to atAudioTime for a later time runs once advance has
 * passed that time: on reaching the next scheduled callback, before it fires,
 * or at the end of the advance.
 */

import { createLoopSchedule, type Walk } from '../sequencer/loop-schedule.ts';
import type { TransportPort } from '../sequencer/types.ts';
import { DEFAULT_TEMPO_BPM, wholeNotesToSeconds } from '../time/duration.ts';

/** A TransportPort that a test drives by hand and can look inside. */
export interface FakeTransport extends TransportPort {
  /**
   * Plays on by the given number of whole notes, wrapping at the loop length,
   * and fires the scheduled callbacks on the way in position order (callbacks
   * at the same position in scheduling order). Does nothing while stopped.
   */
  advance(wholeNotes: number): void;
  /**
   * Moves the audio clock on by the given seconds without playing, as time
   * passes for a stopped transport, and runs the actions that become due.
   * Does nothing while running: there, time passes by advance().
   */
  letTimePass(seconds: number): void;
  readonly running: boolean;
  readonly tempoBpm: number;
  /** Zero until a loop length is set; without one the transport plays straight on. */
  readonly loopLength: number;
  /** Positions of the scheduled callbacks, in scheduling order. */
  readonly scheduledPositions: readonly number[];
}

/** Audio times closer together than this many seconds count as the same moment. */
const AUDIO_TIME_TOLERANCE = 1e-9;

interface PendingAction {
  readonly audioTime: number;
  readonly run: () => void;
}

/** Creates a stopped transport at position 0 with the default tempo and no loop length. */
export function createFakeTransport(): FakeTransport {
  const schedule = createLoopSchedule();
  let tempo = DEFAULT_TEMPO_BPM;
  let audioClock = 0;
  let isRunning = false;
  let pendingActions: PendingAction[] = [];

  function isDue(action: PendingAction): boolean {
    return action.audioTime <= audioClock + AUDIO_TIME_TOLERANCE;
  }

  function runDueActions(): void {
    const due = pendingActions.filter(isDue).sort((a, b) => a.audioTime - b.audioTime);
    pendingActions = pendingActions.filter((action) => !isDue(action));
    for (const action of due) {
      action.run();
    }
  }

  /** Playing a stretch moves the audio clock by its length, and the actions that became due run. */
  const walk: Walk = {
    played(wholeNotes: number): void {
      audioClock += wholeNotesToSeconds(wholeNotes, tempo);
      runDueActions();
    },
    audioTime: () => audioClock,
    isRunning: () => isRunning,
  };

  return {
    setTempo(bpm: number): void {
      tempo = bpm;
    },

    setLoopLength(wholeNotes: number): void {
      schedule.setLoopLength(wholeNotes);
    },

    seek(wholeNotes: number): void {
      schedule.seek(wholeNotes);
    },

    position(): number {
      return schedule.position();
    },

    now(): number {
      return audioClock;
    },

    schedule(wholeNotes: number, callback: (audioTime: number) => void): void {
      schedule.add(wholeNotes, callback);
    },

    clearSchedule(): void {
      schedule.clear();
    },

    start(): void {
      isRunning = true;
    },

    stop(): void {
      isRunning = false;
    },

    atAudioTime(audioTime: number, fn: () => void): void {
      const action: PendingAction = { audioTime, run: fn };
      if (isDue(action)) {
        fn();
      } else {
        pendingActions.push(action);
      }
    },

    advance(wholeNotes: number): void {
      schedule.advance(wholeNotes, walk);
    },

    letTimePass(seconds: number): void {
      if (isRunning || seconds <= 0) {
        return;
      }
      audioClock += seconds;
      runDueActions();
    },

    get running(): boolean {
      return isRunning;
    },

    get tempoBpm(): number {
      return tempo;
    },

    get loopLength(): number {
      return schedule.loopLength;
    },

    get scheduledPositions(): readonly number[] {
      return schedule.positions;
    },
  };
}
