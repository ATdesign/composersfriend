import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatSpelledPitch } from '../pitch/pitch.ts';
import { keyNamed } from '../testing/names.ts';
import { keySpelling, styleSpelling } from '../theory/spelling.ts';
import { parseTuning, TUNING_PRESETS, type Tuning } from '../theory/tunings.ts';
import { highlightOfChord, type NoteDisplay } from './display.ts';
import {
  createFretboard,
  DEFAULT_FRET_COUNT,
  type Fretboard,
  type FretMarker,
  fretboardMarkers,
  fretInlay,
  fretRange,
  fullFretRange,
  pitchAt,
  positionsOf,
} from './fretboard.ts';

function tuningOf(text: string): Tuning {
  const tuning = parseTuning(text);
  if (!tuning.ok) {
    throw new Error(tuning.message);
  }
  return tuning.value;
}

const STANDARD = tuningOf('E2A2D3G3B3E4');
const DROP_D = tuningOf('D2A2D3G3B3E4');
const GUITAR = createFretboard(STANDARD);
const BASS = createFretboard(tuningOf('E1A1D2G2'), 16);

const NOTHING_SHOWN: NoteDisplay = {
  highlight: null,
  picks: new Set(),
  spelling: styleSpelling('sharps'),
};

function markerAt(markers: readonly FretMarker[], string: number, fret: number): FretMarker {
  const marker = markers.find((each) => each.string === string && each.fret === fret);
  if (marker === undefined) {
    throw new Error(`There is no marker on string ${string} at fret ${fret}`);
  }
  return marker;
}

function namesOnString(markers: readonly FretMarker[], string: number): string {
  return markers
    .filter((marker) => marker.string === string)
    .map((marker) => formatSpelledPitch(marker.name))
    .join(' ');
}

const anyTuning = fc.constantFrom(...TUNING_PRESETS.map((preset) => tuningOf(preset.text)));
const anyFretboard: fc.Arbitrary<Fretboard> = fc
  .tuple(anyTuning, fc.integer({ min: 1, max: 24 }))
  .map(([tuning, fretCount]) => createFretboard(tuning, fretCount));
