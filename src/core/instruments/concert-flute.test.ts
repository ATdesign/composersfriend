import { describe, expect, it } from 'vitest';
import { formatNoteName, parseNoteName } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';
import { CONCERT_FLUTE } from './concert-flute.ts';
import {
  type Fingering,
  fingeringOf,
  fingeringRange,
  soundingPitch,
  writtenPitch,
} from './fingering.ts';

/** The MIDI note of a name such as "C#5"; a name that is none is a mistake in the test. */
function pitchNamed(name: string): MidiNote {
  const pitch = parseNoteName(name);
  if (pitch === null) {
    throw new Error(`"${name}" is not a note`);
  }
  return pitch;
}

/**
 * The standard chart of the flute, written the way flautists write a
 * fingering: the left hand, a bar, the right hand. "T" is the thumb, the
 * digits are the fingers, "G#" the lever of the left little finger; on the
 * right "Eb", "C#" and "C" are the keys of the little finger and "tr1" and
 * "tr2" the two trill keys. A dash holds the place of a finger that is up.
 *
 * It is written out a second time here on purpose, apart from the table in
 * the chart and in another notation, so that a slip in either shows.
 */
const STANDARD: Readonly<Record<string, string>> = {
  C4: 'T 123 | 123 C# C',
  'C#4': 'T 123 | 123 C#',
  D4: 'T 123 | 123',
  'D#4': 'T 123 | 123 Eb',
  E4: 'T 123 | 12- Eb',
  F4: 'T 123 | 1-- Eb',
  'F#4': 'T 123 | --3 Eb',
  G4: 'T 123 | --- Eb',
  'G#4': 'T 123 G# | --- Eb',
  A4: 'T 12- | --- Eb',
  'A#4': 'T 1-- | 1-- Eb',
  B4: 'T 1-- | --- Eb',
  C5: '1-- | --- Eb',
  'C#5': '--- | --- Eb',
  D5: 'T -23 | 123',
  'D#5': 'T -23 | 123 Eb',
  E5: 'T 123 | 12- Eb',
  F5: 'T 123 | 1-- Eb',
  'F#5': 'T 123 | --3 Eb',
  G5: 'T 123 | --- Eb',
  'G#5': 'T 123 G# | --- Eb',
  A5: 'T 12- | --- Eb',
  'A#5': 'T 1-- | 1-- Eb',
  B5: 'T 1-- | --- Eb',
  C6: '1-- | --- Eb',
  'C#6': '--- | --- Eb',
  D6: 'T -23 | --- Eb',
  'D#6': 'T 123 G# | 123 Eb',
  E6: 'T 12- | 12- Eb',
  F6: 'T 1-3 | 1-- Eb',
  'F#6': 'T 1-3 | --3 Eb',
  G6: '123 | --- Eb',
  'G#6': '-23 G# | --- Eb',
  A6: 'T -2- | 1-- Eb',
  'A#6': 'T --- | 1-- tr1',
  B6: 'T 1-3 | --- tr2',
  C7: '123 G# | 1--',
};

/** The numbers the chart gives the keys, set down here apart from the chart's own table. */
const LEFT_NUMBERS: Readonly<Record<string, number>> = { '1': 1, '2': 2, '3': 3, 'G#': 4, T: 5 };
const RIGHT_NUMBERS: Readonly<Record<string, number>> = {
  '1': 1,
  '2': 2,
  '3': 3,
  Eb: 4,
  'C#': 5,
  C: 6,
  tr1: 7,
  tr2: 8,
};

/** One hand of a written fingering as key numbers: "T 12-" gives [1, 2, 5]. */
function hand(text: string, numbers: Readonly<Record<string, number>>): number[] {
  const names = text
    .trim()
    .split(/\s+/)
    .flatMap((word) => (/^[-123]+$/.test(word) ? word.replace(/-/g, '').split('') : [word]))
    .filter((name) => name !== '');
  return names
    .map((name) => {
      const number = numbers[name];
      if (number === undefined) {
        throw new Error(`the test names a key the flute has not got: "${name}"`);
      }
      return number;
    })
    .sort((a, b) => a - b);
}

function written(text: string): Fingering {
  const [left = '', right = ''] = text.split('|');
  return { left: hand(left, LEFT_NUMBERS), right: hand(right, RIGHT_NUMBERS) };
}

const THUMB = 5;
const E_FLAT_KEY = 4;

