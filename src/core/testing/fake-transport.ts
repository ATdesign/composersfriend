/**
 * A hand-cranked transport for tests.
 *
 * Nothing moves until a test calls advance() or, while stopped, letTimePass(),
 * so playback can be stepped through deterministically, without timers or an
 * audio clock.
 *
 * The position means "about to play this point": advance(d) plays the
 * half-open interval from the position up to, but not including, position + d.
 *
 * An action handed to atAudioTime for a later time runs once advance has
 * passed that time: on reaching the next scheduled callback, before it fires,
 * or at the end of the advance.
 */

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

/**
 * Positions closer together than this count as the same point, so that summed
 * thirds reach the scheduled points the way exact arithmetic would. An advance
 * that ends this close to a callback rests exactly on it, with the callback
 * still due: position() never reports a point beyond a callback that has not
 * fired.
 */
const POSITION_TOLERANCE = 1e-9;

/** The same allowance for audio times, in seconds. */
const AUDIO_TIME_TOLERANCE = 1e-9;

interface ScheduledCallback {
  readonly position: number;
  readonly callback: (audioTime: number) => void;
}

interface PendingAction {
  readonly audioTime: number;
  readonly run: () => void;
}

interface UpcomingCallback {
  readonly scheduled: ScheduledCallback;
  readonly distance: number;
}

/** Creates a stopped transport at position 0 with the default tempo and no loop length. */
export function createFakeTransport(): FakeTransport {
  let tempo = DEFAULT_TEMPO_BPM;
  let loop = 0;
  let playhead = 0;
  let audioClock = 0;
  let isRunning = false;
  let schedule: ScheduledCallback[] = [];
  let pendingActions: PendingAction[] = [];
  /** Callbacks that have fired at the point the playhead rests on, so they do not fire twice. */
  const firedAtPlayhead = new Set<ScheduledCallback>();

  function loopEnd(): number {
    return loop > 0 ? loop : Number.POSITIVE_INFINITY;
  }

  function wrapIntoLoop(wholeNotes: number): number {
    if (loop <= 0) {
      return wholeNotes;
    }
    const remainder = wholeNotes % loop;
    const wrapped = remainder < 0 ? remainder + loop : remainder;
    const isAtLoopSeam = wrapped < POSITION_TOLERANCE || loop - wrapped < POSITION_TOLERANCE;
    return isAtLoopSeam ? 0 : wrapped;
  }

  function isInsideLoop(wholeNotes: number): boolean {
    return wholeNotes >= 0 && wholeNotes < loopEnd();
  }

  /** How far playback must run to reach the callback; one that fired here is a whole loop away. */
  function distanceTo(scheduled: ScheduledCallback): number {
    const ahead = scheduled.position - playhead;
    if (Math.abs(ahead) < POSITION_TOLERANCE) {
      return firedAtPlayhead.has(scheduled) ? loopEnd() : 0;
    }
    return ahead > 0 ? ahead : ahead + loopEnd();
  }

  /** True when playing on by the interval fires a callback that far ahead. */
  function isFiredWithin(distance: number, interval: number): boolean {
    return distance === 0 || distance < interval - POSITION_TOLERANCE;
  }

  /** True when playing on by the interval ends on a callback that far ahead, which stays due. */
  function isLandedOnAfter(distance: number, interval: number): boolean {
    return !isFiredWithin(distance, interval) && distance <= interval + POSITION_TOLERANCE;
  }

  /** The first callback inside the half-open interval that starts at the playhead, or null. */
  function nextCallbackWithin(interval: number): UpcomingCallback | null {
    let next: UpcomingCallback | null = null;
    for (const scheduled of schedule) {
      if (!isInsideLoop(scheduled.position)) {
        continue;
      }
      const distance = distanceTo(scheduled);
      if (isFiredWithin(distance, interval) && (next === null || distance < next.distance)) {
        next = { scheduled, distance };
      }
    }
    return next;
  }

  /** Where the playhead rests after playing on by the interval with no callback left to fire. */
  function restingPointAfter(interval: number): number {
    const landedOn = schedule.find(
      (scheduled) =>
        isInsideLoop(scheduled.position) && isLandedOnAfter(distanceTo(scheduled), interval),
    );
    return landedOn === undefined ? wrapIntoLoop(playhead + interval) : landedOn.position;
  }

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

  /** Plays on to a point the given distance ahead: the audio clock moves and due actions run. */
  function playUpTo(destination: number, distance: number): void {
    if (distance > POSITION_TOLERANCE) {
      firedAtPlayhead.clear();
    }
    playhead = destination;
    audioClock += wholeNotesToSeconds(distance, tempo);
    runDueActions();
  }

  function fire(scheduled: ScheduledCallback): void {
    // An action that ran on the way here may have stopped the transport or replaced the schedule.
    if (!isRunning || !schedule.includes(scheduled)) {
      return;
    }
    firedAtPlayhead.add(scheduled);
    scheduled.callback(audioClock);
  }

  return {
    setTempo(bpm: number): void {
      tempo = bpm;
    },

    setLoopLength(wholeNotes: number): void {
      loop = wholeNotes;
      playhead = wrapIntoLoop(playhead);
    },

    seek(wholeNotes: number): void {
      playhead = wrapIntoLoop(wholeNotes);
      firedAtPlayhead.clear();
    },

    position(): number {
      return playhead;
    },

    now(): number {
      return audioClock;
    },

    schedule(wholeNotes: number, callback: (audioTime: number) => void): void {
      schedule.push({ position: wholeNotes, callback });
    },

    clearSchedule(): void {
      schedule = [];
      firedAtPlayhead.clear();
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
      let remaining = wholeNotes;
      while (isRunning && remaining > 0) {
        const next = nextCallbackWithin(remaining);
        if (next === null) {
          playUpTo(restingPointAfter(remaining), remaining);
          return;
        }
        // Landing exactly on the scheduled position keeps rounding from building up.
        playUpTo(next.scheduled.position, next.distance);
        remaining -= next.distance;
        fire(next.scheduled);
      }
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
      return loop;
    },

    get scheduledPositions(): readonly number[] {
      return schedule.map((scheduled) => scheduled.position);
    },
  };
}
