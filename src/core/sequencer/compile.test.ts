import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { MidiNote } from '../pitch/types.ts';
import { type Duration, duration } from '../time/duration.ts';
import { addFractions, fraction, fractionToNumber, sumFractions, ZERO } from '../time/fraction.ts';
import { compile, eventAt, neighbouringEvents, spanAt, spanOf } from './compile.ts';
import type { CompiledTimeline, Sequence, Step, StepKind } from './types.ts';

// ---------------------------------------------------------------------------
// A tiny step kind: one named tone in an octave
// ---------------------------------------------------------------------------

type ToneName = 'C' | 'D' | 'E';

interface Tone {
  readonly name: ToneName;
  readonly octave: number;
}

const SEMITONES_ABOVE_C: Readonly<Record<ToneName, number>> = { C: 0, D: 2, E: 4 };

function tonePitch(tone: Tone): MidiNote {
  return 12 * (tone.octave + 1) + SEMITONES_ABOVE_C[tone.name];
}

function sameTone(a: Tone, b: Tone): boolean {
  return a.name === b.name && a.octave === b.octave;
}

const toneKind: StepKind<Tone> = {
  id: 'tone',
  pitches: (tone) => [tonePitch(tone)],
  equals: sameTone,
  label: (tone) => `${tone.name}${tone.octave}`,
  defaultPayload: { name: 'C', octave: 4 },
  textCodec: {
    parseEntry: () => ({ ok: false, message: 'the tone kind has no text form' }),
    formatEntry: (step) => `${step.payload.name}${step.payload.octave}`,
  },
};

interface StepTraits {
  readonly tie?: boolean;
  readonly rest?: boolean;
  readonly octave?: number;
}

const SIXTEENTH = duration(1, 16);
const EIGHTH = duration(1, 8);
const QUARTER = duration(1, 4);
const HALF = duration(1, 2);

function step(id: string, name: ToneName, length: Duration, traits: StepTraits = {}): Step<Tone> {
  return {
    id,
    duration: length,
    tie: traits.tie ?? false,
    rest: traits.rest ?? false,
    payload: { name, octave: traits.octave ?? 4 },
  };
}

function sequenceOf(...steps: readonly Step<Tone>[]): Sequence<Tone> {
  return { id: 'q1', name: '1', steps };
}

function compileSteps(...steps: readonly Step<Tone>[]): CompiledTimeline<Tone> {
  return compile(sequenceOf(...steps), toneKind);
}

// ---------------------------------------------------------------------------
// Examples
// ---------------------------------------------------------------------------

