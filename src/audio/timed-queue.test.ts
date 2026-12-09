import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createTimedQueue } from './timed-queue.ts';

describe('createTimedQueue', () => {
  it('starts empty and gives nothing', () => {
    const queue = createTimedQueue<string>();

    expect(queue.size).toBe(0);
    expect(queue.takeUntil(1000)).toEqual([]);
  });

  it('gives the items for times up to and including the asked one, and keeps the rest', () => {
    const queue = createTimedQueue<string>();
    queue.add(1, 'one');
    queue.add(2, 'two');
    queue.add(3, 'three');

    expect(queue.takeUntil(2)).toEqual(['one', 'two']);
    expect(queue.size).toBe(1);
    expect(queue.takeUntil(2)).toEqual([]);
    expect(queue.takeUntil(3)).toEqual(['three']);
    expect(queue.size).toBe(0);
  });

  it('gives items earliest first, whatever order they were added in', () => {
    const queue = createTimedQueue<string>();
    queue.add(3, 'three');
    queue.add(1, 'one');
    queue.add(2, 'two');

    expect(queue.takeUntil(10)).toEqual(['one', 'two', 'three']);
  });

  it('keeps items for one time in the order they were added', () => {
    const queue = createTimedQueue<string>();
    queue.add(5, 'release');
    queue.add(5, 'attack');
    queue.add(1, 'earlier');
    queue.add(5, 'last');

    expect(queue.takeUntil(5)).toEqual(['earlier', 'release', 'attack', 'last']);
  });

  it('drops everything on clear', () => {
    const queue = createTimedQueue<string>();
    queue.add(1, 'one');
    queue.add(2, 'two');

    queue.clear();

    expect(queue.size).toBe(0);
    expect(queue.takeUntil(10)).toEqual([]);
  });

  it('gives every item exactly once, in time order and, within a time, in the order added', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 20 }), { maxLength: 40 }),
        fc.array(fc.integer({ min: 0, max: 25 }), { maxLength: 10 }),
        (times, limits) => {
          const queue = createTimedQueue<{ time: number; added: number }>();
          times.forEach((time, added) => {
            queue.add(time, { time, added });
          });

          const taken = [...limits, 100].flatMap((limit) => {
            const batch = queue.takeUntil(limit);
            expect(batch.every((item) => item.time <= limit)).toBe(true);
            return [batch];
          });

          expect(queue.size).toBe(0);
          expect(taken.flat()).toHaveLength(times.length);
          for (const batch of taken) {
            batch.slice(1).forEach((item, index) => {
              const before = batch[index] ?? item;
              const inOrder =
                before.time < item.time || (before.time === item.time && before.added < item.added);
              expect(inOrder).toBe(true);
            });
          }
        },
      ),
    );
  });
});
