/**
 * Where everything lies when a chord is written on a grand staff: the two
 * staves with their clefs, the heads on one stem, the notes a second apart
 * that have to stand on both sides of it, the sharps and flats in columns
 * before the heads, ledger lines, dots and flags.
 *
 * A grand staff, because chords live around middle C and below it: on a
 * treble staff alone a chord in the octave under middle C would hang on four
 * ledger lines. The two staves stand close, with only middle C between them,
 * so every note has one place on one ladder of lines and spaces, and a chord
 * that reaches across both staves needs no special case.
 *
 * It is a picture of one chord, not a score: no bars, no beams, no voices.
 * It builds on the geometry of a single note (staff-note-geometry.ts) and
 * uses its units: four to the distance between two lines.
 */

import type { Fraction, MidiNote, SpelledNote } from '../../core/index.ts';
import { BASS_CLEF, FLAT, type Glyph } from './glyphs.ts';
import {
  FLAT_ANCHOR,
  flagCount,
  GLYPH_SCALE,
  HEAD_RX,
  HEAD_RY,
  highestStepOf,
  lowestStepOf,
  NOTE_X,
  noteValueOf,
  type ScaledGlyph,
  STAFF_LEFT,
  STEM_STEPS,
  STEP,
  type StaffFrame,
  type Stroke,
  signsOf,
  staffClef,
  staffStep,
  stepY,
  type WrittenRest,
  writtenRest,
} from './staff-note-geometry.ts';

/** The width of the drawing, and where its lines end. */
export const CHORD_STAFF_WIDTH = 104;
export const CHORD_STAFF_RIGHT = 102;
/** The x of the middle of the chord's own column of heads. */
export const CHORD_X = 66;

/** The lines of the two staves, in steps down from the top line of the upper one. */
const UPPER_LINES: readonly number[] = [0, 2, 4, 6, 8];
const LOWER_TOP_LINE = 12;
const LOWER_LINES: readonly number[] = [0, 2, 4, 6, 8].map((line) => LOWER_TOP_LINE + line);
/** Middle C, on its ledger line between the staves. */
const MIDDLE_C = 10;
const UPPER_MIDDLE_LINE = 4;
const LOWER_MIDDLE_LINE = 16;
const LOWEST_LINE = 20;

/** The frame while no chord asks for more: room for a ledger line above and one below. */
const USUAL_TOP = 8;
const USUAL_BOTTOM = 74;
/**
 * The room kept beyond the highest and the lowest note of a range: enough for
 * a stem that points that way, which runs an octave past the last head.
 */
const ROOM = 15;
/** The room kept around what one chord itself draws. */
const EDGE = 2;

/** How far a head that cannot stand in the chord's column stands from it: on the other side of the stem. */
const SECOND_SHIFT: number = 2 * HEAD_RX - 0.4;
/** The room between two signs of one note, between two columns of signs, and between signs one above the other. */
const SIGN_GAP = 0.6;
const COLUMN_GAP = 0.8;
const SIGN_CLEARANCE = 0.4;

/**
 * The frame of the drawing. Left to itself it holds the two staves and a
 * ledger line beyond each. A page that shows several chords side by side
 * names the lowest and the highest note among them, and every staff then
 * gets the same frame, one that holds them all, stems included. Whatever it
 * is told, a staff makes room for the chord it shows itself.
 */
export function chordStaffFrame(
  lowest: MidiNote | null,
  highest: MidiNote | null,
  chord: WrittenChord | null = null,
): StaffFrame {
  const reach = chord === null ? [] : reachOf(chord);
  const top = Math.min(
    USUAL_TOP,
    ...(highest === null ? [] : [stepY(highestStepOf(highest)) - ROOM]),
    ...reach.map((y) => y - EDGE),
  );
  const bottom = Math.max(
    USUAL_BOTTOM,
    ...(lowest === null ? [] : [stepY(lowestStepOf(lowest)) + ROOM]),
    ...reach.map((y) => y + EDGE),
  );
  return { top, height: bottom - top };
}

