/**
 * Fingering charts: which keys of a wind instrument are pressed for a note.
 *
 * A chart belongs to an instrument and knows three things about it: the
 * fingering of every note it can play, how far its written notes lie from the
 * notes that sound, and so which notes it has at all. Notes are written
 * pitches throughout: the pitch a player reads, not the pitch that is heard.
 *
 * The keys of a hand are numbered as the first version of Sax Player's
 * Friend numbers them in its drawing; a view needs the same numbers to know
 * which key is which.
 */

import { isMidiNote } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';

/** The keys pressed for one note, by hand, each as its number in the chart's drawing. */
export interface Fingering {
  readonly left: readonly number[];
  readonly right: readonly number[];
}

export interface FingeringChart {
  /** The instrument, for a title: "Alto saxophone". */
  readonly instrument: string;
  /**
   * Semitones from a written note to the note that sounds: -9 for an alto
   * saxophone, whose written C sounds as the E flat a major sixth below. This
   * is the number a player and a recorder are given.
   */
  readonly transposeSemitones: number;
  /** The fingering of every written note the chart has. */
  readonly fingerings: ReadonlyMap<MidiNote, Fingering>;
}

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
  instrument: 'Alto saxophone',
  transposeSemitones: -9,
  fingerings: new Map(ALTO_SAXOPHONE_FINGERINGS),
});

/** The fingering of a written note, or null for a note the chart does not have. */
export function fingeringOf(chart: FingeringChart, written: MidiNote): Fingering | null {
  return chart.fingerings.get(written) ?? null;
}

/** The lowest and the highest written note of a chart. */
export function fingeringRange(chart: FingeringChart): {
  readonly lowest: MidiNote;
  readonly highest: MidiNote;
} {
  const notes = [...chart.fingerings.keys()];
  return { lowest: Math.min(...notes), highest: Math.max(...notes) };
}

/** The note that sounds when a written note is played, or null when that would be no MIDI note. */
export function soundingPitch(chart: FingeringChart, written: MidiNote): MidiNote | null {
  const sounding = written + chart.transposeSemitones;
  return isMidiNote(sounding) ? sounding : null;
}

/**
 * The written note for a note that is heard or played on another instrument:
 * what a key of a piano means to the player of this one. Null when the
 * instrument has no fingering for it.
 */
export function writtenPitch(chart: FingeringChart, sounding: MidiNote): MidiNote | null {
  const written = sounding - chart.transposeSemitones;
  return chart.fingerings.has(written) ? written : null;
}
