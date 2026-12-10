import { describe, expect, it } from 'vitest';
import {
  createLookAheadTransport,
  type LookAheadTransport,
  type LookAheadTransportOptions,
} from './look-ahead-transport.ts';

/** One callback as it was delivered: its label, the audio time it was handed, and the clock then. */
interface Delivery {
  readonly label: string;
  readonly audioTime: number;
  readonly deliveredAt: number;
}

interface Rig {
  readonly transport: LookAheadTransport;
  readonly deliveries: readonly Delivery[];
  /** The clock's reading. */
  time(): number;
  /** Moves the clock on in one go, without waking the transport: the page is held up. */
  holdUp(seconds: number): void;
  /** Moves the clock on in small steps and wakes the transport after each, as a timer does. */
  run(seconds: number, wakeEverySeconds?: number): void;
  schedule(position: number, label: string): void;
}

/**
 * A transport on a hand-moved clock with a look-ahead of 0.1 s and, unless
 * asked otherwise, no lead-in. At 240 bpm a whole note lasts one second, so
 * positions read as seconds.
 */
function createRig(options: Partial<LookAheadTransportOptions> = {}): Rig {
  let clock = 0;
  const deliveries: Delivery[] = [];
  const transport = createLookAheadTransport({
    now: () => clock,
    lookAheadSeconds: 0.1,
    leadInSeconds: 0,
    ...options,
  });
  transport.setTempo(240);
  transport.setLoopLength(1);

  return {
    transport,
    deliveries,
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
    schedule(position: number, label: string): void {
      transport.schedule(position, (audioTime) => {
        deliveries.push({ label, audioTime, deliveredAt: clock });
      });
    },
  };
}

function labels(deliveries: readonly Delivery[]): string[] {
  return deliveries.map((delivery) => delivery.label);
}

function audioTimes(deliveries: readonly Delivery[]): number[] {
  return deliveries.map((delivery) => delivery.audioTime);
}

/** The deliveries that sound before the given time. Clear of it by a margin: times are sums of floats. */
function heardBefore(deliveries: readonly Delivery[], seconds: number): Delivery[] {
  return deliveries.filter((delivery) => delivery.audioTime < seconds - 1e-6);
}

function expectTimes(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((time, index) => {
    expect(time).toBeCloseTo(expected[index] ?? Number.NaN, 9);
  });
}