describe('compile', () => {
  it('compiles an empty sequence to no events, no spans and a total of zero', () => {
    expect(compileSteps()).toEqual({ events: [], spans: [], total: ZERO });
  });

  it('gives every untied step its own event, laid end to end', () => {
    const timeline = compileSteps(step('a', 'C', QUARTER), step('b', 'D', HALF));

    expect(timeline.events).toEqual([
      {
        index: 0,
        stepIds: ['a'],
        start: ZERO,
        length: QUARTER,
        rest: false,
        payload: { name: 'C', octave: 4 },
        pitches: [60],
      },
      {
        index: 1,
        stepIds: ['b'],
        start: QUARTER,
        length: HALF,
        rest: false,
        payload: { name: 'D', octave: 4 },
        pitches: [62],
      },
    ]);
    expect(timeline.total).toEqual(fraction(3, 4));
  });

  it('describes where every step sits with one span per step, in sequence order', () => {
    const timeline = compileSteps(step('a', 'C', QUARTER), step('b', 'D', HALF));

    expect(timeline.spans).toEqual([
      {
        stepId: 'a',
        stepIndex: 0,
        start: ZERO,
        length: QUARTER,
        eventIndex: 0,
        tied: false,
        tieIgnored: false,
      },
      {
        stepId: 'b',
        stepIndex: 1,
        start: QUARTER,
        length: HALF,
        eventIndex: 1,
        tied: false,
        tieIgnored: false,
      },
    ]);
  });

  it('joins a step whose tie takes effect to the event of the step before it', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER),
      step('b', 'C', EIGHTH, { tie: true }),
      step('c', 'D', QUARTER),
    );

    expect(timeline.events.map((event) => event.stepIds)).toEqual([['a', 'b'], ['c']]);
    expect(timeline.events[0]?.length).toEqual(fraction(3, 8));
    expect(timeline.events[1]?.start).toEqual(fraction(3, 8));
    expect(spanOf(timeline, 'b')).toMatchObject({ tied: true, tieIgnored: false, eventIndex: 0 });
  });

  it('keeps the span of a tied step at its own place and length', () => {
    const timeline = compileSteps(step('a', 'C', QUARTER), step('b', 'C', EIGHTH, { tie: true }));

    expect(spanOf(timeline, 'b')).toMatchObject({ start: QUARTER, length: EIGHTH, stepIndex: 1 });
  });

  it('lets a run of ties grow a single event', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER),
      step('b', 'C', QUARTER, { tie: true }),
      step('c', 'C', HALF, { tie: true }),
    );

    expect(timeline.events).toHaveLength(1);
    expect(timeline.events[0]).toMatchObject({ stepIds: ['a', 'b', 'c'], length: fraction(1) });
    expect(timeline.spans.map((span) => span.tied)).toEqual([false, true, true]);
  });

  it('compiles a rest to an event without pitches that keeps its payload', () => {
    const timeline = compileSteps(step('a', 'D', QUARTER, { rest: true }));

    expect(timeline.events[0]).toMatchObject({
      rest: true,
      pitches: [],
      payload: { name: 'D', octave: 4 },
    });
  });

  it('keeps triplet positions exact', () => {
    const triplet = duration(1, 12);
    const timeline = compileSteps(
      step('a', 'C', triplet),
      step('b', 'D', triplet),
      step('c', 'E', triplet),
      step('d', 'C', QUARTER),
    );

    expect(spanOf(timeline, 'd')?.start).toEqual(QUARTER);
    expect(timeline.total).toEqual(HALF);
  });

  it('leaves the sequence it compiles untouched', () => {
    const steps = Object.freeze([
      Object.freeze(step('a', 'C', QUARTER)),
      Object.freeze(step('b', 'C', QUARTER, { tie: true })),
    ]);
    const sequence = Object.freeze({ id: 'q1', name: '1', steps });

    compile(sequence, toneKind);

    expect(sequence.steps).toEqual([
      step('a', 'C', QUARTER),
      step('b', 'C', QUARTER, { tie: true }),
    ]);
  });
});

