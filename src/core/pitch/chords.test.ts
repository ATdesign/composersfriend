import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CHORD_QUALITIES,
  CHORD_QUALITY_IDS,
  type ChordQualityId,
  chordPitchClasses,
  chordPitches,
  parseChordQuality,
} from './chords.ts';
import { isMidiNote, noteNumber, pitchClassOf } from './pitch.ts';

/** The table of the legacy app (chord_structures in js/composer-tools.js), in its order. */
const LEGACY_TABLE: readonly (readonly [string, readonly number[]])[] = [
  ['maj', [4, 7]],
  ['maj6', [4, 7, 9]],
  ['maj6add9', [4, 7, 9, 14]],
  ['maj7', [4, 7, 11]],
  ['maj9', [4, 7, 11, 14]],
  ['dom7', [4, 7, 10]],
  ['dom7aug5', [4, 8, 10]],
  ['dom7sus4', [5, 7, 10]],
  ['dom9', [4, 7, 10, 14]],
  ['dom9sus4', [5, 7, 10, 14]],
  ['dom11', [4, 7, 10, 14, 17]],
  ['dom13', [4, 7, 10, 14, 17, 21]],
  ['aug', [4, 8]],
  ['min', [3, 7]],
  ['min6', [3, 7, 9]],
  ['min7', [3, 7, 10]],
  ['min7b5', [3, 6, 10]],
  ['min9', [3, 7, 10, 14]],
  ['min11', [3, 7, 10, 14, 17]],
  ['dim', [3, 6]],
  ['dim7', [3, 6, 9]],
  ['sus4', [5, 7]],
  ['sus2', [2, 7]],
  ['add9', [4, 7, 14]],
];

const anyQuality = fc.constantFrom<ChordQualityId>(...CHORD_QUALITY_IDS);
const anyPitchClass = fc.integer({ min: 0, max: 11 });

describe('CHORD_QUALITIES', () => {
  it('is exactly the legacy table', () => {
    expect(Object.entries(CHORD_QUALITIES)).toEqual(LEGACY_TABLE);
  });

  it('lists the 24 quality names in the order of the table', () => {
    expect(CHORD_QUALITY_IDS).toHaveLength(24);
    expect(CHORD_QUALITY_IDS).toEqual(LEGACY_TABLE.map(([name]) => name));
  });

  it('lists every tone above the root, in ascending order', () => {
    for (const intervals of Object.values(CHORD_QUALITIES)) {
      expect(intervals[0]).toBeGreaterThan(0);
      expect([...intervals].sort((a, b) => a - b)).toEqual(intervals);
    }
  });

  it('cannot be extended or reordered at run time', () => {
    expect(Object.isFrozen(CHORD_QUALITIES)).toBe(true);
    expect(Object.isFrozen(CHORD_QUALITY_IDS)).toBe(true);
  });
});

describe('parseChordQuality', () => {
  it('finds a quality by its name', () => {
    expect(parseChordQuality('maj')).toBe('maj');
    expect(parseChordQuality('min7b5')).toBe('min7b5');
  });

  it('ignores case and surrounding whitespace', () => {
    expect(parseChordQuality('  Min7B5 ')).toBe('min7b5');
    expect(parseChordQuality('MAJ6ADD9')).toBe('maj6add9');
  });

  it('gives null for an unknown name', () => {
    for (const text of ['', 'major', 'm', 'maj 7', '7']) {
      expect(parseChordQuality(text)).toBeNull();
    }
  });

  it('gives null for names that every object inherits', () => {
    for (const text of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(parseChordQuality(text)).toBeNull();
    }
  });

  it('finds every quality however its name is capitalised', () => {
    fc.assert(
      fc.property(anyQuality, fc.boolean(), (quality, upperCase) => {
        const text = upperCase ? quality.toUpperCase() : quality;
        expect(parseChordQuality(text)).toBe(quality);
      }),
    );
  });
});

describe('chordPitches', () => {
  it('sounds the root in the given octave, then each tone above it', () => {
    expect(chordPitches(0, 'maj', 3)).toEqual([48, 52, 55]);
    expect(chordPitches(10, 'min7', 3)).toEqual([58, 61, 65, 68]);
    expect(chordPitches(0, 'dom13', 3)).toEqual([48, 52, 55, 58, 62, 65, 69]);
  });

  it('moves by twelve semitones per octave', () => {
    expect(chordPitches(0, 'maj', 4)).toEqual([60, 64, 67]);
    expect(chordPitches(0, 'maj', 2)).toEqual([36, 40, 43]);
  });

  it('leaves out the tones above note 127', () => {
    expect(chordPitches(7, 'dom13', 9)).toEqual([127]);
    expect(chordPitches(0, 'maj', 9)).toEqual([120, 124, 127]);
  });

  it('leaves out the tones below note 0', () => {
    expect(chordPitches(0, 'dom13', -2)).toEqual([2, 5, 9]);
  });

  it('gives no notes when the whole chord lies outside the MIDI range', () => {
    expect(chordPitches(0, 'maj', 10)).toEqual([]);
    expect(chordPitches(0, 'maj', -4)).toEqual([]);
  });

  it('gives ascending MIDI notes at the intervals of the quality from the root', () => {
    fc.assert(
      fc.property(
        anyPitchClass,
        anyQuality,
        fc.integer({ min: -3, max: 11 }),
        (root, quality, octave) => {
          const rootNumber = noteNumber(root, octave);
          const expected = [0, ...CHORD_QUALITIES[quality]]
            .map((interval) => rootNumber + interval)
            .filter(isMidiNote);
          const pitches = chordPitches(root, quality, octave);
          expect(pitches).toEqual(expected);
          expect([...pitches].sort((a, b) => a - b)).toEqual(pitches);
        },
      ),
    );
  });

  it('sounds the whole chord in every octave the chord sequencer offers', () => {
    fc.assert(
      fc.property(
        anyPitchClass,
        anyQuality,
        fc.integer({ min: 1, max: 5 }),
        (root, quality, octave) => {
          expect(chordPitches(root, quality, octave)).toHaveLength(
            CHORD_QUALITIES[quality].length + 1,
          );
        },
      ),
    );
  });
});

describe('chordPitchClasses', () => {
  it('starts with the root and follows the order of the tones', () => {
    expect(chordPitchClasses(0, 'maj')).toEqual([0, 4, 7]);
    expect(chordPitchClasses(9, 'min7')).toEqual([9, 0, 4, 7]);
  });

  it('folds tones above the octave back into 0..11', () => {
    expect(chordPitchClasses(0, 'dom13')).toEqual([0, 4, 7, 10, 2, 5, 9]);
    expect(chordPitchClasses(11, 'add9')).toEqual([11, 3, 6, 1]);
  });

  it('lists the root first and no pitch class twice', () => {
    fc.assert(
      fc.property(anyPitchClass, anyQuality, (root, quality) => {
        const pitchClasses = chordPitchClasses(root, quality);
        expect(pitchClasses[0]).toBe(root);
        expect(new Set(pitchClasses).size).toBe(pitchClasses.length);
        expect(pitchClasses.every((pitchClass) => pitchClass >= 0 && pitchClass <= 11)).toBe(true);
      }),
    );
  });

  it('names the pitch classes of the notes that chordPitches sounds', () => {
    fc.assert(
      fc.property(anyPitchClass, anyQuality, (root, quality) => {
        const sounded = chordPitches(root, quality, 3).map(pitchClassOf);
        expect(chordPitchClasses(root, quality)).toEqual([...new Set(sounded)]);
      }),
    );
  });
});
