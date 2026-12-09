import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseNoteName } from '../core/index.ts';
import { PIANO_CREDIT, PIANO_SAMPLES } from './piano-samples.ts';

/** The folder the site serves the samples from. */
const SAMPLES_FOLDER = fileURLToPath(new URL('../../sounds/salamander/', import.meta.url));

describe('PIANO_SAMPLES', () => {
  it('lists thirty samples, a minor third apart, from A0 to C8', () => {
    expect(PIANO_SAMPLES).toHaveLength(30);
    expect(PIANO_SAMPLES[0]).toEqual({ pitch: 21, file: 'A0.mp3' });
    expect(PIANO_SAMPLES.at(-1)).toEqual({ pitch: 108, file: 'C8.mp3' });
    PIANO_SAMPLES.slice(1).forEach((sample, index) => {
      expect(sample.pitch - (PIANO_SAMPLES[index]?.pitch ?? Number.NaN)).toBe(3);
    });
  });

  it('names every file after the note it holds, with "s" for a sharp', () => {
    for (const sample of PIANO_SAMPLES) {
      const noteName = sample.file.replace('.mp3', '').replace('s', '#');
      expect(parseNoteName(noteName)).toBe(sample.pitch);
    }
  });

  it('names only files that are in the folder the site serves', () => {
    for (const sample of PIANO_SAMPLES) {
      expect(existsSync(`${SAMPLES_FOLDER}${sample.file}`), sample.file).toBe(true);
    }
  });

  it('leaves no mp3 file of the folder unused', () => {
    const inFolder = readdirSync(SAMPLES_FOLDER).filter((file) => file.endsWith('.mp3'));

    expect(new Set(inFolder)).toEqual(new Set(PIANO_SAMPLES.map((sample) => sample.file)));
  });

  it('comes with the credit its licence asks for', () => {
    expect(PIANO_CREDIT).toContain('Salamander Grand Piano');
    expect(PIANO_CREDIT).toContain('Alexander Holm');
    expect(PIANO_CREDIT).toContain('CC BY 3.0');
  });
});
