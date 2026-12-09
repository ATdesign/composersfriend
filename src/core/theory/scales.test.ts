import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  formatSpelledPitch,
  NOTE_LETTERS,
  pitchClassOfSpelled,
  semitonesOfSpelled,
} from '../pitch/pitch.ts';
import type { NoteLetter, SpelledPitch } from '../pitch/types.ts';
import { keyNamed, pitchNamed } from '../testing/names.ts';
import { CIRCLE_OF_FIFTHS, keyScale } from './keys.ts';
import { findScaleType, type Scale, scaleOf, scalePitchClasses, scaleTypes } from './scales.ts';

function names(scale: Scale | null): string {
  return (scale?.notes ?? []).map(formatSpelledPitch).join(' ');
}

/** The scale of a type that is known to exist; fails the test when it does not. */
function scaleNamed(tonic: string, typeName: string): Scale {
  const scale = scaleOf(pitchNamed(tonic), typeName);
  if (scale === null) {
    throw new Error(`There is no scale type "${typeName}"`);
  }
  return scale;
}

/** The tonics of the keys with up to seven sharps or flats: every note a piece is likely to start on. */
const TONICS = [
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
  'F',
  'Bb',
  'Eb',
  'Ab',
  'Db',
  'Gb',
  'Cb',
  'G#',
  'D#',
  'A#',
];

const anyTonic = fc.constantFrom(...TONICS).map(pitchNamed);
const anyTypeName = fc.constantFrom(...scaleTypes().map((type) => type.name));

/** The letter a number of letters above another, going round after B. */
function letterAbove(letter: NoteLetter, steps: number): NoteLetter | undefined {
  return NOTE_LETTERS[(NOTE_LETTERS.indexOf(letter) + steps) % NOTE_LETTERS.length];
}

