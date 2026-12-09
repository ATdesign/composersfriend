/**
 * The two ways a Result is made. Anything that can be turned down with a
 * reason (a text entry, a draft) reports through these.
 */

import type { Result } from './types.ts';

/** A result that carries a value. */
export function accepted<T>(value: T): Result<T> {
  return { ok: true, value };
}

/** A result that carries the reason why there is no value. */
export function refused(message: string): Result<never> {
  return { ok: false, message };
}
