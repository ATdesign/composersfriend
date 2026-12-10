/**
 * A fretboard: strings tuned to notes, and frets that raise each string by a
 * semitone apiece.
 *
 * This is the instrument without its drawing. It knows which note lies where,
 * which frets carry an inlay, and what a range of frets is. Sizes, colours and
 * string gauges belong to the view.
 */

import { isMidiNote } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';
import type { Tuning } from '../theory/tunings.ts';
import { type NoteDisplay, type NoteMarker, noteMarker } from './display.ts';

/** A stringed instrument with frets. */
export interface Fretboard {
  readonly tuning: Tuning;
  /** The number of the highest fret. Fret 0 is the open string, so there are fretCount + 1 places on a string. */
  readonly fretCount: number;
}

/** A place on a fretboard. */
export interface FretPosition {
  /** Index into the tuning's strings: 0 is the string written first, by convention the lowest. */
  readonly string: number;
  /** 0 for the open string. */
  readonly fret: number;
}

/** A stretch of the neck, both ends included: where a hand is placed. */
export interface FretRange {
  readonly from: number;
  readonly to: number;
}

/** A note on a fretboard, as it is to be drawn. */
export interface FretMarker extends NoteMarker, FretPosition {
  /** False for a fret outside the range the player has chosen to look at. */
  readonly inRange: boolean;
}

/** What a fret shows between the strings to help the eye: one dot, two dots or nothing. */
export type FretInlay = 'single' | 'double' | null;

/** The frets a guitar is drawn with when nothing else is asked for. */
export const DEFAULT_FRET_COUNT = 20;

const FRETS_PER_OCTAVE = 12;
/** The frets that carry one dot, counted within an octave. The octave itself carries two. */
const SINGLE_INLAY_FRETS: readonly number[] = [3, 5, 7, 9];

/**
 * Makes a fretboard.
 * @throws RangeError when the fret count is not a whole number of at least 1.
 */
export function createFretboard(tuning: Tuning, fretCount: number = DEFAULT_FRET_COUNT): Fretboard {
  if (!Number.isInteger(fretCount) || fretCount < 1) {
    throw new RangeError(`A fretboard has a whole number of frets, at least one; got ${fretCount}`);
  }
  return { tuning, fretCount };
}

function isOnBoard(fretboard: Fretboard, fret: number): boolean {
  return Number.isInteger(fret) && fret >= 0 && fret <= fretboard.fretCount;
}

/**
 * The note at a place on the fretboard. Null when the board has no such string
 * or fret, or when the note would lie above the highest MIDI note.
 */
export function pitchAt(fretboard: Fretboard, position: FretPosition): MidiNote | null {
  const open = fretboard.tuning.strings[position.string];
  if (open === undefined || !isOnBoard(fretboard, position.fret)) {
    return null;
  }
  const pitch = open + position.fret;
  return isMidiNote(pitch) ? pitch : null;
}

/** Every place on the board, string by string from the first, each from the open string up. */
function everyPosition(fretboard: Fretboard): readonly FretPosition[] {
  const frets = Array.from({ length: fretboard.fretCount + 1 }, (_, fret) => fret);
  return fretboard.tuning.strings.flatMap((_, string) => frets.map((fret) => ({ string, fret })));
}

/** Every place where a note can be played, string by string from the first. Empty when it cannot. */
export function positionsOf(fretboard: Fretboard, pitch: MidiNote): readonly FretPosition[] {
  return everyPosition(fretboard).filter((position) => pitchAt(fretboard, position) === pitch);
}

/** The whole neck, from the open strings to the last fret. */
export function fullFretRange(fretboard: Fretboard): FretRange {
  return { from: 0, to: fretboard.fretCount };
}

/**
 * A range of frets made from any two numbers: they are rounded to whole
 * frets, put in order and kept on the board. A number that is not a number at
 * all stands for the end of the neck on its side, so the answer is always a
 * range the board has.
 */
export function fretRange(fretboard: Fretboard, from: number, to: number): FretRange {
  const onBoard = (fret: number): number =>
    Math.min(Math.max(Math.round(fret), 0), fretboard.fretCount);
  const first = Number.isNaN(from) ? 0 : onBoard(from);
  const second = Number.isNaN(to) ? fretboard.fretCount : onBoard(to);
  return { from: Math.min(first, second), to: Math.max(first, second) };
}

function isInRange(range: FretRange, fret: number): boolean {
  return fret >= range.from && fret <= range.to;
}

/** The inlay of a fret: one dot at 3, 5, 7 and 9, two at 12, and the same again an octave up. */
export function fretInlay(fret: number): FretInlay {
  if (!Number.isInteger(fret) || fret < 1) {
    return null;
  }
  const withinOctave = fret % FRETS_PER_OCTAVE;
  if (withinOctave === 0) {
    return 'double';
  }
  return SINGLE_INLAY_FRETS.includes(withinOctave) ? 'single' : null;
}

/**
 * Every note of a fretboard as it is to be drawn: string by string from the
 * first, each from the open string up. Places whose note would lie above the
 * highest MIDI note are left out. The range is the whole neck unless one is
 * given, and is brought onto the board first.
 */
export function fretboardMarkers(
  fretboard: Fretboard,
  display: NoteDisplay,
  range: FretRange = fullFretRange(fretboard),
): readonly FretMarker[] {
  const shown = fretRange(fretboard, range.from, range.to);
  return everyPosition(fretboard).flatMap((position) => {
    const pitch = pitchAt(fretboard, position);
    if (pitch === null) {
      return [];
    }
    return [
      { ...noteMarker(pitch, display), ...position, inRange: isInRange(shown, position.fret) },
    ];
  });
}
