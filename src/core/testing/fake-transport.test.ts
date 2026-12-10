import { describe, expect, it } from 'vitest';
import { createFakeTransport, type FakeTransport } from './fake-transport.ts';

/** A started transport at 240 bpm, where one whole note lasts exactly one second. */
function runningTransport(loopLength: number = 1): FakeTransport {
  const transport = createFakeTransport();
  transport.setTempo(240);
  transport.setLoopLength(loopLength);
  transport.start();
  return transport;
}

/** Schedules a callback that writes its label into the log each time it fires. */
function scheduleLabel(
  transport: FakeTransport,
  log: string[],
  position: number,
  label: string,
): void {
  transport.schedule(position, () => {
    log.push(label);
  });
}

describe('createFakeTransport', () => {
  it('starts stopped at position 0 with the default tempo, no loop and nothing scheduled', () => {
    const transport = createFakeTransport();

    expect(transport.running).toBe(false);
    expect(transport.position()).toBe(0);
    expect(transport.now()).toBe(0);
    expect(transport.tempoBpm).toBe(120);
    expect(transport.loopLength).toBe(0);
    expect(transport.scheduledPositions).toEqual([]);
  });

  it('remembers the tempo and the loop length it is given', () => {
    const transport = createFakeTransport();

    transport.setTempo(90);
    transport.setLoopLength(1.5);

    expect(transport.tempoBpm).toBe(90);
    expect(transport.loopLength).toBe(1.5);
  });

  it('start and stop only switch running, the position stays', () => {
    const transport = runningTransport();
    transport.advance(0.25);

    transport.stop();
    expect(transport.running).toBe(false);
    expect(transport.position()).toBe(0.25);

    transport.start();
    expect(transport.running).toBe(true);
    expect(transport.position()).toBe(0.25);
  });

  it('lists the scheduled positions in scheduling order until the schedule is cleared', () => {
    const transport = createFakeTransport();
    transport.schedule(0.5, () => {});
    transport.schedule(0, () => {});

    expect(transport.scheduledPositions).toEqual([0.5, 0]);

    transport.clearSchedule();
    expect(transport.scheduledPositions).toEqual([]);
  });
});

