import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CHORD_QUALITY_IDS, type ChordQualityId } from '../../pitch/chords.ts';
import { anyDuration } from '../../testing/arbitraries.ts';
import { CHORD_DURATION_LADDER, duration } from '../../time/duration.ts';
import type { Result, Step, StepDraft } from '../types.ts';
import {
  CHORD_DEFAULT_OCTAVE,
  CHORD_OCTAVE_MAX,
  CHORD_OCTAVE_MIN,
  type ChordPayload,
  chordKind,
  chordSequencerConfig,
} from './chord.ts';

const C_MAJOR: ChordPayload = { root: 0, quality: 'maj', octave: 3 };

function chordStep(
  payload: ChordPayload,
  overrides: Partial<Step<ChordPayload>> = {},
): Step<ChordPayload> {
  return { id: 's1', duration: duration(1, 2), tie: false, rest: false, payload, ...overrides };
}

function parse(entry: string): Result<StepDraft<ChordPayload>> {
  return chordKind.textCodec.parseEntry(entry.split(' '));
}

function expectRefusalNaming(entry: string, token: string): void {
  expect(parse(entry)).toEqual({ ok: false, message: expect.stringContaining(`"${token}"`) });
}

const anyChordStep: fc.Arbitrary<Step<ChordPayload>> = fc.record({
  id: fc.constant('s1'),
  duration: anyDuration,
  tie: fc.boolean(),
  rest: fc.boolean(),
  payload: fc.record({
    root: fc.integer({ min: 0, max: 11 }),
    quality: fc.constantFrom<ChordQualityId>(...CHORD_QUALITY_IDS),
    octave: fc.integer({ min: CHORD_OCTAVE_MIN, max: CHORD_OCTAVE_MAX }),
  }),
});

describe('chordKind', () => {
  it('is called "chord"', () => {
    expect(chordKind.id).toBe('chord');
  });

  it('sounds the notes of the chord in its octave, lowest first', () => {
    expect(chordKind.pitches(C_MAJOR)).toEqual([48, 52, 55]);
    expect(chordKind.pitches({ root: 10, quality: 'min7', octave: 2 })).toEqual([46, 49, 53, 56]);
  });

  it('treats two chords as the same only when root, quality and octave all agree', () => {
    expect(chordKind.equals(C_MAJOR, { ...C_MAJOR })).toBe(true);
    expect(chordKind.equals(C_MAJOR, { ...C_MAJOR, root: 2 })).toBe(false);
    expect(chordKind.equals(C_MAJOR, { ...C_MAJOR, quality: 'min' })).toBe(false);
    expect(chordKind.equals(C_MAJOR, { ...C_MAJOR, octave: 4 })).toBe(false);
  });

  it('labels a chord with its root in sharps and its quality', () => {
    expect(chordKind.label({ root: 1, quality: 'min7', octave: 3 })).toBe('C# min7');
    expect(chordKind.label(C_MAJOR)).toBe('C maj');
  });

  it('uses C major in octave 3 as the payload of a rest that has none', () => {
    expect(chordKind.defaultPayload).toEqual({ root: 0, quality: 'maj', octave: 3 });
  });

  it('calls a chord valid when its root is a pitch class, its quality is known and its octave is within the limits', () => {
    const isValid = chordKind.isValid ?? (() => false);
    expect(isValid(C_MAJOR)).toBe(true);
    expect(isValid({ root: 11, quality: 'dom13', octave: CHORD_OCTAVE_MIN })).toBe(true);
    expect(isValid({ root: 0, quality: 'maj', octave: CHORD_OCTAVE_MAX })).toBe(true);
  });

  it.each([
    ['an octave above the limit', { ...C_MAJOR, octave: CHORD_OCTAVE_MAX + 1 }],
    ['an octave below the limit', { ...C_MAJOR, octave: CHORD_OCTAVE_MIN - 1 }],
    ['an octave that is not a whole number', { ...C_MAJOR, octave: 2.5 }],
    ['a root that is no pitch class', { ...C_MAJOR, root: 12 }],
    ['a root that is not a whole number', { ...C_MAJOR, root: 0.5 }],
  ])('does not call a chord valid with %s', (_name, payload) => {
    expect(chordKind.isValid?.(payload)).toBe(false);
  });

  it('does not call a chord valid whose quality is not in the table', () => {
    const unknownQuality: string = 'major';
    // A cast stands in for untyped data, such as a document read from storage.
    const payload = { ...C_MAJOR, quality: unknownQuality } as ChordPayload;
    expect(chordKind.isValid?.(payload)).toBe(false);
  });

  it('calls valid exactly the chords its text format can write and read back', () => {
    fc.assert(
      fc.property(anyChordStep, (step) => {
        expect(chordKind.isValid?.(step.payload)).toBe(true);
      }),
    );
  });

  it('cannot build a chord from a single played pitch', () => {
    expect(chordKind.fromPitch).toBeUndefined();
  });
});

