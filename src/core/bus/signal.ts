/**
 * A typed signal: the one primitive the library's bus signalling is built on.
 *
 * Anything that changes (a store, the player, later the note and highlight
 * buses) owns a signal and emits on it; views and other modules subscribe.
 * Nothing in the library reaches into another module's state directly.
 */

export type Unsubscribe = () => void;

export type Listener<T> = (value: T) => void;

export interface Signal<T> {
  /**
   * Calls every current listener with the value, in subscription order. An
   * emit made from inside a listener waits its turn: see createSignal.
   */
  emit(value: T): void;
  /**
   * Registers a listener and returns the function that removes it again. Every
   * call is a registration of its own, also for a function that is already
   * registered.
   */
  subscribe(listener: Listener<T>): Unsubscribe;
  /** Number of registrations. */
  readonly listenerCount: number;
}

/** One call of subscribe. An object of its own, so the same function can be registered twice. */
interface Subscription<T> {
  readonly listener: Listener<T>;
}

/** A value on its way to the listeners. Boxed, so that undefined is a value like any other. */
interface Delivery<T> {
  readonly value: T;
}

/**
 * Creates a signal.
 *
 * Values are delivered in the order they were emitted and never nested: an
 * emit made from inside a listener is delivered after the current value has
 * reached every listener, so that all listeners hear the same values in the
 * same order and the last one they hear is the latest.
 *
 * Listeners added or removed while a value is being delivered take effect
 * from the next value. If listeners throw, the remaining listeners and the
 * waiting values are still served, and the first error is rethrown from the
 * emit that started the delivery.
 */
export function createSignal<T>(): Signal<T> {
  const subscriptions = new Set<Subscription<T>>();
  const waiting: Delivery<T>[] = [];
  let delivering = false;

  /** Hands the waiting values to the listeners and returns the errors they threw. */
  function deliverWaiting(): readonly unknown[] {
    const errors: unknown[] = [];
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      for (const { listener } of [...subscriptions]) {
        try {
          listener(next.value);
        } catch (error) {
          errors.push(error);
        }
      }
    }
    return errors;
  }

  return {
    emit(value: T): void {
      waiting.push({ value });
      if (delivering) {
        return;
      }
      delivering = true;
      const errors = deliverWaiting();
      delivering = false;
      if (errors.length > 0) {
        throw errors[0];
      }
    },

    subscribe(listener: Listener<T>): Unsubscribe {
      const subscription: Subscription<T> = { listener };
      subscriptions.add(subscription);
      return () => {
        subscriptions.delete(subscription);
      };
    },

    get listenerCount(): number {
      return subscriptions.size;
    },
  };
}
