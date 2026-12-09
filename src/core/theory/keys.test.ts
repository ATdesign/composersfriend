import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatSpelledPitch, pitchClassOfSpelled } from '../pitch/pitch.ts';
import type { SpelledPitch } from '../pitch/types.ts';
import { keyNamed, pitchNamed } from '../testing/names.ts';
import { degreesOf, type KeyMode } from './key-degrees.ts';
import {
  CIRCLE_OF_FIFTHS,
  createKey,
  formatKey,
  type Key,
  keyOnPitchClass,
  keyScale,
  keySignature,
  parseKey,
  relativeKey,
  sameKey,
  transposeKey,
} from './keys.ts';

function names(pitches: readonly SpelledPitch[]): string {
  return pitches.map(formatSpelledPitch).join(' ');
}

/**
 * Every key with up to seven sharps or flats, written out by hand from the
 * rules of notation: the reference the library is held against.
 */
const KEYS: readonly (readonly [key: string, alteration: number, scale: string])[] = [
  ['C major', 0, 'C D E F G A B'],
  ['G major', 1, 'G A B C D E F#'],
  ['D major', 2, 'D E F# G A B C#'],
  ['A major', 3, 'A B C# D E F# G#'],
  ['E major', 4, 'E F# G# A B C# D#'],
  ['B major', 5, 'B C# D# E F# G# A#'],
  ['F# major', 6, 'F# G# A# B C# D# E#'],
  ['C# major', 7, 'C# D# E# F# G# A# B#'],
  ['F major', -1, 'F G A Bb C D E'],
  ['Bb major', -2, 'Bb C D Eb F G A'],
  ['Eb major', -3, 'Eb F G Ab Bb C D'],
  ['Ab major', -4, 'Ab Bb C Db Eb F G'],
  ['Db major', -5, 'Db Eb F Gb Ab Bb C'],
  ['Gb major', -6, 'Gb Ab Bb Cb Db Eb F'],
  ['Cb major', -7, 'Cb Db Eb Fb Gb Ab Bb'],
  ['A minor', 0, 'A B C D E F G'],
  ['E minor', 1, 'E F# G A B C D'],
  ['B minor', 2, 'B C# D E F# G A'],
  ['F# minor', 3, 'F# G# A B C# D E'],
  ['C# minor', 4, 'C# D# E F# G# A B'],
  ['G# minor', 5, 'G# A# B C# D# E F#'],
  ['D# minor', 6, 'D# E# F# G# A# B C#'],
  ['A# minor', 7, 'A# B# C# D# E# F# G#'],
  ['D minor', -1, 'D E F G A Bb C'],
  ['G minor', -2, 'G A Bb C D Eb F'],
  ['C minor', -3, 'C D Eb F G Ab Bb'],
  ['F minor', -4, 'F G Ab Bb C Db Eb'],
  ['Bb minor', -5, 'Bb C Db Eb F Gb Ab'],
  ['Eb minor', -6, 'Eb F Gb Ab Bb Cb Db'],
  ['Ab minor', -7, 'Ab Bb Cb Db Eb Fb Gb'],
];

const ALL_KEYS: readonly Key[] = KEYS.map(([text]) => keyNamed(text));
const CIRCLE_KEYS: readonly Key[] = CIRCLE_OF_FIFTHS.flatMap(({ major, minor }) => [major, minor]);

const anyKey = fc.constantFrom(...ALL_KEYS);
const anyMode = fc.constantFrom<KeyMode>('major', 'minor');
const anyPitchClass = fc.integer({ min: 0, max: 11 });

describe('degreesOf', () => {
  it.each<KeyMode>(['major', 'minor'])(
    'lists the seven degrees of a %s key from the tonic',
    (mode) => {
      const degrees = degreesOf(mode);
      expect(degrees.map((degree) => degree.degree)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(degrees.map((degree) => Number(degree.interval.charAt(0)))).toEqual([
        1, 2, 3, 4, 5, 6, 7,
      ]);
    },
  );

  it('differs between the modes in the third, the sixth and the seventh', () => {
    expect(
      degreesOf('major')
        .map((degree) => degree.interval)
        .join(' '),
    ).toBe('1P 2M 3M 4P 5P 6M 7M');
    expect(
      degreesOf('minor')
        .map((degree) => degree.interval)
        .join(' '),
    ).toBe('1P 2M 3m 4P 5P 6m 7m');
  });
});

describe('keyScale', () => {
  it.each(KEYS)('spells %s', (text, _alteration, scale) => {
    expect(names(keyScale(keyNamed(text)))).toBe(scale);
  });

  it('writes F sharp major with E sharp and E flat minor with C flat, where the old app repeated a letter', () => {
    expect(names(keyScale(keyNamed('F# major')))).toContain('E#');
    expect(names(keyScale(keyNamed('Eb minor')))).toContain('Cb');
  });

  it('uses each of the seven letters exactly once', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        const letters = keyScale(key).map((pitch) => pitch.letter);
        expect([...letters].sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
      }),
    );
  });

  it('starts on the tonic', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        expect(keyScale(key).at(0)).toEqual(key.tonic);
      }),
    );
  });
});

