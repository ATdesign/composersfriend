/**
 * Turns a played take into steps on a rhythmic grid.
 *
 * The quantiser is monophonic, like the sequence it feeds: one note sounds at
 * a time and a new note cuts the one before it. Time is counted in slots, whole
 * numbers of grid lengths from the first onset, so the lengths of the result
 * add up exactly and a long take does not drift.
 */

import type { MidiNote } from '../pitch/types.ts';
import {
  type Duration,
  type DurationLadder,
  durationToSeconds,
  isOnLadder,
} from '../time/duration.ts';
import {
  compareFractions,
  divideFractions,
  type Fraction,
  formatFraction,
  fraction,
  multiplyFractions,
  subtractFractions,
} from '../time/fraction.ts';
import type { QuantizedStep, QuantizeOptions, RecordedNote } from './types.ts';

const MILLISECONDS_PER_SECOND = 1000;

/**
 * The longest take the quantiser writes out, in grid slots: about half an hour
 * of sixteenths at 120 beats per minute. A take beyond it is not music but a
 * mistake (times from two different clocks are billions of slots apart), and
 * writing it out step by step would freeze the app.
 */
export const MAX_TAKE_SLOTS = 16384;

/** A recorded note after snapping to the grid. */
interface PlacedNote {
  readonly pitch: MidiNote;
  /** Slot of the attack. Later notes always have later slots. */
  readonly onsetSlot: number;
  /** Slot nearest to the release. It is not after the onset when the note was very short. */
  readonly endSlot: number;
}

/**
 * Snaps recorded notes to the grid and writes them as steps: a note becomes one
 * step, or several tied steps when no single ladder length fits, and silence
 * between notes becomes rests. The take starts at its first onset; nothing is
 * added before it or after the last note. Times are finite milliseconds.
 * @throws RangeError when the grid is not on the ladder, the tempo is not a
 * positive number, or the take is longer than MAX_TAKE_SLOTS.
 */
export function quantizeNotes(
  notes: readonly RecordedNote[],
  options: QuantizeOptions,
): readonly QuantizedStep[] {
  const { grid, ladder, tempoBpm, endMs } = options;
  const rungs = rungsOnGrid(grid, ladder);
  const placedNotes = placeOnGrid(notes, gridLengthInMs(grid, tempoBpm), endMs);
  assertWithinTakeLimit(placedNotes);

  return placedNotes.flatMap((note, index) => {
    const next = placedNotes[index + 1];
    const slotsUntilNext = next === undefined ? heldSlots(note) : next.onsetSlot - note.onsetSlot;
    const soundingSlots = Math.min(heldSlots(note), slotsUntilNext);
    return [
      ...stepsForSlots(note.pitch, soundingSlots, grid, rungs),
      ...stepsForSlots(null, slotsUntilNext - soundingSlots, grid, rungs),
    ];
  });
}

/**
 * Checks that a rhythmic grid can be used with a ladder.
 * @throws RangeError when the grid is not one of the ladder's lengths.
 */
export function assertGridOnLadder(grid: Duration, ladder: DurationLadder): void {
  if (!isOnLadder(ladder, grid)) {
    throw new RangeError(`The grid ${formatFraction(grid)} is not on the duration ladder`);
  }
}

/**
 * Splits a length into ladder lengths that add up to it, longest first, using
 * only the rungs that are whole multiples of the grid.
 * @throws RangeError when the grid is not on the ladder, or the length is not a
 * positive whole multiple of the grid.
 */
export function splitIntoLadderDurations(
  length: Duration,
  grid: Duration,
  ladder: DurationLadder,
): readonly Duration[] {
  const rungs = rungsOnGrid(grid, ladder);
  if (length.num <= 0 || !isWholeMultiple(length, grid)) {
    throw new RangeError(
      `The length ${formatFraction(length)} is not a positive whole multiple of the grid ${formatFraction(grid)}`,
    );
  }
  return splitGreedily(length, rungs);
}

function gridLengthInMs(grid: Duration, tempoBpm: number): number {
  if (!Number.isFinite(tempoBpm) || tempoBpm <= 0) {
    throw new RangeError(`The tempo must be a positive number, got ${tempoBpm}`);
  }
  return durationToSeconds(grid, tempoBpm) * MILLISECONDS_PER_SECOND;
}

/**
 * The ladder lengths a quantised step may have, longest first. With the grid
 * itself among them every whole number of slots can be written.
 */
function rungsOnGrid(grid: Duration, ladder: DurationLadder): readonly Duration[] {
  assertGridOnLadder(grid, ladder);
  return ladder
    .filter((rung) => isWholeMultiple(rung, grid))
    .toSorted((a, b) => compareFractions(b, a));
}

function isWholeMultiple(length: Fraction, unit: Duration): boolean {
  return divideFractions(length, unit).den === 1;
}

/** Orders the notes by onset and gives each its slots, counted from the first onset. */
function placeOnGrid(
  notes: readonly RecordedNote[],
  gridMs: number,
  endMs: number | undefined,
): readonly PlacedNote[] {
  const byOnset = notes.toSorted((a, b) => a.onMs - b.onMs);
  const first = byOnset[0];
  if (first === undefined) {
    return [];
  }
  const slotAt = (timeMs: number): number => Math.round((timeMs - first.onMs) / gridMs);

  const placedNotes: PlacedNote[] = [];
  // A step holds one note, so notes that snap to the same slot are spread over the following ones.
  let earliestFreeSlot = 0;
  for (const note of byOnset) {
    const onsetSlot = Math.max(slotAt(note.onMs), earliestFreeSlot);
    const releasedAtMs = note.offMs ?? endMs ?? note.onMs;
    placedNotes.push({ pitch: note.pitch, onsetSlot, endSlot: slotAt(releasedAtMs) });
    earliestFreeSlot = onsetSlot + 1;
  }
  return placedNotes;
}

/** How long a note sounds when nothing cuts it: at least one slot, however short it was played. */
function heldSlots(note: PlacedNote): number {
  return Math.max(1, note.endSlot - note.onsetSlot);
}

/** The take ends where its last note ends: later notes always start later. */
function assertWithinTakeLimit(placedNotes: readonly PlacedNote[]): void {
  const last = placedNotes.at(-1);
  const slots = last === undefined ? 0 : last.onsetSlot + heldSlots(last);
  if (slots > MAX_TAKE_SLOTS) {
    throw new RangeError(
      `A take is at most ${MAX_TAKE_SLOTS} grid slots long, got ${slots}. Do all its times come from one clock?`,
    );
  }
}

/** The steps that fill the given number of slots: the first one attacks, the others are tied to it. */
function stepsForSlots(
  pitch: MidiNote | null,
  slots: number,
  grid: Duration,
  rungsLongestFirst: readonly Duration[],
): QuantizedStep[] {
  const length = multiplyFractions(grid, fraction(slots));
  return splitGreedily(length, rungsLongestFirst).map((duration, index) => ({
    pitch,
    duration,
    tie: index > 0,
  }));
}

/** Takes the longest length that still fits until nothing is left. */
function splitGreedily(length: Fraction, rungsLongestFirst: readonly Duration[]): Duration[] {
  const pieces: Duration[] = [];
  let remaining = length;
  for (const rung of rungsLongestFirst) {
    while (compareFractions(rung, remaining) <= 0) {
      pieces.push(rung);
      remaining = subtractFractions(remaining, rung);
    }
  }
  return pieces;
}