describe('the tie rules', () => {
  it('rule 1: a tie is a flag read from the current order, never a link to another step', () => {
    const tied = step('t', 'C', QUARTER, { tie: true });
    const first = step('a', 'C', QUARTER);
    const second = step('b', 'C', QUARTER);
    const other = step('x', 'D', QUARTER);

    const afterFirst = compileSteps(first, tied, other, second);
    const afterSecond = compileSteps(first, other, second, tied);

    expect(afterFirst.events.map((event) => event.stepIds)).toEqual([['a', 't'], ['x'], ['b']]);
    expect(afterSecond.events.map((event) => event.stepIds)).toEqual([['a'], ['x'], ['b', 't']]);
  });

  it('rule 1: reordering never leaves a dangling tie, every step still lands in one event', () => {
    const timeline = compileSteps(
      step('t', 'C', QUARTER, { tie: true }),
      step('x', 'D', QUARTER),
      step('a', 'C', QUARTER),
    );

    expect(timeline.events.map((event) => event.stepIds)).toEqual([['t'], ['x'], ['a']]);
    expect(timeline.total).toEqual(fraction(3, 4));
  });

  it('rule 2: a tie after a different step is ignored and the step is a normal attack', () => {
    const timeline = compileSteps(step('a', 'D', QUARTER), step('t', 'C', QUARTER, { tie: true }));

    expect(spanOf(timeline, 't')).toMatchObject({ tied: false, tieIgnored: true, eventIndex: 1 });
    expect(timeline.events[1]).toMatchObject({ stepIds: ['t'], pitches: [60], start: QUARTER });
  });

  it('rule 2: an ignored tie keeps its flag, so moving the step back restores the tie', () => {
    const tied = step('t', 'C', QUARTER, { tie: true });
    const same = step('a', 'C', QUARTER);
    const other = step('x', 'D', QUARTER);

    const movedAway = compileSteps(same, other, tied);
    const movedBack = compileSteps(same, tied, other);

    expect(spanOf(movedAway, 't')).toMatchObject({ tied: false, tieIgnored: true });
    expect(tied.tie).toBe(true);
    expect(spanOf(movedBack, 't')).toMatchObject({ tied: true, tieIgnored: false });
  });

  it('rule 2: whether two sounding steps are the same thing is for the kind to say', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER, { octave: 3 }),
      step('t', 'C', QUARTER, { octave: 4, tie: true }),
    );

    expect(spanOf(timeline, 't')).toMatchObject({ tied: false, tieIgnored: true });
  });

  it('rule 2: a tie is judged against the step directly before it, tied or not', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER),
      step('b', 'C', QUARTER, { tie: true }),
      step('c', 'D', QUARTER, { tie: true }),
      step('d', 'D', QUARTER, { tie: true }),
    );

    expect(timeline.events.map((event) => event.stepIds)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(timeline.spans.map((span) => span.tieIgnored)).toEqual([false, false, true, false]);
  });

  it('rule 3: rests tie to rests, whatever their payloads', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER, { rest: true }),
      step('b', 'D', EIGHTH, { rest: true, tie: true }),
    );

    expect(timeline.events).toHaveLength(1);
    expect(timeline.events[0]).toMatchObject({
      stepIds: ['a', 'b'],
      rest: true,
      pitches: [],
      length: fraction(3, 8),
    });
  });

  it('rule 3: a rest never extends a sounding step', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER),
      step('b', 'C', QUARTER, { rest: true, tie: true }),
    );

    expect(timeline.events.map((event) => event.rest)).toEqual([false, true]);
    expect(spanOf(timeline, 'b')).toMatchObject({ tied: false, tieIgnored: true });
  });

  it('rule 3: a sounding step never extends a rest', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER, { rest: true }),
      step('b', 'C', QUARTER, { tie: true }),
    );

    expect(timeline.events.map((event) => event.rest)).toEqual([true, false]);
    expect(spanOf(timeline, 'b')).toMatchObject({ tied: false, tieIgnored: true });
  });

  it('rule 4: the first step never ties backwards across the loop point', () => {
    const timeline = compileSteps(step('a', 'C', QUARTER, { tie: true }), step('b', 'C', QUARTER));

    expect(timeline.events.map((event) => event.stepIds)).toEqual([['a'], ['b']]);
    expect(spanOf(timeline, 'a')).toMatchObject({ tied: false, tieIgnored: true });
  });

  it('rule 4: a lone tied step is an ordinary event', () => {
    const timeline = compileSteps(step('a', 'C', QUARTER, { tie: true }));

    expect(timeline.events).toHaveLength(1);
    expect(timeline.events[0]).toMatchObject({ stepIds: ['a'], start: ZERO, length: QUARTER });
  });
});

describe('spanOf', () => {
  it('finds the span of a step by its id', () => {
    const timeline = compileSteps(step('a', 'C', QUARTER), step('b', 'D', HALF));

    expect(spanOf(timeline, 'b')).toBe(timeline.spans[1]);
  });

  it('returns null for a step that is not on the timeline', () => {
    expect(spanOf(compileSteps(step('a', 'C', QUARTER)), 'missing')).toBeNull();
  });
});

