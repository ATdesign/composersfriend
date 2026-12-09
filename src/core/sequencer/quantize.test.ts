import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { MidiNote } from '../pitch/types.ts';
import {
  CHORD_DURATION_LADDER,
  type Duration,
  duration,
  durationToSeconds,
  isOnLadder,
  NOTE_DURATION_LADDER,
} from '../time/duration.ts';
import {
  compareFractions,
  divideFractions,
  type Fraction,
  fraction,
  multiplyFractions,
  sumFractions,
  ZERO,
} from '../time/fraction.ts';
import {
  assertGridOnLadder,
  MAX_TAKE_SLOTS,
  quantizeNotes,
  splitIntoLadderDurations,
} from './quantize.ts';
import type { QuantizedStep, QuantizeOptions, RecordedNote } from './types.ts';

// ---------------------------------------------------------------------------
// Fixtures: at 120 beats per minute a sixteenth note lasts exactly 125 ms
// ---------------------------------------------------------------------------

const SIXTEENTH = duration(1, 16);
const SIXTEENTH_MS = 125;

const sixteenthsAt120: QuantizeOptions = {
  tempoBpm: 120,
  grid: SIXTEENTH,
  ladder: NOTE_DURATION_LADDER,
};

function played(pitch: MidiNote, onMs: number, offMs: number | null): RecordedNote {
  return { pitch, onMs, offMs };
}

function attack(pitch: MidiNote, num: number, den: number): QuantizedStep {
  return { pitch, duration: duration(num, den), tie: false };
}

function tied(pitch: MidiNote, num: number, den: number): QuantizedStep {
  return { pitch, duration: duration(num, den), tie: true };
}

function rest(num: number, den: number): QuantizedStep {
  return { pitch: null, duration: duration(num, den), tie: false };
}

function tiedRest(num: number, den: number): QuantizedStep {
  return { pitch: null, duration: duration(num, den), tie: true };
}

// ---------------------------------------------------------------------------
// Reading a result back: tied pieces merged, lengths counted in grid slots
// ---------------------------------------------------------------------------

/** A note or a rest as it sounds: one attack with everything tied onto it. */
interface Run {
  readonly pitch: MidiNote | null;
  readonly slots: number;
}

function slotsIn(length: Fraction, grid: Duration): number {
  const slots = divideFractions(length, grid);
  expect(slots.den, 'a length that is a whole number of grid slots').toBe(1);
  return slots.num;
}

function runsOf(steps: readonly QuantizedStep[], grid: Duration): Run[] {
  const runs: Run[] = [];
  for (const step of steps) {
    const slots = slotsIn(step.duration, grid);
    const open = runs.at(-1);
    if (step.tie && open !== undefined) {
      expect(step.pitch, 'a tied piece continues the same thing').toBe(open.pitch);
      runs[runs.length - 1] = { pitch: open.pitch, slots: open.slots + slots };
    } else {
      expect(step.tie, 'the first step cannot be tied').toBe(false);
      runs.push({ pitch: step.pitch, slots });
    }
  }
  return runs;
}

function totalOf(steps: readonly QuantizedStep[]): Fraction {
  return sumFractions(steps.map((step) => step.duration));
}

function slotsTimesGrid(slots: number, grid: Duration): Fraction {
  return multiplyFractions(fraction(slots), grid);
}

