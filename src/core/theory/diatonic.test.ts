import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CHORD_QUALITIES, chordPitchClasses } from '../pitch/chords.ts';
import { formatSpelledPitch, pitchClassOfSpelled } from '../pitch/pitch.ts';
import { keyNamed } from '../testing/names.ts';
import { type DiatonicChord, type DiatonicChordSize, diatonicChords } from './diatonic.ts';
import { CIRCLE_OF_FIFTHS, type Key, keyScale, keySignature } from './keys.ts';
import { formatChordName } from './spelling.ts';

function chordNames(chords: readonly DiatonicChord[]): string[] {
  return chords.map((chord) => formatChordName(chord.root, chord.quality));
}

const KEYS: readonly Key[] = [
  ...CIRCLE_OF_FIFTHS.flatMap(({ major, minor }) => [major, minor]),
  keyNamed('C# major'),
  keyNamed('Cb major'),
  keyNamed('Gb major'),
  keyNamed('D# minor'),
];

const anyKey = fc.constantFrom(...KEYS);
const anySize = fc.constantFrom<DiatonicChordSize>('triad', 'seventh');

describe('diatonicChords', () => {
  it('gives the triads of a major key with their numerals', () => {
    const chords = diatonicChords(keyNamed('C major'));

    expect(chordNames(chords)).toEqual([
      'C maj',
      'D min',
      'E min',
      'F maj',
      'G maj',
      'A min',
      'B dim',
    ]);
    expect(chords.map((chord) => chord.numeral)).toEqual([
      'I',
      'ii',
      'iii',
      'IV',
      'V',
      'vi',
      'vii°',
    ]);
    expect(chords.map((chord) => chord.degree)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('gives the triads of a minor key from its natural scale, as the legacy chart does', () => {
    const chords = diatonicChords(keyNamed('A minor'));

    expect(chordNames(chords)).toEqual([
      'A min',
      'B dim',
      'C maj',
      'D min',
      'E min',
      'F maj',
      'G maj',
    ]);
    expect(chords.map((chord) => chord.numeral)).toEqual([
      'i',
      'ii°',
      'III',
      'iv',
      'v',
      'VI',
      'VII',
    ]);
  });

  it('spells the chords of a flat key with flats, where the old chart wrote sharps', () => {
    expect(chordNames(diatonicChords(keyNamed('F major')))).toContain('Bb maj');
    expect(chordNames(diatonicChords(keyNamed('Bb major')))).toEqual([
      'Bb maj',
      'C min',
      'D min',
      'Eb maj',
      'F maj',
      'G min',
      'A dim',
    ]);
    expect(chordNames(diatonicChords(keyNamed('C minor')))).toEqual([
      'C min',
      'D dim',
      'Eb maj',
      'F min',
      'G min',
      'Ab maj',
      'Bb maj',
    ]);
  });

  it('gives the seventh chords when asked', () => {
    const major = diatonicChords(keyNamed('C major'), 'seventh');
    const minor = diatonicChords(keyNamed('A minor'), 'seventh');

    expect(chordNames(major)).toEqual([
      'C maj7',
      'D min7',
      'E min7',
      'F maj7',
      'G dom7',
      'A min7',
      'B min7b5',
    ]);
    expect(major.map((chord) => chord.numeral)).toEqual([
      'Imaj7',
      'ii7',
      'iii7',
      'IVmaj7',
      'V7',
      'vi7',
      'viiø7',
    ]);
    expect(chordNames(minor)).toEqual([
      'A min7',
      'B min7b5',
      'C maj7',
      'D min7',
      'E min7',
      'F maj7',
      'G dom7',
    ]);
    expect(minor.map((chord) => chord.numeral)).toEqual([
      'i7',
      'iiø7',
      'IIImaj7',
      'iv7',
      'v7',
      'VImaj7',
      'VII7',
    ]);
  });

  it('roots the chords on the notes of the key, written as the key writes them', () => {
    fc.assert(
      fc.property(anyKey, anySize, (key, size) => {
        expect(diatonicChords(key, size).map((chord) => chord.root)).toEqual(keyScale(key));
      }),
    );
  });

  it('builds every chord from notes of the key alone', () => {
    fc.assert(
      fc.property(anyKey, anySize, (key, size) => {
        const inKey = new Set(keyScale(key).map(pitchClassOfSpelled));
        for (const chord of diatonicChords(key, size)) {
          const tones = chordPitchClasses(pitchClassOfSpelled(chord.root), chord.quality);
          expect(tones.every((tone) => inKey.has(tone))).toBe(true);
        }
      }),
    );
  });

  it('stacks thirds: three notes to a triad, four to a seventh chord, a third or so apart', () => {
    fc.assert(
      fc.property(anyKey, anySize, (key, size) => {
        for (const chord of diatonicChords(key, size)) {
          const above = CHORD_QUALITIES[chord.quality];
          const steps = above.map((semitones, index) => semitones - (above[index - 1] ?? 0));
          expect(above).toHaveLength(size === 'triad' ? 2 : 3);
          expect(steps.every((step) => step === 3 || step === 4)).toBe(true);
        }
      }),
    );
  });

  it('never writes a sharp root in a flat key, or a flat root in a sharp key', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        const side = Math.sign(keySignature(key).alteration);
        const roots = diatonicChords(key).map((chord) => chord.root.alteration);
        expect(roots.every((alteration) => alteration === 0 || alteration === side)).toBe(true);
      }),
    );
  });

  it('writes numerals in capitals for major chords and small letters for the others', () => {
    fc.assert(
      fc.property(anyKey, (key) => {
        for (const chord of diatonicChords(key)) {
          const letters = chord.numeral.replace('°', '');
          const isCapital = letters === letters.toUpperCase();
          expect(isCapital).toBe(chord.quality === 'maj');
          expect(chord.numeral.endsWith('°')).toBe(chord.quality === 'dim');
        }
      }),
    );
  });

  it('names the roots without the key when only the names are wanted', () => {
    const roots = diatonicChords(keyNamed('Eb minor')).map((chord) =>
      formatSpelledPitch(chord.root),
    );
    expect(roots.join(' ')).toBe('Eb F Gb Ab Bb Cb Db');
  });
});