describe('the chord octave limits', () => {
  it('are the octaves 1 to 5 of the legacy app, starting at 3', () => {
    expect(CHORD_OCTAVE_MIN).toBe(1);
    expect(CHORD_OCTAVE_MAX).toBe(5);
    expect(CHORD_DEFAULT_OCTAVE).toBe(3);
  });
});

describe('chordSequencerConfig', () => {
  it('offers the chord lengths, starts new chords at a half note and does not remember lengths', () => {
    expect(chordSequencerConfig()).toEqual({
      kind: chordKind,
      ladder: CHORD_DURATION_LADDER,
      defaultDuration: { num: 1, den: 2 },
      stickyDuration: false,
    });
  });
});

describe('parsing a chord entry', () => {
  it('reads root, quality, length and octave', () => {
    expect(parse('C maj 1/2 3')).toEqual({
      ok: true,
      value: { payload: C_MAJOR, duration: { num: 1, den: 2 }, tie: false, rest: false },
    });
  });

  it('reads "sus" as a tie', () => {
    expect(parse('F maj 1/2 3 sus')).toEqual({
      ok: true,
      value: {
        payload: { root: 5, quality: 'maj', octave: 3 },
        duration: { num: 1, den: 2 },
        tie: true,
        rest: false,
      },
    });
  });

  it('reads "rest" as a rest', () => {
    expect(parse('C maj 1/4 3 rest')).toMatchObject({ value: { tie: false, rest: true } });
  });

  it('reads both flags in either order and in any case', () => {
    expect(parse('C maj 1/4 3 sus rest')).toMatchObject({ value: { tie: true, rest: true } });
    expect(parse('C maj 1/4 3 REST Sus')).toMatchObject({ value: { tie: true, rest: true } });
  });

  it('reads root and quality in any case', () => {
    expect(parse('c MAJ 1/4 2')).toMatchObject({
      value: { payload: { root: 0, quality: 'maj', octave: 2 } },
    });
  });

  it('reads roots written with flats or as H', () => {
    expect(parse('Bb min7 1/4 3')).toMatchObject({ value: { payload: { root: 10 } } });
    expect(parse('H dim 1/4 3')).toMatchObject({ value: { payload: { root: 11 } } });
  });

  it('reads any duration as the length, on the ladder or not', () => {
    expect(parse('C maj 3/7 3')).toMatchObject({ value: { duration: { num: 3, den: 7 } } });
    expect(parse('C maj 2 3')).toMatchObject({ value: { duration: { num: 2, den: 1 } } });
  });

  it('refuses a length that is finer than a tick or longer than the longest duration, and names it', () => {
    expectRefusalNaming('C maj 1/11 3', '1/11');
    expectRefusalNaming('C maj 1/100000007 3', '1/100000007');
    expectRefusalNaming('C maj 9007199254740991 3', '9007199254740991');
  });

  it('reads every octave from 1 to 5', () => {
    for (const octave of [1, 2, 3, 4, 5]) {
      expect(parse(`C maj 1/4 ${octave}`)).toMatchObject({ value: { payload: { octave } } });
    }
  });

  it('refuses an unknown root and names it', () => {
    expectRefusalNaming('X maj 1/2 3', 'X');
    expectRefusalNaming('C4 maj 1/2 3', 'C4');
  });

  it('refuses an unknown quality and names it', () => {
    expectRefusalNaming('C major 1/2 3', 'major');
  });

  it('refuses a length that is not a positive fraction and names it', () => {
    expectRefusalNaming('C maj 0/4 3', '0/4');
    expectRefusalNaming('C maj 1/0 3', '1/0');
    expectRefusalNaming('C maj half 3', 'half');
    expectRefusalNaming('C maj -1/4 3', '-1/4');
  });

  it('refuses an octave outside 1 to 5 or not a whole number, and names it', () => {
    expectRefusalNaming('C maj 1/2 0', '0');
    expectRefusalNaming('C maj 1/2 6', '6');
    expectRefusalNaming('C maj 1/2 3.5', '3.5');
    expectRefusalNaming('C maj 1/2 -3', '-3');
    expectRefusalNaming('C maj 1/2 three', 'three');
  });

  it('refuses a word after the octave that is not a flag, and names it', () => {
    expectRefusalNaming('C maj 1/2 3 loud', 'loud');
    expectRefusalNaming('C maj 1/2 3 sus loud', 'loud');
  });

  it('refuses a flag given twice, and so every entry of more than six words', () => {
    expectRefusalNaming('C maj 1/2 3 sus sus', 'sus');
    expectRefusalNaming('C maj 1/2 3 sus rest rest', 'rest');
  });

  it('refuses an entry of fewer than four words and quotes it', () => {
    expectRefusalNaming('C maj 1/2', 'C maj 1/2');
    expectRefusalNaming('C', 'C');
    expect(chordKind.textCodec.parseEntry([]).ok).toBe(false);
  });

  it('reads the chord lists the legacy app exports', () => {
    const exported = 'C maj 1/2 3; F maj 1/2 3 sus; G dom7 1/4 3';
    const results = exported.split('; ').map(parse);
    expect(results.map((result) => result.ok)).toEqual([true, true, true]);
    expect(results[2]).toMatchObject({
      value: { payload: { root: 7, quality: 'dom7', octave: 3 }, duration: { num: 1, den: 4 } },
    });
  });
});

