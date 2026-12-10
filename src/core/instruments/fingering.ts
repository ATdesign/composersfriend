/**
 * Fingering charts: which keys of a wind instrument are pressed for a note.
 *
 * A chart belongs to an instrument and knows three things about it: the
 * fingering of every note it can play, how far its written notes lie from the
 * notes that sound, and so which notes it has at all. Notes are written
 * pitches throughout: the pitch a player reads, not the pitch that is heard.
 *
 * The keys of a hand are numbered as the instrument's drawing numbers them;
 * a view needs the same numbers to know which key is which. Each instrument
 * has a file of its own beside this one, and fingering-charts.ts lists them.
 */

import { isMidiNote } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';

/** The keys pressed for one note, by hand, each as its number in the chart's drawing. */
export interface Fingering {
  readonly left: readonly number[];
  readonly right: readonly number[];
}

export interface FingeringChart {
  /**
   * A name for code to tell charts apart by, which never changes:
   * "alto-saxophone". A view finds its drawing of the keys by it.
   */
  readonly id: string;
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
