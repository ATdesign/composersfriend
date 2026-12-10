/**
 * A transport that runs on a clock it is given, for real playback.
 *
 * The clock is read, never owned: an application hands in the clock of its
 * audio output and calls wake() a few times per look-ahead (from a timer, and
 * on every frame while something is on screen). Each wake delivers the
 * callbacks whose moment lies within the look-ahead, each with the exact audio
 * time at which its position is reached. A sink schedules its sound for that
 * time, so timing is as exact as the audio clock, however unevenly the page
 * gets to run.
 *
 * Three things follow from delivering ahead of the sound:
 *  - position() is the point the schedule has been delivered up to, which is
 *    up to one look-ahead further than what is heard. It never lies beyond a
 *    callback that has not fired.
 *  - A change of tempo is heard after at most one look-ahead.
 *  - When the page was held up for longer than the look-ahead, the music
 *    waits: playback carries on from where it was, late by the time lost. The
 *    callbacks that were missed are not fired in one burst.
 *
 * The schedule itself is walked by loop-schedule.ts, the same module the
 * hand-cranked transport of the tests uses.
 */

import { DEFAULT_TEMPO_BPM, wholeNotesToSeconds } from '../time/duration.ts';
import { createLoopSchedule, type Walk } from './loop-schedule.ts';
import type { TransportPort } from './types.ts';

export interface LookAheadTransportOptions {
  /**
   * Reads the audio clock, in seconds. The clock never runs backwards. It may
   * stand still, as the clock of an audio output does until it is started.
   */
  readonly now: () => number;
  /**
   * How far ahead of the clock callbacks are delivered, in seconds: more than
   * zero, and longer than the pause between two wakes. Defaults to 0.1.
   */
  readonly lookAheadSeconds?: number;
  /**
   * How long after start() the first callback sounds, in seconds. The moment
   * lets a sink schedule the first note as exactly as every later one. It is
   * also the delay with which playback carries on after the page was held up.
   * Defaults to 0.03.
   */
  readonly leadInSeconds?: number;
}

/** A TransportPort on a clock. Whoever creates it keeps it awake. */
export interface LookAheadTransport extends TransportPort {
  /**
   * Runs the screen actions whose audio time has come and delivers the
   * callbacks that have come within the look-ahead. Call it more often than
   * once per look-ahead; an extra call costs next to nothing.
   */
  wake(): void;
  readonly running: boolean;
}

const DEFAULT_LOOK_AHEAD_SECONDS = 0.1;
const DEFAULT_LEAD_IN_SECONDS = 0.03;

/**
 * The most callbacks one wake delivers. A loop too dense to be played (a step
 * of a few microseconds, written by hand into imported text) then falls
 * behind and waits, instead of holding up the page.
 */
const MAX_CALLBACKS_PER_WAKE = 512;

interface ScreenAction {
  readonly audioTime: number;
  readonly run: () => void;
}

/**
 * Creates a stopped transport at position 0 with the default tempo and no loop length.
 * @throws RangeError when the look-ahead is not a positive number of seconds,
 * or the lead-in is negative or not a number.
 */
