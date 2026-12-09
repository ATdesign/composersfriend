/**
 * The chords that belong to a key: one on each of its seven degrees, built
 * from the notes of the key alone.
 */

import type { ChordQualityId } from '../pitch/chords.ts';
import type { SpelledPitch } from '../pitch/types.ts';
import { degreesOf } from './key-degrees.ts';
import type { Key } from './keys.ts';
import { pitchAbove } from './tonal-adapter.ts';

/** A chord on a degree of a key. */
export interface DiatonicChord {
  /** 1 for the tonic, up to 7. */
  readonly degree: number;
  /** Roman numeral within the key, e.g. "ii", "V" or "vii°". */
  readonly numeral: string;
  /** The root as the key writes it: B flat in F major, never A sharp. */
  readonly root: SpelledPitch;
  readonly quality: ChordQualityId;
}

/** Three notes to a chord, or four. */
export type DiatonicChordSize = 'triad' | 'seventh';

/**
 * The seven chords of a key, the one on the tonic first. A minor key gives the
 * chords of its natural minor scale.
 */
export function diatonicChords(
  key: Key,
  size: DiatonicChordSize = 'triad',
): readonly DiatonicChord[] {
  return degreesOf(key.mode).map((degree) => ({
    degree: degree.degree,
    numeral: size === 'triad' ? degree.triadNumeral : degree.seventhNumeral,
    root: pitchAbove(key.tonic, degree.interval),
    quality: size === 'triad' ? degree.triad : degree.seventh,
  }));
}
