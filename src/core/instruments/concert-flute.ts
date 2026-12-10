/**
 * The fingering chart of the concert flute: the Boehm flute in C with a
 * closed G sharp and a C foot, which is the flute of nearly every player.
 *
 * The chart gives each note from C4 to C7 its standard fingering, the one
 * published charts list first. It was put together from five independent
 * readings of published charts (the Woodwind Fingering Guide, the charts of
 * Yamaha, Trevor James, Gemeinhardt and Jupiter, teaching charts and
 * reference works) which agreed on every one of these notes, and each
 * register was then checked against further charts by three readers who were
 * asked to find mistakes.
 *
 * What a player should know of the choices in it:
 *  - In the two lower octaves B flat is given as "one and one", thumb and
 *    first finger of each hand, which most charts list first. The thumb B
 *    flat lever and the side lever are other ways to the same note and are
 *    not charted. The high B flat has a fingering of its own, with the first
 *    trill key.
 *  - The right little finger holds the E flat key down for most notes. It is
 *    up for the two lower Ds and for the top three notes, and it is on the
 *    foot keys for the lowest C and C sharp. Some charts hold it down for the
 *    high B flat and B as well; the fingering given here is the commoner one.
 *  - The flute has no octave key. From E to C sharp the second octave is
 *    fingered as the first and blown differently, so a fingering alone does
 *    not say which octave is meant.
 *  - A flute with a B foot goes one note lower and has a further key for it;
 *    the notes charted here are fingered alike on both.
 *
 * The flute is in C: its notes sound as they are written.
 */

import type { MidiNote } from '../pitch/types.ts';
import type { Fingering, FingeringChart } from './fingering.ts';

/**
 * The keys of the left hand, by the numbers the drawing of the flute gives
 * them: the three fingers, the G sharp lever under the little finger, and the
 * two keys of the thumb, the B key and the B flat lever beside it.
 */
const LEFT = { 1: 1, 2: 2, 3: 3, 'G#': 4, T: 5, Bb: 6 } as const;

/**
 * The keys of the right hand: the three fingers; the little finger's E flat
 * key and, on the foot, the low C sharp key and the low C roller; the two
 * trill keys, the first between the first and second finger and the second
 * between the second and third; and the side B flat lever by the first finger.
 */
const RIGHT = { 1: 1, 2: 2, 3: 3, Eb: 4, 'C#': 5, C: 6, tr1: 7, tr2: 8, Bb: 9 } as const;

type LeftKey = keyof typeof LEFT;
type RightKey = keyof typeof RIGHT;

/** Every note with the keys that are pressed for it, as a flautist names them. */
const ROWS: readonly (readonly [MidiNote, readonly LeftKey[], readonly RightKey[]])[] = [
  [60, ['T', 1, 2, 3], [1, 2, 3, 'C#', 'C']], // C4
  [61, ['T', 1, 2, 3], [1, 2, 3, 'C#']], // C#4
  [62, ['T', 1, 2, 3], [1, 2, 3]], // D4
  [63, ['T', 1, 2, 3], [1, 2, 3, 'Eb']], // D#4
  [64, ['T', 1, 2, 3], [1, 2, 'Eb']], // E4
  [65, ['T', 1, 2, 3], [1, 'Eb']], // F4
  [66, ['T', 1, 2, 3], [3, 'Eb']], // F#4
  [67, ['T', 1, 2, 3], ['Eb']], // G4
  [68, ['T', 1, 2, 3, 'G#'], ['Eb']], // G#4
  [69, ['T', 1, 2], ['Eb']], // A4
  [70, ['T', 1], [1, 'Eb']], // A#4
  [71, ['T', 1], ['Eb']], // B4
  [72, [1], ['Eb']], // C5
  [73, [], ['Eb']], // C#5
  [74, ['T', 2, 3], [1, 2, 3]], // D5
  [75, ['T', 2, 3], [1, 2, 3, 'Eb']], // D#5
  [76, ['T', 1, 2, 3], [1, 2, 'Eb']], // E5
  [77, ['T', 1, 2, 3], [1, 'Eb']], // F5
  [78, ['T', 1, 2, 3], [3, 'Eb']], // F#5
  [79, ['T', 1, 2, 3], ['Eb']], // G5
  [80, ['T', 1, 2, 3, 'G#'], ['Eb']], // G#5
  [81, ['T', 1, 2], ['Eb']], // A5
  [82, ['T', 1], [1, 'Eb']], // A#5
  [83, ['T', 1], ['Eb']], // B5
  [84, [1], ['Eb']], // C6
  [85, [], ['Eb']], // C#6
  [86, ['T', 2, 3], ['Eb']], // D6
  [87, ['T', 1, 2, 3, 'G#'], [1, 2, 3, 'Eb']], // D#6
  [88, ['T', 1, 2], [1, 2, 'Eb']], // E6
  [89, ['T', 1, 3], [1, 'Eb']], // F6
  [90, ['T', 1, 3], [3, 'Eb']], // F#6
  [91, [1, 2, 3], ['Eb']], // G6
  [92, [2, 3, 'G#'], ['Eb']], // G#6
  [93, ['T', 2], [1, 'Eb']], // A6
  [94, ['T'], [1, 'tr1']], // A#6
  [95, ['T', 1, 3], ['tr2']], // B6
  [96, [1, 2, 3, 'G#'], [1]], // C7
];

function byNumber(a: number, b: number): number {
  return a - b;
}

function fingeringOfRow(left: readonly LeftKey[], right: readonly RightKey[]): Fingering {
  return {
    left: left.map((key) => LEFT[key]).sort(byNumber),
    right: right.map((key) => RIGHT[key]).sort(byNumber),
  };
}

export const CONCERT_FLUTE: FingeringChart = Object.freeze({
  id: 'concert-flute',
  instrument: 'Concert flute',
  transposeSemitones: 0,
  fingerings: new Map(ROWS.map(([pitch, left, right]) => [pitch, fingeringOfRow(left, right)])),
});
