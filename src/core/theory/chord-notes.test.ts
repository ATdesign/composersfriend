import { describe, expect, it } from 'vitest';
import { CHORD_QUALITY_IDS, type ChordQualityId, chordPitches } from '../pitch/chords.ts';
import {
  formatSpelledNote,
  midiNoteOfSpelled,
  NOTE_LETTERS,
  parseSpelledPitch,
  pitchClassOfSpelled,
  spellPitchClass,
} from '../pitch/pitch.ts';
import type { SpelledPitch } from '../pitch/types.ts';
import { chordNotes } from './chord-notes.ts';

function rootNamed(name: string): SpelledPitch {
  const root = parseSpelledPitch(name);
  if (root === null) {
    throw new Error(`"${name}" is not a note name`);
  }
  return root;
}

/** A chord as its notes are written, in one line: "C#3 E#3 G#3". */
function written(root: string, quality: ChordQualityId, octave: number = 3): string {
  return chordNotes(rootNamed(root), quality, octave).map(formatSpelledNote).join(' ');
}

/** Every root a chord can stand on, written with a sharp and with a flat where it has both names. */
const ROOTS: readonly SpelledPitch[] = Array.from({ length: 12 }, (_, pitchClass) => [
  spellPitchClass(pitchClass, 'sharps'),
  spellPitchClass(pitchClass, 'flats'),
]).flat();

describe('chordNotes', () => {
  it('writes the notes that the chord sounds, one for one, for every quality on every root', () => {
    for (const quality of CHORD_QUALITY_IDS) {
      for (const root of ROOTS) {
        for (const octave of [1, 3, 5]) {
          const sounded = chordNotes(root, quality, octave).map(midiNoteOfSpelled);

          expect(sounded, `${root.letter}${root.alteration} ${quality} ${octave}`).toEqual(
            chordPitches(pitchClassOfSpelled(root), quality, octave),
          );
        }
      }
    }
  });

  it('keeps the root as it is given, in the octave it is given', () => {
    expect(written('C', 'maj').split(' ')[0]).toBe('C3');
    expect(written('Bb', 'min7', 2).split(' ')[0]).toBe('Bb2');
    expect(written('F#', 'dim', 4).split(' ')[0]).toBe('F#4');
  });

  it('writes a triad as thirds stacked on its root, whatever the root', () => {
    expect(written('C', 'maj')).toBe('C3 E3 G3');
    expect(written('C#', 'maj')).toBe('C#3 E#3 G#3');
    expect(written('Db', 'maj')).toBe('Db3 F3 Ab3');
    expect(written('F#', 'min')).toBe('F#3 A3 C#4');
    expect(written('Eb', 'min')).toBe('Eb3 Gb3 Bb3');
    expect(written('B', 'maj')).toBe('B3 D#4 F#4');
  });

  it('writes every tone on a letter of its own: no letter comes twice in a chord of up to seven tones', () => {
    for (const quality of CHORD_QUALITY_IDS) {
      for (const root of ROOTS) {
        const letters = chordNotes(root, quality, 3).map((note) => note.letter);

        expect(new Set(letters).size, `${root.letter} ${quality}`).toBe(letters.length);
      }
    }
  });

  it('counts each tone up from the root by letters: a third is two letters on, a fifth four', () => {
    const lettersAbove = (root: string, quality: ChordQualityId): number[] => {
      const [first, ...others] = chordNotes(rootNamed(root), quality, 3);
      const place = (note: { letter: string; octave: number }): number =>
        note.octave * 7 + NOTE_LETTERS.indexOf(note.letter as (typeof NOTE_LETTERS)[number]);
      return others.map((note) => place(note) - place(first ?? note));
    };

    expect(lettersAbove('A', 'maj7')).toEqual([2, 4, 6]);
    expect(lettersAbove('E', 'sus4')).toEqual([3, 4]);
    expect(lettersAbove('D', 'sus2')).toEqual([1, 4]);
    expect(lettersAbove('G', 'maj6')).toEqual([2, 4, 5]);
    // The ninth, eleventh and thirteenth lie beyond the octave.
    expect(lettersAbove('C', 'dom13')).toEqual([2, 4, 6, 8, 10, 12]);
    expect(lettersAbove('F', 'add9')).toEqual([2, 4, 8]);
  });

  it('writes the sharps and flats the intervals ask for, also the unusual ones', () => {
    // An augmented fifth is a raised fifth, not a sixth.
    expect(written('C', 'aug')).toBe('C3 E3 G#3');
    expect(written('Eb', 'dom7aug5')).toBe('Eb3 G3 B3 Db4');
    // A diminished fifth is a lowered fifth, not a fourth.
    expect(written('B', 'dim')).toBe('B3 D4 F4');
    expect(written('F', 'min7b5')).toBe('F3 Ab3 Cb4 Eb4');
    // The seventh of a diminished seventh chord is a seventh lowered twice.
    expect(written('C', 'dim7')).toBe('C3 Eb3 Gb3 Bbb3');
    expect(written('C#', 'dim7')).toBe('C#3 E3 G3 Bb3');
    // A root with a sharp can ask for a double sharp.
    expect(written('G#', 'maj7')).toBe('G#3 B#3 D#4 F##4');
    expect(written('D#', 'maj')).toBe('D#3 F##3 A#3');
  });

  it('gives a note the octave of its letter, which is not always the octave it sounds in', () => {
    // C flat 4 is the B under middle C; B sharp 3 is middle C.
    expect(written('Ab', 'min')).toBe('Ab3 Cb4 Eb4');
    expect(written('B#', 'maj')).toBe('B#2 D##3 F##3');
    expect(chordNotes(rootNamed('B#'), 'maj', 3).map(midiNoteOfSpelled)).toEqual([48, 52, 55]);
  });

  it('writes the long chords out to their last tone', () => {
    expect(written('C', 'dom13')).toBe('C3 E3 G3 Bb3 D4 F4 A4');
    expect(written('A', 'min11', 2)).toBe('A2 C3 E3 G3 B3 D4');
    expect(written('F', 'maj6add9')).toBe('F3 A3 C4 D4 G4');
    expect(written('G', 'dom9sus4')).toBe('G3 C4 D4 F4 A4');
  });

  it('leaves out a note that lies beyond the notes there are, as the sounding chord does', () => {
    // No octave of the app goes that high: the ninth above C9 is no MIDI note.
    expect(written('C', 'add9', 9)).toBe('C9 E9 G9');
    expect(chordPitches(0, 'add9', 9)).toHaveLength(3);
  });
});
