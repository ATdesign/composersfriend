/**
 * Where everything lies when one note, or one rest, is written on a treble
 * staff: the lines, the clef, the head on its line or space, ledger lines,
 * the stem and its flags, a sharp or flat, a dot, and the mark of a triplet.
 *
 * It is a picture of a single step of a sequence, not a score: no bars, no
 * beams, no spacing between notes. Lengths are in units of which four make
 * the distance between two lines of the staff.
 */

import {
  type Fraction,
  fraction,
  fractionsEqual,
  type MidiNote,
  type NoteLetter,
  type PitchSpelling,
  pitchClassOf,
  type SpelledNote,
  spellNoteIn,
  styleSpelling,
} from '../../core/index.ts';
import { DOUBLE_SHARP, FLAT, type Glyph, SHARP, TREBLE_CLEF } from './glyphs.ts';
import type { Box } from './keyboard-geometry.ts';

/** The size of the drawing, where no range of notes asks for more room (see staffFrame). */
export const STAFF_NOTE_WIDTH = 64;
export const STAFF_NOTE_HEIGHT = 60;

/** Half the distance between two lines: one step from a line to the space beside it. */
export const STEP = 2;
/** The y of the top line, the F of the fifth octave. */
const TOP_LINE_Y = 22;
/** Where the lines start and end, and the x of the middle of a note head. */
export const STAFF_LEFT = 2;
export const STAFF_RIGHT = 62;
export const NOTE_X = 44;
/** A note head: half its width and half its height, before it is tilted. */
export const HEAD_RX = 2.6;
export const HEAD_RY = 1.8;
export const STEM_STEPS = 7;
/** The glyphs come from a drawing whose staff lines lie 3.2125 apart; here they lie four apart. */
export const GLYPH_SCALE: number = (2 * STEP) / 3.2125;

const LETTER_STEPS: Readonly<Record<NoteLetter, number>> = Object.freeze({
  C: 0,
  D: 1,
  E: 2,
  F: 3,
  G: 4,
  A: 5,
  B: 6,
});
/** The place of F5, the top line, counted in letters from C0. */
const TOP_LINE = 5 * 7 + LETTER_STEPS.F;

/**
 * The place of a written note on the treble staff, in steps down from the top
 * line: 0 is the top line, 8 the bottom line, 10 the middle C on its ledger
 * line, and a negative number lies above the staff.
 */
export function staffStep(note: SpelledNote): number {
  return TOP_LINE - (note.octave * 7 + LETTER_STEPS[note.letter]);
}

/** The y of a place on the staff. */
export function stepY(step: number): number {
  return TOP_LINE_Y + step * STEP;
}

/** The part of the drawing that is shown: its top edge, and how high it is. */
export interface StaffFrame {
  readonly top: number;
  readonly height: number;
}

/** The room kept above the head of the highest note, for a flat before it, and below that of the lowest. */
const ROOM_ABOVE = 9;
const ROOM_BELOW = 14;

const FLATS: PitchSpelling = styleSpelling('flats');
const SHARPS: PitchSpelling = styleSpelling('sharps');

/** The white keys a key can write one place higher, with a flat: B as C flat, E as F flat. */
const WRITTEN_HIGHER: ReadonlySet<number> = new Set([4, 11]);
/**
 * The white keys a key can write one place lower: C and F as B sharp and E
 * sharp, and D, G and A as the double sharps that the raised notes of minor
 * keys with many sharps are.
 */
const WRITTEN_LOWER: ReadonlySet<number> = new Set([0, 2, 5, 7, 9]);

/** The highest place on the staff a note is ever written at, whatever the key. */
export function highestStepOf(pitch: MidiNote): number {
  // A black key is highest as a flat, and that sign stands tall.
  const step = staffStep(spellNoteIn(FLATS, pitch));
  return WRITTEN_HIGHER.has(pitchClassOf(pitch)) ? step - 1 : step;
}

/** The lowest place on the staff a note is ever written at, whatever the key. */
export function lowestStepOf(pitch: MidiNote): number {
  const step = staffStep(spellNoteIn(SHARPS, pitch));
  return WRITTEN_LOWER.has(pitchClassOf(pitch)) ? step + 1 : step;
}

/**
 * The frame of the drawing. Left to itself it has room for the notes around
 * the staff, about from A3 to G6. A page that writes an instrument's notes on
 * several staves side by side names the lowest and the highest note the
 * instrument has, and every staff then gets the same frame, one that holds
 * them all however a key spells them: the flute's high C lies five ledger
 * lines above the staff.
 */
