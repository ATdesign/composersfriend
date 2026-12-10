/**
 * Small decisions of the app that need no page to be made, and so can be
 * tested without one: what the tuning menus offer, how a key is written into
 * exported text and read back, how a chord is named on a card.
 */

import {
  type ChordPayload,
  chordKind,
  formatKey,
  type Key,
  type MidiNote,
  type PitchSpelling,
  parseKey,
  parseTuning,
  spellPitchClassIn,
  TUNING_PRESETS,
  type TuningPreset,
} from '../core/index.ts';
import { noteText } from '../ui/index.ts';

export type StringInstrument = TuningPreset['instrument'];

/** One entry of a tuning menu. */
export interface TuningOption {
  /** The tuning as text, e.g. "E2A2D3G3B3E4". */
  readonly value: string;
  /** What the menu shows, e.g. "6 String: Standard". */
  readonly label: string;
}

/** The tunings the menu of an instrument offers, in the order of the library's table. */
export function tuningOptions(instrument: StringInstrument): readonly TuningOption[] {
  return TUNING_PRESETS.filter((preset) => preset.instrument === instrument).map((preset) => ({
    value: preset.text,
    label: `${preset.stringCount} String: ${preset.name}`,
  }));
}

function sameStrings(a: string, b: string): boolean {
  const [first, second] = [parseTuning(a), parseTuning(b)];
  return (
    first.ok &&
    second.ok &&
    first.value.strings.length === second.value.strings.length &&
    first.value.strings.every((string, index) => string === second.value.strings[index])
  );
}

/**
 * The menu entry that is the given tuning, however it is written ("D#2" for
 * "Eb2"), or null when the tuning is none of the menu's: a custom one.
 */
export function presetFor(instrument: StringInstrument, tuning: string): string | null {
  return (
    tuningOptions(instrument).find((option) => sameStrings(option.value, tuning))?.value ?? null
  );
}

const SCALE_COMMENT = /^\s*Scale:\s*(.+?)\s*$/i;

/** The comment that goes with exported text: the chosen key, or null without one. */
export function commentForKey(key: Key | null): string | null {
  return key === null ? null : `Scale: ${formatKey(key)}`;
}

/** The key named by the first "Scale: ..." comment of imported text, or null when there is none that names a key. */
export function keyInComments(comments: readonly string[]): Key | null {
  for (const comment of comments) {
    const named = SCALE_COMMENT.exec(comment)?.[1];
    const key = named === undefined ? null : parseKey(named);
    if (key !== null) {
      return key;
    }
  }
  return null;
}

/** The lowest and the highest note that sounds in a run of chords; both null for no chords. */
export interface NoteRange {
  readonly lowest: MidiNote | null;
  readonly highest: MidiNote | null;
}

const NO_NOTES: NoteRange = Object.freeze({ lowest: null, highest: null });

/**
 * The lowest and the highest note among the chords of a sequence, rests
 * counted as the chords they would be. The staves on the cards of a sequence
 * all make room for this range, so that they are one size.
 */
export function rangeOfChords(steps: readonly { readonly payload: ChordPayload }[]): NoteRange {
  const notes = steps.flatMap((step) => chordKind.pitches(step.payload));
  return notes.length === 0
    ? NO_NOTES
    : { lowest: Math.min(...notes), highest: Math.max(...notes) };
}

/** A way to name chords on cards that writes each root as the given spelling does: "B♭ maj" in F major. */
export function chordLabeller(spelling: PitchSpelling): (payload: ChordPayload) => string {
  return (payload) => `${noteText(spellPitchClassIn(spelling, payload.root))} ${payload.quality}`;
}
