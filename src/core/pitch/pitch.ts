/**
 * Pitches as MIDI note numbers and as written names.
 *
 * A written pitch is a letter with accidentals ("C", "Bb", "F#"), optionally
 * followed by an octave ("C4" is middle C, MIDI note 60). The octave belongs to
 * the letter, as in scientific pitch notation: "Cb4" is the B just below "C4".
 *
 * Every note name is read by the one reader in this file and written by the
 * one formatter, so a name is never rewritten as text.
 */

import type {
  AccidentalStyle,
  MidiNote,
  NoteLetter,
  PitchClass,
  SpelledNote,
  SpelledPitch,
} from './types.ts';

/** The lowest MIDI note. */
export const MIDI_MIN = 0;

/** The highest MIDI note. */
export const MIDI_MAX = 127;

const SEMITONES_PER_OCTAVE = 12;

/** The seven letters in the order of a scale that starts on C. */
export const NOTE_LETTERS: readonly NoteLetter[] = Object.freeze([
  'C',
  'D',
  'E',
  'F',
  'G',
  'A',
  'B',
]);

const LETTER_SEMITONES: Readonly<Record<NoteLetter, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

/** H is the German name of B natural; both legacy apps accept it. */
const LETTER_OF_CHARACTER: ReadonlyMap<string, NoteLetter> = new Map([
  ...NOTE_LETTERS.map((letter): [string, NoteLetter] => [letter, letter]),
  ['H', 'B'],
]);

const ACCIDENTAL_SEMITONES: ReadonlyMap<string, number> = new Map([
  ['#', 1],
  ['♯', 1],
  ['b', -1],
  ['♭', -1],
]);

const SHARP = '#';
const FLAT = 'b';

/** The pitch written on a letter with no accidental, e.g. natural('C'). */
export function natural(letter: NoteLetter): SpelledPitch {
  return Object.freeze({ letter, alteration: 0 });
}

/** The pitch written on a letter with one sharp, e.g. sharp('F') for F sharp. */
export function sharp(letter: NoteLetter): SpelledPitch {
  return Object.freeze({ letter, alteration: 1 });
}

/** The pitch written on a letter with one flat, e.g. flat('B') for B flat. */
export function flat(letter: NoteLetter): SpelledPitch {
  return Object.freeze({ letter, alteration: -1 });
}

/** The twelve pitch classes with the black keys written as sharps. */
const SHARP_SPELLINGS: readonly SpelledPitch[] = Object.freeze([
  natural('C'),
  sharp('C'),
  natural('D'),
  sharp('D'),
  natural('E'),
  natural('F'),
  sharp('F'),
  natural('G'),
  sharp('G'),
  natural('A'),
  sharp('A'),
  natural('B'),
]);

/** The twelve pitch classes with the black keys written as flats. */
const FLAT_SPELLINGS: readonly SpelledPitch[] = Object.freeze([
  natural('C'),
  flat('D'),
  natural('D'),
  flat('E'),
  natural('E'),
  natural('F'),
  flat('G'),
  natural('G'),
  flat('A'),
  natural('A'),
  flat('B'),
  natural('B'),
]);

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

// ---------------------------------------------------------------------------
// Spelled pitches: reading and writing names
// ---------------------------------------------------------------------------

/**
 * How far a spelled pitch lies above the C of its letter's octave, in
 * semitones: -1 for "Cb" and 12 for "B#", which is why the octave of a
 * spelled note belongs to its letter.
 */
export function semitonesOfSpelled(pitch: SpelledPitch): number {
  return LETTER_SEMITONES[pitch.letter] + pitch.alteration;
}

/** The pitch class a spelled pitch names: 5 for both "F" and "E#". */
export function pitchClassOfSpelled(pitch: SpelledPitch): PitchClass {
  return pitchClassOf(semitonesOfSpelled(pitch));
}

/** The MIDI note a spelled note names; null when it lies outside 0..127. */
export function midiNoteOfSpelled(note: SpelledNote): MidiNote | null {
  const number = noteNumber(semitonesOfSpelled(note), note.octave);
  return isMidiNote(number) ? number : null;
}

