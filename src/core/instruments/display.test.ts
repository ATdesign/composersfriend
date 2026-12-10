import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CHORD_QUALITY_IDS } from '../pitch/chords.ts';
import { formatSpelledPitch, pitchClassOf } from '../pitch/pitch.ts';
import { keyNamed, pitchNamed } from '../testing/names.ts';
import { scaleOf } from '../theory/scales.ts';
import { keySpelling, styleSpelling } from '../theory/spelling.ts';
import {
  type Highlight,
  highlightOf,
  highlightOfChord,
  highlightOfPitches,
  highlightOfScale,
  type NoteDisplay,
  noteMarker,
  sameHighlight,
} from './display.ts';

const NOTHING_SHOWN: NoteDisplay = {
  highlight: null,
  picks: new Set(),
  spelling: styleSpelling('sharps'),
};

const C_MAJOR_CHORD: Highlight = { pitchClasses: [0, 4, 7], root: 0 };

const anyPitchClasses = fc.array(fc.integer({ min: 0, max: 11 }), { maxLength: 9 });
const anyMidiNote = fc.integer({ min: 0, max: 127 });

describe('highlightOf', () => {
  it('marks the given pitch classes, the first one as the root', () => {
    expect(highlightOf([7, 11, 2])).toEqual({ pitchClasses: [7, 11, 2], root: 7 });
  });

  it('drops repeats and keeps the order', () => {
    expect(highlightOf([0, 4, 7, 0, 4])).toEqual({ pitchClasses: [0, 4, 7], root: 0 });
  });

  it('is null for no pitch classes: nothing to show is no highlight', () => {
    expect(highlightOf([])).toBeNull();
  });

  it('holds exactly the pitch classes it was given', () => {
    fc.assert(
      fc.property(anyPitchClasses, (pitchClasses) => {
        const highlight = highlightOf(pitchClasses);
        expect(new Set(highlight?.pitchClasses ?? [])).toEqual(new Set(pitchClasses));
        expect(highlight?.root ?? null).toBe(pitchClasses.at(0) ?? null);
      }),
    );
  });
});

describe('highlightOfScale', () => {
  it('marks the notes of the scale, the tonic as the root', () => {
    const scale = scaleOf(pitchNamed('A'), 'minor pentatonic');
    expect(scale && highlightOfScale(scale)).toEqual({ pitchClasses: [9, 0, 2, 4, 7], root: 9 });
  });

  it('marks the same notes for two spellings of one scale', () => {
    const sharp = scaleOf(pitchNamed('F#'), 'major');
    const flat = scaleOf(pitchNamed('Gb'), 'major');
    expect(sharp && highlightOfScale(sharp)).toEqual(flat && highlightOfScale(flat));
  });
});

describe('highlightOfChord', () => {
  it('marks the tones of the chord, the root first', () => {
    expect(highlightOfChord(0, 'maj')).toEqual(C_MAJOR_CHORD);
    expect(highlightOfChord(10, 'min7')).toEqual({ pitchClasses: [10, 1, 5, 8], root: 10 });
  });

  it('marks a tone once when the chord reaches round the octave to it', () => {
    // The ninth of an added-ninth chord is the second: one pitch class more, not a repeat.
    expect(highlightOfChord(0, 'add9')).toEqual({ pitchClasses: [0, 4, 7, 2], root: 0 });
  });

  it('gives every chord quality a highlight rooted on its root', () => {
    for (const quality of CHORD_QUALITY_IDS) {
      expect(highlightOfChord(5, quality)?.root).toBe(5);
    }
  });
});

describe('highlightOfPitches', () => {
  it('marks the pitch classes of sounding notes, the lowest note as the root', () => {
    expect(highlightOfPitches([48, 52, 55])).toEqual(C_MAJOR_CHORD);
    expect(highlightOfPitches([69])).toEqual({ pitchClasses: [9], root: 9 });
  });

  it('marks a pitch class once when it sounds in two octaves', () => {
    expect(highlightOfPitches([48, 52, 55, 60])).toEqual(C_MAJOR_CHORD);
  });

  it('is null for no notes, which is what a rest sounds', () => {
    expect(highlightOfPitches([])).toBeNull();
  });
});

