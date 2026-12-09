/**
 * Notes and keys by name, for tests: a test writes 'F#' or 'Eb minor' and
 * gets the value, and a misspelt name fails the test at once instead of
 * passing null along.
 */

import { parseSpelledPitch } from '../pitch/pitch.ts';
import type { SpelledPitch } from '../pitch/types.ts';
import { type Key, parseKey } from '../theory/keys.ts';

/**
 * The pitch a name such as "F#" or "Cb" stands for.
 * @throws Error when the text is not a note name.
 */
export function pitchNamed(name: string): SpelledPitch {
  const pitch = parseSpelledPitch(name);
  if (pitch === null) {
    throw new Error(`"${name}" is not a note name`);
  }
  return pitch;
}

/**
 * The key a text such as "Eb minor" stands for.
 * @throws Error when the text is not a key.
 */
export function keyNamed(text: string): Key {
  const key = parseKey(text);
  if (key === null) {
    throw new Error(`"${text}" is not a key`);
  }
  return key;
}