describe('scaleTypes', () => {
  it('lists the scale types, the common ones first', () => {
    const types = scaleTypes();
    expect(types.length).toBeGreaterThan(80);
    expect(types.slice(0, 3).map((type) => type.name)).toEqual([
      'major pentatonic',
      'major',
      'minor',
    ]);
  });

  it('holds the four scales of the legacy apps with the same steps', () => {
    // The legacy scale_defs give the steps between neighbours; these are the sums from the tonic.
    expect(findScaleType('major')?.semitones).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(findScaleType('minor')?.semitones).toEqual([0, 2, 3, 5, 7, 8, 10]);
    expect(findScaleType('major pentatonic')?.semitones).toEqual([0, 2, 4, 7, 9]);
    expect(findScaleType('minor pentatonic')?.semitones).toEqual([0, 3, 5, 7, 10]);
  });

  it('says which degrees a scale with fewer notes leaves out', () => {
    // The legacy calls these the missing degrees: 4 and 7, and 2 and 6.
    expect(findScaleType('major pentatonic')?.degrees).toEqual([1, 2, 3, 5, 6]);
    expect(findScaleType('minor pentatonic')?.degrees).toEqual([1, 3, 4, 5, 7]);
    expect(findScaleType('major')?.degrees).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('is the same list every time, and cannot be changed by a caller', () => {
    expect(scaleTypes()).toBe(scaleTypes());
    expect(Object.isFrozen(scaleTypes())).toBe(true);
    expect(
      scaleTypes().every((type) => Object.isFrozen(type) && Object.isFrozen(type.semitones)),
    ).toBe(true);
  });

  it('gives every type as many degrees as tones, starting on the tonic', () => {
    for (const type of scaleTypes()) {
      expect(type.degrees).toHaveLength(type.semitones.length);
      expect(type.semitones.at(0)).toBe(0);
      expect(type.degrees.at(0)).toBe(1);
    }
  });
});

describe('findScaleType', () => {
  it('finds a type by its name', () => {
    expect(findScaleType('dorian')?.name).toBe('dorian');
    expect(findScaleType('harmonic minor')?.semitones).toEqual([0, 2, 3, 5, 7, 8, 11]);
  });

  it('finds a type by another of its names', () => {
    expect(findScaleType('ionian')?.name).toBe('major');
    expect(findScaleType('aeolian')?.name).toBe('minor');
  });

  it('ignores case and extra blanks', () => {
    expect(findScaleType('  Major ')?.name).toBe('major');
    expect(findScaleType('MINOR   Pentatonic')?.name).toBe('minor pentatonic');
  });

  it('finds every type by its own name and by each alias', () => {
    for (const type of scaleTypes()) {
      for (const name of [type.name, ...type.aliases]) {
        expect(findScaleType(name)).toBe(type);
      }
    }
  });

  it.each(['', 'nonsense', 'major minor', 'none'])('gives null for %j', (name) => {
    expect(findScaleType(name)).toBeNull();
  });
});

describe('scaleOf', () => {
  it.each([
    ['C', 'major', 'C D E F G A B'],
    ['F#', 'major', 'F# G# A# B C# D# E#'],
    ['Eb', 'minor', 'Eb F Gb Ab Bb Cb Db'],
    ['A', 'major pentatonic', 'A B C# E F#'],
    ['F#', 'major pentatonic', 'F# G# A# C# D#'],
    ['Eb', 'minor pentatonic', 'Eb Gb Ab Bb Db'],
    ['D', 'dorian', 'D E F G A B C'],
    ['E', 'phrygian', 'E F G A B C D'],
    ['F', 'lydian', 'F G A B C D E'],
    ['G', 'mixolydian', 'G A B C D E F'],
    ['B', 'locrian', 'B C D E F G A'],
    ['A', 'harmonic minor', 'A B C D E F G#'],
    ['A', 'melodic minor', 'A B C D E F# G#'],
    ['C', 'whole tone', 'C D E F# G# A#'],
    ['A', 'minor blues', 'A C D Eb E G'],
  ])('writes %s %s as %s', (tonic, typeName, expected) => {
    expect(names(scaleOf(pitchNamed(tonic), typeName))).toBe(expected);
  });

  it('keeps the tonic and the type it was built from', () => {
    const scale = scaleNamed('Bb', 'Mixolydian');
    expect(scale.tonic).toEqual(pitchNamed('Bb'));
    expect(scale.type).toBe(findScaleType('mixolydian'));
  });

  it('gives null for a type that does not exist', () => {
    expect(scaleOf(pitchNamed('C'), 'nonsense')).toBeNull();
    expect(scaleOf(pitchNamed('C'), '')).toBeNull();
  });

  it('agrees with the scale of the key for major and minor', () => {
    for (const { major, minor } of CIRCLE_OF_FIFTHS) {
      expect(scaleOf(major.tonic, 'major')?.notes).toEqual(keyScale(major));
      expect(scaleOf(minor.tonic, 'minor')?.notes).toEqual(keyScale(minor));
    }
  });

  it('writes a pentatonic scale with notes of its key only: nothing is respelled when notes are left out', () => {
    for (const { major, minor } of CIRCLE_OF_FIFTHS) {
      const inMajor = keyScale(major).map(formatSpelledPitch);
      const inMinor = keyScale(minor).map(formatSpelledPitch);
      expect(inMajor).toEqual(
        expect.arrayContaining(names(scaleOf(major.tonic, 'major pentatonic')).split(' ')),
      );
      expect(inMinor).toEqual(
        expect.arrayContaining(names(scaleOf(minor.tonic, 'minor pentatonic')).split(' ')),
      );
    }
  });

  it('sounds each tone the given number of semitones above the tonic', () => {
    fc.assert(
      fc.property(anyTonic, anyTypeName, (tonic, typeName) => {
        const scale = scaleNamed(formatSpelledPitch(tonic), typeName);
        const expected = scale.type.semitones.map(
          (semitones) => (pitchClassOfSpelled(tonic) + semitones) % 12,
        );
        expect(scalePitchClasses(scale)).toEqual(expected);
      }),
    );
  });

  it('writes each tone on the letter of its degree, so no letter stands for two tones of one degree', () => {
    fc.assert(
      fc.property(anyTonic, anyTypeName, (tonic, typeName) => {
        const scale = scaleNamed(formatSpelledPitch(tonic), typeName);
        const letters = scale.notes.map((note) => note.letter);
        expect(letters).toEqual(
          scale.type.degrees.map((degree) => letterAbove(tonic.letter, degree - 1)),
        );
      }),
    );
  });

  it('climbs: every note lies above the one before it, within one octave of the tonic', () => {
    fc.assert(
      fc.property(anyTonic, anyTypeName, (tonic, typeName) => {
        const scale = scaleNamed(formatSpelledPitch(tonic), typeName);
        const heights = scale.notes.map((note: SpelledPitch, index) => {
          const wraps =
            NOTE_LETTERS.indexOf(note.letter) < NOTE_LETTERS.indexOf(tonic.letter) ? 12 : 0;
          return (
            semitonesOfSpelled(note) +
            wraps -
            semitonesOfSpelled(tonic) -
            (scale.type.semitones[index] ?? 0)
          );
        });
        expect(heights.every((height) => height === 0)).toBe(true);
      }),
    );
  });
});

describe('scalePitchClasses', () => {
  it('gives the pitch classes in the order of the notes', () => {
    expect(scalePitchClasses(scaleNamed('C', 'major'))).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(scalePitchClasses(scaleNamed('A', 'minor pentatonic'))).toEqual([9, 0, 2, 4, 7]);
  });

  it('gives the same pitch classes for two spellings of one scale', () => {
    const sharp = scalePitchClasses(scaleNamed('F#', 'major'));
    const flat = scalePitchClasses(scaleNamed('Gb', 'major'));
    expect(sharp).toEqual(flat);
    expect(names(scaleNamed('Gb', 'major'))).toBe('Gb Ab Bb Cb Db Eb F');
  });

  it('matches the notes of the key it belongs to', () => {
    expect(scalePitchClasses(scaleNamed('D', 'minor'))).toEqual(
      keyScale(keyNamed('D minor')).map(pitchClassOfSpelled),
    );
  });
});
