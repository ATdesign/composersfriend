/**
 * The sampled piano's files.
 *
 * The set is the Salamander Grand Piano by Alexander Holm (CC BY 3.0), one
 * sample every minor third from A0 to C8. A sampler plays the notes in between
 * by tuning the nearest sample up or down a semitone. Whoever shows a page
 * that uses the piano shows the credit as well: see PIANO_CREDIT.
 */

import type { MidiNote } from '../core/index.ts';

export const PIANO_CREDIT = 'Piano: Salamander Grand Piano by Alexander Holm, CC BY 3.0';

/**
 * The sampled notes as the files name them, lowest first; "s" stands for a
 * sharp. The first is A0 and each next one lies a minor third higher.
 */
const SAMPLED_NOTE_NAMES: readonly string[] = [
  'A0',
  'C1',
  'Ds1',
  'Fs1',
  'A1',
  'C2',
  'Ds2',
  'Fs2',
  'A2',
  'C3',
  'Ds3',
  'Fs3',
  'A3',
  'C4',
  'Ds4',
  'Fs4',
  'A4',
  'C5',
  'Ds5',
  'Fs5',
  'A5',
  'C6',
  'Ds6',
  'Fs6',
  'A6',
  'C7',
  'Ds7',
  'Fs7',
  'A7',
  'C8',
];

const LOWEST_SAMPLE: MidiNote = 21;
const SEMITONES_BETWEEN_SAMPLES = 3;

export interface PianoSample {
  readonly pitch: MidiNote;
  /** The file's name inside the folder of the set, e.g. "Ds4.mp3". */
  readonly file: string;
}

/** The thirty samples of the set, lowest first. */
export const PIANO_SAMPLES: readonly PianoSample[] = Object.freeze(
  SAMPLED_NOTE_NAMES.map((name, index) => ({
    pitch: LOWEST_SAMPLE + index * SEMITONES_BETWEEN_SAMPLES,
    file: `${name}.mp3`,
  })),
);