/** Every height at which a chord draws something: its heads, its stem, its signs and its dots. */
function reachOf(chord: WrittenChord): readonly number[] {
  return [
    ...chord.heads.flatMap((head) => [head.y - HEAD_RY, head.y + HEAD_RY]),
    ...(chord.stem === null ? [] : [chord.stem.y1, chord.stem.y2]),
    ...chord.accidentals.flatMap((sign) => [sign.y, sign.y + sign.glyph.height * sign.scale]),
    ...chord.dots.map((dot) => dot.y),
  ];
}

/** The y of each of the ten lines, from the top. */
export function grandStaffLineYs(): readonly number[] {
  return [...UPPER_LINES, ...LOWER_LINES].map(stepY);
}

/** The line at the left that joins the two staves into one. */
export function grandStaffBar(): Stroke {
  return { x1: STAFF_LEFT, y1: stepY(0), x2: STAFF_LEFT, y2: stepY(LOWEST_LINE) };
}

/** The clefs: the treble clef on the upper staff, the bass clef on the lower. */
export function grandStaffClefs(): readonly ScaledGlyph[] {
  const treble = staffClef();
  // In the drawing it comes from, the bass clef starts 0.04 under the top line of its staff.
  const bass: ScaledGlyph = {
    glyph: BASS_CLEF,
    x: treble.x,
    y: stepY(LOWER_TOP_LINE) + 0.04 * GLYPH_SCALE,
    scale: GLYPH_SCALE,
  };
  return [treble, bass];
}

/** A place on the drawing. */
export interface Place {
  readonly x: number;
  readonly y: number;
}

export interface WrittenChord {
  /** The middle of each head, the lowest note first. */
  readonly heads: readonly Place[];
  /** True for heads that are drawn hollow: whole notes and half notes. */
  readonly hollow: boolean;
  readonly ledgers: readonly Stroke[];
  /** The one stem of the chord, or null for whole notes and for no notes. */
  readonly stem: Stroke | null;
  /** Where each flag starts on the stem. */
  readonly flags: readonly Place[];
  /** Which way the stem points: 1 for down, -1 for up. */
  readonly stemDirection: 1 | -1;
  /** The sharps and flats, each before its note, in as many columns as it takes to keep them apart. */
  readonly accidentals: readonly ScaledGlyph[];
  /** The middles of the dots of a dotted chord, each in a space of its own. */
  readonly dots: readonly Place[];
}

/** One tone of the chord while it is laid out. */
interface Tone {
  readonly step: number;
  readonly alteration: number;
  /** The x of the middle of its head. */
  readonly x: number;
}

/**
 * Which way the stem points. The staff the chord mostly lies on decides by
 * its middle line, as for a single note: the note farthest from that line
 * wins, and the stem points away from it; when top and bottom are as far, it
 * points down.
 */
function stemDirectionOf(steps: readonly number[]): 1 | -1 {
  const top = Math.min(...steps);
  const bottom = Math.max(...steps);
  const middleLine = (top + bottom) / 2 < MIDDLE_C ? UPPER_MIDDLE_LINE : LOWER_MIDDLE_LINE;
  return middleLine - top >= bottom - middleLine ? 1 : -1;
}

/**
 * Gives every head its side of the stem. Two notes a second apart cannot
 * stand one above the other: the upper one stands to the right, the lower to
 * the left. With the stem up the column is on its left, so of each such pair
 * the upper note crosses to the right; with the stem down the column is on
 * its right, and the lower note crosses to the left. In a run of seconds
 * every other note crosses.
 */
function withColumns(
  steps: readonly { readonly step: number; readonly alteration: number }[],
  stemDirection: 1 | -1,
): readonly Tone[] {
  // From the end of the chord the stem starts at: the lowest note with the stem up.
  const fromStemStart = stemDirection === -1 ? steps : [...steps].reverse();
  const placed: (Tone & { readonly crossed: boolean })[] = [];
  for (const tone of fromStemStart) {
    const before = placed.at(-1);
    const crossed =
      before !== undefined && Math.abs(tone.step - before.step) === 1 && !before.crossed;
    placed.push({
      ...tone,
      crossed,
      x: crossed ? CHORD_X - stemDirection * SECOND_SHIFT : CHORD_X,
    });
  }
  return stemDirection === -1 ? placed : placed.reverse();
}

