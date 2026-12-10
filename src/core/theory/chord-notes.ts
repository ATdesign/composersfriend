/**
 * The notes of a chord as they are written: every tone on the letter its
 * place in the chord gives it. The third of C sharp major is E sharp, not F;
 * the seventh of the diminished seventh chord on C is B double flat, not A.
 * Written like that a chord keeps its shape on a staff, thirds stacked on
 * thirds, whatever its root.
 *
 * The chord table (pitch/chords.ts) says how far each tone lies above the
 * root in semitones, which is all that sound needs. This says which interval
 * each of those distances is, which writing needs. A test holds the two
 * together.
 */

import type { ChordQualityId } from '../pitch/chords.ts';
import { isMidiNote, noteNumber, pitchClassOfSpelled, semitonesOfSpelled } from '../pitch/pitch.ts';
import type { SpelledNote, SpelledPitch } from '../pitch/types.ts';
import { type ChordInterval, intervalSemitones, pitchAbove } from './tonal-adapter.ts';

/** For every quality, the interval of each of its tones above the root, in the order of the chord table. */
const QUALITY_TONES: Readonly<Record<ChordQualityId, readonly ChordInterval[]>> = Object.freeze({
  maj: ['3M', '5P'],
  maj6: ['3M', '5P', '6M'],
  maj6add9: ['3M', '5P', '6M', '9M'],
  maj7: ['3M', '5P', '7M'],
  maj9: ['3M', '5P', '7M', '9M'],
  dom7: ['3M', '5P', '7m'],
  dom7aug5: ['3M', '5A', '7m'],
  dom7sus4: ['4P', '5P', '7m'],
  dom9: ['3M', '5P', '7m', '9M'],
  dom9sus4: ['4P', '5P', '7m', '9M'],
  dom11: ['3M', '5P', '7m', '9M', '11P'],
  dom13: ['3M', '5P', '7m', '9M', '11P', '13M'],
  aug: ['3M', '5A'],
  min: ['3m', '5P'],
  min6: ['3m', '5P', '6M'],
  min7: ['3m', '5P', '7m'],
  min7b5: ['3m', '5d', '7m'],
  min9: ['3m', '5P', '7m', '9M'],
  min11: ['3m', '5P', '7m', '9M', '11P'],
  dim: ['3m', '5d'],
  dim7: ['3m', '5d', '7d'],
  sus4: ['4P', '5P'],
  sus2: ['2M', '5P'],
  add9: ['3M', '5P', '9M'],
});

const SEMITONES_PER_OCTAVE = 12;

/**
 * The notes of a chord as they are written, lowest first: the root, as it is
 * given, in the given octave, then each tone above it. They are the notes
 * chordPitches sounds, one for one; notes outside the MIDI range are left out
 * as they are there.
 */
export function chordNotes(
  root: SpelledPitch,
  quality: ChordQualityId,
  octave: number,
): readonly SpelledNote[] {
  // The octave is that of the note that sounds: B sharp in octave 3 is the C of that octave.
  const rootNumber = noteNumber(pitchClassOfSpelled(root), octave);
  const tones = [
    { pitch: root, sounds: rootNumber },
    ...QUALITY_TONES[quality].map((interval) => ({
      pitch: pitchAbove(root, interval),
      sounds: rootNumber + intervalSemitones(interval),
    })),
  ];
  return tones
    .filter((tone) => isMidiNote(tone.sounds))
    .map((tone) => ({
      ...tone.pitch,
      // The octave of a written note is that of its letter: C flat 4 is the B under middle C.
      octave: (tone.sounds - semitonesOfSpelled(tone.pitch)) / SEMITONES_PER_OCTAVE - 1,
    }));
}
