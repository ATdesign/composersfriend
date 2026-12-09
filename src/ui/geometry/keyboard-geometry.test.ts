import { describe, expect, it } from 'vitest';
import { parseKeyboardRange } from '../../core/index.ts';
import {
  BLACK_KEY_HEIGHT,
  KEY_MARKER_SIZE,
  type KeyboardDrawing,
  keyboardDrawing,
  WHITE_KEY_HEIGHT,
  WHITE_KEY_WIDTH,
} from './keyboard-geometry.ts';

function drawingOf(text: string): KeyboardDrawing {
  const range = parseKeyboardRange(text);
  if (!range.ok) {
    throw new Error(`the test asked for a range that cannot be read: ${range.message}`);
  }
  return keyboardDrawing(range.value);
}

describe('keyboardDrawing', () => {
  it('draws every key of the range, the white ones first so that the black ones lie on top', () => {
    const drawing = drawingOf('C4-C5');

    expect(drawing.keys.map((shape) => shape.pitch)).toEqual([
      60, 62, 64, 65, 67, 69, 71, 72, 61, 63, 66, 68, 70,
    ]);
    expect(drawing.keys.slice(0, 8).every((shape) => shape.color === 'white')).toBe(true);
    expect(drawing.keys.slice(8).every((shape) => shape.color === 'black')).toBe(true);
  });

  it('is as wide as its white keys, with room for the outline, and as high as keys and names', () => {
    const drawing = drawingOf('C2-C6');

    expect(drawing.width).toBe(29 * WHITE_KEY_WIDTH + 2);
    expect(drawing.height).toBe(WHITE_KEY_HEIGHT + 20 + 1);
  });

  it('sets the white keys side by side from the left edge', () => {
    const whites = drawingOf('C4-C5').keys.filter((shape) => shape.color === 'white');

    expect(whites.map((shape) => shape.key.x)).toEqual([1, 26, 51, 76, 101, 126, 151, 176]);
    for (const shape of whites) {
      expect(shape.key).toMatchObject({ y: 0, width: WHITE_KEY_WIDTH, height: WHITE_KEY_HEIGHT });
    }
  });

  it('centres each black key on the line between its neighbours, half as wide and five eighths as long', () => {
    const drawing = drawingOf('C4-C5');
    const cSharp = drawing.keys.find((shape) => shape.pitch === 61);

    expect(cSharp?.key).toEqual({ x: 1 + 25 - 6.25, y: 0, width: 12.5, height: BLACK_KEY_HEIGHT });
    expect(BLACK_KEY_HEIGHT).toBe((WHITE_KEY_HEIGHT * 5) / 8);
  });

  it('puts a square marker near the lower end of every key, centred on it', () => {
    const drawing = drawingOf('C4-C5');
    for (const shape of drawing.keys) {
      expect(shape.marker.width).toBe(KEY_MARKER_SIZE);
      expect(shape.marker.height).toBe(KEY_MARKER_SIZE);
      expect(shape.marker.x + KEY_MARKER_SIZE / 2).toBeCloseTo(
        shape.key.x + shape.key.width / 2,
        9,
      );
      expect(shape.marker.y + KEY_MARKER_SIZE).toBeLessThanOrEqual(shape.key.height);
      expect(shape.marker.y).toBeGreaterThan(shape.key.height / 2);
    }
  });

  it('names each octave under its C', () => {
    const drawing = drawingOf('A1-D4');

    expect(drawing.octaveNames.map((name) => name.text)).toEqual(['C2', 'C3', 'C4']);
    const c3 = drawing.keys.find((shape) => shape.pitch === 48);
    expect(drawing.octaveNames[1]?.x).toBe((c3?.key.x ?? Number.NaN) + 2);
    for (const name of drawing.octaveNames) {
      expect(name.y).toBeGreaterThan(WHITE_KEY_HEIGHT);
      expect(name.y).toBeLessThan(drawing.height);
    }
  });

  it('fits a range that starts and ends on a black key inside its width', () => {
    const drawing = drawingOf('C#4-A#4');

    for (const shape of drawing.keys) {
      expect(shape.key.x).toBeGreaterThanOrEqual(1);
      expect(shape.key.x + shape.key.width).toBeLessThanOrEqual(drawing.width - 1 + 1e-9);
    }
  });

  it('draws a keyboard of one key', () => {
    const drawing = drawingOf('C4-C4');

    expect(drawing.keys).toHaveLength(1);
    expect(drawing.width).toBe(WHITE_KEY_WIDTH + 2);
  });
});
