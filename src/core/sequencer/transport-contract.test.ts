/**
 * What every TransportPort of the library promises, checked against both of
 * them: the hand-cranked transport the player is tested with, and the
 * look-ahead transport an application plays through. The player relies on
 * these promises and on nothing else, so a test of the player against the one
 * says something about the other.
 *
 * The look-ahead transport delivers callbacks before their sound is due, so
 * the checks look at what a callback was handed, never at the moment it ran.
 */

import { describe, expect, it } from 'vitest';
import { createFakeTransport } from '../testing/fake-transport.ts';
import { wholeNotesToSeconds } from '../time/duration.ts';
import { createLookAheadTransport } from './look-ahead-transport.ts';
import type { TransportPort } from './types.ts';

/** A transport and the one thing the port leaves to its owner: making time pass. */
interface Rig {
  readonly transport: TransportPort;
  /** Lets the audio clock run on by the given seconds, with the transport kept awake. */
  letPass(seconds: number): void;
}

interface Firing {
  readonly label: string;
  readonly audioTime: number;
}

const TEMPO_BPM = 240;
const LOOK_AHEAD_SECONDS = 0.1;

function handCranked(): Rig {
  const transport = createFakeTransport();
  return {
    transport,
    letPass(seconds: number): void {
      if (transport.running) {
        transport.advance(seconds / wholeNotesToSeconds(1, transport.tempoBpm));
      } else {
        transport.letTimePass(seconds);
      }
    },
  };
}

function lookAhead(): Rig {
  let clock = 0;
  const transport = createLookAheadTransport({
    now: () => clock,
    lookAheadSeconds: LOOK_AHEAD_SECONDS,
    leadInSeconds: 0,
  });
  return {
    transport,
    letPass(seconds: number): void {
      const end = clock + seconds;
      while (clock < end - 1e-12) {
        clock = Math.min(end, clock + 0.02);
        transport.wake();
      }
    },
  };
}

/** A rig at 240 bpm, where a whole note lasts a second, looping over one whole note. */
function prepared(create: () => Rig): Rig {
  const rig = create();
  rig.transport.setTempo(TEMPO_BPM);
  rig.transport.setLoopLength(1);
  return rig;
}

function scheduleLabel(rig: Rig, firings: Firing[], position: number, label: string): void {
  rig.transport.schedule(position, (audioTime) => {
    firings.push({ label, audioTime });
  });
}

/** The firings that sound before the given time, clear of it by a margin: times are sums of floats. */
function soundingBefore(firings: readonly Firing[], seconds: number): Firing[] {
  return firings.filter((firing) => firing.audioTime < seconds - 1e-6);
}

function labels(firings: readonly Firing[]): string[] {
  return firings.map((firing) => firing.label);
}

