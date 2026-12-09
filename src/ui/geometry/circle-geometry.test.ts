import { describe, expect, it } from 'vitest';
import { formatKey, formatSpelledPitch, type Key, parseKey, scaleOf } from '../../core/index.ts';
import {
  CIRCLE_CENTRE,
  CIRCLE_DRAWING_HEIGHT,
  CIRCLE_DRAWING_WIDTH,
  CIRCLE_RADIUS,
  type Clef,
  circleKeys,
  circlePoint,
  clefSign,
  RELATION_BOX_SIZE,
  relationArrows,
  relationBoxes,
  relationNotes,
  signatureCounts,
  signatureSigns,
  staffLetters,
  staffLines,
  staffY,
} from './circle-geometry.ts';
import { FLAT, SHARP } from './glyphs.ts';

function keyNamed(text: string): Key {
  const key = parseKey(text);
  if (key === null) {
    throw new Error(`"${text}" is not a key`);
  }
  return key;
}

/**
 * Where the first version's drawing has the middle of the ring around each
 * major key, measured on that drawing, clockwise from C.
 */
const OLD_MAJOR_CENTRES: readonly (readonly [string, number, number])[] = [
  ['C major', 28.22, 3.7],
  ['G major', 41.02, 7.1],
  ['D major', 50.04, 16.4],
  ['A major', 53.35, 28.88],
  ['E major', 50.0, 41.35],
  ['B major', 40.55, 50.57],
  ['F# major', 28.22, 53.83],
  ['Db major', 15.6, 50.38],
  ['Ab major', 6.82, 41.43],
  ['Eb major', 3.36, 28.5],
  ['Bb major', 6.44, 16.08],
  ['F major', 15.7, 6.82],
];

const OLD_MINOR_CENTRES: readonly (readonly [string, number, number])[] = [
  ['A minor', 28.17, 10.55],
  ['E minor', 37.52, 12.72],
  ['B minor', 44.19, 19.57],
  ['F# minor', 46.5, 28.55],
  ['C# minor', 44.47, 37.81],
  ['G# minor', 37.57, 44.66],
  ['Eb minor', 28.55, 46.93],
  ['Bb minor', 19.05, 44.66],
  ['F minor', 12.15, 38.05],
  ['C minor', 9.65, 28.65],
  ['G minor', 12.06, 19.34],
  ['D minor', 18.86, 12.63],
];

describe('the circle', () => {
  it('counts positions clockwise from the top', () => {
    expect(circlePoint(0, 10)).toEqual({ x: CIRCLE_CENTRE.x, y: CIRCLE_CENTRE.y - 10 });
    expect(circlePoint(3, 10).x).toBeCloseTo(CIRCLE_CENTRE.x + 10, 9);
    expect(circlePoint(3, 10).y).toBeCloseTo(CIRCLE_CENTRE.y, 9);
    expect(circlePoint(6, 10).y).toBeCloseTo(CIRCLE_CENTRE.y + 10, 9);
    expect(circlePoint(9, 10).x).toBeCloseTo(CIRCLE_CENTRE.x - 10, 9);
  });

  it('holds the 24 keys of the circle of fifths, each major key followed by the minor key beside it', () => {
    const keys = circleKeys();

    expect(keys).toHaveLength(24);
    expect(keys.slice(0, 6).map((place) => formatKey(place.key))).toEqual([
      'C major',
      'A minor',
      'G major',
      'E minor',
      'D major',
      'B minor',
    ]);
  });

  it.each([...OLD_MAJOR_CENTRES, ...OLD_MINOR_CENTRES])(
    'puts %s where the first version has it',
    (name, x, y) => {
      const place = circleKeys().find((candidate) => formatKey(candidate.key) === name);

      expect(place).toBeDefined();
      expect(Math.hypot((place?.centre.x ?? 0) - x, (place?.centre.y ?? 0) - y)).toBeLessThan(0.7);
    },
  );

  it('fits inside the drawing', () => {
    expect(CIRCLE_CENTRE.x - CIRCLE_RADIUS).toBeGreaterThanOrEqual(0);
    expect(CIRCLE_CENTRE.y - CIRCLE_RADIUS).toBeGreaterThanOrEqual(0);
    expect(CIRCLE_CENTRE.y + CIRCLE_RADIUS).toBeLessThan(CIRCLE_DRAWING_HEIGHT);
    expect(CIRCLE_CENTRE.x + CIRCLE_RADIUS).toBeLessThan(CIRCLE_DRAWING_WIDTH);
  });

  it('counts the accidentals at each position: none at the top, sharps to the right, flats to the left', () => {
    const counts = signatureCounts().map((entry) => `${entry.count} ${entry.signs}`);

    expect(counts).toEqual([
      '0 none',
      '1 sharps',
      '2 sharps',
      '3 sharps',
      '4 sharps',
      '5 sharps',
      '6 both',
      '5 flats',
      '4 flats',
      '3 flats',
      '2 flats',
      '1 flats',
    ]);
  });

  it('puts the counts on a circle inside the ring of minor keys', () => {
    for (const entry of signatureCounts()) {
      const distance = Math.hypot(
        entry.centre.x - CIRCLE_CENTRE.x,
        entry.centre.y - CIRCLE_CENTRE.y,
      );
      expect(distance).toBeCloseTo(11.8, 9);
    }
  });
});