export function staffFrame(lowest: MidiNote | null, highest: MidiNote | null): StaffFrame {
  const top = highest === null ? 0 : Math.min(0, stepY(highestStepOf(highest)) - ROOM_ABOVE);
  const bottom =
    lowest === null
      ? STAFF_NOTE_HEIGHT
      : Math.max(STAFF_NOTE_HEIGHT, stepY(lowestStepOf(lowest)) + ROOM_BELOW);
  return { top, height: bottom - top };
}

/** The y of each of the five lines, from the top. */
export function staffLineYs(): readonly number[] {
  return [0, 2, 4, 6, 8].map(stepY);
}

/** The steps that need a short line of their own for a note at the given step: none inside the staff. */
export function ledgerSteps(step: number): readonly number[] {
  const steps: number[] = [];
  for (let below = 10; below <= step; below += 2) {
    steps.push(below);
  }
  for (let above = -2; above >= step; above -= 2) {
    steps.push(above);
  }
  return steps;
}

/** How a length is written: the kind of note, whether it is dotted, whether it is one of a triplet. */
export interface NoteValue {
  /** 1 for a whole note, 2 for a half note, 4, 8, 16 or 32. */
  readonly base: 1 | 2 | 4 | 8 | 16 | 32;
  readonly dotted: boolean;
  readonly triplet: boolean;
}

const BASES: readonly NoteValue['base'][] = [1, 2, 4, 8, 16, 32];

/**
 * The note value of a length in whole notes: plain (1/4), dotted (3/8) or one
 * of a triplet (1/6, which is two thirds of 1/4). Null for a length that is
 * none of these.
 */
export function noteValueOf(length: Fraction): NoteValue | null {
  for (const base of BASES) {
    if (fractionsEqual(length, fraction(1, base))) {
      return { base, dotted: false, triplet: false };
    }
    if (fractionsEqual(length, fraction(3, 2 * base))) {
      return { base, dotted: true, triplet: false };
    }
    if (fractionsEqual(length, fraction(2, 3 * base))) {
      return { base, dotted: false, triplet: true };
    }
  }
  return null;
}

/** How many flags the stem of a note value carries. */
export function flagCount(base: NoteValue['base']): number {
  return Math.max(0, Math.log2(base) - 2);
}

