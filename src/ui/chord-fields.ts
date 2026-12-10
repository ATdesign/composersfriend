/**
 * The fields a sequencer card shows for a chord beyond its name and length.
 */

import { CHORD_OCTAVE_MAX, CHORD_OCTAVE_MIN, type ChordPayload } from '../core/index.ts';
import type { StepField } from './elements/cf-sequencer.ts';

function inOctave(payload: ChordPayload, octave: number): ChordPayload | null {
  const fits = Number.isInteger(octave) && octave >= CHORD_OCTAVE_MIN && octave <= CHORD_OCTAVE_MAX;
  return fits ? { ...payload, octave } : null;
}

/** The octave a chord is played in, from the lowest to the highest the chord sequencer allows. */
export const CHORD_OCTAVE_FIELD: StepField<ChordPayload> = Object.freeze({
  label: 'Octave',
  text: (payload: ChordPayload): string => String(payload.octave),
  stepped: (payload: ChordPayload, direction: 1 | -1): ChordPayload | null =>
    inOctave(payload, payload.octave + direction),
  parsed: (payload: ChordPayload, text: string): ChordPayload | null =>
    /^\s*\d+\s*$/.test(text) ? inOctave(payload, Number(text)) : null,
});
