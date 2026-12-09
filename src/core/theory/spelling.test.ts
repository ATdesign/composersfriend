import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  formatSpelledNote,
  formatSpelledPitch,
  midiNoteOfSpelled,
  pitchClassOfSpelled,
} from '../pitch/pitch.ts';
import { keyNamed, pitchNamed } from '../testing/names.ts';
import { CIRCLE_OF_FIFTHS, type Key, keyScale, keySignature } from './keys.ts';
import {
  formatChordName,
  keySpelling,
  type PitchSpelling,
  spellNoteIn,
  spellPitchClassIn,
  styleSpelling,
} from './spelling.ts';

function names(spelling: PitchSpelling): string {
  return spelling.map(formatSpelledPitch).join(' ');
}

const SOME_KEYS: readonly Key[] = [
  ...CIRCLE_OF_FIFTHS.flatMap(({ major, minor }) => [major, minor]),
  keyNamed('C# major'),
  keyNamed('Cb major'),
  keyNamed('Gb major'),
  keyNamed('D# minor'),
  keyNamed('A# minor'),
  keyNamed('Ab minor'),
];

const anyKey = fc.constantFrom(...SOME_KEYS);
const anySpelling = fc.oneof(
  anyKey.map(keySpelling),
  fc.constantFrom(styleSpelling('sharps'), styleSpelling('flats')),
);
const anyMidiNote = fc.integer({ min: 0, max: 127 });

describe('styleSpelling', () => {
  it('writes every black key as a sharp, or every one as a flat', () => {
    expect(names(styleSpelling('sharps'))).toBe('C C# D D# E F F# G G# A A# B');
    expect(names(styleSpelling('flats'))).toBe('C Db D Eb E F Gb G Ab A Bb B');
  });
});

describe('keySpelling', () => {
  it.each([
    ['C major', 'C C# D D# E F F# G G# A A# B'],
    ['G major', 'C C# D D# E F F# G G# A A# B'],
    ['F major', 'C Db D Eb E F Gb G Ab A Bb B'],
    ['Bb major', 'C Db D Eb E F Gb G Ab A Bb B'],
    ['F# major', 'C C# D D# E E# F# G G# A A# B'],
    ['C# major', 'B# C# D D# E E# F# G G# A A# B'],
    ['Cb major', 'C Db D Eb Fb F Gb G Ab A Bb Cb'],
    ['Eb minor', 'C Db D Eb E F Gb G Ab A Bb Cb'],
  ])('of %s is %s', (key, expected) => {
    expect(names(keySpelling(keyNamed(key)))).toBe(expected);
  });

  it('writes the raised sixth and seventh of a minor key on the letters of its scale', () => {
    // In D minor the leading note is C sharp and the raised sixth is B, though the key has a flat.
    expect(names(keySpelling(keyNamed('D minor')))).toBe('C C# D Eb E F Gb G Ab A Bb B');
    // In G minor: E natural and F sharp.
    expect(names(keySpelling(keyNamed('G minor')))).toBe('C Db D Eb E F F# G Ab A Bb B');
    // In A minor: F sharp and G sharp, as the sharps of a key without accidentals would be anyway.
    expect(names(keySpelling(keyNamed('A minor')))).toBe('C C# D D# E F F# G G# A A# B');
  });

  it('has one name for each of the twelve pitch classes, at its own place', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        const spelling = keySpelling(key);
        expect(spelling.map(pitchClassOfSpelled)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      }),
    );
  });

  it('writes the notes of the key as its scale writes them', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        const spelling = keySpelling(key);
        for (const pitch of keyScale(key)) {
          expect(spellPitchClassIn(spelling, pitchClassOfSpelled(pitch))).toEqual(pitch);
        }
      }),
    );
  });

  it('never mixes sharps and flats in a major key, and uses the side of its signature', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        fc.pre(key.mode === 'major');
        const alterations = keySpelling(key).map((pitch) => pitch.alteration);
        const side = keySignature(key).alteration < 0 ? -1 : 1;
        expect(alterations.every((alteration) => alteration === 0 || alteration === side)).toBe(
          true,
        );
      }),
    );
  });
});

describe('spellPitchClassIn', () => {
  it('looks a pitch class up in a spelling', () => {
    expect(spellPitchClassIn(keySpelling(keyNamed('F major')), 10)).toEqual(pitchNamed('Bb'));
    expect(spellPitchClassIn(keySpelling(keyNamed('B major')), 10)).toEqual(pitchNamed('A#'));
  });

  it.each([-1, 12, 1.5, Number.NaN])('throws a RangeError for %d', (value) => {
    expect(() => spellPitchClassIn(styleSpelling('sharps'), value)).toThrow(RangeError);
  });
});

describe('spellNoteIn', () => {
  it('writes a note with the octave of its letter', () => {
    expect(formatSpelledNote(spellNoteIn(keySpelling(keyNamed('Eb minor')), 59))).toBe('Cb4');
    expect(formatSpelledNote(spellNoteIn(keySpelling(keyNamed('C# major')), 60))).toBe('B#3');
    expect(formatSpelledNote(spellNoteIn(keySpelling(keyNamed('C major')), 60))).toBe('C4');
    expect(formatSpelledNote(spellNoteIn(keySpelling(keyNamed('F major')), 58))).toBe('Bb3');
    expect(formatSpelledNote(spellNoteIn(styleSpelling('sharps'), 0))).toBe('C-1');
  });

  it('always writes the note it was given', () => {
    fc.assert(
      fc.property(anySpelling, anyMidiNote, (spelling, note) => {
        const spelled = spellNoteIn(spelling, note);
        expect(Number.isInteger(spelled.octave)).toBe(true);
        expect(midiNoteOfSpelled(spelled)).toBe(note);
      }),
    );
  });

  it('throws a RangeError for a note that is not a whole number', () => {
    expect(() => spellNoteIn(styleSpelling('sharps'), 60.5)).toThrow(RangeError);
  });
});

describe('formatChordName', () => {
  it('writes the root as given and the quality after a blank, as the chord text format reads it', () => {
    expect(formatChordName(pitchNamed('Bb'), 'maj')).toBe('Bb maj');
    expect(formatChordName(pitchNamed('F#'), 'min7b5')).toBe('F# min7b5');
  });
});
