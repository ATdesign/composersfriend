/**
 * Where everything of a fretboard is drawn.
 *
 * The core knows which note lies where; this file knows the lengths. A unit is
 * a pixel of the first version's fretboard, whose proportions are kept: the
 * first fret 63 wide and every next one a little narrower, the nut a third of
 * the first fret, strings drawn thicker the lower they sound, and under the
 * board a slider with two handles for the stretch of frets a hand covers.
 */

import { type Fretboard, fretInlay, type MidiNote } from '../../core/index.ts';
import type { Box } from './keyboard-geometry.ts';

/** The width of the first fret. */
const FIRST_FRET_WIDTH = 63;
/** How much narrower each fret is than the one before it, as the exponent of a decay. */
const FRET_NARROWING = 0.0655;
/** The empty margin left of the nut and above the board. */
const MARGIN = 10;
/** The gap between the nut and the first fret. */
const NUT_GAP = 1;
export const DEFAULT_STRING_SPACING = 22;
const INLAY_RADIUS = 3;

/** How far below the board the slider's line runs, and the room its handles need. */
const SLIDER_OFFSET = 9;
export const SLIDER_HANDLE_WIDTH = 16;
export const SLIDER_HANDLE_HEIGHT = 14;

/** The thinnest and the thickest a string is drawn. */
const MIN_STRING_WIDTH = 1;
const MAX_STRING_WIDTH = 8;
/**
 * The highest note of a wound string: D3, the fourth string of a guitar in
 * standard tuning. Strings above it are plain wire.
 */
const HIGHEST_WOUND_NOTE: MidiNote = 50;

/** How a string is drawn. */
export interface StringGauge {
  /** The width of the line. */
  readonly width: number;
  /** True for a string that is wound with wire, which is drawn with a broken line. */
  readonly wound: boolean;
}

/**
 * How thick the string that sounds a given open note is drawn, and whether
 * it is a wound one. The lower the note, the thicker the string.
 */
export function stringGauge(openNote: MidiNote): StringGauge {
  // The first version measured from its own note number, eleven below the MIDI one.
  const width = Math.round(-4.634 * Math.log(openNote - 11) + 19.259);
  return {
    width: Math.min(MAX_STRING_WIDTH, Math.max(MIN_STRING_WIDTH, width)),
    wound: openNote <= HIGHEST_WOUND_NOTE,
  };
}

/** The width of a fret; fret 0 is the nut. */
export function fretWidth(fret: number): number {
  return fret === 0
    ? Math.floor(FIRST_FRET_WIDTH / 3)
    : Math.floor(FIRST_FRET_WIDTH * Math.exp(-FRET_NARROWING * fret));
}

/** One string of the drawing. */
export interface StringLine extends StringGauge {
  /** Index into the tuning's strings. */
  readonly string: number;
  readonly y: number;
}

/** A dot between the strings. */
export interface InlayDot {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

export interface FretboardDrawing {
  /** The size of the whole drawing, slider included. */
  readonly width: number;
  readonly height: number;
  /** The nut, where the open strings are marked. */
  readonly nut: Box;
  /** The frets from the first to the last, each as the stretch of board in front of its wire. */
  readonly frets: readonly Box[];
  readonly inlays: readonly InlayDot[];
  /** The strings from the first of the tuning, by convention the lowest, which is drawn at the bottom. */
  readonly strings: readonly StringLine[];
  /** Where the strings start and end. */
  readonly stringsFrom: number;
  readonly stringsTo: number;
  /** The side of the square that marks a note. */
  readonly markerSize: number;
  /** The y of the slider's line. */
  readonly sliderY: number;
}

export interface FretboardDrawingOptions {
  /** The distance between two strings. Defaults to 22; the first version's bass used 27. */
  readonly stringSpacing?: number;
}

/** The drawing of a fretboard. */
export function fretboardDrawing(
  fretboard: Fretboard,
  options: FretboardDrawingOptions = {},
): FretboardDrawing {
  const spacing = options.stringSpacing ?? DEFAULT_STRING_SPACING;
  const stringCount = fretboard.tuning.strings.length;
  const boardHeight = spacing * (stringCount + 1);
  const middle = MARGIN + boardHeight / 2;

  const nut: Box = { x: MARGIN, y: MARGIN, width: fretWidth(0), height: boardHeight };
  const frets: Box[] = [];
  let x = nut.x + nut.width + NUT_GAP;
  for (let fret = 1; fret <= fretboard.fretCount; fret += 1) {
    frets.push({ x, y: MARGIN, width: fretWidth(fret), height: boardHeight });
    x += fretWidth(fret);
  }

  const inlays = frets.flatMap((box, index): InlayDot[] => {
    const centre = box.x + box.width / 2;
    const dot = (y: number): InlayDot => ({ x: centre, y, radius: INLAY_RADIUS });
    const inlay = fretInlay(index + 1);
    if (inlay === 'single') {
      return [dot(middle)];
    }
    return inlay === 'double' ? [dot(middle - spacing), dot(middle + spacing)] : [];
  });

  const strings = fretboard.tuning.strings.map((openNote, string) => ({
    string,
    // The last string of the tuning, the highest, lies at the top.
    y: MARGIN + (stringCount - string) * spacing,
    ...stringGauge(openNote),
  }));

  const markerSize = Math.min(nut.width, ...frets.map((box) => box.width));
  const sliderY = MARGIN + boardHeight + SLIDER_OFFSET;

  return {
    width: x + MARGIN,
    height: sliderY + SLIDER_HANDLE_HEIGHT + 4,
    nut,
    frets,
    inlays,
    strings,
    stringsFrom: MARGIN,
    stringsTo: x,
    markerSize,
    sliderY,
  };
}

/**
 * The x of the middle of a fret; fret 0 is the nut. A number beyond the board
 * gives its last fret, a number below zero the nut.
 */
export function fretCentre(drawing: FretboardDrawing, fret: number): number {
  const boxes = [drawing.nut, ...drawing.frets];
  const box = boxes.findLast((_, index) => index <= fret) ?? drawing.nut;
  return box.x + box.width / 2;
}

/** The fret whose stretch of board is nearest to an x of the drawing: what a slider handle dragged there means. */
export function fretNearest(drawing: FretboardDrawing, x: number): number {
  const boxes = [drawing.nut, ...drawing.frets];
  let nearest = 0;
  let smallest = Number.POSITIVE_INFINITY;
  boxes.forEach((box, fret) => {
    const distance = Math.abs(box.x + box.width / 2 - x);
    if (distance < smallest) {
      smallest = distance;
      nearest = fret;
    }
  });
  return nearest;
}

/** A place on the board where a note can be marked: a string, a fret, and the square for the marker. */
export interface MarkerPlace {
  readonly string: number;
  readonly fret: number;
  readonly box: Box;
}

/** Every place of the board, string by string from the first, each from the nut up: a square centred on string and fret. */
export function markerPlaces(drawing: FretboardDrawing): readonly MarkerPlace[] {
  const half = drawing.markerSize / 2;
  return drawing.strings.flatMap((line) =>
    [drawing.nut, ...drawing.frets].map((fretBox, fret) => ({
      string: line.string,
      fret,
      box: {
        x: fretBox.x + fretBox.width / 2 - half,
        y: line.y - half,
        width: drawing.markerSize,
        height: drawing.markerSize,
      },
    })),
  );
}
