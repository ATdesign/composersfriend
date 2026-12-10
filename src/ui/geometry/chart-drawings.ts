/**
 * The drawings of the keys the library has, one for each fingering chart of
 * the core. A chart is a matter of music and lives there; its drawing is a
 * matter of the screen and lives here. They meet by the chart's id.
 */

import { ALTO_SAXOPHONE, CONCERT_FLUTE, type FingeringChart } from '../../core/index.ts';
import type { ChartDrawing } from './chart-drawing.ts';
import { CONCERT_FLUTE_DRAWING } from './flute-chart-keys.ts';
import { ALTO_SAXOPHONE_DRAWING } from './sax-chart-keys.ts';

const DRAWINGS: ReadonlyMap<string, ChartDrawing> = new Map([
  [ALTO_SAXOPHONE.id, ALTO_SAXOPHONE_DRAWING],
  [CONCERT_FLUTE.id, CONCERT_FLUTE_DRAWING],
]);

/** The library's drawing of the keys a chart names, or null when it has none for that instrument. */
export function drawingOf(chart: FingeringChart): ChartDrawing | null {
  return DRAWINGS.get(chart.id) ?? null;
}
