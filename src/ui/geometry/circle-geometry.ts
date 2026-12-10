/**
 * Where everything of the circle-of-fifths drawing lies: the circle with its
 * 24 keys, the two staves with the key signature, and the row of boxes that
 * shows how the notes of the scale lead to one another.
 *
 * Lengths are in the units of the first version's drawing, which was 119 wide
 * and 80 high. The numbers were measured on that drawing; the positions on the
 * circle and on the staves are worked out from them by rule.
 */

import {
  CIRCLE_OF_FIFTHS,
  type Key,
  keySignature,
  type NoteLetter,
  type Scale,
  type SpelledPitch,
} from '../../core/index.ts';
import { BASS_CLEF, FLAT, type Glyph, SHARP, TREBLE_CLEF } from './glyphs.ts';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The size of the whole drawing. */
export const CIRCLE_DRAWING_WIDTH = 119.06;
export const CIRCLE_DRAWING_HEIGHT = 79.93;

// ---------------------------------------------------------------------------
// The circle
// ---------------------------------------------------------------------------

export const CIRCLE_CENTRE: Point = Object.freeze({ x: 28.25, y: 28.5 });
/** The white disc that carries the major keys. */
export const CIRCLE_RADIUS = 28.18;
/** The dark ring that carries the minor keys. */
export const RING_OUTER_RADIUS = 21.75;
export const RING_INNER_RADIUS = 15.24;
/** The circles on which the names of the major keys, of the minor keys and the counts of accidentals lie. */
const MAJOR_KEYS_RADIUS = 25;
const MINOR_KEYS_RADIUS = 18.3;
const COUNTS_RADIUS = 11.8;
/** The ring drawn around the chosen key, and the one around the pentatonic switch in the middle. */
export const KEY_MARKER_RADIUS = 2.645;
export const PENTATONIC_MARKER_RADIUS = 3.825;

const POSITIONS = 12;

/** The point at one of the twelve positions of the circle, counted clockwise from the top, on a given radius. */
export function circlePoint(position: number, radius: number): Point {
  const angle = (position / POSITIONS) * 2 * Math.PI;
  return {
    x: CIRCLE_CENTRE.x + radius * Math.sin(angle),
    y: CIRCLE_CENTRE.y - radius * Math.cos(angle),
  };
}

/** A key on the circle: where the middle of its name lies. */
export interface CircleKey {
  readonly key: Key;
  readonly centre: Point;
}

/** The 24 keys of the circle: at each position clockwise from the top the major key, then the minor key. */
export function circleKeys(): readonly CircleKey[] {
  return CIRCLE_OF_FIFTHS.flatMap((keys, position) => [
    { key: keys.major, centre: circlePoint(position, MAJOR_KEYS_RADIUS) },
    { key: keys.minor, centre: circlePoint(position, MINOR_KEYS_RADIUS) },
  ]);
}

/** What the middle of the circle says about the keys at a position. */
export interface SignatureCount {
  /** How many sharps or flats; 0 at the top. */
  readonly count: number;
  /** "sharps", "flats", or "both" at the bottom, where the two keys are written differently. */
  readonly signs: 'none' | 'sharps' | 'flats' | 'both';
  readonly centre: Point;
}

function signsOf(major: number, minor: number): SignatureCount['signs'] {
  if (major === 0) {
    return 'none';
  }
  if (Math.sign(major) !== Math.sign(minor)) {
    return 'both';
  }
  return major > 0 ? 'sharps' : 'flats';
}

/** The count of accidentals at each of the twelve positions, clockwise from the top. */
export function signatureCounts(): readonly SignatureCount[] {
  return CIRCLE_OF_FIFTHS.map((keys, position) => {
    const major = keySignature(keys.major).alteration;
    const minor = keySignature(keys.minor).alteration;
    return {
      count: Math.abs(major),
      signs: signsOf(major, minor),
      centre: circlePoint(position, COUNTS_RADIUS),
    };
  });
}

// ---------------------------------------------------------------------------
// The staves
// ---------------------------------------------------------------------------

export type Clef = 'treble' | 'bass';

/** Half the distance between two lines of a staff: one step from a line to the space next to it. */
const STAFF_STEP = 1.606;
const STAFF_LINES = 5;
/** Where the lines of a staff start and end. */
export const STAFF_LEFT = 74.76;
export const STAFF_RIGHT = 118.82;
export const STAFF_LINE_WIDTH = 0.484;
/** The y of the top line of each staff. */
const STAFF_TOP: Readonly<Record<Clef, number>> = Object.freeze({ treble: 9.02, bass: 37.58 });

