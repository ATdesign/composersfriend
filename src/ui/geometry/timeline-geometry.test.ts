import { describe, expect, it } from 'vitest';
import {
  type ChordPayload,
  type CompiledTimeline,
  chordKind,
  compile,
  duration,
  type Sequence,
} from '../../core/index.ts';
import { shareWidth, TIMELINE_WIDTH, timelineLayout } from './timeline-geometry.ts';

type Entry = readonly [length: readonly [number, number], tie?: boolean, root?: number];

/** A compiled timeline of chords with the given lengths; a tied entry repeats the chord before it. */
function timelineOf(entries: readonly Entry[]): CompiledTimeline<ChordPayload> {
  const sequence: Sequence<ChordPayload> = {
    id: 'q1',
    name: null,
    steps: entries.map(([[num, den], tie = false, root = 0], index) => ({
      id: `s${index + 2}`,
      duration: duration(num, den),
      tie,
      rest: false,
      payload: { root, quality: 'maj', octave: 3 },
    })),
  };
  return compile(sequence, chordKind);
}

describe('shareWidth', () => {
  it('shares a width in proportion to the lengths', () => {
    expect(shareWidth([1, 1, 2], 400, 3)).toEqual([100, 100, 200]);
  });

  it('gives a short length the minimum and shares the rest among the others', () => {
    const shares = shareWidth([1, 1000, 1000], 203, 3);

    expect(shares).toEqual([3, 100, 100]);
  });

  it('raises a length that only falls short once others were raised', () => {
    // Without the first, the second would get 5 of 105; with the first raised to 10 it gets less than 10 too.
    const shares = shareWidth([1, 10, 200], 105, 10);

    expect(shares[0]).toBe(10);
    expect(shares[1]).toBe(10);
    expect(shares[2]).toBeCloseTo(85, 9);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(105, 9);
  });

  it('gives everyone the same share when the minimum does not fit for all', () => {
    expect(shareWidth([1, 5, 9, 2], 8, 3)).toEqual([2, 2, 2, 2]);
  });

  it('gives nothing to share to nobody', () => {
    expect(shareWidth([], 100, 3)).toEqual([]);
  });
});

