/**
 * What the text codecs of the step kinds have in common: the length word of an
 * entry and the flag words that may end it ("C maj 1/2 3 sus rest").
 */

import { accepted, refused } from '../../result.ts';
import { type Duration, parseDuration } from '../../time/duration.ts';
import type { Result } from '../types.ts';

/** The word that ties a step to the one before it (the legacy "sus."). */
const TIE_WORD = 'sus';

/** The word that turns a step into a rest. */
const REST_WORD = 'rest';

/** The two switches an entry may end with. */
export interface EntryFlags {
  readonly tie: boolean;
  readonly rest: boolean;
}

/** Reads the length word of an entry, e.g. "1/4" or "2/3". Any duration is allowed, on a ladder or not. */
export function parseEntryDuration(word: string): Result<Duration> {
  const length = parseDuration(word);
  return length === null ? refused(`"${word}" is not a length such as 1/4`) : accepted(length);
}

/**
 * Reads the words after the fixed part of an entry. Each flag may appear once,
 * in either order and in any case; any other word refuses the entry.
 */
export function parseEntryFlags(words: readonly string[]): Result<EntryFlags> {
  const seen = new Set<string>();
  for (const word of words) {
    const flag = word.toLowerCase();
    if (flag !== TIE_WORD && flag !== REST_WORD) {
      return refused(
        `Unexpected "${word}": only "${TIE_WORD}" and "${REST_WORD}" may end an entry`,
      );
    }
    if (seen.has(flag)) {
      return refused(`"${word}" is given more than once`);
    }
    seen.add(flag);
  }
  return accepted({ tie: seen.has(TIE_WORD), rest: seen.has(REST_WORD) });
}

/** Writes an entry: the fixed words, then the flags that are set, joined by single spaces. */
export function formatEntryWords(words: readonly string[], flags: EntryFlags): string {
  const flagWords = [...(flags.tie ? [TIE_WORD] : []), ...(flags.rest ? [REST_WORD] : [])];
  return [...words, ...flagWords].join(' ');
}