/**
 * The y of a place on a staff, counted in steps down from the top line: 0 is
 * the top line, 1 the space under it, 2 the next line, and -1 the space above
 * the staff.
 */
export function staffY(clef: Clef, step: number): number {
  return STAFF_TOP[clef] + step * STAFF_STEP;
}

/** The y of each of the five lines of a staff, from the top. */
export function staffLines(clef: Clef): readonly number[] {
  return Array.from({ length: STAFF_LINES }, (_, line) => staffY(clef, 2 * line));
}

/** A shape placed on the drawing: the top left corner of the box around it. */
export interface PlacedGlyph {
  readonly glyph: Glyph;
  readonly x: number;
  readonly y: number;
}

/** The clef sign of a staff. */
export function clefSign(clef: Clef): PlacedGlyph {
  return clef === 'treble'
    ? { glyph: TREBLE_CLEF, x: 80.63, y: 4.84 }
    : { glyph: BASS_CLEF, x: 80.55, y: 37.62 };
}

/** A letter beside a staff that names a line or a space. */
export interface StaffLetter {
  readonly text: NoteLetter;
  /** The middle of the letter. */
  readonly centre: Point;
}

/** The x of the column of line names and of the column of space names. */
const LINE_NAMES_X = 73.1;
const SPACE_NAMES_X = 76.45;

/**
 * The names beside a staff: one column for the five lines, one for five
 * spaces. The treble staff names the space above its top line and the four
 * inside; the bass staff the four inside and the space under its bottom line.
 */
export function staffLetters(clef: Clef): readonly StaffLetter[] {
  const lines: readonly NoteLetter[] =
    clef === 'treble' ? ['F', 'D', 'B', 'G', 'E'] : ['A', 'F', 'D', 'B', 'G'];
  const spaces: readonly NoteLetter[] = ['G', 'E', 'C', 'A', 'F'];
  const firstSpace = clef === 'treble' ? -1 : 1;
  return [
    ...lines.map((text, line) => ({
      text,
      centre: { x: LINE_NAMES_X, y: staffY(clef, 2 * line) },
    })),
    ...spaces.map((text, space) => ({
      text,
      centre: { x: SPACE_NAMES_X, y: staffY(clef, firstSpace + 2 * space) },
    })),
  ];
}

/**
 * The place on the treble staff, in steps down from the top line, where each
 * letter carries its sharp and its flat in a key signature. The bass staff
 * writes every one of them two steps lower.
 */
const SHARP_STEPS: Readonly<Record<NoteLetter, number>> = Object.freeze({
  F: 0,
  C: 3,
  G: -1,
  D: 2,
  A: 5,
  E: 1,
  B: 4,
});
const FLAT_STEPS: Readonly<Record<NoteLetter, number>> = Object.freeze({
  B: 4,
  E: 1,
  A: 5,
  D: 2,
  G: 6,
  C: 3,
  F: 7,
});
const BASS_STEPS_LOWER = 2;

/** Where the first sign of a signature stands, and how far apart the signs are. */
const FIRST_SHARP_X = 89.42;
const SHARP_SPACING = 3.735;
const FIRST_FLAT_X = 91.35;
const FLAT_SPACING = 3.405;
/** How far under the top of its box the part of a sign lies that sits on the line or in the space. */
const SHARP_ANCHOR = SHARP.height / 2;
const FLAT_ANCHOR = 6.55;

/** The sharps or flats of a key on a staff, in the order they are written. None without a key. */
export function signatureSigns(key: Key | null, clef: Clef): readonly PlacedGlyph[] {
  if (key === null) {
    return [];
  }
  const signature = keySignature(key);
  const isSharp = signature.alteration > 0;
  const lower = clef === 'bass' ? BASS_STEPS_LOWER : 0;
  return signature.letters.map((letter, index) => {
    const step = (isSharp ? SHARP_STEPS : FLAT_STEPS)[letter] + lower;
    return isSharp
      ? {
          glyph: SHARP,
          x: FIRST_SHARP_X + index * SHARP_SPACING,
          y: staffY(clef, step) - SHARP_ANCHOR,
        }
      : {
          glyph: FLAT,
          x: FIRST_FLAT_X + index * FLAT_SPACING,
          y: staffY(clef, step) - FLAT_ANCHOR,
        };
  });
}

