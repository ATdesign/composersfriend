/**
 * Where everything of a sequencer's timeline is drawn: one block for every
 * event of the loop, as wide as the event is long, and under the blocks a
 * ruler with a tick for every beat.
 *
 * A step that is tied to the one before it has no block of its own: the
 * compiled timeline has already merged it into its event. Because the blocks
 * are laid out from that timeline in one pass, on every drawing, there is
 * nothing stored that could point at a block that is gone.
 */

import { type CompiledTimeline, fractionToNumber, type StepId } from '../../core/index.ts';

/** The width of the whole timeline, in its own units. */
export const TIMELINE_WIDTH = 720;
/** The height of a block, the gap between two blocks, and the height of the ruler under them. */
export const TIMELINE_BLOCK_HEIGHT = 12;
const BLOCK_GAP = 1;
export const TIMELINE_RULER_HEIGHT = 8;
/** However short an event is, its block is at least this wide while there is room for it. */
const MIN_BLOCK_WIDTH = 3;
/** Ticks closer together than this are left out: every beat first, then every bar. */
const MIN_TICK_SPACING = 4;
const BEAT = 1 / 4;
const BEATS_PER_BAR = 4;

/** The block of one event. */
export interface TimelineBlock {
  readonly eventIndex: number;
  /** The steps the block stands for: the head of the event and every step tied onto it. */
  readonly stepIds: readonly StepId[];
  readonly rest: boolean;
  readonly x: number;
  readonly width: number;
}

/** A tick of the ruler. */
export interface TimelineTick {
  readonly x: number;
  /** True for the first beat of a bar, which gets a longer tick. */
  readonly bar: boolean;
}

export interface TimelineLayout {
  readonly blocks: readonly TimelineBlock[];
  readonly ticks: readonly TimelineTick[];
}

/**
 * Shares a width among lengths: each gets its share in proportion, but none
 * less than the minimum while there is room. When even the minimum does not
 * fit for all, everyone gets the same, smaller share. Every share is above zero.
 */
export function shareWidth(lengths: readonly number[], width: number, minimum: number): number[] {
  if (lengths.length * minimum >= width) {
    return lengths.map(() => width / lengths.length);
  }
  // Raise the shortest to the minimum, one round at a time, and share what is left among the rest.
  let raised = new Set<number>();
  for (;;) {
    const left = width - raised.size * minimum;
    const sum = lengths.reduce(
      (total, length, index) => (raised.has(index) ? total : total + length),
      0,
    );
    const shares = lengths.map((length, index) =>
      raised.has(index) ? minimum : (length / sum) * left,
    );
    const tooNarrow = shares.flatMap((share, index) => (share < minimum ? [index] : []));
    if (tooNarrow.length === 0) {
      return shares;
    }
    raised = new Set([...raised, ...tooNarrow]);
  }
}

function ticksOf(totalWholeNotes: number): TimelineTick[] {
  const perBeat = (BEAT / totalWholeNotes) * TIMELINE_WIDTH;
  const everyBeat = perBeat >= MIN_TICK_SPACING;
  const everyBar = perBeat * BEATS_PER_BAR >= MIN_TICK_SPACING;
  if (!everyBar) {
    return [];
  }
  const beats = Math.floor(totalWholeNotes / BEAT + 1e-9);
  return Array.from({ length: beats + 1 }, (_, beat) => ({
    x: beat * perBeat,
    bar: beat % BEATS_PER_BAR === 0,
  })).filter((tick) => everyBeat || tick.bar);
}

/** The blocks and the ruler of a compiled timeline. Both are empty for a sequence without steps. */
export function timelineLayout<P>(timeline: CompiledTimeline<P>): TimelineLayout {
  const total = fractionToNumber(timeline.total);
  if (timeline.events.length === 0 || total <= 0) {
    return { blocks: [], ticks: [] };
  }
  const lengths = timeline.events.map((event) => fractionToNumber(event.length));
  const room = TIMELINE_WIDTH - BLOCK_GAP * (timeline.events.length + 1);
  // With more events than units of width there is no room for gaps: the blocks then share all of it.
  const gap = room > 0 ? BLOCK_GAP : 0;
  const widths = shareWidth(lengths, room > 0 ? room : TIMELINE_WIDTH, MIN_BLOCK_WIDTH);
  let x = gap;
  const blocks = timeline.events.map((event, index) => {
    const width = widths[index] ?? 0;
    const block = { eventIndex: event.index, stepIds: event.stepIds, rest: event.rest, x, width };
    x += width + gap;
    return block;
  });
  return { blocks, ticks: ticksOf(total) };
}
