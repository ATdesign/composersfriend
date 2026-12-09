/**
 * The only file that imports the tonal library.
 *
 * tonal knows the scale types and writes notes on the right letter: a major
 * seventh above F sharp is E sharp, not F. This file asks it and hands the
 * answers on as this library's own plain data, so that nothing else depends on
 * tonal's names, its types or its version.
 */

import { Interval, Note, Scale, ScaleType } from 'tonal';
import { formatSpelledPitch, parseSpelledPitch } from '../pitch/pitch.ts';
import type { SpelledPitch } from '../pitch/types.ts';

/**
 * The distance from a tonic to a degree of a major or minor scale, in tonal's
 * notation: the degree number, then P for perfect, M for major or m for minor.
 */
export type DiatonicInterval = '1P' | '2M' | '3m' | '3M' | '4P' | '5P' | '6m' | '6M' | '7m' | '7M';

/** One tone of a scale type, counted from the tonic. */
export interface ScaleToneData {
  /** The degree of a seven-note scale the tone stands on: 1 for the tonic, 5 for a fifth. */
  readonly degree: number;
  /** Semitones above the tonic. */
  readonly semitones: number;
}

/** A scale type as tonal lists it. */
export interface ScaleTypeData {
  readonly name: string;
  readonly aliases: readonly string[];
  /** The tones ascending from the tonic; the first is the tonic itself. */
  readonly tones: readonly ScaleToneData[];
}

/**
 * Reads a note name tonal wrote.
 * @throws Error when the text is not a note name: tonal answered something
 * this library does not understand, which must not pass as music.
 */
export function readTonalPitch(name: string): SpelledPitch {
  const pitch = parseSpelledPitch(name);
  if (pitch === null) {
    throw new Error(`tonal wrote "${name}" where a note name was expected`);
  }
  return pitch;
}

/** The pitch an interval above the given one, written on the letter the interval asks for. */
export function pitchAbove(pitch: SpelledPitch, interval: DiatonicInterval): SpelledPitch {
  return readTonalPitch(Note.transpose(formatSpelledPitch(pitch), interval));
}

function toneOf(intervalName: string): ScaleToneData {
  const interval = Interval.get(intervalName);
  return { degree: interval.num, semitones: interval.semitones };
}

/** Every scale type tonal knows, in tonal's order (the common ones first). */
export function scaleTypeCatalogue(): readonly ScaleTypeData[] {
  return ScaleType.all().map((type) => ({
    name: type.name,
    aliases: [...type.aliases],
    tones: type.intervals.map(toneOf),
  }));
}

/**
 * The notes of a scale, ascending from the tonic, each written on the letter
 * of its degree. Empty when tonal knows no scale type of that name; names are
 * matched exactly as scaleTypeCatalogue lists them.
 */
export function scaleNotes(tonic: SpelledPitch, typeName: string): readonly SpelledPitch[] {
  return Scale.get([formatSpelledPitch(tonic), typeName]).notes.map(readTonalPitch);
}
