/**
 * The theory layer against the legacy script.
 *
 * Part 1 holds the new code to the old where the old was right: the notes of
 * 22 of the 24 keys, the pentatonic scales, every tuning of the menus. Part 2
 * pins each place where the new code differs on purpose, with what the legacy
 * answers, so that the difference is a decision on record and not an accident.
 */

import { describe, expect, it } from 'vitest';
import { formatSpelledPitch, parsePitchClass } from '../../src/core/pitch/pitch.ts';
import { keyNamed } from '../../src/core/testing/names.ts';
import { diatonicChords } from '../../src/core/theory/diatonic.ts';
import {
  CIRCLE_OF_FIFTHS,
  formatKey,
  type Key,
  keyScale,
  keySignature,
} from '../../src/core/theory/keys.ts';
import {
  findScaleType,
  scaleOf,
  scalePitchClasses,
  scaleTypes,
} from '../../src/core/theory/scales.ts';
import { parseTuning, TUNING_PRESETS } from '../../src/core/theory/tunings.ts';
import { type LegacyApp, loadLegacy } from './load-legacy.ts';

const legacy: LegacyApp = loadLegacy();

const CIRCLE_KEYS: readonly Key[] = CIRCLE_OF_FIFTHS.flatMap(({ major, minor }) => [major, minor]);

/** The two keys the legacy writes with a repeated letter. */
const MISSPELT_BY_LEGACY = ['F# major', 'Eb minor'];

/** The keys the legacy circle of fifths marks with the class "flat-scale". */
const FLAT_ON_LEGACY_CIRCLE = [
  'Db major',
  'Ab major',
  'Eb major',
  'Bb major',
  'F major',
  'Bb minor',
  'F minor',
  'C minor',
  'G minor',
  'D minor',
];

function legacyScaleOf(key: Key, pentatonic = false): readonly string[] {
  const scale = pentatonic ? `${key.mode} pentatonic` : key.mode;
  const useFlats = FLAT_ON_LEGACY_CIRCLE.includes(formatKey(key));
  return legacy.theoryScale(formatSpelledPitch(key.tonic), scale, useFlats).notes;
}

function names(key: Key): readonly string[] {
  return keyScale(key).map(formatSpelledPitch);
}

function stringsOf(tuning: string): readonly number[] | null {
  const parsed = parseTuning(tuning);
  return parsed.ok ? parsed.value.strings : null;
}

// ===========================================================================
// Part 1: where the theory layer must agree with the legacy
// ===========================================================================

describe('scales against the legacy get_scale', () => {
  it('knows the four scales the legacy knows, under the same names', () => {
    const known = scaleTypes().map((type) => type.name);
    expect(known).toEqual(expect.arrayContaining(legacy.read('all_scales') as string[]));
  });

  it.each(CIRCLE_KEYS.map((key) => [formatKey(key), key] as const))(
    'sounds the same notes in %s',
    (_name, key) => {
      const legacyPitchClasses = legacyScaleOf(key).map(parsePitchClass);
      const newPitchClasses = keyScale(key).map((pitch) =>
        parsePitchClass(formatSpelledPitch(pitch)),
      );
      expect(newPitchClasses).toEqual(legacyPitchClasses);
    },
  );

  it.each(
    CIRCLE_KEYS.filter((key) => !MISSPELT_BY_LEGACY.includes(formatKey(key))).map(
      (key) => [formatKey(key), key] as const,
    ),
  )('writes %s with the same names', (_name, key) => {
    expect(names(key)).toEqual(legacyScaleOf(key));
  });

  it.each(CIRCLE_KEYS.map((key) => [formatKey(key), key] as const))(
    'sounds the same notes in the pentatonic scale of %s, and leaves out the same degrees',
    (_name, key) => {
      const typeName = `${key.mode} pentatonic`;
      const scale = scaleOf(key.tonic, typeName);
      const legacyScale = legacy.theoryScale(formatSpelledPitch(key.tonic), typeName, false);
      const present = new Set(findScaleType(typeName)?.degrees);
      const missing = [1, 2, 3, 4, 5, 6, 7].filter((degree) => !present.has(degree));

      expect(scale && scalePitchClasses(scale)).toEqual(legacyScale.notes.map(parsePitchClass));
      expect(missing).toEqual(legacyScale.missingDegrees);
    },
  );

  it('counts as many accidentals in the signature as the legacy scale shows altered notes', () => {
    for (const key of CIRCLE_KEYS.filter((each) => !MISSPELT_BY_LEGACY.includes(formatKey(each)))) {
      const altered = legacyScaleOf(key).filter((name) => name.length > 1);
      expect(Math.abs(keySignature(key).alteration)).toBe(altered.length);
    }
  });
});

