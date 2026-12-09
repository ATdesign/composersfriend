import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createSignal } from './signal.ts';

/** Subscribes a listener that writes "<name>:<value>" into the log. */
function record(
  signal: { subscribe(listener: (value: number) => void): () => void },
  log: string[],
  name: string,
): () => void {
  return signal.subscribe((value) => {
    log.push(`${name}:${value}`);
  });
}

describe('emit', () => {
  it('calls a listener with the value', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    record(signal, log, 'a');
    signal.emit(7);
    expect(log).toEqual(['a:7']);
  });

  it('calls every listener, in the order they subscribed', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    record(signal, log, 'a');
    record(signal, log, 'b');
    record(signal, log, 'c');
    signal.emit(1);
    expect(log).toEqual(['a:1', 'b:1', 'c:1']);
  });

  it('calls the listeners again on every emit', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    record(signal, log, 'a');
    signal.emit(1);
    signal.emit(2);
    expect(log).toEqual(['a:1', 'a:2']);
  });

  it('does nothing when nobody listens', () => {
    expect(() => createSignal<number>().emit(1)).not.toThrow();
  });

  it('hands objects over as they are', () => {
    const signal = createSignal<{ readonly id: string }>();
    const value = { id: 'x' };
    let received: unknown = null;
    signal.subscribe((heard) => {
      received = heard;
    });
    signal.emit(value);
    expect(received).toBe(value);
  });

  it('keeps separate signals apart', () => {
    const first = createSignal<number>();
    const second = createSignal<number>();
    const log: string[] = [];
    record(first, log, 'first');
    record(second, log, 'second');
    first.emit(1);
    expect(log).toEqual(['first:1']);
  });
});

describe('subscribe', () => {
  it('returns a function that removes the listener again', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    const unsubscribe = record(signal, log, 'a');
    record(signal, log, 'b');
    unsubscribe();
    signal.emit(1);
    expect(log).toEqual(['b:1']);
  });

  it('lets a listener be removed twice without harm', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    const unsubscribe = record(signal, log, 'a');
    record(signal, log, 'b');
    unsubscribe();
    unsubscribe();
    signal.emit(1);
    expect(log).toEqual(['b:1']);
    expect(signal.listenerCount).toBe(1);
  });

  it('counts the registered listeners', () => {
    const signal = createSignal<number>();
    expect(signal.listenerCount).toBe(0);
    const unsubscribeFirst = signal.subscribe(() => {});
    const unsubscribeSecond = signal.subscribe(() => {});
    expect(signal.listenerCount).toBe(2);
    unsubscribeFirst();
    expect(signal.listenerCount).toBe(1);
    unsubscribeSecond();
    expect(signal.listenerCount).toBe(0);
  });

  it('calls exactly the listeners that are subscribed at the time of an emit', () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 12 }), (stillSubscribed) => {
        const signal = createSignal<number>();
        const log: string[] = [];
        stillSubscribed.forEach((keep, index) => {
          const unsubscribe = record(signal, log, `${index}`);
          if (!keep) {
            unsubscribe();
          }
        });
        signal.emit(0);
        const kept = stillSubscribed.flatMap((keep, index) => (keep ? [`${index}:0`] : []));
        expect(log).toEqual(kept);
        expect(signal.listenerCount).toBe(kept.length);
      }),
    );
  });
});

describe('one function subscribed twice', () => {
  it('is registered twice and called twice', () => {
    const signal = createSignal<number>();
    const log: number[] = [];
    const listener = (value: number): void => {
      log.push(value);
    };
    signal.subscribe(listener);
    signal.subscribe(listener);

    signal.emit(1);

    expect(log).toEqual([1, 1]);
    expect(signal.listenerCount).toBe(2);
  });

  it('loses one registration per unsubscribe, the other stays', () => {
    const signal = createSignal<number>();
    const log: number[] = [];
    const listener = (value: number): void => {
      log.push(value);
    };
    const unsubscribeFirst = signal.subscribe(listener);
    const unsubscribeSecond = signal.subscribe(listener);

    unsubscribeFirst();
    unsubscribeFirst();
    signal.emit(1);
    expect(log).toEqual([1]);

    unsubscribeSecond();
    signal.emit(2);
    expect(log).toEqual([1]);
    expect(signal.listenerCount).toBe(0);
  });
});

