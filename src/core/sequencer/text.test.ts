import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { anyDuration } from '../testing/arbitraries.ts';
import { parseDuration } from '../time/duration.ts';
import { formatFraction } from '../time/fraction.ts';
import { formatPartsText, formatSequenceText, parsePartsText, parseSequenceText } from './text.ts';
import type { Result, Sequence, Step, StepDraft, StepKind } from './types.ts';

// ---------------------------------------------------------------------------
// Local kinds, so these tests do not depend on the real chord and note kinds
// ---------------------------------------------------------------------------

/** A step that is only a name. Its entries read "<name> <duration> [sus] [rest]". */
interface Tone {
  readonly name: string;
}

function rejected(message: string): Result<StepDraft<Tone>> {
  return { ok: false, message };
}

const toneKind: StepKind<Tone> = {
  id: 'tone',
  pitches: () => [],
  equals: (a, b) => a.name === b.name,
  label: (payload) => payload.name,
  defaultPayload: { name: 'silence' },
  textCodec: {
    parseEntry(tokens) {
      const [name, durationText, ...flags] = tokens;
      if (name === undefined || !/^[a-z]+$/.test(name)) {
        return rejected(`Not a name: "${name}"`);
      }
      const length = durationText === undefined ? null : parseDuration(durationText);
      if (length === null) {
        return rejected(`Not a duration: "${durationText}"`);
      }
      const unknownFlag = flags.find((flag) => flag !== 'sus' && flag !== 'rest');
      if (unknownFlag !== undefined) {
        return rejected(`Not a flag: "${unknownFlag}"`);
      }
      const draft: StepDraft<Tone> = {
        payload: { name },
        duration: length,
        tie: flags.includes('sus'),
        rest: flags.includes('rest'),
      };
      return { ok: true, value: draft };
    },
    formatEntry(step) {
      const flags = [...(step.tie ? ['sus'] : []), ...(step.rest ? ['rest'] : [])];
      return [step.payload.name, formatFraction(step.duration), ...flags].join(' ');
    },
  },
};

/** Accepts every entry and keeps the tokens it was handed, to show how the text was cut up. */
const tokensKind: StepKind<readonly string[]> = {
  id: 'tokens',
  pitches: () => [],
  equals: (a, b) => a.join(' ') === b.join(' '),
  label: (payload) => payload.join(' '),
  defaultPayload: [],
  textCodec: {
    parseEntry: (tokens) => ({ ok: true, value: { payload: tokens } }),
    formatEntry: (step) => step.payload.join(' '),
  },
};

function tokensOf(text: string): readonly (readonly string[])[] {
  return parseSequenceText(text, tokensKind).drafts.map((draft) => draft.payload);
}

function namesOf(text: string): readonly string[] {
  return parseSequenceText(text, toneKind).drafts.map((draft) => draft.payload.name);
}

function tone(
  name: string,
  length: string,
  flags: { tie?: boolean; rest?: boolean } = {},
): Step<Tone> {
  const parsedLength = parseDuration(length);
  if (parsedLength === null) {
    throw new Error(`Test setup: "${length}" is not a duration`);
  }
  return {
    id: `s-${name}`,
    payload: { name },
    duration: parsedLength,
    tie: flags.tie ?? false,
    rest: flags.rest ?? false,
  };
}

function sequenceOf(id: string, steps: readonly Step<Tone>[]): Sequence<Tone> {
  return { id, name: id, steps };
}

