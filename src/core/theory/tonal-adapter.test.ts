import { describe, expect, it } from 'vitest';
import { formatSpelledPitch } from '../pitch/pitch.ts';
import { pitchNamed } from '../testing/names.ts';
import {
  type DiatonicInterval,
  pitchAbove,
  readTonalPitch,
  scaleNotes,
  scaleTypeCatalogue,
} from './tonal-adapter.ts';

describe('readTonalPitch', () => {
  it('reads a note name as tonal writes it', () => {
    expect(readTonalPitch('E#')).toEqual({ letter: 'E', alteration: 1 });
    expect(readTonalPitch('Bbb')).toEqual({ letter: 'B', alteration: -2 });
  });

  it('throws when the text is no note name, so that a wrong answer cannot pass as music', () => {
    expect(() => readTonalPitch('')).toThrow('tonal wrote "" where a note name was expected');
    expect(() => readTonalPitch('C4')).toThrow(Error);
  });
});

describe('pitchAbove', () => {
  it.each<[string, DiatonicInterval, string]>([
    ['C', '1P', 'C'],
    ['C', '5P', 'G'],
    ['F#', '7M', 'E#'],
    ['Eb', '6m', 'Cb'],
    ['B', '2M', 'C#'],
    ['Bb', '4P', 'Eb'],
    ['D', '3m', 'F'],
    ['D', '3M', 'F#'],
    ['A', '6M', 'F#'],
    ['G', '7m', 'F'],
  ])('writes the note a %s and %s apart as %s', (pitch, interval, expected) => {
    expect(formatSpelledPitch(pitchAbove(pitchNamed(pitch), interval))).toBe(expected);
  });

  it('writes a double accidental where the letter asks for one', () => {
    expect(formatSpelledPitch(pitchAbove(pitchNamed('G#'), '7M'))).toBe('F##');
    expect(formatSpelledPitch(pitchAbove(pitchNamed('Fb'), '4P'))).toBe('Bbb');
  });
});

describe('scaleTypeCatalogue', () => {
  const catalogue = scaleTypeCatalogue();

  it('lists many scale types, among them the ones the apps offer', () => {
    const names = catalogue.map((type) => type.name);
    expect(names.length).toBeGreaterThan(80);
    expect(names).toEqual(
      expect.arrayContaining(['major', 'minor', 'major pentatonic', 'minor pentatonic', 'dorian']),
    );
  });

  it('gives every tone its degree and its semitones above the tonic', () => {
    const major = catalogue.find((type) => type.name === 'major');
    expect(major?.tones).toEqual([
      { degree: 1, semitones: 0 },
      { degree: 2, semitones: 2 },
      { degree: 3, semitones: 4 },
      { degree: 4, semitones: 5 },
      { degree: 5, semitones: 7 },
      { degree: 6, semitones: 9 },
      { degree: 7, semitones: 11 },
    ]);
  });

  it('carries the other names of a type', () => {
    expect(catalogue.find((type) => type.name === 'minor')?.aliases).toContain('aeolian');
  });

  it('starts every type on the tonic and climbs within one octave', () => {
    for (const type of catalogue) {
      const semitones = type.tones.map((tone) => tone.semitones);
      expect(type.tones.at(0)).toEqual({ degree: 1, semitones: 0 });
      expect(semitones).toEqual([...semitones].sort((a, b) => a - b));
      expect(new Set(semitones).size).toBe(semitones.length);
      expect(Math.max(...semitones)).toBeLessThan(12);
      expect(type.tones.every((tone) => Number.isInteger(tone.degree) && tone.degree <= 7)).toBe(
        true,
      );
    }
  });

  it('has no name or alias twice, so a name finds one type', () => {
    const names = catalogue
      .flatMap((type) => [type.name, ...type.aliases])
      .map((name) => name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('scaleNotes', () => {
  it('gives the notes of a scale on the letters of its degrees', () => {
    const notes = scaleNotes(pitchNamed('F#'), 'major').map(formatSpelledPitch);
    expect(notes.join(' ')).toBe('F# G# A# B C# D# E#');
  });

  it('is empty for a type tonal does not know', () => {
    expect(scaleNotes(pitchNamed('C'), 'nonsense')).toEqual([]);
    expect(scaleNotes(pitchNamed('C'), 'Major')).toEqual([]);
  });
});
