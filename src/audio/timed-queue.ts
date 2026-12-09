/**
 * Things that wait for their time.
 *
 * A sink is handed calls for audio times that may lie well ahead: the release
 * of a preview comes seconds before it is due. The sink keeps such calls here
 * and hands on only what has come close. "All notes off" can then drop the
 * rest, and nothing is left inside an audio library or a device that could
 * still sound later.
 */

export interface TimedQueue<T> {
  /** How many items wait. */
  readonly size: number;
  /** Adds an item for a time. Items for one time keep the order they were added in. */
  add(time: number, item: T): void;
  /** Removes and returns the items for times up to and including the given one, earliest first. */
  takeUntil(time: number): T[];
  /** Drops everything that waits. */
  clear(): void;
}

interface Entry<T> {
  readonly time: number;
  readonly item: T;
}

export function createTimedQueue<T>(): TimedQueue<T> {
  /** Earliest first; entries for one time in the order they were added. */
  let entries: Entry<T>[] = [];

  return {
    get size(): number {
      return entries.length;
    },

    add(time: number, item: T): void {
      // Behind the last entry that is not later, so that entries for one time keep their order.
      const lastNotLater = entries.findLastIndex((entry) => entry.time <= time);
      entries.splice(lastNotLater + 1, 0, { time, item });
    },

    takeUntil(time: number): T[] {
      const firstLater = entries.findIndex((entry) => entry.time > time);
      const count = firstLater === -1 ? entries.length : firstLater;
      return entries.splice(0, count).map((entry) => entry.item);
    },

    clear(): void {
      entries = [];
    },
  };
}
