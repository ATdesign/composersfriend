/**
 * The instrument models against the legacy script.
 *
 * The legacy keyboard and fretboard exist only as drawing code, so there is
 * little to ask them. What can be read from the script is held here: its
 * tables and constants. How the models differ from the old drawings on
 * purpose is pinned in their own tests, entry by entry of the bug audit.
 */

import { describe, expect, it } from 'vitest';
import {
  createFretboard,
  DEFAULT_FRET_COUNT,
  fretInlay,
} from '../../src/core/instruments/fretboard.ts';
import { isBlackKey } from '../../src/core/instruments/keyboard.ts';
import { parseTuning } from '../../src/core/theory/tunings.ts';
import { type LegacyApp, loadLegacy } from './load-legacy.ts';

const legacy: LegacyApp = loadLegacy();

describe('the fretboard against the legacy constants', () => {
  it('draws a guitar up to the same fret', () => {
    expect(DEFAULT_FRET_COUNT).toBe(legacy.read('FRET_DRAW_UPTO_FRET'));
  });

  it('puts the inlay dots on the frets the legacy puts them on, two at the octave', () => {
    const legacyDots = legacy.read('FRET_DOTS') as number[];
    for (let fret = 1; fret <= 24; fret += 1) {
      const withinOctave = fret % 12;
      const legacyInlay = !legacyDots.includes(withinOctave)
        ? null
        : withinOctave === 0
          ? 'double'
          : 'single';
      expect(fretInlay(fret)).toBe(legacyInlay);
    }
  });

  it('has room for the legacy bass, which is drawn with seventeen fret positions', () => {
    // The legacy option fretCount counts the open string too: 17 positions are frets 0 to 16.
    const tuning = parseTuning('E1A1D2G2');
    const bass = tuning.ok ? createFretboard(tuning.value, 16) : null;
    expect(bass?.fretCount).toBe(16);
  });
});

describe('the keyboard against the legacy note table', () => {
  it('has a black key wherever the legacy note name carries a sharp', () => {
    const legacyNotes = legacy.read('note_array') as string[];
    expect(legacyNotes.map((name) => name.includes('#'))).toEqual(
      legacyNotes.map((_, pitchClass) => isBlackKey(pitchClass)),
    );
  });
});