describe('advance', () => {
  it('does nothing while stopped', () => {
    const transport = runningTransport();
    const log: string[] = [];
    scheduleLabel(transport, log, 0, 'start');
    transport.stop();

    transport.advance(0.5);

    expect(transport.position()).toBe(0);
    expect(transport.now()).toBe(0);
    expect(log).toEqual([]);
  });

  it('moves the position on and wraps it at the loop length', () => {
    const transport = runningTransport(1);

    transport.advance(0.75);
    expect(transport.position()).toBe(0.75);

    transport.advance(0.5);
    expect(transport.position()).toBe(0.25);
  });

  it('plays a half-open interval: a callback at its far end waits for the next advance', () => {
    const transport = runningTransport();
    const log: string[] = [];
    scheduleLabel(transport, log, 0.5, 'half');

    transport.advance(0.5);
    expect(log).toEqual([]);

    transport.advance(0.125);
    expect(log).toEqual(['half']);
  });

  it('fires a callback that sits exactly at the current position', () => {
    const transport = runningTransport();
    const log: string[] = [];
    scheduleLabel(transport, log, 0, 'start');

    transport.advance(0.001);

    expect(log).toEqual(['start']);
  });

  it('fires nothing for an advance of zero', () => {
    const transport = runningTransport();
    const log: string[] = [];
    scheduleLabel(transport, log, 0, 'start');

    transport.advance(0);

    expect(log).toEqual([]);
  });

  it('fires callbacks in position order, and in scheduling order at the same position', () => {
    const transport = runningTransport();
    const log: string[] = [];
    scheduleLabel(transport, log, 0.5, 'half, scheduled first');
    scheduleLabel(transport, log, 0.25, 'quarter');
    scheduleLabel(transport, log, 0.5, 'half, scheduled second');

    transport.advance(0.75);

    expect(log).toEqual(['quarter', 'half, scheduled first', 'half, scheduled second']);
  });

  it('fires a callback once on every pass of the loop', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 0, 'start');
    scheduleLabel(transport, log, 0.5, 'half');

    transport.advance(2.75);

    expect(log).toEqual(['start', 'half', 'start', 'half', 'start', 'half']);
    expect(transport.position()).toBe(0.75);
  });

  it('carries on across the loop end within one advance', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 0, 'start');
    scheduleLabel(transport, log, 0.875, 'near the end');
    transport.seek(0.75);

    transport.advance(0.5);

    expect(log).toEqual(['near the end', 'start']);
    expect(transport.position()).toBe(0.25);
  });

  it('never fires a callback that lies outside the loop', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 1, 'at the loop end');
    scheduleLabel(transport, log, 1.5, 'beyond the loop');
    scheduleLabel(transport, log, -0.5, 'before the loop');

    transport.advance(5);

    expect(log).toEqual([]);
  });

  it('plays straight on while no loop length is set', () => {
    const transport = createFakeTransport();
    const log: string[] = [];
    scheduleLabel(transport, log, 1, 'one');
    transport.start();

    transport.advance(2.5);
    transport.advance(2.5);

    expect(transport.position()).toBe(5);
    expect(log).toEqual(['one']);
  });

  it('reaches points made of summed thirds the way exact arithmetic would', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    for (let sixth = 0; sixth < 6; sixth += 1) {
      scheduleLabel(transport, log, sixth / 6, `${sixth}/6`);
    }

    const firedAfterEachAdvance: number[] = [];
    for (let advances = 0; advances < 6; advances += 1) {
      transport.advance(1 / 6);
      firedAfterEachAdvance.push(log.length);
    }

    expect(firedAfterEachAdvance).toEqual([1, 2, 3, 4, 5, 6]);
    expect(transport.position()).toBe(0);
  });

  it('rests exactly on a callback it comes within a rounding error of, and leaves that callback due', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 0, 'start');
    scheduleLabel(transport, log, 1 / 6, 'second sixth');

    for (let part = 0; part < 6; part += 1) {
      transport.advance(1 / 36);
    }

    // Six thirty-sixths add up to one unit in the last place more than a sixth.
    expect(1 / 36 + 1 / 36 + 1 / 36 + 1 / 36 + 1 / 36 + 1 / 36).not.toBe(1 / 6);
    expect(transport.position()).toBe(1 / 6);
    expect(log).toEqual(['start']);

    transport.advance(1 / 1024);
    expect(log).toEqual(['start', 'second sixth']);
  });

  it('never reports a position beyond a callback that has not fired', () => {
    const positions = [0, 1 / 12, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];
    for (const parts of [3, 5, 7, 9, 36, 48, 96]) {
      const transport = runningTransport(1);
      const due = new Set(positions);
      for (const position of positions) {
        transport.schedule(position, () => due.delete(position));
      }
      for (let advances = 0; advances < 2 * parts; advances += 1) {
        transport.advance(1 / parts);
        const passedButDue = [...due].filter((position) => position < transport.position());
        expect(passedButDue).toEqual([]);
        // What has fired becomes due again for the next pass once the loop wraps.
        if (transport.position() === 0) {
          for (const position of positions) {
            due.add(position);
          }
        }
      }
    }
  });

  it('fires a callback that lies inside the advanced interval, however close to its end', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 0.25, 'quarter');

    transport.advance(0.25 + 1e-9);
    transport.advance(0.25);

    expect(transport.position()).toBeCloseTo(0.5, 6);
    expect(log).toEqual(['quarter']);
  });

  it('fires each callback once per pass however the advances are cut up', () => {
    for (const parts of [3, 7, 36, 48, 96, 1000]) {
      const transport = runningTransport(1);
      const log: string[] = [];
      scheduleLabel(transport, log, 0, 'start');
      scheduleLabel(transport, log, 1 / 6, 'sixth');
      scheduleLabel(transport, log, 1 / 3, 'third');

      for (let advances = 0; advances < parts; advances += 1) {
        transport.advance(1 / parts);
      }
      transport.advance(1 / 1024);

      expect(log, `in ${parts} parts`).toEqual(['start', 'sixth', 'third', 'start']);
    }
  });

  it('reports the scheduled position itself while its callback runs', () => {
    const transport = runningTransport(1);
    const seen: number[] = [];
    transport.schedule(2 / 3, () => {
      seen.push(transport.position());
    });

    transport.advance(1 / 3);
    transport.advance(1 / 3);
    transport.advance(1 / 3);

    expect(seen).toEqual([2 / 3]);
  });

  it('lets a callback replace the schedule: a new one at the current position fires too', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    transport.schedule(0.25, () => {
      log.push('old');
      transport.clearSchedule();
      scheduleLabel(transport, log, 0.25, 'new, here');
      scheduleLabel(transport, log, 0.5, 'new, later');
    });
    scheduleLabel(transport, log, 0.375, 'old, cleared before it was reached');

    transport.advance(0.5);
    expect(log).toEqual(['old', 'new, here']);

    transport.advance(0.25);
    expect(log).toEqual(['old', 'new, here', 'new, later']);
  });

  it('stops playing on when a callback stops the transport', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    transport.schedule(0.25, () => {
      log.push('stopper');
      transport.stop();
    });
    scheduleLabel(transport, log, 0.5, 'never reached');

    transport.advance(0.75);

    expect(log).toEqual(['stopper']);
    expect(transport.position()).toBe(0.25);
    expect(transport.now()).toBe(0.25);
  });

  it('resumes after the callback that stopped it without firing that callback again', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    transport.schedule(0.25, () => {
      log.push('stopper');
      transport.stop();
    });
    transport.advance(0.75);

    transport.start();
    transport.advance(0.5);

    expect(log).toEqual(['stopper']);
    expect(transport.position()).toBe(0.75);
  });
});

