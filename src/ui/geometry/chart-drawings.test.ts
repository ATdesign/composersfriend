import { describe, expect, it } from 'vitest';
import {
  ALTO_SAXOPHONE,
  CONCERT_FLUTE,
  FINGERING_CHARTS,
  type FingeringChart,
} from '../../core/index.ts';
import { drawingOf } from './chart-drawings.ts';
import { CONCERT_FLUTE_DRAWING } from './flute-chart-keys.ts';
import { ALTO_SAXOPHONE_DRAWING } from './sax-chart-keys.ts';

/** Every number an outline is made of, in order. */
function numbersIn(d: string): number[] {
  return (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
}

describe('drawingOf', () => {
  it('has a drawing for every chart of the library', () => {
    expect(drawingOf(ALTO_SAXOPHONE)).toBe(ALTO_SAXOPHONE_DRAWING);
    expect(drawingOf(CONCERT_FLUTE)).toBe(CONCERT_FLUTE_DRAWING);
    expect(FINGERING_CHARTS.every((chart) => drawingOf(chart) !== null)).toBe(true);
  });

  it('has none for a chart from elsewhere', () => {
    const other: FingeringChart = { ...CONCERT_FLUTE, id: 'tin-whistle' };

    expect(drawingOf(other)).toBeNull();
  });
});

describe.each(FINGERING_CHARTS)('the drawing of the $instrument', (chart) => {
  const drawing = drawingOf(chart);
  const drawn = new Set(drawing?.keys.map((key) => `${key.hand} ${key.number}`));

  it('draws every key once', () => {
    expect(drawn.size).toBe(drawing?.keys.length);
  });

  it('has every key a fingering of the chart presses', () => {
    for (const [pitch, fingering] of chart.fingerings) {
      for (const key of fingering.left) {
        expect(drawn.has(`left ${key}`), `left ${key}, for note ${pitch}`).toBe(true);
      }
      for (const key of fingering.right) {
        expect(drawn.has(`right ${key}`), `right ${key}, for note ${pitch}`).toBe(true);
      }
    }
  });

  it('lists the left hand first, each hand in the order of its numbers', () => {
    const order = drawing?.keys.map((key) => (key.hand === 'left' ? 0 : 100) + key.number) ?? [];

    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('has a size, and outlines with a width', () => {
    expect(drawing?.width).toBeGreaterThan(0);
    expect(drawing?.height).toBeGreaterThan(0);
    expect(
      [...(drawing?.keys ?? []), ...(drawing?.lines ?? [])].every((part) => part.strokeWidth > 0),
    ).toBe(true);
  });
});

describe('the drawing of the flute', () => {
  it('has the fifteen keys of a flute with a C foot: six for the left hand, nine for the right', () => {
    const hands = CONCERT_FLUTE_DRAWING.keys.map((key) => key.hand);

    expect(hands.filter((each) => each === 'left')).toHaveLength(6);
    expect(hands.filter((each) => each === 'right')).toHaveLength(9);
  });

  it('lies on its side, about three times as wide as high', () => {
    const { width, height } = CONCERT_FLUTE_DRAWING;

    expect(width / height).toBeGreaterThan(3);
    expect(width / height).toBeLessThan(3.5);
  });

  it('draws the six keys under the fingers alike and in one row, the left hand to the left', () => {
    const fingers = CONCERT_FLUTE_DRAWING.keys.filter((key) => key.number <= 3);
    // A finger key is a circle written as two arcs: its start is its left edge, its radius comes next.
    const circles = fingers.map((key) => {
      const [left = 0, middle = 0, radius = 0] = numbersIn(key.d);
      return { hand: key.hand, x: left + radius, y: middle, radius };
    });

    expect(circles).toHaveLength(6);
    expect(new Set(circles.map((circle) => circle.radius)).size).toBe(1);
    expect(new Set(circles.map((circle) => circle.y)).size).toBe(1);
    expect(circles.map((circle) => circle.hand)).toEqual([
      'left',
      'left',
      'left',
      'right',
      'right',
      'right',
    ]);
    const xs = circles.map((circle) => circle.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    // The hands stand apart: the gap between them is wider than the gap between two fingers.
    expect((xs[3] ?? 0) - (xs[2] ?? 0)).toBeGreaterThan((xs[1] ?? 0) - (xs[0] ?? 0));
  });
});
