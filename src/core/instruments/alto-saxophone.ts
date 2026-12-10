/**
 * The fingering chart of the alto saxophone, as the first version of Sax
 * Player's Friend charts it. The keys of each hand have the numbers of that
 * version's drawing.
 */

import type { MidiNote } from '../pitch/types.ts';
import type { Fingering, FingeringChart } from './fingering.ts';

/** The fingerings of the alto saxophone from written A sharp 3 to F sharp 6, as the first version charts them. */
const ALTO_SAXOPHONE_FINGERINGS: readonly (readonly [MidiNote, Fingering])[] = [
  [58, { left: [1, 2, 3, 13], right: [1, 2, 3, 5] }], // A#3
  [59, { left: [1, 2, 3, 11], right: [1, 2, 3, 5] }], // B3
  [60, { left: [1, 2, 3], right: [1, 2, 3, 5] }], // C4
  [61, { left: [1, 2, 3, 12], right: [1, 2, 3, 5] }], // C#4
  [62, { left: [1, 2, 3], right: [1, 2, 3] }], // D4
  [63, { left: [1, 2, 3], right: [1, 2, 3, 4] }], // D#4
  [64, { left: [1, 2, 3], right: [1, 2] }], // E4
  [65, { left: [1, 2, 3], right: [1] }], // F4
  [66, { left: [1, 2, 3], right: [2] }], // F#4
  [67, { left: [1, 2, 3], right: [] }], // G4
  [68, { left: [1, 2, 3, 10], right: [] }], // G#4
  [69, { left: [1, 2], right: [] }], // A4
  [70, { left: [1, 6], right: [] }], // A#4
  [71, { left: [1], right: [] }], // B4
  [72, { left: [2], right: [] }], // C5
  [73, { left: [], right: [] }], // C#5
  [74, { left: [1, 2, 3, 5], right: [1, 2, 3] }], // D5
  [75, { left: [1, 2, 3, 5], right: [1, 2, 3, 4] }], // D#5
  [76, { left: [1, 2, 3, 5], right: [1, 2] }], // E5
  [77, { left: [1, 2, 3, 5], right: [1] }], // F5
  [78, { left: [1, 2, 3, 5], right: [2] }], // F#5
  [79, { left: [1, 2, 3, 5], right: [] }], // G5
  [80, { left: [1, 2, 3, 5, 10], right: [] }], // G#5
  [81, { left: [1, 2, 5], right: [] }], // A5
  [82, { left: [1, 5, 6], right: [] }], // A#5
  [83, { left: [1, 5], right: [] }], // B5
  [84, { left: [2, 5], right: [] }], // C6
  [85, { left: [5], right: [] }], // C#6
  [86, { left: [5, 9], right: [] }], // D6
  [87, { left: [5, 8, 9], right: [] }], // D#6
  [88, { left: [2, 3, 4, 5], right: [] }], // E6
  [89, { left: [2, 4, 5], right: [] }], // F6
  [90, { left: [1, 3, 5], right: [1] }], // F#6
];

export const ALTO_SAXOPHONE: FingeringChart = Object.freeze({
  id: 'alto-saxophone',
  instrument: 'Alto saxophone',
  transposeSemitones: -9,
  fingerings: new Map(ALTO_SAXOPHONE_FINGERINGS),
});