/** A ledger line at a step, long enough for the heads that need it. */
function ledgerAt(step: number, heads: readonly Tone[]): Stroke {
  const xs = heads.map((tone) => tone.x);
  return {
    x1: Math.min(...xs) - HEAD_RX - 2,
    y1: stepY(step),
    x2: Math.max(...xs) + HEAD_RX + 2,
    y2: stepY(step),
  };
}

/**
 * The ledger lines of a chord: above the upper staff up to its highest note,
 * below the lower staff down to its lowest, and the line of middle C when the
 * chord has that note. Each is as long as the heads on it and beyond it need.
 */
function ledgersOf(tones: readonly Tone[]): readonly Stroke[] {
  const steps = tones.map((tone) => tone.step);
  const lines: Stroke[] = [];
  for (let step = -2; step >= Math.min(...steps); step -= 2) {
    lines.push(
      ledgerAt(
        step,
        tones.filter((tone) => tone.step <= step),
      ),
    );
  }
  for (let step = LOWEST_LINE + 2; step <= Math.max(...steps); step += 2) {
    lines.push(
      ledgerAt(
        step,
        tones.filter((tone) => tone.step >= step),
      ),
    );
  }
  const onMiddleC = tones.filter((tone) => tone.step === MIDDLE_C);
  if (onMiddleC.length > 0) {
    lines.push(ledgerAt(MIDDLE_C, onMiddleC));
  }
  return lines;
}

/** The sign or signs of one note, with the room they take above and below the note's place. */
interface Sign {
  readonly glyphs: readonly Glyph[];
  readonly y: number;
  readonly above: number;
  readonly below: number;
  readonly width: number;
}

/** How far under its top a sign sits on the place of its note. */
function anchorOf(glyph: Glyph): number {
  return glyph === FLAT ? FLAT_ANCHOR : glyph.height / 2;
}

function signOf(tone: Tone): Sign {
  const glyphs = signsOf(tone.alteration);
  return {
    glyphs,
    y: stepY(tone.step),
    above: Math.max(...glyphs.map(anchorOf)) * GLYPH_SCALE,
    below: Math.max(...glyphs.map((glyph) => glyph.height - anchorOf(glyph))) * GLYPH_SCALE,
    width:
      glyphs.reduce((sum, glyph) => sum + glyph.width * GLYPH_SCALE, 0) +
      SIGN_GAP * (glyphs.length - 1),
  };
}

function apart(a: Sign, b: Sign): boolean {
  return (
    a.y + a.below + SIGN_CLEARANCE <= b.y - b.above ||
    b.y + b.below + SIGN_CLEARANCE <= a.y - a.above
  );
}

/** A list in the order of its ends working inward: first, last, second, last but one, and so on. */
function fromBothEnds<T>(items: readonly T[]): readonly T[] {
  const ordered: T[] = [];
  for (let front = 0, back = items.length - 1; front <= back; front += 1, back -= 1) {
    ordered.push(...items.slice(front, front + 1));
    if (back > front) {
      ordered.push(...items.slice(back, back + 1));
    }
  }
  return ordered;
}

/**
 * The sharps and flats of a chord. Signs of notes that lie close would run
 * into each other, so they stand in columns. They are placed as engravers
 * place them, from the outside in: the top note's sign first, then the bottom
 * note's, then the second from the top, and so on, each in the column
 * nearest the heads in which it is clear of the signs already there. So the
 * top note's sign stands nearest, notes a seventh or more apart share a
 * column, and of a triad's three signs the middle one stands furthest left.
 */
function accidentalsOf(tones: readonly Tone[]): readonly ScaledGlyph[] {
  const columns: Sign[][] = [];
  const topFirst = [...tones].reverse().filter((tone) => tone.alteration !== 0);
  for (const sign of fromBothEnds(topFirst).map(signOf)) {
    const free = columns.find((column) => column.every((other) => apart(sign, other)));
    if (free === undefined) {
      columns.push([sign]);
    } else {
      free.push(sign);
    }
  }
  const placed: ScaledGlyph[] = [];
  // Left of every head, also of one that crossed to the left of the stem.
  let right = Math.min(...tones.map((tone) => tone.x)) - HEAD_RX - 1.5;
  for (const column of columns) {
    for (const sign of column) {
      let x = right;
      for (const glyph of sign.glyphs) {
        x -= glyph.width * GLYPH_SCALE;
        placed.push({ glyph, x, y: sign.y - anchorOf(glyph) * GLYPH_SCALE, scale: GLYPH_SCALE });
        x -= SIGN_GAP;
      }
    }
    right -= Math.max(...column.map((sign) => sign.width)) + COLUMN_GAP;
  }
  return placed;
}

