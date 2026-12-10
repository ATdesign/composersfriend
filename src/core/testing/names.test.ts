import { describe, expect, it } from 'vitest';
import { keyNamed, pitchNamed } from './names.ts';

describe('pitchNamed', () => {
  it('gives the pitch a name stands for', () => {
    expect(pitchNamed('F#')).toEqual({ letter: 'F', alteration: 1 });
    expect(pitchNamed('cb')).toEqual({ letter: 'C', alteration: -1 });
  });

  it('throws for text that is not a note name, so a misspelt test fails at once', () => {
    expect(() => pitchNamed('X')).toThrow('"X" is not a note name');
  });
});

describe('keyNamed', () => {
  it('gives the key a text stands for', () => {
    expect(keyNamed('Eb minor')).toEqual({ tonic: { letter: 'E', alteration: -1 }, mode: 'minor' });
  });

  it('throws for text that is not a key', () => {
    expect(() => keyNamed('G# major')).toThrow('"G# major" is not a key');
    expect(() => keyNamed('Eb')).toThrow('"Eb" is not a key');
  });
});