describe('spanAt and eventAt', () => {
  const timeline = compileSteps(
    step('a', 'C', QUARTER),
    step('b', 'C', QUARTER, { tie: true }),
    step('c', 'D', HALF),
  );

  it('find what covers a position, the start included and the end not', () => {
    expect(spanAt(timeline, 0)?.stepId).toBe('a');
    expect(spanAt(timeline, 0.2)?.stepId).toBe('a');
    expect(spanAt(timeline, 0.25)?.stepId).toBe('b');
    expect(spanAt(timeline, 0.5)?.stepId).toBe('c');
    expect(spanAt(timeline, 0.99)?.stepId).toBe('c');
  });

  it('report the whole tied run as the event for a position in any of its steps', () => {
    expect(eventAt(timeline, 0.1)?.stepIds).toEqual(['a', 'b']);
    expect(eventAt(timeline, 0.4)?.stepIds).toEqual(['a', 'b']);
    expect(eventAt(timeline, 0.5)?.stepIds).toEqual(['c']);
  });

  it('take positions modulo the length of the loop', () => {
    expect(spanAt(timeline, 1)?.stepId).toBe('a');
    expect(spanAt(timeline, 2.3)?.stepId).toBe('b');
    expect(spanAt(timeline, -0.25)?.stepId).toBe('c');
    expect(eventAt(timeline, 3.75)?.index).toBe(1);
    expect(eventAt(timeline, -1)?.index).toBe(0);
  });

  it('find a step at its exact start when the loop length is not a round number', () => {
    const thirteenTwelfths = compileSteps(
      step('a', 'C', duration(1, 12)),
      step('b', 'D', duration(1)),
    );

    expect(spanAt(thirteenTwelfths, 1 / 12)?.stepId).toBe('b');
    expect(eventAt(thirteenTwelfths, 1 / 12)?.index).toBe(1);
  });

  it('find something for a position a hair before the loop start', () => {
    expect(spanAt(timeline, -1e-20)).not.toBeNull();
    expect(eventAt(timeline, -1e-20)).not.toBeNull();
  });

  it('return null for an empty timeline', () => {
    const empty = compileSteps();

    expect(spanAt(empty, 0)).toBeNull();
    expect(eventAt(empty, 0)).toBeNull();
  });

  it('return null for a position that is not a finite number', () => {
    for (const position of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(spanAt(timeline, position)).toBeNull();
      expect(eventAt(timeline, position)).toBeNull();
    }
  });
});