/** A glyph placed on the drawing, scaled: the top left corner of its box and the factor. */
export interface ScaledGlyph {
  readonly glyph: Glyph;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** The clef of the staff. */
export function staffClef(): ScaledGlyph {
  // In the drawing it comes from, the clef starts 5.87 right of the staff and 4.18 above its top line.
  return {
    glyph: TREBLE_CLEF,
    x: STAFF_LEFT + 3,
    y: TOP_LINE_Y - 4.18 * GLYPH_SCALE,
    scale: GLYPH_SCALE,
  };
}

/** A line of the drawing. */
export interface Stroke {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface WrittenNote {
  /** The middle of the head. */
  readonly head: { readonly x: number; readonly y: number };
  /** True for a head that is drawn hollow: a whole note and a half note. */
  readonly hollow: boolean;
  readonly ledgers: readonly Stroke[];
  /** The stem, or null for a whole note. */
  readonly stem: Stroke | null;
  /** Where each flag starts on the stem, and which way the stem points: 1 for down, -1 for up. */
  readonly flags: readonly { readonly x: number; readonly y: number }[];
  readonly stemDirection: 1 | -1;
  /**
   * The signs before the head, the one nearest the head first: none for a
   * natural note, a sharp or a flat, a double sharp, or two flats side by side.
   */
  readonly accidentals: readonly ScaledGlyph[];
  /** The middle of the dot behind the head, or null. */
  readonly dot: { readonly x: number; readonly y: number } | null;
}

/** The part of a flat that sits on the line or in the space of its note: its belly, this far under its top. */
export const FLAT_ANCHOR = 6.55;

/**
 * The signs that write an alteration: a sharp for one semitone up and a
 * double sharp for two (three would be both); as many flats as it goes down.
 * A minor key with many sharps writes its raised seventh as a double sharp:
 * the G of G sharp minor is an F with a double sharp, and has to look it.
 */
export function signsOf(alteration: number): readonly Glyph[] {
  if (alteration < 0) {
    return Array.from({ length: -alteration }, () => FLAT);
  }
  return [
    ...Array.from({ length: Math.floor(alteration / 2) }, () => DOUBLE_SHARP),
    ...Array.from({ length: alteration % 2 }, () => SHARP),
  ];
}

function accidentalsOf(note: SpelledNote, headY: number): readonly ScaledGlyph[] {
  let right = NOTE_X - HEAD_RX - 1.5;
  return signsOf(note.alteration).map((glyph) => {
    const x = right - glyph.width * GLYPH_SCALE;
    right = x - 0.6;
    // A sharp sits with its middle on the place of the note, a flat with its belly.
    const anchor = glyph === FLAT ? FLAT_ANCHOR : glyph.height / 2;
    return { glyph, x, y: headY - anchor * GLYPH_SCALE, scale: GLYPH_SCALE };
  });
}

/**
 * A note as it is written: where its head lies and what goes with it. A
 * length that is no note value is written as a quarter note; the caller says
 * so beside it (see lengthMark).
 */
export function writtenNote(
  pitch: MidiNote,
  length: Fraction,
  spelling: PitchSpelling,
): WrittenNote {
  const note = spellNoteIn(spelling, pitch);
  const step = staffStep(note);
  const value = noteValueOf(length) ?? { base: 4, dotted: false, triplet: false };
  const y = stepY(step);
  // On the middle line and above it the stem points down, on the left of the head.
  const stemDirection = step <= 4 ? 1 : -1;
  const stemX = NOTE_X - stemDirection * (HEAD_RX - 0.2);
  const stemEnd = y + stemDirection * STEM_STEPS * STEP;
  return {
    head: { x: NOTE_X, y },
    hollow: value.base <= 2,
    ledgers: ledgerSteps(step).map((ledger) => ({
      x1: NOTE_X - HEAD_RX - 2,
      y1: stepY(ledger),
      x2: NOTE_X + HEAD_RX + 2,
      y2: stepY(ledger),
    })),
    stem: value.base === 1 ? null : { x1: stemX, y1: y, x2: stemX, y2: stemEnd },
    flags: Array.from({ length: flagCount(value.base) }, (_, index) => ({
      x: stemX,
      y: stemEnd - stemDirection * index * 3,
    })),
    stemDirection,
    accidentals: accidentalsOf(note, y),
    // A dot never sits on a line: beside a head on a line it moves up into the space.
    dot: value.dotted ? { x: NOTE_X + HEAD_RX + 2.5, y: step % 2 === 0 ? y - STEP : y } : null,
  };
}

/** The shape of a rest: bars for the long ones, a squiggle for a quarter, hooks for the short ones. */
export type WrittenRest =
  | { readonly kind: 'bar'; readonly box: Box }
  | { readonly kind: 'quarter'; readonly x: number; readonly y: number }
  | { readonly kind: 'hooks'; readonly x: number; readonly y: number; readonly count: number };

/** A rest as it is written. A length that is no note value is written as a quarter rest. */
export function writtenRest(length: Fraction): WrittenRest {
  const base = noteValueOf(length)?.base ?? 4;
  if (base === 1) {
    // A whole rest hangs under the second line from the top.
    return { kind: 'bar', box: { x: NOTE_X - 3, y: stepY(2), width: 6, height: STEP } };
  }
  if (base === 2) {
    // A half rest sits on the middle line.
    return { kind: 'bar', box: { x: NOTE_X - 3, y: stepY(4) - STEP, width: 6, height: STEP } };
  }
  if (base === 4) {
    return { kind: 'quarter', x: NOTE_X, y: stepY(4) };
  }
  return { kind: 'hooks', x: NOTE_X, y: stepY(3), count: flagCount(base) };
}

/**
 * What is written over a note or rest about its length: "3" for one of a
 * triplet, the length itself where it is no note value, nothing otherwise.
 */
export function lengthMark(length: Fraction): string {
  const value = noteValueOf(length);
  if (value === null) {
    return `${length.num}/${length.den}`;
  }
  return value.triplet ? '3' : '';
}

/**
 * Where the mark of the length ends: under the staff at its right end, the
 * one corner that no note of any height and no stem reaches.
 */
export const LENGTH_MARK_PLACE: { readonly x: number; readonly y: number } = Object.freeze({
  x: STAFF_RIGHT,
  y: 57,
});
