/**
 * A value, or the reason why there is none. Anything that can be turned down
 * with a reason (a text entry, a draft, a tuning) reports through a Result
 * instead of throwing, and makes one with the two functions below.
 */

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

/** A result that carries a value. */
export function accepted<T>(value: T): Result<T> {
  return { ok: true, value };
}

/** A result that carries the reason why there is no value. */
export function refused(message: string): Result<never> {
  return { ok: false, message };
}
