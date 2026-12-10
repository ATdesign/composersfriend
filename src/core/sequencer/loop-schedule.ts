/**
 * The schedule of a looping transport: its callbacks, and the point playback
 * has reached.
 *
 * Every transport of the library walks its schedule with this one module and
 * adds only a clock. The hand-cranked transport of the tests moves when a test
 * says so; the look-ahead transport moves when the audio clock has moved. What
 * the tests see is therefore what the real transport does.
 *
 * The position means "about to play this point": advance(d) plays the
 * half-open interval from the position up to, but not including, position + d.
 */

export type ScheduledCallback = (audioTime: number) => void;

/** The transport's side of a walk: it keeps the clock while the schedule moves the position. */
export interface Walk {
  /**
   * Told the length, in whole notes, of each stretch that was just played,
   * before the callback at its end fires. The transport moves its clock here.
   */
  played(wholeNotes: number): void;
  /** The audio time of the point playback rests on now. A callback there is handed it. */
  audioTime(): number;
  /** False once the transport was stopped. The walk ends there. */
  isRunning(): boolean;
}

export interface LoopSchedule {
  /** Zero until a loop length is set; without one playback runs straight on. */
  readonly loopLength: number;
  /** Positions of the scheduled callbacks, in scheduling order. */
  readonly positions: readonly number[];
  /** Loops over the positions from 0 up to (not including) the given length. */
  setLoopLength(wholeNotes: number): void;
  /** Jumps to a position. A callback exactly there is due again, also when it had just fired. */
  seek(wholeNotes: number): void;
  position(): number;
  add(wholeNotes: number, callback: ScheduledCallback): void;
  /** Forgets every callback. */
  clear(): void;
  /**
   * Plays on by the given number of whole notes, wrapping at the loop length,
   * and fires the callbacks on the way in position order (callbacks at the
   * same position in scheduling order).
   */
  advance(wholeNotes: number, walk: Walk): void;
}

/**
 * Positions closer together than this count as the same point, so that summed
 * thirds reach the scheduled points the way exact arithmetic would. An advance
 * that ends this close to a callback rests exactly on it, with the callback
 * still due: position() never reports a point beyond a callback that has not
 * fired.
 */
const POSITION_TOLERANCE = 1e-9;

interface Entry {
  readonly position: number;
  readonly callback: ScheduledCallback;
}

interface Upcoming {
  readonly entry: Entry;
  readonly distance: number;
}

/** Creates an empty schedule at position 0 with no loop length. */
export function createLoopSchedule(): LoopSchedule {
  let loop = 0;
  let playhead = 0;
  let entries: Entry[] = [];
  /** Callbacks that have fired at the point the playhead rests on, so they do not fire twice. */
  const firedAtPlayhead = new Set<Entry>();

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
  function distanceTo(entry: Entry): number {
    const ahead = entry.position - playhead;
    if (Math.abs(ahead) < POSITION_TOLERANCE) {
      return firedAtPlayhead.has(entry) ? loopEnd() : 0;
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
  function nextCallbackWithin(interval: number): Upcoming | null {
    let next: Upcoming | null = null;
    for (const entry of entries) {
      if (!isInsideLoop(entry.position)) {
        continue;
      }
      const distance = distanceTo(entry);
      if (isFiredWithin(distance, interval) && (next === null || distance < next.distance)) {
        next = { entry, distance };
      }
    }
    return next;
  }

  /** Where the playhead rests after playing on by the interval with no callback left to fire. */
  function restingPointAfter(interval: number): number {
    const landedOn = entries.find(
      (entry) => isInsideLoop(entry.position) && isLandedOnAfter(distanceTo(entry), interval),
    );
    return landedOn === undefined ? wrapIntoLoop(playhead + interval) : landedOn.position;
  }

  function playUpTo(destination: number, distance: number, walk: Walk): void {
    if (distance > POSITION_TOLERANCE) {
      firedAtPlayhead.clear();
    }
    playhead = destination;
    walk.played(distance);
  }

  function fire(entry: Entry, walk: Walk): void {
    // What the transport did on the way here may have stopped it or replaced the schedule.
    if (!walk.isRunning() || !entries.includes(entry)) {
      return;
    }
    firedAtPlayhead.add(entry);
    entry.callback(walk.audioTime());
  }

  return {
    get loopLength(): number {
      return loop;
    },

    get positions(): readonly number[] {
      return entries.map((entry) => entry.position);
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

    add(wholeNotes: number, callback: ScheduledCallback): void {
      entries.push({ position: wholeNotes, callback });
    },

    clear(): void {
      entries = [];
      firedAtPlayhead.clear();
    },

    advance(wholeNotes: number, walk: Walk): void {
      let remaining = wholeNotes;
      while (walk.isRunning() && remaining > 0) {
        const next = nextCallbackWithin(remaining);
        if (next === null) {
          playUpTo(restingPointAfter(remaining), remaining, walk);
          return;
        }
        // Landing exactly on the scheduled position keeps rounding from building up.
        playUpTo(next.entry.position, next.distance, walk);
        remaining -= next.distance;
        fire(next.entry, walk);
      }
    },
  };
}
