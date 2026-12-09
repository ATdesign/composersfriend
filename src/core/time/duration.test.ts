import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CHORD_DURATION_LADDER,
  DEFAULT_TEMPO_BPM,
  type Duration,
  type DurationLadder,
  duration,
  durationLadder,
  durationToSeconds,
  isOnLadder,
  MAX_DURATION_WHOLE_NOTES,
  MAX_TEMPO_BPM,
  MIN_TEMPO_BPM,
  NOTE_DURATION_LADDER,
  normalizeTempo,
  parseDuration,
  parseTempo,
  stepOnLadder,
  TICKS_PER_WHOLE_NOTE,
  toDuration,
  wholeNotesToSeconds,
} from './duration.ts';
import { compareFractions, formatFraction, sumFractions } from './fraction.ts';

const anyLadder = fc.constantFrom(CHORD_DURATION_LADDER, NOTE_DURATION_LADDER);
const anyDirection = fc.constantFrom<1 | -1>(1, -1);

/** A ladder together with one of its rungs. */
const anyRung: fc.Arbitrary<readonly [DurationLadder, Duration]> = anyLadder.chain((ladder) =>
  fc.constantFrom(...ladder).map((rung): readonly [DurationLadder, Duration] => [ladder, rung]),
);

describe('duration', () => {
  it('builds a positive fraction of a whole note in lowest terms', () => {
    expect(duration(1, 4)).toEqual({ num: 1, den: 4 });
    expect(duration(2, 8)).toEqual({ num: 1, den: 4 });
    expect(duration(-1, -2)).toEqual({ num: 1, den: 2 });
  });

  it('takes whole notes when no denominator is given', () => {
    expect(duration(2)).toEqual({ num: 2, den: 1 });
  });

  it('throws a RangeError for zero and for negative lengths', () => {
    expect(() => duration(0, 4)).toThrow(RangeError);
    expect(() => duration(-1, 4)).toThrow(RangeError);
    expect(() => duration(1, -4)).toThrow(RangeError);
  });

  it('throws a RangeError for what is not a fraction at all', () => {
    expect(() => duration(1, 0)).toThrow(RangeError);
    expect(() => duration(0.5, 1)).toThrow(RangeError);
    expect(() => duration(Number.NaN)).toThrow(RangeError);
  });

  it('throws a RangeError for a length off the tick grid or beyond the longest duration', () => {
    expect(() => duration(1, 11)).toThrow(RangeError);
    expect(() => duration(MAX_DURATION_WHOLE_NOTES + 1)).toThrow(RangeError);
  });
});

describe('the tick grid', () => {
  it('holds 128th notes, triplets of triplets, quintuplets and septuplets', () => {
    for (const den of [128, 9, 5, 7, 12, 24, 96]) {
      expect(TICKS_PER_WHOLE_NOTE % den).toBe(0);
    }
  });

  it('holds every length of the built-in ladders', () => {
    for (const rung of [...CHORD_DURATION_LADDER, ...NOTE_DURATION_LADDER]) {
      expect(toDuration(rung)).toEqual(rung);
    }
  });
});