describe('keySignature', () => {
  it.each(KEYS)('of %s has %d accidentals', (text, alteration) => {
    expect(keySignature(keyNamed(text)).alteration).toBe(alteration);
  });

  it('lists sharps in the order F C G D A E B', () => {
    expect(keySignature(keyNamed('C major')).letters).toEqual([]);
    expect(keySignature(keyNamed('D major')).letters).toEqual(['F', 'C']);
    expect(keySignature(keyNamed('C# major')).letters).toEqual(['F', 'C', 'G', 'D', 'A', 'E', 'B']);
  });

  it('lists flats in the order B E A D G C F', () => {
    expect(keySignature(keyNamed('F major')).letters).toEqual(['B']);
    expect(keySignature(keyNamed('C minor')).letters).toEqual(['B', 'E', 'A']);
    expect(keySignature(keyNamed('Ab minor')).letters).toEqual(['B', 'E', 'A', 'D', 'G', 'C', 'F']);
  });

  it('names exactly the letters the scale alters', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        const altered = keyScale(key)
          .filter((pitch) => pitch.alteration !== 0)
          .map((pitch) => pitch.letter);
        expect([...keySignature(key).letters].sort()).toEqual([...altered].sort());
      }),
    );
  });
});

describe('createKey', () => {
  it('makes a key from a tonic and a mode', () => {
    expect(createKey(pitchNamed('Eb'), 'minor')).toEqual({
      tonic: pitchNamed('Eb'),
      mode: 'minor',
    });
  });

  it.each([
    ['G#', 'major'],
    ['D#', 'major'],
    ['Fb', 'major'],
    ['Db', 'minor'],
    ['E#', 'minor'],
    ['F##', 'major'],
  ] as const)('gives null for %s %s, which would need a double accidental', (tonic, mode) => {
    expect(createKey(pitchNamed(tonic), mode)).toBeNull();
  });
});

describe('parseKey and formatKey', () => {
  it('read a tonic and a mode', () => {
    expect(parseKey('Eb minor')).toEqual({ tonic: pitchNamed('Eb'), mode: 'minor' });
    expect(parseKey('F# major')).toEqual({ tonic: pitchNamed('F#'), mode: 'major' });
  });

  it('read either case, short mode words and extra blanks', () => {
    expect(parseKey('c# min')).toEqual(keyNamed('C# minor'));
    expect(parseKey('  Bb   MAJ ')).toEqual(keyNamed('Bb major'));
    expect(parseKey('b minor')).toEqual(keyNamed('B minor'));
    expect(parseKey('bb Major')).toEqual(keyNamed('Bb major'));
  });

  it.each(['', 'C', 'major', 'C dorian', 'X major', 'C major scale', 'G# major', 'none none'])(
    'give null for %j',
    (text) => {
      expect(parseKey(text)).toBeNull();
    },
  );

  it('write a key as it is read', () => {
    expect(formatKey(keyNamed('eb MIN'))).toBe('Eb minor');
    fc.assert(
      fc.property(anyKey, (key) => {
        expect(parseKey(formatKey(key))).toEqual(key);
      }),
    );
  });
});

describe('sameKey', () => {
  it('compares the mode and the way the tonic is written', () => {
    expect(sameKey(keyNamed('F# major'), keyNamed('f# maj'))).toBe(true);
    expect(sameKey(keyNamed('F# major'), keyNamed('Gb major'))).toBe(false);
    expect(sameKey(keyNamed('A major'), keyNamed('A minor'))).toBe(false);
  });
});

describe('relativeKey', () => {
  it.each([
    ['C major', 'A minor'],
    ['F# major', 'D# minor'],
    ['Gb major', 'Eb minor'],
    ['Bb major', 'G minor'],
    ['C# major', 'A# minor'],
    ['Cb major', 'Ab minor'],
  ])('pairs %s with %s, both ways', (major, minor) => {
    expect(formatKey(relativeKey(keyNamed(major)))).toBe(minor);
    expect(formatKey(relativeKey(keyNamed(minor)))).toBe(major);
  });

  it('has the same signature and the same notes', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        const relative = relativeKey(key);
        expect(relative.mode).not.toBe(key.mode);
        expect(keySignature(relative)).toEqual(keySignature(key));
        expect(names(keyScale(relative)).split(' ').sort()).toEqual(
          names(keyScale(key)).split(' ').sort(),
        );
        expect(relativeKey(relative)).toEqual(key);
      }),
    );
  });
});