describe('formatting a chord entry', () => {
  it('writes root in sharps, quality, length and octave with single spaces', () => {
    expect(chordKind.textCodec.formatEntry(chordStep(C_MAJOR))).toBe('C maj 1/2 3');
  });

  it('writes "sus" for a tied step', () => {
    const step = chordStep(
      { root: 10, quality: 'min7', octave: 3 },
      { duration: duration(1, 4), tie: true },
    );
    expect(chordKind.textCodec.formatEntry(step)).toBe('A# min7 1/4 3 sus');
  });

  it('writes "rest" for a rest, after "sus"', () => {
    expect(chordKind.textCodec.formatEntry(chordStep(C_MAJOR, { rest: true }))).toBe(
      'C maj 1/2 3 rest',
    );
    expect(chordKind.textCodec.formatEntry(chordStep(C_MAJOR, { tie: true, rest: true }))).toBe(
      'C maj 1/2 3 sus rest',
    );
  });

  it('writes a whole note as "1"', () => {
    expect(chordKind.textCodec.formatEntry(chordStep(C_MAJOR, { duration: duration(1) }))).toBe(
      'C maj 1 3',
    );
  });

  it('writes entries that parse back to the same step', () => {
    fc.assert(
      fc.property(anyChordStep, (step) => {
        const { payload, duration: length, tie, rest } = step;
        expect(parse(chordKind.textCodec.formatEntry(step))).toEqual({
          ok: true,
          value: { payload, duration: length, tie, rest },
        });
      }),
    );
  });
});
