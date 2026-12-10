/**
 * Major and minor keys.
 *
 * A key is a tonic as it is written, and a mode. The spelling matters: F sharp
 * major and G flat major sound alike and are two keys, one with six sharps
 * and one with six flats. Everything else about a key follows from those two
 * facts: its scale, its signature, its relative key.
 */

import {
  flat,
  formatSpelledPitch,
  natural,
  parseSpelledPitch,
  pitchClassOf,
  pitchClassOfSpelled,
  sameSpelling,
  sharp,
} from '../pitch/pitch.ts';
import type { NoteLetter, PitchClass, SpelledPitch } from '../pitch/types.ts';
import { degreesOf, type KeyMode } from './key-degrees.ts';
import { pitchAbove } from './tonal-adapter.ts';

/** A major or minor key, e.g. E flat minor. */
export interface Key {
  readonly tonic: SpelledPitch;
  readonly mode: KeyMode;
}

/** The sharps or flats a key writes at the start of every staff. */
export interface KeySignature {
  /** Sharps as a positive number, flats as a negative one; 0 for C major and A minor. */
  readonly alteration: number;
  /**
   * The letters the signature alters, in the order they stand on the staff:
   * F C G D A E B for sharps, B E A D G C F for flats.
   */
  readonly letters: readonly NoteLetter[];
}

/** Two keys that face each other on the circle of fifths. */
export interface CirclePosition {
  readonly major: Key;
  readonly minor: Key;
}

const SHARP_ORDER: readonly NoteLetter[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: readonly NoteLetter[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

const MODE_OF_WORD: ReadonlyMap<string, KeyMode> = new Map([
  ['major', 'major'],
  ['maj', 'major'],
  ['minor', 'minor'],
  ['min', 'minor'],
]);

function circlePosition(majorTonic: SpelledPitch, minorTonic: SpelledPitch): CirclePosition {
  return Object.freeze({
    major: Object.freeze({ tonic: majorTonic, mode: 'major' }),
    minor: Object.freeze({ tonic: minorTonic, mode: 'minor' }),
  });
}

/**
 * The twelve positions of the circle of fifths, clockwise from C major and A
 * minor: the 24 keys the apps offer. Each minor key is the relative of the
 * major key beside it, except at the bottom, where the circle writes F sharp
 * major with six sharps and E flat minor with six flats, as the legacy
 * drawing does.
 */
export const CIRCLE_OF_FIFTHS: readonly CirclePosition[] = Object.freeze([
  circlePosition(natural('C'), natural('A')),
  circlePosition(natural('G'), natural('E')),
  circlePosition(natural('D'), natural('B')),
  circlePosition(natural('A'), sharp('F')),
  circlePosition(natural('E'), sharp('C')),
  circlePosition(natural('B'), sharp('G')),
  circlePosition(sharp('F'), flat('E')),
  circlePosition(flat('D'), flat('B')),
  circlePosition(flat('A'), natural('F')),
  circlePosition(flat('E'), natural('C')),
  circlePosition(flat('B'), natural('G')),
  circlePosition(natural('F'), natural('D')),
]);

const CIRCLE_KEYS: readonly Key[] = CIRCLE_OF_FIFTHS.flatMap(({ major, minor }) => [major, minor]);

/**
 * The seven notes of a key, ascending from the tonic, each on its own letter.
 * A minor key gives its natural minor scale.
 */
export function keyScale(key: Key): readonly SpelledPitch[] {
  return degreesOf(key.mode).map((degree) => pitchAbove(key.tonic, degree.interval));
}

function needsNoDoubleAccidental(pitch: SpelledPitch): boolean {
  return Math.abs(pitch.alteration) <= 1;
}

/**
 * Makes a key. Null when there is no such key in practice: its scale would
 * need a double sharp or a double flat, as G sharp major does. That leaves the
 * keys with up to seven sharps or flats.
 */
export function createKey(tonic: SpelledPitch, mode: KeyMode): Key | null {
  const key: Key = { tonic, mode };
  return keyScale(key).every(needsNoDoubleAccidental) ? key : null;
}

/**
 * Reads a key such as "Eb minor", "F# major" or "c# min": a tonic, a blank and
 * the mode as "major", "maj", "minor" or "min", in either case. Null for
 * anything else, and for a key createKey turns down.
 */
export function parseKey(text: string): Key | null {
  const words = text.trim().split(/\s+/);
  // The first word is the tonic; whatever follows has to be the mode and nothing else.
  const tonic = parseSpelledPitch(words.slice(0, 1).join(''));
  const mode = MODE_OF_WORD.get(words.slice(1).join(' ').toLowerCase());
  return tonic === null || mode === undefined ? null : createKey(tonic, mode);
}

/** Writes a key as parseKey reads it, e.g. "Eb minor". */
export function formatKey(key: Key): string {
  return `${formatSpelledPitch(key.tonic)} ${key.mode}`;
}

/** True when two keys have the same mode and their tonics are written alike. */
export function sameKey(a: Key, b: Key): boolean {
  return a.mode === b.mode && sameSpelling(a.tonic, b.tonic);
}

/**
 * The signature of a key. It belongs to the key, not to the notes that happen
 * to be shown: a pentatonic scale in A major still has three sharps.
 */
export function keySignature(key: Key): KeySignature {
  const alteration = keyScale(key).reduce((sum, note) => sum + note.alteration, 0);
  const letters =
    alteration < 0 ? FLAT_ORDER.slice(0, -alteration) : SHARP_ORDER.slice(0, alteration);
  return { alteration, letters };
}

/** The key of the other mode with the same signature: A minor for C major, G flat major for E flat minor. */
export function relativeKey(key: Key): Key {
  return key.mode === 'major'
    ? { tonic: pitchAbove(key.tonic, '6M'), mode: 'minor' }
    : { tonic: pitchAbove(key.tonic, '3m'), mode: 'major' };
}

/**
 * The key of a mode on a pitch class, spelled as the circle of fifths spells
 * it: pitch class 6 gives F sharp major, never G flat major.
 * @throws RangeError when the value is not a pitch class.
 */
export function keyOnPitchClass(tonic: PitchClass, mode: KeyMode): Key {
  const key = CIRCLE_KEYS.find(
    (candidate) => candidate.mode === mode && pitchClassOfSpelled(candidate.tonic) === tonic,
  );
  if (key === undefined) {
    throw new RangeError(`A pitch class is an integer from 0 to 11, got ${tonic}`);
  }
  return key;
}

/**
 * The key the given number of semitones higher (or lower), for transposing
 * instruments. The result is one of the circle's 24 keys, so a key written
 * otherwise comes back in the circle's spelling even for zero semitones.
 * @throws RangeError when semitones is not a whole number.
 */
export function transposeKey(key: Key, semitones: number): Key {
  return keyOnPitchClass(pitchClassOf(pitchClassOfSpelled(key.tonic) + semitones), key.mode);
}
