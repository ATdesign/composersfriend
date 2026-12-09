import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AccidentalStyle, MidiNote } from '../pitch/types.ts';
import { formatTuning, parseTuning, TUNING_PRESETS, type Tuning } from './tunings.ts';

/** The strings a text is read as; fails the test when the text is turned down. */
function stringsOf(text: string): readonly MidiNote[] {
  const tuning = parseTuning(text);
  if (!tuning.ok) {
    throw new Error(`"${text}" was turned down: ${tuning.message}`);
  }
  return tuning.value.strings;
}

function refusalOf(text: string): string | null {
  const tuning = parseTuning(text);
  return tuning.ok ? null : tuning.message;
}

const STANDARD_GUITAR = [40, 45, 50, 55, 59, 64];
const HALF_STEP_DOWN = [39, 44, 49, 54, 58, 63];

const anyStyle = fc.constantFrom<AccidentalStyle>('sharps', 'flats');
const anyTuning: fc.Arbitrary<Tuning> = fc
  .array(fc.integer({ min: 0, max: 127 }), { minLength: 1, maxLength: 12 })
  .map((strings) => ({ strings }));

describe('parseTuning', () => {
  it('reads note names with octaves, lowest string first', () => {
    expect(stringsOf('E2A2D3G3B3E4')).toEqual(STANDARD_GUITAR);
    expect(stringsOf('E1A1D2G2')).toEqual([28, 33, 38, 43]);
  });

  it('reads flats and sharps', () => {
    expect(stringsOf('Eb2Ab2Db3Gb3Bb3Eb4')).toEqual(HALF_STEP_DOWN);
    expect(stringsOf('D#2G#2C#3F#3A#3D#4')).toEqual(HALF_STEP_DOWN);
    expect(stringsOf('F#1B1E2A2D3G3B3E4')).toEqual([30, 35, 40, 45, 50, 55, 59, 64]);
  });

  it('ignores blanks and commas between the notes', () => {
    expect(stringsOf('E2 A2 D3 G3 B3 E4')).toEqual(STANDARD_GUITAR);
    expect(stringsOf(' E2,A2, D3 ,G3\tB3\nE4 ')).toEqual(STANDARD_GUITAR);
  });

  describe('where the old parser broke the fretboard', () => {
    it('reads names typed in small letters', () => {
      expect(stringsOf('e2 a2 d3 g3 b3 e4')).toEqual(STANDARD_GUITAR);
      expect(stringsOf('e2a2d3g3b3e4')).toEqual(STANDARD_GUITAR);
    });

    it('keeps the note B apart from the flat sign in small letters', () => {
      expect(stringsOf('b3')).toEqual([59]);
      expect(stringsOf('bb3')).toEqual([58]);
      expect(stringsOf('eb2ab2db3gb3bb3eb4')).toEqual(HALF_STEP_DOWN);
    });

    it('reads C flat and F flat, E sharp and B sharp as the notes they are', () => {
      expect(stringsOf('Cb2')).toEqual([35]);
      expect(stringsOf('Fb2')).toEqual([40]);
      expect(stringsOf('E#2')).toEqual([41]);
      expect(stringsOf('B#2')).toEqual([48]);
    });

    it('reads negative octaves', () => {
      expect(stringsOf('B-1E0A0D1G1')).toEqual([11, 16, 21, 26, 31]);
      expect(stringsOf('C-1')).toEqual([0]);
    });

    it('turns text without octaves down instead of drawing an empty board', () => {
      expect(refusalOf('EADGBE')).toBe(
        '"EADGBE" does not start with a note and its octave, such as E2 or Bb3',
      );
      expect(refusalOf('E A D G B E')).not.toBeNull();
    });

    it('reads an octave of two digits in full, and says when no instrument has such a note', () => {
      // The old parser read "E10" as E1.
      expect(refusalOf('E10')).toBe('"E10" is not a note an instrument can play');
      expect(stringsOf('G9')).toEqual([127]);
    });
  });

  it('reads a capital B after a letter as a flat, as a keyboard with caps lock writes it', () => {
    expect(stringsOf('EB2AB2DB3GB3BB3EB4')).toEqual(HALF_STEP_DOWN);
    expect(stringsOf('B2B3')).toEqual([47, 59]);
  });

  it('reads the German H as B, and the flat and sharp signs', () => {
    expect(stringsOf('H2')).toEqual([47]);
    expect(stringsOf('E♭2 F♯2')).toEqual([39, 42]);
  });

  it('keeps the order of the strings as written, also when it is not from low to high', () => {
    // A ukulele: the fourth string is tuned above the third.
    expect(stringsOf('G4C4E4A4')).toEqual([67, 60, 64, 69]);
  });

  it('reads a single string', () => {
    expect(stringsOf('A4')).toEqual([69]);
  });

  it.each(['', '   ', ', ,'])('turns down %j: a tuning needs a string', (text) => {
    expect(refusalOf(text)).toBe('A tuning needs at least one string');
  });

  it('names the place where the text stops being a tuning', () => {
    expect(refusalOf('E2 A2 X3')).toBe(
      '"X3" does not start with a note and its octave, such as E2 or Bb3',
    );
    expect(refusalOf('E2A')).toBe(
      '"A" does not start with a note and its octave, such as E2 or Bb3',
    );
    expect(refusalOf('2E')).not.toBeNull();
    expect(refusalOf('E2-A2')).not.toBeNull();
  });

  it('turns the whole tuning down when one note is out of range: never half a tuning', () => {
    expect(refusalOf('E2 A2 C-2')).toBe('"C-2" is not a note an instrument can play');
    expect(refusalOf('Cb-1 E2')).toBe('"Cb-1" is not a note an instrument can play');
  });
});

