/**
 * Exact rational arithmetic for musical time.
 *
 * Positions and lengths are measured in whole notes and kept as fractions, so
 * triplets (1/12, 1/6, ...) add up exactly and nothing drifts over a long loop.
 * Conversion to seconds or to a transport's ticks happens once, at the edge.
 */

/** A rational number in lowest terms with a positive denominator. */
export interface Fraction {
  readonly num: number;
  readonly den: number;
}

function greatestCommonDivisor(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    [x, y] = [y, x % y];
  }
  return x;
}

/**
 * Builds a fraction in lowest terms.
 * @throws RangeError when either part is not a safe integer or the denominator is zero.
 */
export function fraction(num: number, den: number = 1): Fraction {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den)) {
    throw new RangeError(`Fraction parts must be safe integers, got ${num}/${den}`);
  }
  if (den === 0) {
    throw new RangeError('Fraction denominator must not be zero');
  }
  if (num === 0) {
    return ZERO;
  }
  const sign = den < 0 ? -1 : 1;
  const divisor = greatestCommonDivisor(num, den);
  return Object.freeze({ num: (sign * num) / divisor, den: (sign * den) / divisor });
}

export const ZERO: Fraction = Object.freeze({ num: 0, den: 1 });
export const ONE: Fraction = Object.freeze({ num: 1, den: 1 });

/**
 * The two numerators written over the least common denominator. Scaling by
 * the shared part of the denominators only keeps the numbers small: fractions
 * on one grid (all durations are) never need a denominator finer than that grid.
 */
function overCommonDenominator(
  a: Fraction,
  b: Fraction,
): { readonly aNum: number; readonly bNum: number; readonly den: number } {
  const shared = greatestCommonDivisor(a.den, b.den);
  const aScale = b.den / shared;
  const bScale = a.den / shared;
  return { aNum: a.num * aScale, bNum: b.num * bScale, den: a.den * aScale };
}

export function addFractions(a: Fraction, b: Fraction): Fraction {
  const { aNum, bNum, den } = overCommonDenominator(a, b);
  return fraction(aNum + bNum, den);
}

export function subtractFractions(a: Fraction, b: Fraction): Fraction {
  const { aNum, bNum, den } = overCommonDenominator(a, b);
  return fraction(aNum - bNum, den);
}

export function multiplyFractions(a: Fraction, b: Fraction): Fraction {
  return fraction(a.num * b.num, a.den * b.den);
}

/** @throws RangeError when dividing by zero. */
export function divideFractions(a: Fraction, b: Fraction): Fraction {
  return fraction(a.num * b.den, a.den * b.num);
}

export function sumFractions(values: Iterable<Fraction>): Fraction {
  let total = ZERO;
  for (const value of values) {
    total = addFractions(total, value);
  }
  return total;
}

/** Negative when a < b, zero when equal, positive when a > b. */
export function compareFractions(a: Fraction, b: Fraction): number {
  const { aNum, bNum } = overCommonDenominator(a, b);
  return aNum - bNum;
}

export function fractionsEqual(a: Fraction, b: Fraction): boolean {
  return a.num === b.num && a.den === b.den;
}

export function minFraction(a: Fraction, b: Fraction): Fraction {
  return compareFractions(a, b) <= 0 ? a : b;
}

export function maxFraction(a: Fraction, b: Fraction): Fraction {
  return compareFractions(a, b) >= 0 ? a : b;
}

export function fractionToNumber(value: Fraction): number {
  return value.num / value.den;
}

/**
 * The nearest fraction with the given denominator, e.g. to snap a measured
 * length onto a grid. Ties round up.
 */
export function roundToDenominator(value: number, den: number): Fraction {
  return fraction(Math.round(value * den), den);
}

const FRACTION_PATTERN = /^\s*(\d+)\s*(?:\/\s*(\d+)\s*)?$/;

/**
 * Parses "1/4", "2/3" or "1". Returns null for anything else, including a zero
 * denominator. Never evaluates the text.
 */
export function parseFraction(text: string): Fraction | null {
  const match = FRACTION_PATTERN.exec(text);
  if (match === null) {
    return null;
  }
  const num = Number(match[1]);
  const den = match[2] === undefined ? 1 : Number(match[2]);
  if (den === 0 || !Number.isSafeInteger(num) || !Number.isSafeInteger(den)) {
    return null;
  }
  return fraction(num, den);
}

/** "1/4" for proper fractions, "1" when the denominator is one. */
export function formatFraction(value: Fraction): string {
  return value.den === 1 ? `${value.num}` : `${value.num}/${value.den}`;
}
