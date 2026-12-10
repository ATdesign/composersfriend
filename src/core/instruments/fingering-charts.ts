/**
 * The fingering charts the library has, and the way to one by its id.
 */

import { ALTO_SAXOPHONE } from './alto-saxophone.ts';
import { CONCERT_FLUTE } from './concert-flute.ts';
import type { FingeringChart } from './fingering.ts';

/** The charts the library has. */
export const FINGERING_CHARTS: readonly FingeringChart[] = Object.freeze([
  ALTO_SAXOPHONE,
  CONCERT_FLUTE,
]);

/** The chart of the library with the given id, or null when it has none by that name. */
export function fingeringChartNamed(id: string): FingeringChart | null {
  return FINGERING_CHARTS.find((chart) => chart.id === id) ?? null;
}
