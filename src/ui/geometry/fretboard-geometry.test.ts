import { describe, expect, it } from 'vitest';
import { createFretboard, type Fretboard, parseTuning } from '../../core/index.ts';
import {
  DEFAULT_STRING_SPACING,
  fretboardDrawing,
  fretCentre,
  fretNearest,
  fretWidth,
  markerPlaces,
  stringGauge,
} from './fretboard-geometry.ts';

function fretboardOf(tuningText: string, fretCount?: number): Fretboard {
  const tuning = parseTuning(tuningText);
  if (!tuning.ok) {
    throw new Error(`the test asked for a tuning that cannot be read: ${tuning.message}`);
  }
  return createFretboard(tuning.value, fretCount);
}

const GUITAR = 'E2A2D3G3B3E4';
const BASS = 'E1A1D2G2';

describe('fretWidth', () => {
  it('gives the widths of the first version: 63 shrinking by a fixed share per fret, in whole units', () => {
    expect(Array.from({ length: 20 }, (_, index) => fretWidth(index + 1))).toEqual([
      59, 55, 51, 48, 45, 42, 39, 37, 34, 32, 30, 28, 26, 25, 23, 22, 20, 19, 18, 16,
    ]);
  });

  it('makes the nut a third of the first fret', () => {
    expect(fretWidth(0)).toBe(21);
  });
});

describe('stringGauge', () => {
  it('draws a string thicker the lower it sounds, as the first version did', () => {
    const widths = [40, 45, 50, 55, 59, 64].map((note) => stringGauge(note).width);
    expect(widths).toEqual([4, 3, 2, 2, 1, 1]);
    expect([28, 33, 38, 43].map((note) => stringGauge(note).width)).toEqual([6, 5, 4, 3]);
  });

  it('keeps the width between one and eight units for any note', () => {
    expect(stringGauge(12).width).toBe(8);
    expect(stringGauge(23).width).toBe(8);
    expect(stringGauge(108).width).toBe(1);
  });

  it('marks the D string of a guitar in standard tuning as wound, and the G string as plain (UI-21)', () => {
    const wound = [40, 45, 50, 55, 59, 64].map((note) => stringGauge(note).wound);
    expect(wound).toEqual([true, true, true, false, false, false]);
  });

  it('marks every string of a bass as wound, the high C of a five-string included', () => {
    expect([23, 28, 33, 38, 43, 48].every((note) => stringGauge(note).wound)).toBe(true);
  });
});

describe('fretboardDrawing', () => {
  it('has the size of the first version for a guitar with twenty frets', () => {
    const drawing = fretboardDrawing(fretboardOf(GUITAR));

    expect(drawing.width).toBe(711);
    expect(drawing.nut).toEqual({ x: 10, y: 10, width: 21, height: 7 * DEFAULT_STRING_SPACING });
    expect(drawing.frets).toHaveLength(20);
    expect(drawing.frets[0]).toEqual({ x: 32, y: 10, width: 59, height: 154 });
    expect(drawing.stringsFrom).toBe(10);
    expect(drawing.stringsTo).toBe(701);
  });

  it('sets the frets side by side after the nut', () => {
    const { frets } = fretboardDrawing(fretboardOf(GUITAR));

    frets.slice(1).forEach((box, index) => {
      const before = frets[index];
      expect(box.x).toBe((before?.x ?? Number.NaN) + (before?.width ?? Number.NaN));
    });
  });

  it('is no higher than the board and its slider need (UI-06)', () => {
    const drawing = fretboardDrawing(fretboardOf(GUITAR));
    const boardBottom = drawing.nut.y + drawing.nut.height;

    expect(drawing.sliderY).toBeGreaterThan(boardBottom);
    expect(drawing.height).toBeLessThan(boardBottom + 30);
  });

  it('puts the highest string at the top and the lowest at the bottom, evenly spaced', () => {
    const { strings } = fretboardDrawing(fretboardOf(GUITAR));

    expect(strings.map((line) => line.string)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(strings.map((line) => line.y)).toEqual([142, 120, 98, 76, 54, 32]);
    expect(strings.map((line) => line.wound)).toEqual([true, true, true, false, false, false]);
  });

  it('spaces the strings as asked, and makes the board as high as they need', () => {
    const drawing = fretboardDrawing(fretboardOf(BASS, 16), { stringSpacing: 27 });

    expect(drawing.strings.map((line) => line.y)).toEqual([118, 91, 64, 37]);
    expect(drawing.nut.height).toBe(135);
    expect(drawing.frets).toHaveLength(16);
  });

  it('makes a marker as wide as the narrowest fret, so that markers never overlap', () => {
    expect(fretboardDrawing(fretboardOf(GUITAR)).markerSize).toBe(16);
    expect(fretboardDrawing(fretboardOf(GUITAR, 12)).markerSize).toBe(21);
    expect(fretboardDrawing(fretboardOf(GUITAR, 24)).markerSize).toBe(13);
  });

  it('draws one dot at frets 3, 5, 7 and 9 of each octave and two at the octave', () => {
    const drawing = fretboardDrawing(fretboardOf(GUITAR));
    const dotsAt = (fret: number) =>
      drawing.inlays.filter((dot) => dot.x === fretCentre(drawing, fret)).map((dot) => dot.y);

    for (const fret of [3, 5, 7, 9, 15, 17, 19]) {
      expect(dotsAt(fret)).toEqual([87]);
    }
    expect(dotsAt(12)).toEqual([65, 109]);
    expect(drawing.inlays).toHaveLength(9);
    expect(dotsAt(1)).toEqual([]);
  });

  it('draws the shortest board the core allows: a nut and one fret', () => {
    const drawing = fretboardDrawing(fretboardOf(GUITAR, 1));

    expect(drawing.frets).toHaveLength(1);
    expect(drawing.markerSize).toBe(21);
    expect(drawing.inlays).toEqual([]);
    expect(drawing.width).toBe(10 + 21 + 1 + 59 + 10);
  });
});

describe('places on the drawing', () => {
  const drawing = fretboardDrawing(fretboardOf(GUITAR));

  it('finds the middle of the nut and of every fret, and stays on the board for any number', () => {
    expect(fretCentre(drawing, 0)).toBe(20.5);
    expect(fretCentre(drawing, 1)).toBe(61.5);
    expect(fretCentre(drawing, 20)).toBe(693);
    expect(fretCentre(drawing, 21)).toBe(693);
    expect(fretCentre(drawing, -1)).toBe(20.5);
  });

  it('finds the fret nearest to a point, for a slider handle dragged there', () => {
    expect(fretNearest(drawing, -50)).toBe(0);
    expect(fretNearest(drawing, 20)).toBe(0);
    expect(fretNearest(drawing, 60)).toBe(1);
    expect(fretNearest(drawing, 92)).toBe(2);
    expect(fretNearest(drawing, 5000)).toBe(20);
  });

  it('has a place for a marker at every string and fret, centred on both', () => {
    const places = markerPlaces(drawing);

    expect(places).toHaveLength(6 * 21);
    expect(places[0]).toEqual({
      string: 0,
      fret: 0,
      box: { x: 12.5, y: 134, width: 16, height: 16 },
    });
    expect(places.find((place) => place.string === 5 && place.fret === 1)?.box).toEqual({
      x: 53.5,
      y: 24,
      width: 16,
      height: 16,
    });
    expect(places.at(-1)).toMatchObject({ string: 5, fret: 20 });
  });
});
