import { describe, expect, it } from 'vitest';
import { createLoopSchedule, type LoopSchedule, type Walk } from './loop-schedule.ts';

/**
 * A walk that keeps a clock on which a whole note lasts one second, and
 * writes down what it is told. The hand-cranked and the look-ahead transport
 * are tested in full elsewhere; these tests are about what the schedule and a
 * transport say to each other.
 */
function createWalk() {
  const log: string[] = [];
  let time = 0;
  let running = true;
  const walk: Walk = {
    played(wholeNotes: number): void {
      time += wholeNotes;
      log.push(`played ${wholeNotes}`);
    },
    audioTime: () => time,
    isRunning: () => running,
  };
  return {
    walk,
    log,
    stop(): void {
      running = false;
    },
  };
}

function scheduleLabel(
  schedule: LoopSchedule,
  log: string[],
  position: number,
  label: string,
): void {
  schedule.add(position, (audioTime) => {
    log.push(`${label} at ${audioTime}`);
  });
}

describe('createLoopSchedule', () => {
  it('starts empty, at position 0, without a loop', () => {
    const schedule = createLoopSchedule();

    expect(schedule.position()).toBe(0);
    expect(schedule.loopLength).toBe(0);
    expect(schedule.positions).toEqual([]);
  });

  it('tells the walk each stretch before it fires the callback at its end', () => {
    const schedule = createLoopSchedule();
    const { walk, log } = createWalk();
    schedule.setLoopLength(1);
    scheduleLabel(schedule, log, 0.25, 'a');
    scheduleLabel(schedule, log, 0.75, 'b');

    schedule.advance(1, walk);

    expect(log).toEqual(['played 0.25', 'a at 0.25', 'played 0.5', 'b at 0.75', 'played 0.25']);
    expect(schedule.position()).toBe(0);
  });

  it('hands a callback the audio time the walk gives for the point reached', () => {
    const schedule = createLoopSchedule();
    const heard: number[] = [];
    let time = 100;
    schedule.add(0.5, (audioTime) => heard.push(audioTime));

    schedule.advance(1, {
      played(wholeNotes: number): void {
        time += wholeNotes * 4;
      },
      audioTime: () => time,
      isRunning: () => true,
    });

    expect(heard).toEqual([102]);
  });

  it('ends the walk where the transport stops running, and keeps the position reached', () => {
    const schedule = createLoopSchedule();
    const { walk, log, stop } = createWalk();
    schedule.add(0.25, stop);
    scheduleLabel(schedule, log, 0.5, 'never');

    schedule.advance(1, walk);

    expect(log).toEqual(['played 0.25']);
    expect(schedule.position()).toBe(0.25);
  });

  it('does not fire a callback when the walk stopped running on the way to it', () => {
    const schedule = createLoopSchedule();
    const { log } = createWalk();
    let running = true;
    scheduleLabel(schedule, log, 0.5, 'never');

    schedule.advance(1, {
      played(): void {
        running = false;
      },
      audioTime: () => 0,
      isRunning: () => running,
    });

    expect(log).toEqual([]);
    expect(schedule.position()).toBe(0.5);
  });

  it('leaves a callback that was not fired due: it fires first when the walk goes on', () => {
    const schedule = createLoopSchedule();
    const { walk, log } = createWalk();
    let allowed = false;
    scheduleLabel(schedule, log, 0.5, 'a');

    schedule.advance(1, { ...walk, isRunning: () => allowed || log.length === 0 });
    expect(log).toEqual(['played 0.5']);

    allowed = true;
    schedule.advance(0.25, walk);
    expect(log).toEqual(['played 0.5', 'played 0', 'a at 0.5', 'played 0.25']);
  });

  it('does not fire a callback that was cleared away while the walk moved towards it', () => {
    const schedule = createLoopSchedule();
    const { log } = createWalk();
    scheduleLabel(schedule, log, 0.5, 'cleared');

    schedule.advance(1, {
      played(): void {
        schedule.clear();
      },
      audioTime: () => 0,
      isRunning: () => true,
    });

    expect(log).toEqual([]);
  });

  it('does nothing for a walk that is not running, or for no distance', () => {
    const schedule = createLoopSchedule();
    const { walk, log, stop } = createWalk();
    scheduleLabel(schedule, log, 0, 'a');

    schedule.advance(0, walk);
    stop();
    schedule.advance(1, walk);

    expect(log).toEqual([]);
    expect(schedule.position()).toBe(0);
  });

  it('lists the positions in the order they were added, until it is cleared', () => {
    const schedule = createLoopSchedule();
    schedule.add(0.5, () => {});
    schedule.add(0, () => {});

    expect(schedule.positions).toEqual([0.5, 0]);

    schedule.clear();
    expect(schedule.positions).toEqual([]);
  });

  it('brings its position back into the loop when the loop gets shorter', () => {
    const schedule = createLoopSchedule();
    const { walk } = createWalk();
    schedule.advance(2.75, walk);

    schedule.setLoopLength(1);

    expect(schedule.loopLength).toBe(1);
    expect(schedule.position()).toBe(0.75);
  });
});
