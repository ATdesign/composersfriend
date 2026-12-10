/** MIDI note number, 0..127. Middle C (C4) is 60. */
export type MidiNote = number;

/** Pitch without octave, 0..11, where 0 is C and 11 is B. */
export type PitchClass = number;

/** How the five black-key pitch classes are written: "C#" or "Db". */
export type AccidentalStyle = 'sharps' | 'flats';

/** One of the seven letters a pitch is written on. */
export type NoteLetter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';

/**
 * A pitch without octave as it is written: a letter and its accidentals. A
 * pitch class says which key of the piano is meant; a spelled pitch also says
 * how it is written. E sharp and F are one pitch class and two spellings.
 */
export interface SpelledPitch {
  readonly letter: NoteLetter;
  /**
   * The semitones its accidentals add, a whole number: 1 for a sharp, -1 for a
   * flat, 0 for none, 2 for a double sharp.
   */
  readonly alteration: number;
}

/**
 * A spelled pitch in an octave. The octave belongs to the letter, as in
 * scientific pitch notation: Cb4 is the B just below C4, and B#3 is C4.
 */
export interface SpelledNote extends SpelledPitch {
  readonly octave: number;
}
