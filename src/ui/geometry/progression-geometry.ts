/**
 * What the map of chord progressions draws beyond its table of positions:
 * which chart a key uses, the head of every arrow, and where the text of a
 * box stands.
 */

import type { KeyMode } from '../../core/index.ts';
import type { Point } from './circle-geometry.ts';
import {
  type ArrowWeight,
  CHART_BOX_HEIGHT,
  CHART_BOX_WIDTH,
  type ChartArrow,
  type ChartBox,
  MAJOR_CHART,
  MINOR_CHART,
  type ProgressionChart,
} from './progression-charts.ts';

/** The chart for a mode. */
export function chartOf(mode: KeyMode): ProgressionChart {
  return mode === 'major' ? MAJOR_CHART : MINOR_CHART;
}

/** The measures of an arrow's head: how long it is, half its width, and how deep the notch in its back. */
interface HeadShape {
  /** How far beyond the end of the line the tip lies. */
  readonly reach: number;
  readonly length: number;
  readonly halfWidth: number;
  readonly notch: number;
  readonly lineWidth: number;
}

const PLAIN_HEAD: HeadShape = { reach: 8, length: 12, halfWidth: 5, notch: 9, lineWidth: 1 };
const HEAD_SHAPES: Readonly<Record<ArrowWeight, HeadShape>> = Object.freeze({
  weak: PLAIN_HEAD,
  plain: PLAIN_HEAD,
  strong: { reach: 10, length: 15, halfWidth: 6.25, notch: 11.25, lineWidth: 3 },
});

/** The width of an arrow's line. */
export function arrowLineWidth(weight: ArrowWeight): number {
  return HEAD_SHAPES[weight].lineWidth;
}

/** The direction of the last stretch of a line of points, as a vector of length 1; to the right for a single point. */
function lastDirection(points: ChartArrow['points']): Point {
  const [end, before] = [points.at(-1), points.at(-2)];
  if (end === undefined || before === undefined) {
    return { x: 1, y: 0 };
  }
  const [dx, dy] = [end[0] - before[0], end[1] - before[1]];
  const length = Math.hypot(dx, dy);
  return length === 0 ? { x: 1, y: 0 } : { x: dx / length, y: dy / length };
}

/**
 * The head of an arrow: four corners, starting at the tip. The tip lies a
 * little beyond the end of the line, in the line's last direction, which is
 * where the box it points at begins.
 */
export function arrowHead(arrow: ChartArrow): readonly Point[] {
  const shape = HEAD_SHAPES[arrow.weight];
  const along = lastDirection(arrow.points);
  const across: Point = { x: -along.y, y: along.x };
  const end = arrow.points.at(-1) ?? [0, 0];
  const tip: Point = { x: end[0] + along.x * shape.reach, y: end[1] + along.y * shape.reach };
  const back = (distance: number, side: number): Point => ({
    x: tip.x - along.x * distance + across.x * side,
    y: tip.y - along.y * distance + across.y * side,
  });
  return [
    tip,
    back(shape.length, -shape.halfWidth),
    back(shape.notch, 0),
    back(shape.length, shape.halfWidth),
  ];
}

/** The middle of a box, where its text is centred, and the baseline of that text. */
export function boxTextPlace(box: ChartBox): Point {
  return { x: box.x + CHART_BOX_WIDTH / 2, y: box.y + CHART_BOX_HEIGHT / 2 + 5.5 };
}
