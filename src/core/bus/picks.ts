/**
 * The notes the user has picked one by one, by clicking a key or a fret.
 *
 * There is one pick set for all instruments. A click toggles a note in the
 * set, and every instrument draws the set, so they cannot disagree about what
 * is picked, also after one of them is retuned and drawn afresh.
 */

import { isMidiNote } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';
import { createValue, type ReadonlyValue } from './value.ts';

/** The picked notes. The set handed out is never changed: every change makes a new one. */
export interface PickSet extends ReadonlyValue<ReadonlySet<MidiNote>> {
  /** Picks the note when it is not picked, and lets go of it when it is. */
  toggle(pitch: MidiNote): void;
  /** Picks the note, or lets go of it, whatever it was before. */
  setPicked(pitch: MidiNote, picked: boolean): void;
  /** Lets go of every note. */
  clear(): void;
}

const NOTHING_PICKED: ReadonlySet<MidiNote> = new Set();

/** Creates an empty pick set. Anything that is not a MIDI note is ignored. */
export function createPickSet(): PickSet {
  const picks = createValue<ReadonlySet<MidiNote>>(NOTHING_PICKED);

  function setPicked(pitch: MidiNote, picked: boolean): void {
    const current = picks.get();
    if (!isMidiNote(pitch) || current.has(pitch) === picked) {
      return;
    }
    const next = new Set(current);
    if (picked) {
      next.add(pitch);
    } else {
      next.delete(pitch);
    }
    picks.set(next);
  }

  return {
    get: picks.get,

    subscribe: picks.subscribe,

    setPicked,

    toggle(pitch: MidiNote): void {
      setPicked(pitch, !picks.get().has(pitch));
    },

    clear(): void {
      if (picks.get().size > 0) {
        picks.set(NOTHING_PICKED);
      }
    },
  };
}
