/**
 * The note step kind: a step that sounds one note, as in the saxophone
 * app's sequencer.
 */

import {
  formatNoteName,
  isMidiNote,
  MIDI_MAX,
  MIDI_MIN,
  parseNoteName,
} from '../../pitch/pitch.ts';
import type { MidiNote } from '../../pitch/types.ts';
import { accepted, refused } from '../../result.ts';
import { duration, NOTE_DURATION_LADDER } from '../../time/duration.ts';
import { formatFraction } from '../../time/fraction.ts';
import type { Result, SequencerConfig, Step, StepDraft, StepKind } from '../types.ts';
import { formatEntryWords, parseEntryDuration, parseEntryFlags } from './entry-text.ts';

/** A single note. */
export interface NotePayload {
  readonly pitch: MidiNote;
}

/** What createNoteKind may be told: the range of an instrument. */
export interface NoteKindOptions {
  /** The lowest note a step may hold. Defaults to the lowest MIDI note. */
  readonly lowest?: MidiNote;
  /** The highest note a step may hold. Defaults to the highest MIDI note. */
  readonly highest?: MidiNote;
  /** The pitch kept in a rest that is made without one. Defaults to B4, as in the legacy app. */
  readonly restPitch?: MidiNote;
}

/** B4, the pitch the legacy app shows for a rest. */
const REST_PLACEHOLDER_PITCH: MidiNote = 71;

function noteLabel(payload: NotePayload): string {
  return formatNoteName(payload.pitch);
}

function formatNoteEntry(step: Step<NotePayload>): string {
  // The name is written out here rather than taken from the label: a label may change, the format may not.
  const words = [formatNoteName(step.payload.pitch), formatFraction(step.duration)];
  return formatEntryWords(words, step);
}

/**
 * A note kind for an instrument: notes outside the range are turned down, by
 * fromPitch, by the text codec and (through isValid) by the store.
 * @throws RangeError when the range is not made of MIDI notes, is empty, or
 * does not hold the rest pitch.
 */
export function createNoteKind(options: NoteKindOptions = {}): StepKind<NotePayload> {
  const lowest = options.lowest ?? MIDI_MIN;
  const highest = options.highest ?? MIDI_MAX;
  const restPitch = options.restPitch ?? REST_PLACEHOLDER_PITCH;

  function isInRange(pitch: MidiNote): boolean {
    return isMidiNote(pitch) && pitch >= lowest && pitch <= highest;
  }

  if (!isMidiNote(lowest) || !isMidiNote(highest) || lowest > highest || !isInRange(restPitch)) {
    throw new RangeError(
      `A note kind needs a range of MIDI notes that holds its rest pitch, got ${lowest} to ${highest} with rest pitch ${restPitch}`,
    );
  }

  function parseNoteEntry(tokens: readonly string[]): Result<StepDraft<NotePayload>> {
    const [noteText, durationText, ...flagWords] = tokens;
    if (noteText === undefined || durationText === undefined) {
      return refused(`A note needs a name and a length, got "${tokens.join(' ')}"`);
    }
    const pitch = parseNoteName(noteText);
    if (pitch === null) {
      return refused(`"${noteText}" is not a note such as C4 or F#3`);
    }
    if (!isInRange(pitch)) {
      return refused(
        `"${noteText}" is outside the range ${formatNoteName(lowest)} to ${formatNoteName(highest)}`,
      );
    }
    const parsedDuration = parseEntryDuration(durationText);
    if (!parsedDuration.ok) {
      return parsedDuration;
    }
    const parsedFlags = parseEntryFlags(flagWords);
    if (!parsedFlags.ok) {
      return parsedFlags;
    }
    return accepted({ payload: { pitch }, duration: parsedDuration.value, ...parsedFlags.value });
  }

  return Object.freeze({
    id: 'note',
    pitches: (payload: NotePayload): readonly MidiNote[] => [payload.pitch],
    equals: (a: NotePayload, b: NotePayload): boolean => a.pitch === b.pitch,
    label: noteLabel,
    defaultPayload: Object.freeze({ pitch: restPitch }),
    fromPitch: (pitch: MidiNote): NotePayload | null => (isInRange(pitch) ? { pitch } : null),
    isValid: (payload: NotePayload): boolean => isInRange(payload.pitch),
    textCodec: Object.freeze({ parseEntry: parseNoteEntry, formatEntry: formatNoteEntry }),
  });
}

/** Everything the sequencer needs to know about single-note steps, over the whole MIDI range. */
export const noteKind: StepKind<NotePayload> = createNoteKind();

/**
 * The settings of the note sequencer: a new note takes the length that was set
 * last. Pass a kind from createNoteKind to keep the notes within an instrument.
 */
export function noteSequencerConfig(
  kind: StepKind<NotePayload> = noteKind,
): SequencerConfig<NotePayload> {
  return {
    kind,
    ladder: NOTE_DURATION_LADDER,
    defaultDuration: duration(1, 4),
    stickyDuration: true,
  };
}