describe('an emit made from inside a listener', () => {
  it('is delivered after the current value has reached every listener', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    signal.subscribe((value) => {
      log.push(`a:${value}`);
      if (value === 1) {
        signal.emit(2);
      }
    });
    record(signal, log, 'b');

    signal.emit(1);

    expect(log).toEqual(['a:1', 'b:1', 'a:2', 'b:2']);
  });

  it('leaves every listener with the latest value as the last one it heard', () => {
    fc.assert(
      fc.property(fc.array(fc.nat({ max: 3 }), { minLength: 1, maxLength: 5 }), (echoes) => {
        const signal = createSignal<number>();
        const lastHeard: number[] = [];
        let emitted = 0;
        echoes.forEach((echo, index) => {
          signal.subscribe((value) => {
            lastHeard[index] = value;
            // Each listener answers the first values it hears with a value of its own.
            if (value < echo) {
              emitted += 1;
              signal.emit(100 + emitted);
            }
          });
        });

        signal.emit(0);

        const latest = emitted === 0 ? 0 : 100 + emitted;
        expect(lastHeard).toEqual(echoes.map(() => latest));
      }),
    );
  });

  it('is delivered in the order the values were emitted', () => {
    const signal = createSignal<number>();
    const heard: number[] = [];
    signal.subscribe((value) => {
      if (value === 1) {
        signal.emit(2);
        signal.emit(3);
      }
    });
    signal.subscribe((value) => heard.push(value));

    signal.emit(1);

    expect(heard).toEqual([1, 2, 3]);
  });

  it('delivers undefined like any other value', () => {
    const signal = createSignal<number | undefined>();
    const heard: (number | undefined)[] = [];
    signal.subscribe((value) => {
      if (value === 1) {
        signal.emit(undefined);
      }
    });
    signal.subscribe((value) => heard.push(value));

    signal.emit(1);

    expect(heard).toEqual([1, undefined]);
  });

  it('is still delivered when a listener throws, and the first error comes out of the outer emit', () => {
    const signal = createSignal<number>();
    const heard: number[] = [];
    signal.subscribe((value) => {
      if (value === 1) {
        signal.emit(2);
        throw new Error('first');
      }
      throw new Error('second');
    });
    signal.subscribe((value) => heard.push(value));

    expect(() => signal.emit(1)).toThrow('first');
    expect(heard).toEqual([1, 2]);

    expect(() => signal.emit(3)).toThrow('second');
    expect(heard).toEqual([1, 2, 3]);
  });
});

describe('changing the listeners while an emit is running', () => {
  it('leaves out a listener added during the emit until the next one', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    let added = false;
    signal.subscribe(() => {
      if (!added) {
        added = true;
        record(signal, log, 'late');
      }
    });
    signal.emit(1);
    expect(log).toEqual([]);
    signal.emit(2);
    expect(log).toEqual(['late:2']);
  });

  it('still calls a listener removed during the emit, and drops it from the next one', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    const removers: (() => void)[] = [];
    signal.subscribe(() => {
      removers.forEach((remove) => {
        remove();
      });
    });
    removers.push(record(signal, log, 'b'));
    signal.emit(1);
    expect(log).toEqual(['b:1']);
    signal.emit(2);
    expect(log).toEqual(['b:1']);
  });

  it('lets a listener remove itself', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    const unsubscribe = signal.subscribe((value) => {
      log.push(`once:${value}`);
      unsubscribe();
    });
    signal.emit(1);
    signal.emit(2);
    expect(log).toEqual(['once:1']);
  });
});

describe('a listener that throws', () => {
  it('does not keep the remaining listeners from being called', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    record(signal, log, 'a');
    signal.subscribe(() => {
      throw new Error('broken');
    });
    record(signal, log, 'c');
    expect(() => signal.emit(1)).toThrow('broken');
    expect(log).toEqual(['a:1', 'c:1']);
  });

  it('has its error rethrown after the emit, the first one when several throw', () => {
    const signal = createSignal<number>();
    const first = new Error('first');
    signal.subscribe(() => {
      throw first;
    });
    signal.subscribe(() => {
      throw new Error('second');
    });
    let caught: unknown = null;
    try {
      signal.emit(1);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(first);
  });

  it('is rethrown even when what it throws is undefined', () => {
    const signal = createSignal<number>();
    signal.subscribe(() => {
      throw undefined;
    });
    let threw = false;
    try {
      signal.emit(1);
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  });

  it('does not break later emits', () => {
    const signal = createSignal<number>();
    const log: string[] = [];
    const unsubscribe = signal.subscribe(() => {
      throw new Error('broken');
    });
    record(signal, log, 'b');
    expect(() => signal.emit(1)).toThrow('broken');
    unsubscribe();
    signal.emit(2);
    expect(log).toEqual(['b:1', 'b:2']);
  });
});
