/**
 * fast-check generators shared by the tests of the core.
 */

import fc from 'fast-check';
import { type Duration, duration, TICKS_PER_WHOLE_NOTE } from '../time/duration.ts';

const LARGEST_GENERATED_PART = 64;

/** Every denominator up to 64 that a duration may have: the ones that divide a whole note into ticks. */
const DURATION_DENOMINATORS: readonly number[] = Array.from(
  { length: LARGEST_GENERATED_PART },
  (_, index) => index + 1,
).filter((den) => TICKS_PER_WHOLE_NOTE % den === 0);

/** Any duration with small parts: on and off the ladders, tuplets and lengths beyond a whole note included. */
export const anyDuration: fc.Arbitrary<Duration> = fc
  .tuple(
    fc.integer({ min: 1, max: LARGEST_GENERATED_PART }),
    fc.constantFrom(...DURATION_DENOMINATORS),
  )
  .map(([num, den]) => duration(num, den));
