/**
 * Tunings of stringed instruments: the notes of the open strings.
 *
 * A tuning is written as note names with octaves, in the order the strings
 * are counted from the lowest: "E2A2D3G3B3E4" is a guitar in standard tuning.
 * Blanks and commas between the notes are allowed and mean nothing.
 */

import { formatNoteName, parseNoteName } from '../pitch/pitch.ts';
import type { AccidentalStyle, MidiNote } from '../pitch/types.ts';
import { accepted, type Result, refused } from '../result.ts';

/** The open strings of an instrument. */
export interface Tuning {
  /** One note per string, in the order the tuning was written: by convention the lowest string first. */
  readonly strings: readonly MidiNote[];
}

/** A tuning the apps offer by name. Its text is read with parseTuning like any other. */
export interface TuningPreset {
  readonly instrument: 'guitar' | 'bass';
  readonly stringCount: number;
  /** The name within its instrument and string count, e.g. "Drop D". */
  readonly name: string;
  /** The tuning as parseTuning reads it. */
  readonly text: string;
}

/** A letter, any accidentals, an octave: the next note at the start of a tuning text. */
const NEXT_NOTE = /^[A-Ha-h][#♯bB♭]*-?\d+/;
const BETWEEN_NOTES = /[\s,]+/g;

/**
 * Reads the notes from the start of a text without blanks. In a tuning every
 * note has an octave, which settles what a "b" after a letter is: "Bb2" can
 * only be B flat, and so can "BB2" from a keyboard with caps lock on.
 */
function readNoteNames(text: string): Result<readonly string[]> {
  const names: string[] = [];
  let rest = text;
  while (rest !== '') {
    const match = NEXT_NOTE.exec(rest);
    if (match === null) {
      return refused(`"${rest}" does not start with a note and its octave, such as E2 or Bb3`);
    }
    const found = match[0];
    // Whatever follows the letter is an accidental or the octave, so a capital B there is a flat.
    names.push(`${found.charAt(0)}${found.slice(1).toLowerCase()}`);
    rest = rest.slice(found.length);
  }
  return accepted(names);
}

function stringNoteOf(name: string): Result<MidiNote> {
  // Every name here has a letter and an octave, so what can still be wrong is its range.
  const note = parseNoteName(name);
  return note === null ? refused(`"${name}" is not a note an instrument can play`) : accepted(note);
}

/**
 * Reads a tuning. Note names may be in either case and use sharps or flats,
 * including C flat and its like, and octaves may be negative or have two
 * digits. The answer is the whole tuning or a reason, never half a tuning: a
 * caller can keep what it had when the text is turned down.
 */
export function parseTuning(text: string): Result<Tuning> {
  const names = readNoteNames(text.replace(BETWEEN_NOTES, ''));
  if (!names.ok) {
    return names;
  }
  if (names.value.length === 0) {
    return refused('A tuning needs at least one string');
  }
  const strings: MidiNote[] = [];
  for (const name of names.value) {
    const note = stringNoteOf(name);
    if (!note.ok) {
      return note;
    }
    strings.push(note.value);
  }
  return accepted({ strings });
}

/** Writes a tuning as parseTuning reads it, e.g. "E2A2D3G3B3E4". */
export function formatTuning(tuning: Tuning, style: AccidentalStyle = 'sharps'): string {
  return tuning.strings.map((note) => formatNoteName(note, style)).join('');
}

function guitar(stringCount: number, name: string, text: string): TuningPreset {
  return Object.freeze({ instrument: 'guitar', stringCount, name, text });
}

function bass(stringCount: number, name: string, text: string): TuningPreset {
  return Object.freeze({ instrument: 'bass', stringCount, name, text });
}

/** The tunings every app lists, in the order of their menus. A new tuning is a new row. */
export const TUNING_PRESETS: readonly TuningPreset[] = Object.freeze([
  guitar(6, 'Standard', 'E2A2D3G3B3E4'),
  guitar(6, 'Tune down 1/2 step', 'Eb2Ab2Db3Gb3Bb3Eb4'),
  guitar(6, 'Tune down 1 step', 'D2G2C3F3A3D4'),
  guitar(6, 'Tune down 2 steps', 'C2F2Bb2Eb3G3C4'),
  guitar(6, 'Drop D', 'D2A2D3G3B3E4'),
  guitar(6, 'Drop D tune down 1/2 step', 'Db2Ab2Db3Gb3Bb3Eb4'),
  guitar(7, 'Standard', 'B1E2A2D3G3B3E4'),
  guitar(7, 'Drop A', 'A1E2A2D3G3B3E4'),
  guitar(7, 'Drop D', 'A1D2A2D3G3B3E4'),
  guitar(7, 'Tune down 1/2 step', 'Bb1Eb2Ab2Db3Gb3Bb3Eb4'),
  guitar(7, 'Tune down 1 step', 'A1D2G2C3F3A3D4'),
  guitar(7, 'Tune down 2 steps', 'G1C2F2Bb2Eb3G3C4'),
  guitar(8, 'Standard', 'F#1B1E2A2D3G3B3E4'),
  guitar(8, 'Tune down 1/2 step', 'F1Bb1Eb2Ab2Db3Gb3Bb3Eb4'),
  guitar(8, 'Tune down 1 step', 'E1A1D2G2C3F3A3D4'),
  guitar(8, 'Tune down 2 steps', 'D1G1C2F2Bb2Eb3G3C4'),
  bass(4, 'Standard', 'E1A1D2G2'),
  bass(5, 'Standard (low B)', 'B0E1A1D2G2'),
  bass(5, 'Standard (high C)', 'E1A1D2G2C3'),
]);
