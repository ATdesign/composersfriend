/**
 * How note names are written on screen: with the signs of music, "F♯" and
 * "B♭", where the text formats of the library use "F#" and "Bb".
 */

import type { SpelledPitch } from '../core/index.ts';

const SHARP_SIGN = '♯';
const FLAT_SIGN = '♭';

/** The name of a note for the eye: its letter and its sharps or flats. */
export function noteText(pitch: SpelledPitch): string {
  const sign = pitch.alteration > 0 ? SHARP_SIGN : FLAT_SIGN;
  return pitch.letter + sign.repeat(Math.abs(pitch.alteration));
}

/** A count of accidentals for the eye: "3♯", "2♭", or "6♯♭" where both are meant. */
export function signsText(count: number, signs: 'sharps' | 'flats' | 'both'): string {
  const text = { sharps: SHARP_SIGN, flats: FLAT_SIGN, both: SHARP_SIGN + FLAT_SIGN };
  return `${count}${text[signs]}`;
}