/** True when two pitches are written the same way: same letter, same accidentals. */
export function sameSpelling(a: SpelledPitch, b: SpelledPitch): boolean {
  return a.letter === b.letter && a.alteration === b.alteration;
}

/** A spelled pitch read from the start of a text. */
interface PitchRead {
  readonly pitch: SpelledPitch;
  /** Whatever follows the letter and its accidentals. */
  readonly remainder: string;
}

function readSpelledPitch(text: string): PitchRead | null {
  const trimmed = text.trim();
  const letter = LETTER_OF_CHARACTER.get(trimmed.charAt(0).toUpperCase());
  if (letter === undefined) {
    return null;
  }
  let alteration = 0;
  let position = 1;
  let accidental = ACCIDENTAL_SEMITONES.get(trimmed.charAt(position));
  while (accidental !== undefined) {
    alteration += accidental;
    position += 1;
    accidental = ACCIDENTAL_SEMITONES.get(trimmed.charAt(position));
  }
  return { pitch: { letter, alteration }, remainder: trimmed.slice(position) };
}

/**
 * Reads a pitch without octave: a letter A-G or H in either case, then any
 * number of sharps ("#" or the sharp sign) and flats ("b" or the flat sign).
 * "b" alone is the note B, "bb" is B flat. Null for anything else.
 */
export function parseSpelledPitch(text: string): SpelledPitch | null {
  const read = readSpelledPitch(text);
  return read === null || read.remainder !== '' ? null : read.pitch;
}

/**
 * Reads a pitch with octave, e.g. "C4", "Bb3" or "C-1", keeping how it is
 * written. The octave is a whole number of any size; whether the note can be
 * played is for midiNoteOfSpelled to say. Null when the text is not such a name.
 */
export function parseSpelledNote(text: string): SpelledNote | null {
  const read = readSpelledPitch(text);
  if (read === null || !OCTAVE_PATTERN.test(read.remainder)) {
    return null;
  }
  return { ...read.pitch, octave: Number(read.remainder) };
}

/** Writes a spelled pitch with "#" and "b", e.g. "E#", "Bb" or "F##". */
export function formatSpelledPitch(pitch: SpelledPitch): string {
  const sign = pitch.alteration < 0 ? FLAT : SHARP;
  return `${pitch.letter}${sign.repeat(Math.abs(pitch.alteration))}`;
}

/** Writes a spelled note with its octave, e.g. "Cb4". */
export function formatSpelledNote(note: SpelledNote): string {
  return `${formatSpelledPitch(note)}${note.octave}`;
}

/**
 * A pitch class as it is written with sharps or with flats.
 * @throws RangeError when the value is not a pitch class.
 */
export function spellPitchClass(pitchClass: PitchClass, style: AccidentalStyle): SpelledPitch {
  const spellings = style === 'flats' ? FLAT_SPELLINGS : SHARP_SPELLINGS;
  const spelling = spellings[pitchClass];
  if (spelling === undefined) {
    throw new RangeError(`A pitch class is an integer from 0 to 11, got ${pitchClass}`);
  }
  return spelling;
}

// ---------------------------------------------------------------------------
// Names to numbers and back
// ---------------------------------------------------------------------------

/**
 * Parses a pitch without octave into its pitch class; see parseSpelledPitch
 * for what is read. Null for anything else.
 */
export function parsePitchClass(text: string): PitchClass | null {
  const pitch = parseSpelledPitch(text);
  return pitch === null ? null : pitchClassOfSpelled(pitch);
}

/**
 * Parses a pitch with octave, e.g. "C4" (60), "Bb3" (58) or "C-1" (0). Null
 * when the text is not such a name or the note lies outside 0..127.
 */
export function parseNoteName(text: string): MidiNote | null {
  const note = parseSpelledNote(text);
  return note === null ? null : midiNoteOfSpelled(note);
}

/**
 * The name of a pitch class, written with sharps unless flats are asked for.
 * @throws RangeError when the value is not a pitch class.
 */
export function formatPitchClass(
  pitchClass: PitchClass,
  style: AccidentalStyle = 'sharps',
): string {
  return formatSpelledPitch(spellPitchClass(pitchClass, style));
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
