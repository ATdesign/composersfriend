/**
 * A value that can be watched: a signal that remembers what it said last.
 *
 * The parts of the bus are values of this kind: the key, the picked notes,
 * what the instruments show. A view reads the current value when it starts and
 * hears every change after that, so it never has to ask another widget.
 */

import { createSignal, type Listener, type Unsubscribe } from './signal.ts';

/** A value others may read and watch but not change. */
export interface ReadonlyValue<T> {
  get(): T;
  /**
   * Calls the listener with every new value, once it is in place. Values
   * arrive in the order they were set and never nested, as with any signal.
   */
  subscribe(listener: Listener<T>): Unsubscribe;
}

/** A value that can be read, watched and set. */
export interface Value<T> extends ReadonlyValue<T> {
  /** Puts a new value in place and tells the listeners. Setting what is already there does nothing. */
  set(next: T): void;
}

/**
 * Creates a value.
 * @param isSame Decides whether setting a value changes anything. By default
 * only the very same value, or the very same object, counts as no change.
 */
export function createValue<T>(initial: T, isSame: (a: T, b: T) => boolean = Object.is): Value<T> {
  const changed = createSignal<T>();
  let current = initial;

  return {
    get(): T {
      return current;
    },

    set(next: T): void {
      if (isSame(current, next)) {
        return;
      }
      current = next;
      changed.emit(next);
    },

    subscribe(listener: Listener<T>): Unsubscribe {
      return changed.subscribe(listener);
    },
  };
}