describe('the staves', () => {
  it('draws five lines per staff where the first version has them', () => {
    const near = (actual: readonly number[], expected: readonly number[]): void => {
      expect(actual).toHaveLength(expected.length);
      actual.forEach((y, index) => {
        expect(Math.abs(y - (expected[index] ?? Number.NaN))).toBeLessThan(0.02);
      });
    };

    near(staffLines('treble'), [9.02, 12.23, 15.44, 18.66, 21.87]);
    near(staffLines('bass'), [37.58, 40.79, 44.0, 47.21, 50.42]);
  });

  it('counts places on a staff in steps down from the top line', () => {
    expect(staffY('treble', 0)).toBe(9.02);
    expect(staffY('treble', 2)).toBeCloseTo(staffLines('treble')[1] ?? Number.NaN, 9);
    expect(staffY('treble', -1)).toBeLessThan(staffY('treble', 0));
  });

  it('gives each staff its clef', () => {
    expect(clefSign('treble').glyph.height).toBeGreaterThan(20);
    expect(clefSign('bass').y).toBeGreaterThan(30);
  });

  it('names the lines and the spaces of the treble staff', () => {
    const letters = staffLetters('treble');

    expect(
      letters
        .slice(0, 5)
        .map((letter) => letter.text)
        .join(''),
    ).toBe('FDBGE');
    expect(
      letters
        .slice(5)
        .map((letter) => letter.text)
        .join(''),
    ).toBe('GECAF');
    // The G names the space above the top line.
    expect(letters[5]?.centre.y).toBeLessThan(staffLines('treble')[0] ?? Number.NaN);
  });

  it('names the lines and the spaces of the bass staff', () => {
    const letters = staffLetters('bass');

    expect(
      letters
        .slice(0, 5)
        .map((letter) => letter.text)
        .join(''),
    ).toBe('AFDBG');
    expect(
      letters
        .slice(5)
        .map((letter) => letter.text)
        .join(''),
    ).toBe('GECAF');
    // The F names the space under the bottom line.
    expect(letters[9]?.centre.y).toBeGreaterThan(staffLines('bass')[4] ?? Number.NaN);
  });

  it('writes no signature without a key, and none for C major and A minor', () => {
    for (const clef of ['treble', 'bass'] as const) {
      expect(signatureSigns(null, clef)).toEqual([]);
      expect(signatureSigns(keyNamed('C major'), clef)).toEqual([]);
      expect(signatureSigns(keyNamed('A minor'), clef)).toEqual([]);
    }
  });

  it('writes the sharps of a key from left to right in their order', () => {
    const signs = signatureSigns(keyNamed('A major'), 'treble');

    expect(signs.map((sign) => sign.glyph)).toEqual([SHARP, SHARP, SHARP]);
    expect(signs[1]?.x).toBeGreaterThan(signs[0]?.x ?? Number.NaN);
    expect(signs[2]?.x).toBeGreaterThan(signs[1]?.x ?? Number.NaN);
  });

  /** The top left corner of every sign in the first version's drawing, where it shows all seven. */
  const OLD_SIGNS: readonly (readonly [Clef, string, readonly (readonly [number, number])[]])[] = [
    [
      'treble',
      'C# major',
      [
        [89.42, 4.25],
        [93.15, 9.22],
        [96.89, 2.91],
        [100.62, 7.7],
        [104.36, 12.38],
        [108.09, 5.92],
        [111.83, 10.71],
      ],
    ],
    [
      'treble',
      'Cb major',
      [
        [91.35, 9.08],
        [94.76, 3.93],
        [98.16, 10.2],
        [101.57, 5.75],
        [104.97, 12.15],
        [108.38, 7.33],
        [111.78, 13.71],
      ],
    ],
    [
      'bass',
      'C# major',
      [
        [91.31, 36.19],
        [95.04, 41.15],
        [98.78, 34.85],
        [102.51, 39.64],
        [106.25, 44.32],
        [109.98, 37.85],
        [113.72, 42.65],
      ],
    ],
    [
      'bass',
      'Cb major',
      [
        [93.24, 41.01],
        [96.65, 35.86],
        [100.05, 42.14],
        [103.46, 37.68],
        [106.86, 44.09],
        [110.27, 39.27],
        [113.67, 45.65],
      ],
    ],
  ];

  it.each(OLD_SIGNS)(
    'puts the seven signs on the %s staff for %s on the lines and spaces of the first version',
    (clef, keyName, old) => {
      const signs = signatureSigns(keyNamed(keyName), clef);

      expect(signs).toHaveLength(7);
      signs.forEach((sign, index) => {
        const [, oldY] = old[index] ?? [Number.NaN, Number.NaN];
        // Up and down is what makes a sign belong to a note: within a quarter of a step.
        expect(Math.abs(sign.y - oldY)).toBeLessThan(0.45);
      });
    },
  );

  it('writes flats for a flat key, the same signs on both staves, two steps lower in the bass', () => {
    const treble = signatureSigns(keyNamed('Eb major'), 'treble');
    const bass = signatureSigns(keyNamed('Eb major'), 'bass');

    expect(treble.map((sign) => sign.glyph)).toEqual([FLAT, FLAT, FLAT]);
    expect(bass.map((sign) => sign.x)).toEqual(treble.map((sign) => sign.x));
    treble.forEach((sign, index) => {
      const lower =
        (bass[index]?.y ?? Number.NaN) - staffY('bass', 0) - (sign.y - staffY('treble', 0));
      expect(lower).toBeCloseTo(staffY('treble', 2) - staffY('treble', 0), 9);
    });
  });

  it('writes the signature of the key for its relative minor too', () => {
    expect(signatureSigns(keyNamed('F# minor'), 'treble')).toEqual(
      signatureSigns(keyNamed('A major'), 'treble'),
    );
  });
});