// ---------------------------------------------------------------------------
// Note relationships
// ---------------------------------------------------------------------------

/** One box of the row: a degree of the scale, the tonic once more at the end. */
export interface RelationBox {
  /** 1 to 8; the eighth is the tonic again. */
  readonly place: number;
  /** What is written under the box: the degree, with its function for the three main ones. */
  readonly label: string;
  readonly x: number;
  readonly y: number;
}

export const RELATION_BOX_SIZE = 7.4;
const RELATION_BOX_Y = 66.95;
/** The left edge of each box and what is written under it. */
const RELATION_PLACES: readonly { readonly x: number; readonly label: string }[] = [
  { x: 7.55, label: 'I (T)' },
  { x: 22.33, label: 'II' },
  { x: 37.12, label: 'III' },
  { x: 51.9, label: 'IV (S)' },
  { x: 66.69, label: 'V (D)' },
  { x: 81.48, label: 'VI' },
  { x: 93.8, label: 'VII' },
  { x: 108.58, label: 'I (T)' },
];

/** The eight boxes of the row, from the left. */
export function relationBoxes(): readonly RelationBox[] {
  return RELATION_PLACES.map(({ x, label }, index) => ({
    place: index + 1,
    label,
    x,
    y: RELATION_BOX_Y,
  }));
}

/** The middle of the title "Note relationships" and its baseline, and the baseline of the labels under the boxes. */
export const RELATION_TITLE: Point = Object.freeze({ x: 61.75, y: 61.9 });
export const RELATION_LABEL_BASELINE = 79.3;

/**
 * The note in each of the eight boxes: the tone of the scale that stands on
 * that degree, or null where the scale has none, as a pentatonic scale has on
 * two of them. All null without a scale.
 */
export function relationNotes(scale: Scale | null): readonly (SpelledPitch | null)[] {
  return RELATION_PLACES.map((_, index) => {
    const degree = (index % 7) + 1;
    const tone = scale === null ? -1 : scale.type.degrees.indexOf(degree);
    return scale?.notes[tone] ?? null;
  });
}

/** An arrow between two neighbouring boxes: its line, and the tip of its head. */
export interface RelationArrow {
  readonly from: Point;
  readonly to: Point;
}

/**
 * How the tones lead to one another, as pulls between neighbouring boxes: the
 * left edges of the two boxes, which way the pull goes, and whether it is
 * strong (two arrows) or weak (one). The second, fourth and sixth fall to the
 * tone below; the second and fourth may also rise; the seventh rises to the
 * tonic.
 */
const TENDENCIES: readonly {
  readonly left: number;
  readonly right: number;
  readonly towards: 'left' | 'right';
  readonly strong: boolean;
}[] = [
  { left: 7.55, right: 22.33, towards: 'left', strong: true },
  { left: 22.33, right: 37.12, towards: 'right', strong: false },
  { left: 37.12, right: 51.9, towards: 'left', strong: true },
  { left: 51.9, right: 66.69, towards: 'right', strong: false },
  { left: 66.69, right: 81.48, towards: 'left', strong: true },
  { left: 93.8, right: 108.58, towards: 'right', strong: true },
];

/** How far an arrow keeps from the box on its left, and how far apart the two arrows of a strong pull lie. */
const ARROW_GAP = 0.7;
const DOUBLE_ARROW_OFFSET = 1.48;
/** The length and the half height of an arrow's head. */
export const RELATION_HEAD_LENGTH = 2.26;
export const RELATION_HEAD_HALF_HEIGHT = 0.985;

/** The arrows of the row. */
export function relationArrows(): readonly RelationArrow[] {
  const middle = RELATION_BOX_Y + RELATION_BOX_SIZE / 2;
  return TENDENCIES.flatMap(({ left, right, towards, strong }) => {
    const start = left + RELATION_BOX_SIZE + ARROW_GAP;
    const [from, to] = towards === 'right' ? [start, right] : [right, start];
    const heights = strong
      ? [middle - DOUBLE_ARROW_OFFSET, middle + DOUBLE_ARROW_OFFSET]
      : [middle];
    return heights.map((y) => ({ from: { x: from, y }, to: { x: to, y } }));
  });
}
