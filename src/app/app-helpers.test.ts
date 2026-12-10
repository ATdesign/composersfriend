import { describe, expect, it } from 'vitest';
import { keySpelling, parseKey, styleSpelling, TUNING_PRESETS } from '../core/index.ts';
import {
  chordLabeller,
  commentForKey,
  keyInComments,
  presetFor,
  rangeOfChords,
  tuningOptions,
} from './app-helpers.ts';

describe('tuningOptions', () => {
  it('offers the guitar tunings of the library, named by their number of strings', () => {
    const options = tuningOptions('guitar');

    expect(options).toHaveLength(16);
    expect(options[0]).toEqual({ value: 'E2A2D3G3B3E4', label: '6 String: Standard' });
    expect(options[6]).toEqual({ value: 'B1E2A2D3G3B3E4', label: '7 String: Standard' });
  });

  it('offers the bass tunings as the first version named them', () => {
    expect(tuningOptions('bass').map((option) => option.label)).toEqual([
      '4 String: Standard',
      '5 String: Standard (low B)',
      '5 String: Standard (high C)',
    ]);
  });

  it('offers every tuning of the table in one menu or the other', () => {
    expect(tuningOptions('guitar').length + tuningOptions('bass').length).toBe(
      TUNING_PRESETS.length,
    );
  });
});

describe('presetFor', () => {
  it('finds the menu entry of a tuning as the menu writes it', () => {
    expect(presetFor('guitar', 'D2A2D3G3B3E4')).toBe('D2A2D3G3B3E4');
  });

  it('finds it however the tuning is written: with sharps, blanks or small letters', () => {
    expect(presetFor('guitar', 'd#2 g#2 c#3 f#3 a#3 d#4')).toBe('Eb2Ab2Db3Gb3Bb3Eb4');
  });

  it('finds none for a tuning the menu does not have, for the other instrument’s, or for no tuning', () => {
    expect(presetFor('guitar', 'D2A2D3G3A3D4')).toBeNull();
    expect(presetFor('guitar', 'E1A1D2G2')).toBeNull();
    expect(presetFor('bass', 'E1A1D2')).toBeNull();
    expect(presetFor('bass', 'not a tuning')).toBeNull();
  });
});

describe('the key in exported and imported text', () => {
  it('writes the chosen key as a comment, and nothing without a key', () => {
    expect(commentForKey(parseKey('F# minor'))).toBe('Scale: F# minor');
    expect(commentForKey(null)).toBeNull();
  });

  it('reads back the comment it writes', () => {
    for (const name of ['C major', 'Eb minor', 'F# major', 'Bb major']) {
      const key = parseKey(name);
      expect(keyInComments([commentForKey(key) ?? ''])).toEqual(key);
    }
  });

  it('takes the first comment that names a key and skips the others', () => {
    expect(
      keyInComments(['my song', 'Scale: none none', 'scale:  A minor ', 'Scale: C major']),
    ).toEqual(parseKey('A minor'));
  });

  it('reads no key from text without such a comment', () => {
    expect(keyInComments([])).toBeNull();
    expect(keyInComments(['Scale: none none', 'Scale:', 'in D major'])).toBeNull();
  });
});

describe('chordLabeller', () => {
  it('writes the root of a chord as the key writes it, with the signs of music', () => {
    const inF = chordLabeller(
      keySpelling(parseKey('F major') ?? { tonic: { letter: 'C', alteration: 0 }, mode: 'major' }),
    );

    expect(inF({ root: 10, quality: 'maj', octave: 3 })).toBe('B♭ maj');
    expect(inF({ root: 0, quality: 'dom7', octave: 3 })).toBe('C dom7');
  });

  it('writes sharps while no key is chosen and sharps are the page’s choice', () => {
    expect(chordLabeller(styleSpelling('sharps'))({ root: 10, quality: 'min', octave: 2 })).toBe(
      'A♯ min',
    );
  });
});

describe('rangeOfChords', () => {
  it('finds the lowest and the highest note that sounds in a run of chords', () => {
    const steps = [
      { payload: { root: 0, quality: 'maj', octave: 3 } as const },
      { payload: { root: 7, quality: 'dom13', octave: 3 } as const },
      { payload: { root: 9, quality: 'min', octave: 2 } as const },
    ];

    // From the A of A minor in octave 2 to the E on top of G thirteen.
    expect(rangeOfChords(steps)).toEqual({ lowest: 45, highest: 76 });
  });

  it('is the chord itself for one chord', () => {
    expect(rangeOfChords([{ payload: { root: 0, quality: 'maj', octave: 4 } }])).toEqual({
      lowest: 60,
      highest: 67,
    });
  });

  it('has neither end for no chords', () => {
    expect(rangeOfChords([])).toEqual({ lowest: null, highest: null });
  });
});