describe('createLookAheadTransport', () => {
  it('starts stopped at position 0 and reads the clock it was given', () => {
    const rig = createRig();
    rig.holdUp(1.5);

    expect(rig.transport.running).toBe(false);
    expect(rig.transport.position()).toBe(0);
    expect(rig.transport.now()).toBe(1.5);
  });

  it('delivers nothing while stopped, however often it is woken', () => {
    const rig = createRig();
    rig.schedule(0, 'a');

    rig.run(2);

    expect(rig.deliveries).toEqual([]);
    expect(rig.transport.position()).toBe(0);
  });

  it('delivers at once, on start, what lies within the look-ahead', () => {
    const rig = createRig();
    rig.schedule(0, 'a');
    rig.schedule(0.05, 'b');
    rig.schedule(0.2, 'c');

    rig.transport.start();

    expect(labels(rig.deliveries)).toEqual(['a', 'b']);
    expectTimes(audioTimes(rig.deliveries), [0, 0.05]);
    expect(rig.transport.running).toBe(true);
  });

  it('sounds the first callback one lead-in after start', () => {
    const rig = createRig({ leadInSeconds: 0.03 });
    rig.schedule(0, 'a');
    rig.schedule(0.05, 'b');
    rig.holdUp(4);

    rig.transport.start();

    expect(labels(rig.deliveries)).toEqual(['a', 'b']);
    expectTimes(audioTimes(rig.deliveries), [4.03, 4.08]);
  });

  it('reports as its position the point the schedule has been delivered up to', () => {
    const rig = createRig();
    rig.schedule(0.5, 'a');

    rig.transport.start();
    expect(rig.transport.position()).toBeCloseTo(0.1, 9);

    rig.run(0.25);
    expect(rig.transport.position()).toBeCloseTo(0.35, 9);
    expect(rig.deliveries).toEqual([]);
  });

  it('hands every callback the audio time at which its position is reached, pass after pass', () => {
    const rig = createRig();
    rig.schedule(0, 'a');
    rig.schedule(0.25, 'b');
    rig.schedule(2 / 3, 'c');
    rig.transport.start();

    rig.run(2);

    const heard = heardBefore(rig.deliveries, 2);
    expect(labels(heard)).toEqual(['a', 'b', 'c', 'a', 'b', 'c']);
    expectTimes(audioTimes(heard), [0, 0.25, 2 / 3, 1, 1.25, 1 + 2 / 3]);
  });

  it('delivers every callback ahead of its audio time, never after it', () => {
    const rig = createRig();
    for (const position of [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875]) {
      rig.schedule(position, `at ${position}`);
    }
    rig.transport.start();

    rig.run(3, 0.04);

    expect(rig.deliveries.length).toBeGreaterThan(20);
    for (const delivery of rig.deliveries) {
      expect(delivery.audioTime).toBeGreaterThanOrEqual(delivery.deliveredAt);
      expect(delivery.audioTime).toBeLessThanOrEqual(delivery.deliveredAt + 0.1 + 1e-9);
    }
  });

  it('gives the same audio times however unevenly it is woken', () => {
    const evenly = createRig();
    const unevenly = createRig();
    for (const rig of [evenly, unevenly]) {
      rig.schedule(0, 'a');
      rig.schedule(1 / 3, 'b');
      rig.schedule(0.7, 'c');
      rig.transport.start();
    }

    evenly.run(3, 0.01);
    for (const pause of [0.007, 0.09, 0.033, 0.061, 0.002, 0.099, 0.05]) {
      unevenly.run(pause, pause);
    }
    unevenly.run(3 - unevenly.time(), 0.083);

    const heardEvenly = heardBefore(evenly.deliveries, 3);
    const heardUnevenly = heardBefore(unevenly.deliveries, 3);
    expect(heardEvenly).toHaveLength(9);
    expect(labels(heardUnevenly)).toEqual(labels(heardEvenly));
    expectTimes(audioTimes(heardUnevenly), audioTimes(heardEvenly));
  });

  it('plays straight on, without wrapping, when no loop length was set', () => {
    const rig = createRig();
    rig.transport.setLoopLength(0);
    rig.schedule(0.5, 'a');
    rig.transport.start();

    rig.run(2);

    expect(labels(rig.deliveries)).toEqual(['a']);
    expect(rig.transport.position()).toBeCloseTo(2.1, 9);
  });

  it('applies a new tempo from the point the schedule has been delivered up to', () => {
    const rig = createRig();
    rig.schedule(0, 'a');
    rig.schedule(0.5, 'b');
    rig.transport.start();
    rig.run(0.1);
    // The schedule stands at 0.2 whole notes, sounding at 0.2 s. From there on, half the speed.
    rig.transport.setTempo(120);

    rig.run(1);

    expect(labels(rig.deliveries)).toEqual(['a', 'b']);
    expectTimes(audioTimes(rig.deliveries), [0, 0.2 + 0.3 * 2]);
  });

  it('rejects a tempo that is not a positive number', () => {
    const rig = createRig();

    expect(() => rig.transport.setTempo(0)).toThrow(RangeError);
    expect(() => rig.transport.setTempo(-120)).toThrow(RangeError);
    expect(() => rig.transport.setTempo(Number.NaN)).toThrow(RangeError);
    expect(() => rig.transport.setTempo(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('rejects a look-ahead that is not positive and a lead-in that is negative', () => {
    const now = (): number => 0;

    expect(() => createLookAheadTransport({ now, lookAheadSeconds: 0 })).toThrow(RangeError);
    expect(() => createLookAheadTransport({ now, lookAheadSeconds: -0.1 })).toThrow(RangeError);
    expect(() => createLookAheadTransport({ now, lookAheadSeconds: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() => createLookAheadTransport({ now, leadInSeconds: -0.01 })).toThrow(RangeError);
    expect(() => createLookAheadTransport({ now, leadInSeconds: Number.NaN })).toThrow(RangeError);
  });

  it('uses a look-ahead of 0.1 s and a lead-in of 0.03 s when none is given', () => {
    let clock = 0;
    const heard: number[] = [];
    const transport = createLookAheadTransport({ now: () => clock });
    transport.setTempo(240);
    transport.schedule(0, (audioTime) => heard.push(audioTime));
    transport.schedule(0.069, (audioTime) => heard.push(audioTime));
    transport.schedule(0.071, (audioTime) => heard.push(audioTime));

    transport.start();
    expectTimes(heard, [0.03, 0.099]);

    clock = 0.01;
    transport.wake();
    expectTimes(heard, [0.03, 0.099, 0.101]);
  });

  describe('stop, start and seek', () => {
    it('delivers nothing more once stopped and keeps its position', () => {
      const rig = createRig();
      rig.schedule(0.5, 'a');
      rig.transport.start();
      rig.run(0.2);

      rig.transport.stop();
      const stoppedAt = rig.transport.position();
      rig.run(2);

      expect(rig.deliveries).toEqual([]);
      expect(rig.transport.running).toBe(false);
      expect(rig.transport.position()).toBe(stoppedAt);
    });

    it('carries on from its position when started again, timed from the new start', () => {
      const rig = createRig();
      rig.schedule(0.5, 'a');
      rig.transport.start();
      rig.run(0.2);
      rig.transport.stop();
      rig.holdUp(10);

      rig.transport.start();
      rig.run(1);

      // Stopped with the schedule at 0.3 whole notes; the callback lies 0.2 further on.
      expect(labels(rig.deliveries)).toEqual(['a']);
      expectTimes(audioTimes(rig.deliveries), [10.2 + 0.2]);
    });

    it('does nothing when started while it runs', () => {
      const rig = createRig();
      rig.schedule(0.5, 'a');
      rig.transport.start();
      rig.run(0.2);

      rig.transport.start();
      rig.run(1.3);

      expectTimes(audioTimes(rig.deliveries), [0.5, 1.5]);
    });

    it('fires a callback at the very position it is moved to, also when it had just fired', () => {
      const rig = createRig();
      rig.schedule(0, 'a');
      rig.transport.start();
      expect(labels(rig.deliveries)).toEqual(['a']);

      rig.transport.seek(0);
      rig.run(0.025);

      expect(labels(rig.deliveries)).toEqual(['a', 'a']);
    });

    it('sounds the position it is moved to at the time the old position would have sounded', () => {
      const rig = createRig();
      rig.schedule(0.75, 'late');
      rig.transport.start();
      rig.run(0.1);
      // The schedule stands at 0.2 whole notes, sounding at 0.2 s.

      rig.transport.seek(0.7);
      rig.run(0.1);

      expectTimes(audioTimes(rig.deliveries), [0.2 + 0.05]);
    });

    it('forgets every callback when the schedule is cleared', () => {
      const rig = createRig();
      rig.schedule(0.5, 'a');
      rig.transport.start();

      rig.transport.clearSchedule();
      rig.run(2);

      expect(rig.deliveries).toEqual([]);
    });

    it('ends the walk it is in when a callback restarts it, and walks on from the new position', () => {
      const rig = createRig();
      let restarts = 0;
      rig.transport.schedule(0, () => {
        if (restarts === 0) {
          restarts += 1;
          rig.transport.stop();
          rig.transport.seek(0.5);
          rig.transport.start();
        }
      });
      rig.schedule(0.05, 'skipped by the jump');
      rig.schedule(0.5, 'after the jump');
      rig.schedule(0.55, 'and on');

      rig.transport.start();

      expect(labels(rig.deliveries)).toEqual(['after the jump', 'and on']);
      expectTimes(audioTimes(rig.deliveries), [0, 0.05]);
      expect(rig.transport.position()).toBeCloseTo(0.6, 9);
    });

    it('stops delivering when a callback stops it', () => {
      const rig = createRig();
      rig.transport.schedule(0, () => {
        rig.transport.stop();
      });
      rig.schedule(0.05, 'never');

      rig.transport.start();
      rig.run(1);

      expect(rig.deliveries).toEqual([]);
    });
  });

  describe('when the page is held up', () => {
    it('does not deliver the missed callbacks in one burst: the music waits', () => {
      const rig = createRig();
      for (const position of [0, 0.25, 0.5, 0.75]) {
        rig.schedule(position, `at ${position}`);
      }
      rig.transport.start();
      rig.run(0.1);
      const before = rig.deliveries.length;
      const positionBefore = rig.transport.position();

      rig.holdUp(2);
      rig.transport.wake();

      const afterStall = rig.deliveries.slice(before);
      expect(labels(afterStall)).toEqual(['at 0.25']);
      // It carries on from where it was: the next callback, 0.05 whole notes on, sounds that much after now.
      expect(positionBefore).toBeCloseTo(0.2, 9);
      expectTimes(audioTimes(afterStall), [2.1 + 0.05]);
    });

    it('never hands out an audio time that has already passed', () => {
      const rig = createRig({ leadInSeconds: 0.03 });
      for (const position of [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875]) {
        rig.schedule(position, `at ${position}`);
      }
      rig.transport.start();

      for (const stall of [0.02, 0.5, 0.03, 0.11, 3, 0.099, 0.2, 0.04]) {
        rig.holdUp(stall);
        rig.transport.wake();
      }

      expect(rig.deliveries.length).toBeGreaterThanOrEqual(5);
      for (const delivery of rig.deliveries) {
        expect(delivery.audioTime).toBeGreaterThanOrEqual(delivery.deliveredAt);
      }
    });

    it('keeps the rhythm after the wait: later callbacks follow at their written distances', () => {
      const rig = createRig({ leadInSeconds: 0.03 });
      rig.schedule(0, 'a');
      rig.schedule(0.5, 'b');
      rig.transport.start();
      rig.run(0.2);

      rig.holdUp(5);
      rig.run(1.5);

      const times = audioTimes(rig.deliveries);
      const afterStall = times.filter((time) => time > 5);
      expect(afterStall.length).toBeGreaterThanOrEqual(3);
      afterStall.slice(1).forEach((time, index) => {
        expect(time - (afterStall[index] ?? Number.NaN)).toBeCloseTo(0.5, 9);
      });
    });

    it('waits while the clock stands still and carries on when it moves', () => {
      const rig = createRig();
      rig.schedule(0, 'a');
      rig.schedule(0.5, 'b');
      rig.transport.start();

      for (let wakes = 0; wakes < 50; wakes += 1) {
        rig.transport.wake();
      }
      expect(labels(rig.deliveries)).toEqual(['a']);

      rig.run(0.5);
      expect(labels(rig.deliveries)).toEqual(['a', 'b']);
      expectTimes(audioTimes(rig.deliveries), [0, 0.5]);
    });

    it('falls behind instead of holding up the page when a loop is too dense to play', () => {
      const rig = createRig();
      let fired = 0;
      rig.transport.setLoopLength(1e-6);
      rig.transport.schedule(0, () => {
        fired += 1;
      });

      rig.transport.start();
      const firstWake = fired;
      rig.run(0.5);

      expect(firstWake).toBeGreaterThan(0);
      expect(firstWake).toBeLessThanOrEqual(512);
      // Twenty-one wakes in all: far fewer callbacks than the half million the loop asks for.
      expect(fired).toBeLessThanOrEqual(21 * 512);
    });
  });

  describe('callbacks that throw', () => {
    it('lets the error out of the wake and carries on after that callback at the next one', () => {
      const rig = createRig();
      let throws = true;
      rig.transport.schedule(0.15, () => {
        if (throws) {
          throws = false;
          throw new Error('sink failed');
        }
      });
      rig.schedule(0.2, 'after');
      rig.transport.start();

      expect(() => rig.run(0.1, 0.1)).toThrow('sink failed');
      rig.run(0.2);

      expect(labels(rig.deliveries)).toEqual(['after']);
      expectTimes(audioTimes(rig.deliveries), [0.2]);
    });

    it('still delivers on start after an earlier start was cut short by an error', () => {
      const rig = createRig();
      let throws = true;
      rig.transport.schedule(0, () => {
        if (throws) {
          throws = false;
          throw new Error('first note failed');
        }
      });
      rig.schedule(0.05, 'next');

      expect(() => rig.transport.start()).toThrow('first note failed');
      rig.transport.wake();

      expect(labels(rig.deliveries)).toEqual(['next']);
    });
  });

  describe('atAudioTime', () => {
    it('runs an action at once when its time has come', () => {
      const rig = createRig();
      const ran: string[] = [];
      rig.holdUp(2);

      rig.transport.atAudioTime(2, () => ran.push('now'));
      rig.transport.atAudioTime(1, () => ran.push('earlier'));

      expect(ran).toEqual(['now', 'earlier']);
    });

    it('keeps a later action until a wake at or after its time, also while stopped', () => {
      const rig = createRig();
      const ran: string[] = [];
      rig.transport.atAudioTime(0.2, () => ran.push('action'));

      rig.run(0.175);
      expect(ran).toEqual([]);

      rig.run(0.05);
      expect(ran).toEqual(['action']);

      rig.run(1);
      expect(ran).toEqual(['action']);
    });

    it('runs due actions earliest first, and those for one time in the order they were handed in', () => {
      const rig = createRig();
      const ran: string[] = [];
      rig.transport.atAudioTime(0.3, () => ran.push('third'));
      rig.transport.atAudioTime(0.1, () => ran.push('first'));
      rig.transport.atAudioTime(0.2, () => ran.push('second a'));
      rig.transport.atAudioTime(0.2, () => ran.push('second b'));

      rig.holdUp(1);
      rig.transport.wake();

      expect(ran).toEqual(['first', 'second a', 'second b', 'third']);
    });

    it('runs an action that another action hands in, when that one is due too', () => {
      const rig = createRig();
      const ran: string[] = [];
      rig.transport.atAudioTime(0.1, () => {
        ran.push('outer');
        rig.transport.atAudioTime(0.15, () => ran.push('inner, due'));
        rig.transport.atAudioTime(5, () => ran.push('inner, later'));
      });

      rig.holdUp(0.2);
      rig.transport.wake();

      expect(ran).toEqual(['outer', 'inner, due']);
    });

    it('runs every due action although one throws, and lets the first error out of the wake', () => {
      const rig = createRig();
      const ran: string[] = [];
      rig.schedule(0.15, 'callback');
      rig.transport.atAudioTime(0.1, () => {
        throw new Error('first');
      });
      rig.transport.atAudioTime(0.1, () => {
        throw new Error('second');
      });
      rig.transport.atAudioTime(0.1, () => ran.push('after the errors'));
      rig.transport.start();
      expect(rig.deliveries).toEqual([]);

      rig.holdUp(0.1);
      expect(() => rig.transport.wake()).toThrow('first');

      expect(ran).toEqual(['after the errors']);
      // The callbacks that had come within the look-ahead were delivered all the same.
      expect(labels(rig.deliveries)).toEqual(['callback']);
    });

    it('lets an action wake the transport without running anything twice', () => {
      const rig = createRig();
      const ran: string[] = [];
      rig.transport.atAudioTime(0.1, () => {
        ran.push('a');
        rig.transport.wake();
      });
      rig.transport.atAudioTime(0.1, () => ran.push('b'));

      rig.holdUp(0.1);
      rig.transport.wake();

      expect(ran).toEqual(['a', 'b']);
    });
  });
});
