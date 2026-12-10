import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatNoteName, formatSpelledPitch } from '../pitch/pitch.ts';
import { keyNamed } from '../testing/names.ts';
import { keySpelling, styleSpelling } from '../theory/spelling.ts';
import { highlightOfChord, type NoteDisplay } from './display.ts';
import {
  DEFAULT_BLACK_KEY_WIDTH,
  isBlackKey,
  type KeyboardLayout,
  type KeyboardRange,
  keyboardLayout,
  keyboardMarkers,
  keyboardPitches,
  parseKeyboardRange,
} from './keyboard.ts';

/** The range a text is read as; fails the test when the text is turned down. */
function rangeOf(text: string): KeyboardRange {
  const range = parseKeyboardRange(text);
  if (!range.ok) {
    throw new Error(`"${text}" was turned down: ${range.message}`);
  }
  return range.value;
}

function refusalOf(text: string): string | null {
  const range = parseKeyboardRange(text);
  return range.ok ? null : range.message;
}

function layoutOf(text: string): KeyboardLayout {
  return keyboardLayout(rangeOf(text));
}

function keyNames(text: string, color: 'white' | 'black'): string {
  return layoutOf(text)
    .keys.filter((key) => key.color === color)
    .map((key) => formatNoteName(key.pitch))
    .join(' ');
}

const NOTHING_SHOWN: NoteDisplay = {
  highlight: null,
  picks: new Set(),
  spelling: styleSpelling('sharps'),
};

const anyRange: fc.Arbitrary<KeyboardRange> = fc
  .tuple(fc.integer({ min: 0, max: 127 }), fc.integer({ min: 0, max: 127 }))
  .map(([a, b]) => ({ lowest: Math.min(a, b), highest: Math.max(a, b) }));
const anyBlackKeyWidth = fc.constantFrom(0.5, 0.6, 0.7, 1);

describe('isBlackKey', () => {
  it('is true for the five black keys of every octave', () => {
    const black = Array.from({ length: 12 }, (_, pitch) => pitch).filter(isBlackKey);
    expect(black).toEqual([1, 3, 6, 8, 10]);
    expect(isBlackKey(61)).toBe(true);
    expect(isBlackKey(60)).toBe(false);
  });
});

describe('parseKeyboardRange', () => {
  it('reads two notes with a hyphen between them, both keys included', () => {
    expect(rangeOf('C1-C5')).toEqual({ lowest: 24, highest: 72 });
    expect(rangeOf('A0-C8')).toEqual({ lowest: 21, highest: 108 });
  });

  it('starts a keyboard asked to start on C1 on C1, where the old one started on C2', () => {
    const pitches = keyboardPitches(rangeOf('C1-C5'));
    expect(formatNoteName(pitches.at(0) ?? -1)).toBe('C1');
    expect(formatNoteName(pitches.at(-1) ?? -1)).toBe('C5');
  });

  it('reads ends with sharps and flats, where the old parser threw or lost the note', () => {
    expect(rangeOf('F#2-C4')).toEqual({ lowest: 42, highest: 60 });
    expect(rangeOf('Bb1-C5')).toEqual({ lowest: 34, highest: 72 });
    expect(rangeOf('C2-Eb4')).toEqual({ lowest: 36, highest: 63 });
  });

  it('reads blanks around the hyphen, a dash for it, and small letters', () => {
    expect(rangeOf(' C1 - C5 ')).toEqual({ lowest: 24, highest: 72 });
    expect(rangeOf('C1–C5')).toEqual({ lowest: 24, highest: 72 });
    expect(rangeOf('c1-c5')).toEqual({ lowest: 24, highest: 72 });
  });

  it('keeps the minus of a negative octave with its note', () => {
    expect(rangeOf('C-1-C4')).toEqual({ lowest: 0, highest: 60 });
    expect(rangeOf('C-1-B-1')).toEqual({ lowest: 0, highest: 11 });
  });

  it('reads a keyboard of one key: with both ends included no range is empty', () => {
    expect(rangeOf('C1-C1')).toEqual({ lowest: 24, highest: 24 });
  });

  it('turns a range that runs downwards down, with the reason', () => {
    expect(refusalOf('C5-C1')).toBe('"C5-C1" runs downwards: the lower note comes first');
  });

  it('turns a range past the MIDI notes down, with the note that is at fault', () => {
    expect(refusalOf('C1-C10')).toBe('"C10" is not a note a keyboard has');
    expect(refusalOf('C-2-C4')).toBe('"C-2" is not a note a keyboard has');
  });

  it('turns unreadable ends down, naming them', () => {
    expect(refusalOf('X1-C5')).toBe('"X1" is not a note a keyboard has');
    expect(refusalOf('C1-C')).toBe('"C" is not a note a keyboard has');
    expect(refusalOf('X1-Y2')).toBe('"X1" and "Y2" is not a note a keyboard has');
  });

  it.each(['', 'C1', 'C1 C5', 'C1-C3-C5', 'C-C'])(
    'turns %j down: not two notes with a hyphen',
    (text) => {
      expect(refusalOf(text)).toBe(
        `"${text}" is not two notes with a hyphen between them, such as C1-C5`,
      );
    },
  );
});

