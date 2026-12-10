/**
 * The two maps of chord progressions: where each box lies and where each
 * arrow runs.
 *
 * The positions are those of the first version's drawings
 * (svg/major_chord_progressions.svg and svg/minor_chord_progressions.svg),
 * read out by a script. They were placed by hand in a graph editor and follow
 * no rule, so they are kept as a table. An arrow is the line only: its head is
 * worked out in progression-geometry.ts. One line of the minor chart, from VII
 * to III, is 1.3 longer than in the drawing, so that its head reaches its box
 * as every other head does.
 */

/** How strongly one chord leads to the next: drawn dashed, plain or heavy. */
export type ArrowWeight = 'weak' | 'plain' | 'strong';

/** A box for the chord on one degree of the key. Its top left corner is given. */
export interface ChartBox {
  /** 1 for the tonic, up to 7. */
  readonly degree: number;
  readonly x: number;
  readonly y: number;
  /** True for the box that stands apart: the tonic, from which any chord may follow. */
  readonly home: boolean;
}

/** The line of an arrow, from its start to where its head begins. */
export interface ChartArrow {
  readonly weight: ArrowWeight;
  readonly points: readonly (readonly [x: number, y: number])[];
}

export interface ProgressionChart {
  readonly width: number;
  readonly height: number;
  readonly boxes: readonly ChartBox[];
  readonly arrows: readonly ChartArrow[];
  /** Where the words "To any chord" start, on their baseline. */
  readonly caption: { readonly x: number; readonly y: number };
}

/** Every box has this size. */
export const CHART_BOX_WIDTH = 97;
export const CHART_BOX_HEIGHT = 33;

/** The map for a major key. */
export const MAJOR_CHART: ProgressionChart = {
  width: 598.2,
  height: 300.4,
  boxes: [
    { degree: 3, x: 14.7, y: 140.0, home: false },
    { degree: 6, x: 165.7, y: 140.0, home: false },
    { degree: 4, x: 252.7, y: 57.0, home: false },
    { degree: 2, x: 252.7, y: 223.0, home: false },
    { degree: 7, x: 411.7, y: 57.0, home: false },
    { degree: 5, x: 411.7, y: 223.0, home: false },
    { degree: 1, x: 14.7, y: 15.7, home: true },
    { degree: 1, x: 490.7, y: 140.0, home: false },
  ],
  arrows: [
    {
      weight: 'weak',
      points: [
        [111.7, 156.5],
        [157.7, 156.5],
      ],
    },
    {
      weight: 'plain',
      points: [
        [231.5, 140.0],
        [278.1, 95.5],
      ],
    },
    {
      weight: 'plain',
      points: [
        [86.3, 140.0],
        [101.5, 129.1],
        [131.9, 108.5],
        [156.9, 93.8],
        [179.5, 83.9],
        [202.5, 77.9],
        [228.5, 74.8],
        [244.7, 74.2],
      ],
    },
    {
      weight: 'strong',
      points: [
        [231.5, 173.0],
        [276.6, 216.1],
      ],
    },
    {
      weight: 'weak',
      points: [
        [301.2, 90.0],
        [301.2, 215.0],
      ],
    },
    {
      weight: 'weak',
      points: [
        [317.0, 223.0],
        [438.8, 95.8],
      ],
    },
    {
      weight: 'weak',
      points: [
        [349.7, 73.5],
        [403.7, 73.5],
      ],
    },
    {
      weight: 'strong',
      points: [
        [317.0, 90.0],
        [437.4, 215.8],
      ],
    },
    {
      weight: 'strong',
      points: [
        [349.7, 239.5],
        [401.7, 239.5],
      ],
    },
    {
      weight: 'plain',
      points: [
        [460.2, 90.0],
        [460.2, 215.0],
      ],
    },
    {
      weight: 'weak',
      points: [
        [404.1, 254.8],
        [385.8, 260.9],
        [322.3, 280.0],
        [297.4, 285.9],
        [276.7, 289.2],
        [259.8, 289.9],
        [246.2, 287.8],
        [235.6, 282.7],
        [227.7, 274.6],
        [222.0, 263.4],
        [218.2, 249.0],
        [215.9, 231.2],
        [214.7, 209.9],
        [214.4, 181.0],
      ],
    },
    {
      weight: 'strong',
      points: [
        [475.9, 90.0],
        [516.6, 132.8],
      ],
    },
    {
      weight: 'strong',
      points: [
        [475.9, 223.0],
        [516.6, 180.3],
      ],
    },
    {
      weight: 'plain',
      points: [
        [349.2, 57.0],
        [379.7, 46.5],
        [438.8, 28.3],
        [461.8, 22.7],
        [481.1, 19.7],
        [496.8, 19.4],
        [509.4, 21.8],
        [519.2, 27.2],
        [526.6, 35.6],
        [531.9, 47.2],
        [535.5, 62.0],
        [537.6, 80.2],
        [538.7, 102.0],
        [539.0, 132.0],
      ],
    },
    {
      weight: 'plain',
      points: [
        [63.5, 49.7],
        [63.5, 67.6],
      ],
    },
  ],
  caption: { x: 10.0, y: 91.4 },
};

