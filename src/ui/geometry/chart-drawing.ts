/**
 * What a drawing of an instrument's keys is made of, for the fingering chart.
 *
 * Every instrument has a table of this shape: the outline of each key a
 * fingering can press, by the hand and the number the instrument's fingering
 * chart names it with, and the few lines that are not keys.
 */

/** One key: the hand that presses it, its number within the hand, and its outline. */
export interface ChartKey {
  readonly hand: 'left' | 'right';
  readonly number: number;
  /** SVG path data. */
  readonly d: string;
  /** The six numbers of an SVG matrix() that puts the path in place. */
  readonly matrix: readonly [number, number, number, number, number, number];
  /** The width of the outline, in the units of the path before the matrix. */
  readonly strokeWidth: number;
}

/** A line of a drawing that is no key. */
export type ChartLine = Omit<ChartKey, 'hand' | 'number'>;

/** The drawing of one instrument's keys. Lengths are in its own units. */
export interface ChartDrawing {
  readonly width: number;
  readonly height: number;
  /** The keys, the left hand first, each hand in the order of its numbers. */
  readonly keys: readonly ChartKey[];
  readonly lines: readonly ChartLine[];
}