describe('keyboardPitches', () => {
  it('lists every note from the lowest key to the highest', () => {
    expect(keyboardPitches({ lowest: 60, highest: 64 })).toEqual([60, 61, 62, 63, 64]);
    expect(keyboardPitches(rangeOf('A0-C8'))).toHaveLength(88);
  });

  it('is empty for a range that runs downwards', () => {
    expect(keyboardPitches({ lowest: 64, highest: 60 })).toEqual([]);
  });
});

describe('keyboardLayout', () => {
  it('stands the white keys side by side, one width each', () => {
    const layout = layoutOf('C4-E4');
    const white = layout.keys.filter((key) => key.color === 'white');

    expect(white.map(({ pitch, left, width }) => [pitch, left, width])).toEqual([
      [60, 0, 1],
      [62, 1, 1],
      [64, 2, 1],
    ]);
    expect(layout.whiteKeyCount).toBe(3);
    expect(layout.width).toBe(3);
  });

  it('centres each black key on the line between the white keys around it', () => {
    const black = layoutOf('C4-E4').keys.filter((key) => key.color === 'black');

    expect(black.map(({ pitch, left, width }) => [pitch, left, width])).toEqual([
      [61, 0.75, 0.5],
      [63, 1.75, 0.5],
    ]);
    expect(DEFAULT_BLACK_KEY_WIDTH).toBe(0.5);
  });

  it('lists the keys from the lowest to the highest', () => {
    expect(layoutOf('C4-E4').keys.map((key) => key.pitch)).toEqual([60, 61, 62, 63, 64]);
  });

  it('draws black keys as wide as asked', () => {
    const black = keyboardLayout(rangeOf('C4-D4'), 0.6).keys.filter((key) => key.color === 'black');
    expect(black).toEqual([{ pitch: 61, color: 'black', left: 0.7, width: 0.6 }]);
  });

  describe('counts the white keys by walking the range, where the old keyboard miscounted', () => {
    it.each([
      ['A0-C8', 52],
      ['E2-C6', 27],
      ['C2-G2', 5],
      ['B1-C2', 2],
      ['C1-C5', 29],
    ])('%s has %d white keys and is exactly that wide', (text, whiteKeys) => {
      const layout = layoutOf(text);
      expect(layout.whiteKeyCount).toBe(whiteKeys);
      expect(layout.width).toBe(whiteKeys);
      expect(layout.keys.filter((key) => key.color === 'white')).toHaveLength(whiteKeys);
    });
  });

  describe('includes the last black key, where the old keyboard dropped it', () => {
    it.each([
      ['C3-G3', 'F#3'],
      ['C1-B1', 'A#1'],
      ['E1-E3', 'D#3'],
    ])('%s has its %s', (text, lastBlackKey) => {
      expect(keyNames(text, 'black').split(' ').at(-1)).toBe(lastBlackKey);
    });

    it('has all five black keys of an octave', () => {
      expect(keyNames('C1-B1', 'black')).toBe('C#1 D#1 F#1 G#1 A#1');
    });
  });

  describe('a keyboard that starts or ends on a black key', () => {
    it('is as much wider as the key sticks out, so the key is not cut off', () => {
      const layout = layoutOf('F#2-C3');
      const first = layout.keys.at(0);

      expect(first).toEqual({ pitch: 42, color: 'black', left: 0, width: 0.5 });
      // G A B C are four white keys, after a quarter of a key for the F sharp.
      expect(layout.whiteKeyCount).toBe(4);
      expect(layout.width).toBe(4.25);
      expect(layout.keys.at(1)).toMatchObject({ pitch: 43, color: 'white', left: 0.25 });
    });

    it('makes room at the end as well', () => {
      const layout = layoutOf('C3-F#3');
      const last = layout.keys.at(-1);

      expect(last).toEqual({ pitch: 54, color: 'black', left: 3.75, width: 0.5 });
      expect(layout.width).toBe(4.25);
    });

    it('lays out a single black key', () => {
      expect(layoutOf('C#4-C#4')).toEqual({
        keys: [{ pitch: 61, color: 'black', left: 0, width: 0.5 }],
        width: 0.5,
        whiteKeyCount: 0,
      });
    });
  });

  it('is empty for a range that runs downwards', () => {
    expect(keyboardLayout({ lowest: 64, highest: 60 })).toEqual({
      keys: [],
      width: 0,
      whiteKeyCount: 0,
    });
  });

  it('fits every key between the edges, for any range and black key width', () => {
    fc.assert(
      fc.property(anyRange, anyBlackKeyWidth, (range, blackKeyWidth) => {
        const layout = keyboardLayout(range, blackKeyWidth);
        for (const key of layout.keys) {
          expect(key.left).toBeGreaterThanOrEqual(0);
          expect(key.left + key.width).toBeLessThanOrEqual(layout.width + 1e-9);
        }
        expect(layout.keys.map((key) => key.pitch)).toEqual(keyboardPitches(range));
      }),
    );
  });

  it('tiles the white keys without gap or overlap, and colours every key by its note', () => {
    fc.assert(
      fc.property(anyRange, (range) => {
        const layout = keyboardLayout(range);
        const white = layout.keys.filter((key) => key.color === 'white');
        const firstLeft = white.at(0)?.left ?? 0;

        expect(white.map((key) => key.left - firstLeft)).toEqual(white.map((_, index) => index));
        expect(white).toHaveLength(layout.whiteKeyCount);
        expect(layout.keys.every((key) => (key.color === 'black') === isBlackKey(key.pitch))).toBe(
          true,
        );
      }),
    );
  });

  it('puts every black key astride the right edge of the white key below it', () => {
    fc.assert(
      fc.property(anyRange, anyBlackKeyWidth, (range, blackKeyWidth) => {
        const layout = keyboardLayout(range, blackKeyWidth);
        for (const key of layout.keys.filter((each) => each.color === 'black')) {
          const below = layout.keys.find((each) => each.pitch === key.pitch - 1);
          const centre = key.left + key.width / 2;
          expect(below === undefined || Math.abs(below.left + below.width - centre) < 1e-9).toBe(
            true,
          );
        }
      }),
    );
  });
});

