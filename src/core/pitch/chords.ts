/**
 * Chord qualities and the notes they sound.
 *
 * A quality lists its tones as semitones above the root; the root itself is
 * implied. The table is the one the legacy app shipped with, so imported chord
 * lists keep their meaning.
 */

import { isMidiNote, noteNumber, pitchClassOf } from './pitch.ts';
import type { MidiNote, PitchClass } from './types.ts';

const QUALITY_INTERVALS = {
  maj: [4, 7],
  maj6: [4, 7, 9],
  maj6add9: [4, 7, 9, 14],
  maj7: [4, 7, 11],
  maj9: [4, 7, 11, 14],
  dom7: [4, 7, 10],
  dom7aug5: [4, 8, 10],
  dom7sus4: [5, 7, 10],
  dom9: [4, 7, 10, 14],
  dom9sus4: [5, 7, 10, 14],
  dom11: [4, 7, 10, 14, 17],
  dom13: [4, 7, 10, 14, 17, 21],
  aug: [4, 8],
  min: [3, 7],
  min6: [3, 7, 9],
  min7: [3, 7, 10],
  min7b5: [3, 6, 10],
  min9: [3, 7, 10, 14],
  min11: [3, 7, 10, 14, 17],
  dim: [3, 6],
  dim7: [3, 6, 9],
  sus4: [5, 7],
  sus2: [2, 7],
  add9: [4, 7, 14],
} as const;

/** The name of a chord quality, e.g. "maj" or "min7b5". */
export type ChordQualityId = keyof typeof QUALITY_INTERVALS;

/** For every quality, its tones in semitones above the root (the root is not listed). */
export const CHORD_QUALITIES: Readonly<Record<ChordQualityId, readonly number[]>> =
  Object.freeze(QUALITY_INTERVALS);

function isChordQualityId(text: string): text is ChordQualityId {
  return Object.hasOwn(CHORD_QUALITIES, text);
}

/** Every quality in the order of the table, for menus and for tests that walk them all. */
export const CHORD_QUALITY_IDS: readonly ChordQualityId[] = Object.freeze(
  // Object.keys gives string[]; the filter only narrows the type, every key passes.
  Object.keys(CHORD_QUALITIES).filter(isChordQualityId),
);

/** Finds a quality by name, ignoring case and surrounding whitespace; null when unknown. */
export function parseChordQuality(text: string): ChordQualityId | null {
  const name = text.trim().toLowerCase();
  return isChordQualityId(name) ? name : null;
}

/** Semitones above the root of every chord tone, the root itself included. */
function chordOffsets(quality: ChordQualityId): readonly number[] {
  return [0, ...CHORD_QUALITIES[quality]];
}

/**
 * The notes of a chord, lowest first: the root in the given octave, then each
 * tone above it. Notes outside the MIDI range are left out.
 */
export function chordPitches(
  root: PitchClass,
  quality: ChordQualityId,
  octave: number,
): readonly MidiNote[] {
  const rootNumber = noteNumber(root, octave);
  return chordOffsets(quality)
    .map((offset) => rootNumber + offset)
    .filter(isMidiNote);
}

/** The pitch classes of a chord without repeats: the root first, then in the order of its tones. */
export function chordPitchClasses(
  root: PitchClass,
  quality: ChordQualityId,
): readonly PitchClass[] {
  const pitchClasses = chordOffsets(quality).map((offset) => pitchClassOf(root + offset));
  return [...new Set(pitchClasses)];
}