describe('seek and setLoopLength', () => {
  it('seek jumps to a position inside the loop', () => {
    const transport = runningTransport(1);

    transport.seek(0.5);

    expect(transport.position()).toBe(0.5);
  });

  it('seek keeps an exact position exact, whatever the loop length', () => {
    const transport = runningTransport(13 / 12);

    transport.seek(1 / 12);

    expect(transport.position()).toBe(1 / 12);
  });

  it('seek wraps a position outside the loop into it', () => {
    const transport = runningTransport(1);

    transport.seek(1.25);
    expect(transport.position()).toBe(0.25);

    transport.seek(-0.25);
    expect(transport.position()).toBe(0.75);
  });

  it('a callback at the position sought fires on the next advance, even if it fired before', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 0.25, 'quarter');
    transport.seek(0.25);
    transport.advance(0.125);

    transport.seek(0.25);
    transport.advance(0.125);

    expect(log).toEqual(['quarter', 'quarter']);
  });

  it('setLoopLength pulls the position into the new loop', () => {
    const transport = runningTransport(2);
    transport.advance(1.5);

    transport.setLoopLength(1);

    expect(transport.position()).toBe(0.5);
  });
});

describe('audio time', () => {
  it('now() adds up the whole notes played, each worth 240 / tempo seconds', () => {
    const transport = createFakeTransport();
    transport.setLoopLength(1);
    transport.start();

    transport.advance(1);
    expect(transport.now()).toBe(2);

    transport.setTempo(240);
    transport.advance(0.5);
    expect(transport.now()).toBe(2.5);
  });

  it('hands every callback the audio time at which its position is reached', () => {
    const transport = createFakeTransport();
    const times: number[] = [];
    transport.setLoopLength(1);
    transport.schedule(0, (audioTime) => times.push(audioTime));
    transport.schedule(0.25, (audioTime) => times.push(audioTime));
    transport.start();

    transport.advance(1.5);

    expect(times).toEqual([0, 0.5, 2, 2.5]);
  });

  it('shows a callback the same time on now() as it is handed', () => {
    const transport = runningTransport(1);
    const seen: number[][] = [];
    transport.schedule(0.5, (audioTime) => seen.push([audioTime, transport.now()]));

    transport.advance(1);

    expect(seen).toEqual([[0.5, 0.5]]);
  });
});