const anyNumber = fc.oneof(
  fc.integer({ min: -50, max: 80 }),
  fc.double({ min: -50, max: 80, noNaN: true }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
);

describe('createFretboard', () => {
  it('has twenty frets unless told otherwise, as the legacy guitar is drawn', () => {
    expect(GUITAR).toEqual({ tuning: STANDARD, fretCount: 20 });
    expect(DEFAULT_FRET_COUNT).toBe(20);
    expect(BASS.fretCount).toBe(16);
  });

  it.each([0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'throws a RangeError for %d frets',
    (fretCount) => {
      expect(() => createFretboard(STANDARD, fretCount)).toThrow(RangeError);
    },
  );
});

describe('pitchAt', () => {
  it('gives the open string at fret 0', () => {
    expect(STANDARD.strings.map((_, string) => pitchAt(GUITAR, { string, fret: 0 }))).toEqual([
      40, 45, 50, 55, 59, 64,
    ]);
  });

  it('goes up a semitone with every fret', () => {
    expect(pitchAt(GUITAR, { string: 0, fret: 5 })).toBe(45);
    expect(pitchAt(GUITAR, { string: 5, fret: 12 })).toBe(76);
    expect(pitchAt(BASS, { string: 0, fret: 16 })).toBe(44);
  });

  it('counts the strings in the order of the tuning, the first written at index 0', () => {
    expect(pitchAt(GUITAR, { string: 0, fret: 0 })).toBe(40);
    expect(pitchAt(GUITAR, { string: 5, fret: 0 })).toBe(64);
  });

  it('is null off the board', () => {
    expect(pitchAt(GUITAR, { string: 6, fret: 0 })).toBeNull();
    expect(pitchAt(GUITAR, { string: -1, fret: 0 })).toBeNull();
    expect(pitchAt(GUITAR, { string: 0, fret: 21 })).toBeNull();
    expect(pitchAt(GUITAR, { string: 0, fret: -1 })).toBeNull();
    expect(pitchAt(GUITAR, { string: 0, fret: 1.5 })).toBeNull();
    expect(pitchAt(GUITAR, { string: 0.5, fret: 1 })).toBeNull();
  });

  it('is null where the note would lie above the highest MIDI note', () => {
    const high = createFretboard({ strings: [120] }, 12);
    expect(pitchAt(high, { string: 0, fret: 7 })).toBe(127);
    expect(pitchAt(high, { string: 0, fret: 8 })).toBeNull();
  });
});

describe('positionsOf', () => {
  it('finds every place a note can be played', () => {
    // The E above middle C: open first string, and on four strings further up the neck.
    expect(positionsOf(GUITAR, 64)).toEqual([
      { string: 1, fret: 19 },
      { string: 2, fret: 14 },
      { string: 3, fret: 9 },
      { string: 4, fret: 5 },
      { string: 5, fret: 0 },
    ]);
  });

  it('is empty for a note the instrument does not have', () => {
    expect(positionsOf(GUITAR, 39)).toEqual([]);
    expect(positionsOf(GUITAR, 127)).toEqual([]);
  });

  it('finds exactly the places that sound the note', () => {
    fc.assert(
      fc.property(anyFretboard, fc.integer({ min: 0, max: 127 }), (fretboard, pitch) => {
        const found = positionsOf(fretboard, pitch);
        expect(found.every((position) => pitchAt(fretboard, position) === pitch)).toBe(true);
        const everywhere = fretboardMarkers(fretboard, NOTHING_SHOWN).filter(
          (marker) => marker.pitch === pitch,
        );
        expect(found).toHaveLength(everywhere.length);
      }),
    );
  });
});

describe('fretRange', () => {
  it('keeps a range that is in order and on the board', () => {
    expect(fretRange(GUITAR, 3, 7)).toEqual({ from: 3, to: 7 });
    expect(fullFretRange(GUITAR)).toEqual({ from: 0, to: 20 });
  });

  it('puts the ends in order', () => {
    expect(fretRange(GUITAR, 9, 5)).toEqual({ from: 5, to: 9 });
  });

  it('keeps both ends on the board, where the old code left the slider without a number', () => {
    expect(fretRange(GUITAR, 30, 40)).toEqual({ from: 20, to: 20 });
    expect(fretRange(GUITAR, -5, 4)).toEqual({ from: 0, to: 4 });
    expect(fretRange(GUITAR, 3, -2)).toEqual({ from: 0, to: 3 });
    expect(fretRange(BASS, 0, 99)).toEqual({ from: 0, to: 16 });
  });

  it('rounds to whole frets', () => {
    expect(fretRange(GUITAR, 2.4, 6.6)).toEqual({ from: 2, to: 7 });
  });

  it('takes the end of the neck where it is given no number', () => {
    expect(fretRange(GUITAR, Number.NaN, 5)).toEqual({ from: 0, to: 5 });
    expect(fretRange(GUITAR, 5, Number.NaN)).toEqual({ from: 5, to: 20 });
    expect(fretRange(GUITAR, Number.NaN, Number.NaN)).toEqual({ from: 0, to: 20 });
  });

  it('keeps infinite ends on the board', () => {
    expect(fretRange(GUITAR, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)).toEqual({
      from: 0,
      to: 20,
    });
  });

  it('is a range the board has, for any two numbers', () => {
    fc.assert(
      fc.property(anyFretboard, anyNumber, anyNumber, (fretboard, a, b) => {
        const range = fretRange(fretboard, a, b);
        expect(Number.isInteger(range.from) && Number.isInteger(range.to)).toBe(true);
        expect(range.from).toBeGreaterThanOrEqual(0);
        expect(range.to).toBeLessThanOrEqual(fretboard.fretCount);
        expect(range.from).toBeLessThanOrEqual(range.to);
      }),
    );
  });

  it('is the same range whichever end is given first, when both are numbers', () => {
    fc.assert(
      fc.property(
        anyFretboard,
        fc.integer({ min: -50, max: 80 }),
        fc.integer({ min: -50, max: 80 }),
        (fretboard, a, b) => {
          expect(fretRange(fretboard, a, b)).toEqual(fretRange(fretboard, b, a));
        },
      ),
    );
  });
});

describe('fretInlay', () => {
  it('marks frets 3, 5, 7 and 9 with one dot and the octave with two', () => {
    const frets = Array.from({ length: 13 }, (_, fret) => fret);
    expect(frets.filter((fret) => fretInlay(fret) === 'single')).toEqual([3, 5, 7, 9]);
    expect(frets.filter((fret) => fretInlay(fret) === 'double')).toEqual([12]);
  });

  it('repeats an octave up', () => {
    expect([15, 17, 19, 21].map(fretInlay)).toEqual(['single', 'single', 'single', 'single']);
    expect(fretInlay(24)).toBe('double');
    expect(fretInlay(13)).toBeNull();
  });

  it('gives the open string, and anything that is no fret, no inlay', () => {
    expect(fretInlay(0)).toBeNull();
    expect(fretInlay(-12)).toBeNull();
    expect(fretInlay(3.5)).toBeNull();
    expect(fretInlay(Number.NaN)).toBeNull();
  });
});

describe('fretboardMarkers', () => {
  it('gives one marker for every place, string by string from the open string up', () => {
    const markers = fretboardMarkers(GUITAR, NOTHING_SHOWN);

    expect(markers).toHaveLength(6 * 21);
    expect(markers.slice(0, 3).map(({ string, fret, pitch }) => [string, fret, pitch])).toEqual([
      [0, 0, 40],
      [0, 1, 41],
      [0, 2, 42],
    ]);
    expect(markerAt(markers, 5, 20).pitch).toBe(84);
  });

  it('names the notes of a string from the tuning', () => {
    const markers = fretboardMarkers(createFretboard(STANDARD, 12), NOTHING_SHOWN);
    expect(namesOnString(markers, 0)).toBe('E F F# G G# A A# B C C# D D# E');
  });

  it('leaves out places whose note would lie above the highest MIDI note', () => {
    const markers = fretboardMarkers(createFretboard({ strings: [120] }, 12), NOTHING_SHOWN);
    expect(markers.map((marker) => marker.fret)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('highlights a chord on every string, wherever its tones lie', () => {
    const display = { ...NOTHING_SHOWN, highlight: highlightOfChord(0, 'maj') };
    const markers = fretboardMarkers(GUITAR, display);

    expect(markerAt(markers, 1, 3)).toMatchObject({ pitch: 48, highlight: 'root' });
    expect(markerAt(markers, 0, 0)).toMatchObject({ pitch: 40, highlight: 'tone' });
    expect(markerAt(markers, 0, 1).highlight).toBeNull();
    expect(
      markers.filter((marker) => marker.highlight === 'root').map((marker) => marker.pitch % 12),
    ).toEqual(expect.arrayContaining([0]));
  });

  it('marks a picked note at every place it can be played, and nowhere else', () => {
    const markers = fretboardMarkers(GUITAR, { ...NOTHING_SHOWN, picks: new Set([64]) });
    const picked = markers.filter((marker) => marker.picked);

    expect(picked.map(({ string, fret }) => ({ string, fret }))).toEqual(positionsOf(GUITAR, 64));
  });

  describe('the range of frets', () => {
    it('is the whole neck unless one is given', () => {
      expect(fretboardMarkers(GUITAR, NOTHING_SHOWN).every((marker) => marker.inRange)).toBe(true);
    });

    it('marks the frets of the range on every string', () => {
      const markers = fretboardMarkers(GUITAR, NOTHING_SHOWN, { from: 5, to: 8 });
      const inRange = new Set(
        markers.filter((marker) => marker.inRange).map((marker) => marker.fret),
      );

      expect([...inRange]).toEqual([5, 6, 7, 8]);
      expect(markers.filter((marker) => marker.inRange)).toHaveLength(6 * 4);
    });

    it('brings a range that is out of order or off the board onto the board first', () => {
      const markers = fretboardMarkers(GUITAR, NOTHING_SHOWN, { from: 40, to: 18 });
      const inRange = new Set(
        markers.filter((marker) => marker.inRange).map((marker) => marker.fret),
      );

      expect([...inRange]).toEqual([18, 19, 20]);
    });
  });

  describe('after a change of tuning', () => {
    it('writes flats in a flat key, where the old fretboard fell back to sharps', () => {
      const inFMajor = { ...NOTHING_SHOWN, spelling: keySpelling(keyNamed('F major')) };
      const before = fretboardMarkers(createFretboard(STANDARD, 12), inFMajor);
      const after = fretboardMarkers(createFretboard(DROP_D, 12), inFMajor);

      expect(namesOnString(before, 0)).toBe('E F Gb G Ab A Bb B C Db D Eb E');
      expect(namesOnString(after, 0)).toBe('D Eb E F Gb G Ab A Bb B C Db D');
    });

    it('still writes flats for the next flat key', () => {
      const retuned = createFretboard(DROP_D, 12);
      const inBbMajor = { ...NOTHING_SHOWN, spelling: keySpelling(keyNamed('Bb major')) };
      const inGMajor = { ...NOTHING_SHOWN, spelling: keySpelling(keyNamed('G major')) };

      expect(namesOnString(fretboardMarkers(retuned, inBbMajor), 1)).toContain('Bb');
      expect(namesOnString(fretboardMarkers(retuned, inGMajor), 1)).toContain('A#');
    });

    it('shows a picked note on the new strings, where the old fretboard lost it', () => {
      // D2 is picked on the keyboard; a guitar in standard tuning has no D2.
      const display = { ...NOTHING_SHOWN, picks: new Set([38]) };
      const before = fretboardMarkers(GUITAR, display);
      const after = fretboardMarkers(createFretboard(DROP_D), display);

      expect(before.some((marker) => marker.picked)).toBe(false);
      expect(markerAt(after, 0, 0)).toMatchObject({ pitch: 38, picked: true });
    });

    it('keeps the highlight, worked out afresh for the new strings', () => {
      const display = { ...NOTHING_SHOWN, highlight: highlightOfChord(2, 'maj') };
      const after = fretboardMarkers(createFretboard(DROP_D), display);

      expect(markerAt(after, 0, 0)).toMatchObject({ pitch: 38, highlight: 'root' });
    });
  });

  it('says the same about a note wherever it lies on the board', () => {
    fc.assert(
      fc.property(anyFretboard, fc.integer({ min: 0, max: 11 }), (fretboard, root) => {
        const display = {
          ...NOTHING_SHOWN,
          highlight: highlightOfChord(root, 'min7'),
          picks: new Set([45, 57]),
        };
        const byPitch = new Map<number, string>();
        for (const marker of fretboardMarkers(fretboard, display)) {
          const look = `${formatSpelledPitch(marker.name)} ${marker.highlight} ${marker.picked}`;
          expect(byPitch.get(marker.pitch) ?? look).toBe(look);
          byPitch.set(marker.pitch, look);
          expect(marker.pitch).toBe(pitchAt(fretboard, marker));
        }
      }),
    );
  });
});