/** The map for a minor key. */
export const MINOR_CHART: ProgressionChart = {
  width: 745.0,
  height: 304.4,
  boxes: [
    { degree: 6, x: 312.5, y: 144.0, home: false },
    { degree: 4, x: 399.5, y: 61.0, home: false },
    { degree: 2, x: 399.5, y: 227.0, home: false },
    { degree: 7, x: 10.4, y: 144.0, home: false },
    { degree: 5, x: 558.5, y: 227.0, home: false },
    { degree: 1, x: 161.2, y: 15.5, home: true },
    { degree: 1, x: 637.5, y: 144.0, home: false },
    { degree: 3, x: 161.5, y: 144.0, home: false },
    { degree: 7, x: 559.2, y: 61.0, home: false },
  ],
  arrows: [
    {
      weight: 'strong',
      points: [
        [258.5, 160.5],
        [302.5, 160.5],
      ],
    },
    {
      weight: 'plain',
      points: [
        [378.3, 144.0],
        [424.9, 99.5],
      ],
    },
    {
      weight: 'weak',
      points: [
        [234.1, 144.0],
        [262.1, 124.9],
        [285.7, 110.6],
        [310.0, 98.8],
        [336.6, 89.6],
        [367.4, 82.9],
        [391.5, 80.2],
      ],
    },
    {
      weight: 'strong',
      points: [
        [378.3, 177.0],
        [423.5, 220.1],
      ],
    },
    {
      weight: 'weak',
      points: [
        [448.0, 94.0],
        [448.0, 219.0],
      ],
    },
    {
      weight: 'weak',
      points: [
        [463.8, 227.0],
        [585.7, 99.8],
      ],
    },
    {
      weight: 'weak',
      points: [
        [496.5, 77.5],
        [550.5, 77.5],
      ],
    },
    {
      weight: 'strong',
      points: [
        [463.8, 94.0],
        [584.3, 219.8],
      ],
    },
    {
      weight: 'strong',
      points: [
        [496.5, 243.5],
        [548.5, 243.5],
      ],
    },
    {
      weight: 'plain',
      points: [
        [607.0, 94.0],
        [607.0, 219.0],
      ],
    },
    {
      weight: 'plain',
      points: [
        [550.9, 258.8],
        [532.7, 264.8],
        [469.1, 283.9],
        [444.3, 289.9],
        [423.6, 293.2],
        [406.6, 293.9],
        [393.0, 291.7],
        [382.5, 286.7],
        [374.5, 278.6],
        [368.8, 267.4],
        [365.0, 253.0],
        [362.7, 235.2],
        [361.5, 213.9],
        [361.2, 185.0],
      ],
    },
    {
      weight: 'strong',
      points: [
        [622.7, 94.0],
        [663.4, 136.8],
      ],
    },
    {
      weight: 'strong',
      points: [
        [622.7, 227.0],
        [663.4, 184.2],
      ],
    },
    {
      weight: 'plain',
      points: [
        [496.0, 61.0],
        [526.6, 50.5],
        [585.6, 32.3],
        [608.7, 26.7],
        [627.9, 23.7],
        [643.6, 23.4],
        [656.2, 25.8],
        [666.1, 31.2],
        [673.5, 39.6],
        [678.7, 51.1],
        [682.3, 66.0],
        [684.4, 84.2],
        [685.5, 106.0],
        [685.8, 136.0],
      ],
    },
    {
      weight: 'plain',
      points: [
        [209.7, 49.3],
        [209.7, 67.2],
      ],
    },
    {
      weight: 'strong',
      points: [
        [107.4, 160.5],
        [151.5, 160.5],
      ],
    },
  ],
  caption: { x: 155.9, y: 92.3 },
};
