import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addFractions,
  compareFractions,
  divideFractions,
  type Fraction,
  formatFraction,
  fraction,
  fractionsEqual,
  fractionToNumber,
  maxFraction,
  minFraction,
  multiplyFractions,
  ONE,
  parseFraction,
  roundToDenominator,
  subtractFractions,
  sumFractions,
  ZERO,
} from './fraction.ts';

/** Small enough that sums and products of a few of them stay within safe integers. */
const anyFraction: fc.Arbitrary<Fraction> = fc
  .tuple(fc.integer({ min: -500, max: 500 }), fc.integer({ min: 1, max: 500 }))
  .map(([num, den]) => fraction(num, den));

const anyNonZeroFraction = anyFraction.filter((value) => value.num !== 0);

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? Math.abs(a) : greatestCommonDivisor(b, a % b);
}

function expectLowestTerms(value: Fraction): void {
  expect(value.den).toBeGreaterThan(0);
  expect(greatestCommonDivisor(value.num, value.den)).toBe(1);
}

describe('fraction', () => {
  it('reduces to lowest terms with a positive denominator', () => {
    expect(fraction(2, 4)).toEqual({ num: 1, den: 2 });
    expect(fraction(1, -3)).toEqual({ num: -1, den: 3 });
    expect(fraction(-6, -8)).toEqual({ num: 3, den: 4 });
  });

  it('takes a whole number when no denominator is given', () => {
    expect(fraction(3)).toEqual({ num: 3, den: 1 });
  });

  it('gives the one ZERO for every way of writing zero', () => {
    expect(fraction(0, 7)).toBe(ZERO);
    expect(fraction(0, -7)).toBe(ZERO);
    expect(fraction(-0, 7)).toBe(ZERO);
  });

  it('throws a RangeError for parts that are not safe integers', () => {
    expect(() => fraction(1.5, 2)).toThrow(RangeError);
    expect(() => fraction(1, 2.5)).toThrow(RangeError);
    expect(() => fraction(Number.NaN, 2)).toThrow(RangeError);
    expect(() => fraction(1, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => fraction(2 ** 53, 1)).toThrow(RangeError);
  });

  it('throws a RangeError for a zero denominator, also for zero over zero', () => {
    expect(() => fraction(1, 0)).toThrow(RangeError);
    expect(() => fraction(0, 0)).toThrow(RangeError);
  });

  it('gives values that cannot be modified', () => {
    expect(Object.isFrozen(fraction(1, 4))).toBe(true);
    expect(Object.isFrozen(ZERO)).toBe(true);
    expect(Object.isFrozen(ONE)).toBe(true);
  });

  it('always gives lowest terms with a positive denominator', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -10000, max: 10000 }),
        fc.integer({ min: -10000, max: 10000 }).filter((den) => den !== 0),
        (num, den) => {
          const value = fraction(num, den);
          expectLowestTerms(value);
          // Compared with === because a zero numerator makes one side -0 for a negative den.
          expect(value.num * den === num * value.den).toBe(true);
        },
      ),
    );
  });
});

describe('ZERO and ONE', () => {
  it('are zero and one', () => {
    expect(ZERO).toEqual({ num: 0, den: 1 });
    expect(ONE).toEqual({ num: 1, den: 1 });
  });
});