describe('formatTuning', () => {
  it('writes the strings as parseTuning reads them, with sharps unless flats are asked for', () => {
    expect(formatTuning({ strings: STANDARD_GUITAR })).toBe('E2A2D3G3B3E4');
    expect(formatTuning({ strings: HALF_STEP_DOWN })).toBe('D#2G#2C#3F#3A#3D#4');
    expect(formatTuning({ strings: HALF_STEP_DOWN }, 'flats')).toBe('Eb2Ab2Db3Gb3Bb3Eb4');
    expect(formatTuning({ strings: [11, 16] })).toBe('B-1E0');
  });

  it('is read back as the same tuning', () => {
    fc.assert(
      fc.property(anyTuning, anyStyle, (tuning, style) => {
        expect(parseTuning(formatTuning(tuning, style))).toEqual({ ok: true, value: tuning });
      }),
    );
  });
});

describe('TUNING_PRESETS', () => {
  it('lists the tunings of the legacy menus, in their order', () => {
    const menu = (instrument: string, stringCount: number): string[] =>
      TUNING_PRESETS.filter(
        (preset) => preset.instrument === instrument && preset.stringCount === stringCount,
      ).map((preset) => preset.name);

    expect(menu('guitar', 6)).toEqual([
      'Standard',
      'Tune down 1/2 step',
      'Tune down 1 step',
      'Tune down 2 steps',
      'Drop D',
      'Drop D tune down 1/2 step',
    ]);
    expect(menu('guitar', 7)).toHaveLength(6);
    expect(menu('guitar', 8)).toHaveLength(4);
    expect(menu('bass', 4)).toEqual(['Standard']);
    expect(menu('bass', 5)).toEqual(['Standard (low B)', 'Standard (high C)']);
  });

  it('holds only tunings that can be read, with as many strings as they say', () => {
    for (const preset of TUNING_PRESETS) {
      expect(stringsOf(preset.text)).toHaveLength(preset.stringCount);
    }
  });

  it('tunes every preset from the lowest string to the highest', () => {
    for (const preset of TUNING_PRESETS) {
      const strings = stringsOf(preset.text);
      expect(strings).toEqual([...strings].sort((a, b) => a - b));
    }
  });

  it('has no two presets of one name on the same instrument and string count', () => {
    const labels = TUNING_PRESETS.map(
      (preset) => `${preset.instrument} ${preset.stringCount} ${preset.name}`,
    );
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('cannot be changed by a caller', () => {
    expect(Object.isFrozen(TUNING_PRESETS)).toBe(true);
    expect(TUNING_PRESETS.every((preset) => Object.isFrozen(preset))).toBe(true);
  });
});
