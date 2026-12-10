import { describe, expect, it } from 'vitest';
import { createValue } from './value.ts';

describe('createValue', () => {
  it('holds the value it was created with', () => {
    expect(createValue(3).get()).toBe(3);
    expect(createValue<string | null>(null).get()).toBeNull();
  });

  describe('set', () => {
    it('puts the new value in place and tells the listeners', () => {
      const value = createValue('a');
      const heard: string[] = [];
      value.subscribe((next) => heard.push(next));

      value.set('b');

      expect(value.get()).toBe('b');
      expect(heard).toEqual(['b']);
    });

    it('has the value in place before the listeners hear of it', () => {
      const value = createValue(1);
      const seen: number[] = [];
      value.subscribe(() => seen.push(value.get()));

      value.set(2);

      expect(seen).toEqual([2]);
    });

    it('does nothing when the value is the one already there', () => {
      const value = createValue(1);
      const heard: number[] = [];
      value.subscribe((next) => heard.push(next));

      value.set(1);

      expect(heard).toEqual([]);
    });

    it('takes an equal object for a new value unless told how to compare', () => {
      const value = createValue({ n: 1 });
      const heard: unknown[] = [];
      value.subscribe((next) => heard.push(next));

      value.set({ n: 1 });

      expect(heard).toHaveLength(1);
    });

    it('compares with the function it is given, and keeps the object it had', () => {
      const first = { n: 1 };
      const value = createValue(first, (a, b) => a.n === b.n);
      const heard: unknown[] = [];
      value.subscribe((next) => heard.push(next));

      value.set({ n: 1 });
      expect(heard).toEqual([]);
      expect(value.get()).toBe(first);

      value.set({ n: 2 });
      expect(heard).toEqual([{ n: 2 }]);
    });
  });

  describe('subscribe', () => {
    it('does not call a new listener with the value that is already there', () => {
      const value = createValue(1);
      const heard: number[] = [];

      value.subscribe((next) => heard.push(next));

      expect(heard).toEqual([]);
    });

    it('stops telling a listener that unsubscribed', () => {
      const value = createValue(1);
      const heard: number[] = [];
      const unsubscribe = value.subscribe((next) => heard.push(next));

      value.set(2);
      unsubscribe();
      value.set(3);

      expect(heard).toEqual([2]);
    });

    it('tells every listener every value, in the order they were set, also when a listener sets one', () => {
      const value = createValue(0);
      const first: number[] = [];
      const second: number[] = [];
      value.subscribe((next) => {
        first.push(next);
        if (next === 1) {
          value.set(2);
        }
      });
      value.subscribe((next) => second.push(next));

      value.set(1);

      expect(first).toEqual([1, 2]);
      expect(second).toEqual([1, 2]);
      expect(value.get()).toBe(2);
    });
  });
});
