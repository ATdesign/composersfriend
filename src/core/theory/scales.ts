/**
 * Scales: a type (major, dorian, minor pentatonic ...) on a tonic.
 *
 * The types come from the tonal library's catalogue; this file gives them the
 * shape the rest of the library uses and finds them by name.
 */

import { pitchClassOfSpelled } from '../pitch/pitch.ts';
import type { PitchClass, SpelledPitch } from '../pitch/types.ts';
import { type ScaleTypeData, scaleNotes, scaleTypeCatalogue } from './tonal-adapter.ts';

/** A kind of scale, wherever it starts. */
export interface ScaleType {
  /** The name the type goes by, in small letters, e.g. "major pentatonic". */
  readonly name: string;
  /** Other names for the same type, e.g. "aeolian" for "minor". */
  readonly aliases: readonly string[];
  /** Semitones above the tonic of every tone, ascending; the first is 0. */
  readonly semitones: readonly number[];
  /**
   * The degree of a seven-note scale each tone stands on: 1 2 3 5 6 for the
   * major pentatonic, which leaves out the fourth and the seventh. A tone on
   * degree n is written on the n-th letter counted from the tonic's.
   */
  readonly degrees: readonly number[];
}

/** A scale type on a tonic. */
export interface Scale {
  readonly tonic: SpelledPitch;
  readonly type: ScaleType;
  /** The tones ascending from the tonic, as they are written. */
  readonly notes: readonly SpelledPitch[];
}

interface Catalogue {
  readonly types: readonly ScaleType[];
  /** Every name and alias, in small letters, to its type. */
  readonly byName: ReadonlyMap<string, ScaleType>;
}

function scaleTypeFrom(data: ScaleTypeData): ScaleType {
  return Object.freeze({
    name: data.name,
    aliases: Object.freeze([...data.aliases]),
    semitones: Object.freeze(data.tones.map((tone) => tone.semitones)),
    degrees: Object.freeze(data.tones.map((tone) => tone.degree)),
  });
}

function normalizedName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildCatalogue(): Catalogue {
  const types = Object.freeze(scaleTypeCatalogue().map(scaleTypeFrom));
  const byName = new Map<string, ScaleType>();
  for (const type of types) {
    for (const name of [type.name, ...type.aliases]) {
      byName.set(normalizedName(name), type);
    }
  }
  return { types, byName };
}

/** Built on first use: reading the catalogue is work a page that shows no scale need not do. */
let catalogue: Catalogue | undefined;

function theCatalogue(): Catalogue {
  catalogue ??= buildCatalogue();
  return catalogue;
}

/** Every scale type, the common ones first: major pentatonic, major, minor ... */
export function scaleTypes(): readonly ScaleType[] {
  return theCatalogue().types;
}

/**
 * Finds a scale type by its name or one of its aliases, ignoring case and
 * extra blanks: "Major", "ionian" and "minor  pentatonic" are all found. Null
 * when there is no such type.
 */
export function findScaleType(name: string): ScaleType | null {
  return theCatalogue().byName.get(normalizedName(name)) ?? null;
}

/**
 * The scale of a type on a tonic, each tone written on the letter of its
 * degree: F sharp major ends on E sharp, not F. Null when there is no scale
 * type of that name.
 */
export function scaleOf(tonic: SpelledPitch, typeName: string): Scale | null {
  const type = findScaleType(typeName);
  return type === null ? null : { tonic, type, notes: scaleNotes(tonic, type.name) };
}

/** The pitch classes of a scale, in the order of its notes. */
export function scalePitchClasses(scale: Scale): readonly PitchClass[] {
  return scale.notes.map(pitchClassOfSpelled);
}
