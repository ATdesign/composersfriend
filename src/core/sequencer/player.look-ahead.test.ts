/**
 * The player on the transport an application plays through.
 *
 * player.test.ts and player.integration.test.ts run the player against the
 * hand-cranked transport, where a callback runs at the very moment its sound
 * is due. Here it runs against the look-ahead transport on a hand-moved clock:
 * callbacks arrive up to a look-ahead early, the clock moves in uneven steps
 * and now and then the page is held up. These are the conditions of audit
 * entries INT-01 (timing) and INT-06 (Stop).
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { MidiNote } from '../pitch/types.ts';
import { anyDuration } from '../testing/arbitraries.ts';
import {
  createRecordingSink,
  type RecordingSink,
  type SinkEvent,
} from '../testing/recording-sink.ts';
import { type Duration, duration } from '../time/duration.ts';
import { type NotePayload, noteSequencerConfig } from './kinds/note.ts';
import { createLookAheadTransport, type LookAheadTransport } from './look-ahead-transport.ts';
import { createPlayer } from './player.ts';
import { createStore } from './store.ts';
import type { NoteSink, Player, PlayerState, StepId, Store } from './types.ts';

const LOOK_AHEAD_SECONDS = 0.1;
const LEAD_IN_SECONDS = 0.03;

/** A call a sink received, with the reading of the clock at the moment it arrived. */
interface TimedCall {
  readonly event: SinkEvent;
  readonly receivedAt: number;
}

interface Rig {
  readonly store: Store<NotePayload>;
  readonly transport: LookAheadTransport;
  readonly sink: RecordingSink;
  readonly player: Player;
  /** Every call the sink received, with the clock's reading then. */
  readonly calls: readonly TimedCall[];
  /** Every state the player announced, with the clock's reading then. */
  readonly announced: readonly { readonly state: PlayerState; readonly at: number }[];
  time(): number;
  /** Moves the clock on in one go without waking the transport: the page is held up. */
  holdUp(seconds: number): void;
  /** Moves the clock on in steps and wakes the transport after each. */
  run(seconds: number, wakeEverySeconds?: number): void;
  add(pitch: MidiNote, length: Duration, flags?: { tie?: boolean; rest?: boolean }): StepId;
}

/** At 240 bpm a whole note lasts exactly one second, so lengths read as seconds. */
function createRig(): Rig {
  let clock = 0;
  const store = createStore(noteSequencerConfig());
  store.dispatch({ type: 'setTempo', bpm: 240 });
  const transport = createLookAheadTransport({
    now: () => clock,
    lookAheadSeconds: LOOK_AHEAD_SECONDS,
    leadInSeconds: LEAD_IN_SECONDS,
  });
  const sink = createRecordingSink();
  const calls: TimedCall[] = [];
  const noteTheTime: NoteSink = {
    noteOn(pitches, audioTime) {
      sink.noteOn(pitches, audioTime);
      calls.push({ event: sink.events.at(-1) as SinkEvent, receivedAt: clock });
    },
    noteOff(pitches, audioTime) {
      sink.noteOff(pitches, audioTime);
      calls.push({ event: sink.events.at(-1) as SinkEvent, receivedAt: clock });
    },
    allNotesOff() {
      sink.allNotesOff();
      calls.push({ event: sink.events.at(-1) as SinkEvent, receivedAt: clock });
    },
  };
  const player = createPlayer({ store, transport, sinks: [noteTheTime] });
  const announced: { state: PlayerState; at: number }[] = [];
  player.subscribe((state) => announced.push({ state, at: clock }));

  return {
    store,
    transport,
    sink,
    player,
    calls,
    announced,
    time: () => clock,
    holdUp(seconds: number): void {
      clock += seconds;
    },
    run(seconds: number, wakeEverySeconds: number = 0.025): void {
      const end = clock + seconds;
      while (clock < end - 1e-12) {
        clock = Math.min(end, clock + wakeEverySeconds);
        transport.wake();
      }
    },
    add(pitch, length, flags = {}): StepId {
      const outcome = store.dispatch({
        type: 'appendStep',
        draft: { payload: { pitch }, duration: length, ...flags },
      });
      const [stepId] = outcome.createdStepIds;
      if (stepId === undefined) {
        throw new Error(`the test could not add a step: ${outcome.error}`);
      }
      return stepId;
    },
  };
}

