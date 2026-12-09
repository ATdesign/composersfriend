/**
 * Turns a sequence into the timeline that actually sounds.
 *
 * Steps become events: a step whose tie takes effect joins the event of the
 * step before it, every other step starts an event of its own. The tie rules:
 *
 *  1. A tie is a flag on the step, never a link to another step. It means
 *     "continue the previous step if it is the same thing" and is evaluated
 *     from the current order on every compile, so reordering can never leave a
 *     dangling tie.
 *  2. A tie takes effect only when the step directly before it matches: same
 *     rest state and, for sounding steps, payloads the kind calls equal.
 *     Otherwise the step sounds as a normal attack and keeps its flag, so
 *     moving it back restores the tie.
 *  3. Rests tie only to rests, whatever their payloads. A rest never extends a
 *     sounding step and a sounding step never extends a rest.
 *  4. The first step never ties backwards across the loop point.
 */

import { addFractions, type Fraction, fractionToNumber, ZERO } from '../time/fraction.ts';
import type {
  CompiledEvent,
  CompiledTimeline,
  Sequence,
  Step,
  StepId,
  StepKind,
  StepSpan,
} from './types.ts';

/** An event while tied steps can still be added to it. */
interface OpenEvent<P> extends CompiledEvent<P> {
  readonly stepIds: StepId[];
  length: Fraction;
}

/** Anything that occupies a stretch of the timeline: a step span or an event. */
interface Stretch {
  readonly start: Fraction;
  readonly length: Fraction;
}

/** What decides whether two steps or events are the same thing: a step and an event both have it. */
interface Content<P> {
  readonly rest: boolean;
  readonly payload: P;
}

/** True for two rests, whatever their payloads, and for two sounding payloads the kind calls equal. */
function isSameContent<P>(a: Content<P>, b: Content<P>, kind: StepKind<P>): boolean {
  if (a.rest || b.rest) {
    return a.rest && b.rest;
  }
  return kind.equals(a.payload, b.payload);
}

function tieTakesEffect<P>(
  step: Step<P>,
  previous: Step<P> | undefined,
  kind: StepKind<P>,
): boolean {
  return step.tie && previous !== undefined && isSameContent(previous, step, kind);
}

function openEvent<P>(
  index: number,
  head: Step<P>,
  start: Fraction,
  kind: StepKind<P>,
): OpenEvent<P> {
  return {
    index,
    stepIds: [head.id],
    start,
    length: head.duration,
    rest: head.rest,
    payload: head.payload,
    pitches: head.rest ? [] : kind.pitches(head.payload),
  };
}

/**
 * Compiles a sequence into events (what sounds) and spans (where each step
 * sits), applying the tie rules to the order the steps are in right now.
 */
export function compile<P>(sequence: Sequence<P>, kind: StepKind<P>): CompiledTimeline<P> {
  const events: OpenEvent<P>[] = [];
  const spans: StepSpan[] = [];
  let position = ZERO;

  for (const [stepIndex, step] of sequence.steps.entries()) {
    const previous = sequence.steps[stepIndex - 1];
    const tiedOnto = tieTakesEffect(step, previous, kind) ? events.at(-1) : undefined;
    if (tiedOnto === undefined) {
      events.push(openEvent(events.length, step, position, kind));
    } else {
      tiedOnto.stepIds.push(step.id);
      tiedOnto.length = addFractions(tiedOnto.length, step.duration);
    }
    spans.push({
      stepId: step.id,
      stepIndex,
      start: position,
      length: step.duration,
      eventIndex: events.length - 1,
      tied: tiedOnto !== undefined,
      tieIgnored: step.tie && tiedOnto === undefined,
    });
    position = addFractions(position, step.duration);
  }

  return { events, spans, total: position };
}

/** Where the given step sits on the timeline, or null when it is not part of it. */
export function spanOf<P>(timeline: CompiledTimeline<P>, stepId: StepId): StepSpan | null {
  return timeline.spans.find((span) => span.stepId === stepId) ?? null;
}

/** Maps any position onto the loop. A position already inside it comes back bit for bit. */
function wrapIntoLoop(wholeNotes: number, total: number): number {
  const remainder = wholeNotes % total;
  if (remainder < 0) {
    const wrapped = remainder + total;
    // A negative remainder too small to register in the sum would land on the loop end itself.
    return wrapped < total ? wrapped : 0;
  }
  return remainder;
}

function covers(stretch: Stretch, position: number): boolean {
  const start = fractionToNumber(stretch.start);
  const end = fractionToNumber(addFractions(stretch.start, stretch.length));
  return start <= position && position < end;
}

function stretchAt<T extends Stretch>(
  stretches: readonly T[],
  total: Fraction,
  wholeNotes: number,
): T | null {
  if (!Number.isFinite(wholeNotes)) {
    return null;
  }
  const position = wrapIntoLoop(wholeNotes, fractionToNumber(total));
  return stretches.find((stretch) => covers(stretch, position)) ?? null;
}

/**
 * The step span covering a position given in whole notes (start <= position <
 * end). Positions wrap around the loop. Null when the timeline is empty or the
 * position is not a finite number.
 */
export function spanAt<P>(timeline: CompiledTimeline<P>, wholeNotes: number): StepSpan | null {
  return stretchAt(timeline.spans, timeline.total, wholeNotes);
}

/**
 * The event covering a position given in whole notes (start <= position <
 * end). Positions wrap around the loop. Null when the timeline is empty or the
 * position is not a finite number.
 */
export function eventAt<P>(
  timeline: CompiledTimeline<P>,
  wholeNotes: number,
): CompiledEvent<P> | null {
  return stretchAt(timeline.events, timeline.total, wholeNotes);
}

/** An event with the events around it, for a display that looks ahead and back. */
export interface EventNeighbours<P> {
  readonly previous: CompiledEvent<P>;
  readonly current: CompiledEvent<P>;
  readonly next: CompiledEvent<P>;
}

/**
 * The event with the given index, the nearest event before it and the nearest
 * one after it that are something else: a rest beside a sounding event, or a
 * payload the kind does not call equal. The search goes round the loop; an
 * event with nothing else around it is its own neighbour. Null when the
 * timeline has no event with that index.
 *
 * The neighbours of a step by position alone need no search: they are the
 * spans before and after it in timeline.spans.
 */
export function neighbouringEvents<P>(
  timeline: CompiledTimeline<P>,
  eventIndex: number,
  kind: StepKind<P>,
): EventNeighbours<P> | null {
  const current = timeline.events[eventIndex];
  if (current === undefined) {
    return null;
  }
  const isSomethingElse = (event: CompiledEvent<P>): boolean =>
    !isSameContent(event, current, kind);
  // Every other event in playing order, starting after the current one and going round the loop.
  const others = [
    ...timeline.events.slice(eventIndex + 1),
    ...timeline.events.slice(0, eventIndex),
  ];
  return {
    previous: others.findLast(isSomethingElse) ?? current,
    current,
    next: others.find(isSomethingElse) ?? current,
  };
}
