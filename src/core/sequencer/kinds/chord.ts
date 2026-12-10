/**
 * The chord step kind: a step that sounds a chord, as in the chord sequencer.
 */

import {
  CHORD_QUALITIES,
  type ChordQualityId,
  chordPitches,
  parseChordQuality,
} from '../../pitch/chords.ts';
import { formatPitchClass, isPitchClass, parsePitchClass } from '../../pitch/pitch.ts';
import type { MidiNote, PitchClass } from '../../pitch/types.ts';
import { accepted, refused } from '../../result.ts';
import { CHORD_DURATION_LADDER, duration } from '../../time/duration.ts';
import { formatFraction } from '../../time/fraction.ts';
import type { Result, SequencerConfig, Step, StepDraft, StepKind } from '../types.ts';
import { formatEntryWords, parseEntryDuration, parseEntryFlags } from './entry-text.ts';

/** A chord: its root, its quality and the octave the root sounds in. */
export interface ChordPayload {
  readonly root: PitchClass;
  readonly quality: ChordQualityId;
  readonly octave: number;
}

/** The lowest octave a chord may be placed in (the legacy CHORD_OCTAVES). */
export const CHORD_OCTAVE_MIN = 1;

/** The highest octave a chord may be placed in. */
export const CHORD_OCTAVE_MAX = 5;

/** The octave of a new chord. */
export const CHORD_DEFAULT_OCTAVE = 3;

/** A chord octave is written with plain digits: no sign, no fraction. */
const CHORD_OCTAVE_PATTERN = /^\d+$/;

function isChordOctave(octave: number): boolean {
  return Number.isInteger(octave) && octave >= CHORD_OCTAVE_MIN && octave <= CHORD_OCTAVE_MAX;
}

function parseChordOctave(text: string): number | null {
  if (!CHORD_OCTAVE_PATTERN.test(text)) {
    return null;
  }
  const octave = Number(text);
  return isChordOctave(octave) ? octave : null;
}

/** A chord the kind can sound and write: what the text codec reads is exactly what is valid. */
function isValidChord(payload: ChordPayload): boolean {
  return (
    isPitchClass(payload.root) &&
    Object.hasOwn(CHORD_QUALITIES, payload.quality) &&
    isChordOctave(payload.octave)
  );
}

function chordLabel(payload: ChordPayload): string {
  return `${formatPitchClass(payload.root)} ${payload.quality}`;
}

function parseChordEntry(tokens: readonly string[]): Result<StepDraft<ChordPayload>> {
  const [rootText, qualityText, durationText, octaveText, ...flagWords] = tokens;
  if (
    rootText === undefined ||
    qualityText === undefined ||
    durationText === undefined ||
    octaveText === undefined
  ) {
    return refused(
      `A chord needs a root, a quality, a length and an octave, got "${tokens.join(' ')}"`,
    );
  }
  const root = parsePitchClass(rootText);
  if (root === null) {
    return refused(`"${rootText}" is not a root note such as C or F#`);
  }
  const quality = parseChordQuality(qualityText);
  if (quality === null) {
    return refused(`"${qualityText}" is not a chord quality such as maj or min7`);
  }
  const parsedDuration = parseEntryDuration(durationText);
  if (!parsedDuration.ok) {
    return parsedDuration;
  }
  const octave = parseChordOctave(octaveText);
  if (octave === null) {
    return refused(
      `"${octaveText}" is not an octave from ${CHORD_OCTAVE_MIN} to ${CHORD_OCTAVE_MAX}`,
    );
  }
  const parsedFlags = parseEntryFlags(flagWords);
  if (!parsedFlags.ok) {
    return parsedFlags;
  }
  return accepted({
    payload: { root, quality, octave },
    duration: parsedDuration.value,
    ...parsedFlags.value,
  });
}

function formatChordEntry(step: Step<ChordPayload>): string {
  const { root, quality, octave } = step.payload;
  const words = [formatPitchClass(root), quality, formatFraction(step.duration), `${octave}`];
  return formatEntryWords(words, step);
}

/** Everything the sequencer needs to know about chord steps. */
export const chordKind: StepKind<ChordPayload> = Object.freeze({
  id: 'chord',
  pitches: (payload: ChordPayload): readonly MidiNote[] =>
    chordPitches(payload.root, payload.quality, payload.octave),
  equals: (a: ChordPayload, b: ChordPayload): boolean =>
    a.root === b.root && a.quality === b.quality && a.octave === b.octave,
  label: chordLabel,
  defaultPayload: Object.freeze({ root: 0, quality: 'maj', octave: CHORD_DEFAULT_OCTAVE }),
  isValid: isValidChord,
  textCodec: Object.freeze({ parseEntry: parseChordEntry, formatEntry: formatChordEntry }),
});

/** The settings of the chord sequencer: new chords are always a half note long. */
export function chordSequencerConfig(): SequencerConfig<ChordPayload> {
  return {
    kind: chordKind,
    ladder: CHORD_DURATION_LADDER,
    defaultDuration: duration(1, 2),
    stickyDuration: false,
  };
}
