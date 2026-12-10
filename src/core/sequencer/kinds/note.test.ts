import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { anyDuration } from '../../testing/arbitraries.ts';
import { duration, NOTE_DURATION_LADDER } from '../../time/duration.ts';
import type { Result, Step, StepDraft } from '../types.ts';
import { createNoteKind, type NotePayload, noteKind, noteSequencerConfig } from './note.ts';

function noteStep(pitch: number, overrides: Partial<Step<NotePayload>> = {}): Step<NotePayload> {
  return {
    id: 's1',
    duration: duration(1, 4),
    tie: false,
    rest: false,
    payload: { pitch },
    ...overrides,
  };
}

function parse(entry: string): Result<StepDraft<NotePayload>> {
  return noteKind.textCodec.parseEntry(entry.split(/\s+/).filter(Boolean));
}

function expectRefusalNaming(entry: string, token: string): void {
  expect(parse(entry)).toEqual({ ok: false, message: expect.stringContaining(`"${token}"`) });
}

const anyNoteStep: fc.Arbitrary<Step<NotePayload>> = fc.record({
  id: fc.constant('s1'),
  duration: anyDuration,
  tie: fc.boolean(),
  rest: fc.boolean(),
  payload: fc.record({ pitch: fc.integer({ min: 0, max: 127 }) }),
});

describe('noteKind', () => {
  it('is called "note"', () => {
    expect(noteKind.id).toBe('note');
  });

  it('sounds its one pitch', () => {
    expect(noteKind.pitches({ pitch: 60 })).toEqual([60]);
  });

  it('treats two notes as the same when their pitches agree', () => {
    expect(noteKind.equals({ pitch: 60 }, { pitch: 60 })).toBe(true);
    expect(noteKind.equals({ pitch: 60 }, { pitch: 72 })).toBe(false);
  });

  it('labels a note with its name in sharps', () => {
    expect(noteKind.label({ pitch: 70 })).toBe('A#4');
    expect(noteKind.label({ pitch: 60 })).toBe('C4');
  });

  it('uses B4, the placeholder the legacy app shows, as the payload of a rest that has none', () => {
    expect(noteKind.defaultPayload).toEqual({ pitch: 71 });
    expect(noteKind.label(noteKind.defaultPayload)).toBe('B4');
  });

  it('builds a note from any played MIDI pitch', () => {
    expect(noteKind.fromPitch?.(0)).toEqual({ pitch: 0 });
    expect(noteKind.fromPitch?.(64)).toEqual({ pitch: 64 });
    expect(noteKind.fromPitch?.(127)).toEqual({ pitch: 127 });
  });

  it('builds nothing from a number that is not a MIDI note', () => {
    expect(noteKind.fromPitch?.(128)).toBeNull();
    expect(noteKind.fromPitch?.(-1)).toBeNull();
    expect(noteKind.fromPitch?.(60.5)).toBeNull();
  });
});

describe('createNoteKind', () => {
  /** The written range of an alto saxophone: Bb3 to F#6. */
  const altoKind = createNoteKind({ lowest: 58, highest: 90, restPitch: 71 });

  function parseAlto(entry: string): Result<StepDraft<NotePayload>> {
    return altoKind.textCodec.parseEntry(entry.split(' '));
  }

  it('is the note kind over the whole MIDI range when nothing is asked for', () => {
    const kind = createNoteKind();
    expect(kind.id).toBe('note');
    expect(kind.defaultPayload).toEqual(noteKind.defaultPayload);
    expect(kind.fromPitch?.(0)).toEqual({ pitch: 0 });
    expect(kind.fromPitch?.(127)).toEqual({ pitch: 127 });
  });

  it('builds notes from the pitches of its range only', () => {
    expect(altoKind.fromPitch?.(58)).toEqual({ pitch: 58 });
    expect(altoKind.fromPitch?.(90)).toEqual({ pitch: 90 });
    expect(altoKind.fromPitch?.(57)).toBeNull();
    expect(altoKind.fromPitch?.(91)).toBeNull();
  });

  it('calls a note valid only within its range', () => {
    expect(altoKind.isValid?.({ pitch: 58 })).toBe(true);
    expect(altoKind.isValid?.({ pitch: 57 })).toBe(false);
    expect(altoKind.isValid?.({ pitch: 91 })).toBe(false);
    expect(altoKind.isValid?.({ pitch: 60.5 })).toBe(false);
  });

  it('reads the notes of its range and refuses the others, naming the note and the range', () => {
    expect(parseAlto('A#3 1/4')).toMatchObject({ ok: true, value: { payload: { pitch: 58 } } });
    expect(parseAlto('A3 1/4')).toEqual({
      ok: false,
      message: '"A3" is outside the range A#3 to F#6',
    });
    expect(parseAlto('G6 1/4')).toMatchObject({ ok: false });
  });

  it('keeps the rest pitch it is given for rests made without one', () => {
    expect(createNoteKind({ restPitch: 60 }).defaultPayload).toEqual({ pitch: 60 });
  });

  it.each([
    ['a lowest note that is no MIDI note', { lowest: -1 }],
    ['a highest note that is no MIDI note', { highest: 128 }],
    ['a range that is upside down', { lowest: 70, highest: 60, restPitch: 65 }],
    ['a rest pitch outside the range', { lowest: 58, highest: 90, restPitch: 40 }],
    ['the default rest pitch outside the range', { lowest: 0, highest: 59 }],
  ])('throws a RangeError for %s', (_name, options) => {
    expect(() => createNoteKind(options)).toThrow(RangeError);
  });
});