describe('toDuration', () => {
  it('gives the duration in lowest terms', () => {
    expect(toDuration({ num: 2, den: 8 })).toEqual({ num: 1, den: 4 });
    expect(toDuration({ num: -1, den: -2 })).toEqual({ num: 1, den: 2 });
    expect(toDuration({ num: 3, den: 1 })).toEqual({ num: 3, den: 1 });
  });

  it('takes the shortest and the longest duration', () => {
    expect(toDuration({ num: 1, den: TICKS_PER_WHOLE_NOTE })).not.toBeNull();
    expect(toDuration({ num: MAX_DURATION_WHOLE_NOTES, den: 1 })).not.toBeNull();
  });

  it('gives null for what is not positive', () => {
    expect(toDuration({ num: 0, den: 4 })).toBeNull();
    expect(toDuration({ num: -1, den: 4 })).toBeNull();
    expect(toDuration({ num: 1, den: -4 })).toBeNull();
  });

  it('gives null for parts that are not safe integers, and for a zero denominator', () => {
    expect(toDuration({ num: 0.5, den: 1 })).toBeNull();
    expect(toDuration({ num: 1, den: 2.5 })).toBeNull();
    expect(toDuration({ num: Number.NaN, den: 4 })).toBeNull();
    expect(toDuration({ num: 2 ** 53, den: 1 })).toBeNull();
    expect(toDuration({ num: 1, den: 0 })).toBeNull();
  });

  it('gives null for a length that is not a whole number of ticks', () => {
    expect(toDuration({ num: 1, den: 11 })).toBeNull();
    expect(toDuration({ num: 1, den: 2 * TICKS_PER_WHOLE_NOTE })).toBeNull();
    expect(toDuration({ num: 1, den: 100_000_007 })).toBeNull();
  });

  it('gives null for a length beyond the longest duration', () => {
    expect(toDuration({ num: MAX_DURATION_WHOLE_NOTES + 1, den: 1 })).toBeNull();
    expect(toDuration({ num: 2 * MAX_DURATION_WHOLE_NOTES + 1, den: 2 })).toBeNull();
  });

  it('accepts exactly the lengths whose ticks are a whole number within the limit', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000 }),
        fc.integer({ min: 1, max: 100_000 }),
        (num, den) => {
          const ticks = (num * TICKS_PER_WHOLE_NOTE) / den;
          const isDuration =
            Number.isInteger(ticks) && ticks <= MAX_DURATION_WHOLE_NOTES * TICKS_PER_WHOLE_NOTE;
          expect(toDuration({ num, den }) !== null).toBe(isDuration);
        },
      ),
    );
  });

  it('makes any number of durations add up exactly, however their denominators differ', () => {
    const anyDurations = fc.array(
      fc
        .tuple(fc.integer({ min: 1, max: 100_000 }), fc.integer({ min: 1, max: 100_000 }))
        .map(([num, den]) => toDuration({ num, den }))
        .filter((value) => value !== null),
      { maxLength: 200 },
    );
    fc.assert(
      fc.property(anyDurations, (durations) => {
        const total = sumFractions(durations);
        expect(TICKS_PER_WHOLE_NOTE % total.den).toBe(0);
      }),
    );
  });
});

describe('parseDuration', () => {
  it('reads a fraction or a whole number', () => {
    expect(parseDuration('1/4')).toEqual({ num: 1, den: 4 });
    expect(parseDuration('2/3')).toEqual({ num: 2, den: 3 });
    expect(parseDuration('1')).toEqual({ num: 1, den: 1 });
    expect(parseDuration(' 1/12 ')).toEqual({ num: 1, den: 12 });
  });

  it('gives null for zero', () => {
    expect(parseDuration('0')).toBeNull();
    expect(parseDuration('0/4')).toBeNull();
  });

  it('gives null for text that is not a fraction', () => {
    for (const text of ['', 'quarter', '1/0', '-1/4', '0.25', '1/4 sus']) {
      expect(parseDuration(text)).toBeNull();
    }
  });

  it('gives null for a fraction that is not a duration', () => {
    for (const text of ['1/11', '1/100000007', '1/9007199254740991', '257', '9007199254740991']) {
      expect(parseDuration(text)).toBeNull();
    }
  });
});

describe('durationLadder', () => {
  it('sorts the lengths, shortest first', () => {
    const ladder = durationLadder(['1/2', '1/8', '1', '1/3']);
    expect(ladder.map(formatFraction)).toEqual(['1/8', '1/3', '1/2', '1']);
  });

  it('accepts a single length', () => {
    expect(durationLadder(['1/4'])).toEqual([{ num: 1, den: 4 }]);
  });

  it('gives a ladder that cannot be modified', () => {
    expect(Object.isFrozen(durationLadder(['1/4', '1/2']))).toBe(true);
  });

  it('throws a RangeError for an empty list', () => {
    expect(() => durationLadder([])).toThrow(RangeError);
  });

  it('throws a RangeError for a text that is not a duration', () => {
    expect(() => durationLadder(['1/4', 'long'])).toThrow(RangeError);
    expect(() => durationLadder(['1/4', '0'])).toThrow(RangeError);
  });

  it('throws a RangeError when a length repeats, however it is written', () => {
    expect(() => durationLadder(['1/4', '1/2', '1/4'])).toThrow(RangeError);
    expect(() => durationLadder(['1/2', '2/4'])).toThrow(RangeError);
  });
});

