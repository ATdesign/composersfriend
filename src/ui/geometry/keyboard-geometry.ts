/**
 * Where everything of a piano keyboard is drawn.
 *
 * The core lays the keys out in widths of a white key; this file turns that
 * into the lengths of the drawing. A unit is a pixel of the first version's
 * keyboard, whose proportions are kept: a white key of 25 by 120, a black key
 * five eighths as long, a square marker near the lower end of each key, and a
 * line of octave names underneath.
 */

import {
  isBlackKey,
  type KeyboardRange,
  keyboardLayout,
  type MidiNote,
  octaveOf,
  pitchClassOf,
} from '../../core/index.ts';

export const WHITE_KEY_WIDTH = 25;
export const WHITE_KEY_HEIGHT = 120;
export const BLACK_KEY_HEIGHT = 75;
/** The side of the square that marks a note. It is wider than a black key, as in the first version. */
export const KEY_MARKER_SIZE = 15;
/** The height of the line of octave names under the keys. */
const NAME_LINE_HEIGHT = 20;
/** Room for the outline of the outermost keys. */
const EDGE = 1;
/** How far above the lower end of a white key, and of a black key, its marker starts. */
const WHITE_MARKER_RISE = 19;
const BLACK_MARKER_RISE = 18;

/** A rectangle of a drawing. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** One key: its own outline and the square that marks its note. */
export interface KeyShape {
  readonly pitch: MidiNote;
  readonly color: 'white' | 'black';
  readonly key: Box;
  readonly marker: Box;
}

/** The name of an octave, written under its C. */
export interface OctaveName {
  readonly text: string;
  /** Where the text starts, on its baseline. */
  readonly x: number;
  readonly y: number;
}

export interface KeyboardDrawing {
  /** The size of the whole drawing. */
  readonly width: number;
  readonly height: number;
  /** The keys in painting order: every white key, then every black key on top. */
  readonly keys: readonly KeyShape[];
  readonly octaveNames: readonly OctaveName[];
}

function markerOf(key: Box, color: 'white' | 'black'): Box {
  const rise = color === 'white' ? WHITE_MARKER_RISE : BLACK_MARKER_RISE;
  return {
    x: key.x + (key.width - KEY_MARKER_SIZE) / 2,
    y: key.y + key.height - rise,
    width: KEY_MARKER_SIZE,
    height: KEY_MARKER_SIZE,
  };
}

/** The drawing of a keyboard over the given range. */
export function keyboardDrawing(range: KeyboardRange): KeyboardDrawing {
  const layout = keyboardLayout(range);
  const shapes: KeyShape[] = layout.keys.map((placed) => {
    const key: Box = {
      x: EDGE + placed.left * WHITE_KEY_WIDTH,
      y: 0,
      width: placed.width * WHITE_KEY_WIDTH,
      height: placed.color === 'white' ? WHITE_KEY_HEIGHT : BLACK_KEY_HEIGHT,
    };
    return { pitch: placed.pitch, color: placed.color, key, marker: markerOf(key, placed.color) };
  });
  const height = WHITE_KEY_HEIGHT + NAME_LINE_HEIGHT;
  const octaveNames = shapes
    .filter((shape) => pitchClassOf(shape.pitch) === 0)
    .map((shape) => ({ text: `C${octaveOf(shape.pitch)}`, x: shape.key.x + 2, y: height - 4 }));

  return {
    width: layout.width * WHITE_KEY_WIDTH + 2 * EDGE,
    height: height + EDGE,
    keys: [
      ...shapes.filter((shape) => !isBlackKey(shape.pitch)),
      ...shapes.filter((shape) => isBlackKey(shape.pitch)),
    ],
    octaveNames,
  };
}
