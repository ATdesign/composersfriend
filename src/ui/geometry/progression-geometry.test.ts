import { describe, expect, it } from 'vitest';
import {
  CHART_BOX_HEIGHT,
  CHART_BOX_WIDTH,
  MAJOR_CHART,
  MINOR_CHART,
  type ProgressionChart,
} from './progression-charts.ts';
import { arrowHead, arrowLineWidth, boxTextPlace, chartOf } from './progression-geometry.ts';

/** The tips of the arrow heads in the first version's drawings, in the order of the arrows. */
const OLD_MAJOR_TIPS: readonly (readonly [number, number])[] = [
  [165.67, 156.53],
  [283.87, 90.03],
  [252.67, 73.97],
  [283.87, 223.03],
  [301.17, 223.03],
  [444.36, 90.03],
  [411.67, 73.53],
  [444.36, 223.03],
  [411.67, 239.53],
  [460.17, 223.03],
  [214.32, 173.03],
  [523.46, 140.03],
  [523.46, 173.03],
  [539.03, 140.03],
  [63.17, 75.59],
];

const OLD_MINOR_TIPS: readonly (readonly [number, number])[] = [
  [312.5, 160.51],
  [430.7, 94.01],
  [399.48, 79.36],
  [430.7, 227.01],
  [448.0, 227.01],
  [591.2, 94.01],
  [558.5, 77.51],
  [591.2, 227.01],
  [558.5, 243.51],
  [607.0, 227.01],
  [361.15, 177.01],
  [670.3, 144.01],
  [670.3, 177.01],
  [685.86, 144.01],
  [209.7, 75.23],
  [161.5, 160.51],
];

describe('the charts', () => {
  it('uses one chart for major keys and another for minor keys', () => {
    expect(chartOf('major')).toBe(MAJOR_CHART);
    expect(chartOf('minor')).toBe(MINOR_CHART);
  });

  it.each([
    ['major', MAJOR_CHART, [1, 1, 2, 3, 4, 5, 6, 7]],
    ['minor', MINOR_CHART, [1, 1, 2, 3, 4, 5, 6, 7, 7]],
  ] as const)(
    'has a box for every degree of a %s key, and the tonic twice',
    (_, chart, degrees) => {
      expect(chart.boxes.map((box) => box.degree).sort()).toEqual(degrees);
      expect(chart.boxes.filter((box) => box.home)).toHaveLength(1);
      expect(chart.boxes.find((box) => box.home)?.degree).toBe(1);
    },
  );

  it.each([
    ['major', MAJOR_CHART],
    ['minor', MINOR_CHART],
  ] as const)('keeps every box and every arrow of the %s chart inside the drawing', (_, chart) => {
    for (const box of chart.boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + CHART_BOX_WIDTH).toBeLessThanOrEqual(chart.width);
      expect(box.y + CHART_BOX_HEIGHT).toBeLessThanOrEqual(chart.height);
    }
    for (const point of chart.arrows.flatMap((arrow) => arrow.points)) {
      expect(point[0]).toBeGreaterThanOrEqual(0);
      expect(point[0]).toBeLessThanOrEqual(chart.width);
      expect(point[1]).toBeGreaterThanOrEqual(0);
      expect(point[1]).toBeLessThanOrEqual(chart.height);
    }
  });

  it('draws no two boxes on top of each other', () => {
    for (const chart of [MAJOR_CHART, MINOR_CHART]) {
      chart.boxes.forEach((box, index) => {
        for (const other of chart.boxes.slice(index + 1)) {
          const apart =
            Math.abs(box.x - other.x) >= CHART_BOX_WIDTH ||
            Math.abs(box.y - other.y) >= CHART_BOX_HEIGHT;
          expect(apart).toBe(true);
        }
      });
    }
  });
});

describe('arrowHead', () => {
  function expectTips(chart: ProgressionChart, old: readonly (readonly [number, number])[]): void {
    expect(chart.arrows).toHaveLength(old.length);
    chart.arrows.forEach((arrow, index) => {
      const tip = arrowHead(arrow)[0];
      const [x, y] = old[index] ?? [Number.NaN, Number.NaN];
      expect(Math.hypot((tip?.x ?? Number.NaN) - x, (tip?.y ?? Number.NaN) - y)).toBeLessThan(0.6);
    });
  }

  it('ends every arrow of the major chart where the first version has its tip', () => {
    expectTips(MAJOR_CHART, OLD_MAJOR_TIPS);
  });

  it('ends every arrow of the minor chart where the first version has its tip', () => {
    expectTips(MINOR_CHART, OLD_MINOR_TIPS);
  });

  it('is a dart of four corners: the tip, two barbs and a notch between them', () => {
    const head = arrowHead({
      weight: 'plain',
      points: [
        [0, 0],
        [100, 0],
      ],
    });

    expect(head).toEqual([
      { x: 108, y: 0 },
      { x: 96, y: -5 },
      { x: 99, y: 0 },
      { x: 96, y: 5 },
    ]);
  });

  it('is larger on a strong arrow, whose line is three times as wide', () => {
    const head = arrowHead({
      weight: 'strong',
      points: [
        [0, 0],
        [0, 100],
      ],
    });

    expect(head[0]).toEqual({ x: 0, y: 110 });
    expect(head[1]?.y).toBeCloseTo(95, 9);
    expect(Math.abs(head[1]?.x ?? 0)).toBeCloseTo(6.25, 9);
    expect(arrowLineWidth('strong')).toBe(3);
    expect(arrowLineWidth('plain')).toBe(1);
    expect(arrowLineWidth('weak')).toBe(1);
  });

  it('points to the right when the line gives no direction', () => {
    expect(arrowHead({ weight: 'plain', points: [[5, 5]] })[0]).toEqual({ x: 13, y: 5 });
    expect(
      arrowHead({
        weight: 'plain',
        points: [
          [5, 5],
          [5, 5],
        ],
      })[0],
    ).toEqual({ x: 13, y: 5 });
    expect(arrowHead({ weight: 'plain', points: [] })[0]).toEqual({ x: 8, y: 0 });
  });
});

describe('boxTextPlace', () => {
  it('centres the text of a box, a little under its middle for the baseline', () => {
    expect(boxTextPlace({ degree: 1, x: 100, y: 50, home: false })).toEqual({ x: 148.5, y: 72 });
  });
});