describe('letTimePass', () => {
  it('moves the audio clock of a stopped transport and leaves the playhead where it is', () => {
    const transport = createFakeTransport();
    transport.setLoopLength(1);
    transport.seek(0.25);

    transport.letTimePass(1.5);
    transport.letTimePass(0.5);

    expect(transport.now()).toBe(2);
    expect(transport.position()).toBe(0.25);
    expect(transport.running).toBe(false);
  });

  it('runs the actions that become due, and fires no scheduled callback', () => {
    const transport = createFakeTransport();
    const log: string[] = [];
    transport.schedule(0, () => log.push('callback'));
    transport.atAudioTime(1, () => log.push('action'));

    transport.letTimePass(0.5);
    expect(log).toEqual([]);

    transport.letTimePass(0.5);
    expect(log).toEqual(['action']);
  });

  it('does nothing while running: there, time passes by advance()', () => {
    const transport = createFakeTransport();
    transport.start();

    transport.letTimePass(1);

    expect(transport.now()).toBe(0);
  });

  it.each([0, -1])('ignores a wait of %d seconds: the clock never runs backwards', (seconds) => {
    const transport = createFakeTransport();
    transport.letTimePass(1);

    transport.letTimePass(seconds);

    expect(transport.now()).toBe(1);
  });
});

describe('atAudioTime', () => {
  it('runs the action at once when the time has already been reached', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    transport.advance(0.5);

    transport.atAudioTime(0.5, () => log.push('now'));
    transport.atAudioTime(0.25, () => log.push('earlier'));

    expect(log).toEqual(['now', 'earlier']);
  });

  it('runs an action at once even while stopped', () => {
    const transport = createFakeTransport();
    const log: string[] = [];

    transport.atAudioTime(0, () => log.push('now'));

    expect(log).toEqual(['now']);
  });

  it('otherwise waits until advance reaches the time', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    transport.atAudioTime(0.5, () => log.push('half a second'));

    transport.advance(0.25);
    expect(log).toEqual([]);

    transport.advance(0.25);
    expect(log).toEqual(['half a second']);
  });

  it('runs an action only once', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    transport.atAudioTime(0.5, () => log.push('once'));

    transport.advance(1);
    transport.advance(1);

    expect(log).toEqual(['once']);
  });

  it('runs waiting actions in time order, each before any callback reached later', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 0.5, 'callback at 0.5');
    transport.atAudioTime(0.375, () => log.push('action at 0.375'));
    transport.atAudioTime(0.125, () => log.push('action at 0.125'));
    transport.atAudioTime(0.75, () => log.push('action at 0.75'));

    transport.advance(1);

    expect(log).toEqual([
      'action at 0.125',
      'action at 0.375',
      'callback at 0.5',
      'action at 0.75',
    ]);
  });

  it('reaches times made of summed thirds the way exact arithmetic would', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    transport.atAudioTime(1, () => log.push('one second'));

    for (let advances = 0; advances < 6; advances += 1) {
      transport.advance(1 / 6);
    }

    expect(log).toEqual(['one second']);
  });

  it('skips a callback when an action on the way cleared the schedule', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 0.5, 'cleared');
    transport.atAudioTime(0.25, () => transport.clearSchedule());

    transport.advance(1);

    expect(log).toEqual([]);
    expect(transport.position()).toBe(0);
  });

  it('skips a callback when an action on the way stopped the transport', () => {
    const transport = runningTransport(1);
    const log: string[] = [];
    scheduleLabel(transport, log, 0.5, 'not reached while running');
    transport.atAudioTime(0.25, () => transport.stop());

    transport.advance(1);

    expect(log).toEqual([]);
    expect(transport.running).toBe(false);
  });
});