describe('tunings against the legacy tables and fretboard', () => {
  const LEGACY_TABLES = [
    { table: 'guit_tunings_6_string', instrument: 'guitar', stringCount: 6 },
    { table: 'guit_tunings_7_string', instrument: 'guitar', stringCount: 7 },
    { table: 'guit_tunings_8_string', instrument: 'guitar', stringCount: 8 },
  ] as const;

  it.each(LEGACY_TABLES)('lists the tunings of $table in the same order', (group) => {
    const legacyTable = legacy.read(group.table) as Record<string, string>;
    const presets = TUNING_PRESETS.filter(
      (preset) =>
        preset.instrument === group.instrument && preset.stringCount === group.stringCount,
    );
    expect(presets.map((preset) => [preset.name, preset.text])).toEqual(
      Object.entries(legacyTable),
    );
  });

  it('lists the bass tunings in the same order, with the string count taken out of the name', () => {
    const legacyTable = legacy.read('bass_tunings') as Record<string, string>;
    const presets = TUNING_PRESETS.filter((preset) => preset.instrument === 'bass');
    expect(
      presets.map((preset) => [`${preset.stringCount} String: ${preset.name}`, preset.text]),
    ).toEqual(Object.entries(legacyTable));
  });

  it.each(TUNING_PRESETS.map((preset) => [preset.text] as const))(
    'tunes the strings of %s to the notes the legacy fretboard gives them',
    (text) => {
      expect(stringsOf(text)).toEqual(legacy.tuningNotes(text));
    },
  );
});

// ===========================================================================
// Part 2: the differences, each one on purpose
// ===========================================================================

describe('intended difference: every key uses each letter once', () => {
  it('writes E sharp in F sharp major, where the legacy repeats F', () => {
    expect(legacyScaleOf(keyNamed('F# major'))).toEqual(['F#', 'G#', 'A#', 'B', 'C#', 'D#', 'F']);
    expect(names(keyNamed('F# major'))).toEqual(['F#', 'G#', 'A#', 'B', 'C#', 'D#', 'E#']);
  });

  it('writes C flat in E flat minor, where the legacy repeats B', () => {
    expect(legacyScaleOf(keyNamed('Eb minor'))).toEqual(['Eb', 'F', 'Gb', 'Ab', 'Bb', 'B', 'Db']);
    expect(names(keyNamed('Eb minor'))).toEqual(['Eb', 'F', 'Gb', 'Ab', 'Bb', 'Cb', 'Db']);
  });
});

describe('intended difference: the chords of a flat key are written with flats', () => {
  it('roots the chords of B flat major on B flat and E flat, where the legacy chart shows A sharp and D sharp', () => {
    // The legacy chart asks get_scale for the key under its sharp name.
    const legacyRoots = legacy.theoryScale('A#', 'major', false).notes;
    const roots = diatonicChords(keyNamed('Bb major')).map((chord) =>
      formatSpelledPitch(chord.root),
    );

    expect(legacyRoots).toEqual(['A#', 'C', 'D', 'D#', 'F', 'G', 'A']);
    expect(roots).toEqual(['Bb', 'C', 'D', 'Eb', 'F', 'G', 'A']);
    expect(roots.map(parsePitchClass)).toEqual(legacyRoots.map(parsePitchClass));
  });
});

describe('intended difference: an unknown root is turned down', () => {
  it('has no key on a letter that is not a note, where the legacy returns a scale with a hole', () => {
    expect(legacy.theoryScale('X', 'major', false).notes.at(0)).toBeNull();
    expect(() => keyNamed('X major')).toThrow();
  });
});

describe('intended difference: custom tunings are read as written', () => {
  it('reads small letters, where the legacy takes the note b for a flat', () => {
    expect(legacy.tuningNotes('e2a2d3g3b3e4')).toEqual([40, 45, 50, 55, 35, 64]);
    expect(stringsOf('e2a2d3g3b3e4')).toEqual([40, 45, 50, 55, 59, 64]);
  });

  it('reads C flat and F flat, where the legacy lands an octave or a fifth off', () => {
    expect(legacy.tuningNotes('Cb2Fb2')).toEqual([23, 35]);
    expect(stringsOf('Cb2Fb2')).toEqual([35, 40]);
  });

  it('reads a negative octave, where the legacy throws half-way through drawing', () => {
    expect(() => legacy.tuningNotes('B-1E0A0D1G1')).toThrow();
    expect(stringsOf('B-1E0A0D1G1')).toEqual([11, 16, 21, 26, 31]);
  });

  it('turns an octave no instrument has down, where the legacy reads its first digit', () => {
    expect(legacy.tuningNotes('E10')).toEqual([28]);
    expect(stringsOf('E10')).toBeNull();
  });

  it('turns text without octaves down, where the legacy draws a board without strings', () => {
    expect(legacy.tuningNotes('EADGBE')).toEqual([]);
    expect(stringsOf('EADGBE')).toBeNull();
  });
});
