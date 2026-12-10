/**
 * What the notes on an instrument look like.
 *
 * Three things decide it, and nothing else: which notes are highlighted (a
 * scale or a chord), which single notes the user has picked, and how notes
 * are written. An instrument model turns these into one marker per note; a
 * view draws the markers and keeps no state of its own about them.
 */

import { type ChordQualityId, chordPitchClasses } from '../pitch/chords.ts';
import { pitchClassOf } from '../pitch/pitch.ts';
import type { MidiNote, PitchClass, SpelledPitch } from '../pitch/types.ts';
import { type Scale, scalePitchClasses } from '../theory/scales.ts';
import { type PitchSpelling, spellPitchClassIn } from '../theory/spelling.ts';

/** Notes that are shown as belonging together: a scale or a chord, in every octave. */
export interface Highlight {
  /** The pitch classes to mark, without repeats. */
  readonly pitchClasses: readonly PitchClass[];
  /** The one of them that is the root or the tonic, and is marked apart. */
  readonly root: PitchClass | null;
}

/** Everything that decides how the notes on an instrument look. */
export interface NoteDisplay {
  readonly highlight: Highlight | null;
  /** The single notes the user picked, on any instrument. */
  readonly picks: ReadonlySet<MidiNote>;
  /** How each pitch class is written. */
  readonly spelling: PitchSpelling;
}

/** How one note of an instrument is to be drawn. */
export interface NoteMarker {
  readonly pitch: MidiNote;
  /** The name to write on it. */
  readonly name: SpelledPitch;
  /** "root" or "tone" when the note is highlighted, null when it is not. */
  readonly highlight: 'root' | 'tone' | null;
  readonly picked: boolean;
}

/**
 * A highlight of the given pitch classes, the first of them the root. Repeats
 * are dropped. Null when there are none: nothing to show is no highlight.
 */
export function highlightOf(rootFirst: readonly PitchClass[]): Highlight | null {
  const pitchClasses = [...new Set(rootFirst)];
  const root = pitchClasses.at(0);
  return root === undefined ? null : { pitchClasses, root };
}

/** The highlight of a scale: its notes, the tonic as the root. */
export function highlightOfScale(scale: Scale): Highlight | null {
  return highlightOf(scalePitchClasses(scale));
}

/** The highlight of a chord: its tones in every octave. */
export function highlightOfChord(root: PitchClass, quality: ChordQualityId): Highlight | null {
  return highlightOf(chordPitchClasses(root, quality));
}

/**
 * The highlight of notes that sound, lowest first as a step kind gives them:
 * their pitch classes, the lowest note as the root. Null for no notes, which
 * is what a rest sounds.
 */
export function highlightOfPitches(pitches: readonly MidiNote[]): Highlight | null {
  return highlightOf(pitches.map(pitchClassOf));
}

/** True when two highlights mark the same pitch classes in the same order, with the same root. */
export function sameHighlight(a: Highlight | null, b: Highlight | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return (
    a.root === b.root &&
    a.pitchClasses.length === b.pitchClasses.length &&
    a.pitchClasses.every((pitchClass, index) => pitchClass === b.pitchClasses[index])
  );
}

function highlightRoleOf(
  pitchClass: PitchClass,
  highlight: Highlight | null,
): NoteMarker['highlight'] {
  if (highlight === null || !highlight.pitchClasses.includes(pitchClass)) {
    return null;
  }
  return pitchClass === highlight.root ? 'root' : 'tone';
}

/**
 * How one note is to be drawn.
 * @throws RangeError when the pitch is not a whole number.
 */
export function noteMarker(pitch: MidiNote, display: NoteDisplay): NoteMarker {
  const pitchClass = pitchClassOf(pitch);
  return {
    pitch,
    name: spellPitchClassIn(display.spelling, pitchClass),
    highlight: highlightRoleOf(pitchClass, display.highlight),
    picked: display.picks.has(pitch),
  };
}