describe('the concert flute chart', () => {
  it('is the chart of the concert flute, an instrument in C', () => {
    expect(CONCERT_FLUTE.id).toBe('concert-flute');
    expect(CONCERT_FLUTE.instrument).toBe('Concert flute');
    expect(CONCERT_FLUTE.transposeSemitones).toBe(0);
  });

  it('has a fingering for every note of the three octaves from C4 to C7, and for no other', () => {
    const { lowest, highest } = fingeringRange(CONCERT_FLUTE);

    expect([formatNoteName(lowest), formatNoteName(highest)]).toEqual(['C4', 'C7']);
    expect(CONCERT_FLUTE.fingerings.size).toBe(37);
    for (let pitch = lowest; pitch <= highest; pitch += 1) {
      expect(fingeringOf(CONCERT_FLUTE, pitch), formatNoteName(pitch)).not.toBeNull();
    }
    // The B under middle C needs a B foot, and the notes above the high C are not standard.
    expect(fingeringOf(CONCERT_FLUTE, pitchNamed('B3'))).toBeNull();
    expect(fingeringOf(CONCERT_FLUTE, pitchNamed('C#7'))).toBeNull();
  });

  it('gives every note the fingering of the standard chart', () => {
    expect(Object.keys(STANDARD)).toHaveLength(37);
    for (const [name, text] of Object.entries(STANDARD)) {
      expect(fingeringOf(CONCERT_FLUTE, pitchNamed(name)), `${name}: ${text}`).toEqual(
        written(text),
      );
    }
  });

  it('fingers the second octave from E to C sharp as the first: the flute has no octave key', () => {
    for (const name of ['E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']) {
      expect(fingeringOf(CONCERT_FLUTE, pitchNamed(`${name}5`)), name).toEqual(
        fingeringOf(CONCERT_FLUTE, pitchNamed(`${name}4`)),
      );
    }
    expect(fingeringOf(CONCERT_FLUTE, pitchNamed('C6'))).toEqual(
      fingeringOf(CONCERT_FLUTE, pitchNamed('C5')),
    );
    expect(fingeringOf(CONCERT_FLUTE, pitchNamed('C#6'))).toEqual(
      fingeringOf(CONCERT_FLUTE, pitchNamed('C#5')),
    );
  });

  it('lifts the first finger of the left hand for the D and the E flat of the second octave', () => {
    for (const name of ['D', 'D#']) {
      const low = fingeringOf(CONCERT_FLUTE, pitchNamed(`${name}4`));
      const high = fingeringOf(CONCERT_FLUTE, pitchNamed(`${name}5`));

      expect(high?.left).toEqual(low?.left.filter((key) => key !== 1));
      expect(high?.right).toEqual(low?.right);
    }
  });

  it('holds the E flat key down for every note but the two lower Ds, the foot notes and the top three', () => {
    const without = [...CONCERT_FLUTE.fingerings]
      .filter(([, fingering]) => !fingering.right.includes(E_FLAT_KEY))
      .map(([pitch]) => formatNoteName(pitch));

    expect(without).toEqual(['C4', 'C#4', 'D4', 'D5', 'A#6', 'B6', 'C7']);
  });

  it('takes the thumb off for the Cs and C sharps of the staff, the high G and G sharp, and the top C', () => {
    const without = [...CONCERT_FLUTE.fingerings]
      .filter(([, fingering]) => !fingering.left.includes(THUMB))
      .map(([pitch]) => formatNoteName(pitch));

    expect(without).toEqual(['C5', 'C#5', 'C6', 'C#6', 'G6', 'G#6', 'C7']);
  });

  it('charts the B flats of the two lower octaves as one and one, and never asks for the thumb lever or the side lever', () => {
    expect(fingeringOf(CONCERT_FLUTE, pitchNamed('A#4'))).toEqual({ left: [1, 5], right: [1, 4] });
    expect(fingeringOf(CONCERT_FLUTE, pitchNamed('A#5'))).toEqual({ left: [1, 5], right: [1, 4] });
    // The high B flat is another fingering: thumb, first finger of the right hand, first trill key.
    expect(fingeringOf(CONCERT_FLUTE, pitchNamed('A#6'))).toEqual({ left: [5], right: [1, 7] });
    for (const fingering of CONCERT_FLUTE.fingerings.values()) {
      expect(fingering.left).not.toContain(6);
      expect(fingering.right).not.toContain(9);
    }
  });

  it('names only keys the flute has, each once, lowest number first', () => {
    for (const [pitch, fingering] of CONCERT_FLUTE.fingerings) {
      const name = formatNoteName(pitch);
      expect(
        fingering.left.every((key) => Number.isInteger(key) && key >= 1 && key <= 6),
        name,
      ).toBe(true);
      expect(
        fingering.right.every((key) => Number.isInteger(key) && key >= 1 && key <= 9),
        name,
      ).toBe(true);
      expect(fingering.left, name).toEqual([...new Set(fingering.left)].sort((a, b) => a - b));
      expect(fingering.right, name).toEqual([...new Set(fingering.right)].sort((a, b) => a - b));
    }
  });

  it('uses each trill key for one note only: the first for the high B flat, the second for the high B', () => {
    const using = (key: number): string[] =>
      [...CONCERT_FLUTE.fingerings]
        .filter(([, fingering]) => fingering.right.includes(key))
        .map(([pitch]) => formatNoteName(pitch));

    expect(using(7)).toEqual(['A#6']);
    expect(using(8)).toEqual(['B6']);
  });

  it('sounds as it is written', () => {
    for (const pitch of CONCERT_FLUTE.fingerings.keys()) {
      expect(soundingPitch(CONCERT_FLUTE, pitch)).toBe(pitch);
      expect(writtenPitch(CONCERT_FLUTE, pitch)).toBe(pitch);
    }
    expect(writtenPitch(CONCERT_FLUTE, pitchNamed('B3'))).toBeNull();
  });
});