describe('neighbouringEvents', () => {
  /** The steps the events of a look-around start with, as "previous current next". */
  function lookAround(timeline: CompiledTimeline<Tone>, eventIndex: number): string | null {
    const around = neighbouringEvents(timeline, eventIndex, toneKind);
    if (around === null) {
      return null;
    }
    return [around.previous, around.current, around.next]
      .map((event) => event.stepIds[0])
      .join(' ');
  }

  it('gives the event with the one before and the one after it', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER),
      step('b', 'D', QUARTER),
      step('c', 'E', QUARTER),
    );

    expect(lookAround(timeline, 1)).toBe('a b c');
  });

  it('goes round the loop at both ends', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER),
      step('b', 'D', QUARTER),
      step('c', 'E', QUARTER),
    );

    expect(lookAround(timeline, 0)).toBe('c a b');
    expect(lookAround(timeline, 2)).toBe('b c a');
  });

  it('passes over neighbours that are the same thing, as far as it takes', () => {
    const timeline = compileSteps(
      step('a', 'D', QUARTER),
      step('b', 'C', QUARTER),
      step('c', 'C', QUARTER),
      step('d', 'C', QUARTER),
      step('e', 'E', QUARTER),
    );

    expect(lookAround(timeline, 2)).toBe('a c e');
    expect(lookAround(timeline, 1)).toBe('a b e');
  });

  it('takes the same tone in another octave for something else', () => {
    const timeline = compileSteps(step('a', 'C', QUARTER), step('b', 'C', QUARTER, { octave: 5 }));

    expect(lookAround(timeline, 0)).toBe('b a b');
  });

  it('takes a rest for something else beside a sounding event, and two rests for the same thing', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER, { rest: true }),
      step('b', 'D', QUARTER, { rest: true }),
      step('c', 'C', QUARTER),
    );

    expect(lookAround(timeline, 0)).toBe('c a c');
    expect(lookAround(timeline, 2)).toBe('b c a');
  });

  it('makes an event its own neighbour when there is nothing else in the loop', () => {
    const alone = compileSteps(step('a', 'C', QUARTER));
    const allAlike = compileSteps(step('a', 'C', QUARTER), step('b', 'C', QUARTER));

    expect(lookAround(alone, 0)).toBe('a a a');
    expect(lookAround(allAlike, 1)).toBe('b b b');
  });

  it('counts a tied run as one event', () => {
    const timeline = compileSteps(
      step('a', 'C', QUARTER),
      step('b', 'C', QUARTER, { tie: true }),
      step('c', 'D', QUARTER),
    );

    expect(lookAround(timeline, 1)).toBe('a c a');
  });

  it('returns null for an index the timeline does not have', () => {
    const timeline = compileSteps(step('a', 'C', QUARTER));

    expect(lookAround(timeline, 1)).toBeNull();
    expect(lookAround(timeline, -1)).toBeNull();
    expect(lookAround(timeline, 0.5)).toBeNull();
    expect(lookAround(compileSteps(), 0)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

const LENGTHS: readonly Duration[] = [
  SIXTEENTH,
  duration(1, 12),
  EIGHTH,
  duration(1, 6),
  QUARTER,
  duration(1, 3),
  HALF,
  duration(1),
];

// Two names and two octaves: few enough for neighbours to match often.
const stepTraitsArbitrary = fc.record({
  name: fc.constantFrom<ToneName>('C', 'D'),
  octave: fc.constantFrom(3, 4),
  length: fc.constantFrom(...LENGTHS),
  tie: fc.boolean(),
  rest: fc.boolean(),
});

const stepsArbitrary: fc.Arbitrary<readonly Step<Tone>[]> = fc
  .array(stepTraitsArbitrary, { maxLength: 12 })
  .map((drafts) =>
    drafts.map(({ name, length, ...traits }, index) => step(`s${index + 1}`, name, length, traits)),
  );

const someStepsArbitrary = stepsArbitrary.filter((steps) => steps.length > 0);

/** The tie rules, written down a second time to check the compiler against. */
function ruleSaysTied(steps: readonly Step<Tone>[], index: number): boolean {
  const current = steps[index];
  const before = steps[index - 1];
  if (current === undefined || before === undefined || !current.tie) {
    return false;
  }
  if (current.rest !== before.rest) {
    return false;
  }
  return current.rest || sameTone(before.payload, current.payload);
}

describe('neighbouringEvents, for any sequence', () => {
  it('names the nearest events on either side that are something else, or the event itself', () => {
    fc.assert(
      fc.property(someStepsArbitrary, fc.nat(), (steps, pick) => {
        const { events } = compileSteps(...steps);
        const index = pick % events.length;
        const around = neighbouringEvents(compileSteps(...steps), index, toneKind);
        const current = events[index];
        if (around === null || current === undefined) {
          throw new Error('the timeline has this event');
        }
        const isSomethingElse = (other: (typeof events)[number]): boolean =>
          other.rest !== current.rest ||
          (!current.rest && !sameTone(other.payload, current.payload));
        // Walks away from the event one step at a time, in the given direction.
        const nearest = (direction: 1 | -1): number => {
          for (let distance = 1; distance < events.length; distance += 1) {
            const at = (index + direction * distance + events.length * distance) % events.length;
            const other = events[at];
            if (other !== undefined && isSomethingElse(other)) {
              return at;
            }
          }
          return index;
        };

        expect(around.current.index).toBe(index);
        expect(around.next.index).toBe(nearest(1));
        expect(around.previous.index).toBe(nearest(-1));
      }),
    );
  });
});

describe('compile, for any sequence', () => {
  it('events tile the loop without gaps or overlaps', () => {
    fc.assert(
      fc.property(stepsArbitrary, (steps) => {
        const timeline = compileSteps(...steps);
        let expectedStart = ZERO;
        for (const event of timeline.events) {
          expect(event.start).toEqual(expectedStart);
          expect(event.length.num).toBeGreaterThan(0);
          expectedStart = addFractions(event.start, event.length);
        }
        expect(expectedStart).toEqual(timeline.total);
      }),
    );
  });

  it('spans tile the loop too, and their lengths add up to the total', () => {
    fc.assert(
      fc.property(stepsArbitrary, (steps) => {
        const timeline = compileSteps(...steps);
        let expectedStart = ZERO;
        for (const span of timeline.spans) {
          expect(span.start).toEqual(expectedStart);
          expectedStart = addFractions(span.start, span.length);
        }
        expect(sumFractions(timeline.spans.map((span) => span.length))).toEqual(timeline.total);
        expect(timeline.total).toEqual(sumFractions(steps.map((each) => each.duration)));
      }),
    );
  });

  it('there is one span per step, in order, with the length of its step', () => {
    fc.assert(
      fc.property(stepsArbitrary, (steps) => {
        const timeline = compileSteps(...steps);
        expect(timeline.spans.map((span) => span.stepId)).toEqual(steps.map((each) => each.id));
        expect(timeline.spans.map((span) => span.stepIndex)).toEqual(
          steps.map((_, index) => index),
        );
        expect(timeline.spans.map((span) => span.length)).toEqual(
          steps.map((each) => each.duration),
        );
      }),
    );
  });

  it('every step is in exactly one event, the one its span names', () => {
    fc.assert(
      fc.property(stepsArbitrary, (steps) => {
        const timeline = compileSteps(...steps);
        expect(timeline.events.flatMap((event) => event.stepIds)).toEqual(
          steps.map((each) => each.id),
        );
        for (const span of timeline.spans) {
          expect(timeline.events[span.eventIndex]?.stepIds).toContain(span.stepId);
        }
        expect(timeline.events.map((event) => event.index)).toEqual(
          timeline.events.map((_, index) => index),
        );
      }),
    );
  });

  it('a step is tied if and only if the rules say so, and an unmet tie is marked ignored', () => {
    fc.assert(
      fc.property(stepsArbitrary, (steps) => {
        const timeline = compileSteps(...steps);
        steps.forEach((each, index) => {
          const tied = ruleSaysTied(steps, index);
          expect(timeline.spans[index]).toMatchObject({ tied, tieIgnored: each.tie && !tied });
        });
      }),
    );
  });

  it('a tie depends on nothing but the step and the step directly before it', () => {
    fc.assert(
      fc.property(someStepsArbitrary, fc.nat(), (steps, pick) => {
        const index = pick % steps.length;
        const neighbours = steps.slice(Math.max(index - 1, 0), index + 1);

        const whole = compileSteps(...steps);
        const pair = compileSteps(...neighbours);

        expect(pair.spans.at(-1)?.tied).toBe(whole.spans[index]?.tied);
      }),
    );
  });

  it('an event starts with its head step and lasts as long as its steps together', () => {
    fc.assert(
      fc.property(stepsArbitrary, (steps) => {
        const timeline = compileSteps(...steps);
        const stepsById = new Map(steps.map((each) => [each.id, each]));
        for (const event of timeline.events) {
          const members = event.stepIds.flatMap((id) => stepsById.get(id) ?? []);
          const head = members[0];
          expect(members).toHaveLength(event.stepIds.length);
          expect(event.length).toEqual(sumFractions(members.map((member) => member.duration)));
          expect(event.start).toEqual(spanOf(timeline, event.stepIds[0] ?? '')?.start);
          expect(event.payload).toBe(head?.payload);
          expect(event.rest).toBe(head?.rest);
          expect(event.pitches).toEqual(head?.rest === false ? [tonePitch(head.payload)] : []);
        }
      }),
    );
  });

  it('the head of every event is untied and all its other steps are tied', () => {
    fc.assert(
      fc.property(stepsArbitrary, (steps) => {
        const timeline = compileSteps(...steps);
        for (const event of timeline.events) {
          const tiedFlags = event.stepIds.map((id) => spanOf(timeline, id)?.tied);
          expect(tiedFlags).toEqual(event.stepIds.map((_, index) => index > 0));
        }
      }),
    );
  });

  it('spanAt and eventAt find the step under any position, on any pass of the loop', () => {
    fc.assert(
      fc.property(
        someStepsArbitrary,
        fc.nat(),
        fc.double({ min: 0.25, max: 0.75, noNaN: true }),
        fc.integer({ min: -3, max: 3 }),
        (steps, pick, share, laps) => {
          const timeline = compileSteps(...steps);
          const span = timeline.spans[pick % steps.length];
          if (span === undefined) {
            throw new Error('a sequence with steps has spans');
          }
          const insideSpan = fractionToNumber(span.start) + share * fractionToNumber(span.length);
          const position = insideSpan + laps * fractionToNumber(timeline.total);

          expect(spanAt(timeline, position)).toBe(span);
          expect(eventAt(timeline, position)).toBe(timeline.events[span.eventIndex]);
        },
      ),
    );
  });

  it('spanAt finds each step at its exact start', () => {
    fc.assert(
      fc.property(someStepsArbitrary, (steps) => {
        const timeline = compileSteps(...steps);
        for (const span of timeline.spans) {
          expect(spanAt(timeline, fractionToNumber(span.start))).toBe(span);
        }
      }),
    );
  });
});
