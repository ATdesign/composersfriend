import { describe, expect, it } from 'vitest';
import { ALTO_SAXOPHONE } from './alto-saxophone.ts';
import { CONCERT_FLUTE } from './concert-flute.ts';
import { FINGERING_CHARTS, fingeringChartNamed } from './fingering-charts.ts';

describe('the charts of the library', () => {
  it('are those of the alto saxophone and of the concert flute', () => {
    expect(FINGERING_CHARTS).toEqual([ALTO_SAXOPHONE, CONCERT_FLUTE]);
  });

  it('each have an id of their own, in small letters and hyphens', () => {
    const ids = FINGERING_CHARTS.map((chart) => chart.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[a-z]+(-[a-z]+)*$/.test(id))).toBe(true);
  });

  it('are found by their id', () => {
    expect(fingeringChartNamed('alto-saxophone')).toBe(ALTO_SAXOPHONE);
    expect(fingeringChartNamed('concert-flute')).toBe(CONCERT_FLUTE);
  });

  it('are not found by any other name', () => {
    expect(fingeringChartNamed('Concert flute')).toBeNull();
    expect(fingeringChartNamed('')).toBeNull();
    expect(fingeringChartNamed('kazoo')).toBeNull();
  });
});