describe('arithmetic', () => {
  it('adds triplets exactly', () => {
    const third = fraction(1, 3);
    expect(sumFractions([third, third, third])).toEqual({ num: 1, den: 1 });
    expect(addFractions(fraction(1, 12), fraction(1, 6))).toEqual({ num: 1, den: 4 });
  });

  it('subtracts', () => {
    expect(subtractFractions(fraction(3, 4), fraction(1, 4))).toEqual({ num: 1, den: 2 });
    expect(subtractFractions(fraction(1, 4), fraction(1, 2))).toEqual({ num: -1, den: 4 });
    expect(subtractFractions(fraction(1, 3), fraction(1, 3))).toBe(ZERO);
  });

  it('adds and subtracts over the least common denominator, so large like denominators do not overflow', () => {
    const tiny = fraction(1, 100_000_000);
    expect(addFractions(tiny, tiny)).toEqual({ num: 1, den: 50_000_000 });
    expect(subtractFractions(fraction(3, 100_000_000), tiny)).toEqual({ num: 1, den: 50_000_000 });
    const large = fraction(Number.MAX_SAFE_INTEGER - 1, 40_320);
    expect(addFractions(large, fraction(1, 40_320))).toEqual(
      fraction(Number.MAX_SAFE_INTEGER, 40_320),
    );
  });

  it('throws a RangeError when a sum cannot be written with safe integers', () => {
    expect(() => addFractions(fraction(1, 100_000_007), fraction(1, 100_000_037))).toThrow(
      RangeError,
    );
  });

  it('multiplies', () => {
    expect(multiplyFractions(fraction(2, 3), fraction(3, 4))).toEqual({ num: 1, den: 2 });
    expect(multiplyFractions(fraction(2, 3), ZERO)).toBe(ZERO);
    expect(multiplyFractions(fraction(-1, 2), fraction(1, 2))).toEqual({ num: -1, den: 4 });
  });

  it('divides', () => {
    expect(divideFractions(fraction(1, 2), fraction(1, 4))).toEqual({ num: 2, den: 1 });
    expect(divideFractions(fraction(1, 2), fraction(-3, 4))).toEqual({ num: -2, den: 3 });
    expect(divideFractions(ZERO, fraction(3, 4))).toBe(ZERO);
  });

  it('throws a RangeError when dividing by zero', () => {
    expect(() => divideFractions(ONE, ZERO)).toThrow(RangeError);
    expect(() => divideFractions(ZERO, ZERO)).toThrow(RangeError);
  });

  it('sums any iterable and gives ZERO for an empty one', () => {
    expect(sumFractions([])).toBe(ZERO);
    expect(sumFractions(new Set([fraction(1, 2), fraction(1, 3)]))).toEqual({ num: 5, den: 6 });
  });

  it('adds in any order and treats ZERO as nothing', () => {
    fc.assert(
      fc.property(anyFraction, anyFraction, anyFraction, (a, b, c) => {
        expect(addFractions(a, b)).toEqual(addFractions(b, a));
        expect(addFractions(addFractions(a, b), c)).toEqual(addFractions(a, addFractions(b, c)));
        expect(addFractions(a, ZERO)).toEqual(a);
        expect(sumFractions([a, b, c])).toEqual(addFractions(addFractions(a, b), c));
      }),
    );
  });

  it('undoes an addition by subtracting and a multiplication by dividing', () => {
    fc.assert(
      fc.property(anyFraction, anyFraction, anyNonZeroFraction, (a, b, divisor) => {
        expect(subtractFractions(addFractions(a, b), b)).toEqual(a);
        expect(divideFractions(multiplyFractions(a, divisor), divisor)).toEqual(a);
        expect(multiplyFractions(a, ONE)).toEqual(a);
      }),
    );
  });

  it('agrees with floating-point arithmetic and stays in lowest terms', () => {
    fc.assert(
      fc.property(anyFraction, anyNonZeroFraction, (a, b) => {
        const x = fractionToNumber(a);
        const y = fractionToNumber(b);
        const results: readonly (readonly [Fraction, number])[] = [
          [addFractions(a, b), x + y],
          [subtractFractions(a, b), x - y],
          [multiplyFractions(a, b), x * y],
          [divideFractions(a, b), x / y],
        ];
        for (const [exact, approximate] of results) {
          expectLowestTerms(exact);
          expect(fractionToNumber(exact)).toBeCloseTo(approximate, 9);
        }
      }),
    );
  });
});