describe('sameHighlight', () => {
  it('is true for the same pitch classes in the same order with the same root', () => {
    expect(sameHighlight(C_MAJOR_CHORD, { pitchClasses: [0, 4, 7], root: 0 })).toBe(true);
    expect(sameHighlight(null, null)).toBe(true);
  });

  it('is false when anything differs', () => {
    expect(sameHighlight(C_MAJOR_CHORD, { pitchClasses: [0, 4, 7], root: 4 })).toBe(false);
    expect(sameHighlight(C_MAJOR_CHORD, { pitchClasses: [0, 4], root: 0 })).toBe(false);
    expect(sameHighlight(C_MAJOR_CHORD, { pitchClasses: [0, 3, 7], root: 0 })).toBe(false);
    expect(sameHighlight(C_MAJOR_CHORD, { pitchClasses: [0, 7, 4], root: 0 })).toBe(false);
    expect(sameHighlight(C_MAJOR_CHORD, null)).toBe(false);
    expect(sameHighlight(null, C_MAJOR_CHORD)).toBe(false);
  });
});

describe('noteMarker', () => {
  it('is plain when nothing is shown', () => {
    expect(noteMarker(60, NOTHING_SHOWN)).toEqual({
      pitch: 60,
      name: pitchNamed('C'),
      highlight: null,
      picked: false,
    });
  });

  it('marks the root of the highlight apart from its other tones, in every octave', () => {
    const display = { ...NOTHING_SHOWN, highlight: C_MAJOR_CHORD };

    expect(noteMarker(48, display).highlight).toBe('root');
    expect(noteMarker(96, display).highlight).toBe('root');
    expect(noteMarker(52, display).highlight).toBe('tone');
    expect(noteMarker(67, display).highlight).toBe('tone');
    expect(noteMarker(50, display).highlight).toBeNull();
  });

  it('marks a highlight without a root as tones only', () => {
    const display = { ...NOTHING_SHOWN, highlight: { pitchClasses: [0, 4, 7], root: null } };
    expect(noteMarker(48, display).highlight).toBe('tone');
  });

  it('marks a picked note in its own octave only', () => {
    const display = { ...NOTHING_SHOWN, picks: new Set([62]) };

    expect(noteMarker(62, display).picked).toBe(true);
    expect(noteMarker(50, display).picked).toBe(false);
    expect(noteMarker(74, display).picked).toBe(false);
  });

  it('shows a note both highlighted and picked when it is both', () => {
    const display = { ...NOTHING_SHOWN, highlight: C_MAJOR_CHORD, picks: new Set([64]) };
    expect(noteMarker(64, display)).toMatchObject({ highlight: 'tone', picked: true });
  });

  it('writes the name the spelling gives the note', () => {
    const inFMajor = { ...NOTHING_SHOWN, spelling: keySpelling(keyNamed('F major')) };
    const inBMajor = { ...NOTHING_SHOWN, spelling: keySpelling(keyNamed('B major')) };

    expect(formatSpelledPitch(noteMarker(58, inFMajor).name)).toBe('Bb');
    expect(formatSpelledPitch(noteMarker(58, inBMajor).name)).toBe('A#');
    expect(formatSpelledPitch(noteMarker(58, NOTHING_SHOWN).name)).toBe('A#');
  });

  it('highlights a note exactly when its pitch class is in the highlight', () => {
    fc.assert(
      fc.property(anyMidiNote, anyPitchClasses, (pitch, pitchClasses) => {
        const display = { ...NOTHING_SHOWN, highlight: highlightOf(pitchClasses) };
        const isIn = pitchClasses.includes(pitchClassOf(pitch));
        expect(noteMarker(pitch, display).highlight !== null).toBe(isIn);
      }),
    );
  });

  it('throws a RangeError for a pitch that is not a whole number', () => {
    expect(() => noteMarker(60.5, NOTHING_SHOWN)).toThrow(RangeError);
  });
});