describe('timelineLayout', () => {
  it('draws nothing for a sequence without steps', () => {
    expect(timelineLayout(timelineOf([]))).toEqual({ blocks: [], ticks: [] });
  });

  it('draws one block per event, as wide as the event is long, from left to right', () => {
    const { blocks } = timelineLayout(timelineOf([[[1, 2]], [[1, 4]], [[1, 4]]]));

    expect(blocks.map((block) => block.eventIndex)).toEqual([0, 1, 2]);
    expect(blocks[0]?.width).toBeCloseTo(2 * (blocks[1]?.width ?? Number.NaN), 9);
    expect(blocks[1]?.width).toBeCloseTo(blocks[2]?.width ?? Number.NaN, 9);
    blocks.slice(1).forEach((block, index) => {
      const before = blocks[index];
      expect(block.x).toBeCloseTo((before?.x ?? Number.NaN) + (before?.width ?? Number.NaN) + 1, 9);
    });
  });

  it('fills the width of the timeline, with a gap at both ends', () => {
    const { blocks } = timelineLayout(timelineOf([[[1, 2]], [[1, 3]], [[1, 6]]]));
    const last = blocks.at(-1);

    expect(blocks[0]?.x).toBe(1);
    expect((last?.x ?? Number.NaN) + (last?.width ?? Number.NaN)).toBeCloseTo(
      TIMELINE_WIDTH - 1,
      9,
    );
  });

  it('merges a step that is tied to the one before into one block, which stands for both steps', () => {
    const { blocks } = timelineLayout(timelineOf([[[1, 4]], [[1, 4], true], [[1, 2], false, 5]]));

    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.stepIds).toEqual(['s2', 's3']);
    expect(blocks[0]?.width).toBeCloseTo(blocks[1]?.width ?? Number.NaN, 9);
  });

  it('keeps a 1/16 step among sixteen whole notes visible (SEQ-19)', () => {
    const wholes: Entry[] = Array.from({ length: 16 }, (_, index) => [[1, 1], false, index % 12]);
    const { blocks } = timelineLayout(
      timelineOf([...wholes.slice(0, 8), [[1, 16], false, 1], ...wholes.slice(8)]),
    );

    expect(blocks).toHaveLength(17);
    expect(blocks[8]?.width).toBe(3);
    for (const block of blocks) {
      expect(block.width).toBeGreaterThanOrEqual(3);
    }
    const last = blocks.at(-1);
    expect((last?.x ?? Number.NaN) + (last?.width ?? Number.NaN)).toBeCloseTo(
      TIMELINE_WIDTH - 1,
      9,
    );
  });

  it('gives each of 240 equal steps a block of its own with a width above zero (SEQ-19)', () => {
    const steps: Entry[] = Array.from({ length: 240 }, (_, index) => [[1, 4], false, index % 12]);
    const { blocks } = timelineLayout(timelineOf(steps));

    expect(blocks).toHaveLength(240);
    for (const block of blocks) {
      expect(block.width).toBeGreaterThan(0);
    }
    blocks.slice(1).forEach((block, index) => {
      expect(block.x).toBeGreaterThan(blocks[index]?.x ?? Number.NaN);
    });
    const last = blocks.at(-1);
    expect((last?.x ?? Number.NaN) + (last?.width ?? Number.NaN)).toBeLessThanOrEqual(
      TIMELINE_WIDTH + 1e-9,
    );
  });

  it('gives a thousand steps, more than the timeline has units, blocks that still fit and still show', () => {
    const steps: Entry[] = Array.from({ length: 1000 }, (_, index) => [[1, 16], false, index % 12]);
    const { blocks } = timelineLayout(timelineOf(steps));
    const last = blocks.at(-1);

    expect(blocks).toHaveLength(1000);
    expect(blocks[0]?.width).toBeCloseTo(0.72, 9);
    expect((last?.x ?? Number.NaN) + (last?.width ?? Number.NaN)).toBeCloseTo(TIMELINE_WIDTH, 6);
  });

  describe('the ruler', () => {
    it('has a tick for every beat and a longer one for every bar', () => {
      const { ticks } = timelineLayout(timelineOf([[[1, 1]], [[1, 1], false, 5]]));

      expect(ticks).toHaveLength(9);
      expect(ticks.map((tick) => tick.bar)).toEqual([
        true,
        false,
        false,
        false,
        true,
        false,
        false,
        false,
        true,
      ]);
      expect(ticks[4]?.x).toBeCloseTo(TIMELINE_WIDTH / 2, 9);
      expect(ticks.at(-1)?.x).toBeCloseTo(TIMELINE_WIDTH, 9);
    });

    it('ends on the last whole beat of a loop that is not a whole number of beats long', () => {
      const { ticks } = timelineLayout(timelineOf([[[1, 4]], [[1, 6], false, 5]]));

      expect(ticks).toHaveLength(2);
      expect(ticks[1]?.x).toBeCloseTo(TIMELINE_WIDTH * 0.6, 9);
    });

    it('shows only the bars when the beats would stand too close, and nothing when the bars would', () => {
      const long: Entry[] = Array.from({ length: 64 }, (_, index) => [[1, 1], false, index % 12]);
      const bars = timelineLayout(timelineOf(long)).ticks;
      expect(bars).toHaveLength(65);
      expect(bars.every((tick) => tick.bar)).toBe(true);

      const veryLong: Entry[] = Array.from({ length: 200 }, (_, index) => [
        [1, 1],
        false,
        index % 12,
      ]);
      expect(timelineLayout(timelineOf(veryLong)).ticks).toEqual([]);
    });
  });
});
