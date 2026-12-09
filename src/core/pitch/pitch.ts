/**
 * Pitches as MIDI note numbers and as written names.
 *
 * A written pitch is a letter with accidentals ("C", "Bb", "F#"), optionally
 * followed by an octave ("C4" is middle C, MIDI note 60). The octave belongs to
 * the letter, as in scientific pitch notation: "Cb4" is the B just below "C4".
 */

import type { AccidentalStyle, MidiNote, PitchClass } from './types.ts';

/** The lowest MIDI note. */
export const MIDI_MIN = 0;

/** The highest MIDI note. */
export const MIDI_MAX = 127;

const SEMITONES_PER_OCTAVE = 12;

/** H is the German name of B natural; both legacy apps accept it. */
const LETTER_SEMITONES: ReadonlyMap<string, number> = new Map([
  ['C', 0],
  ['D', 2],
  ['E', 4],
  ['F', 5],
  ['G', 7],
  ['A', 9],
  ['B', 11],
  ['H', 11],
]);

const ACCIDENTAL_SEMITONES: ReadonlyMap<string, number> = new Map([
  ['#', 1],
  ['♯', 1],
  ['b', -1],
  ['♭', -1],
]);

const SHARP_NAMES: readonly string[] = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
];

const FLAT_NAMES: readonly string[] = [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'Gb',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
];

const OCTAVE_PATTERN = /^-?\d+$/;

/** True for an integer within the MIDI range 0..127. */
export function isMidiNote(value: number): boolean {
  return Number.isInteger(value) && value >= MIDI_MIN && value <= MIDI_MAX;
}

/** True for an integer within 0..11. */
export function isPitchClass(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < SEMITONES_PER_OCTAVE;
}

/** The pitch of a note without its octave: 0 for every C, 11 for every B. */
export function pitchClassOf(note: MidiNote): PitchClass {
  // The remainder of a negative number is negative (or -0), so it is lifted into 0..11 first.
  return ((note % SEMITONES_PER_OCTAVE) + SEMITONES_PER_OCTAVE) % SEMITONES_PER_OCTAVE;
}

/** The octave a note lies in: 4 for middle C (60), -1 for note 0. */
export function octaveOf(note: MidiNote): number {
  return Math.floor(note / SEMITONES_PER_OCTAVE) - 1;
}

/**
 * The note number of a pitch class in an octave, without the range check of
 * midiNote: the result may lie outside 0..127, which lets callers place a
 * group of notes first and drop the unplayable ones afterwards.
 */
export function noteNumber(pitchClass: PitchClass, octave: number): number {
  return SEMITONES_PER_OCTAVE * (octave + 1) + pitchClass;
}

/**
 * The MIDI note of a pitch class in an octave. Null when the note lies outside
 * 0..127, the octave is not an integer or the pitch class is not within 0..11.
 */
export function midiNote(pitchClass: PitchClass, octave: number): MidiNote | null {
  if (!isPitchClass(pitchClass) || !Number.isInteger(octave)) {
    return null;
  }
  const note = noteNumber(pitchClass, octave);
  return isMidiNote(note) ? note : null;
}

/** A written pitch read from the start of a text. */
interface Spelling {
  /** Semitones above the C of the letter's octave; negative for "Cb", twelve for "B#". */
  readonly semitones: number;
  /** Whatever follows the letter and its accidentals. */
  readonly remainder: string;
}

function readSpelling(text: string): Spelling | null {
  const trimmed = text.trim();
  const letterSemitones = LETTER_SEMITONES.get(trimmed.charAt(0).toUpperCase());
  if (letterSemitones === undefined) {
    return null;
  }
  let semitones = letterSemitones;
  let position = 1;
  let accidental = ACCIDENTAL_SEMITONES.get(trimmed.charAt(position));
  while (accidental !== undefined) {
    semitones += accidental;
    position += 1;
    accidental = ACCIDENTAL_SEMITONES.get(trimmed.charAt(position));
  }
  return { semitones, remainder: trimmed.slice(position) };
}

/**
 * Parses a pitch without octave: a letter A-G or H in either case, then any
 * number of sharps ("#" or the sharp sign) and flats ("b" or the flat sign).
 * "b" alone is the note B, "bb" is B flat. Null for anything else.
 */
export function parsePitchClass(text: string): PitchClass | null {
  const spelling = readSpelling(text);
  if (spelling === null || spelling.remainder !== '') {
    return null;
  }
  return pitchClassOf(spelling.semitones);
}

/**
 * Parses a pitch with octave, e.g. "C4" (60), "Bb3" (58) or "C-1" (0). Null
 * when the text is not such a name or the note lies outside 0..127.
 */
export function parseNoteName(text: string): MidiNote | null {
  const spelling = readSpelling(text);
  if (spelling === null || !OCTAVE_PATTERN.test(spelling.remainder)) {
    return null;
  }
  const note = noteNumber(spelling.semitones, Number(spelling.remainder));
  return isMidiNote(note) ? note : null;
}

/**
 * The name of a pitch class, written with sharps unless flats are asked for.
 * @throws RangeError when the value is not a pitch class.
 */
export function formatPitchClass(
  pitchClass: PitchClass,
  style: AccidentalStyle = 'sharps',
): string {
  const names = style === 'flats' ? FLAT_NAMES : SHARP_NAMES;
  const name = names[pitchClass];
  if (name === undefined) {
    throw new RangeError(`A pitch class is an integer from 0 to 11, got ${pitchClass}`);
  }
  return name;
}

/**
 * The name of a note with its octave, e.g. "C#4".
 * @throws RangeError when the note is not an integer.
 */
export function formatNoteName(note: MidiNote, style: AccidentalStyle = 'sharps'): string {
  return `${formatPitchClass(pitchClassOf(note), style)}${octaveOf(note)}`;
}

/** The note the given number of semitones higher (or lower); null when it leaves 0..127. */
export function transpose(note: MidiNote, semitones: number): MidiNote | null {
  const transposed = note + semitones;
  return isMidiNote(transposed) ? transposed : null;
}

/**
 * The notes moved by the given number of semitones, as a transposing
 * instrument sounds them; notes that leave 0..127 are left out.
 */
export function transposePitches(
  notes: readonly MidiNote[],
  semitones: number,
): readonly MidiNote[] {
  return notes.flatMap((note) => {
    const transposed = transpose(note, semitones);
    return transposed === null ? [] : [transposed];
  });
}