/**
 * The dots of a dotted chord: one for each note, right of all the heads, each
 * in a space. A note on a line takes the space above it, or the one below
 * when the note above has that one; a note for which no space is left gets
 * no dot.
 */
function dotsOf(tones: readonly Tone[]): readonly Place[] {
  const x = Math.max(...tones.map((tone) => tone.x)) + HEAD_RX + 2.5;
  const taken = new Set<number>();
  const dots: Place[] = [];
  for (const tone of [...tones].reverse()) {
    const y = stepY(tone.step);
    const onLine = tone.step % 2 === 0;
    const free = (onLine ? [y - STEP, y + STEP] : [y]).find((space) => !taken.has(space));
    if (free !== undefined) {
      taken.add(free);
      dots.push({ x, y: free });
    }
  }
  return dots;
}

/**
 * A chord as it is written: where its heads lie and what goes with them. The
 * notes come as they are spelled, in any order. A length that is no note
 * value is written as quarter notes; the caller says so beside it (see
 * lengthMark in staff-note-geometry.ts).
 */
export function writtenChord(notes: readonly SpelledNote[], length: Fraction): WrittenChord {
  const value = noteValueOf(length) ?? { base: 4, dotted: false, triplet: false };
  // The lowest note first: it has the largest step.
  const steps = notes
    .map((note) => ({ step: staffStep(note), alteration: note.alteration }))
    .sort((a, b) => b.step - a.step);
  const stemDirection = stemDirectionOf(steps.map((tone) => tone.step));
  const tones = withColumns(steps, stemDirection);
  const lowest = tones.at(0);
  const highest = tones.at(-1);
  if (lowest === undefined || highest === undefined) {
    return {
      heads: [],
      hollow: false,
      ledgers: [],
      stem: null,
      flags: [],
      stemDirection,
      accidentals: [],
      dots: [],
    };
  }
  const stemX = CHORD_X - stemDirection * (HEAD_RX - 0.2);
  // The stem starts at the head it points away from and runs an octave past the last one.
  const [nearEnd, farEnd] = stemDirection === 1 ? [highest, lowest] : [lowest, highest];
  const stemEnd = stepY(farEnd.step) + stemDirection * STEM_STEPS * STEP;
  const hasStem = value.base !== 1;
  return {
    heads: tones.map((tone) => ({ x: tone.x, y: stepY(tone.step) })),
    hollow: value.base <= 2,
    ledgers: ledgersOf(tones),
    stem: hasStem ? { x1: stemX, y1: stepY(nearEnd.step), x2: stemX, y2: stemEnd } : null,
    flags: Array.from({ length: flagCount(value.base) }, (_, index) => ({
      x: stemX,
      y: stemEnd - stemDirection * index * 3,
    })),
    stemDirection,
    accidentals: accidentalsOf(tones),
    dots: value.dotted ? dotsOf(tones) : [],
  };
}

/** A rest of a staff, and how far it is moved from where a single staff has it. */
export interface PlacedRest {
  readonly rest: WrittenRest;
  readonly dx: number;
  readonly dy: number;
}

/** The rests of a silent step: one on each staff, where the chord would stand. */
export function grandStaffRests(length: Fraction): readonly PlacedRest[] {
  const rest = writtenRest(length);
  const dx = CHORD_X - NOTE_X;
  return [
    { rest, dx, dy: 0 },
    { rest, dx, dy: stepY(LOWER_TOP_LINE) - stepY(0) },
  ];
}

/** Where the mark of the length ends: in the bottom right corner of the frame. */
export function chordLengthMarkPlace(frame: StaffFrame): Place {
  return { x: CHORD_STAFF_RIGHT, y: frame.top + frame.height - 3 };
}
