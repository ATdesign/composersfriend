/**
 * A note sink for tests: it makes no sound and writes down every call, so a
 * test can read back what would have been heard, and when.
 */

import type { MidiNote } from '../pitch/types.ts';
import type { NoteSink } from '../sequencer/types.ts';

/** A noteOn the sink received. */
export interface NoteOnSinkEvent {
  readonly type: 'on';
  readonly pitches: readonly MidiNote[];
  readonly audioTime: number;
}

/** A noteOff the sink received. */
export interface NoteOffSinkEvent {
  readonly type: 'off';
  readonly pitches: readonly MidiNote[];
  readonly audioTime: number;
}

/** An allNotesOff the sink received: it names no pitches and carries no time. */
export interface AllOffSinkEvent {
  readonly type: 'allOff';
  readonly pitches: readonly [];
  readonly audioTime: null;
}

/** One call the sink received. */
export type SinkEvent = NoteOnSinkEvent | NoteOffSinkEvent | AllOffSinkEvent;

/** A NoteSink that records its calls. */
export interface RecordingSink extends NoteSink {
  /** Every call so far, oldest first. */
  readonly events: readonly SinkEvent[];
  /** The pitches left sounding after all recorded calls, lowest first. */
  sounding(): readonly MidiNote[];
  /** Forgets the recorded calls. */
  clear(): void;
}

function applyTo(sounding: Set<MidiNote>, event: SinkEvent): void {
  if (event.type === 'allOff') {
    sounding.clear();
    return;
  }
  for (const pitch of event.pitches) {
    if (event.type === 'on') {
      sounding.add(pitch);
    } else {
      sounding.delete(pitch);
    }
  }
}

function soundingAfter(events: readonly SinkEvent[]): readonly MidiNote[] {
  const sounding = new Set<MidiNote>();
  for (const event of events) {
    applyTo(sounding, event);
  }
  return [...sounding].sort((a, b) => a - b);
}

/** Creates a sink that has recorded nothing yet. */
export function createRecordingSink(): RecordingSink {
  const events: SinkEvent[] = [];

  return {
    events,

    noteOn(pitches: readonly MidiNote[], audioTime: number): void {
      events.push({ type: 'on', pitches: [...pitches], audioTime });
    },

    noteOff(pitches: readonly MidiNote[], audioTime: number): void {
      events.push({ type: 'off', pitches: [...pitches], audioTime });
    },

    allNotesOff(): void {
      events.push({ type: 'allOff', pitches: [], audioTime: null });
    },

    sounding(): readonly MidiNote[] {
      return soundingAfter(events);
    },

    clear(): void {
      events.length = 0;
    },
  };
}