function strikes(calls: readonly TimedCall[]): { pitch: MidiNote; audioTime: number }[] {
  return calls.flatMap(({ event }) =>
    event.type === 'on'
      ? event.pitches.map((pitch) => ({ pitch, audioTime: event.audioTime }))
      : [],
  );
}

/** Every timed call reached the sink no later than the time it names. */
function expectNothingLate(calls: readonly TimedCall[]): void {
  for (const { event, receivedAt } of calls) {
    if (event.type !== 'allOff') {
      expect(event.audioTime).toBeGreaterThanOrEqual(receivedAt);
    }
  }
}

/** Between two allNotesOff, no call is timed earlier than the one before it. */
function expectTimeOrder(calls: readonly TimedCall[]): void {
  let latest = Number.NEGATIVE_INFINITY;
  for (const { event } of calls) {
    if (event.type === 'allOff') {
      latest = Number.NEGATIVE_INFINITY;
    } else {
      expect(event.audioTime).toBeGreaterThanOrEqual(latest);
      latest = event.audioTime;
    }
  }
}

describe('the player on the look-ahead transport', () => {
  it('gives the sinks the exact time of every note, however unevenly the page runs (INT-01)', () => {
    const rig = createRig();
    rig.add(60, duration(1, 2));
    rig.add(64, duration(1, 4));
    rig.add(67, duration(1, 4));

    rig.player.play();
    for (const pause of [0.013, 0.08, 0.041, 0.002, 0.097, 0.06, 0.033]) {
      rig.run(pause, pause);
    }
    rig.run(2, 0.07);

    const heard = strikes(rig.calls).filter((strike) => strike.audioTime < 2);
    expect(heard.map((strike) => strike.pitch)).toEqual([60, 64, 67, 60, 64, 67]);
    const expected = [0, 0.5, 0.75, 1, 1.5, 1.75].map((seconds) => LEAD_IN_SECONDS + seconds);
    heard.forEach((strike, index) => {
      expect(strike.audioTime).toBeCloseTo(expected[index] ?? Number.NaN, 9);
    });
    expectNothingLate(rig.calls);
    expectTimeOrder(rig.calls);
  });

  it('releases each note at the very time the next one starts', () => {
    const rig = createRig();
    rig.add(60, duration(1, 2));
    rig.add(64, duration(1, 2));

    rig.player.play();
    rig.run(1);

    const timed = rig.calls.map(({ event }) => event).filter((event) => event.type !== 'allOff');
    expect(timed.slice(0, 5)).toEqual([
      { type: 'on', pitches: [60], audioTime: expect.closeTo(0.03, 9) },
      { type: 'off', pitches: [60], audioTime: expect.closeTo(0.53, 9) },
      { type: 'on', pitches: [64], audioTime: expect.closeTo(0.53, 9) },
      { type: 'off', pitches: [64], audioTime: expect.closeTo(1.03, 9) },
      { type: 'on', pitches: [60], audioTime: expect.closeTo(1.03, 9) },
    ]);
  });

  it('does not strike the notes missed during a stall together: the music waits (INT-01)', () => {
    const rig = createRig();
    for (const pitch of [60, 62, 64, 65]) {
      rig.add(pitch, duration(1, 4));
    }
    rig.player.play();
    rig.run(0.2);
    const before = rig.calls.length;

    rig.holdUp(3);
    rig.run(1);

    const afterStall = strikes(rig.calls.slice(before));
    expect(afterStall.length).toBeGreaterThanOrEqual(4);
    // The second note, due at 0.28 s, had been delivered before the stall. It carries on with
    // the third, and the rhythm is as written.
    expect(afterStall[0]?.pitch).toBe(64);
    expect(afterStall[0]?.audioTime).toBeGreaterThanOrEqual(3.2);
    afterStall.slice(1).forEach((strike, index) => {
      expect(strike.audioTime - (afterStall[index]?.audioTime ?? Number.NaN)).toBeCloseTo(0.25, 9);
    });
    expectNothingLate(rig.calls);
    expectTimeOrder(rig.calls);
  });

  it('moves the playhead when a step is heard, not when its callback arrives', () => {
    const rig = createRig();
    const first = rig.add(60, duration(1, 2));
    const second = rig.add(64, duration(1, 2));

    rig.player.play();
    rig.run(1.2, 0.01);

    const moves = rig.announced.filter(
      ({ state }) => state.status === 'playing' && state.playheadStepId !== null,
    );
    expect(
      moves.slice(0, 3).map(({ state }) => state.status === 'playing' && state.playheadStepId),
    ).toEqual([first, second, first]);
    const due = [0.03, 0.53, 1.03];
    moves.slice(0, 3).forEach((move, index) => {
      const dueAt = due[index] ?? Number.NaN;
      expect(move.at).toBeGreaterThanOrEqual(dueAt - 1e-9);
      expect(move.at).toBeLessThan(dueAt + 0.01 + 1e-9);
    });
  });

  it('silences the sinks on Stop and delivers nothing afterwards (INT-06)', () => {
    const rig = createRig();
    rig.add(60, duration(4, 1));
    rig.add(64, duration(4, 1));
    rig.player.play();
    rig.run(0.5);
    expect(rig.sink.sounding()).toEqual([60]);

    rig.player.stop();
    const stoppedWith = rig.calls.length;
    rig.run(10);

    expect(rig.calls.at(-1)?.event.type).toBe('allOff');
    expect(rig.calls).toHaveLength(stoppedWith);
    expect(rig.sink.sounding()).toEqual([]);
    expect(rig.player.getState()).toEqual({ status: 'stopped' });
  });

  it('silences a note whose start was delivered ahead and is not heard yet', () => {
    const rig = createRig();
    rig.add(60, duration(1, 4));
    rig.add(64, duration(1, 4));
    rig.player.play();
    // The second note sounds at 0.28 s. At 0.2 s its callback has run, a look-ahead early.
    rig.run(0.2);
    expect(strikes(rig.calls).map((strike) => strike.pitch)).toEqual([60, 64]);

    rig.player.stop();

    expect(rig.calls.at(-1)?.event.type).toBe('allOff');
    expect(rig.sink.sounding()).toEqual([]);
  });

  it('hears a change of tempo within one look-ahead', () => {
    const rig = createRig();
    rig.add(60, duration(1, 4));
    rig.add(64, duration(1, 4));
    rig.player.play();
    rig.run(0.5);
    const changedAt = rig.time();

    rig.store.dispatch({ type: 'setTempo', bpm: 120 });
    rig.run(3);

    const later = strikes(rig.calls).filter(
      (strike) => strike.audioTime > changedAt + LOOK_AHEAD_SECONDS + 0.5,
    );
    expect(later.length).toBeGreaterThanOrEqual(3);
    later.slice(1).forEach((strike, index) => {
      expect(strike.audioTime - (later[index]?.audioTime ?? Number.NaN)).toBeCloseTo(0.5, 9);
    });
  });

  it('sounds a preview at once and queues its release for the length of the step', () => {
    const rig = createRig();
    const step = rig.add(60, duration(1, 2));
    rig.holdUp(7);

    expect(rig.player.previewStep(step)).toBe(true);

    expect(rig.calls.map(({ event }) => event)).toEqual([
      { type: 'on', pitches: [60], audioTime: 7 },
      { type: 'off', pitches: [60], audioTime: 7.5 },
    ]);
  });

  it('keeps every sink call on time and in order through plays, stops, edits and stalls', () => {
    type Action =
      | { readonly kind: 'run'; readonly seconds: number; readonly wakeEvery: number }
      | { readonly kind: 'holdUp'; readonly seconds: number }
      | { readonly kind: 'play' }
      | { readonly kind: 'stop' }
      | {
          readonly kind: 'add';
          readonly pitch: number;
          readonly length: Duration;
          readonly tie: boolean;
        }
      | { readonly kind: 'removeFirst' }
      | { readonly kind: 'moveLastToFront' }
      | { readonly kind: 'tempo'; readonly bpm: number }
      | { readonly kind: 'preview' };

    const anyAction: fc.Arbitrary<Action> = fc.oneof(
      {
        weight: 6,
        arbitrary: fc.record({
          kind: fc.constant('run' as const),
          seconds: fc.double({ min: 0.01, max: 1.5, noNaN: true }),
          wakeEvery: fc.double({ min: 0.005, max: 0.09, noNaN: true }),
        }),
      },
      {
        weight: 1,
        arbitrary: fc.record({
          kind: fc.constant('holdUp' as const),
          seconds: fc.double({ min: 0.05, max: 4, noNaN: true }),
        }),
      },
      { weight: 3, arbitrary: fc.constant({ kind: 'play' } as const) },
      { weight: 2, arbitrary: fc.constant({ kind: 'stop' } as const) },
      {
        weight: 4,
        arbitrary: fc.record({
          kind: fc.constant('add' as const),
          pitch: fc.integer({ min: 48, max: 72 }),
          length: anyDuration,
          tie: fc.boolean(),
        }),
      },
      { weight: 1, arbitrary: fc.constant({ kind: 'removeFirst' } as const) },
      { weight: 1, arbitrary: fc.constant({ kind: 'moveLastToFront' } as const) },
      {
        weight: 1,
        arbitrary: fc.record({
          kind: fc.constant('tempo' as const),
          bpm: fc.integer({ min: 20, max: 400 }),
        }),
      },
      { weight: 1, arbitrary: fc.constant({ kind: 'preview' } as const) },
    );

    function perform(rig: Rig, action: Action): void {
      const steps = rig.store.getState().sequences[0]?.steps ?? [];
      switch (action.kind) {
        case 'run':
          rig.run(action.seconds, action.wakeEvery);
          break;
        case 'holdUp':
          rig.holdUp(action.seconds);
          break;
        case 'play':
          rig.player.play();
          break;
        case 'stop':
          rig.player.stop();
          break;
        case 'add':
          rig.add(action.pitch, action.length, { tie: action.tie });
          break;
        case 'removeFirst':
          if (steps[0] !== undefined) {
            rig.store.dispatch({ type: 'removeStep', stepId: steps[0].id });
          }
          break;
        case 'moveLastToFront': {
          const last = steps.at(-1);
          if (last !== undefined) {
            rig.store.dispatch({ type: 'moveStep', stepId: last.id, toIndex: 0 });
          }
          break;
        }
        case 'tempo':
          rig.store.dispatch({ type: 'setTempo', bpm: action.bpm });
          break;
        case 'preview':
          if (steps[0] !== undefined) {
            rig.player.previewStep(steps[0].id);
          }
          break;
      }
    }

    fc.assert(
      fc.property(fc.array(anyAction, { minLength: 1, maxLength: 40 }), (actions) => {
        const rig = createRig();
        for (const action of actions) {
          perform(rig, action);
          if (rig.player.getState().status === 'stopped' && action.kind !== 'preview') {
            // Whatever was played, once stopped nothing is left sounding or queued, bar a preview.
            const lastSilence = rig.calls.findLastIndex(({ event }) => event.type === 'allOff');
            const sinceThen = rig.calls.slice(lastSilence + 1);
            expect(sinceThen.every(({ event }) => event.type !== 'on' || isPreview(rig))).toBe(
              true,
            );
          }
        }
        expectNothingLate(rig.calls);
        expectTimeOrder(rig.calls);
        rig.player.stop();
        rig.run(0.5);
        expect(rig.sink.sounding()).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });
});

/** True when the last thing the sink heard is a whole preview: a strike with its release queued behind it. */
function isPreview(rig: Rig): boolean {
  const last = rig.calls.at(-1)?.event;
  const strike = rig.calls.at(-2)?.event;
  return last?.type === 'off' && strike?.type === 'on';
}