function gridLengthInMs(options: QuantizeOptions): number {
  return durationToSeconds(options.grid, options.tempoBpm) * 1000;
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const arbitraryGrid: fc.Arbitrary<Duration> = fc.constantFrom(...NOTE_DURATION_LADDER);

const arbitraryOptions: fc.Arbitrary<QuantizeOptions> = fc.record({
  tempoBpm: fc.integer({ min: 20, max: 400 }),
  grid: arbitraryGrid,
  ladder: fc.constant(NOTE_DURATION_LADDER),
});

const arbitraryPitch: fc.Arbitrary<MidiNote> = fc.integer({ min: 0, max: 127 });

/** Anything a keyboard can send: overlaps, chords, keys never released, releases before the press. */
const arbitraryNote: fc.Arbitrary<RecordedNote> = fc
  .record({
    pitch: arbitraryPitch,
    onMs: fc.integer({ min: 0, max: 20_000 }),
    heldMs: fc.option(fc.integer({ min: -200, max: 4_000 })),
  })
  .map(({ pitch, onMs, heldMs }) => played(pitch, onMs, heldMs === null ? null : onMs + heldMs));

const arbitraryNotes: fc.Arbitrary<RecordedNote[]> = fc.array(arbitraryNote, {
  minLength: 1,
  maxLength: 40,
});

/** One note of a performance that was meant to sit on the grid. */
interface IntendedNote {
  readonly pitch: MidiNote;
  /** How long the key is held, in slots. */
  readonly heldSlots: number;
  /** Slots from this onset to the next one. */
  readonly slotsToNext: number;
  /** How far the press and the release miss their slot, as a share of one slot. */
  readonly onsetError: number;
  readonly releaseError: number;
}

/** Small enough that two errors together still stay within half a slot of the intended one. */
const arbitraryTimingError: fc.Arbitrary<number> = fc.double({
  min: -0.2,
  max: 0.2,
  noNaN: true,
});

const arbitraryPerformance: fc.Arbitrary<IntendedNote[]> = fc.array(
  fc.record({
    pitch: arbitraryPitch,
    heldSlots: fc.integer({ min: 1, max: 40 }),
    slotsToNext: fc.integer({ min: 1, max: 40 }),
    onsetError: arbitraryTimingError,
    releaseError: arbitraryTimingError,
  }),
  { minLength: 1, maxLength: 60 },
);

/** Plays the intended notes with their timing errors, starting at an arbitrary clock time. */
function perform(
  intended: readonly IntendedNote[],
  gridMs: number,
  startMs: number,
): RecordedNote[] {
  const notes: RecordedNote[] = [];
  let onsetSlot = 0;
  for (const note of intended) {
    const onMs = startMs + (onsetSlot + note.onsetError) * gridMs;
    const offMs = startMs + (onsetSlot + note.heldSlots + note.releaseError) * gridMs;
    notes.push(played(note.pitch, onMs, offMs));
    onsetSlot += note.slotsToNext;
  }
  return notes;
}

/** What the performance should come out as: every note cut at the next onset, the gaps as rests. */
function intendedRuns(intended: readonly IntendedNote[]): Run[] {
  return intended.flatMap((note, index) => {
    const isLast = index === intended.length - 1;
    const soundingSlots = isLast ? note.heldSlots : Math.min(note.heldSlots, note.slotsToNext);
    const restSlots = isLast ? 0 : note.slotsToNext - soundingSlots;
    const sounding: Run = { pitch: note.pitch, slots: soundingSlots };
    return restSlots > 0 ? [sounding, { pitch: null, slots: restSlots }] : [sounding];
  });
}

// ---------------------------------------------------------------------------

describe('quantizeNotes', () => {
  it('gives an empty list for an empty take', () => {
    expect(quantizeNotes([], sixteenthsAt120)).toEqual([]);
  });

  describe('snapping', () => {
    it('rounds the length of a note to the nearest grid slot', () => {
      const slightlyLong = [played(60, 0, 2 * SIXTEENTH_MS + 30)];
      const slightlyShort = [played(60, 0, 2 * SIXTEENTH_MS - 30)];

      expect(quantizeNotes(slightlyLong, sixteenthsAt120)).toEqual([attack(60, 1, 8)]);
      expect(quantizeNotes(slightlyShort, sixteenthsAt120)).toEqual([attack(60, 1, 8)]);
    });

    it('starts the take at the first onset, with no rest before it', () => {
      const notes = [played(60, 5_000, 5_125), played(62, 5_125, 5_250)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([attack(60, 1, 16), attack(62, 1, 16)]);
    });

    it('measures later onsets from the first onset, not from zero', () => {
      // 40 ms is not on any 125 ms slot counted from zero, but the second note is exactly two slots later.
      const notes = [played(60, 40, 165), played(62, 290, 415)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([
        attack(60, 1, 16),
        rest(1, 16),
        attack(62, 1, 16),
      ]);
    });

    it.each([
      ['is far shorter than a slot', played(60, 0, 5)],
      ['is released at the moment it is pressed', played(60, 0, 0)],
      ['is released before it is pressed', played(60, 1_000, 400)],
    ])('gives a note one slot when it %s', (_description, note) => {
      expect(quantizeNotes([note], sixteenthsAt120)).toEqual([attack(60, 1, 16)]);
    });

    it('sizes the grid from the tempo', () => {
      const halfSecond = [played(60, 0, 500)];

      expect(quantizeNotes(halfSecond, sixteenthsAt120)).toEqual([attack(60, 1, 4)]);
      expect(quantizeNotes(halfSecond, { ...sixteenthsAt120, tempoBpm: 60 })).toEqual([
        attack(60, 1, 8),
      ]);
    });

    it('orders notes by onset, whatever order they are given in', () => {
      const notes = [played(64, 500, 750), played(60, 0, 250), played(62, 250, 500)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([
        attack(60, 1, 8),
        attack(62, 1, 8),
        attack(64, 1, 8),
      ]);
    });
  });

  describe('long notes', () => {
    it('splits a length that is no ladder rung into tied pieces, longest first', () => {
      const sevenSlots = [played(60, 0, 7 * SIXTEENTH_MS)];

      expect(quantizeNotes(sevenSlots, sixteenthsAt120)).toEqual([
        attack(60, 1, 4),
        tied(60, 1, 8),
        tied(60, 1, 16),
      ]);
    });

    it('repeats the longest rung for a note longer than the ladder reaches', () => {
      const fortySlots = [played(60, 0, 40 * SIXTEENTH_MS)];

      expect(quantizeNotes(fortySlots, sixteenthsAt120)).toEqual([
        attack(60, 1, 1),
        tied(60, 1, 1),
        tied(60, 1, 2),
      ]);
    });

    it('does not tie a repeated pitch: every played note attacks', () => {
      const notes = [played(60, 0, 250), played(60, 250, 500)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([attack(60, 1, 8), attack(60, 1, 8)]);
    });
  });

  describe('gaps', () => {
    it('writes the silence before the next onset as a rest', () => {
      const notes = [played(60, 0, 250), played(62, 500, 750)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([
        attack(60, 1, 8),
        rest(1, 8),
        attack(62, 1, 8),
      ]);
    });

    it('splits a long rest into tied rests', () => {
      const notes = [played(60, 0, 250), played(62, 1_000, 1_125)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([
        attack(60, 1, 8),
        rest(1, 4),
        tiedRest(1, 8),
        attack(62, 1, 16),
      ]);
    });

    it('adds no rest after the last note', () => {
      const notes = [played(60, 0, 125)];

      expect(quantizeNotes(notes, { ...sixteenthsAt120, endMs: 10_000 })).toEqual([
        attack(60, 1, 16),
      ]);
    });
  });

  describe('overlapping notes', () => {
    it('cuts a note at the next onset', () => {
      const notes = [played(60, 0, 1_000), played(62, 250, 500)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([attack(60, 1, 8), attack(62, 1, 8)]);
    });

    it('does not bring a cut note back: the silence after the cutting note is a rest', () => {
      const notes = [played(60, 0, 2_000), played(62, 250, 375), played(64, 750, 875)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([
        attack(60, 1, 8),
        attack(62, 1, 16),
        rest(1, 8),
        tiedRest(1, 16),
        attack(64, 1, 16),
      ]);
    });
  });

  describe('simultaneous onsets', () => {
    it('spreads a chord over successive slots, in the order the notes were given', () => {
      const chord = [played(60, 0, 500), played(64, 0, 500), played(67, 0, 500)];

      expect(quantizeNotes(chord, sixteenthsAt120)).toEqual([
        attack(60, 1, 16),
        attack(64, 1, 16),
        attack(67, 1, 8),
      ]);
    });

    it('moves an onset that snaps to a taken slot to the next one', () => {
      // 20 ms after the first note is still slot 0, which the first note holds.
      const notes = [played(60, 0, 125), played(62, 20, 125), played(64, 500, 625)];

      expect(quantizeNotes(notes, sixteenthsAt120)).toEqual([
        attack(60, 1, 16),
        attack(62, 1, 16),
        rest(1, 8),
        attack(64, 1, 16),
      ]);
    });

    it('gives a displaced note one slot even when it was released before that slot', () => {
      const flam = [played(60, 0, 30), played(62, 10, 40), played(64, 20, 50)];

      expect(quantizeNotes(flam, sixteenthsAt120)).toEqual([
        attack(60, 1, 16),
        attack(62, 1, 16),
        attack(64, 1, 16),
      ]);
    });
  });

  describe('held notes', () => {
    it('ends a note that was never released at endMs', () => {
      const notes = [played(60, 0, null)];

      expect(quantizeNotes(notes, { ...sixteenthsAt120, endMs: 500 })).toEqual([attack(60, 1, 4)]);
    });

    it('gives a note that was never released one slot when no end time is known', () => {
      expect(quantizeNotes([played(60, 0, null)], sixteenthsAt120)).toEqual([attack(60, 1, 16)]);
    });

    it('cuts a held note at the next onset like any other', () => {
      const notes = [played(60, 0, null), played(62, 500, 625)];

      expect(quantizeNotes(notes, { ...sixteenthsAt120, endMs: 5_000 })).toEqual([
        attack(60, 1, 4),
        attack(62, 1, 16),
      ]);
    });

    it('prefers the release of a note over endMs', () => {
      const notes = [played(60, 0, 250)];

      expect(quantizeNotes(notes, { ...sixteenthsAt120, endMs: 5_000 })).toEqual([
        attack(60, 1, 8),
      ]);
    });
  });

  describe('the grid and the ladder', () => {
    it('uses the rungs that are whole multiples of a triplet grid', () => {
      const triplets: QuantizeOptions = {
        tempoBpm: 120,
        grid: duration(1, 12),
        ladder: NOTE_DURATION_LADDER,
      };
      const fiveSlots = [played(60, 0, 5 * gridLengthInMs(triplets))];

      expect(quantizeNotes(fiveSlots, triplets)).toEqual([attack(60, 1, 3), tied(60, 1, 12)]);
    });

    it.each([
      ['a length the ladder does not offer', duration(1, 5), NOTE_DURATION_LADDER],
      ['a rung of another ladder', duration(1, 32), CHORD_DURATION_LADDER],
    ])('throws RangeError when the grid is %s', (_description, grid, ladder) => {
      const options: QuantizeOptions = { tempoBpm: 120, grid, ladder };

      expect(() => quantizeNotes([played(60, 0, 100)], options)).toThrow(RangeError);
    });

    it('throws RangeError for a grid that is not on the ladder even when the take is empty', () => {
      const options: QuantizeOptions = { ...sixteenthsAt120, grid: duration(1, 5) };

      expect(() => quantizeNotes([], options)).toThrow(RangeError);
    });

    it.each([0, -120, Number.NaN, Number.POSITIVE_INFINITY])(
      'throws RangeError for the tempo %s',
      (tempoBpm) => {
        const options: QuantizeOptions = { ...sixteenthsAt120, tempoBpm };

        expect(() => quantizeNotes([played(60, 0, 100)], options)).toThrow(RangeError);
      },
    );
  });

  describe('the longest take', () => {
    it('writes a take that ends exactly on the last slot allowed', () => {
      const wholeTake = [played(60, 0, MAX_TAKE_SLOTS * SIXTEENTH_MS)];

      const steps = quantizeNotes(wholeTake, sixteenthsAt120);

      expect(sumFractions(steps.map((step) => step.duration))).toEqual(
        fraction(MAX_TAKE_SLOTS, 16),
      );
    });

    it('throws RangeError for a note held one slot beyond it', () => {
      const tooLong = [played(60, 0, (MAX_TAKE_SLOTS + 1) * SIXTEENTH_MS)];

      expect(() => quantizeNotes(tooLong, sixteenthsAt120)).toThrow(RangeError);
    });

    it('throws RangeError for a last note that starts beyond it', () => {
      const lateNote = [played(60, 0, 100), played(62, MAX_TAKE_SLOTS * SIXTEENTH_MS, null)];

      expect(() => quantizeNotes(lateNote, sixteenthsAt120)).toThrow(RangeError);
    });

    it('throws RangeError at once for times from two clocks, instead of writing millions of steps', () => {
      const milliseconds = [played(60, 100_000, null)];
      const options: QuantizeOptions = { ...sixteenthsAt120, endMs: 1_700_000_000_000 };

      expect(() => quantizeNotes(milliseconds, options)).toThrow(RangeError);
    });

    it('does not count a long held note that a later note cuts short', () => {
      const cutShort = [played(60, 0, 1_700_000_000_000), played(62, 500, 750)];

      expect(quantizeNotes(cutShort, sixteenthsAt120)).toEqual([
        attack(60, 1, 4),
        attack(62, 1, 8),
      ]);
    });
  });

  describe('properties', () => {
    it('recovers a performance played loosely on the grid, without drift however long it is', () => {
      fc.assert(
        fc.property(
          arbitraryPerformance,
          arbitraryOptions,
          fc.integer({ min: 0, max: 100_000 }),
          (intended, options, startMs) => {
            const notes = perform(intended, gridLengthInMs(options), startMs);
            const expectedRuns = intendedRuns(intended);
            const expectedSlots = expectedRuns.reduce((total, run) => total + run.slots, 0);

            const steps = quantizeNotes(notes, options);

            expect(runsOf(steps, options.grid)).toEqual(expectedRuns);
            expect(totalOf(steps)).toEqual(slotsTimesGrid(expectedSlots, options.grid));
          },
        ),
      );
    });

    it('writes only ladder lengths, whatever is played', () => {
      fc.assert(
        fc.property(arbitraryNotes, arbitraryOptions, (notes, options) => {
          for (const step of quantizeNotes(notes, options)) {
            expect(isOnLadder(options.ladder, step.duration)).toBe(true);
          }
        }),
      );
    });

    it('writes one attack per played note, in onset order, and starts with the first', () => {
      fc.assert(
        fc.property(arbitraryNotes, arbitraryOptions, (notes, options) => {
          const steps = quantizeNotes(notes, options);
          const attackedPitches = runsOf(steps, options.grid)
            .filter((run) => run.pitch !== null)
            .map((run) => run.pitch);
          const pitchesByOnset = notes
            .toSorted((a, b) => a.onMs - b.onMs)
            .map((note) => note.pitch);

          expect(attackedPitches).toEqual(pitchesByOnset);
          expect(steps[0]).toMatchObject({ pitch: pitchesByOnset[0], tie: false });
        }),
      );
    });

    it('puts every onset on its nearest free slot and ends at the last onset plus the last length', () => {
      fc.assert(
        fc.property(
          arbitraryNotes,
          arbitraryOptions,
          fc.option(fc.integer({ min: 0, max: 30_000 })),
          (notes, baseOptions, endMs) => {
            const options = endMs === null ? baseOptions : { ...baseOptions, endMs };
            const gridMs = gridLengthInMs(options);
            const byOnset = notes.toSorted((a, b) => a.onMs - b.onMs);
            const firstOnMs = byOnset[0]?.onMs ?? 0;
            const slotAt = (timeMs: number): number => Math.round((timeMs - firstOnMs) / gridMs);

            // The rule as the specification states it, written out independently.
            const expectedOnsetSlots: number[] = [];
            for (const note of byOnset) {
              const previous = expectedOnsetSlots.at(-1);
              const nearest = slotAt(note.onMs);
              expectedOnsetSlots.push(
                previous === undefined ? nearest : Math.max(nearest, previous + 1),
              );
            }
            const lastNote = byOnset.at(-1);
            const lastOnsetSlot = expectedOnsetSlots.at(-1) ?? 0;
            const lastEndMs = lastNote?.offMs ?? endMs ?? lastNote?.onMs ?? 0;
            const lastLengthSlots = Math.max(1, slotAt(lastEndMs) - lastOnsetSlot);

            const steps = quantizeNotes(notes, options);

            const onsetSlots: number[] = [];
            let position = 0;
            for (const run of runsOf(steps, options.grid)) {
              if (run.pitch !== null) {
                onsetSlots.push(position);
              }
              position += run.slots;
            }
            expect(onsetSlots).toEqual(expectedOnsetSlots);
            expect(totalOf(steps)).toEqual(
              slotsTimesGrid(lastOnsetSlot + lastLengthSlots, options.grid),
            );
          },
        ),
      );
    });
  });
});

describe('assertGridOnLadder', () => {
  it('lets a length of the ladder pass', () => {
    expect(() => assertGridOnLadder(SIXTEENTH, NOTE_DURATION_LADDER)).not.toThrow();
    expect(() => assertGridOnLadder(duration(2, 32), NOTE_DURATION_LADDER)).not.toThrow();
  });

  it('throws RangeError naming a grid the ladder does not offer', () => {
    expect(() => assertGridOnLadder(duration(1, 32), CHORD_DURATION_LADDER)).toThrow(
      new RangeError('The grid 1/32 is not on the duration ladder'),
    );
  });
});

describe('splitIntoLadderDurations', () => {
  it('returns a ladder length as it is', () => {
    expect(splitIntoLadderDurations(duration(1, 4), SIXTEENTH, NOTE_DURATION_LADDER)).toEqual([
      duration(1, 4),
    ]);
  });

  it('takes the longest fitting length first', () => {
    expect(splitIntoLadderDurations(duration(15, 16), SIXTEENTH, NOTE_DURATION_LADDER)).toEqual([
      duration(1, 2),
      duration(1, 4),
      duration(1, 8),
      duration(1, 16),
    ]);
  });

  it('skips rungs that are not whole multiples of the grid, even when they would fit', () => {
    // 1/6 fits into 3/16, but would leave 1/48, which no rung can fill.
    expect(splitIntoLadderDurations(duration(3, 16), SIXTEENTH, NOTE_DURATION_LADDER)).toEqual([
      duration(1, 8),
      duration(1, 16),
    ]);
  });

  it('uses triplet and straight rungs alike on a triplet grid', () => {
    const elevenTwelfths = splitIntoLadderDurations(
      duration(11, 12),
      duration(1, 12),
      NOTE_DURATION_LADDER,
    );

    expect(elevenTwelfths).toEqual([duration(2, 3), duration(1, 4)]);
  });

  it('repeats the longest rung for a length beyond the ladder', () => {
    expect(splitIntoLadderDurations(duration(5, 2), SIXTEENTH, NOTE_DURATION_LADDER)).toEqual([
      duration(1, 1),
      duration(1, 1),
      duration(1, 2),
    ]);
  });

  it('accepts a ladder that is not sorted', () => {
    const unsorted = [duration(1, 4), duration(1, 16), duration(1, 2), duration(1, 8)];

    expect(splitIntoLadderDurations(duration(7, 16), SIXTEENTH, unsorted)).toEqual([
      duration(1, 4),
      duration(1, 8),
      duration(1, 16),
    ]);
  });

  it('throws RangeError when the grid is not on the ladder', () => {
    expect(() =>
      splitIntoLadderDurations(duration(1, 4), duration(1, 64), NOTE_DURATION_LADDER),
    ).toThrow(RangeError);
  });

  it.each([
    ['is not a whole multiple of the grid', duration(1, 12)],
    ['is shorter than the grid', duration(1, 32)],
    ['is zero', ZERO],
    ['is negative', fraction(-1, 4)],
  ])('throws RangeError when the length %s', (_description, length) => {
    expect(() => splitIntoLadderDurations(length, SIXTEENTH, NOTE_DURATION_LADDER)).toThrow(
      RangeError,
    );
  });

  it('adds up exactly to the length, in ladder lengths on the grid, longest first', () => {
    fc.assert(
      fc.property(arbitraryGrid, fc.integer({ min: 1, max: 2_000 }), (grid, slots) => {
        const length = slotsTimesGrid(slots, grid);

        const pieces = splitIntoLadderDurations(length, grid, NOTE_DURATION_LADDER);

        expect(sumFractions(pieces)).toEqual(length);
        for (const [index, piece] of pieces.entries()) {
          const previous = pieces[index - 1] ?? piece;
          expect(isOnLadder(NOTE_DURATION_LADDER, piece)).toBe(true);
          expect(divideFractions(piece, grid).den).toBe(1);
          expect(compareFractions(previous, piece)).toBeGreaterThanOrEqual(0);
        }
      }),
    );
  });
});