/** What a step looks like once it has been through text: everything but its id. */
function draftOf(step: Step<Tone>): StepDraft<Tone> {
  return { payload: step.payload, duration: step.duration, tie: step.tie, rest: step.rest };
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const arbitraryStep: fc.Arbitrary<Step<Tone>> = fc.record({
  id: fc.constant('unused'),
  payload: fc.record({ name: fc.stringMatching(/^[a-z]{1,6}$/) }),
  duration: anyDuration,
  tie: fc.boolean(),
  rest: fc.boolean(),
});

const arbitrarySteps: fc.Arbitrary<Step<Tone>[]> = fc.array(arbitraryStep, { maxLength: 12 });

/** Text built from the pieces that matter to the format, far likelier to hit its corners than random characters. */
const arbitraryMarkup: fc.Arbitrary<string> = fc
  .array(
    fc.constantFrom('{*', '*}', '{', '}', '*', ';', '|', ' ', '\n', '\t', 'do', '1/4', 'sus', 'x!'),
    { maxLength: 30 },
  )
  .map((pieces) => pieces.join(''));

const arbitraryText: fc.Arbitrary<string> = fc.oneof(arbitraryMarkup, fc.string());

// ---------------------------------------------------------------------------

describe('parseSequenceText', () => {
  it('reads the entries between semicolons in order', () => {
    const parsed = parseSequenceText('do 1/4; re 1/8 sus; mi 1/2 rest', toneKind);

    expect(parsed.drafts).toEqual([
      draftOf(tone('do', '1/4')),
      draftOf(tone('re', '1/8', { tie: true })),
      draftOf(tone('mi', '1/2', { rest: true })),
    ]);
    expect(parsed.comments).toEqual([]);
    expect(parsed.issues).toEqual([]);
  });

  it.each([
    ['empty text', ''],
    ['spaces only', '    '],
    ['line breaks and tabs only', ' \n\t\r\n '],
    ['separators only', ' ; ;; ; '],
  ])('finds nothing in %s', (_description, text) => {
    expect(parseSequenceText(text, toneKind)).toEqual({ drafts: [], comments: [], issues: [] });
  });

  it('hands the kind single tokens however irregular the whitespace is', () => {
    expect(tokensOf('  do\t1/4 \n sus  ;\r\nre     1/8')).toEqual([
      ['do', '1/4', 'sus'],
      ['re', '1/8'],
    ]);
  });

  it('skips empty entries and a trailing separator', () => {
    expect(namesOf('do 1/4;; ;re 1/4;')).toEqual(['do', 're']);
  });

  it('reads what the legacy chord sequencer exports', () => {
    const exported = '{*Scale: C major*} C maj 1/2 3; F maj 1/2 3 sus; G dom7 1/4 3';

    expect(tokensOf(exported)).toEqual([
      ['C', 'maj', '1/2', '3'],
      ['F', 'maj', '1/2', '3', 'sus'],
      ['G', 'dom7', '1/4', '3'],
    ]);
    expect(parseSequenceText(exported, tokensKind).comments).toEqual(['Scale: C major']);
  });

  it('reads the irregular spacing the legacy saxophone sequencer exports', () => {
    expect(tokensOf('A#4 1/4   ; C5 1/8  sus  ; B4 1/4   rest')).toEqual([
      ['A#4', '1/4'],
      ['C5', '1/8', 'sus'],
      ['B4', '1/4', 'rest'],
    ]);
  });

  describe('comments', () => {
    it('returns the trimmed contents of every comment in order', () => {
      const parsed = parseSequenceText(
        '{* first *} do 1/4; {*second*} re 1/4 {*  third*}',
        toneKind,
      );

      expect(parsed.comments).toEqual(['first', 'second', 'third']);
      expect(parsed.drafts.map((draft) => draft.payload.name)).toEqual(['do', 're']);
      expect(parsed.issues).toEqual([]);
    });

    it('ends a comment at the first closing marker, so entries between two comments survive', () => {
      expect(namesOf('{*one*} do 1/4 {*two*}')).toEqual(['do']);
    });

    it('does not count ";" or "|" inside a comment as separators', () => {
      const parsed = parseSequenceText('{* a; b | c *} do 1/4; re 1/4', toneKind);

      expect(parsed.comments).toEqual(['a; b | c']);
      expect(parsed.drafts).toHaveLength(2);
      expect(parsed.issues).toEqual([]);
    });

    it('removes a comment that stands between the tokens of an entry', () => {
      expect(tokensOf('do {*louder*} 1/4 sus')).toEqual([['do', '1/4', 'sus']]);
    });

    it('reads a comment that runs over several lines', () => {
      const parsed = parseSequenceText('{* line one\nline two *}\ndo 1/4', toneKind);

      expect(parsed.comments).toEqual(['line one\nline two']);
      expect(parsed.drafts).toHaveLength(1);
    });

    it('keeps an empty comment as an empty text', () => {
      expect(parseSequenceText('{**} do 1/4', toneKind).comments).toEqual(['']);
    });

    it('finds only comments in text that holds nothing else', () => {
      expect(parseSequenceText(' {*nothing here*} ', toneKind)).toEqual({
        drafts: [],
        comments: ['nothing here'],
        issues: [],
      });
    });

    it('reports a comment that is never closed as the entry it then is', () => {
      const parsed = parseSequenceText('do 1/4; {* forgotten', toneKind);

      expect(parsed.comments).toEqual([]);
      expect(parsed.drafts).toHaveLength(1);
      expect(parsed.issues).toEqual([
        { partIndex: 0, entryIndex: 1, text: '{* forgotten', message: 'Not a name: "{*"' },
      ]);
    });
  });

  describe('issues', () => {
    it('reports each rejected entry with its text and the message of the kind, and keeps the others', () => {
      const parsed = parseSequenceText('do 1/4; Re 1/4; mi; fa 1/8 loud; sol 1/2', toneKind);

      expect(parsed.drafts.map((draft) => draft.payload.name)).toEqual(['do', 'sol']);
      expect(parsed.issues).toEqual([
        { partIndex: 0, entryIndex: 1, text: 'Re 1/4', message: 'Not a name: "Re"' },
        { partIndex: 0, entryIndex: 2, text: 'mi', message: 'Not a duration: "undefined"' },
        { partIndex: 0, entryIndex: 3, text: 'fa 1/8 loud', message: 'Not a flag: "loud"' },
      ]);
    });

    it('counts entry indices over non-empty entries only', () => {
      const parsed = parseSequenceText(';; do 1/4; ; {*note*} ; BAD; re 1/4; ;WORSE', toneKind);

      expect(parsed.issues.map((issue) => [issue.entryIndex, issue.text])).toEqual([
        [1, 'BAD'],
        [3, 'WORSE'],
      ]);
    });

    it('shows the offending entry with its whitespace collapsed and comments removed', () => {
      const parsed = parseSequenceText('  do \t 1/4 {*why*}   loud  ', toneKind);

      expect(parsed.issues.map((issue) => issue.text)).toEqual(['do 1/4 loud']);
    });

    it('gives "|" no meaning: it is part of an entry and the kind decides', () => {
      const parsed = parseSequenceText('do 1/4 | re 1/4', toneKind);

      expect(parsed.drafts).toEqual([]);
      expect(parsed.issues).toEqual([
        { partIndex: 0, entryIndex: 0, text: 'do 1/4 | re 1/4', message: 'Not a flag: "|"' },
      ]);
    });
  });

  describe('comments, for any text', () => {
    /** The rule in one line: a comment runs from "{*" to the first "*}" after it. */
    const COMMENT_BY_THE_RULE = /\{\*.*?\*\}/gs;

    const arbitraryMarkerSoup = fc
      .array(fc.constantFrom('{*', '*}', '{', '}', '*', ';', '|', ' ', '\n', 'do', '1/4'), {
        maxLength: 40,
      })
      .map((pieces) => pieces.join(''));

    it('finds exactly the comments the rule describes, in order', () => {
      fc.assert(
        fc.property(fc.oneof(arbitraryMarkerSoup, arbitraryText), (text) => {
          const byTheRule = Array.from(text.matchAll(COMMENT_BY_THE_RULE), (match) =>
            match[0].slice(2, -2).trim(),
          );
          expect(parseSequenceText(text, tokensKind).comments).toEqual(byTheRule);
        }),
      );
    });

    it('hands the kind the text that is left when those comments are taken out', () => {
      fc.assert(
        fc.property(fc.oneof(arbitraryMarkerSoup, arbitraryText), (text) => {
          const withoutComments = text.replace(COMMENT_BY_THE_RULE, '');
          expect(tokensOf(text)).toEqual(tokensOf(withoutComments));
        }),
      );
    });

    it('cuts parts at the "|" outside those comments and nowhere else', () => {
      fc.assert(
        fc.property(fc.oneof(arbitraryMarkerSoup, arbitraryText), (text) => {
          const partCount = text.replace(COMMENT_BY_THE_RULE, '').split('|').length;
          expect(parsePartsText(text, tokensKind)).toHaveLength(partCount);
        }),
      );
    });

    it('reads a long run of openers that are never closed without slowing down', () => {
      const pasted = '{*'.repeat(100_000);
      const startedAt = performance.now();

      const parsed = parsePartsText(pasted, tokensKind);

      // A search that starts over at every opener needs seconds for this; one pass needs milliseconds.
      expect(performance.now() - startedAt).toBeLessThan(1_000);
      expect(parsed).toHaveLength(1);
      expect(parsed[0]?.comments).toEqual([]);
    });

    it('reads a long run of comments and separators without slowing down', () => {
      const pasted = '{*x*}|'.repeat(50_000);
      const startedAt = performance.now();

      const parsed = parsePartsText(pasted, tokensKind);

      expect(performance.now() - startedAt).toBeLessThan(1_000);
      expect(parsed).toHaveLength(50_001);
    });
  });

  it('never throws, and numbers the issues of any text within its entries', () => {
    fc.assert(
      fc.property(arbitraryText, (text) => {
        const parsed = parseSequenceText(text, toneKind);
        const entryCount = parsed.drafts.length + parsed.issues.length;
        const entryIndices = parsed.issues.map((issue) => issue.entryIndex);

        expect(new Set(entryIndices).size).toBe(entryIndices.length);
        for (const issue of parsed.issues) {
          expect(issue.partIndex).toBe(0);
          expect(issue.entryIndex).toBeGreaterThanOrEqual(0);
          expect(issue.entryIndex).toBeLessThan(entryCount);
        }
      }),
    );
  });

  it('hands the kind no empty token and no separator-bearing token, whatever the text', () => {
    fc.assert(
      fc.property(arbitraryText, (text) => {
        for (const tokens of tokensOf(text)) {
          expect(tokens.length).toBeGreaterThan(0);
          for (const token of tokens) {
            expect(token).toMatch(/^[^\s;]+$/);
          }
        }
      }),
    );
  });
});

describe('formatSequenceText', () => {
  it('joins the entries with "; "', () => {
    const steps = [
      tone('do', '1/2'),
      tone('re', '1/4', { tie: true }),
      tone('mi', '1/8', { rest: true }),
    ];

    expect(formatSequenceText(steps, toneKind)).toBe('do 1/2; re 1/4 sus; mi 1/8 rest');
  });

  it('writes an empty text for no steps', () => {
    expect(formatSequenceText([], toneKind)).toBe('');
  });

  it('writes the comment alone for no steps, and reads it back', () => {
    const text = formatSequenceText([], toneKind, { comment: 'Scale: C major' });

    expect(text).toBe('{*Scale: C major*} ');
    expect(parseSequenceText(text, toneKind)).toEqual({
      drafts: [],
      comments: ['Scale: C major'],
      issues: [],
    });
  });

  it('puts the comment first, the way the legacy apps do', () => {
    const text = formatSequenceText([tone('do', '1/2'), tone('re', '1/4')], toneKind, {
      comment: 'Scale: C major',
    });

    expect(text).toBe('{*Scale: C major*} do 1/2; re 1/4');
  });

  it.each([
    ['one closer', 'a*}b', '{*ab*} do 1/4'],
    ['several closers', '*}a*}b*}', '{*ab*} do 1/4'],
    ['closers that only appear once another is removed', 'a**}}b', '{*ab*} do 1/4'],
  ])('removes %s from the comment so it cannot end early', (_description, comment, expected) => {
    expect(formatSequenceText([tone('do', '1/4')], toneKind, { comment })).toBe(expected);
  });

  it.each([
    ['an empty comment', ''],
    ['a whitespace-only comment', '  \n '],
    ['a comment made of closers only', '**}}'],
  ])('leaves out %s', (_description, comment) => {
    expect(formatSequenceText([tone('do', '1/4')], toneKind, { comment })).toBe('do 1/4');
  });

  it('is read back as the same steps', () => {
    fc.assert(
      fc.property(arbitrarySteps, (steps) => {
        const parsed = parseSequenceText(formatSequenceText(steps, toneKind), toneKind);

        expect(parsed).toEqual({ drafts: steps.map(draftOf), comments: [], issues: [] });
      }),
    );
  });

  it('is read back as the same steps whatever the comment holds', () => {
    fc.assert(
      fc.property(arbitrarySteps, arbitraryText, (steps, comment) => {
        const parsed = parseSequenceText(
          formatSequenceText(steps, toneKind, { comment }),
          toneKind,
        );

        expect(parsed.drafts).toEqual(steps.map(draftOf));
        expect(parsed.issues).toEqual([]);
        expect(parsed.comments.length).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('is read back with the same comment when the comment holds no closer', () => {
    const arbitraryComment = arbitraryText.filter(
      (comment) => !comment.includes('*}') && comment.trim() !== '',
    );

    fc.assert(
      fc.property(arbitrarySteps, arbitraryComment, (steps, comment) => {
        const parsed = parseSequenceText(
          formatSequenceText(steps, toneKind, { comment }),
          toneKind,
        );

        expect(parsed.comments).toEqual([comment.trim()]);
      }),
    );
  });
});

describe('parsePartsText', () => {
  it('cuts the text into parts at "|"', () => {
    const parts = parsePartsText('do 1/4; re 1/4 | mi 1/2 | fa 1/8 sus', toneKind);

    expect(parts.map((part) => part.drafts.map((draft) => draft.payload.name))).toEqual([
      ['do', 're'],
      ['mi'],
      ['fa'],
    ]);
  });

  it.each([
    ['empty text', ''],
    ['whitespace-only text', ' \n '],
  ])('returns one empty part for %s', (_description, text) => {
    expect(parsePartsText(text, toneKind)).toEqual([{ drafts: [], comments: [], issues: [] }]);
  });

  it('keeps empty parts, so every part keeps its place', () => {
    const parts = parsePartsText('do 1/4 | | re 1/4 |', toneKind);

    expect(parts.map((part) => part.drafts.length)).toEqual([1, 0, 1, 0]);
  });

  it('does not cut at a "|" inside a comment', () => {
    const parts = parsePartsText('{* verse | chorus *} do 1/4 | re 1/4', toneKind);

    expect(parts).toHaveLength(2);
    expect(parts[0]?.comments).toEqual(['verse | chorus']);
  });

  it('gives every part the comments written in it', () => {
    const parts = parsePartsText('{*intro*} do 1/4 | re 1/4 | {*coda*} mi 1/4 {*end*}', toneKind);

    expect(parts.map((part) => part.comments)).toEqual([['intro'], [], ['coda', 'end']]);
  });

  it('numbers issues by part, and by entry within the part', () => {
    const parts = parsePartsText('do 1/4; BAD | re 1/4 | ; WORSE; mi 1/4; WORST', toneKind);

    expect(parts.map((part) => part.issues)).toEqual([
      [{ partIndex: 0, entryIndex: 1, text: 'BAD', message: 'Not a name: "BAD"' }],
      [],
      [
        { partIndex: 2, entryIndex: 0, text: 'WORSE', message: 'Not a name: "WORSE"' },
        { partIndex: 2, entryIndex: 2, text: 'WORST', message: 'Not a name: "WORST"' },
      ],
    ]);
  });

  it('reads the parts the legacy saxophone sequencer exports', () => {
    const exported = 'A#4 1/4   ; C5 1/8  sus | B4 1/4   rest';
    const parts = parsePartsText(exported, tokensKind);

    expect(parts.map((part) => part.drafts.map((draft) => draft.payload))).toEqual([
      [
        ['A#4', '1/4'],
        ['C5', '1/8', 'sus'],
      ],
      [['B4', '1/4', 'rest']],
    ]);
  });

  it('never throws, always returns a part, and files every issue under its own part', () => {
    fc.assert(
      fc.property(arbitraryText, (text) => {
        const parts = parsePartsText(text, toneKind);

        expect(parts.length).toBeGreaterThanOrEqual(1);
        for (const [partIndex, part] of parts.entries()) {
          for (const issue of part.issues) {
            expect(issue.partIndex).toBe(partIndex);
          }
        }
      }),
    );
  });

  it('agrees with parseSequenceText on text that holds a single part', () => {
    const arbitrarySinglePart = arbitraryText.filter((text) => !text.includes('|'));

    fc.assert(
      fc.property(arbitrarySinglePart, (text) => {
        expect(parsePartsText(text, toneKind)).toEqual([parseSequenceText(text, toneKind)]);
      }),
    );
  });
});

describe('formatPartsText', () => {
  it('joins the parts with " | "', () => {
    const sequences = [
      sequenceOf('q1', [tone('do', '1/4'), tone('re', '1/4', { tie: true })]),
      sequenceOf('q2', [tone('mi', '1/2', { rest: true })]),
    ];

    expect(formatPartsText(sequences, toneKind)).toBe('do 1/4; re 1/4 sus | mi 1/2 rest');
  });

  it('writes the comment once, before the first part', () => {
    const sequences = [
      sequenceOf('q1', [tone('do', '1/4')]),
      sequenceOf('q2', [tone('re', '1/4')]),
    ];

    expect(formatPartsText(sequences, toneKind, { comment: 'Scale: D minor' })).toBe(
      '{*Scale: D minor*} do 1/4 | re 1/4',
    );
  });

  it('writes an empty text for no sequences, which reads back as one empty part', () => {
    const text = formatPartsText([], toneKind);

    expect(text).toBe('');
    expect(parsePartsText(text, toneKind)).toHaveLength(1);
  });

  it('is read back as the same parts, empty ones included, whatever the comment holds', () => {
    const arbitrarySequences = fc
      .array(arbitrarySteps, { minLength: 1, maxLength: 5 })
      .map((parts) => parts.map((steps, index) => sequenceOf(`q${index}`, steps)));

    fc.assert(
      fc.property(arbitrarySequences, fc.option(arbitraryText), (sequences, comment) => {
        const options = comment === null ? {} : { comment };
        const parts = parsePartsText(formatPartsText(sequences, toneKind, options), toneKind);

        expect(parts.map((part) => part.drafts)).toEqual(
          sequences.map((sequence) => sequence.steps.map(draftOf)),
        );
        expect(parts.flatMap((part) => part.issues)).toEqual([]);
      }),
    );
  });
});