export function createLookAheadTransport(options: LookAheadTransportOptions): LookAheadTransport {
  const clock = options.now;
  const lookAhead = options.lookAheadSeconds ?? DEFAULT_LOOK_AHEAD_SECONDS;
  const leadIn = options.leadInSeconds ?? DEFAULT_LEAD_IN_SECONDS;
  if (!Number.isFinite(lookAhead) || lookAhead <= 0) {
    throw new RangeError(`The look-ahead is a positive number of seconds, got ${lookAhead}`);
  }
  if (!Number.isFinite(leadIn) || leadIn < 0) {
    throw new RangeError(`The lead-in is a number of seconds, zero or more, got ${leadIn}`);
  }
  const schedule = createLoopSchedule();

  let tempo = DEFAULT_TEMPO_BPM;
  let isRunning = false;
  /** The audio time at which the schedule's position sounds. Meaningful while running. */
  let positionSoundsAt = 0;
  /** Grows with every start, so that a walk begun before a restart ends there. */
  let run = 0;
  let isDelivering = false;
  /** Waiting screen actions, earliest first; actions for the same time in the order they came. */
  const waitingActions: ScreenAction[] = [];

  /**
   * Walks the schedule from its position up to the look-ahead horizon. Returns
   * how many callbacks of the budget are left; less than zero when it ran out.
   */
  function walkToHorizon(budget: number): number {
    const now = clock();
    if (positionSoundsAt < now) {
      // The page was held up past the whole look-ahead. The music waited: it carries on from here.
      positionSoundsAt = now + leadIn;
    }
    const secondsAhead = now + lookAhead - positionSoundsAt;
    const walkedIn = run;
    let callbacksLeft = budget;
    const walk: Walk = {
      played(wholeNotes: number): void {
        positionSoundsAt += wholeNotesToSeconds(wholeNotes, tempo);
        callbacksLeft -= 1;
      },
      audioTime: () => positionSoundsAt,
      isRunning: () => isRunning && run === walkedIn && callbacksLeft >= 0,
    };
    schedule.advance(secondsAhead / wholeNotesToSeconds(1, tempo), walk);
    return callbacksLeft;
  }

  /** Delivers the callbacks that have come within the look-ahead. */
  function deliver(): void {
    // A callback that wakes or restarts the transport must not start a walk inside the walk it runs in.
    if (isDelivering) {
      return;
    }
    isDelivering = true;
    try {
      let callbacksLeft = MAX_CALLBACKS_PER_WAKE;
      // A callback that restarted the transport ended its walk; the new run is walked at once.
      for (let walked = -1; isRunning && walked !== run && callbacksLeft >= 0; ) {
        walked = run;
        callbacksLeft = walkToHorizon(callbacksLeft);
      }
    } finally {
      isDelivering = false;
    }
  }

  /** Takes the earliest waiting action off the list when its time has come. */
  function takeDueAction(now: number): ScreenAction | null {
    const earliest = waitingActions[0];
    if (earliest === undefined || earliest.audioTime > now) {
      return null;
    }
    waitingActions.shift();
    return earliest;
  }

  /**
   * Runs the waiting actions whose time has come, earliest first. An action
   * that throws does not keep the others from running; the first error is
   * rethrown afterwards.
   */
  function runDueActions(): void {
    const now = clock();
    const errors: unknown[] = [];
    // Taken one at a time: an action may hand in another, or wake the transport itself.
    for (let action = takeDueAction(now); action !== null; action = takeDueAction(now)) {
      try {
        action.run();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw errors[0];
    }
  }

  return {
    /** @throws RangeError when the tempo is not a positive number. */
    setTempo(bpm: number): void {
      if (!Number.isFinite(bpm) || bpm <= 0) {
        throw new RangeError(`A tempo is a positive number of beats per minute, got ${bpm}`);
      }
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
      return clock();
    },

    schedule(wholeNotes: number, callback: (audioTime: number) => void): void {
      schedule.add(wholeNotes, callback);
    },

    clearSchedule(): void {
      schedule.clear();
    },

    start(): void {
      if (isRunning) {
        return;
      }
      isRunning = true;
      run += 1;
      positionSoundsAt = clock() + leadIn;
      // At once, not at the next wake: what starts here is heard without waiting for a timer.
      deliver();
    },

    stop(): void {
      isRunning = false;
    },

    atAudioTime(audioTime: number, fn: () => void): void {
      if (audioTime <= clock()) {
        fn();
        return;
      }
      const firstLater = waitingActions.findIndex((action) => action.audioTime > audioTime);
      const index = firstLater === -1 ? waitingActions.length : firstLater;
      waitingActions.splice(index, 0, { audioTime, run: fn });
    },

    wake(): void {
      try {
        runDueActions();
      } finally {
        deliver();
      }
    },

    get running(): boolean {
      return isRunning;
    },
  };
}
