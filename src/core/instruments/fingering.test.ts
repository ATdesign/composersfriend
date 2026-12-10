import { describe, expect, it } from 'vitest';
import { formatNoteName, parseNoteName } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';
import { ALTO_SAXOPHONE } from './alto-saxophone.ts';
import {
  type FingeringChart,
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

describe('the alto saxophone chart', () => {
  it('has a fingering for every note from written A sharp 3 to F sharp 6', () => {
    const { lowest, highest } = fingeringRange(ALTO_SAXOPHONE);

    expect([formatNoteName(lowest), formatNoteName(highest)]).toEqual(['A#3', 'F#6']);
    expect(ALTO_SAXOPHONE.fingerings.size).toBe(highest - lowest + 1);
    for (let pitch = lowest; pitch <= highest; pitch += 1) {
      expect(fingeringOf(ALTO_SAXOPHONE, pitch), formatNoteName(pitch)).not.toBeNull();
    }
  });

  it('charts the notes of the first version: all fingers down for low D, none for middle C sharp', () => {
    expect(fingeringOf(ALTO_SAXOPHONE, pitchNamed('D4'))).toEqual({
      left: [1, 2, 3],
      right: [1, 2, 3],
    });
    expect(fingeringOf(ALTO_SAXOPHONE, pitchNamed('C#5'))).toEqual({ left: [], right: [] });
    expect(fingeringOf(ALTO_SAXOPHONE, pitchNamed('G4'))).toEqual({ left: [1, 2, 3], right: [] });
    expect(fingeringOf(ALTO_SAXOPHONE, pitchNamed('A#3'))).toEqual({
      left: [1, 2, 3, 13],
      right: [1, 2, 3, 5],
    });
  });

  it('adds the octave key, the fifth of the left hand, to play the same fingering an octave higher', () => {
    for (const name of ['D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']) {
      const low = fingeringOf(ALTO_SAXOPHONE, pitchNamed(`${name}4`));
      const high = fingeringOf(ALTO_SAXOPHONE, pitchNamed(`${name}5`));

      expect(high?.right).toEqual(low?.right);
      expect(high?.left).toEqual([...(low?.left ?? []), 5].sort((a, b) => a - b));
    }
  });

  it('uses only keys the drawing has: thirteen for the left hand, ten for the right', () => {
    for (const fingering of ALTO_SAXOPHONE.fingerings.values()) {
      expect(fingering.left.every((key) => key >= 1 && key <= 13)).toBe(true);
      expect(fingering.right.every((key) => key >= 1 && key <= 10)).toBe(true);
      expect(new Set(fingering.left).size).toBe(fingering.left.length);
    }
  });

  it('has no fingering for a note outside its range', () => {
    expect(fingeringOf(ALTO_SAXOPHONE, pitchNamed('A3'))).toBeNull();
    expect(fingeringOf(ALTO_SAXOPHONE, pitchNamed('G6'))).toBeNull();
  });
});

describe('written and sounding pitch', () => {
  it('sounds a major sixth below what is written on an alto saxophone', () => {
    expect(ALTO_SAXOPHONE.transposeSemitones).toBe(-9);
    expect(soundingPitch(ALTO_SAXOPHONE, pitchNamed('C5'))).toBe(pitchNamed('D#4'));
    expect(soundingPitch(ALTO_SAXOPHONE, pitchNamed('A4'))).toBe(pitchNamed('C4'));
  });

  it('finds the written note for a note of the piano, and none where the instrument cannot play it', () => {
    expect(writtenPitch(ALTO_SAXOPHONE, pitchNamed('C4'))).toBe(pitchNamed('A4'));
    expect(writtenPitch(ALTO_SAXOPHONE, pitchNamed('C#3'))).toBe(pitchNamed('A#3'));
    expect(writtenPitch(ALTO_SAXOPHONE, pitchNamed('C3'))).toBeNull();
    expect(writtenPitch(ALTO_SAXOPHONE, pitchNamed('A#5'))).toBeNull();
  });

  it('goes there and back for every note of the chart', () => {
    for (const written of ALTO_SAXOPHONE.fingerings.keys()) {
      const sounding = soundingPitch(ALTO_SAXOPHONE, written);
      expect(sounding).not.toBeNull();
      expect(writtenPitch(ALTO_SAXOPHONE, sounding ?? -1)).toBe(written);
    }
  });

  it('gives no sounding note where the transposition leaves the MIDI notes', () => {
    const piccolo: FingeringChart = {
      id: 'test',
      instrument: 'Test',
      transposeSemitones: 12,
      fingerings: new Map([[120, { left: [], right: [] }]]),
    };

    expect(soundingPitch(piccolo, 120)).toBeNull();
    expect(soundingPitch(piccolo, 100)).toBe(112);
  });
});