describe('comparison', () => {
  it('orders values', () => {
    expect(compareFractions(fraction(1, 3), fraction(1, 4))).toBeGreaterThan(0);
    expect(compareFractions(fraction(1, 4), fraction(1, 3))).toBeLessThan(0);
    expect(compareFractions(fraction(2, 4), fraction(1, 2))).toBe(0);
    expect(compareFractions(fraction(-1, 2), ZERO)).toBeLessThan(0);
  });

  it('compares large fractions with a shared denominator exactly', () => {
    const larger = fraction(Number.MAX_SAFE_INTEGER, 40_320);
    const smaller = fraction(Number.MAX_SAFE_INTEGER - 1, 40_320);
    expect(compareFractions(larger, smaller)).toBeGreaterThan(0);
    expect(compareFractions(smaller, larger)).toBeLessThan(0);
    expect(compareFractions(larger, larger)).toBe(0);
  });

  it('sorts a list of lengths when used as a comparator', () => {
    const sorted = [fraction(1, 2), fraction(1, 12), fraction(1, 3), fraction(1, 8)].sort(
      compareFractions,
    );
    expect(sorted.map(formatFraction)).toEqual(['1/12', '1/8', '1/3', '1/2']);
  });

  it('calls fractions equal when they have the same value', () => {
    expect(fractionsEqual(fraction(2, 4), fraction(1, 2))).toBe(true);
    expect(fractionsEqual(fraction(1, 2), fraction(1, 3))).toBe(false);
    expect(fractionsEqual(fraction(1, 2), fraction(-1, 2))).toBe(false);
  });

  it('picks the smaller and the larger of two values', () => {
    const quarter = fraction(1, 4);
    const third = fraction(1, 3);
    expect(minFraction(quarter, third)).toBe(quarter);
    expect(minFraction(third, quarter)).toBe(quarter);
    expect(maxFraction(quarter, third)).toBe(third);
    expect(maxFraction(third, quarter)).toBe(third);
  });

  it('orders like the numbers the fractions stand for', () => {
    fc.assert(
      fc.property(anyFraction, anyFraction, (a, b) => {
        const order = Math.sign(compareFractions(a, b));
        expect(order).toBe(Math.sign(fractionToNumber(a) - fractionToNumber(b)));
        // Summed rather than negated, because negating a zero gives -0, which toBe tells from 0.
        expect(Math.sign(compareFractions(b, a)) + order).toBe(0);
        expect(fractionsEqual(a, b)).toBe(order === 0);
        expect(compareFractions(minFraction(a, b), maxFraction(a, b))).toBeLessThanOrEqual(0);
        expect([a, b]).toContain(minFraction(a, b));
        expect([a, b]).toContain(maxFraction(a, b));
      }),
    );
  });
});

describe('fractionToNumber', () => {
  it('gives the value as a number', () => {
    expect(fractionToNumber(fraction(1, 4))).toBe(0.25);
    expect(fractionToNumber(fraction(-3, 2))).toBe(-1.5);
    expect(fractionToNumber(ZERO)).toBe(0);
  });
});

describe('roundToDenominator', () => {
  it('gives the nearest fraction with that denominator, in lowest terms', () => {
    expect(roundToDenominator(0.3, 4)).toEqual({ num: 1, den: 4 });
    expect(roundToDenominator(0.49, 4)).toEqual({ num: 1, den: 2 });
    expect(roundToDenominator(0.34, 3)).toEqual({ num: 1, den: 3 });
    expect(roundToDenominator(1.99, 8)).toEqual({ num: 2, den: 1 });
  });

  it('rounds a value halfway between two fractions up', () => {
    expect(roundToDenominator(0.125, 4)).toEqual({ num: 1, den: 4 });
    expect(roundToDenominator(0.375, 4)).toEqual({ num: 1, den: 2 });
    expect(roundToDenominator(-0.375, 4)).toEqual({ num: -1, den: 4 });
  });

  it('gives ZERO for a value nearest to zero', () => {
    expect(roundToDenominator(0.01, 16)).toBe(ZERO);
    expect(roundToDenominator(-0.01, 16)).toBe(ZERO);
  });

  it('throws a RangeError for a value that is not finite or a zero denominator', () => {
    expect(() => roundToDenominator(Number.NaN, 4)).toThrow(RangeError);
    expect(() => roundToDenominator(Number.POSITIVE_INFINITY, 4)).toThrow(RangeError);
    expect(() => roundToDenominator(0.5, 0)).toThrow(RangeError);
  });

  it('never moves a value by more than half a grid step', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100, max: 100, noNaN: true }),
        fc.integer({ min: 1, max: 96 }),
        (value, den) => {
          const rounded = roundToDenominator(value, den);
          expect(Math.abs(fractionToNumber(rounded) - value)).toBeLessThanOrEqual(0.5 / den + 1e-9);
          expect(den % rounded.den).toBe(0);
        },
      ),
    );
  });
});

