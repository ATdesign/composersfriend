/** MIDI note number, 0..127. Middle C (C4) is 60. */
export type MidiNote = number;

/** Pitch without octave, 0..11, where 0 is C and 11 is B. */
export type PitchClass = number;

/** How the five black-key pitch classes are written: "C#" or "Db". */
export type AccidentalStyle = 'sharps' | 'flats';