describe('the built-in ladders', () => {
  it('offer the chord lengths of the legacy app', () => {
    expect(CHORD_DURATION_LADDER.map(formatFraction)).toEqual([
      '1/16',
      '1/12',
      '1/8',
      '1/6',
      '1/4',
      '1/3',
      '1/2',
      '1',
    ]);
  });

  it('offer the note lengths of the legacy saxophone app', () => {
    expect(NOTE_DURATION_LADDER.map(formatFraction)).toEqual([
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
  });

  it('are strictly ascending', () => {
    for (const ladder of [CHORD_DURATION_LADDER, NOTE_DURATION_LADDER]) {
      const sorted = [...ladder].sort(compareFractions);
      expect(sorted).toEqual(ladder);
      expect(new Set(ladder.map(formatFraction)).size).toBe(ladder.length);
    }
  });
});

describe('isOnLadder', () => {
  it('is true for a length the ladder offers, by value', () => {
    expect(isOnLadder(CHORD_DURATION_LADDER, duration(1, 4))).toBe(true);
    expect(isOnLadder(CHORD_DURATION_LADDER, duration(2, 8))).toBe(true);
    expect(isOnLadder(NOTE_DURATION_LADDER, duration(2, 3))).toBe(true);
  });

  it('is false for any other length', () => {
    expect(isOnLadder(CHORD_DURATION_LADDER, duration(2, 3))).toBe(false);
    expect(isOnLadder(CHORD_DURATION_LADDER, duration(1, 32))).toBe(false);
    expect(isOnLadder([], duration(1, 4))).toBe(false);
  });
});

describe('stepOnLadder', () => {
  it('gives the next longer length', () => {
    expect(stepOnLadder(CHORD_DURATION_LADDER, duration(1, 4), 1)).toEqual({ num: 1, den: 3 });
    expect(stepOnLadder(CHORD_DURATION_LADDER, duration(1, 2), 1)).toEqual({ num: 1, den: 1 });
  });

  it('gives the next shorter length', () => {
    expect(stepOnLadder(CHORD_DURATION_LADDER, duration(1, 4), -1)).toEqual({ num: 1, den: 6 });
    expect(stepOnLadder(CHORD_DURATION_LADDER, duration(1, 12), -1)).toEqual({ num: 1, den: 16 });
  });

  it('stops at the longest length', () => {
    expect(stepOnLadder(CHORD_DURATION_LADDER, duration(1), 1)).toEqual({ num: 1, den: 1 });
  });

  it('stops at the shortest length', () => {
    expect(stepOnLadder(CHORD_DURATION_LADDER, duration(1, 16), -1)).toEqual({ num: 1, den: 16 });
  });

  it('moves a length between two rungs to its neighbour in the requested direction', () => {
    const offLadder = duration(3, 16);
    expect(stepOnLadder(CHORD_DURATION_LADDER, offLadder, 1)).toEqual({ num: 1, den: 4 });
    expect(stepOnLadder(CHORD_DURATION_LADDER, offLadder, -1)).toEqual({ num: 1, den: 6 });
  });

  it('leaves a length beyond the longest rung alone when asked for a longer one', () => {
    const twoWholeNotes = duration(2);
    expect(stepOnLadder(CHORD_DURATION_LADDER, twoWholeNotes, 1)).toBe(twoWholeNotes);
  });

  it('leaves a length below the shortest rung alone when asked for a shorter one', () => {
    const sixtyFourth = duration(1, 64);
    expect(stepOnLadder(CHORD_DURATION_LADDER, sixtyFourth, -1)).toBe(sixtyFourth);
    expect(stepOnLadder(NOTE_DURATION_LADDER, sixtyFourth, -1)).toBe(sixtyFourth);
  });

  it('brings a length beyond the ladder back onto it when asked for the other direction', () => {
    expect(stepOnLadder(CHORD_DURATION_LADDER, duration(2), -1)).toEqual({ num: 1, den: 1 });
    expect(stepOnLadder(CHORD_DURATION_LADDER, duration(1, 64), 1)).toEqual({ num: 1, den: 16 });
  });

  it('never moves a length against the requested direction, on the ladder or off it', () => {
    const anyLength = fc
      .tuple(
        fc.integer({ min: 1, max: 64 }),
        fc.constantFrom(1, 2, 3, 4, 6, 8, 12, 16, 32, 64, 128),
      )
      .map(([num, den]) => duration(num, den));
    fc.assert(
      fc.property(anyLadder, anyLength, anyDirection, (ladder, length, direction) => {
        const stepped = stepOnLadder(ladder, length, direction);
        expect(compareFractions(stepped, length) * direction).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it('leaves the length alone when the ladder has no rungs', () => {
    const length = duration(1, 4);
    expect(stepOnLadder([], length, 1)).toBe(length);
    expect(stepOnLadder([], length, -1)).toBe(length);
  });

  it('always lands on the ladder, exactly one rung away or at the same end', () => {
    fc.assert(
      fc.property(anyRung, anyDirection, ([ladder, rung], direction) => {
        const index = ladder.indexOf(rung);
        const expectedIndex = Math.min(Math.max(index + direction, 0), ladder.length - 1);
        expect(stepOnLadder(ladder, rung, direction)).toBe(ladder[expectedIndex]);
      }),
    );
  });

  it('is undone by a step in the other direction, except at the ends', () => {
    fc.assert(
      fc.property(anyRung, anyDirection, ([ladder, rung], direction) => {
        const stepped = stepOnLadder(ladder, rung, direction);
        fc.pre(stepped !== rung);
        expect(stepOnLadder(ladder, stepped, direction === 1 ? -1 : 1)).toBe(rung);
      }),
    );
  });
});

describe('the tempo limits', () => {
  it('run from 20 to 400 beats per minute, starting at 120', () => {
    expect(MIN_TEMPO_BPM).toBe(20);
    expect(MAX_TEMPO_BPM).toBe(400);
    expect(DEFAULT_TEMPO_BPM).toBe(120);
  });
});

describe('normalizeTempo', () => {
  it('keeps a tempo within the limits, fractions included', () => {
    expect(normalizeTempo(120)).toBe(120);
    expect(normalizeTempo(92.5)).toBe(92.5);
    expect(normalizeTempo(MIN_TEMPO_BPM)).toBe(MIN_TEMPO_BPM);
    expect(normalizeTempo(MAX_TEMPO_BPM)).toBe(MAX_TEMPO_BPM);
  });

  it('clamps a tempo outside the limits', () => {
    expect(normalizeTempo(5)).toBe(MIN_TEMPO_BPM);
    expect(normalizeTempo(-120)).toBe(MIN_TEMPO_BPM);
    expect(normalizeTempo(0)).toBe(MIN_TEMPO_BPM);
    expect(normalizeTempo(1000)).toBe(MAX_TEMPO_BPM);
  });

  it('gives null for what is not a finite number', () => {
    expect(normalizeTempo(Number.NaN)).toBeNull();
    expect(normalizeTempo(Number.POSITIVE_INFINITY)).toBeNull();
    expect(normalizeTempo(Number.NEGATIVE_INFINITY)).toBeNull();
  });

  it('always gives a tempo within the limits and changes nothing that already is', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }), (bpm) => {
        const normalized = normalizeTempo(bpm);
        expect(normalized).toBeGreaterThanOrEqual(MIN_TEMPO_BPM);
        expect(normalized).toBeLessThanOrEqual(MAX_TEMPO_BPM);
        expect(normalizeTempo(normalized ?? Number.NaN)).toBe(normalized);
      }),
    );
  });
});

describe('parseTempo', () => {
  it('reads whole and decimal numbers', () => {
    expect(parseTempo('120')).toBe(120);
    expect(parseTempo('92.5')).toBe(92.5);
  });

  it('ignores surrounding whitespace', () => {
    expect(parseTempo('  100\n')).toBe(100);
  });

  it('clamps what it reads to the limits', () => {
    expect(parseTempo('5')).toBe(MIN_TEMPO_BPM);
    expect(parseTempo('0')).toBe(MIN_TEMPO_BPM);
    expect(parseTempo('999')).toBe(MAX_TEMPO_BPM);
  });

  it('gives null for text that is not a plain number', () => {
    for (const text of ['', ' ', 'fast', '-120', '+120', '1e3', '.5', '120.', '1,5', '120 bpm']) {
      expect(parseTempo(text)).toBeNull();
    }
  });
});

describe('wholeNotesToSeconds and durationToSeconds', () => {
  it('take two seconds for a whole note at 120 beats per minute', () => {
    expect(wholeNotesToSeconds(1, 120)).toBe(2);
    expect(durationToSeconds(duration(1), 120)).toBe(2);
  });

  it('take one beat for a quarter note', () => {
    expect(durationToSeconds(duration(1, 4), 120)).toBe(0.5);
    expect(durationToSeconds(duration(1, 4), 60)).toBe(1);
  });

  it('take no time for no length', () => {
    expect(wholeNotesToSeconds(0, 120)).toBe(0);
  });

  it('scale with the length and against the tempo', () => {
    expect(wholeNotesToSeconds(3, 90)).toBeCloseTo(8, 12);
    expect(wholeNotesToSeconds(1, 240)).toBe(1);
  });

  it('give three eighth-note triplets the time of one quarter note', () => {
    const triplet = duration(1, 12);
    const three = sumFractions([triplet, triplet, triplet]);
    expect(durationToSeconds(three, 100)).toBe(durationToSeconds(duration(1, 4), 100));
  });
});
