/**
 * The keys of the concert flute as the fingering chart draws them.
 *
 * The flute lies as most published charts show it and as its player sees it:
 * the head joint is off to the left, the left hand comes first and the foot
 * joint is at the right end. The six keys under the fingers are the large
 * circles; a short line parts the hands. The thumb's two keys lie below the
 * left hand, the B flat lever nearer the head; the G sharp lever stands up
 * after the third finger. The two trill keys lie below, between the fingers
 * of the right hand, and the side B flat lever before its first finger. The
 * foot has the E flat key, the low C sharp key and, above that, the C roller.
 *
 * The drawing was made for this library, with a C foot. Each key has the
 * number the chart in the core names it with (see concert-flute.ts there).
 */

import type { ChartDrawing, ChartKey, ChartLine } from './chart-drawing.ts';

const WIDTH = 273;
const HEIGHT = 84;
const STROKE_WIDTH = 1.6;
const IN_PLACE = [1, 0, 0, 1, 0, 0] as const;

/** The keys, the left hand first, each hand in the order of its numbers. */
const KEYS: readonly ChartKey[] = [
  // The left hand's first finger.
  {
    hand: 'left',
    number: 1,
    d: 'M4 43A13 13 0 1 0 30 43A13 13 0 1 0 4 43Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The left hand's second finger.
  {
    hand: 'left',
    number: 2,
    d: 'M35 43A13 13 0 1 0 61 43A13 13 0 1 0 35 43Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The left hand's third finger.
  {
    hand: 'left',
    number: 3,
    d: 'M66 43A13 13 0 1 0 92 43A13 13 0 1 0 66 43Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The left hand's G sharp lever.
  {
    hand: 'left',
    number: 4,
    d: 'M90.5 27.93L91 10.79A7 7 0 1 1 103.99 14.62L95.14 29.29A2.5 2.5 0 0 1 90.5 27.93Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The left hand's thumb key.
  {
    hand: 'left',
    number: 5,
    d: 'M33.5 70.5A10 8 0 1 0 53.5 70.5A10 8 0 1 0 33.5 70.5Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The left hand's thumb B flat lever.
  {
    hand: 'left',
    number: 6,
    d: 'M22 61.5H26A2.5 2.5 0 0 1 28.5 64V77A2.5 2.5 0 0 1 26 79.5H22A2.5 2.5 0 0 1 19.5 77V64A2.5 2.5 0 0 1 22 61.5Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's first finger.
  {
    hand: 'right',
    number: 1,
    d: 'M126 43A13 13 0 1 0 152 43A13 13 0 1 0 126 43Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's second finger.
  {
    hand: 'right',
    number: 2,
    d: 'M157 43A13 13 0 1 0 183 43A13 13 0 1 0 157 43Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's third finger.
  {
    hand: 'right',
    number: 3,
    d: 'M188 43A13 13 0 1 0 214 43A13 13 0 1 0 188 43Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's E flat key.
  {
    hand: 'right',
    number: 4,
    d: 'M239.52 29.31A3 3 0 0 1 245 30.83L245.99 48.5A9 9 0 1 1 229.56 43.93Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's low C sharp key.
  {
    hand: 'right',
    number: 5,
    d: 'M253 42H267A2 2 0 0 1 269 44V49A9 9 0 0 1 251 49V44A2 2 0 0 1 253 42Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's low C roller.
  {
    hand: 'right',
    number: 6,
    d: 'M253.5 28H266.5A2.5 2.5 0 0 1 269 30.5V34.5A2.5 2.5 0 0 1 266.5 37H253.5A2.5 2.5 0 0 1 251 34.5V30.5A2.5 2.5 0 0 1 253.5 28Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's first trill key.
  {
    hand: 'right',
    number: 7,
    d: 'M150.5 61A4 7 0 1 0 158.5 61A4 7 0 1 0 150.5 61Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's second trill key.
  {
    hand: 'right',
    number: 8,
    d: 'M181.5 61A4 7 0 1 0 189.5 61A4 7 0 1 0 181.5 61Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
  // The right hand's side B flat lever.
  {
    hand: 'right',
    number: 9,
    d: 'M123.08 56.93A2.2 2.2 0 0 1 127.2 58.11L126.49 72.27A5.5 5.5 0 1 1 116.19 69.33Z',
    matrix: IN_PLACE,
    strokeWidth: STROKE_WIDTH,
  },
];

const LINES: readonly ChartLine[] = [
  // The gap between the hands.
  { d: 'M111.5 27V59', matrix: IN_PLACE, strokeWidth: STROKE_WIDTH },
];

/** The drawing of the concert flute's keys. */
export const CONCERT_FLUTE_DRAWING: ChartDrawing = Object.freeze({
  width: WIDTH,
  height: HEIGHT,
  keys: KEYS,
  lines: LINES,
});