describe('keyboardMarkers', () => {
  it('gives one marker per key, with its place and its note', () => {
    const markers = keyboardMarkers(rangeOf('C4-E4'), NOTHING_SHOWN);

    expect(markers).toHaveLength(5);
    expect(markers.at(1)).toEqual({
      pitch: 61,
      color: 'black',
      left: 0.75,
      width: 0.5,
      name: { letter: 'C', alteration: 1 },
      highlight: null,
      picked: false,
    });
  });

  it('highlights a chord in every octave and marks its root', () => {
    const display = { ...NOTHING_SHOWN, highlight: highlightOfChord(0, 'maj') };
    const markers = keyboardMarkers(rangeOf('C3-C5'), display);
    const shown = markers.filter((marker) => marker.highlight !== null);

    expect(shown.map((marker) => [formatNoteName(marker.pitch), marker.highlight])).toEqual([
      ['C3', 'root'],
      ['E3', 'tone'],
      ['G3', 'tone'],
      ['C4', 'root'],
      ['E4', 'tone'],
      ['G4', 'tone'],
      ['C5', 'root'],
    ]);
  });

  it('marks a picked key in its own octave only', () => {
    const markers = keyboardMarkers(rangeOf('C3-C5'), { ...NOTHING_SHOWN, picks: new Set([62]) });
    expect(markers.filter((marker) => marker.picked).map((marker) => marker.pitch)).toEqual([62]);
  });

  it('names the keys as the key of the piece writes them', () => {
    const inEbMajor = { ...NOTHING_SHOWN, spelling: keySpelling(keyNamed('Eb major')) };
    const black = keyboardMarkers(rangeOf('C4-B4'), inEbMajor).filter(
      (marker) => marker.color === 'black',
    );

    expect(black.map((marker) => formatSpelledPitch(marker.name)).join(' ')).toBe('Db Eb Gb Ab Bb');
  });

  it('uses the black key width it is given', () => {
    const markers = keyboardMarkers(rangeOf('C4-D4'), NOTHING_SHOWN, 0.6);
    expect(markers.at(1)).toMatchObject({ left: 0.7, width: 0.6 });
  });
});