describe('noteSequencerConfig', () => {
  it('offers the note lengths, starts at a quarter note and remembers the last length', () => {
    expect(noteSequencerConfig()).toEqual({
      kind: noteKind,
      ladder: NOTE_DURATION_LADDER,
      defaultDuration: { num: 1, den: 4 },
      stickyDuration: true,
    });
  });

  it('takes the kind of an instrument in place of the general one', () => {
    const altoKind = createNoteKind({ lowest: 58, highest: 90 });
    expect(noteSequencerConfig(altoKind)).toEqual({ ...noteSequencerConfig(), kind: altoKind });
  });
});

describe('parsing a note entry', () => {
  it('reads a note name and a length', () => {
    expect(parse('A#4 1/4')).toEqual({
      ok: true,
      value: { payload: { pitch: 70 }, duration: { num: 1, den: 4 }, tie: false, rest: false },
    });
  });

  it('reads "sus" as a tie and "rest" as a rest', () => {
    expect(parse('C5 1/8 sus')).toMatchObject({ value: { tie: true, rest: false } });
    expect(parse('B4 1/4 rest')).toMatchObject({ value: { tie: false, rest: true } });
  });

  it('reads both flags in either order and in any case', () => {
    expect(parse('B4 1/4 sus rest')).toMatchObject({ value: { tie: true, rest: true } });
    expect(parse('B4 1/4 Rest SUS')).toMatchObject({ value: { tie: true, rest: true } });
  });

  it('reads flats, lower-case letters and negative octaves', () => {
    expect(parse('Bb3 1/4')).toMatchObject({ value: { payload: { pitch: 58 } } });
    expect(parse('c4 1/4')).toMatchObject({ value: { payload: { pitch: 60 } } });
    expect(parse('C-1 1/4')).toMatchObject({ value: { payload: { pitch: 0 } } });
  });

  it('reads any duration as the length, on the ladder or not', () => {
    expect(parse('C4 5/16')).toMatchObject({ value: { duration: { num: 5, den: 16 } } });
  });

  it('refuses a length that is finer than a tick or longer than the longest duration, and names it', () => {
    expectRefusalNaming('C4 1/11', '1/11');
    expectRefusalNaming('C4 1/100000000', '1/100000000');
    expectRefusalNaming('C4 257', '257');
  });

  it('refuses a name that is not a note within the MIDI range, and names it', () => {
    expectRefusalNaming('X4 1/4', 'X4');
    expectRefusalNaming('C 1/4', 'C');
    expectRefusalNaming('G#9 1/4', 'G#9');
  });

  it('refuses a length that is not a positive fraction and names it', () => {
    expectRefusalNaming('C4 0', '0');
    expectRefusalNaming('C4 1/0', '1/0');
    expectRefusalNaming('C4 quarter', 'quarter');
  });

  it('refuses a word after the length that is not a flag, and names it', () => {
    expectRefusalNaming('C4 1/4 3', '3');
    expectRefusalNaming('C4 1/4 sus loud', 'loud');
  });

  it('refuses a flag given twice, and so every entry of more than four words', () => {
    expectRefusalNaming('C4 1/4 sus sus', 'sus');
    expectRefusalNaming('C4 1/4 rest sus rest', 'rest');
  });

  it('refuses an entry of fewer than two words and quotes it', () => {
    expectRefusalNaming('C4', 'C4');
    expect(noteKind.textCodec.parseEntry([]).ok).toBe(false);
  });

  it('reads the irregularly spaced entries the saxophone app exports', () => {
    const exported = 'A#4 1/4   ; C5 1/8  sus  ; B4 1/4   rest';
    const drafts = exported.split(';').map(parse);
    expect(drafts).toEqual([
      {
        ok: true,
        value: { payload: { pitch: 70 }, duration: { num: 1, den: 4 }, tie: false, rest: false },
      },
      {
        ok: true,
        value: { payload: { pitch: 72 }, duration: { num: 1, den: 8 }, tie: true, rest: false },
      },
      {
        ok: true,
        value: { payload: { pitch: 71 }, duration: { num: 1, den: 4 }, tie: false, rest: true },
      },
    ]);
  });
});

describe('formatting a note entry', () => {
  it('writes the note name in sharps and the length with a single space', () => {
    expect(noteKind.textCodec.formatEntry(noteStep(60))).toBe('C4 1/4');
  });

  it('writes "sus" for a tied step and "rest" for a rest, in that order', () => {
    expect(noteKind.textCodec.formatEntry(noteStep(70, { tie: true }))).toBe('A#4 1/4 sus');
    expect(noteKind.textCodec.formatEntry(noteStep(71, { rest: true }))).toBe('B4 1/4 rest');
    expect(noteKind.textCodec.formatEntry(noteStep(70, { tie: true, rest: true }))).toBe(
      'A#4 1/4 sus rest',
    );
  });

  it('writes entries that parse back to the same step', () => {
    fc.assert(
      fc.property(anyNoteStep, (step) => {
        const { payload, duration: length, tie, rest } = step;
        expect(parse(noteKind.textCodec.formatEntry(step))).toEqual({
          ok: true,
          value: { payload, duration: length, tie, rest },
        });
      }),
    );
  });
});
