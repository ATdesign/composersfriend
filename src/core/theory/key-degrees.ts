/**
 * The seven degrees of a major and of a minor key: where each lies above the
 * tonic and which chords stand on it.
 *
 * This is a data table. The minor key is the natural minor, as the legacy
 * progression chart has it: the chord on its fifth degree is minor.
 */

import type { ChordQualityId } from '../pitch/chords.ts';
import type { DiatonicInterval } from './tonal-adapter.ts';

/** Major or minor. */
export type KeyMode = 'major' | 'minor';

/** One degree of a key. */
export interface KeyDegree {
  /** 1 for the tonic, up to 7. */
  readonly degree: number;
  /** How far the degree lies above the tonic. */
  readonly interval: DiatonicInterval;
  /** The quality of the three-note chord on this degree. */
  readonly triad: ChordQualityId;
  /** Roman numeral of that triad: capitals for major, small letters for minor, "°" for diminished. */
  readonly triadNumeral: string;
  /** The quality of the four-note chord on this degree. */
  readonly seventh: ChordQualityId;
  /** Roman numeral of that seventh chord; "ø7" marks the half-diminished one. */
  readonly seventhNumeral: string;
}

function row(
  degree: number,
  interval: DiatonicInterval,
  triad: ChordQualityId,
  triadNumeral: string,
  seventh: ChordQualityId,
  seventhNumeral: string,
): KeyDegree {
  return Object.freeze({ degree, interval, triad, triadNumeral, seventh, seventhNumeral });
}

const MAJOR_DEGREES: readonly KeyDegree[] = Object.freeze([
  row(1, '1P', 'maj', 'I', 'maj7', 'Imaj7'),
  row(2, '2M', 'min', 'ii', 'min7', 'ii7'),
  row(3, '3M', 'min', 'iii', 'min7', 'iii7'),
  row(4, '4P', 'maj', 'IV', 'maj7', 'IVmaj7'),
  row(5, '5P', 'maj', 'V', 'dom7', 'V7'),
  row(6, '6M', 'min', 'vi', 'min7', 'vi7'),
  row(7, '7M', 'dim', 'vii°', 'min7b5', 'viiø7'),
]);

const MINOR_DEGREES: readonly KeyDegree[] = Object.freeze([
  row(1, '1P', 'min', 'i', 'min7', 'i7'),
  row(2, '2M', 'dim', 'ii°', 'min7b5', 'iiø7'),
  row(3, '3m', 'maj', 'III', 'maj7', 'IIImaj7'),
  row(4, '4P', 'min', 'iv', 'min7', 'iv7'),
  row(5, '5P', 'min', 'v', 'min7', 'v7'),
  row(6, '6m', 'maj', 'VI', 'maj7', 'VImaj7'),
  row(7, '7m', 'maj', 'VII', 'dom7', 'VII7'),
]);

/** The seven degrees of a key of the given mode, the tonic first. */
export function degreesOf(mode: KeyMode): readonly KeyDegree[] {
  return mode === 'major' ? MAJOR_DEGREES : MINOR_DEGREES;
}
