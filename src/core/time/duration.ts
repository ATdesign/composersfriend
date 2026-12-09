/**
 * Note lengths, the ladders of lengths a user can step through, and tempo.
 *
 * A duration is a positive fraction of a whole note: 1/4 is a quarter note,
 * 1/12 an eighth-note triplet, 2/3 a half-note triplet.
 */

import {
  compareFractions,
  type Fraction,
  fraction,
  fractionsEqual,
  fractionToNumber,
  parseFraction,
} from './fraction.ts';

/**
 * The finest length the library keeps: every duration is a whole number of
 * these ticks. 40320 = 2^7 * 3^2 * 5 * 7 holds 128th notes, triplets of
 * triplets, quintuplets and septuplets. One grid for all durations is what
 * lets any number of them be added exactly: no sum ever needs a finer
 * denominator, so a sequence of valid steps always compiles.
 */
export const TICKS_PER_WHOLE_NOTE = 40320;

/** The longest single duration, in whole notes. */
export const MAX_DURATION_WHOLE_NOTES = 256;

/**
 * A positive fraction of a whole note that is a whole number of ticks (see
 * TICKS_PER_WHOLE_NOTE) and at most MAX_DURATION_WHOLE_NOTES long.
 */
export type Duration = Fraction;

/**
 * The duration with the value of the given fraction, in lowest terms. Null
 * when the parts are not safe integers, or the value is not positive, not a
 * whole number of ticks or longer than the longest duration.
 */
export function toDuration(value: Fraction): Duration | null {
  if (!Number.isSafeInteger(value.num) || !Number.isSafeInteger(value.den) || value.den === 0) {
    return null;
  }
  const reduced = fraction(value.num, value.den);
  const isWholeTicks = TICKS_PER_WHOLE_NOTE % reduced.den === 0;
  const isWithinRange = reduced.num > 0 && reduced.num <= MAX_DURATION_WHOLE_NOTES * reduced.den;
  return isWholeTicks && isWithinRange ? reduced : null;
}

/**
 * @throws RangeError when the parts do not make a duration (see toDuration).
 */
export function duration(num: number, den: number = 1): Duration {
  const value = toDuration(fraction(num, den));
  if (value === null) {
    throw new RangeError(
      `A duration is a positive number of 1/${TICKS_PER_WHOLE_NOTE} notes, at most ${MAX_DURATION_WHOLE_NOTES} whole notes long; got ${num}/${den}`,
    );
  }
  return value;
}

/** Parses "1/4", "2/3" or "1"; null when the text is not a duration (see toDuration). */
export function parseDuration(text: string): Duration | null {
  const value = parseFraction(text);
  return value === null ? null : toDuration(value);
}

/** The lengths a user can step through, shortest first, without repeats. */
export type DurationLadder = readonly Duration[];

/**
 * Builds a ladder from texts such as "1/16". The result is sorted ascending.
 * @throws RangeError when a text is not a duration, a length repeats, or the list is empty.
 */
export function durationLadder(texts: readonly string[]): DurationLadder {
  if (texts.length === 0) {
    throw new RangeError('A duration ladder needs at least one length');
  }
  const rungs = texts.map((text) => {
    const rung = parseDuration(text);
    if (rung === null) {
      throw new RangeError(`Not a duration: "${text}"`);
    }
    return rung;
  });
  rungs.sort(compareFractions);
  for (let i = 1; i < rungs.length; i += 1) {
    const previous = rungs[i - 1];
    const current = rungs[i];
    if (previous !== undefined && current !== undefined && fractionsEqual(previous, current)) {
      throw new RangeError('A duration ladder must not repeat a length');
    }
  }
  return Object.freeze(rungs);
}

/** Lengths offered by the chord sequencer (the legacy CHORD_LENGTHS). */
export const CHORD_DURATION_LADDER: DurationLadder = durationLadder([
  '1/16',
  '1/12',
  '1/8',
  '1/6',
  '1/4',
  '1/3',
  '1/2',
  '1',
]);

/** Lengths offered by the note sequencer (the legacy SF_NOTE_LENGTHS). */
export const NOTE_DURATION_LADDER: DurationLadder = durationLadder([
  '1/32',
  '1/24',
  '1/16',
  '1/12',
  '1/8',
  '1/6',
  '1/4',
  '1/3',
  '1/2',
  '2/3',
  '1',
]);

/** True when the ladder offers exactly this length. */
export function isOnLadder(ladder: DurationLadder, value: Duration): boolean {
  return ladder.some((rung) => fractionsEqual(rung, value));
}

/**
 * The next longer (direction 1) or shorter (direction -1) length on the ladder.
 * Stops at the ends. A length that is not on the ladder moves to its nearest
 * neighbour in the requested direction, and stays as it is when the ladder has
 * no rung in that direction.
 */
export function stepOnLadder(
  ladder: DurationLadder,
  current: Duration,
  direction: 1 | -1,
): Duration {
  const next =
    direction === 1
      ? ladder.find((rung) => compareFractions(rung, current) > 0)
      : ladder.findLast((rung) => compareFractions(rung, current) < 0);
  return next ?? current;
}

export const MIN_TEMPO_BPM = 20;
export const MAX_TEMPO_BPM = 400;
export const DEFAULT_TEMPO_BPM = 120;

/**
 * A usable tempo for the given input: finite values are clamped to the
 * supported range, anything else (NaN, infinity) yields null.
 */
export function normalizeTempo(bpm: number): number | null {
  if (!Number.isFinite(bpm)) {
    return null;
  }
  return Math.min(MAX_TEMPO_BPM, Math.max(MIN_TEMPO_BPM, bpm));
}

/** Parses a tempo typed by a user, e.g. "92.5". Null when it is not a number. */
export function parseTempo(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return null;
  }
  return normalizeTempo(Number(trimmed));
}

/** Seconds taken by a length at a tempo given in quarter-note beats per minute. */
export function wholeNotesToSeconds(wholeNotes: number, bpm: number): number {
  return (wholeNotes * 240) / bpm;
}

/** Seconds taken by a duration at the given tempo. */
export function durationToSeconds(value: Duration, bpm: number): number {
  return wholeNotesToSeconds(fractionToNumber(value), bpm);
}