describe('the note relationships', () => {
  it('has eight boxes in a row, the tonic at both ends', () => {
    const boxes = relationBoxes();

    expect(boxes.map((box) => box.label)).toEqual([
      'I (T)',
      'II',
      'III',
      'IV (S)',
      'V (D)',
      'VI',
      'VII',
      'I (T)',
    ]);
    expect(boxes.map((box) => box.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(boxes.map((box) => box.y)).size).toBe(1);
    boxes.slice(1).forEach((box, index) => {
      expect(box.x).toBeGreaterThan((boxes[index]?.x ?? Number.NaN) + RELATION_BOX_SIZE);
    });
  });

  function notesOf(keyText: string, scaleName: string): string[] {
    const scale = scaleOf(keyNamed(keyText).tonic, scaleName);
    return relationNotes(scale).map((note) => (note === null ? '-' : formatSpelledPitch(note)));
  }

  it('shows the seven notes of a scale and its tonic once more', () => {
    expect(notesOf('D major', 'major')).toEqual(['D', 'E', 'F#', 'G', 'A', 'B', 'C#', 'D']);
    expect(notesOf('C minor', 'minor')).toEqual(['C', 'D', 'Eb', 'F', 'G', 'Ab', 'Bb', 'C']);
  });

  it('leaves the boxes empty on which a pentatonic scale has no note', () => {
    expect(notesOf('D major', 'major pentatonic')).toEqual([
      'D',
      'E',
      'F#',
      '-',
      'A',
      'B',
      '-',
      'D',
    ]);
    expect(notesOf('B minor', 'minor pentatonic')).toEqual([
      'B',
      '-',
      'D',
      'E',
      'F#',
      '-',
      'A',
      'B',
    ]);
  });

  it('shows nothing without a scale', () => {
    expect(relationNotes(null)).toEqual([null, null, null, null, null, null, null, null]);
  });

  it('draws ten arrows: two for a strong pull, one for a weak one', () => {
    const arrows = relationArrows();
    const boxes = relationBoxes();
    const gapOf = (x: number): number => boxes.findLastIndex((box) => box.x <= x) + 1;
    const pulls = arrows.map(
      (arrow) => `${gapOf(arrow.from.x)}${arrow.to.x > arrow.from.x ? '>' : '<'}`,
    );

    // "2<" is an arrow that starts at the second box and points left: the second falls to the tonic.
    expect(pulls).toEqual(['2<', '2<', '2>', '4<', '4<', '4>', '6<', '6<', '7>', '7>']);
    for (const arrow of arrows) {
      expect(arrow.from.y).toBe(arrow.to.y);
      expect(Math.abs(arrow.to.x - arrow.from.x)).toBeCloseTo(6.68, 1);
    }
  });
});