describe('parseFraction', () => {
  it('parses and formats without evaluating text', () => {
    expect(parseFraction('1/4')).toEqual({ num: 1, den: 4 });
    expect(parseFraction('1')).toEqual({ num: 1, den: 1 });
    expect(parseFraction('1/0')).toBeNull();
    expect(parseFraction('alert(1)')).toBeNull();
    expect(formatFraction(fraction(2, 3))).toBe('2/3');
    expect(formatFraction(fraction(4, 4))).toBe('1');
  });

  it('reduces what it reads', () => {
    expect(parseFraction('2/4')).toEqual({ num: 1, den: 2 });
    expect(parseFraction('8/4')).toEqual({ num: 2, den: 1 });
  });

  it('reads zero', () => {
    expect(parseFraction('0')).toBe(ZERO);
    expect(parseFraction('0/5')).toBe(ZERO);
  });

  it('allows whitespace around the numbers and the slash', () => {
    expect(parseFraction('  3/8 ')).toEqual({ num: 3, den: 8 });
    expect(parseFraction('3 / 8')).toEqual({ num: 3, den: 8 });
    expect(parseFraction('\t2\n')).toEqual({ num: 2, den: 1 });
  });

  it('gives null for text that is not one or two runs of digits', () => {
    for (const text of ['', ' ', 'abc', '1/', '/4', '1/2/3', '1.5', '1,5', '1e3', '0x10', '1 2']) {
      expect(parseFraction(text)).toBeNull();
    }
  });

  it('gives null for signed numbers', () => {
    expect(parseFraction('-1/4')).toBeNull();
    expect(parseFraction('+1/4')).toBeNull();
    expect(parseFraction('1/-4')).toBeNull();
  });

  it('gives null for numbers too large to be exact', () => {
    expect(parseFraction('9007199254740993')).toBeNull();
    expect(parseFraction('1/9007199254740993')).toBeNull();
  });

  it('never throws, whatever the text', () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const parsed = parseFraction(text);
        expect(parsed === null || parsed.num >= 0).toBe(true);
      }),
    );
  });
});

describe('formatFraction', () => {
  it('writes numerator, slash and denominator', () => {
    expect(formatFraction(fraction(1, 4))).toBe('1/4');
    expect(formatFraction(fraction(5, 3))).toBe('5/3');
  });

  it('writes whole numbers without a denominator', () => {
    expect(formatFraction(ONE)).toBe('1');
    expect(formatFraction(ZERO)).toBe('0');
    expect(formatFraction(fraction(6, 2))).toBe('3');
  });

  it('writes the sign in front', () => {
    expect(formatFraction(fraction(1, -4))).toBe('-1/4');
    expect(formatFraction(fraction(-2))).toBe('-2');
  });

  it('writes text that parses back to the same value, for values that are not negative', () => {
    fc.assert(
      fc.property(
        anyFraction.filter((value) => value.num >= 0),
        (value) => {
          expect(parseFraction(formatFraction(value))).toEqual(value);
        },
      ),
    );
  });
});