describe.each([
  { name: 'the hand-cranked transport', create: handCranked },
  { name: 'the look-ahead transport', create: lookAhead },
])('TransportPort, as kept by $name', ({ create }) => {
  it('fires nothing until it is started', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0, 'a');

    rig.letPass(3);

    expect(firings).toEqual([]);
    expect(rig.transport.position()).toBe(0);
  });

  it('fires a callback at the position it starts from', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0.25, 'a');
    rig.transport.seek(0.25);
    const startedAt = rig.transport.now();

    rig.transport.start();
    rig.letPass(0.5);

    expect(labels(soundingBefore(firings, startedAt + 0.5))).toEqual(['a']);
    expect(firings[0]?.audioTime).toBeCloseTo(startedAt, 9);
  });

  it('fires callbacks in the order their positions are reached, once on every pass of the loop', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0.75, 'c');
    scheduleLabel(rig, firings, 0, 'a');
    scheduleLabel(rig, firings, 1 / 3, 'b');

    rig.transport.start();
    rig.letPass(3.2);

    expect(labels(soundingBefore(firings, 3))).toEqual([
      'a',
      'b',
      'c',
      'a',
      'b',
      'c',
      'a',
      'b',
      'c',
    ]);
  });

  it('fires callbacks at one position in the order they were scheduled', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0.5, 'first');
    scheduleLabel(rig, firings, 0.5, 'second');
    scheduleLabel(rig, firings, 0.5, 'third');

    rig.transport.start();
    rig.letPass(1);

    expect(labels(soundingBefore(firings, 1))).toEqual(['first', 'second', 'third']);
  });

  it('hands each callback the audio time at which its position is reached', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0, 'a');
    scheduleLabel(rig, firings, 1 / 3, 'b');
    scheduleLabel(rig, firings, 0.75, 'c');
    const startedAt = rig.transport.now();

    rig.transport.start();
    rig.letPass(2.2);

    const heard = soundingBefore(firings, startedAt + 2);
    const expected = [0, 1 / 3, 0.75, 1, 1 + 1 / 3, 1.75];
    expect(heard).toHaveLength(expected.length);
    heard.forEach((firing, index) => {
      expect(firing.audioTime - startedAt).toBeCloseTo(expected[index] ?? Number.NaN, 9);
    });
  });

  it('never fires a callback that lies at or beyond the loop length', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 1, 'at the end');
    scheduleLabel(rig, firings, 1.5, 'beyond');
    scheduleLabel(rig, firings, 0.5, 'inside');

    rig.transport.start();
    rig.letPass(2.5);

    expect(new Set(labels(firings))).toEqual(new Set(['inside']));
  });

  it('keeps its position inside the loop', () => {
    const rig = prepared(create);
    rig.transport.start();

    for (let step = 0; step < 40; step += 1) {
      rig.letPass(0.07);
      expect(rig.transport.position()).toBeGreaterThanOrEqual(0);
      expect(rig.transport.position()).toBeLessThan(1);
    }
  });

  it('never reports a position beyond a callback that has not fired', () => {
    const rig = prepared(create);
    const reached: number[] = [];
    const positions = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875];
    for (const position of positions) {
      rig.transport.schedule(position, () => {
        reached.push(position);
      });
    }
    rig.transport.start();

    for (let step = 0; step < 60; step += 1) {
      rig.letPass(0.033);
      const lastReached = reached.at(-1) ?? 0;
      const nextDue = positions[(positions.indexOf(lastReached) + 1) % positions.length] ?? 0;
      const aheadOfLast = (rig.transport.position() - lastReached + 1) % 1;
      const fromLastToNext = (nextDue - lastReached + 1) % 1;
      expect(aheadOfLast).toBeLessThanOrEqual(fromLastToNext + 1e-9);
    }
  });

  it('needs no rescheduling when the tempo changes', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0, 'a');
    scheduleLabel(rig, firings, 0.5, 'b');
    rig.transport.start();
    rig.letPass(1.2);
    const before = soundingBefore(firings, 1.2).length;

    rig.transport.setTempo(TEMPO_BPM / 2);
    rig.letPass(8);

    // At half the tempo the two callbacks lie a second apart, where they lay half a second apart before.
    const after = firings.slice(before + 2);
    expect(after.length).toBeGreaterThanOrEqual(4);
    after.slice(1).forEach((firing, index) => {
      expect(firing.audioTime - (after[index]?.audioTime ?? Number.NaN)).toBeCloseTo(1, 9);
    });
  });

  it('fires a callback at the very position it is moved to, also when it had just fired', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0.5, 'a');
    rig.transport.seek(0.5);
    rig.transport.start();
    rig.letPass(0.01);
    expect(labels(firings)).toEqual(['a']);

    rig.transport.seek(0.5);
    rig.letPass(0.05);

    expect(labels(firings)).toEqual(['a', 'a']);
  });

  it('fires it again after a move to that position even when nothing was played since it fired', () => {
    const rig = prepared(create);
    let fired = 0;
    // The callback stops the transport, so that playback rests on the very point where it fired.
    rig.transport.schedule(0.25, () => {
      fired += 1;
      rig.transport.stop();
    });
    rig.transport.seek(0.25);
    rig.transport.start();
    rig.letPass(0.05);
    expect(fired).toBe(1);

    // A move to the point makes it due again.
    rig.transport.seek(0.25);
    rig.transport.start();
    rig.letPass(0.05);
    expect(fired).toBe(2);

    // Carrying on from there does not: that point has been played.
    rig.transport.start();
    rig.letPass(0.05);
    expect(fired).toBe(2);
  });

  it('forgets every callback when the schedule is cleared, and fires those scheduled afterwards', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0.5, 'old');
    rig.transport.start();

    rig.transport.clearSchedule();
    scheduleLabel(rig, firings, 0.75, 'new');
    rig.letPass(1);

    expect(new Set(labels(firings))).toEqual(new Set(['new']));
  });

  it('fires nothing after it is stopped, and stays where it was', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    scheduleLabel(rig, firings, 0.5, 'a');
    rig.transport.start();
    rig.letPass(0.2);

    rig.transport.stop();
    const stoppedAt = rig.transport.position();
    rig.letPass(3);

    expect(firings).toEqual([]);
    expect(rig.transport.position()).toBe(stoppedAt);
  });

  it('lets a callback stop it: nothing after that callback fires', () => {
    const rig = prepared(create);
    const firings: Firing[] = [];
    rig.transport.schedule(0.25, () => {
      rig.transport.stop();
    });
    scheduleLabel(rig, firings, 0.25, 'same position, scheduled later');
    scheduleLabel(rig, firings, 0.3, 'later');

    rig.transport.start();
    rig.letPass(2);

    expect(firings).toEqual([]);
  });

  it('reads an audio clock that does not run backwards', () => {
    const rig = prepared(create);
    rig.transport.start();
    let previous = rig.transport.now();

    for (let step = 0; step < 20; step += 1) {
      rig.letPass(0.05);
      expect(rig.transport.now()).toBeGreaterThanOrEqual(previous);
      previous = rig.transport.now();
    }
  });

  it('runs a screen action at once when its audio time has come, otherwise when it comes', () => {
    const rig = prepared(create);
    const ran: string[] = [];
    rig.transport.start();
    rig.letPass(0.5);
    const now = rig.transport.now();

    rig.transport.atAudioTime(now, () => ran.push('due'));
    rig.transport.atAudioTime(now + 0.3, () => ran.push('later'));
    expect(ran).toEqual(['due']);

    rig.letPass(0.2);
    expect(ran).toEqual(['due']);

    rig.letPass(0.2);
    expect(ran).toEqual(['due', 'later']);
  });
});
