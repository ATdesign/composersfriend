/**
 * Which name each of the twelve pitch classes goes by.
 *
 * A fretboard, a keyboard and a chord chart all have to write the same pitch
 * class the same way, and the right way depends on the key: the black key
 * between A and B is B flat in F major and A sharp in B major. A spelling is
 * that choice made once, as plain data, for everything that writes a name.
 */

import type { ChordQualityId } from '../pitch/chords.ts';
import {
  formatSpelledPitch,
  pitchClassOf,
  pitchClassOfSpelled,
  semitonesOfSpelled,
  spellPitchClass,
} from '../pitch/pitch.ts';
import type {
  AccidentalStyle,
  MidiNote,
  PitchClass,
  SpelledNote,
  SpelledPitch,
} from '../pitch/types.ts';
import { type Key, keyScale, keySignature } from './keys.ts';
import { pitchAbove } from './tonal-adapter.ts';

/** Twelve written pitches; the one at index n is how pitch class n is written. */
export type PitchSpelling = readonly SpelledPitch[];

const SEMITONES_PER_OCTAVE = 12;
const PITCH_CLASSES: readonly PitchClass[] = Array.from(
  { length: SEMITONES_PER_OCTAVE },
  (_, pitchClass) => pitchClass,
);

/** The spelling that knows no key: every black key a sharp, or every black key a flat. */
export function styleSpelling(style: AccidentalStyle): PitchSpelling {
  return PITCH_CLASSES.map((pitchClass) => spellPitchClass(pitchClass, style));
}

/**
 * The notes a minor key borrows most often: the raised sixth and seventh of
 * its melodic scale, which are written on the scale's own letters (C sharp,
 * not D flat, in D minor). A major key has none.
 */
function raisedDegrees(key: Key): readonly SpelledPitch[] {
  return key.mode === 'minor' ? [pitchAbove(key.tonic, '6M'), pitchAbove(key.tonic, '7M')] : [];
}

/**
 * How the twelve pitch classes are written in a key. The seven notes of the
 * key are written as its scale writes them, so E sharp in F sharp major and C
 * flat in E flat minor. The other five take the key's side: sharps in a key
 * with sharps or without accidentals, flats in a key with flats.
 */
export function keySpelling(key: Key): PitchSpelling {
  const style: AccidentalStyle = keySignature(key).alteration < 0 ? 'flats' : 'sharps';
  const written = new Map<PitchClass, SpelledPitch>();
  // The scale comes last, so that it has the final word on its own notes.
  for (const pitch of [...raisedDegrees(key), ...keyScale(key)]) {
    written.set(pitchClassOfSpelled(pitch), pitch);
  }
  return PITCH_CLASSES.map(
    (pitchClass) => written.get(pitchClass) ?? spellPitchClass(pitchClass, style),
  );
}

/**
 * How a pitch class is written in a spelling.
 * @throws RangeError when the value is not a pitch class the spelling covers.
 */
export function spellPitchClassIn(spelling: PitchSpelling, pitchClass: PitchClass): SpelledPitch {
  const pitch = spelling[pitchClass];
  if (pitch === undefined) {
    throw new RangeError(`A pitch class is an integer from 0 to 11, got ${pitchClass}`);
  }
  return pitch;
}

/**
 * How a note is written in a spelling. The octave is the one of the letter:
 * MIDI note 59 written as C flat is Cb4.
 * @throws RangeError when the note is not a whole number.
 */
export function spellNoteIn(spelling: PitchSpelling, note: MidiNote): SpelledNote {
  const pitch = spellPitchClassIn(spelling, pitchClassOf(note));
  const octave = (note - semitonesOfSpelled(pitch)) / SEMITONES_PER_OCTAVE - 1;
  return { ...pitch, octave };
}

/** The name of a chord as the chord text format reads it, e.g. "Bb maj". */
export function formatChordName(root: SpelledPitch, quality: ChordQualityId): string {
  return `${formatSpelledPitch(root)} ${quality}`;
}
