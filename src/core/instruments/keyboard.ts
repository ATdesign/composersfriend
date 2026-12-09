/**
 * A piano keyboard: a run of keys from one note to another.
 *
 * This is the instrument without its drawing. Every key is worked out from
 * its MIDI note, so a keyboard asked to start on C1 starts on C1, and its
 * layout is given in widths of a white key, so a view only has to scale it.
 */

import { parseNoteName, pitchClassOf } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';
import { accepted, type Result, refused } from '../result.ts';
import { type NoteDisplay, type NoteMarker, noteMarker } from './display.ts';

/** The keys of a keyboard: every note from the lowest to the highest, both included. */
export interface KeyboardRange {
  readonly lowest: MidiNote;
  readonly highest: MidiNote;
}

/** One key, placed. Lengths are in widths of a white key, measured from the left edge of the keyboard. */
export interface KeyboardKey {
  readonly pitch: MidiNote;
  readonly color: 'white' | 'black';
  readonly left: number;
  readonly width: number;
}

/** Where the keys of a keyboard lie. */
export interface KeyboardLayout {
  /** The keys from the lowest to the highest. Black keys lie on top of their white neighbours. */
  readonly keys: readonly KeyboardKey[];
  /** The width of the whole keyboard: every key lies between 0 and this. */
  readonly width: number;
  readonly whiteKeyCount: number;
}

/** A key of a keyboard, as it is to be drawn. */
export interface KeyMarker extends NoteMarker, KeyboardKey {}

/** How wide a black key is drawn unless another width is asked for, in widths of a white key. */
export const DEFAULT_BLACK_KEY_WIDTH = 0.5;

const BLACK_PITCH_CLASSES: ReadonlySet<number> = new Set([1, 3, 6, 8, 10]);

/**
 * What stands between the two notes of a range: a hyphen or a dash that
 * follows the octave of the first note. The minus of a negative octave follows
 * a letter or an accidental, so it stays with its note.
 */
const BETWEEN_NOTES = /(?<=\d)\s*[-–—]\s*/;

/** True for the five notes of an octave that are black keys. */
export function isBlackKey(pitch: MidiNote): boolean {
  return BLACK_PITCH_CLASSES.has(pitchClassOf(pitch));
}

/**
 * Reads a keyboard range such as "C1-C5" or "A0 - C8": two note names with
 * octaves, the lower one first, and both keys belong to the keyboard. The
 * names may use sharps and flats. A range is turned down, with the reason,
 * when a name cannot be read, when a note lies outside the MIDI range, or when
 * it runs downwards.
 */
export function parseKeyboardRange(text: string): Result<KeyboardRange> {
  const names = text.trim().split(BETWEEN_NOTES);
  if (names.length !== 2) {
    return refused(`"${text}" is not two notes with a hyphen between them, such as C1-C5`);
  }
  const pitches = names.flatMap((name) => parseNoteName(name) ?? []);
  if (pitches.length !== 2) {
    const unreadable = names.filter((name) => parseNoteName(name) === null);
    return refused(`"${unreadable.join('" and "')}" is not a note a keyboard has`);
  }
  const lowest = Math.min(...pitches);
  const highest = Math.max(...pitches);
  if (pitches.join() !== [lowest, highest].join()) {
    return refused(`"${text}" runs downwards: the lower note comes first`);
  }
  return accepted({ lowest, highest });
}

/** The notes of a keyboard, from the lowest key to the highest. */
export function keyboardPitches(range: KeyboardRange): readonly MidiNote[] {
  const count = Math.max(0, range.highest - range.lowest + 1);
  return Array.from({ length: count }, (_, index) => range.lowest + index);
}

/**
 * Lays the keys out by walking the notes of the range. White keys stand side
 * by side, one width each. A black key sits centred on the line between the
 * white keys around it. A keyboard that starts or ends on a black key is as
 * much wider as that key sticks out, so no key is cut off.
 */
export function keyboardLayout(
  range: KeyboardRange,
  blackKeyWidth: number = DEFAULT_BLACK_KEY_WIDTH,
): KeyboardLayout {
  const pitches = keyboardPitches(range);
  if (pitches.length === 0) {
    return { keys: [], width: 0, whiteKeyCount: 0 };
  }
  const overhang = blackKeyWidth / 2;
  const firstWhiteLeft = isBlackKey(range.lowest) ? overhang : 0;

  const keys: KeyboardKey[] = [];
  let whiteKeyCount = 0;
  for (const pitch of pitches) {
    // The line a black key sits on is the right edge of the white keys laid so far.
    const edge = firstWhiteLeft + whiteKeyCount;
    if (isBlackKey(pitch)) {
      keys.push({ pitch, color: 'black', left: edge - overhang, width: blackKeyWidth });
    } else {
      keys.push({ pitch, color: 'white', left: edge, width: 1 });
      whiteKeyCount += 1;
    }
  }

  const width = firstWhiteLeft + whiteKeyCount + (isBlackKey(range.highest) ? overhang : 0);
  return { keys, width, whiteKeyCount };
}

/** Every key of a keyboard as it is to be drawn, from the lowest to the highest. */
export function keyboardMarkers(
  range: KeyboardRange,
  display: NoteDisplay,
  blackKeyWidth: number = DEFAULT_BLACK_KEY_WIDTH,
): readonly KeyMarker[] {
  return keyboardLayout(range, blackKeyWidth).keys.map((key) => ({
    ...noteMarker(key.pitch, display),
    ...key,
  }));
}