describe('CIRCLE_OF_FIFTHS', () => {
  it('holds the 24 keys of the legacy circle, clockwise from C', () => {
    expect(CIRCLE_OF_FIFTHS.map(({ major }) => formatSpelledPitch(major.tonic)).join(' ')).toBe(
      'C G D A E B F# Db Ab Eb Bb F',
    );
    expect(CIRCLE_OF_FIFTHS.map(({ minor }) => formatSpelledPitch(minor.tonic)).join(' ')).toBe(
      'A E B F# C# G# Eb Bb F C G D',
    );
  });

  it('moves up a fifth with every step', () => {
    const tonics = CIRCLE_OF_FIFTHS.map(({ major }) => pitchClassOfSpelled(major.tonic));
    expect(tonics).toEqual(tonics.map((_, position) => (position * 7) % 12));
  });

  it('holds only keys that exist, one of each mode on every pitch class', () => {
    for (const mode of ['major', 'minor'] as const) {
      const keys = CIRCLE_KEYS.filter((key) => key.mode === mode);
      expect(keys.every((key) => createKey(key.tonic, key.mode) !== null)).toBe(true);
      expect(keys.map((key) => pitchClassOfSpelled(key.tonic)).sort((a, b) => a - b)).toEqual([
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
      ]);
    }
  });

  it('puts each minor key beside the major key it shares its notes with', () => {
    for (const { major, minor } of CIRCLE_OF_FIFTHS) {
      const majorNotes = keyScale(major).map(pitchClassOfSpelled);
      const minorNotes = keyScale(minor).map(pitchClassOfSpelled);
      expect([...minorNotes].sort((a, b) => a - b)).toEqual([...majorNotes].sort((a, b) => a - b));
    }
  });

  it('writes the bottom of the circle as F sharp major and E flat minor, as the legacy drawing does', () => {
    const bottom = CIRCLE_OF_FIFTHS.at(6);
    expect(bottom && formatKey(bottom.major)).toBe('F# major');
    expect(bottom && formatKey(bottom.minor)).toBe('Eb minor');
    // Everywhere else the minor key is the relative as it is written.
    const elsewhere = CIRCLE_OF_FIFTHS.filter((position) => position !== bottom);
    expect(elsewhere.every(({ major, minor }) => sameKey(relativeKey(major), minor))).toBe(true);
  });

  it('cannot be changed by a caller', () => {
    expect(Object.isFrozen(CIRCLE_OF_FIFTHS)).toBe(true);
    expect(CIRCLE_KEYS.every((key) => Object.isFrozen(key) && Object.isFrozen(key.tonic))).toBe(
      true,
    );
  });
});

describe('keyOnPitchClass', () => {
  it('gives the key as the circle writes it', () => {
    expect(formatKey(keyOnPitchClass(6, 'major'))).toBe('F# major');
    expect(formatKey(keyOnPitchClass(1, 'major'))).toBe('Db major');
    expect(formatKey(keyOnPitchClass(3, 'minor'))).toBe('Eb minor');
    expect(formatKey(keyOnPitchClass(8, 'minor'))).toBe('G# minor');
  });

  it('gives a key of that mode on that pitch class', () => {
    fc.assert(
      fc.property(anyPitchClass, anyMode, (pitchClass, mode) => {
        const key = keyOnPitchClass(pitchClass, mode);
        expect(key.mode).toBe(mode);
        expect(pitchClassOfSpelled(key.tonic)).toBe(pitchClass);
      }),
    );
  });

  it.each([-1, 12, 0.5, Number.NaN])('throws a RangeError for %d', (value) => {
    expect(() => keyOnPitchClass(value, 'major')).toThrow(RangeError);
  });
});

describe('transposeKey', () => {
  it('gives the written key of a transposing instrument', () => {
    // An alto saxophone reads a major sixth above what sounds.
    expect(formatKey(transposeKey(keyNamed('C major'), 9))).toBe('A major');
    expect(formatKey(transposeKey(keyNamed('E major'), 9))).toBe('Db major');
    expect(formatKey(transposeKey(keyNamed('G minor'), 9))).toBe('E minor');
  });

  it('never gives a key with more accidentals than the circle has', () => {
    // A major sixth above B major would be G sharp major, with eight sharps.
    expect(formatKey(transposeKey(keyNamed('B major'), 9))).toBe('Ab major');
  });

  it('goes down as well as up, and round the octave', () => {
    expect(formatKey(transposeKey(keyNamed('C major'), -3))).toBe('A major');
    expect(formatKey(transposeKey(keyNamed('C major'), 21))).toBe('A major');
  });

  it('brings a key written otherwise back to the circle, even for no semitones', () => {
    expect(formatKey(transposeKey(keyNamed('Gb major'), 0))).toBe('F# major');
  });

  it('keeps the mode and moves the tonic by that many semitones', () => {
    fc.assert(
      fc.property(anyKey, fc.integer({ min: -24, max: 24 }), (key, semitones) => {
        const moved = transposeKey(key, semitones);
        const expected = (((pitchClassOfSpelled(key.tonic) + semitones) % 12) + 12) % 12;
        expect(moved.mode).toBe(key.mode);
        expect(pitchClassOfSpelled(moved.tonic)).toBe(expected);
        expect(CIRCLE_KEYS).toContain(moved);
      }),
    );
  });

  it('there and back again is the same key of the circle', () => {
    fc.assert(
      fc.property(fc.constantFrom(...CIRCLE_KEYS), fc.integer({ min: -24, max: 24 }), (key, by) => {
        expect(transposeKey(transposeKey(key, by), -by)).toBe(key);
      }),
    );
  });

  it('throws a RangeError for a transposition that is not a whole number', () => {
    expect(() => transposeKey(keyNamed('C major'), 0.5)).toThrow(RangeError);
  });
});
