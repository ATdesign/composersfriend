import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { accepted, refused } from '../../result.ts';
import { formatEntryWords, parseEntryDuration, parseEntryFlags } from './entry-text.ts';

describe('parseEntryDuration', () => {
  it('reads a length, on a ladder or not', () => {
    expect(parseEntryDuration('1/4')).toEqual(accepted({ num: 1, den: 4 }));
    expect(parseEntryDuration('3/4')).toEqual(accepted({ num: 3, den: 4 }));
    expect(parseEntryDuration('2')).toEqual(accepted({ num: 2, den: 1 }));
  });

  it('writes the length in lowest terms', () => {
    expect(parseEntryDuration('2/8')).toEqual(accepted({ num: 1, den: 4 }));
  });

  it.each(['', 'long', '0', '1/0', '-1/4', '0.25'])('refuses "%s" and names it', (word) => {
    expect(parseEntryDuration(word)).toEqual(refused(`"${word}" is not a length such as 1/4`));
  });

  it('refuses a length finer than a tick or longer than the longest duration', () => {
    expect(parseEntryDuration('1/11').ok).toBe(false);
    expect(parseEntryDuration('1/100000007').ok).toBe(false);
    expect(parseEntryDuration('257').ok).toBe(false);
  });
});

describe('parseEntryFlags', () => {
  it('reads no words as neither tied nor a rest', () => {
    expect(parseEntryFlags([])).toEqual(accepted({ tie: false, rest: false }));
  });

  it('reads "sus" as a tie, the word the legacy apps write', () => {
    expect(parseEntryFlags(['sus'])).toEqual(accepted({ tie: true, rest: false }));
  });

  it('reads "rest" as a rest', () => {
    expect(parseEntryFlags(['rest'])).toEqual(accepted({ tie: false, rest: true }));
  });

  it('reads both flags in either order', () => {
    const both = accepted({ tie: true, rest: true });
    expect(parseEntryFlags(['sus', 'rest'])).toEqual(both);
    expect(parseEntryFlags(['rest', 'sus'])).toEqual(both);
  });

  it('ignores the case of the flags', () => {
    expect(parseEntryFlags(['SUS', 'Rest'])).toEqual(accepted({ tie: true, rest: true }));
  });

  it('refuses a flag given twice and names it', () => {
    expect(parseEntryFlags(['sus', 'sus'])).toEqual(refused('"sus" is given more than once'));
    expect(parseEntryFlags(['rest', 'sus', 'REST'])).toEqual(
      refused('"REST" is given more than once'),
    );
  });

  it('refuses any other word and names it', () => {
    const result = parseEntryFlags(['sus', 'loud']);
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('message', expect.stringContaining('"loud"'));
  });

  it('refuses an empty word', () => {
    expect(parseEntryFlags(['']).ok).toBe(false);
  });
});

describe('formatEntryWords', () => {
  it('joins the words with single spaces', () => {
    expect(formatEntryWords(['C', 'maj', '1/2', '3'], { tie: false, rest: false })).toBe(
      'C maj 1/2 3',
    );
  });

  it('appends "sus" for a tie and "rest" for a rest, in that order', () => {
    expect(formatEntryWords(['C4', '1/4'], { tie: true, rest: false })).toBe('C4 1/4 sus');
    expect(formatEntryWords(['C4', '1/4'], { tie: false, rest: true })).toBe('C4 1/4 rest');
    expect(formatEntryWords(['C4', '1/4'], { tie: true, rest: true })).toBe('C4 1/4 sus rest');
  });

  it('writes flags that parseEntryFlags reads back', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), (tie, rest) => {
        const flagWords = formatEntryWords([], { tie, rest }).split(' ').filter(Boolean);
        expect(parseEntryFlags(flagWords)).toEqual(accepted({ tie, rest }));
      }),
    );
  });
});
